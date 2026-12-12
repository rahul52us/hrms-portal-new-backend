import assert from "node:assert/strict";
import mongoose from "mongoose";
import Department from "../../schemas/Department/Department.schema";
import User from "../../schemas/User/User";
import Company from "../../schemas/company/Company";
import Assignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import WorkSchedule from "../../schemas/WorkforcePolicy/WorkSchedule.schema";
import ScheduleVersion from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import PolicyAudit from "../../schemas/WorkforcePolicy/WorkforcePolicyAuditLog.schema";
import { createPolicyAssignmentService } from "../workforcePolicy/policyAssignment.service";
import * as employeeHistory from "../employeeAssignment/employeeAssignment.service";
import { addDepartmentTeamService, archiveDepartmentService, assignDepartmentHeadService, createDepartmentService, deleteDepartmentTeamService, getDepartmentArchiveImpactService, getDepartmentsService, updateDepartmentService, updateDepartmentTeamService } from "./department.service";
import { departmentInput, departmentMemberMatch, teamMemberMatch } from "./departmentIdentity.utils";
import { ensureDepartmentUniqueIndexes } from "./departmentIndexes.utils";

const id = (n: number) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, "0"));
const company = id(100), admin = { _id: id(101), role: "hradmin", company, permissions: { view_departments: true, create_department_heads: true, view_users: true } };
const originals: Array<() => void> = [], updates: any[] = [];
const departments: any[] = [], users: any[] = [], policies: any[] = [];
let writes = 0, historyWrites = 0, transactions = 0;
function patch(target: any, key: string, fn: any) { const before = target[key]; originals.push(() => { target[key] = before; }); target[key] = fn; }
const raw = (value: any) => value?.toObject ? value.toObject({ depopulate: true }) : value;
function values(object: any, path: string[]): any[] {
  if (!path.length) return Array.isArray(object) ? object : [object];
  if (Array.isArray(object)) return object.flatMap(item => values(item, path));
  return values(object?.[path[0]], path.slice(1));
}
function equal(a: any, b: any) { return b == null ? a == null : b instanceof RegExp ? b.test(String(a || "")) : String(a?._id || a) === String(b?._id || b); }
function matches(row: any, match: any): boolean {
  return Object.entries(match).every(([key, expected]: [string, any]) => {
    if (key === "$or") return expected.some((part: any) => matches(row, part));
    if (key === "$and") return expected.every((part: any) => matches(row, part));
    const actual = values(row, key.split("."));
    if (expected && typeof expected === "object" && !(expected instanceof RegExp) && !(expected instanceof Date) && !(expected instanceof mongoose.Types.ObjectId)) return Object.entries(expected).every(([op, value]: [string, any]) => {
      if (op === "$in") return actual.some(a => value.some((b: any) => equal(a, b)));
      if (op === "$ne") return actual.every(a => !equal(a, value));
      if (op === "$elemMatch") return actual.some(a => matches(a, value));
      if (op === "$gt") return actual.some(a => new Date(a).getTime() > new Date(value).getTime());
      return false;
    });
    return actual.some(a => equal(a, expected));
  });
}
function query(result: any) {
  let skip = 0, limit = Infinity, sort: any;
  const output = () => Array.isArray(result) ? (sort ? [...result].sort((a, b) => String(a[Object.keys(sort)[0]]).localeCompare(String(b[Object.keys(sort)[0]]))) : result).slice(skip, skip + limit) : result;
  const q: any = { session: () => q, select: () => q, populate: () => q, sort: (v: any) => { sort = v; return q; }, skip: (v: number) => { skip = v; return q; }, limit: (v: number) => { limit = v; return q; }, lean: async () => { const rows = output(); return Array.isArray(rows) ? rows.map(raw) : raw(rows); }, then: (resolve: any, reject: any) => Promise.resolve(output()).then(resolve, reject) };
  return q;
}
function mockModel(model: any, rows: any[]) {
  patch(model, "find", (match: any) => query(rows.filter(row => matches(row, match))));
  patch(model, "findOne", (match: any) => query(rows.find(row => matches(row, match)) || null));
  patch(model, "findById", (value: any) => query(rows.find(row => equal(row._id, value)) || null));
  patch(model, "exists", (match: any) => query(rows.find(row => matches(row, match)) ? { _id: id(999) } : null));
  patch(model, "countDocuments", (match: any) => query(rows.filter(row => matches(row, match)).length));
  patch(model, "distinct", async (field: string, match: any) => rows.filter(row => matches(row, match)).flatMap(row => values(row, field.split("."))).filter(Boolean));
  patch(model, "updateMany", async (match: any, update: any, options: any) => {
    updates.push({ model: model.modelName, match, update, options }); writes++;
    for (const row of rows.filter(row => matches(row, match))) {
      if (!Array.isArray(update)) Object.assign(row, update.$set || update);
      else {
        const condition = update[0].$set["hrScope.departments"].$setUnion[0].$map.in.$cond;
        row.hrScope.departments = [...new Set(row.hrScope.departments.map((name: string) => name.trim().toLowerCase() === condition[0].$eq[1] ? condition[1] : name))];
      }
    }
    return { modifiedCount: 1 };
  });
}
function department(number: number, name: string, head?: any) {
  const doc = new Department({ _id: id(number), company, departmentName: name, code: name.slice(0, 3), departmentHead: head, teams: [{ _id: id(number + 10), name: "Backend", isActive: true }] });
  doc.save = async function (this: any) { await this.validate(); writes++; return this; } as any;
  departments.push(doc); return doc;
}
function employee(number: number, name: string, departmentName: string, role = "user") {
  const user: any = { _id: id(number), company, name, department: departmentName, role, is_enabled: true, password: "fixture", deletedAt: null, hrScope: { departments: [], teams: [] } };
  user.toObject = () => Object.fromEntries(Object.entries(user).filter(([, value]) => typeof value !== "function"));
  user.save = async () => { writes++; return user; };
  user.set = (key: string, value: any) => { if (key === "hrScope.teams") user.hrScope.teams = value; else user[key] = value; };
  users.push(user); return user;
}
async function call(handler: any, body = {}, params: any = {}, actor: any = admin, search: any = {}) {
  let status = 200, response: any, error: any;
  const res: any = { status: (code: number) => { status = code; return res; }, send: (value: any) => { response = value; return res; } }; res.json = res.send;
  await handler({ user: actor, body, params, query: search }, res, (value: any) => { error = value; });
  return { status, response, error };
}
async function main() {
  try {
    mockModel(Department, departments); mockModel(User, users); mockModel(Assignment, policies);
    patch(Company, "findOne", () => query({ _id: company, is_active: true }));
    patch(Company, "findByIdAndUpdate", async (...args: any[]) => { updates.push({ model: "Company", args }); writes++; return {}; });
    patch(mongoose.connection, "transaction", async (fn: any) => { transactions++; return fn({ fixture: true }); });
    patch(employeeHistory, "recordEmployeeAssignmentChange", async () => { historyWrites++; });
    for (const body of [{ departmentName: " ", code: "ENG" }, { departmentName: "Engineering", code: "" }]) assert.throws(() => departmentInput(body, true));
    for (const body of [{ code: " " }, { archiveReason: "injection" }, { departmentHead: String(id(1)) }, { company: String(id(2)) }, { deletedAt: null }]) assert.throws(() => departmentInput(body));
    assert.deepEqual(departmentInput({ departmentName: " Engineering ", code: "eng" }, true), { departmentName: "Engineering", code: "ENG" });
    const engineering = department(200, "Engineering"), sales = department(300, "Sales");
    employee(1, "Lowercase member", "engineering"); const legacy = employee(2, "Legacy id", String(engineering._id), "manager"); legacy.team = String(engineering.teams![0]._id);
    const hr = employee(3, "HR head", "Sales", "hr"); hr.hrScope = { departments: ["engineering"], teams: ["Backend"] };
    employee(4, "Actual reportee", "Engineering").reportingManager = users[0]._id;
    engineering.departmentHead = hr._id;
    assert.equal(matches(users[0], departmentMemberMatch(engineering)), true); assert.equal(matches(legacy, teamMemberMatch(engineering, engineering.teams![0])), true);
    let result = await call(getDepartmentsService);
    assert.equal(result.error, undefined); const row = result.response.data.find((d: any) => d.departmentName === "Engineering");
    assert.equal(row.employeeCount, 3); assert.equal(row.activeEmployeeCount, 3); assert.equal(row.managerCount, 3);
    result = await call(getDepartmentsService, {}, {}, { ...admin, role: "departmenthead", department: "Incorrect", _id: hr._id });
    assert.equal(result.response.data.length, 1);
    sales.departmentHead = hr._id; result = await call(getDepartmentsService, {}, {}, { ...admin, role: "departmenthead", department: "Incorrect", _id: hr._id });
    assert.equal(result.response.data.length, 2);
    const noScope = await call(getDepartmentsService, {}, {}, { ...admin, _id: id(888), role: "hr", hrScope: {} });
    assert.equal(noScope.response.data.length, 0); assert.match(noScope.response.scopeNotice, /coverage/);
    result = await call(getDepartmentsService, {}, {}, admin, { search: "eng", limit: "20" }); assert.equal(result.response.pagination.total, 1);
    assert.equal((await call(getDepartmentsService, {}, {}, admin, { limit: "101" })).error.statusCode, 400);
    assert.equal((await call(updateDepartmentService, { code: "X" }, { id: "bad-id" })).error.statusCode, 400);
    assert.equal((await call(updateDepartmentService, { departmentName: " " }, { id: engineering.id })).error.statusCode, 422);
    assert.equal((await call(createDepartmentService, { departmentName: "ENGINEERING", code: "NEW" })).error.statusCode, 409);
    assert.equal((await call(updateDepartmentService, { code: "ENG" }, { id: sales.id })).error.statusCode, 409);
    assert.equal((await call(addDepartmentTeamService, { name: "Another" }, { id: engineering.id }, { ...admin, role: "hr" })).error.statusCode, 403);
    result = await call(assignDepartmentHeadService, { departmentHeadId: String(hr._id) }, { id: engineering.id });
    assert.equal(result.error, undefined); assert.equal(hr.role, "hr"); assert.equal(hr.department, "Sales");
    await call(assignDepartmentHeadService, {}, { id: engineering.id }); assert.equal(hr.role, "hr"); assert.equal(hr.department, "Sales");
    const assignment: any = { company, resourceType: "timesheet_policy", scopeType: "team", scopeId: engineering.teams![0]._id, effectiveTo: null }; policies.push(assignment);
    result = await call(getDepartmentArchiveImpactService, {}, { id: engineering.id }); assert.equal(result.response.data.counts.policyAssignments, 1); assert.ok(result.response.data.blockers.some((b: any) => b.key === "policyAssignments"));
    assert.equal((await call(deleteDepartmentTeamService, {}, { id: engineering.id, teamId: String(engineering.teams![0]._id) })).error.statusCode, 409);
    assert.equal((await call(updateDepartmentTeamService, { isActive: false }, { id: engineering.id, teamId: String(engineering.teams![0]._id) })).error.statusCode, 409);
    assert.equal((await call(archiveDepartmentService, { reason: "QA archive" }, { id: engineering.id })).error.statusCode, 409);
    result = await call(updateDepartmentService, { departmentName: "Platform" }, { id: engineering.id });
    assert.equal(result.error, undefined); assert.equal(users[0].department, "Platform"); assert.equal(legacy.department, "Platform");
    const hrUpdate = updates.find(u => u.model === "User" && Array.isArray(u.update)); assert.ok(hrUpdate.options.session); assert.ok(hrUpdate.update[0].$set["hrScope.departments"].$setUnion);
    assert.ok(updates.some(u => u.model === "WorkforcePolicyAssignment" && u.update.$set.scopeNameSnapshot === "Platform / Backend"));
    const sharedHr = employee(5, "Shared team HR", "Sales", "hr"); sharedHr.hrScope = { departments: ["Platform", "Sales"], teams: ["Backend"] };
    result = await call(updateDepartmentTeamService, { name: "API Team" }, { id: engineering.id, teamId: String(engineering.teams![0]._id) });
    assert.equal(result.error, undefined); assert.equal(legacy.team, "API Team"); assert.deepEqual(hr.hrScope.teams, ["API Team"]);
    assert.deepEqual(new Set(sharedHr.hrScope.teams), new Set(["API Team", "Backend"]), "Another covered department's same-named team retains HR visibility");
    assert.ok(updates.filter(u => u.model === "User" || u.model === "WorkforcePolicyAssignment").every(u => u.options.session));
    const empty = department(400, "Empty"); empty.teams = [];
    result = await call(archiveDepartmentService, { reason: "Archive empty" }, { id: empty.id }); assert.equal(result.error, undefined); assert.ok(empty.deletedAt);
    const archivedSnapshot = await employeeHistory.buildEmployeeAssignmentSnapshot({ _id: id(998), company, department: "Empty", role: "user" });
    assert.equal(archivedSnapshot.department, undefined, "Current snapshot lookup must not bind to an archived department");
    const idSnapshot = await employeeHistory.buildEmployeeAssignmentSnapshot({ _id: id(998), company, department: engineering.id, role: "user" });
    assert.equal(String(idSnapshot.department), engineering.id, "Legacy profile ID resolves to the active department without storing another invalid name");
    const indexes: any[] = [], collection = { aggregate: () => ({ toArray: async () => [] }), createIndex: async (...args: any[]) => indexes.push(args) };
    assert.equal((await ensureDepartmentUniqueIndexes(collection)).ready, true); assert.equal(indexes.length, 0);
    assert.equal((await ensureDepartmentUniqueIndexes(collection, true)).applied, true); assert.equal(indexes.length, 2);
    const conflict = await ensureDepartmentUniqueIndexes({ ...collection, aggregate: () => ({ toArray: async () => [{ count: 2, ids: [id(1), id(2)] }] }) }, true);
    assert.equal(conflict.applied, false); assert.equal(indexes.length, 2, "Conflicts never trigger index or document changes");
    assert.equal(Department.schema.path("createdAt").options.default, Date.now);
    assert.equal(Department.schema.indexes().filter(([, options]) => options.unique).length, 2);
    // Exercise the actual policy assignment handler's shared department version fence.
    const scheduleId = id(700), session = { withTransaction: async (fn: any) => fn(), endSession: async () => {} };
    patch(mongoose, "startSession", async () => session);
    patch(WorkSchedule, "findOne", () => query({ _id: scheduleId, company, status: "active" }));
    patch(ScheduleVersion, "findOne", () => query({ schedule: scheduleId, company, status: "published", effectiveFrom: new Date("2020-01-01") }));
    patch(PolicyAudit, "create", async () => []);
    let allowFence = true, createdAssignments = 0;
    patch(Department, "findOneAndUpdate", (match: any, update: any, options: any) => {
      assert.equal(match.deletedAt, null); assert.equal(options.session, session); assert.equal(update.$inc.__v, 1);
      return query(allowFence ? departments.find(row => matches(row, match)) : null);
    });
    patch(Assignment, "create", async (rows: any[]) => {
      createdAssignments++; const assignment: any = new Assignment(rows[0]); assignment.populate = async () => assignment; return [assignment];
    });
    const policyActor = { ...admin, permissions: { ...admin.permissions, manage_workforce_policies: true } };
    for (const [scopeType, scopeId] of [["department", engineering._id], ["team", engineering.teams![0]._id]]) {
      result = await call(createPolicyAssignmentService, { resourceType: "work_schedule", resourceId: String(scheduleId), scopeType, scopeId: String(scopeId), effectiveFrom: "2026-12-01", changeReason: "QA scope assignment" }, {}, policyActor);
      assert.equal(result.error, undefined); assert.equal(result.status, 201);
    }
    assert.equal(createdAssignments, 2); allowFence = false;
    result = await call(createPolicyAssignmentService, { resourceType: "work_schedule", resourceId: String(scheduleId), scopeType: "department", scopeId: engineering.id, effectiveFrom: "2026-12-01", changeReason: "Concurrent archive refusal" }, {}, policyActor);
    assert.equal(result.error.statusCode, 409); assert.equal(createdAssignments, 2, "A disappeared/archived target never gets a dangling assignment");
    assert.equal(mongoose.connection.readyState, 0);
    console.log(`Department QA passed: validation, allowlist, duplicates, scoped multi-head directory, manager counts, legacy membership, role preservation, dependency blocks, transactional renames, archive and safe index rollout (${transactions} mocked transactions, ${writes} in-memory writes, ${historyWrites} mocked history events; no DB connection).`);
  } finally { originals.reverse().forEach(restore => restore()); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
