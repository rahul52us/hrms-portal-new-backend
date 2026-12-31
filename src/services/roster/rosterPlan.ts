import { ClientSession, Types } from "mongoose";
import { generateError } from "../../config/Error/functions";
import History from "../../schemas/EmployeeAssignment/EmployeeAssignmentHistory.schema";
import { RosterChoice, RosterDay } from "../../schemas/WorkforcePolicy/RosterDay.schema";
import Assignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import Schedule from "../../schemas/WorkforcePolicy/WorkSchedule.schema";
import Version from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import HolidayVersion from "../../schemas/WorkforcePolicy/HolidayCalendarVersion.schema";
import { applyRoster } from "./publishedRoster";
import { classifyEmployeeDay } from "../attendance/employeeDayContext.utils";
import {
  calendarEmployeeActive, calendarOrganizationAccess, effectiveOn, selectCalendarPolicy,
} from "../calendar/calendar.utils";
import { addDateDays, dateInZone } from "../timesheet/timesheet.utils";
import { boundaryDays, checkRest, ShiftChange } from "./rosterRest";
import { loadRosterGuards } from "./rosterGuards";

export type Person = {
  _id: Types.ObjectId;
  name: string;
  code?: string;
  department?: string;
  team?: string;
  officeLocation?: Types.ObjectId;
  reportingManager?: Types.ObjectId;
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
    versionId: choice.version,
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
  session: ClientSession | null = null,
  mode: "planner" | "rest" | "report" = "planner"
) {
  const checkNeighbors = mode === "rest";
  const report = mode === "report";
  const ids = people.map(person => person._id);
  const padding = checkNeighbors ? boundaryDays : 0;
  const first = addDateDays(dates[0], -padding);
  const last = addDateDays(dates[dates.length - 1], padding);
  const from = new Date(first);
  const to = new Date(last);
  const during = {
    company,
    effectiveFrom: { $lte: to },
    $or: [{ effectiveTo: null }, { effectiveTo: { $gt: from } }],
  };

  const histories = await History.find({ ...during, employee: { $in: ids } })
    .session(session).sort({ effectiveFrom: -1 })
    .select("employee department departmentNameSnapshot teamId teamNameSnapshot officeLocation reportingManager effectiveFrom effectiveTo")
    .lean();

  const assignments = await Assignment.find({
    ...during,
    resourceType: report ? { $in: ["work_schedule", "holiday_calendar"] } : "work_schedule",
    $and: [{ $or: [
      { scopeType: "company" },
      { scopeType: "employee", scopeId: { $in: ids } },
      { scopeType: "department", scopeId: { $in: histories.map(h => h.department).filter(Boolean) } },
      { scopeType: "team", scopeId: { $in: histories.map(h => h.teamId).filter(Boolean) } },
      { scopeType: "location", scopeId: { $in: [
        ...people.map(p => p.officeLocation), ...histories.map(h => h.officeLocation),
      ].filter(Boolean) } },
    ] }],
  }).session(session).select("resourceType scopeId scopeType resource effectiveFrom effectiveTo").lean();

  // Index by scope once per page. A date has at most five relevant scope keys.
  const byScope = new Map<string, typeof assignments>();
  for (const assignment of assignments) {
    const key = assignment.scopeType + ":" + (assignment.scopeId || "");
    if (!byScope.has(key)) byScope.set(key, []);
    byScope.get(key)!.push(assignment);
  }
  const byEmployee = new Map<string, typeof histories>();
  for (const item of histories) {
    const key = String(item.employee);
    if (!byEmployee.has(key)) byEmployee.set(key, []);
    byEmployee.get(key)!.push(item);
  }
  const resources = (type: string) => assignments.filter(a => a.resourceType === type).map(a => a.resource);
  const holidays = report ? await HolidayVersion.find({
    company, calendar: { $in: resources("holiday_calendar") }, status: "published",
    effectiveFrom: { $ne: null, $lte: to },
  }).session(session).select("calendar versionNumber status effectiveFrom timezone holidays").lean() : [];
  const byCalendar = new Map<string, typeof holidays>();
  for (const version of holidays) {
    const key = String(version.calendar);
    if (!byCalendar.has(key)) byCalendar.set(key, []);
    byCalendar.get(key)!.push(version);
  }

  const schedules = await Schedule.find({
    company,
    $or: [
      { _id: { $in: resources("work_schedule") } },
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

  const rows = await RosterDay.find({ company, employee: { $in: ids }, date: { $gte: first, $lte: last } })
    .session(session).select(report ? "employee date published" : "employee date revision draft published").lean();
  const saved = new Map(rows.map(row => [`${row.employee}:${row.date}`, row]));
  const guard = report ? null : await loadRosterGuards(company, ids, dates, session);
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

  /** Neighbor checks use the live schedule, even over an HR coverage boundary. */
  function scheduleFor(person: Person, date: string) {
    const employee = String(person._id);
    const history = byEmployee.get(employee)?.find(h => effectiveOn(h, date));

    const scopes: Record<string, string> = {
      company: "",
      employee,
      department: String(history?.department || ""),
      team: String(history?.teamId || ""),
      location: String(history?.officeLocation || person.officeLocation || ""),
    };
    const applicable = Object.entries(scopes).flatMap(([type, id]) =>
      type === "company" || id ? byScope.get(type + ":" + id) || [] : []);
    const candidates = applicable.filter(a => a.resourceType === "work_schedule");
    const matchingVersions = candidates.flatMap(a => versionsBySchedule.get(String(a.resource)) || []);
    const base = selectCalendarPolicy(candidates, matchingVersions, date)?.version;
    const workingDay = classifyEmployeeDay({ attendanceDate: date, workScheduleVersion: base }).schedule.isWorkingDay;
    const fallback = base ? snapshot(base, workingDay ? "shift" : "off") : null;
    const row = saved.get(`${employee}:${date}`);
    const current = row?.published || fallback;
    return { row, fallback, current, history, applicable, base };
  }

  /** Reports use live shifts only, applying holidays after the dated override just like attendance. */
  function reportDay(person: Person, date: string) {
    if (!report || !actor || !calendarEmployeeActive(person, date)) return null;
    const { row, current, history, applicable, base } = scheduleFor(person, date);
    if (!canSeeRosterDate(actor, person, history)) return null;

    const calendars = applicable.filter(a => a.resourceType === "holiday_calendar");
    const candidates = calendars.flatMap(a => byCalendar.get(String(a.resource)) || []);
    const holiday = selectCalendarPolicy(calendars, candidates, date)?.version;
    const override = row?.published ? { ...row.published, employee: person._id, date } : null;
    const schedule = applyRoster({ version: base }, override);
    const day = classifyEmployeeDay({
      attendanceDate: date, workScheduleVersion: schedule.version, holidayCalendarVersion: holiday,
    });

    return {
      date, dayType: day.dayType, holiday: day.holiday?.name || null,
      source: override ? "roster" : base ? "default" : "unassigned",
      publishedRevision: override?.publishedRevision || null,
      shift: shiftLabel(current), expectedMinutes: day.expectedWorkMinutes,
    };
  }

  function cell(person: Person, date: string) {
    const employee = String(person._id);
    const { row, fallback, current, history } = scheduleFor(person, date);
    // Self-service supplies only the authenticated employee and verified peers.
    if (actor !== null && !canSeeRosterDate(actor, person, history)) return null;
    const zone = current?.rules?.timezone || fallback?.rules?.timezone;
    if (!guard) throw new Error("Reports cannot edit the roster");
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

    return { row, fallback, current, blocked, resolve, manager: history?.reportingManager || person.reportingManager };
  }

  const lastRequested = dates[dates.length - 1];
  const options = canManage ? schedules
    .filter(s => {
      if (s.status !== "active") return false;
      const version = versionsBySchedule.get(String(s._id))?.find(v => effectiveOn(v, lastRequested));
      // A self-service lookup covers one day. Omit expired alternatives in other timezones.
      return !!version && (actor !== null || lastRequested >= today(version.rules.timezone));
    })
    .map(s => ({ id: s._id, name: s.name, code: s.code })) : [];

  function validateRest(changes: ShiftChange[]) {
    if (!checkNeighbors) throw new Error("Missing roster boundary dates");
    const byId = new Map(people.map(person => [String(person._id), person]));
    const cache = new Map<string, RosterChoice | null>();
    checkRest(changes, (employee, date) => {
      const key = `${employee}:${date}`;
      if (!cache.has(key)) {
        const person = byId.get(employee)!;
        const live = calendarEmployeeActive(person, date) ? scheduleFor(person, date).current : null;
        cache.set(key, live);
      }
      return cache.get(key)!;
    });
  }

  return { cell, options, validateRest, reportDay };
}
