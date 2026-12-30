import mongoose from "mongoose";
import { applyRoster, publishedRoster, PublishedShift } from "../roster/publishedRoster";
import { NextFunction, Response } from "express";
import { generateError } from "../../config/Error/functions";
import User from "../../schemas/User/User";
import Department from "../../schemas/Department/Department.schema";
import OfficeLocation from "../../schemas/OfficeLocation/OfficeLocation.schema";
import EmployeeAssignmentHistory from "../../schemas/EmployeeAssignment/EmployeeAssignmentHistory.schema";
import WorkforcePolicyAssignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import AttendancePolicyVersion from "../../schemas/WorkforcePolicy/AttendancePolicyVersion.schema";
import WorkScheduleVersion from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import HolidayCalendarVersion from "../../schemas/WorkforcePolicy/HolidayCalendarVersion.schema";
import LeaveRequest from "../../schemas/Leave/LeaveRequest.schema";
import RemoteWorkRequest from "../../schemas/Request/RemoteWorkRequest.schema";
import { getEmployeeRequestActor, resolveEmployeeRequestCompanyId } from "../leave/leaveAccess.utils";
import { parseAttendanceDate } from "../attendance/employeeDayContext.utils";
import { resolveEmployeeDayContext } from "../attendance/employeeDayContext.service";
import { dateInZone } from "../timesheet/timesheet.utils";
import { hasPermission, PERMISSION_KEYS } from "../permissions/permission.utils";
import {
  CalendarCategory, CalendarScope, calendarDates, calendarId, calendarOrganizationAccess,
  calendarEmployeeActive, calendarVisible, calendarRequestEvent, calendarDayClassification,
  calendarRowMatches, canUseOrganizationCalendar, effectiveOn, selectCalendarPolicy, permanentWfhCoverage,
} from "./calendar.utils";

const EMPLOYEE_FIELDS = "_id name code company department team officeLocation reportingManager joiningDate createdAt employmentEndDate deletedAt is_enabled";
const REQUEST_FIELDS = "_id employee employeeNameSnapshot leaveTypeNameSnapshot leaveTypeCodeSnapshot leaveUnit fromDate toDate dayBreakdown dates reason status currentApprovers approver approvalInstance cancellationStatus";

function validId(value: any, label: string) {
  const id = String(value || "").trim();
  if (!mongoose.Types.ObjectId.isValid(id)) throw generateError(`Invalid ${label}`, 400);
  return id;
}

async function context(req: any, singleDate = false) {
  const actor = getEmployeeRequestActor(req);
  if (actor.role === "superadmin") throw generateError("The workforce calendar is available to company accounts only", 403);
  const company = resolveEmployeeRequestCompanyId(actor, req.query.companyId, "calendar");
  if (actor.role === "departmenthead") actor.calendarDepartments = await Department.find({ company, deletedAt: null, departmentHead: actor._id }).select("_id departmentName").lean();
  const scope = String(req.query.scope || "mine") as CalendarScope;
  if (!["mine", "reportees", "organization"].includes(scope)) throw generateError("scope must be mine, reportees, or organization", 400);
  if (scope === "organization" && !canUseOrganizationCalendar(actor)) throw generateError("You cannot view the organization calendar", 403);
  const dates = singleDate ? [parseAttendanceDate(String(req.query.date || "")).dateKey] : calendarDates(String(req.query.fromDate || ""), String(req.query.toDate || ""));
  const filters: any = {};
  for (const key of ["departmentId", "teamId", "officeLocationId", "employeeId"]) {
    if (req.query[key]) filters[key] = validId(req.query[key], key);
  }
  const search = String(req.query.search || "").trim();
  if (search.length > 100) throw generateError("Calendar search is too long", 400);
  filters.search = search;
  const category = String(req.query.category || "all") as CalendarCategory;
  if (!["all", "leave", "wfh", "holiday", "weekly_off"].includes(category)) throw generateError("Invalid calendar category", 400);
  if (req.query.includePending !== undefined && !["true", "false"].includes(String(req.query.includePending))) throw generateError("includePending must be true or false", 400);
  return { actor, company, scope, dates, filters, category, includePending: req.query.includePending === "true" };
}

export async function calendarData(
  company: mongoose.Types.ObjectId,
  dates: string[],
  options: { includeAttendancePolicy?: boolean } = {}
) {
  const from = parseAttendanceDate(dates[0]).date;
  const to = parseAttendanceDate(dates[dates.length - 1]).date;
  const departments: any[] = await Department.find({ company }).select("departmentName teams").lean();
  const resourceTypes = options.includeAttendancePolicy
    ? ["attendance_policy", "work_schedule", "holiday_calendar"]
    : ["work_schedule", "holiday_calendar"];
  const assignments: any[] = await WorkforcePolicyAssignment.find({
    company, resourceType: { $in: resourceTypes }, effectiveFrom: { $lte: to },
    $or: [{ effectiveTo: null }, { effectiveTo: { $gt: from } }],
  }).lean();
  const resources = (type: string) => assignments.filter((item) => item.resourceType === type).map((item) => item.resource);
  const attendancePolicies: any[] = options.includeAttendancePolicy
    ? await AttendancePolicyVersion.find({ company, policy: { $in: resources("attendance_policy") }, status: "published", effectiveFrom: { $lte: to } }).select("policy status effectiveFrom versionNumber").lean()
    : [];
  const schedules: any[] = await WorkScheduleVersion.find({ company, schedule: { $in: resources("work_schedule") }, status: "published", effectiveFrom: { $lte: to } }).select("schedule status effectiveFrom versionNumber rules").lean();
  const holidays: any[] = await HolidayCalendarVersion.find({ company, calendar: { $in: resources("holiday_calendar") }, status: "published", effectiveFrom: { $lte: to } }).select("calendar status effectiveFrom versionNumber timezone holidays").lean();
  const assignmentIndex = new Map<string, any[]>();
  for (const item of assignments) {
    const key = `${item.resourceType}:${item.scopeType}:${calendarId(item.scopeId)}`;
    assignmentIndex.set(key, [...(assignmentIndex.get(key) || []), item]);
  }
  const versionIndex = new Map<string, any[]>();
  const versionGroups: Array<[string, any[]]> = [
    ["work_schedule", schedules],
    ["holiday_calendar", holidays],
  ];
  if (options.includeAttendancePolicy) versionGroups.unshift(["attendance_policy", attendancePolicies]);
  for (const [type, values] of versionGroups) {
    for (const item of values) {
      const key = `${type}:${calendarId(item.policy || item.schedule || item.calendar)}`;
      versionIndex.set(key, [...(versionIndex.get(key) || []), item]);
    }
  }
  const classificationCache = new Map<string, any>();
  const resolutionCache = new Map<string, any>();
  const classify = (employee: any, organization: any, date: string, override?: PublishedShift) => {
    const overrideTypes = options.includeAttendancePolicy
      ? ["attendance_policy", "work_schedule", "holiday_calendar"]
      : ["work_schedule", "holiday_calendar"];
    const hasEmployeeOverride = overrideTypes.some((type) => assignmentIndex.has(`${type}:employee:${calendarId(employee)}`));
    const resolutionKey = `${date}:${calendarId(organization?.department)}:${calendarId(organization?.teamId)}:${calendarId(organization?.officeLocation)}:${hasEmployeeOverride ? calendarId(employee) : ""}`;
    // A roster override belongs to just one employee, not their entire team.
    if (!override && resolutionCache.has(resolutionKey)) return resolutionCache.get(resolutionKey);
    const scopes = [["company", ""], ["employee", calendarId(employee)], ["department", calendarId(organization?.department)], ["team", calendarId(organization?.teamId)], ["location", calendarId(organization?.officeLocation)]];
    const resolve = (type: string) => {
      const candidates = scopes.flatMap(([scope, id]) => scope !== "company" && !id ? [] : assignmentIndex.get(`${type}:${scope}:${id}`) || []);
      const versions = candidates.flatMap((item) => versionIndex.get(`${type}:${calendarId(item.resource)}`) || []);
      return selectCalendarPolicy(candidates, versions, date);
    };
    const attendancePolicy = options.includeAttendancePolicy ? resolve("attendance_policy") : null;
    const schedule = applyRoster(resolve("work_schedule"), override);
    const holiday = resolve("holiday_calendar");
    const key = `${date}:${calendarId(attendancePolicy?.version)}:${calendarId(schedule?.version)}:${calendarId(holiday?.version)}:${override?.kind || "base"}`;
    if (!classificationCache.has(key)) {
      classificationCache.set(key, {
        ...calendarDayClassification(date, schedule, holiday),
        ...(options.includeAttendancePolicy
          ? { attendancePolicyConfigured: Boolean(attendancePolicy?.version) }
          : {}),
        holidayCalendarConfigured: Boolean(holiday?.version),
      });
    }
    const result = classificationCache.get(key);
    if (!override) resolutionCache.set(resolutionKey, result);
    return result;
  };
  return { departments, classify, from, to };
}

export function fallbackOrganization(employee: any, departments: any[], locations: any[] = []) {
  const department = departments.find((item) => calendarId(item) === calendarId(employee.department) || String(item.departmentName).toLowerCase() === String(employee.department || "").toLowerCase());
  const team = department?.teams?.find((item: any) => String(item.name).toLowerCase() === String(employee.team || "").toLowerCase());
  return {
    department: department?._id || null, departmentNameSnapshot: employee.department || "",
    teamId: team?._id || null, teamNameSnapshot: employee.team || "",
    officeLocation: employee.officeLocation || null,
    officeLocationNameSnapshot: employee.officeLocation?.name || locations.find((item) => calendarId(item) === calendarId(employee.officeLocation))?.name || "",
    reportingManager: employee.reportingManager || null, source: "current_user_fallback",
  };
}

// Stream employees in batches; policy configuration is fetched once, not once per employee/day.
async function visitCalendarRows(ctx: Awaited<ReturnType<typeof context>>, visit: (row: any) => boolean | void, employeeSearch = false) {
  const data = await calendarData(ctx.company, ctx.dates);
  let after: any = null;
  const diagnostics = { currentAssignmentFallbackEmployees: 0, missingHistoryEmployees: 0 };
  for (;;) {
    const match: any = { company: ctx.company, role: { $ne: "superadmin" }, is_enabled: { $ne: false } };
    if (ctx.scope === "mine") match._id = ctx.actor._id;
    else if (ctx.filters.employeeId) match._id = new mongoose.Types.ObjectId(ctx.filters.employeeId);
    if (after) match._id = { $gt: after };
    if (ctx.filters.search) {
      const regex = new RegExp(ctx.filters.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      match.$or = [{ name: regex }, { code: regex }];
    }
    const employees: any[] = await User.find(match).select(EMPLOYEE_FIELDS).sort({ _id: 1 }).limit(250).lean();
    if (!employees.length) break;
    const ids = employees.map((item) => item._id);
    const roster = employeeSearch ? null : await publishedRoster(
      ctx.company, ids, ctx.dates[0], ctx.dates[ctx.dates.length - 1]
    );
    const histories: any[] = await EmployeeAssignmentHistory.find({ company: ctx.company, employee: { $in: ids }, effectiveFrom: { $lte: data.to }, $or: [{ effectiveTo: null }, { effectiveTo: { $gt: data.from } }] }).sort({ effectiveFrom: -1 }).lean();
    const hasHistory = new Set((await EmployeeAssignmentHistory.distinct("employee", { company: ctx.company, employee: { $in: ids } })).map(calendarId));
    const fallbackLocationIds = employeeSearch ? [] : [...new Set(employees.filter((item) => !hasHistory.has(calendarId(item)) && !item.deletedAt).map((item) => calendarId(item.officeLocation)).filter(Boolean))];
    const locations: any[] = fallbackLocationIds.length ? await OfficeLocation.find({ company: ctx.company, _id: { $in: fallbackLocationIds } }).select("name").lean() : [];
    const historiesByEmployee = new Map<string, any[]>();
    for (const history of histories) {
      const key = calendarId(history.employee);
      historiesByEmployee.set(key, [...(historiesByEmployee.get(key) || []), history]);
    }
    const requestMatch = { company: ctx.company, employee: { $in: ids }, fromDate: { $lte: ctx.dates[ctx.dates.length - 1] }, toDate: { $gte: ctx.dates[0] }, status: { $in: ["submitted", "manager_approved", "approved"] } };
    const leave: any[] = employeeSearch ? [] : await LeaveRequest.find(requestMatch).select(REQUEST_FIELDS).lean();
    const wfh: any[] = employeeSearch ? [] : await RemoteWorkRequest.find(requestMatch).select(REQUEST_FIELDS).lean();
    const eventsByDay = new Map<string, Array<{ kind: "leave" | "wfh"; request: any; day: any }>>();
    for (const [kind, requests] of [["leave", leave], ["wfh", wfh]] as const) {
      for (const request of requests) for (const day of kind === "leave" ? request.dayBreakdown || [] : request.dates || []) {
        if (day.attendanceDate < ctx.dates[0] || day.attendanceDate > ctx.dates[ctx.dates.length - 1]) continue;
        const key = `${calendarId(request.employee)}:${day.attendanceDate}`;
        eventsByDay.set(key, [...(eventsByDay.get(key) || []), { kind, request, day }]);
      }
    }
    for (const employee of employees) {
      let usedFallback = false;
      let missingHistory = false;
      for (const date of ctx.dates) {
        if (employee.is_enabled === false || !calendarEmployeeActive(employee, date)) continue;
        const history = (historiesByEmployee.get(calendarId(employee)) || []).find((item) => effectiveOn(item, date));
        const organization = history || (!hasHistory.has(calendarId(employee)) && !employee.deletedAt ? fallbackOrganization(employee, data.departments, locations) : null);
        if (!calendarVisible(ctx.actor, ctx.scope, employee, organization, ctx.filters)) continue;
        if (employeeSearch) { if (visit({ employee: { id: calendarId(employee), name: employee.name || "Employee", code: employee.code || "" } })) return diagnostics; break; }
        if (!history && organization) usedFallback = true;
        if (!organization) missingHistory = true;
        const override = roster?.(employee._id, date);
        const classification = organization || override
          ? data.classify(employee, organization, date, override)
          : calendarDayClassification(date, null, null);
        const dailyRequests = eventsByDay.get(`${calendarId(employee)}:${date}`) || [];
        const events = dailyRequests.map(({ kind, request, day }) =>
          calendarRequestEvent(ctx.actor, ctx.scope, employee, organization, kind, request, day)
        ).filter((event) => event && (ctx.includePending || event.status === "approved"));
        const remoteCoverage = permanentWfhCoverage(dailyRequests.filter((item) => item.kind === "leave"), classification);
        if (
          classification.requiresAttendance === true &&
          classification.schedule?.defaultWorkMode === "remote" &&
          remoteCoverage &&
          (ctx.scope !== "organization" || hasPermission(ctx.actor, PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS)) &&
          !events.some((event: any) => event.kind === "wfh" && event.status === "approved")
        ) {
          events.unshift({
            id: `work-schedule:${calendarId(employee)}:${date}`,
            kind: "wfh",
            status: "approved",
            title: "Permanent WFH",
            code: "",
            fromDate: date,
            toDate: date,
            portion: remoteCoverage.portion,
            units: remoteCoverage.units,
            unit: "days",
            reason: "Assigned through the effective work schedule",
            canApprove: false,
            canWithdraw: false,
            cancellationPending: false,
            employee: {
              id: calendarId(employee),
              name: employee.name || "Employee",
              code: employee.code || "",
            },
          });
        }
        const stop = visit({ date, employee: { id: calendarId(employee), name: employee.name || "Employee", code: employee.code || "" },
          department: organization?.departmentNameSnapshot || "", team: organization?.teamNameSnapshot || "", officeLocation: organization?.officeLocationNameSnapshot || "",
          dayType: classification.dayType, holiday: classification.holiday, schedule: classification.schedule,
          events, assignmentSource: history ? "history" : organization ? "current_assignment_fallback" : "missing_history",
          timezone: classification.timezone,
          shiftName: override?.kind === "shift" ? override.name : null,
        });
        if (stop) return diagnostics;
      }
      if (usedFallback) diagnostics.currentAssignmentFallbackEmployees += 1;
      if (missingHistory) diagnostics.missingHistoryEmployees += 1;
    }
    if (ctx.scope === "mine" || ctx.filters.employeeId || employees.length < 250) break;
    after = employees[employees.length - 1]._id;
  }
  return diagnostics;
}

export async function getCalendarSummaryService(req: any, res: Response, next: NextFunction) {
  try {
    const ctx = await context(req);
    const days = new Map(ctx.dates.map((date) => [date, { date, employees: 0, onLeave: 0, wfh: 0, pendingLeave: 0, pendingWfh: 0, weeklyOff: 0, holiday: 0, optionalHoliday: 0, unconfigured: 0, holidays: [] as any[], events: [] as any[] }]));
    const diagnostics = await visitCalendarRows(ctx, (row) => {
      const day = days.get(row.date)!;
      day.employees += 1;
      for (const [kind, field] of [["leave", "onLeave"], ["wfh", "wfh"]] as const) if (row.events.some((event: any) => event.kind === kind && event.status === "approved")) day[field] += 1;
      if (row.events.some((event: any) => event.kind === "leave" && event.status !== "approved")) day.pendingLeave += 1;
      if (row.events.some((event: any) => event.kind === "wfh" && event.status !== "approved")) day.pendingWfh += 1;
      if (row.dayType === "weekly_off") day.weeklyOff += 1;
      if (row.dayType === "unconfigured") day.unconfigured += 1;
      if (row.holiday) {
        if (row.holiday.type === "optional") day.optionalHoliday += 1; else day.holiday += 1;
        let item = day.holidays.find((item: any) => item.name === row.holiday.name && item.type === row.holiday.type && item.isHalfDay === row.holiday.isHalfDay);
        if (!item) { item = { name: row.holiday.name, type: row.holiday.type, isHalfDay: row.holiday.isHalfDay, employees: 0 }; day.holidays.push(item); }
        item.employees += 1;
      }
      if (ctx.scope === "mine") {
        day.events.push(...row.events);
        if (row.schedule.isWorkingDay && row.dayType !== "mandatory_holiday") {
          Object.assign(day, {
            shift: { name: row.shiftName, start: row.schedule.startTime, end: row.schedule.endTime, timezone: row.timezone },
          });
        }
      }
    });
    return res.json({ success: true, data: { scope: ctx.scope, fromDate: ctx.dates[0], toDate: ctx.dates[ctx.dates.length - 1], days: [...days.values()], diagnostics } });
  } catch (error) { next(error); }
}

export async function getCalendarDayService(req: any, res: Response, next: NextFunction) {
  try {
    const ctx = await context(req, true);
    const parseInteger = (value: any, fallback: number, max: number) => {
      const result = value === undefined ? fallback : Number(value);
      if (!Number.isSafeInteger(result) || result < 1 || result > max) throw generateError("Invalid calendar pagination", 400);
      return result;
    };
    const page = parseInteger(req.query.page, 1, 100000);
    const limit = parseInteger(req.query.limit, 20, 50);
    const skip = (page - 1) * limit;
    let total = 0;
    const items: any[] = [];
    await visitCalendarRows(ctx, (row) => {
      if (!(ctx.scope === "mine" && ctx.category === "all") && !calendarRowMatches(row, ctx.category, ctx.includePending)) return;
      row.events = row.events.filter((event: any) => ctx.category === "all" || !["leave", "wfh"].includes(ctx.category) || event.kind === ctx.category);
      if (total >= skip && items.length < limit) items.push(row);
      total += 1;
    });
    return res.json({ success: true, data: items, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } });
  } catch (error) { next(error); }
}

export async function listCalendarEmployeesService(req: any, res: Response, next: NextFunction) {
  try {
    const rangeSearch = req.query.fromDate !== undefined || req.query.toDate !== undefined;
    const ctx = await context(req, !rangeSearch);
    const items: any[] = [];
    await visitCalendarRows(ctx, (row) => { items.push(row.employee); return items.length >= 30; }, true);
    return res.json({ success: true, data: items });
  } catch (error) { next(error); }
}

export async function getCalendarOptionsService(req: any, res: Response, next: NextFunction) {
  try {
    let clock: { today: string; timezone: string; range: { fromDate: string; toDate: string } } | undefined;
    if (req.query.fromDate === undefined && req.query.toDate === undefined) {
      const actor = getEmployeeRequestActor(req);
      if (actor.role === "superadmin") throw generateError("The workforce calendar is available to company accounts only", 403);
      const company = resolveEmployeeRequestCompanyId(actor, req.query.companyId, "calendar");
      const now = new Date();
      let current = await resolveEmployeeDayContext({ companyId: company, employeeId: actor._id, attendanceDate: now.toISOString().slice(0, 10) });
      let timezone = current.timezone || "UTC";
      const localDate = dateInZone(now, timezone);
      if (localDate !== current.attendanceDate) {
        current = await resolveEmployeeDayContext({ companyId: company, employeeId: actor._id, attendanceDate: localDate });
        timezone = current.timezone || timezone;
      }
      const today = dateInZone(now, timezone), fromDate = `${today.slice(0, 7)}-01`;
      const end = new Date(`${fromDate}T00:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
      clock = { today, timezone, range: { fromDate, toDate: end.toISOString().slice(0, 10) } };
    }
    const ctx = await context(clock ? { ...req, query: { ...req.query, ...clock.range } } : req);
    const scopes: CalendarScope[] = ["mine"];
    const reportee = await User.exists({ company: ctx.company, reportingManager: ctx.actor._id, deletedAt: null, is_enabled: { $ne: false }, _id: { $ne: ctx.actor._id } });
    const historicalReportee = await EmployeeAssignmentHistory.exists({ company: ctx.company, reportingManager: ctx.actor._id, effectiveFrom: { $lte: parseAttendanceDate(ctx.dates[ctx.dates.length - 1]).date }, $or: [{ effectiveTo: null }, { effectiveTo: { $gt: parseAttendanceDate(ctx.dates[0]).date } }] });
    if (reportee || historicalReportee) scopes.push("reportees");
    if (canUseOrganizationCalendar(ctx.actor)) scopes.push("organization");
    const allDepartments: any[] = scopes.length > 1 ? await Department.find({ company: ctx.company, deletedAt: null }).select("departmentName teams").sort({ departmentName: 1 }).lean() : [];
    const reporteeAssignments: any[] = scopes.includes("reportees") && !scopes.includes("organization")
      ? await EmployeeAssignmentHistory.find({ company: ctx.company, reportingManager: ctx.actor._id, effectiveFrom: { $lte: parseAttendanceDate(ctx.dates[ctx.dates.length - 1]).date }, $or: [{ effectiveTo: null }, { effectiveTo: { $gt: parseAttendanceDate(ctx.dates[0]).date } }] }).select("department departmentNameSnapshot teamId officeLocation").lean() : [];
    const currentReportees: any[] = scopes.includes("reportees") && !scopes.includes("organization")
      ? await User.find({ company: ctx.company, reportingManager: ctx.actor._id, deletedAt: null, is_enabled: { $ne: false } }).select("department team officeLocation").lean() : [];
    const departmentAllowed = (department: any) => {
      if (!scopes.includes("organization")) return reporteeAssignments.some((item) => calendarId(item.department) === calendarId(department)) || currentReportees.some((item) => String(item.department).toLowerCase() === String(department.departmentName).toLowerCase());
      if (["admin", "hradmin"].includes(ctx.actor.role)) return true;
      if (ctx.actor.role === "departmenthead") return ctx.actor.calendarDepartments.some((item: any) => calendarId(item) === calendarId(department));
      const names = ctx.actor.hrScope?.departments || [];
      return names.some((name: string) => String(name || "").trim().toLowerCase() === String(department.departmentName).trim().toLowerCase());
    };
    const departments = scopes.length > 1 ? allDepartments.filter(departmentAllowed).map((department) => ({
      id: calendarId(department), name: department.departmentName,
      teams: (department.teams || []).filter((team: any) => team.isActive !== false && (!scopes.includes("organization") || ctx.actor.role !== "hr" || !(ctx.actor.hrScope?.teams || []).length || ctx.actor.hrScope.teams.some((name: string) => name.trim().toLowerCase() === team.name.trim().toLowerCase()))).map((team: any) => ({ id: calendarId(team), name: team.name })),
    })) : [];
    const locationMatch: any = { company: ctx.company, deletedAt: null, is_active: true };
    if (ctx.actor.role === "hr" && (ctx.actor.hrScope?.officeLocations || []).length) locationMatch._id = { $in: ctx.actor.hrScope.officeLocations };
    if (!scopes.includes("organization")) locationMatch._id = { $in: [...reporteeAssignments, ...currentReportees].map((item) => item.officeLocation).filter(Boolean) };
    const locations = scopes.length > 1 ? (await OfficeLocation.find(locationMatch).select("name").sort({ name: 1 }).lean()).map((location) => ({ id: calendarId(location), name: location.name })) : [];
    const scopeNotice = ctx.actor.role === "hr" && !canUseOrganizationCalendar(ctx.actor)
      ? "Organization calendar access is unavailable. Ask an HR Admin to configure your HR department coverage and calendar view permissions. Your own planner and any direct reportees remain available."
      : undefined;
    return res.json({ success: true, data: { scopes, departments, locations, ...clock, scopeNotice } });
  } catch (error) { next(error); }
}
