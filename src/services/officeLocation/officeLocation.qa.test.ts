import assert from "node:assert/strict";
import mongoose from "mongoose";
import Location from "../../schemas/OfficeLocation/OfficeLocation.schema";
import User from "../../schemas/User/User";
import Company from "../../schemas/company/Company";
import Assignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import WorkSchedule from "../../schemas/WorkforcePolicy/WorkSchedule.schema";
import ScheduleVersion from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import PolicyAudit from "../../schemas/WorkforcePolicy/WorkforcePolicyAuditLog.schema";
import { Asset } from "../../schemas/Assets/Asset.schema";
import { createOfficeLocationService, deleteOfficeLocationService, getOfficeLocationImpactService, getOfficeLocationsService, updateOfficeLocationService } from "./officeLocation.service";
import { normalizeLocationPayload, validateLocationCoordinates } from "./officeLocation.utils";
import { ensureLocationNameIndex } from "./officeLocationIndexes.utils";
import { buildEmployeeAssignmentSnapshot } from "../employeeAssignment/employeeAssignment.service";
import { createPolicyAssignmentService } from "../workforcePolicy/policyAssignment.service";
import { computeEffectivePermissions, getDefaultPermissionsForRole } from "../permissions/permission.utils";

// The real handlers run on in-memory query/transaction doubles; no connection or fixture writes to MongoDB.
const id = (n: number) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, "0"));
const company = id(100), other = id(101), admin: any = { _id: id(102), company, role: "hradmin", permissions: { view_locations: true, manage_locations: true, manage_workforce_policies: true } };
const locations: any[] = [
  { _id: id(1), company, name: "Mumbai HQ", code: "MUM", city: "Mumbai", address: "Plot 42", state: "Maharashtra", country: "India", pinCode: "411057", latitude: 0, longitude: 0, is_active: true, __v: 0 },
  { _id: id(2), company, name: "Delhi [HQ]", code: "DEL", city: "Delhi", is_active: true, __v: 0 },
  { _id: id(3), company, name: "Inactive office", code: "OLD", city: "Delhi", is_active: false, __v: 0 },
  { _id: id(4), company, name: "Deleted office", code: "REUSE", city: "Delhi", is_active: false, deletedAt: new Date("2000-01-01"), __v: 0 },
  { _id: id(5), company: other, name: "Foreign office", code: "MUM", city: "Elsewhere", is_active: true, __v: 0 },
];
const users: any[] = [], policies: any[] = [], assets: any[] = [], restores: Array<() => void> = [];
let writes = 0, transactions = 0, failPolicySync = false;
const equal = (a: any, b: any): boolean => b == null ? a == null : b instanceof RegExp ? b.test(String(a || "")) : String(a?._id || a) === String(b?._id || b);
function values(object: any, path: string[]): any[] {
  if (!path.length) return Array.isArray(object) ? object : [object];
  if (Array.isArray(object)) return object.flatMap(item => values(item, path));
  return values(object?.[path[0]], path.slice(1));
}
function matches(row: any, match: any): boolean {
  return Object.entries(match).every(([key, expected]: [string, any]) => {
    if (key === "$or") return expected.some((part: any) => matches(row, part));
    if (key === "$and") return expected.every((part: any) => matches(row, part));
    const actual = values(row, key.split("."));
    if (expected && typeof expected === "object" && !(expected instanceof RegExp) && !(expected instanceof Date) && !(expected instanceof mongoose.Types.ObjectId)) return Object.entries(expected).every(([op, value]: [string, any]) => {
      if (op === "$in") return actual.some(a => value.some((b: any) => equal(a, b)));
      if (op === "$ne") return actual.every(a => !equal(a, value));
      if (op === "$gt") return actual.some(a => new Date(a).getTime() > new Date(value).getTime());
      if (op === "$exists") return actual.some(a => a !== undefined) === value;
      return false;
    });
    return actual.some(a => equal(a, expected));
  });
}
function query(result: any) {
  let skip = 0, limit = Infinity;
  const output = () => Array.isArray(result) ? result.slice(skip, skip + limit) : result;
  const q: any = { session: () => q, select: () => q, sort: () => q, skip: (v: number) => { skip = v; return q; }, limit: (v: number) => { limit = v; return q; }, lean: async () => output(), then: (resolve: any, reject: any) => Promise.resolve(output()).then(resolve, reject) };
  return q;
}
function patch(target: any, key: string, value: any) { const before = target[key]; restores.push(() => { target[key] = before; }); target[key] = value; }
function mock(model: any, rows: any[]) {
  patch(model, "find", (match: any) => query(rows.filter(row => matches(row, match))));
  patch(model, "findOne", (match: any) => query(rows.find(row => matches(row, match)) || null));
  patch(model, "countDocuments", (match: any) => query(rows.filter(row => matches(row, match)).length));
}
async function call(handler: any, { body = {}, params = {}, query: filters = {}, actor = admin }: any = {}) {
  let response: any, error: any, status = 200;
  const res: any = { status: (code: number) => { status = code; return res; }, send: (data: any) => { response = data; return res; } }; res.json = res.send;
  await handler({ user: actor, body, params, query: filters }, res, (value: any) => { error = value; });
  return { response, error, status };
}
async function main() {
  try {
    mock(Location, locations); mock(User, users); mock(Assignment, policies); mock(Asset, assets);
    patch(Company, "findOne", () => query({ _id: company, is_active: true }));
    patch(Location, "create", async (data: any) => { writes++; const row = { ...data, _id: id(50 + writes), company: new mongoose.Types.ObjectId(data.company), is_active: data.is_active !== false, __v: 0 }; locations.push(row); return row; });
    patch(Location, "findOneAndUpdate", (match: any, update: any, options: any) => {
      assert.ok(options.session); const index = locations.findIndex(row => matches(row, match));
      if (index < 0) return query(null);
      writes++; locations[index] = { ...locations[index], ...update.$set };
      for (const [key, amount] of Object.entries(update.$inc || {})) locations[index][key] = Number(locations[index][key] || 0) + Number(amount);
      return query(locations[index]);
    });
    patch(Assignment, "updateMany", async (match: any, update: any, options: any) => {
      assert.ok(options.session); if (failPolicySync) throw new Error("fixture policy sync failure"); writes++;
      policies.forEach((row, i) => { if (matches(row, match)) policies[i] = { ...row, ...update.$set }; }); return {};
    });
    patch(mongoose.connection, "transaction", async (fn: any) => {
      transactions++; const before = locations.slice(), beforePolicies = policies.slice();
      try { return await fn({ fixture: true }); } catch (error) { locations.splice(0, locations.length, ...before); policies.splice(0, policies.length, ...beforePolicies); throw error; }
    });
    assert.equal(getDefaultPermissionsForRole("hradmin").manage_locations, true);
    assert.equal(computeEffectivePermissions({ role: "hradmin", userOverrides: { manage_locations: false } }).manage_locations, false);
    assert.equal(computeEffectivePermissions({ role: "hradmin", rolePermissionOverrides: { manage_locations: false } }).manage_locations, false);
    let result = await call(getOfficeLocationsService, { actor: { ...admin, role: "HR Executive", hrScope: {} } });
    assert.deepEqual(result.response.data, []); assert.match(result.response.scopeNotice, /coverage/);
    result = await call(getOfficeLocationsService, { actor: { ...admin, role: "hr", hrScope: { officeLocations: [id(1)] } } }); assert.deepEqual(result.response.data.map((r: any) => r.code), ["MUM"]);
    result = await call(getOfficeLocationsService, { query: { activeOnly: "true", search: "[HQ]" } }); assert.deepEqual(result.response.data.map((r: any) => r.code), ["DEL"]);
    assert.equal((await call(getOfficeLocationsService)).response.data.length, 3);
    for (const query of [{ page: "1.2" }, { limit: "101" }, { activeOnly: "yes" }, { companyId: String(other) }]) assert.ok((await call(getOfficeLocationsService, { query })).error);
    assert.equal((await call(updateOfficeLocationService, { params: { id: String(id(1)) }, body: { name: "X" }, actor: { ...admin, role: "departmenthead" } })).error.statusCode, 403);
    assert.equal((await call(getOfficeLocationImpactService, { params: { id: String(id(5)) } })).error.statusCode, 403);
    assert.equal((await call(updateOfficeLocationService, { params: { id: "bad" }, body: { city: "x" } })).error.statusCode, 400);
    assert.deepEqual(normalizeLocationPayload({ address: "", postalCode: "", deletedAt: new Date(), company: String(other), assetImportFence: 99 }), { address: "", pinCode: "" });
    assert.deepEqual(normalizeLocationPayload({ pinCode: "", postalCode: "do not keep" }), { pinCode: "" });
    for (const field of ["name", "code", "city"]) assert.equal((await call(updateOfficeLocationService, { params: { id: String(id(1)) }, body: { [field]: " " } })).error.statusCode, 422);
    assert.throws(() => validateLocationCoordinates(0, null)); validateLocationCoordinates(0, 0);
    assert.equal((await call(createOfficeLocationService, { body: { name: "X", code: "X", city: "Y", latitude: 0 } })).error.statusCode, 422);
    assert.equal((await call(createOfficeLocationService, { body: { name: "mumbai HQ", code: "ANOTHER", city: "Y" } })).error.statusCode, 409);
    result = await call(updateOfficeLocationService, { params: { id: String(id(1)) }, body: { address: "", pinCode: "", state: null, country: "" } });
    assert.equal(result.error, undefined); assert.equal(result.response.data.address, ""); assert.equal(result.response.data.pinCode, ""); assert.equal(result.response.data.state, ""); assert.equal(result.response.data.city, "Mumbai"); assert.equal(result.response.data.latitude, 0);
    users.push({ _id: id(10), company, officeLocation: id(1) }, { _id: id(11), company, officeLocation: id(1), deletedAt: null, is_enabled: false }, { _id: id(12), company, officeLocation: id(1), deletedAt: new Date() }, { _id: id(13), company: other, officeLocation: id(1) }, { _id: id(14), company, hrScope: { officeLocations: [id(1)] }, deletedAt: null });
    policies.push({ company, scopeType: "location", scopeId: id(1), resourceType: "attendance_policy", effectiveTo: null, scopeNameSnapshot: "Mumbai HQ (MUM)" }, { company, scopeType: "location", scopeId: id(1), resourceType: "leave_policy", effectiveFrom: new Date("2099-01-01"), effectiveTo: new Date("2100-01-01"), scopeNameSnapshot: "Mumbai HQ (MUM)" }, { company, scopeType: "location", scopeId: id(1), effectiveTo: new Date("2000-01-01"), scopeNameSnapshot: "Historical old name" });
    assets.push({ company, officeLocation: id(1) });
    result = await call(getOfficeLocationImpactService, { params: { id: String(id(1)) } });
    assert.equal(result.error, undefined); assert.deepEqual(result.response.data.counts, { employees: 2, enabledEmployees: 1, hrScopes: 1, policyAssignments: 2, assets: 1 }); assert.equal(result.response.data.canDelete, false);
    assert.equal((await call(deleteOfficeLocationService, { params: { id: String(id(1)) } })).error.statusCode, 409);
    const refusal = await call(updateOfficeLocationService, { params: { id: String(id(1)) }, body: { is_active: false, force: true } }); assert.equal(refusal.error.statusCode, 409); assert.equal(locations[0].is_active, true);
    result = await call(updateOfficeLocationService, { params: { id: String(id(1)) }, body: { name: "Mumbai Main", code: "mum-main" } });
    assert.equal(result.error, undefined); assert.equal(policies[0].scopeNameSnapshot, "Mumbai Main (MUM-MAIN)"); assert.equal(policies[1].scopeNameSnapshot, "Mumbai Main (MUM-MAIN)"); assert.equal(policies[2].scopeNameSnapshot, "Historical old name");
    failPolicySync = true; result = await call(updateOfficeLocationService, { params: { id: String(id(1)) }, body: { name: "Must roll back" } }); assert.ok(result.error); assert.equal(locations[0].name, "Mumbai Main"); failPolicySync = false;
    result = await call(deleteOfficeLocationService, { params: { id: String(id(2)) } }); assert.equal(result.error, undefined); assert.ok(locations[1].deletedAt);
    result = await call(createOfficeLocationService, { body: { name: "New office", code: "reuse", city: "Delhi", latitude: 0, longitude: 0 } }); assert.equal(result.error, undefined); assert.equal(result.response.data.code, "REUSE");
    const snapshot = await buildEmployeeAssignmentSnapshot({ _id: id(15), company, officeLocation: id(4), role: "user" }); assert.equal(snapshot.officeLocationNameSnapshot, "", "Deleted office name must not resolve into a new snapshot");
    let createdIndexes = 0;
    const collection = { aggregate: () => ({ toArray: async () => [] }), createIndex: async () => { createdIndexes++; } };
    await ensureLocationNameIndex(collection); assert.equal(createdIndexes, 0); await ensureLocationNameIndex(collection, true); assert.equal(createdIndexes, 1);
    assert.equal((await ensureLocationNameIndex({ ...collection, aggregate: () => ({ toArray: async () => [{ count: 2 }] }) }, true)).applied, false); assert.equal(createdIndexes, 1);
    assert.ok(Location.schema.indexes().some(([, options]) => options.name === "active_office_location_name_unique" && options.unique));
    // Real policy assignment handler rechecks/fences the active target inside its transaction.
    const session = { withTransaction: async (fn: any) => fn(), endSession: async () => {} }, scheduleId = id(500);
    patch(mongoose, "startSession", async () => session);
    patch(WorkSchedule, "findOne", () => query({ _id: scheduleId, company, status: "active" })); patch(ScheduleVersion, "findOne", () => query({ status: "published" })); patch(PolicyAudit, "create", async () => []);
    let assignmentsCreated = 0;
    patch(Assignment, "create", async (rows: any[]) => { assignmentsCreated++; const value: any = new Assignment(rows[0]); value.populate = async () => value; return [value]; });
    const target = locations.find(row => row.name === "New office");
    const policyBody = { resourceType: "work_schedule", resourceId: String(scheduleId), scopeType: "location", scopeId: String(target._id), effectiveFrom: "2026-12-01", changeReason: "QA office scope" };
    result = await call(createPolicyAssignmentService, { body: policyBody }); assert.equal(result.error, undefined); assert.equal(assignmentsCreated, 1);
    result = await call(createPolicyAssignmentService, { body: { ...policyBody, scopeId: String(id(3)) } }); assert.equal(result.error.statusCode, 404); assert.equal(assignmentsCreated, 1);
    assert.equal(mongoose.connection.readyState, 0);
    console.log(`Location QA handlers passed: HR fail-closed scope, HR Admin/deny permissions, tenant isolation, literal search, active-only options, clearing/blank validation, coordinates, duplicate/reuse, impact/dependency guards, transactional live rename, deleted lookup and policy fence (${transactions} mocked transactions, ${writes} in-memory writes; no DB connection).`);
  } finally { restores.reverse().forEach(restore => restore()); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
