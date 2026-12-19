import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import mongoose from "mongoose";
import Department from "../../schemas/Department/Department.schema";
import OfficeLocation from "../../schemas/OfficeLocation/OfficeLocation.schema";
import User from "../../schemas/User/User";
import History from "../../schemas/EmployeeAssignment/EmployeeAssignmentHistory.schema";
import Record from "../../schemas/Attendance/AttendanceRecord.schema";
import Period from "../../schemas/Attendance/AttendancePeriod.schema";
import Monthly from "../../schemas/Attendance/AttendanceMonthlySummary.schema";
import Device from "../../schemas/Attendance/AttendanceTrustedDevice.schema";
import ImportBatch from "../../schemas/Attendance/AttendanceImportBatch.schema";
import Leave from "../../schemas/Leave/LeaveRequest.schema";
import Wfh from "../../schemas/Request/RemoteWorkRequest.schema";
import Regularization from "../../schemas/Attendance/AttendanceRegularizationRequest.schema";
import Overtime from "../../schemas/Attendance/AttendanceOvertimeReview.schema";
import * as calendar from "../calendar/calendar.service";
import { calendarOrganizationAccess } from "../calendar/calendar.utils";
import { attendanceScopeMatch, resolveAttendanceActorScope } from "./attendanceAccess.service";
import { previewAttendanceImportService, applyAttendanceImportService } from "./attendanceOperations.service";
import { getAttendanceOverviewService, getAttendanceOverviewOptionsService } from "./attendanceOverview.service";
import { getDailyAttendanceReportService, getMonthlyAttendanceReportService, getAttendanceExceptionsReportService, getAttendanceReportsDashboardService, exportAttendanceReportService } from "./attendanceReports.service";
import { listAttendanceTrustedDevicesService, updateAttendanceTrustedDeviceStatusService } from "./attendanceTrustedDevice.service";

// Real handlers with query/transport doubles only. Never connect to or seed a database.
const id = (number: number) => new mongoose.Types.ObjectId(number.toString(16).padStart(24, "0"));
const company = id(1), otherCompany = id(99), actorId = id(2), headId = id(3), date = "2026-12-07";
const permissions = { view_attendance: true, view_attendance_reports: true, export_attendance_reports: true, import_attendance: true, adjust_attendance: true, manage_workforce_policies: true };
const admin: any = { _id: actorId, company, role: "hradmin", effectivePermissions: permissions };
const hr: any = { ...admin, role: "HR Executive", hrScope: { departments: ["Sales"], teams: ["A"], officeLocations: [id(31)] } };
const head: any = { ...admin, _id: headId, role: "Department Head", department: "Unrelated" };
const departments: any[] = [
  { _id: id(10), company, departmentName: "Engineering", departmentHead: headId, teams: [{ _id: id(20), name: "A", isActive: true }, { _id: id(21), name: "Retired", isActive: false }] },
  { _id: id(11), company, departmentName: "Sales", departmentHead: headId, teams: [{ _id: id(22), name: "A" }] },
  { _id: id(12), company, departmentName: "Archived", departmentHead: headId, deletedAt: new Date("2026-01-01"), teams: [] },
  { _id: id(13), company: otherCompany, departmentName: "Foreign", departmentHead: headId, teams: [] },
  { _id: id(14), company, departmentName: "Unrelated", teams: [] },
];
const locations: any[] = [
  { _id: id(30), company, name: "Delhi", is_active: true }, { _id: id(31), company, name: "Mumbai HQ", is_active: true },
  { _id: id(32), company, name: "Inactive", is_active: false }, { _id: id(33), company, name: "Deleted", is_active: true, deletedAt: new Date() },
];
const users: any[] = [[10, 31, "A"], [10, 30, "A"], [11, 31, "B"], [11, 30, "A"], [11, 31, "A"], [14, 31, "A"], [12, 31, "A"]].map(([department, location, team], index) => ({
  _id: id(40 + index), company, role: "user", name: `Employee ${index + 1}`, code: index === 0 ? "000012" : `QA-${index + 1}`,
  department: departments.find(item => String(item._id) === String(id(Number(department))))!.departmentName, team, officeLocation: id(Number(location)), joiningDate: "2020-01-01",
}));
users.push({ ...users[0], _id: id(48), company: otherCompany, code: "FOREIGN" });
const records: any[] = users.map((user, index) => ({
  _id: id(60 + index), company: user.company, employee: user._id, attendanceDate: date,
  department: departments.find(item => item.departmentName === user.department)!._id, departmentNameSnapshot: user.department,
  teamNameSnapshot: user.team, officeLocation: user.officeLocation, status: "present", state: "calculated", workedMinutes: 480,
  isLate: true, lateMinutes: 15, workMode: "office", punchSessions: [], expectedWorkMinutesSnapshot: 480,
}));
const histories = records.map(record => ({ ...record, effectiveFrom: new Date("2020-01-01"), effectiveTo: null }));
const devices = users.map((user, index) => ({ _id: id(100 + index), company: user.company, employee: user._id, status: "pending", deviceHash: "never-return-this" }));
devices.push({ _id: id(150), company, employee: actorId, status: "pending", deviceHash: "own" });
const periods: any[] = [{ company, periodKey: "2026-11", status: "locked", startDate: "2026-10-26", endDate: "2026-11-25" }];
let lockedMonthly = false, deviceWrites = 0, importWrites = 0;
const restores: Array<() => void> = [];
function patch(target: any, key: string, replacement: any) { const old = target[key]; restores.push(() => { target[key] = old; }); target[key] = replacement; }
function equal(left: any, right: any) { return right == null ? left == null : left instanceof Date || right instanceof Date ? new Date(left).getTime() === new Date(right).getTime() : String(left) === String(right); }
function matches(row: any, match: any): boolean {
  return Object.entries(match).every(([key, expected]: [string, any]) => {
    if (key === "$and") return expected.every((part: any) => matches(row, part));
    if (key === "$or") return expected.some((part: any) => matches(row, part));
    const actual = row[key];
    if (expected instanceof RegExp) return expected.test(String(actual || ""));
    if (expected && typeof expected === "object" && !(expected instanceof mongoose.Types.ObjectId) && !(expected instanceof Date)) return Object.entries(expected).every(([operator, value]: [string, any]) => {
      if (operator === "$in") return value.some((candidate: any) => matches({ value: actual }, { value: candidate }));
      if (operator === "$ne") return !equal(actual, value);
      if (operator === "$exists") return (actual !== undefined) === value;
      if (operator === "$gte") return actual >= value;
      if (operator === "$lte") return actual <= value;
      if (operator === "$gt") return actual > value;
      throw new Error(`Unsupported fixture operator ${operator}`);
    });
    return equal(actual, expected);
  });
}
function query(value: any) {
  let skip = 0, limit = Infinity, populateEmployee = false;
  const result = () => {
    if (!Array.isArray(value)) return value;
    return value.slice(skip, skip + limit).map(item => populateEmployee ? { ...item, employee: users.find(user => equal(user._id, item.employee)) || item.employee } : item);
  };
  const q: any = { select: () => q, sort: () => q, session: () => q, skip: (v: number) => { skip = v; return q; }, limit: (v: number) => { limit = v; return q; }, populate: (field: string) => { if (field === "employee") populateEmployee = true; return q; }, lean: async () => result(), then: (resolve: any, reject: any) => Promise.resolve(result()).then(resolve, reject) };
  return q;
}
function expression(input: any, row: any): any {
  if (typeof input === "string" && input.startsWith("$")) return row[input.slice(1)];
  if (Array.isArray(input)) return input.map(value => expression(value, row));
  if (!input || typeof input !== "object") return input;
  if (input.$cond) return expression(input.$cond[expression(input.$cond[0], row) ? 1 : 2], row);
  if (input.$eq) { const [a, b] = expression(input.$eq, row); return equal(a, b); }
  if (input.$or) return input.$or.some((value: any) => expression(value, row));
  throw new Error(`Unsupported fixture expression ${JSON.stringify(input)}`);
}
function aggregate(input: any[], pipeline: any[]): any[] {
  let selected = input.slice();
  for (const stage of pipeline) {
    if (stage.$match) selected = selected.filter(row => matches(row, stage.$match));
    else if (stage.$group) {
      const groups = new Map<string, any>();
      for (const row of selected) {
        const key = expression(stage.$group._id, row), group = groups.get(String(key)) || { _id: key };
        for (const [field, accumulator] of Object.entries(stage.$group) as any[]) if (field !== "_id") group[field] = Number(group[field] || 0) + Number(expression(accumulator.$sum, row) || 0);
        groups.set(String(key), group);
      }
      selected = [...groups.values()];
    } else if (stage.$facet) selected = [Object.fromEntries(Object.entries(stage.$facet).map(([key, stages]) => [key, aggregate(selected, stages as any[])]))];
    else if (stage.$skip !== undefined) selected = selected.slice(stage.$skip);
    else if (stage.$limit !== undefined) selected = selected.slice(0, stage.$limit);
    else if (stage.$count) selected = selected.length ? [{ [stage.$count]: selected.length }] : [];
    else if (!stage.$sort) throw new Error(`Unsupported fixture stage ${JSON.stringify(stage)}`);
  }
  return selected;
}
async function invoke(handler: any, actor = admin, options: any = {}) {
  let body: any, error: any, status = 200, sent: any;
  const res: any = { status: (code: number) => { status = code; return res; }, json: (value: any) => { body = value; return res; }, setHeader: () => res, send: (value: any) => { sent = value; return res; }, end: () => res };
  await handler({ user: actor, query: {}, body: {}, params: {}, ...options }, res, (value: any) => { error = value; });
  if (error) status = error.statusCode;
  return { body, error, status, sent };
}
async function main() {
  const oldTimezone = process.env.TZ;
  try {
    patch(Department, "find", (match: any) => query(departments.filter(row => matches(row, match))));
    patch(OfficeLocation, "find", (match: any) => query(locations.filter(row => matches(row, match))));
    patch(User, "find", (match: any) => query(users.filter(row => matches(row, match))));
    patch(User, "exists", (match: any) => query(users.find(row => matches(row, match)) || null));
    patch(History, "find", (match: any) => query(histories.filter(row => matches(row, match))));
    patch(History, "distinct", async (field: string, match: any) => [...new Set(histories.filter(row => matches(row, match)).map(row => row[field]))]);
    patch(Record, "find", (match: any) => query(records.filter(row => matches(row, match))));
    patch(Record, "countDocuments", async (match: any) => records.filter(row => matches(row, match)).length);
    patch(Record, "aggregate", async (pipeline: any[]) => aggregate(records, pipeline));
    patch(Period, "find", (match: any) => query(periods.filter(row => matches(row, match))));
    patch(Period, "findOne", (match: any) => query(lockedMonthly ? { company, periodKey: match.periodKey, status: "locked", startDate: "2026-12-01", endDate: "2026-12-31", version: 1 } : null));
    patch(Monthly, "find", (match: any) => query(records.map(row => ({ ...row, periodKey: "2026-12", attendancePeriodVersion: 1 })).filter(row => matches(row, match))));
    patch(Monthly, "countDocuments", async (match: any) => records.map(row => ({ ...row, periodKey: "2026-12", attendancePeriodVersion: 1 })).filter(row => matches(row, match)).length);
    for (const model of [Leave, Wfh, Regularization, Overtime]) { patch(model, "find", () => query([])); patch(model, "countDocuments", async () => 0); }
    patch(ImportBatch, "findOne", () => query(null)); patch(ImportBatch, "create", async () => { importWrites++; throw new Error("No import fixture writes expected"); });
    patch(calendar, "calendarData", async () => ({ departments, classify: () => ({ dayType: "working_day", requiresAttendance: true, expectedWorkMinutes: 480, attendancePolicyConfigured: true, holidayCalendarConfigured: true, timezone: "Asia/Kolkata", schedule: { configured: true, startTime: "09:30", endTime: "18:30" } }) }));
    patch(Device, "find", (match: any) => query(devices.filter(row => matches(row, match))));
    patch(Device, "countDocuments", async (match: any) => devices.filter(row => matches(row, match)).length);
    patch(Device, "findOne", (match: any) => query(devices.find(row => matches(row, match)) || null));
    patch(Device, "findOneAndUpdate", (match: any, update: any) => { deviceWrites++; const row = devices.find(item => matches(item, match)); if (row) Object.assign(row, update.$set); return query(row); });

    const csv = Buffer.from(`employeeCode,attendanceDate,status,reason\n000012,2026-11-27,present,Verified test row\n000012,2026-11-26,present,Verified test row\n000012,2026-11-25,present,Locked last date\n000012,2026-10-27,present,Locked prior month date\n000012,2026-10-26,present,Locked first date\n000012,2026-10-25,present,Outside locked cycle\n`);
    for (const timezone of ["Asia/Kolkata", "UTC", "America/Los_Angeles"]) {
      process.env.TZ = timezone;
      const preview = await invoke(previewAttendanceImportService, admin, { file: { originalname: "qa.csv", buffer: csv } });
      assert.equal(preview.error, undefined); assert.equal(preview.body.data.validRows, 3); assert.equal(preview.body.data.invalidRows, 3);
      assert.deepEqual(preview.body.data.sample.map((row: any) => row.attendanceDate), ["2026-11-27", "2026-11-26", "2026-10-25"]);
      assert.equal(preview.body.data.sample[0].employeeCode, "000012");
      assert.deepEqual(preview.body.data.errors.map((row: any) => row.attendanceDate), ["2026-11-25", "2026-10-27", "2026-10-26"]);
    }
    const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet("Import");
    sheet.addRow(["employeeCode", "attendanceDate", "status", "reason"]); sheet.addRow(["000012", new Date("2026-11-27T00:00:00Z"), "present", "XLSX calendar date"]);
    const xlsx = await invoke(previewAttendanceImportService, admin, { file: { originalname: "qa.xlsx", buffer: await workbook.xlsx.writeBuffer() } });
    assert.equal(xlsx.body.data.sample[0].attendanceDate, "2026-11-27");
    const apply = await invoke(applyAttendanceImportService, admin, { body: { idempotencyKey: "isolated-qa-import" }, file: { originalname: "qa.csv", buffer: csv } });
    assert.equal(apply.status, 422); assert.equal(importWrites, 0, "Invalid preview is rechecked before any batch/write");

    const daily = await invoke(getDailyAttendanceReportService, hr, { query: { date, limit: 1 } });
    assert.equal(daily.status, 200); assert.equal(daily.body.data.pagination.total, 1); assert.equal(daily.body.data.items[0].employee.id, String(users[4]._id));
    const noIntersection = { ...hr, hrScope: { ...hr.hrScope, teams: ["Missing team"] } };
    for (const viewer of [noIntersection, { ...hr, hrScope: { departments: [], officeLocations: [id(31)] } }]) {
      const dailyEmpty = await invoke(getDailyAttendanceReportService, viewer, { query: { date } }); assert.equal(dailyEmpty.body.data.pagination.total, 0);
      const overview = await invoke(getAttendanceOverviewService, viewer, { query: { date } }); assert.equal(overview.body.pagination.total, 0);
      const browsers = await invoke(listAttendanceTrustedDevicesService, viewer); assert.equal(browsers.body.pagination.total, 0);
    }
    const explicit = await invoke(getDailyAttendanceReportService, hr, { query: { date, employeeId: String(users[0]._id) } }); assert.equal(explicit.body.data.pagination.total, 0);
    const exceptions = await invoke(getAttendanceExceptionsReportService, hr, { query: { fromDate: date, toDate: date, type: "late_arrival" } }); assert.equal(exceptions.body.data.pagination.total, 1);
    const dashboard = await invoke(getAttendanceReportsDashboardService, hr, { query: { periodKey: "2026-12" } }); assert.equal(dashboard.error, undefined); assert.equal(dashboard.body.data.totals.records, 1);
    const monthly = await invoke(getMonthlyAttendanceReportService, hr, { query: { periodKey: "2026-12" } }); assert.equal(monthly.body.data.pagination.total, 1);
    lockedMonthly = true;
    const locked = await invoke(getMonthlyAttendanceReportService, hr, { query: { periodKey: "2026-12" } }); assert.equal(locked.body.data.source, "locked"); assert.equal(locked.body.data.pagination.total, 1); lockedMonthly = false;
    const exported = await invoke(exportAttendanceReportService, hr, { query: { report: "daily", format: "csv", date } }); assert.equal(exported.error, undefined); assert.ok(String(exported.sent).includes(users[4].name)); assert.ok(!String(exported.sent).includes(users[0].name));
    const xlsxExport = await invoke(exportAttendanceReportService, hr, { query: { report: "daily", format: "xlsx", date } }); assert.equal(xlsxExport.error, undefined);
    const exportedWorkbook = new ExcelJS.Workbook(); await exportedWorkbook.xlsx.load(xlsxExport.sent);
    const exportedValues = JSON.stringify(exportedWorkbook.worksheets.flatMap(worksheet => worksheet.getSheetValues()));
    assert.ok(exportedValues.includes(users[4].name)); assert.ok(!exportedValues.includes(users[0].name));
    assert.equal((await invoke(getDailyAttendanceReportService, hr, { query: { date, companyId: String(otherCompany) } })).status, 403);

    const resolved = await resolveAttendanceActorScope(head, company); assert.equal(resolved.calendarDepartments.length, 2);
    assert.equal(calendarOrganizationAccess(resolved, records[0]), true); assert.equal(calendarOrganizationAccess(resolved, records[4]), true); assert.equal(calendarOrganizationAccess(resolved, records[5]), false);
    assert.equal(matches({ department: null, departmentNameSnapshot: "Sales" }, attendanceScopeMatch(resolved)), true);
    assert.equal(matches({ department: id(14), departmentNameSnapshot: "Sales" }, attendanceScopeMatch(resolved)), false);
    const headOverview = await invoke(getAttendanceOverviewService, head, { query: { date } }); assert.equal(headOverview.body.pagination.total, 5);
    const headReport = await invoke(getDailyAttendanceReportService, head, { query: { date } }); assert.equal(headReport.body.data.pagination.total, 5);
    departments[1].departmentHead = null;
    const reducedHeadReport = await invoke(getDailyAttendanceReportService, head, { query: { date } }); assert.equal(reducedHeadReport.body.data.pagination.total, 2);
    departments[1].departmentHead = headId;
    const options = await invoke(getAttendanceOverviewOptionsService, admin, { query: { date } });
    assert.deepEqual(options.body.data.departments.map((item: any) => item.name), ["Engineering", "Sales", "Unrelated"]); assert.equal(options.body.data.departments[0].teams.length, 1);
    assert.deepEqual(options.body.data.locations.map((item: any) => item.name), ["Delhi", "Mumbai HQ"]);
    const headedOptions = await invoke(getAttendanceOverviewOptionsService, head, { query: { date } }); assert.equal(headedOptions.body.data.departments.length, 2);

    const scopedDevices = await invoke(listAttendanceTrustedDevicesService, hr, { query: { page: 1, limit: 1 } }); assert.equal(scopedDevices.body.pagination.total, 1); assert.equal(scopedDevices.body.data[0].deviceHash, undefined);
    const filteredDevices = await invoke(listAttendanceTrustedDevicesService, hr, { query: { employeeId: String(users[0]._id) } }); assert.equal(filteredDevices.body.pagination.total, 0);
    const secondDevicePage = await invoke(listAttendanceTrustedDevicesService, hr, { query: { page: 2, limit: 1 } }); assert.equal(secondDevicePage.body.pagination.total, 1); assert.equal(secondDevicePage.body.data.length, 0);
    const update = (device: any, status: string, viewer = hr) => invoke(updateAttendanceTrustedDeviceStatusService, viewer, { params: { deviceId: String(device._id) }, body: { status, reason: "Verified browser decision" } });
    assert.equal((await update(devices[0], "trusted")).status, 404); assert.equal((await update(devices[0], "revoked")).status, 404); assert.equal(deviceWrites, 0);
    assert.equal((await update(devices[4], "trusted")).status, 200); assert.equal((await update(devices[4], "revoked")).status, 200); assert.equal(deviceWrites, 2);
    assert.equal((await update(devices[7], "trusted", admin)).status, 404); assert.equal((await update(devices[8], "trusted", admin)).status, 409);
    const headDevices = await invoke(listAttendanceTrustedDevicesService, head); assert.equal(headDevices.body.pagination.total, 5);
    assert.equal((await update(devices[5], "trusted", head)).status, 404);
    assert.equal((await invoke(listAttendanceTrustedDevicesService, { ...admin, role: "user", effectivePermissions: {} })).status, 403);
    assert.equal(mongoose.connection.readyState, 0);
    console.log("Attendance Management QA passed: literal CSV/XLSX dates in three timezones, cutoff-range locks/apply revalidation, HR intersection scope across register/reports/dashboard/live+locked monthly/export, active filter options, multi-department heads and scoped browser list/count/decisions. No DB connection.");
  } finally { if (oldTimezone === undefined) delete process.env.TZ; else process.env.TZ = oldTimezone; restores.reverse().forEach(restore => restore()); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
