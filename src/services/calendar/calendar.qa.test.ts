import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "../../schemas/User/User";
import Department from "../../schemas/Department/Department.schema";
import Location from "../../schemas/OfficeLocation/OfficeLocation.schema";
import History from "../../schemas/EmployeeAssignment/EmployeeAssignmentHistory.schema";
import Assignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import Schedule from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import Holiday from "../../schemas/WorkforcePolicy/HolidayCalendarVersion.schema";
import Leave from "../../schemas/Leave/LeaveRequest.schema";
import Remote from "../../schemas/Request/RemoteWorkRequest.schema";
import * as dayContext from "../attendance/employeeDayContext.service";
import { getCalendarDayService, getCalendarOptionsService, getCalendarSummaryService, listCalendarEmployeesService } from "./calendar.service";
import { calendarOrganizationAccess, permanentWfhCoverage } from "./calendar.utils";

// Query doubles execute the real GET handlers without connecting to or modifying a database.
const id = (n: number) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, "0"));
const company = id(100), otherCompany = id(101), manager = id(102), engineering = id(110), sales = id(111), archived = id(112), location = id(120), schedule = id(130);
const actor: any = { _id: manager, company, role: "hradmin", permissions: { view_leave_requests: true, view_remote_work_requests: true } };
const departments = [
  { _id: engineering, company, departmentName: "Engineering", departmentHead: manager, teams: [{ _id: id(115), name: "Active team" }, { _id: id(116), name: "Inactive team", isActive: false }] },
  { _id: sales, company, departmentName: "Sales", departmentHead: manager, teams: [] },
  { _id: archived, company, departmentName: "Archived", departmentHead: manager, deletedAt: new Date("2026-01-01") },
  { _id: id(113), company: otherCompany, departmentName: "Other company", departmentHead: manager },
];
const locations = [
  { _id: location, company, name: "Delhi", is_active: true },
  { _id: id(121), company, name: "Inactive", is_active: false },
  { _id: id(122), company, name: "Deleted", is_active: true, deletedAt: new Date() },
];
const users = [
  { _id: id(1), company, name: "Fallback", code: "QA-1", department: "Engineering", officeLocation: location, reportingManager: manager, joiningDate: "2020-01-01", is_enabled: true },
  { _id: id(2), company, name: "Sales employee", code: "QA-2", department: "Sales", joiningDate: "2020-01-01", is_enabled: true },
  { _id: id(3), company, name: "Future joiner", code: "QA-3", department: "Sales", joiningDate: "2026-12-15", is_enabled: true },
  { _id: id(4), company, name: "Disabled", code: "QA-4", department: "Engineering", joiningDate: "2020-01-01", is_enabled: false },
  { _id: id(5), company: otherCompany, name: "Foreign", department: "Engineering", joiningDate: "2020-01-01", is_enabled: true },
];
const histories = users.slice(1).map((user) => ({ company: user.company, employee: user._id, department: sales, departmentNameSnapshot: user.department, reportingManager: manager, effectiveFrom: new Date(user.joiningDate) }));
const leaves = [
  { _id: id(140), company, employee: id(1), status: "approved", leaveUnit: "days", fromDate: "2026-12-09", toDate: "2026-12-10", dayBreakdown: [{ attendanceDate: "2026-12-09", chargedUnits: 1, portion: "full" }, { attendanceDate: "2026-12-10", chargedUnits: 0.5, portion: "first_half" }] },
  { _id: id(141), company, employee: id(1), status: "submitted", leaveUnit: "days", fromDate: "2026-12-11", toDate: "2026-12-11", dayBreakdown: [{ attendanceDate: "2026-12-11", chargedUnits: 1, portion: "full" }] },
];
const originals: Array<() => void> = [];
let queries = 0, selectedFields = "";
function same(a: any, b: any): boolean { return b === null ? a == null : String(a?._id || a) === String(b?._id || b); }
function matches(row: any, match: any): boolean {
  return Object.entries(match).every(([key, value]: [string, any]) => {
    if (key === "$or") return value.some((part: any) => matches(row, part));
    if (key === "$and") return value.every((part: any) => matches(row, part));
    const actual = row[key];
    if (value instanceof RegExp) return value.test(String(actual || ""));
    if (value && typeof value === "object" && !(value instanceof Date) && !(value instanceof mongoose.Types.ObjectId)) {
      return Object.entries(value).every(([op, expected]: [string, any]) => {
        if (op === "$in") return expected.some((item: any) => same(actual, item));
        if (op === "$ne") return !same(actual, expected);
        const a = actual instanceof Date || expected instanceof Date ? new Date(actual).getTime() : String(actual || "");
        const b = actual instanceof Date || expected instanceof Date ? new Date(expected).getTime() : String(expected || "");
        return op === "$lte" ? a <= b : op === "$gte" ? a >= b : op === "$gt" ? a > b : false;
      });
    }
    return same(actual, value);
  });
}
function mock(model: any, method: string, fn: any) {
  const before = model[method]; originals.push(() => { model[method] = before; }); model[method] = fn;
}
function records(model: any, rows: any[]) {
  mock(model, "find", (match: any) => {
    queries++; let values = rows.filter(row => matches(row, match)), limit = Infinity;
    const q: any = { select: (fields: string) => { if (model === User) selectedFields = fields; return q; }, sort: (sort: any) => { const key = Object.keys(sort)[0]; values = [...values].sort((a, b) => String(a[key]).localeCompare(String(b[key])) * sort[key]); return q; }, limit: (n: number) => { limit = n; return q; }, lean: async () => values.slice(0, limit) };
    return q;
  });
  mock(model, "exists", async (match: any) => rows.find(row => matches(row, match)) || null);
  mock(model, "distinct", async (field: string, match: any) => rows.filter(row => matches(row, match)).map(row => row[field]));
}
async function call(handler: any, query: any, user = actor) {
  let body: any, error: any;
  await handler({ user, query }, { json: (value: any) => { body = value; } }, (value: any) => { error = value; });
  return { body, error };
}
const period = { fromDate: "2026-12-01", toDate: "2026-12-31" };
async function main() {
  try {
    records(User, users); records(Department, departments); records(Location, locations); records(History, histories);
    records(Assignment, [{ company, resourceType: "work_schedule", scopeType: "company", scopeId: null, resource: schedule, effectiveFrom: new Date("2020-01-01") }]);
    records(Schedule, [{ _id: schedule, company, schedule, status: "published", effectiveFrom: new Date("2020-01-01"), versionNumber: 1, rules: { workingDays: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], saturdayRule: "all_off", startTime: "09:00", endTime: "18:00", unpaidBreakMinutes: 60, timezone: "Asia/Kolkata", defaultWorkMode: "remote" } }]);
    records(Holiday, []); records(Leave, leaves); records(Remote, []);
    mock(dayContext, "resolveEmployeeDayContext", async (input: any) => ({ attendanceDate: input.attendanceDate, timezone: "Pacific/Kiritimati" }));
    const options = await call(getCalendarOptionsService, period);
    assert.equal(options.error, undefined);
    assert.deepEqual(options.body.data.departments.map((d: any) => d.name), ["Engineering", "Sales"]);
    assert.deepEqual(options.body.data.departments[0].teams.map((t: any) => t.name), ["Active team"]);
    assert.deepEqual(options.body.data.locations.map((l: any) => l.name), ["Delhi"]);
    const bootstrap = await call(getCalendarOptionsService, {});
    assert.equal(bootstrap.error, undefined);
    assert.equal(bootstrap.body.data.timezone, "Pacific/Kiritimati");
    assert.equal(bootstrap.body.data.range.fromDate, `${bootstrap.body.data.today.slice(0, 7)}-01`);
    assert.ok(bootstrap.body.data.range.toDate >= bootstrap.body.data.today);
    const unscoped = { ...actor, role: "HR Executive", hrScope: {} };
    // A direct relationship can still grant reportees, but never Organization.
    const noCoverage = await call(getCalendarOptionsService, period, unscoped);
    assert.equal(noCoverage.body.data.scopes.includes("organization"), false);
    assert.match(noCoverage.body.data.scopeNotice, /HR Admin/);
    const alone = await call(getCalendarOptionsService, period, { ...unscoped, _id: id(999) });
    assert.deepEqual(alone.body.data.scopes, ["mine"]); assert.deepEqual(alone.body.data.departments, []); assert.deepEqual(alone.body.data.locations, []);
    assert.equal((await call(getCalendarSummaryService, { ...period, scope: "organization" }, unscoped)).error.statusCode, 403);
    const head = { ...actor, role: "Department Head", department: "Not the headed department" };
    const headOptions = await call(getCalendarOptionsService, period, head);
    assert.deepEqual(headOptions.body.data.departments.map((d: any) => d.name), ["Engineering", "Sales"]);
    assert.equal(calendarOrganizationAccess({ ...head, calendarDepartments: departments.slice(0, 2) }, { department: archived, departmentNameSnapshot: "Engineering" }), false, "A known unheaded/archived ID cannot gain access through a matching old name");
    const headSearch = await call(listCalendarEmployeesService, { ...period, scope: "organization" }, head);
    assert.equal(headSearch.error, undefined); assert.deepEqual(headSearch.body.data.map((e: any) => e.name), ["Fallback", "Sales employee", "Future joiner"]);
    assert.ok(selectedFields.includes("is_enabled"));
    const hr = { ...actor, role: "HR Executive", hrScope: { departments: ["Engineering"] } };
    const hrSearch = await call(listCalendarEmployeesService, { ...period, scope: "organization" }, hr);
    assert.deepEqual(hrSearch.body.data.map((e: any) => e.name), ["Fallback"]);
    const futureDate = await call(listCalendarEmployeesService, { date: "2026-12-01", scope: "organization", search: "Future" });
    assert.deepEqual(futureDate.body.data, []);
    const futureMonth = await call(listCalendarEmployeesService, { ...period, scope: "organization", search: "Future" });
    assert.deepEqual(futureMonth.body.data.map((e: any) => e.name), ["Future joiner"]);
    for (const query of [{ fromDate: "2026-12-01" }, { fromDate: "2026-02-30", toDate: "2026-03-01" }, { fromDate: "2026-01-01", toDate: "2026-12-31" }]) assert.equal((await call(listCalendarEmployeesService, query)).error.statusCode, 400);
    const summary = await call(getCalendarSummaryService, { fromDate: "2026-12-09", toDate: "2026-12-11", scope: "organization", includePending: "true" });
    assert.equal(summary.error, undefined);
    assert.deepEqual(summary.body.data.days.map((d: any) => [d.onLeave, d.wfh]), [[1, 1], [1, 2], [0, 2]]);
    assert.equal(summary.body.data.days[2].pendingLeave, 1);
    assert.equal(summary.body.data.diagnostics.currentAssignmentFallbackEmployees, 1);
    const day = await call(getCalendarDayService, { date: "2026-12-10", scope: "organization" });
    assert.equal(day.error, undefined);
    const fallback = day.body.data.find((r: any) => r.employee.name === "Fallback");
    assert.equal(fallback.officeLocation, "Delhi"); assert.equal(fallback.assignmentSource, "current_assignment_fallback");
    assert.deepEqual(fallback.events.find((e: any) => e.title === "Permanent WFH").portion, "second_half");
    assert.equal(fallback.events.find((e: any) => e.title === "Permanent WFH").units, 0.5);
    const full = await call(getCalendarDayService, { date: "2026-12-09", scope: "organization", category: "wfh" });
    assert.equal(full.body.data.some((r: any) => r.employee.name === "Fallback"), false);
    const noLeavePermission = await call(getCalendarSummaryService, { fromDate: "2026-12-09", toDate: "2026-12-09", scope: "organization" }, { ...actor, permissions: { view_leave_requests: false, view_remote_work_requests: true } });
    assert.equal(noLeavePermission.body.data.days[0].wfh, 1, "Leave suppression must not depend on permission to see private leave details");
    const classification = { expectedWorkMinutes: 480, schedule: { scheduledMinutes: 480 } };
    const approved = (units: number, portion: string, leaveUnit = "days") => ({ request: { status: "approved", leaveUnit }, day: { chargedUnits: units, portion } });
    assert.equal(permanentWfhCoverage([approved(0.5, "first_half"), approved(0.5, "second_half")], classification), null);
    assert.equal(permanentWfhCoverage([approved(8, "full", "hours")], classification), null);
    assert.equal(permanentWfhCoverage([approved(4, "full", "hours")], classification)?.units, 0.5);
    assert.equal(permanentWfhCoverage([approved(0, "full")], classification)?.units, 1);
    assert.equal(permanentWfhCoverage([approved(0.5, "full")], { ...classification, expectedWorkMinutes: 240 }), null);
    // Ordinary day drill-down still returns scheduled staff when no events match.
    records(Schedule, [{ _id: schedule, company, schedule, status: "published", effectiveFrom: new Date("2020-01-01"), versionNumber: 1, rules: { workingDays: ["Tuesday"], startTime: "09:00", endTime: "18:00", timezone: "Asia/Kolkata", defaultWorkMode: "office" } }]);
    const ordinary = await call(getCalendarDayService, { date: "2026-12-08", scope: "organization", category: "all" });
    assert.equal(ordinary.body.pagination.total, 2);
    assert.ok(ordinary.body.data.every((row: any) => row.events.length === 0 && row.dayType === "working_day"));
    assert.equal((await call(getCalendarSummaryService, { ...period, companyId: String(otherCompany) })).error.statusCode, 403);
    assert.equal((await call(getCalendarOptionsService, {}, { ...actor, role: "superadmin" })).error.statusCode, 403);
    const beforeUsers = users.length, beforeHistories = histories.length;
    for (let n = 20; n < 60; n++) {
      users.push({ _id: id(n), company, name: `Bulk ${n}`, code: `QA-${n}`, department: "Sales", joiningDate: "2020-01-01", is_enabled: true });
      histories.push({ company, employee: id(n), department: sales, departmentNameSnapshot: "Sales", reportingManager: manager, effectiveFrom: new Date("2020-01-01") });
    }
    const bounded = await call(listCalendarEmployeesService, { ...period, scope: "organization", search: "Bulk" });
    assert.equal(bounded.body.data.length, 30); assert.equal(new Set(bounded.body.data.map((e: any) => e.id)).size, 30);
    users.splice(beforeUsers); histories.splice(beforeHistories);
    assert.equal(mongoose.connection.readyState, 0);
    console.log(`Calendar QA handlers passed: active filters, HR coverage, normalized aliases, all headed departments, date/range searches, disabled/foreign exclusion, leave/WFH precedence, location fallback, ordinary days, server clock (${queries} mocked queries; no DB connection).`);
  } finally { originals.reverse().forEach(restore => restore()); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
