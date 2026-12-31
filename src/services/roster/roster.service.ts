import { NextFunction, Response } from "express";
import mongoose, { Types } from "mongoose";
import { generateError } from "../../config/Error/functions";
import User from "../../schemas/User/User";
import History from "../../schemas/EmployeeAssignment/EmployeeAssignmentHistory.schema";
import { RosterChoice, RosterDay, RosterEvent } from "../../schemas/WorkforcePolicy/RosterDay.schema";
import { parseAttendanceDate } from "../attendance/employeeDayContext.utils";
import { calendarDates } from "../calendar/calendar.utils";
import { createRequestNotifications } from "../notification/notification.service";
import { hasPermission, PERMISSION_KEYS } from "../permissions/permission.utils";
import { workforceEmployeeReadScope } from "../workforcePolicy/workforcePolicyReadScope";
import {
  ensurePolicyManager, ensurePolicyViewer, escapeRegex, getPolicyActor, getPolicyActorId,
  normalizeRole, resolvePolicyCompany, validateObjectId, WORKFORCE_ROLE_PATTERN,
} from "../workforcePolicy/workforcePolicy.utils";
import { canSeeRosterDate, loadRosterPlan, Person, shiftLabel } from "./rosterPlan";
import { RosterRotation } from "../../schemas/WorkforcePolicy/RosterRotation.schema";
import { activeRotation, createPattern, rotationStep } from "./rosterRotation";
import { lockSchedules, minimumRestMinutes, ShiftChange } from "./rosterRest";

export const rosterEmployeeFields = "_id name code department team officeLocation joiningDate createdAt employmentEndDate";
const pageSize = 20;
const staleMessage = "The roster changed. Reload and review the latest shifts before retrying.";
type Action = "draft" | "validate" | "publish" | "discard";
type Target = {
  employeeId: string;
  date: string;
  revision: number;
  kind?: RosterChoice["kind"];
  scheduleId?: string;
};

/** A policy editor can still only schedule people in their own HR coverage. */
async function context(req: any, write = false) {
  ensurePolicyViewer(req);
  if (write) ensurePolicyManager(req);

  const actor = getPolicyActor(req);
  if (normalizeRole(actor.role) === "superadmin") {
    throw generateError("Rosters are only available to company accounts", 403);
  }

  const { companyObjectId: company } = await resolvePolicyCompany(req, req.query.companyId, write);
  if (req.body?.companyId && String(req.body.companyId) !== String(company)) {
    throw generateError("You can only manage your own company's roster", 403);
  }

  const match = {
    company,
    deletedAt: null,
    is_enabled: { $ne: false },
    role: { $regex: WORKFORCE_ROLE_PATTERN },
    ...workforceEmployeeReadScope(actor),
  };
  const canManage = hasPermission(actor, PERMISSION_KEYS.MANAGE_WORKFORCE_POLICIES);
  return { actor, company, match, canManage };
}

export function pageNumber(value: unknown) {
  const page = Number(value ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) {
    throw generateError("Invalid page number", 400);
  }
  return page;
}

/** Planner, report and export share the same employee scope and range limits. */
export async function rosterQuery(req: any) {
  const scope = await context(req);
  const dates = calendarDates(req.query.fromDate, req.query.toDate);
  if (dates.length > 31) throw generateError("Choose at most 31 days", 400);
  const search = String(req.query.search || "").trim();
  if (search.length > 100) throw generateError("Search is too long", 400);
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    scope.match.$or = [{ name: pattern }, { code: pattern }];
  }
  return { ...scope, dates };
}

export async function rosterPage(req: any) {
  const query = await rosterQuery(req);
  const page = pageNumber(req.query.page);
  const [people, total] = await Promise.all([
    User.find(query.match).select(rosterEmployeeFields).sort({ name: 1, _id: 1 })
      .skip((page - 1) * pageSize).limit(pageSize).lean<Person[]>(),
    User.countDocuments(query.match),
  ]);
  return { ...query, people, page, total, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Serve at most one month for a fixed-size page, including inherited shifts. */
export async function listRoster(req: any, res: Response, next: NextFunction) {
  try {
    const { company, actor, canManage, dates, people, page, total, pages } = await rosterPage(req);
    const plan = await loadRosterPlan(company, actor, people, dates, canManage);
    const employees = people.map((person: Person) => ({
      id: person._id,
      name: person.name,
      code: person.code,
      days: dates.map(date => {
        const cell = plan.cell(person, date);
        if (!cell) return { date, blocked: "Outside coverage" };

        return {
          date,
          revision: cell.row?.revision || 0,
          fallback: shiftLabel(cell.fallback),
          published: shiftLabel(cell.row?.published),
          draft: shiftLabel(cell.row?.draft),
          blocked: cell.blocked,
        };
      }),
    }));

    return res.json({
      success: true,
      data: { employees, options: plan.options, canManage, minimumRestMinutes: minimumRestMinutes(),
        page, total, pages },
    });
  } catch (error) {
    next(error);
  }
}

/** Patterns are company-wide templates. Generation still checks every employee/date. */
export async function rotations(req: any, res: Response, next: NextFunction) {
  try {
    const { company } = await context(req, true);
    if (req.method === "GET") {
      const items = await RosterRotation.find({ company, archivedAt: null })
        .select("name effectiveFrom steps").sort({ name: 1 }).lean();
      return res.json({ success: true, data: { items } });
    }

    const actor = getPolicyActorId(req);
    if (req.params.rotationId) {
      const _id = validateObjectId(req.params.rotationId, "rotation");
      const result = await RosterRotation.updateOne({ company, _id, archivedAt: null },
        { $set: { archivedAt: new Date(), archivedBy: actor } });
      if (!result.matchedCount) throw generateError("Rotation is unavailable", 404);
      return res.json({ success: true, data: { _id } });
    }

    const pattern = await createPattern(company, actor, req.body || {});
    return res.status(201).json({ success: true, data: { _id: pattern._id } });
  } catch (error) {
    next(error);
  }
}

/** Use the same employee and historical scope checks as the planner. */
export async function rosterHistory(req: any, res: Response, next: NextFunction) {
  try {
    const { match, company, actor } = await context(req);
    const page = pageNumber(req.query.page);
    const employee = validateObjectId(req.query.employeeId, "employee");
    const { dateKey: date, date: at } = parseAttendanceDate(req.query.date);
    const person = await User.findOne({ ...match, _id: employee }).select(rosterEmployeeFields).lean<Person | null>();
    if (!person) throw generateError("Employee not found", 404);

    const history = await History.findOne({
      company,
      employee,
      effectiveFrom: { $lte: at },
      $or: [{ effectiveTo: null }, { effectiveTo: { $gt: at } }],
    }).sort({ effectiveFrom: -1 }).select("departmentNameSnapshot teamNameSnapshot officeLocation").lean();

    if (!canSeeRosterDate(actor, person, history)) throw generateError("Employee outside your coverage", 403);

    const events = await RosterEvent.find({ company, employee, date })
      .sort({ revision: -1 }).skip((page - 1) * pageSize).limit(pageSize + 1).lean();

    const items = events.slice(0, pageSize).map(event => ({
      action: event.action,
      revision: event.revision,
      previous: shiftLabel(event.previous),
      next: shiftLabel(event.next),
      actor: event.actorName,
      at: event.at,
      reason: event.reason,
    }));
    return res.json({ success: true, data: { items, more: events.length > pageSize } });
  } catch (error) {
    next(error);
  }
}

/** Reject duplicate coordinates, stale or missing revisions and oversized edits. */
export function parseTargets(value: unknown, action: Action): Target[] {
  if (!Array.isArray(value) || !value.length || value.length > 620) {
    throw generateError("Select between 1 and 620 employee dates", 400);
  }

  const seen = new Set<string>();
  const targets = value.map(item => {
    const employeeId = validateObjectId(item?.employeeId, "employee").toLowerCase();
    const date = parseAttendanceDate(item.date).dateKey;
    const key = `${employeeId}:${date}`;
    if (seen.has(key)) throw generateError("Duplicate employee date", 400);
    seen.add(key);

    if (!Number.isSafeInteger(item.revision) || item.revision < 0) {
      throw generateError("A valid revision is required for every date", 400);
    }
    const target: Target = { employeeId, date, revision: item.revision };
    if (action === "draft") {
      if (!["shift", "off", "default"].includes(item.kind)) throw generateError("Invalid roster action", 400);
      target.kind = item.kind;
      if (item.kind === "shift") target.scheduleId = validateObjectId(item.scheduleId, "shift");
    }
    return target;
  });

  const dates = targets.map(item => item.date).sort();
  if (new Set(targets.map(item => item.employeeId)).size > pageSize ||
      calendarDates(dates[0], dates[dates.length - 1]).length > 31) {
    throw generateError("Select at most 20 employees over 31 days", 400);
  }
  return targets;
}

/** Publishing always revalidates the saved draft, never new values from the client. */
export function rosterAction(action: Action) {
  return async (req: any, res: Response, next: NextFunction) => {
    try {
      const { company, actor, match } = await context(req, true);
      const rotationId = req.body?.rotationId;
      if (rotationId && action !== "draft") throw generateError("Rotations generate drafts only", 400);
      const targets = parseTargets(req.body?.entries, rotationId ? "validate" : action);
      const reason = String(req.body.reason || "").trim();
      if (reason.length > 500 || (action === "publish" && reason.length < 3)) {
        throw generateError("Provide a publication reason of 3 to 500 characters", 422);
      }

      const actorId = getPolicyActorId(req);
      const ids = [...new Set(targets.map(t => t.employeeId))];
      const dates = [...new Set(targets.map(t => t.date))].sort();

      await mongoose.connection.transaction(async session => {
        if (action === "publish") await lockSchedules(company, ids, session);
        const rotation = rotationId ? await activeRotation(company, rotationId, session) : null;
        const people: Person[] = await User.find({ ...match, _id: { $in: ids } })
          .session(session).select(rosterEmployeeFields).lean();
        if (people.length !== ids.length) throw generateError("Employee not found or outside your coverage", 403);

        const byId = new Map(people.map(person => [String(person._id), person]));
        const checkRest = action === "validate" || action === "publish";
        const plan = await loadRosterPlan(company, actor, people, dates, true, session, checkRest ? "rest" : "planner");
        const changes: ShiftChange[] = [];
        const events = [];
        const writes = [];
        const at = new Date();

        for (const target of targets) {
          const person = byId.get(target.employeeId)!;
          const cell = plan.cell(person, target.date);
          if (!cell) throw generateError("Employee outside your coverage on this date", 403);

          const { row } = cell;
          if ((row?.revision || 0) !== target.revision) throw generateError(staleMessage, 409);
          if (action !== "draft" && !row?.draft) throw generateError("Select saved drafts only", 409);

          let draft = row?.draft || null;
          let published = row?.published || null;
          if (rotation) {
            if (draft) throw generateError("Review existing drafts before applying a rotation", 409);
            const step = rotationStep(rotation, target.date);
            draft = cell.resolve(step.kind === "off" ? "off" : "shift", step.scheduleId?.toString());
          } else if (action === "draft") {
            draft = cell.resolve(target.kind!, target.scheduleId);
          } else if (action === "discard") {
            // Even a locked day may drop an uncommitted edit. Live data is untouched.
            draft = null;
          } else if (draft) {
            const checked = cell.resolve(draft.kind, draft.schedule?.toString());
            if (String(checked.version) !== String(draft.version)) {
              throw generateError("Shift version changed. Save the affected draft again before publishing.", 409);
            }
            changes.push({ employee: target.employeeId, date: target.date,
              shift: draft.kind === "default" ? cell.fallback : draft });
            if (action === "validate") continue;
            published = draft.kind === "default" ? null : { ...draft, publishedRevision: target.revision + 1 };
            draft = null;
          }

          const identity = { company, employee: person._id, date: target.date };
          const revision = target.revision + 1;
          writes.push({
            updateOne: {
              filter: { ...identity, revision: target.revision },
              update: { $set: { draft, published, revision } },
              upsert: !row,
            },
          });
          events.push({
            ...identity,
            revision,
            actor: actorId,
            actorName: actor.name || "HR",
            action,
            previous: action === "publish" ? row?.published || cell.fallback : row?.draft,
            next: action === "publish" ? published || cell.fallback : draft,
            reason: rotation ? "Rotation: " + rotation.name : reason,
            at,
          });
        }

        if (checkRest) plan.validateRest(changes);
        if (action === "validate") return;
        const result = await RosterDay.bulkWrite(writes, { session });
        if (result.matchedCount + result.upsertedCount !== targets.length) throw generateError(staleMessage, 409);
        await RosterEvent.insertMany(events, { session });

        // One notification per employee per publication, not one per date.
        if (action === "publish") {
          await createRequestNotifications({
            company,
            recipients: ids,
            actor: actorId,
            entityType: "roster",
            entityId: new Types.ObjectId(),
            eventType: "roster.published",
            category: "attendance",
            title: "Your shift roster changed",
            message: "Your schedule has been updated. Open My planner to review your shifts.",
            actionUrl: "/dashboard/calendar",
          }, session);
        }
      });

      return res.json({ success: true, data: { action, count: targets.length } });
    } catch (error: any) {
      next(error?.code === 11000 ? generateError(staleMessage, 409) : error);
    }
  };
}
