import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "../../schemas/User/User";
import Company from "../../schemas/company/Company";
import LeaveType from "../../schemas/WorkforcePolicy/LeaveType.schema";
import LeavePolicy from "../../schemas/WorkforcePolicy/LeavePolicy.schema";
import PolicyVersion from "../../schemas/WorkforcePolicy/LeavePolicyVersion.schema";
import PolicyAudit from "../../schemas/WorkforcePolicy/WorkforcePolicyAuditLog.schema";
import Balance from "../../schemas/Leave/EmployeeLeaveBalance.schema";
import Transaction from "../../schemas/Leave/LeaveBalanceTransaction.schema";
import CarryLot from "../../schemas/Leave/LeaveCarryForwardLot.schema";
import Encashment from "../../schemas/Leave/LeaveEncashmentRequest.schema";
import * as dayContext from "../attendance/employeeDayContext.service";
import * as accrual from "./leaveAccrual.service";
import * as yearEnd from "./leaveYearEnd.service";
import { adjustLeaveBalanceService } from "./leaveRequest.service";
import { getLeaveEncashmentEligibilityService } from "./leaveEncashmentRequest.service";
import { createLeavePolicyVersionService } from "../workforcePolicy/leavePolicy.service";

// Real handlers and ledger code with transactional/query doubles, never a database connection.
const id = (number: number) => new mongoose.Types.ObjectId(number.toString(16).padStart(24, "0"));
const company = id(1), employeeId = id(2), typeId = id(3), policyId = id(4), versionId = id(5);
const actor: any = { _id: id(6), company, role: "hradmin", effectivePermissions: { manage_leave_balances: true, view_leave_requests: true, manage_workforce_policies: true } };
const type = { _id: typeId, company, name: "Casual leave", code: "CL", unit: "days", balanceTracked: true, paid: true, status: "active" };
let employee: any = { _id: employeeId, company, name: "Fixture employee", deletedAt: null, is_enabled: true };
let rule: any = { leaveType: typeId, entitlementMode: "fixed", negativeBalanceAllowed: false, maxNegativeBalance: 0, paid: true, balanceTracked: true, encashmentEnabled: true, maxEncashmentPerYear: 10 };
const projection: any = { availableUnits: 12, balanceUnits: 12, pendingUnits: 0, creditedUnits: 12, debitedUnits: 0, leaveType: typeId };
const ledger: any[] = [], restores: Array<() => void> = [];
let lastProjectionMatch: any;
function patch(target: any, key: string, value: any) { const old = target[key]; restores.push(() => { target[key] = old; }); target[key] = value; }
function query(value: any) { const q: any = { select: () => q, session: () => q, sort: () => q, populate: () => q, lean: async () => value, then: (resolve: any, reject: any) => Promise.resolve(value).then(resolve, reject) }; return q; }
async function invoke(handler: any, body: any = {}, queryInput: any = {}, requester = actor, params: any = {}) {
  let data: any, error: any, status = 0;
  const res: any = { status: (code: number) => { status = code; return res; }, json: (value: any) => { data = value; return res; } };
  await handler({ user: requester, body, query: queryInput, params }, res, (value: any) => { error = value; });
  return { data, error, status };
}
const adjustment = (units: number, key: string, extra = {}) => invoke(adjustLeaveBalanceService, { companyId: String(company), employeeId: String(employeeId), leaveTypeId: String(typeId), units, effectiveDate: "2026-12-01", reason: "QA balance correction", idempotencyKey: key, ...extra });
function resetBalance(available: number, pending = 0) { Object.assign(projection, { availableUnits: available, balanceUnits: available + pending, pendingUnits: pending }); ledger.splice(0); }

async function main() {
  try {
    patch(User, "findOne", (match: any) => {
      assert.equal(match.deletedAt, null, "Current employee lookup must include both null and missing deletion dates");
      const found = String(match._id) === String(employeeId) && String(match.company) === String(company) && employee.deletedAt == null && (!match.is_enabled || employee.is_enabled !== false);
      return query(found ? employee : null);
    });
    patch(LeaveType, "findOne", () => query(type)); patch(LeaveType, "find", () => query([type]));
    patch(dayContext, "resolveEmployeeDayContext", async () => ({ policies: { leavePolicy: { version: { _id: versionId, leaveYearStartMonth: 1, leaveYearStartDay: 1, rules: [rule] } } }, policyReferences: { leavePolicy: { resourceId: policyId, versionId } } }));
    patch(Transaction, "findOne", (match: any) => query(ledger.find(item => item.idempotencyKey === match.idempotencyKey) || null));
    patch(Transaction, "create", async (input: any[]) => { const item = { ...input[0], _id: id(50 + ledger.length) }; ledger.push(item); return [item]; });
    patch(CarryLot, "find", () => query([]));
    patch(Balance, "findOneAndUpdate", () => query(projection));
    patch(Balance, "findOne", () => query(projection)); patch(Balance, "find", () => query([projection]));
    patch(Balance, "updateOne", async (match: any, update: any) => {
      lastProjectionMatch = match;
      if (match.availableUnits && projection.availableUnits < match.availableUnits.$gte) return { matchedCount: 0 };
      for (const [key, amount] of Object.entries(update.$inc || {})) projection[key] = Number(projection[key] || 0) + Number(amount);
      Object.assign(projection, update.$set || {}); return { matchedCount: 1 };
    });
    patch(mongoose.connection, "transaction", async (callback: any) => {
      const before = { ...projection }, oldLedger = ledger.slice();
      try { return await callback({ fixtureOnly: true }); }
      catch (error) { Object.keys(projection).forEach(key => delete projection[key]); Object.assign(projection, before); ledger.splice(0, ledger.length, ...oldLedger); throw error; }
    });
    let response = await adjustment(-50, "too-large", { force: true, maxNegativeBalance: 999 });
    assert.equal(response.error.statusCode, 422); assert.equal(projection.availableUnits, 12); assert.equal(ledger.length, 0); assert.equal(lastProjectionMatch.availableUnits.$gte, 50);
    response = await adjustment(-50, "opening-too-large", { transactionType: "opening_balance" });
    assert.equal(response.error.statusCode, 422); assert.equal(projection.availableUnits, 12); assert.equal(ledger.length, 0);
    response = await adjustment(-12, "exact-floor"); assert.equal(response.status, 201); assert.equal(projection.availableUnits, 0); assert.equal(ledger.length, 1);
    response = await adjustment(-12, "exact-floor"); assert.equal(response.status, 201); assert.equal(projection.availableUnits, 0); assert.equal(ledger.length, 1, "Exact replay does not deduct twice");
    resetBalance(4, 8); response = await adjustment(-5, "reserved"); assert.equal(response.error.statusCode, 422); assert.equal(projection.availableUnits, 4); assert.equal(projection.pendingUnits, 8); assert.equal(ledger.length, 0);
    response = await adjustment(-4, "available-only"); assert.equal(response.status, 201); assert.equal(projection.availableUnits, 0);
    resetBalance(2); rule.negativeBalanceAllowed = true; rule.maxNegativeBalance = 5;
    response = await adjustment(-7, "allowed-negative"); assert.equal(response.status, 201); assert.equal(projection.availableUnits, -5);
    response = await adjustment(-0.25, "over-limit"); assert.equal(response.error.statusCode, 422); assert.equal(projection.availableUnits, -5); assert.equal(ledger.length, 1);
    rule.negativeBalanceAllowed = false; resetBalance(-38); response = await adjustment(5, "repair-credit"); assert.equal(response.status, 201); assert.equal(projection.availableUnits, -33);
    rule.entitlementMode = "earned"; response = await adjustment(1, "no-comp-off-bypass"); assert.equal(response.error.statusCode, 422); rule.entitlementMode = "fixed";
    response = await adjustment(1, "tenant", { companyId: String(id(99)) }); assert.equal(response.error.statusCode, 403);
    response = await invoke(adjustLeaveBalanceService, {}, {}, { ...actor, role: "user", effectivePermissions: {} }); assert.equal(response.error.statusCode, 403);

    patch(accrual, "ensureEmployeeLeaveAccruals", async () => undefined); patch(yearEnd, "expireCarryForwardCredits", async () => undefined);
    patch(Encashment, "aggregate", () => query([])); patch(Encashment, "find", () => query([])); resetBalance(12);
    for (const deletedAt of [null, undefined]) {
      employee = { ...employee, is_enabled: true, deletedAt };
      response = await invoke(getLeaveEncashmentEligibilityService, {}, { employeeId: String(employeeId) }); assert.equal(response.error, undefined); assert.equal(response.status, 200);
    }
    employee.is_enabled = false; response = await invoke(getLeaveEncashmentEligibilityService, {}, { employeeId: String(employeeId) }); assert.equal(response.error.statusCode, 404);
    employee.is_enabled = true; employee.deletedAt = new Date(); response = await invoke(getLeaveEncashmentEligibilityService, {}, { employeeId: String(employeeId) }); assert.equal(response.error.statusCode, 404);
    employee.deletedAt = null; response = await invoke(getLeaveEncashmentEligibilityService, {}, { employeeId: String(employeeId), companyId: String(id(99)) }); assert.equal(response.error.statusCode, 403);

    // Existing version API can recover an unpublished policy after first-draft cancellation.
    const policy: any = { _id: policyId, company, name: "Recovered policy", code: "REC", status: "active", latestVersionNumber: 1 };
    patch(Company, "findOne", () => query({ _id: company, is_active: true }));
    patch(LeavePolicy, "findOne", () => query(policy)); patch(PolicyVersion, "findOne", () => query(null));
    patch(LeavePolicy, "findOneAndUpdate", () => { policy.latestVersionNumber++; return query(policy); });
    patch(PolicyVersion, "create", async (input: any) => ({ ...input, _id: id(70) })); patch(PolicyAudit, "create", async () => ({}));
    response = await invoke(createLeavePolicyVersionService, { companyId: String(company), rules: [], changeReason: "Recover after discarding first draft" }, {}, actor, { policyId: String(policyId) });
    assert.equal(response.error, undefined); assert.equal(response.status, 201); assert.equal(response.data.data.versionNumber, 2); assert.equal(response.data.data.status, "draft");
    assert.equal(mongoose.connection.readyState, 0);
    console.log("Leave Management QA passed: atomic balance floors/reservations, rollback, exact retry, policy negative limits, repair credits, comp-off/tenant/permission guards, null/missing employee deletion dates and unpublished draft recovery. No DB connection.");
  } finally { restores.reverse().forEach(restore => restore()); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
