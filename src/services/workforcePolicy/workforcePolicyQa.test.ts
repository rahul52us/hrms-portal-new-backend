import assert from "node:assert/strict";
import mongoose from "mongoose";
import Company from "../../schemas/company/Company";
import Attendance from "../../schemas/WorkforcePolicy/AttendancePolicy.schema";
import AttendanceVersion from "../../schemas/WorkforcePolicy/AttendancePolicyVersion.schema";
import Schedule from "../../schemas/WorkforcePolicy/WorkSchedule.schema";
import ScheduleVersion from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import Holiday from "../../schemas/WorkforcePolicy/HolidayCalendar.schema";
import HolidayVersion from "../../schemas/WorkforcePolicy/HolidayCalendarVersion.schema";
import Remote from "../../schemas/WorkforcePolicy/RemoteWorkPolicy.schema";
import RemoteVersion from "../../schemas/WorkforcePolicy/RemoteWorkPolicyVersion.schema";
import Audit from "../../schemas/WorkforcePolicy/WorkforcePolicyAuditLog.schema";
import User from "../../schemas/User/User";
import Leave from "../../schemas/Leave/LeaveRequest.schema";
import RemoteRequest from "../../schemas/Request/RemoteWorkRequest.schema";
import * as dayContext from "../attendance/employeeDayContext.service";
import { cancelPolicyDraft } from "./policyDraftLifecycle.service";
import { repairWorkScheduleSourceIndex, WORK_SCHEDULE_SOURCE_INDEX } from "./workScheduleIndex.utils";
import { createRemoteWorkPolicyService } from "./remoteWorkPolicy.service";
import { previewRemoteWorkRequestService } from "../remoteWork/remoteWorkRequest.service";
import { calculateLeaveRequest } from "../leave/leaveRequestCalculator.utils";
import { confirmedOn } from "../employeeAssignment/probation.utils";
import { workforceEmployeeReadScope } from "./workforcePolicyReadScope";
import errorMiddleware from "../../modules/config/errorHandler";

const company = new mongoose.Types.ObjectId(), employeeId = new mongoose.Types.ObjectId(), parentId = new mongoose.Types.ObjectId(), versionId = new mongoose.Types.ObjectId();
const actor: any = { _id: employeeId, company, role: "hradmin", effectivePermissions: { manage_workforce_policies: true } };
const replacements: Array<() => void> = [];
function replace(target: any, key: string, value: any) { const original = target[key]; target[key] = value; replacements.push(() => target[key] = original); }
const query = (get: () => any): any => ({ select() { return this; }, session() { return this; }, sort() { return this; }, lean: async () => get(), then(resolve: any, reject: any) { return Promise.resolve().then(get).then(resolve, reject); } });
async function invoke(handler: any, options: any = {}) {
  let status = 0, body: any, error: any;
  const req: any = { user: actor, userId: String(employeeId), params: { policyId: String(parentId), scheduleId: String(parentId), calendarId: String(parentId), versionId: String(versionId) }, query: {}, body: { reason: "Discard mistaken draft" }, ...options };
  await handler(req, { status(value: number) { status = value; return this; }, json(value: any) { body = value; return this; } }, (failure: any) => error = failure);
  return { status, body, error };
}

async function indexCases() {
  const old = { name: "company_1_sourceAttendancePolicy_1", key: { company: 1, sourceAttendancePolicy: 1 }, unique: true, sparse: true };
  let indexes: any[] = [old], calls: string[] = [], fail = false, duplicates: any[] = [];
  const collection = { indexes: async () => indexes, aggregate: () => ({ toArray: async () => duplicates }), createIndex: async (keys: any, options: any) => { calls.push("create"); if (fail) throw new Error("Cannot build replacement"); indexes.push({ key: keys, ...options }); }, dropIndex: async (name: string) => { calls.push("drop"); indexes = indexes.filter(index => index.name !== name); } };
  await repairWorkScheduleSourceIndex(collection); assert.deepEqual(calls, [], "Dry run never writes indexes");
  fail = true; await assert.rejects(repairWorkScheduleSourceIndex(collection, true), /Cannot build/); assert.equal(indexes[0].name, old.name);
  fail = false; calls = []; await repairWorkScheduleSourceIndex(collection, true); assert.deepEqual(calls, ["create", "drop"]); assert.equal(indexes[0].name, WORK_SCHEDULE_SOURCE_INDEX);
  calls = []; await repairWorkScheduleSourceIndex(collection, true); assert.deepEqual(calls, [], "Already-correct repair is a no-op");
  duplicates = [{ count: 2 }]; await assert.rejects(repairWorkScheduleSourceIndex(collection, true), /Duplicate/); assert.deepEqual(calls, []);
  const sourceIndex = Schedule.schema.indexes().find(([key]: any) => key.sourceAttendancePolicy);
  assert.equal(sourceIndex?.[1]?.sparse, undefined); assert.deepEqual(sourceIndex?.[1]?.partialFilterExpression, { sourceAttendancePolicy: { $type: "objectId" } });
}

async function lifecycleCases() {
  let row: any, audits: any[] = [], auditFails = false, stale = false, parentExists = true;
  replace(Company, "findOne", () => query(() => ({ _id: company, is_active: true })));
  replace(mongoose, "startSession", async () => ({ withTransaction: async (fn: any) => { const before = { ...row }, old = [...audits]; try { await fn(); } catch (error) { row = before; audits = old; throw error; } }, endSession: async () => undefined }));
  replace(Audit, "create", async (documents: any) => { if (auditFails) throw new Error("Audit unavailable"); audits.push(...(Array.isArray(documents) ? documents : [documents])); return documents; });
  for (const [kind, parent, version] of [["attendance", Attendance, AttendanceVersion], ["schedule", Schedule, ScheduleVersion], ["holiday", Holiday, HolidayVersion], ["remote", Remote, RemoteVersion]] as const) {
    replace(parent, "findOne", () => query(() => parentExists ? { _id: parentId, company } : null));
    replace(version, "findOne", (match: any) => query(() => String(match._id) === String(row?._id) ? row : null));
    replace(version, "findOneAndUpdate", (match: any, update: any) => query(() => { if (stale || row.status !== match.status) return null; row = { ...row, ...update.$set, __v: (row.__v || 0) + update.$inc.__v }; return row; }));
    row = { _id: versionId, company, status: "draft", versionNumber: 2, __v: 0 }; audits = [];
    assert.equal((version.schema as any).options.optimisticConcurrency, true);
    const handler = cancelPolicyDraft(kind), result = await invoke(handler);
    assert.equal(result.status, 200, result.error?.message); assert.equal(row.status, "cancelled"); assert.equal(row.__v, 1); assert.equal(row.cancellationReason, "Discard mistaken draft"); assert.equal(audits.length, 1);
    assert.equal((await invoke(handler)).status, 200); assert.equal(audits.length, 1, "Retry creates no second audit");
    row.status = "published"; assert.equal((await invoke(handler)).error.statusCode, 409); assert.equal(row.status, "published");
    row.status = "draft"; auditFails = true; assert.match((await invoke(handler)).error.message, /Audit unavailable/); assert.equal(row.status, "draft", "Audit failure rolls cancellation back"); auditFails = false;
    stale = true; assert.equal((await invoke(handler)).error.statusCode, 409); stale = false;
    parentExists = false; assert.equal((await invoke(handler)).error.statusCode, 404); parentExists = true;
    assert.equal((await invoke(handler, { body: { reason: "x" } })).error.statusCode, 422);
    assert.equal((await invoke(handler, { body: { reason: "Valid reason", companyId: String(new mongoose.Types.ObjectId()) } })).error.statusCode, 403);
    assert.equal((await invoke(handler, { user: { ...actor, effectivePermissions: { manage_workforce_policies: false } } })).error.statusCode, 403);
  }
}

async function probationAndRules() {
  assert.equal(confirmedOn(null, "2099-01-05"), false); assert.equal(confirmedOn("2099-01-05", "2099-01-05"), true);
  assert.equal(confirmedOn(new Date("2099-01-06"), "2099-01-05"), false); assert.equal(confirmedOn(new Date("invalid"), "2099-01-05"), false);
  const leaveType = String(new mongoose.Types.ObjectId());
  const context = { attendanceDate: "2099-01-05", dayType: "working_day", expectedWorkMinutes: 480, policies: { leavePolicy: { version: { rules: [{ leaveType, probationEligibility: "not_allowed", minimumRequestDays: 1, minimumNoticeDays: 0 }] } } }, policyReferences: {} };
  const leaveInput: any = { leaveTypeId: leaveType, leaveUnit: "days", fromDate: "2099-01-05", toDate: "2099-01-05", currentDate: "2099-01-01", contexts: [context] };
  assert.equal(calculateLeaveRequest({ ...leaveInput, confirmationDate: "2099-01-05" }).chargedUnits, 1);
  for (const confirmationDate of [undefined, "2099-01-06"]) assert.throws(() => calculateLeaveRequest({ ...leaveInput, confirmationDate }), /probation/);
  let confirmation: any = "2099-01-05", rule: any = "not_allowed";
  replace(User, "findOne", () => query(() => ({ ...actor, role: "user", confirmationDate: confirmation })));
  replace(Leave, "exists", async () => false); replace(RemoteRequest, "find", () => query(() => []));
  replace(dayContext, "resolveEmployeeDayContext", async (options: any) => ({ attendanceDate: options.attendanceDate, dayOfWeek: "Monday", dayType: "working_day", requiresAttendance: true, expectedWorkMinutes: 480, schedule: { defaultWorkMode: "office" }, policies: { remoteWorkPolicy: { version: { rules: { allowedWeekdays: ["Monday"], probationEligibility: rule, maximumAdvanceDays: 0 } }, assignment: {} } }, policyReferences: { remoteWorkPolicy: { assignmentId: String(parentId), resourceId: String(parentId), versionId: String(versionId), versionNumber: 1 } } }));
  const request = { user: { ...actor, role: "user" }, body: { fromDate: "2099-01-05", toDate: "2099-01-05", reason: "Working from home" } };
  assert.equal((await invoke(previewRemoteWorkRequestService, request)).status, 200);
  confirmation = "2099-01-06"; assert.equal((await invoke(previewRemoteWorkRequestService, request)).error.statusCode, 422);
  confirmation = undefined; assert.match((await invoke(previewRemoteWorkRequestService, request)).error.message, /probation/);
  rule = "allowed"; assert.equal((await invoke(previewRemoteWorkRequestService, request)).status, 200);
  let created = 0;
  replace(Remote, "create", async (input: any) => { created++; return { ...input, _id: parentId }; });
  replace(RemoteVersion, "create", async (input: any) => ({ ...input, _id: versionId }));
  const base = { name: "Fixture", code: "FIX", rules: { maxDaysPerWeek: 5, maxDaysPerMonth: 2, minimumNoticeDays: 15, maximumAdvanceDays: 5 } };
  assert.equal((await invoke(createRemoteWorkPolicyService, { body: base })).error.statusCode, 422); assert.equal(created, 0);
  const validDraft = await invoke(createRemoteWorkPolicyService, { body: { ...base, rules: { ...base.rules, maximumAdvanceDays: 0 } } });
  assert.equal(validDraft.status, 201, validDraft.error?.stack || "Independent caps and unlimited advance remain valid; dateless/workflow-less drafts save");
  assert.throws(() => workforceEmployeeReadScope({ role: "hr", hrScope: {} }), /Ask a company administrator/);
}

async function optimisticSaveCase() {
  let filter: any;
  replace(ScheduleVersion.collection, "updateOne", async (match: any) => { filter = match; return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }; });
  const loaded = ScheduleVersion.hydrate({ _id: versionId, company, schedule: parentId, versionNumber: 2, status: "draft", createdBy: employeeId, __v: 7, rules: { timezone: "Asia/Kolkata", startTime: "09:30", endTime: "18:30", unpaidBreakMinutes: 60 } });
  loaded.status = "published";
  let failure: any;
  try { await loaded.save(); } catch (error) { failure = error; }
  assert.equal(failure?.name, "VersionError"); assert.equal(filter.__v, 7, "Mongoose publish save compares the version loaded before cancellation");
  let status = 0;
  errorMiddleware(failure, {} as any, { status(code: number) { status = code; return this; }, send() {} } as any, () => undefined);
  assert.equal(status, 409);
}

async function main() {
  try { await indexCases(); await lifecycleCases(); await probationAndRules(); await optimisticSaveCase(); assert.equal(mongoose.connection.readyState, 0); console.log("Workforce QA backend checks passed: source-index dry run/build-before-drop/idempotency, all four draft-cancel handlers with audit rollback/retry/status/tenant/permission guards, actual Mongoose stale-save CAS and 409 mapping, leave/WFH probation and confirmation boundary, WFH validation/drafts and missing-scope guidance. Query/transaction doubles only; no database connection."); }
  finally { replacements.reverse().forEach(restore => restore()); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
