import { ClientSession, Types } from "mongoose";
import { RosterChoice, RosterDay } from "../../schemas/WorkforcePolicy/RosterDay.schema";
import { WORK_SCHEDULE_DAYS } from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import type { RosterSnapshot } from "../../schemas/WorkforcePolicy/RosterSnapshot";

/** Batch by employee page so the calendar never needs a query for every cell. */
export async function publishedRoster(
  company: Types.ObjectId,
  employees: Types.ObjectId[],
  from: string,
  to: string,
  session?: ClientSession
) {
  const rows = await RosterDay.find({
    company,
    employee: { $in: employees },
    date: { $gte: from, $lte: to },
    published: { $ne: null },
  }).session(session || null).select("employee date published").lean();

  const index = new Map<string, PublishedShift>();
  for (const row of rows) {
    if (row.published) {
      index.set(`${row.employee}:${row.date}`, {
        ...row.published, employee: row.employee, date: row.date,
      });
    }
  }

  return (employee: unknown, date: string) => index.get(`${employee}:${date}`);
}

export type PublishedShift = RosterChoice & { employee: Types.ObjectId; date: string };

/**
 * A dated shift overrides even the template's weekend rule. Use a fresh rules
 * object: schedule versions can be shared by many employees in one request.
 * Holiday and leave rules are applied separately by the day classifier.
 */
export function applyRoster(defaultSchedule: any, choice?: PublishedShift | null) {
  if (!choice || choice.kind === "default") return defaultSchedule;

  const working = choice.kind === "shift";
  // Older published rows have no revision marker. Do not invent one from a
  // later draft or change the stored timesheet fingerprint for those dates.
  const roster: RosterSnapshot | undefined = choice.publishedRevision ? {
    revision: choice.publishedRevision,
    kind: choice.kind,
    name: choice.name,
    code: choice.code,
    versionNumber: choice.versionNumber,
    startTime: choice.rules?.startTime,
    endTime: choice.rules?.endTime,
    timezone: choice.rules?.timezone,
  } : undefined;
  return {
    assignment: {
      ...(roster ? { roster } : {}),
      resourceType: "work_schedule",
      resource: { _id: choice.schedule, name: choice.name, code: choice.code },
      scopeType: "employee",
      scopeId: choice.employee,
      scopeNameSnapshot: "Roster",
      effectiveFrom: new Date(choice.date),
      effectiveTo: new Date(Date.parse(choice.date) + 86400000),
      source: "roster",
    },
    version: {
      _id: choice.version,
      schedule: choice.schedule,
      versionNumber: choice.versionNumber,
      effectiveFrom: choice.effectiveFrom,
      status: "published",
      rules: {
        ...choice.rules,
        workingDays: working ? [...WORK_SCHEDULE_DAYS] : [],
        saturdayRule: working ? "working" : "all_off",
      },
    },
  };
}
