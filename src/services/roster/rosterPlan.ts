import { ClientSession, Types } from "mongoose";
import { generateError } from "../../config/Error/functions";
import History from "../../schemas/EmployeeAssignment/EmployeeAssignmentHistory.schema";
import { RosterChoice, RosterDay } from "../../schemas/WorkforcePolicy/RosterDay.schema";
import Assignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import Schedule from "../../schemas/WorkforcePolicy/WorkSchedule.schema";
import Version from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import { classifyEmployeeDay } from "../attendance/employeeDayContext.utils";
import {
  calendarEmployeeActive, calendarOrganizationAccess, effectiveOn, selectCalendarPolicy,
} from "../calendar/calendar.utils";
import { dateInZone } from "../timesheet/timesheet.utils";
import { loadRosterGuards } from "./rosterGuards";

export type Person = {
  _id: Types.ObjectId;
  name: string;
  code?: string;
  department?: string;
  team?: string;
  officeLocation?: Types.ObjectId;
};

/** Apply historical HR scope as well as the current employee filter. */
export function canSeeRosterDate(actor: any, person: Person, history: unknown) {
  return calendarOrganizationAccess(actor, history || {
    departmentNameSnapshot: person.department,
    teamNameSnapshot: person.team,
    officeLocation: person.officeLocation,
  });
}

/** Return just what the grid and history need. Never expose the raw version document. */
export function shiftLabel(choice?: RosterChoice | null) {
  if (!choice) return null;
  if (choice.kind === "default") return { kind: "default", name: "Restore default" };
  if (choice.kind === "off") return { kind: "off", name: "Weekly off" };

  return {
    kind: choice.kind,
    name: choice.name,
    scheduleId: choice.schedule,
    versionNumber: choice.versionNumber,
    start: choice.rules?.startTime,
    end: choice.rules?.endTime,
    timezone: choice.rules?.timezone,
    workMode: choice.rules?.defaultWorkMode,
  };
}

/**
 * Resolve one page of people in batches. Only fetch individual assignments for
 * this page and use the same effective-date and priority rules as Calendar.
 */
export async function loadRosterPlan(
  company: Types.ObjectId,
  actor: any,
  people: Person[],
  dates: string[],
  canManage: boolean,
  session: ClientSession | null = null
) {
  const ids = people.map(person => person._id);
  const from = new Date(dates[0]);
  const to = new Date(dates[dates.length - 1]);
  const during = {
    company,
    effectiveFrom: { $lte: to },
    $or: [{ effectiveTo: null }, { effectiveTo: { $gt: from } }],
  };

  const histories = await History.find({ ...during, employee: { $in: ids } })
    .session(session).sort({ effectiveFrom: -1 })
    .select("employee department departmentNameSnapshot teamId teamNameSnapshot officeLocation effectiveFrom effectiveTo")
    .lean();

  const assignments = await Assignment.find({
    ...during,
    resourceType: "work_schedule",
    $and: [{ $or: [
      { scopeType: "company" },
      { scopeType: "employee", scopeId: { $in: ids } },
      { scopeType: "department", scopeId: { $in: histories.map(h => h.department).filter(Boolean) } },
      { scopeType: "team", scopeId: { $in: histories.map(h => h.teamId).filter(Boolean) } },
      { scopeType: "location", scopeId: { $in: [
        ...people.map(p => p.officeLocation), ...histories.map(h => h.officeLocation),
      ].filter(Boolean) } },
    ] }],
  }).session(session).select("scopeId scopeType resource effectiveFrom effectiveTo").lean();

  const schedules = await Schedule.find({
    company,
    $or: [
      { _id: { $in: assignments.map(a => a.resource) } },
      ...(canManage ? [{ status: "active" }] : []),
    ],
  }).session(session).select("name code status").sort({ name: 1, _id: 1 }).lean();

  const versions = await Version.find({
    company,
    schedule: { $in: schedules.map(s => s._id) },
    status: "published",
    effectiveFrom: { $ne: null, $lte: to },
  }).session(session).select("schedule versionNumber status effectiveFrom rules")
    .sort({ effectiveFrom: -1, versionNumber: -1 }).lean();

  const scheduleIndex = new Map(schedules.map(s => [String(s._id), s]));
  const versionsBySchedule = new Map<string, typeof versions>();
  for (const version of versions) {
    const key = String(version.schedule);
    if (!versionsBySchedule.has(key)) versionsBySchedule.set(key, []);
    versionsBySchedule.get(key)!.push(version);
  }

  const rows = await RosterDay.find({ company, employee: { $in: ids }, date: { $in: dates } })
    .session(session).lean();
  const saved = new Map(rows.map(row => [`${row.employee}:${row.date}`, row]));
  const guard = await loadRosterGuards(company, ids, dates, session);
  const now = new Date();
  const todayByZone = new Map<string, string>();

  function today(zone = "UTC") {
    if (!todayByZone.has(zone)) todayByZone.set(zone, dateInZone(now, zone));
    return todayByZone.get(zone)!;
  }

  /** Capture a stable label and timings, even if the template changes later. */
  function snapshot(version: typeof versions[number], kind: "shift" | "off"): RosterChoice {
    const schedule = scheduleIndex.get(String(version.schedule))!;
    return {
      kind,
      schedule: version.schedule,
      version: version._id,
      versionNumber: version.versionNumber,
      effectiveFrom: version.effectiveFrom!,
      name: schedule.name,
      code: schedule.code,
      rules: version.rules,
    };
  }

  function cell(person: Person, date: string) {
    const employee = String(person._id);
    const history = histories.find(h => String(h.employee) === employee && effectiveOn(h, date));
    if (!canSeeRosterDate(actor, person, history)) return null;

    const scopes: Record<string, string> = {
      company: "",
      employee,
      department: String(history?.department || ""),
      team: String(history?.teamId || ""),
      location: String(history?.officeLocation || person.officeLocation || ""),
    };
    const candidates = assignments.filter(a => scopes[a.scopeType] === String(a.scopeId || ""));
    const matchingVersions = candidates.flatMap(a => versionsBySchedule.get(String(a.resource)) || []);
    const base = selectCalendarPolicy(candidates, matchingVersions, date)?.version;
    const workingDay = classifyEmployeeDay({ attendanceDate: date, workScheduleVersion: base }).schedule.isWorkingDay;
    const fallback = base ? snapshot(base, workingDay ? "shift" : "off") : null;
    const row = saved.get(`${employee}:${date}`);
    const current = row?.published || fallback;
    const zone = current?.rules?.timezone || fallback?.rules?.timezone;
    let blocked = guard(employee, date);
    if (!calendarEmployeeActive(person, date)) blocked = "Outside employment dates";
    else if (date < today(zone)) blocked = "Past date";

    /** Validate edits against the target date, including copied patterns. */
    function resolve(kind: RosterChoice["kind"], scheduleId?: string): RosterChoice {
      if (blocked) throw generateError(`${person.name}, ${date}: ${blocked}`, 409);
      if (kind === "default") {
        if (!row?.published) throw generateError("No published override to restore", 409);
        if (!fallback) throw generateError("Assign a default schedule before restoring it", 409);
        return { kind };
      }

      if (kind === "off") {
        const source = fallback || current;
        if (!source) throw generateError(`${person.name}: assign a schedule before setting a weekly off`, 422);
        return { ...source, kind };
      }

      const schedule = scheduleIndex.get(String(scheduleId));
      const version = versionsBySchedule.get(String(scheduleId))?.find(v => effectiveOn(v, date));
      if (schedule?.status !== "active" || !version) {
        throw generateError(`Choose an active shift published for ${date}`, 422);
      }
      if (date < today(version.rules.timezone)) throw generateError("Cannot assign a shift in the past", 409);
      return snapshot(version, kind);
    }

    return { row, fallback, blocked, resolve };
  }

  const options = canManage ? schedules
    .filter(s => s.status === "active" && versionsBySchedule.has(String(s._id)))
    .map(s => ({ id: s._id, name: s.name, code: s.code })) : [];

  return { cell, options };
}
