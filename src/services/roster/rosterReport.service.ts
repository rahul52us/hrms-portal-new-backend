import { NextFunction, Response } from "express";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { Types } from "mongoose";
import User from "../../schemas/User/User";
import { ensurePolicyManager } from "../workforcePolicy/workforcePolicy.utils";
import { rosterEmployeeFields, rosterPage, rosterQuery } from "./roster.service";
import { loadRosterPlan, Person } from "./rosterPlan";

type ReportQuery = Awaited<ReturnType<typeof rosterQuery>>;
type ReportDay = NonNullable<ReturnType<Awaited<ReturnType<typeof loadRosterPlan>>["reportDay"]>>;

/** Scheduled hours are net of unpaid breaks and mandatory holidays, not attendance or payroll hours. */
async function reportBatch(query: ReportQuery, people: Person[]) {
  if (!people.length) return [];
  const { actor, company, dates } = query;
  const plan = await loadRosterPlan(company, actor, people, dates, false, null, "report");

  return people.map(person => {
    const days = dates.map(date => plan.reportDay(person, date)).filter((day): day is ReportDay => !!day);
    const shifts = days.filter(day => day.shift?.kind === "shift" && day.dayType !== "mandatory_holiday");
    return {
      id: person._id, name: person.name, code: person.code, days,
      shifts: shifts.length,
      overnight: shifts.filter(day => day.shift?.start && day.shift.end && day.shift.end < day.shift.start).length,
      weeklyOffs: days.filter(day => day.shift?.kind === "off" && day.dayType !== "mandatory_holiday").length,
      holidays: days.filter(day => day.dayType === "mandatory_holiday").length,
      unassigned: days.filter(day => day.source === "unassigned").length,
      overrides: days.filter(day => day.source === "roster").length,
      expectedMinutes: days.reduce((sum, day) => sum + (day.expectedMinutes ?? 0), 0),
    };
  });
}

export async function rosterReport(req: any, res: Response, next: NextFunction) {
  try {
    const query = await rosterPage(req);
    const { people, page, pages, total, canManage } = query;
    const employees = await reportBatch(query, people);
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ success: true, data: { employees, page, pages, total, canExport: canManage } });
  } catch (error) {
    next(error);
  }
}

/** Neutralize spreadsheet formulas, including values prefixed with whitespace. */
function csvRow(values: unknown[]) {
  return values.map(value => {
    const text = String(value ?? "");
    const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(",") + "\r\n";
}

/** Stream all matching employees in stable ID order, without accumulating the whole file. */
async function* csvBatches(query: ReportQuery) {
  const batchSize = 100;
  let after: Types.ObjectId | undefined;
  yield "\uFEFF" + csvRow([
    "Employee code", "Employee", "Date", "Source", "Roster revision", "Schedule", "Version",
    "Shift type", "Start", "End", "Ends next day", "Timezone", "Work mode", "Day type",
    "Holiday", "Expected minutes",
  ]);

  for (;;) {
    const match = { ...query.match };
    if (after) match._id = { $gt: after };
    const people = await User.find(match).sort({ _id: 1 }).select(rosterEmployeeFields)
      .limit(batchSize).lean<Person[]>();
    const employees = await reportBatch(query, people);
    for (const employee of employees) {
      const rows = employee.days.map(day => {
        const shift = day.shift;
        const working = shift?.kind === "shift";
        return csvRow([
          employee.code, employee.name, day.date, day.source, day.publishedRevision, shift?.name, shift?.versionNumber,
          working ? "Shift" : shift ? "Weekly off" : "Unassigned", shift?.start, shift?.end,
          working && shift.start && shift.end ? (shift.end < shift.start ? "Yes" : "No") : "",
          shift?.timezone, shift?.workMode, day.dayType.replace(/_/g, " "), day.holiday, day.expectedMinutes,
        ]);
      });
      if (rows.length) yield rows.join("");
    }
    if (people.length < batchSize) return;
    after = people[people.length - 1]._id;
  }
}

export async function exportRosterReport(req: any, res: Response, next: NextFunction) {
  try {
    const query = await rosterQuery(req);
    ensurePolicyManager(req);
    const { dates } = query;
    const filename = "roster-" + dates[0] + "-to-" + dates[dates.length - 1] + ".csv";
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="' + filename + '"');
    await pipeline(Readable.from(csvBatches(query)), res);
  } catch (error) {
    if (!res.headersSent) next(error);
    else res.destroy();
  }
}
