import assert from "node:assert/strict";
import mongoose from "mongoose";
import AttendanceRecord from "../../schemas/Attendance/AttendanceRecord.schema";
import Regularization from "../../schemas/Attendance/AttendanceRegularizationRequest.schema";
import { listMyAttendanceService } from "./attendance.service";

// Actual history handler, evaluated in memory. No database connection or fixture writes.
const id = (value: number) => new mongoose.Types.ObjectId(value.toString(16).padStart(24, "0"));
const actor: any = { _id: id(1), company: id(2), joiningDate: "2026-12-15", createdAt: "2026-12-01", employmentEndDate: "2026-12-20" };
const rows = [
  [14, "present", 999, false], [15, "present", 480, false], [16, "present", 500, true],
  [17, "absent", 0, true], [18, "incomplete", 20, false], [21, "present", 999, false],
].map(([day, status, workedMinutes, isLate], index) => ({ _id: id(10 + index), company: actor.company, employee: actor._id, attendanceDate: `2026-12-${day}`, status, workedMinutes, isLate }));
rows.push({ ...rows[2], _id: id(30), employee: id(3) }, { ...rows[2], _id: id(31), company: id(4) });
const restores: Array<() => void> = [];
function patch(target: any, key: string, value: any) { const before = target[key]; restores.push(() => { target[key] = before; }); target[key] = value; }
function matches(row: any, match: any): boolean {
  return Object.entries(match).every(([key, value]: [string, any]) => {
    if (value && typeof value === "object" && !(value instanceof mongoose.Types.ObjectId)) return Object.entries(value).every(([operator, expected]: [string, any]) => operator === "$gte" ? row[key] >= expected : operator === "$lte" ? row[key] <= expected : operator === "$in" ? expected.includes(row[key]) : false);
    return String(row[key]) === String(value);
  });
}
function query(input: any[]) {
  let skip = 0, limit = Infinity;
  const chain: any = { sort: () => chain, select: () => chain, skip: (value: number) => { skip = value; return chain; }, limit: (value: number) => { limit = value; return chain; }, lean: async () => input.slice(skip, skip + limit) };
  return chain;
}
function expression(value: any, row: any): any {
  if (typeof value === "string" && value.startsWith("$")) return row[value.slice(1)];
  if (Array.isArray(value)) return value.map(item => expression(item, row));
  if (!value || typeof value !== "object") return value;
  if ("$cond" in value) return expression(value.$cond[expression(value.$cond[0], row) ? 1 : 2], row);
  if ("$eq" in value) { const [left, right] = expression(value.$eq, row); return left === right; }
  if ("$in" in value) { const [left, right] = expression(value.$in, row); return right.includes(left); }
  if ("$or" in value) return value.$or.some((item: any) => expression(item, row));
  throw new Error(`Unexpected aggregate expression: ${JSON.stringify(value)}`);
}
async function call(filters: any, user = actor) {
  let result: any, error: any;
  const res: any = { status: (status: number) => { assert.equal(status, 200); return res; }, json: (data: any) => { result = data; return res; } };
  await listMyAttendanceService({ user, query: filters }, res, (value: any) => { error = value; });
  return { result, error };
}
async function main() {
  try {
    patch(AttendanceRecord, "find", (match: any) => query(rows.filter(row => matches(row, match))));
    patch(AttendanceRecord, "countDocuments", async (match: any) => rows.filter(row => matches(row, match)).length);
    patch(AttendanceRecord, "aggregate", async (pipeline: any[]) => {
      assert.equal(pipeline[0].$match.status, undefined, "Status must not narrow the selected-period summary");
      const selected = rows.filter(row => matches(row, pipeline[0].$match));
      if (!selected.length) return [];
      const summary: any = { _id: null };
      for (const [key, value] of Object.entries(pipeline[1].$group) as Array<[string, any]>) if (key !== "_id") summary[key] = selected.reduce((sum, row) => sum + Number(expression(value.$sum, row) || 0), 0);
      return [summary];
    });
    patch(Regularization, "find", (match: any) => query(matches({ company: actor.company, employee: actor._id, attendanceDate: "2026-12-17" }, match) ? [{ attendanceDate: "2026-12-17", status: "submitted" }] : []));
    const base = { from: "2026-12-01", to: "2026-12-31" };
    const unfiltered = (await call(base)).result;
    assert.equal(unfiltered.summary.recordedDays, 4); assert.equal(unfiltered.summary.presentDays, 2); assert.equal(unfiltered.summary.workedMinutes, 1000);
    assert.equal(unfiltered.summary.exceptionDays, 3, "Late and absent on one day must not count twice");
    assert.deepEqual(unfiltered.employment, { startDate: "2026-12-15", endDate: "2026-12-20" });
    const absent = (await call({ ...base, status: "absent", limit: 1 })).result;
    assert.equal(absent.data.length, 1); assert.equal(absent.pagination.total, 1); assert.deepEqual(absent.summary, unfiltered.summary); assert.equal(absent.data[0].regularization.status, "submitted");
    const emptyStatus = (await call({ ...base, status: "leave" })).result; assert.equal(emptyStatus.data.length, 0); assert.deepEqual(emptyStatus.summary, unfiltered.summary);
    const paged = (await call({ ...base, page: 2, limit: 1 })).result; assert.equal(paged.data.length, 1); assert.equal(paged.pagination.total, 4); assert.deepEqual(paged.summary, unfiltered.summary);
    const before = (await call({ from: "2026-11-01", to: "2026-11-30" })).result; assert.equal(before.summary.recordedDays, 0); assert.equal(before.summary.exceptionDays, 0); assert.deepEqual(before.data, []);
    assert.equal((await call({ ...base, status: "invalid" })).error.statusCode, 400);
    const legacy = (await call(base, { ...actor, joiningDate: null, employmentEndDate: null, createdAt: "2026-12-15", deletedAt: "2026-12-20" })).result; assert.deepEqual(legacy.employment, unfiltered.employment);
    assert.equal(mongoose.connection.readyState, 0);
    console.log("Employee attendance QA passed: unfiltered summaries, unique exceptions, scoped/paged records, correction metadata, inclusive employment bounds, empty/invalid filters and legacy dates. No DB connection.");
  } finally { restores.reverse().forEach(restore => restore()); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
