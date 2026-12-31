import { NextFunction, Response } from "express";
import mongoose, { ClientSession, Types } from "mongoose";
import { generateError } from "../../config/Error/functions";
import { RosterDay, RosterEvent } from "../../schemas/WorkforcePolicy/RosterDay.schema";
import { RosterRequest, ShiftRequest } from "../../schemas/WorkforcePolicy/RosterRequest.schema";
import {
  approveApprovalInstance, cancelApprovalInstance, createRosterApproval, rejectApprovalInstance,
} from "../approval/approvalEngine.service";
import { parseAttendanceDate } from "../attendance/employeeDayContext.utils";
import { ensureCompanyManagementAccess } from "../company/utils/activityGuards";
import { getEmployeeRequestActor, resolveEmployeeRequestCompanyId } from "../leave/leaveAccess.utils";
import { createRequestNotifications } from "../notification/notification.service";
import { validateObjectId, WORKFORCE_ROLE_PATTERN } from "../workforcePolicy/workforcePolicy.utils";
import { pageNumber } from "./roster.service";
import { requestChoices, validateProposal } from "./rosterEligibility";
import { Person, shiftLabel } from "./rosterPlan";
import { lockSchedules } from "./rosterRest";

const pageSize = 20;
const stale = "This request or schedule changed. Refresh before trying again.";

/** Self-service uses the signed-in employee, not a planner permission or a supplied employee ID. */
async function context(req: any) {
  const actor = getEmployeeRequestActor(req);
  if (!WORKFORCE_ROLE_PATTERN.test(actor.role)) throw generateError("Employee account required", 403);
  const company = resolveEmployeeRequestCompanyId(actor, req.query.companyId, "shift request");
  if (req.body?.companyId && String(req.body.companyId) !== String(company)) {
    throw generateError("Company mismatch", 403);
  }

  await ensureCompanyManagementAccess({
    actor, requestedCompanyId: String(company), actionLabel: "access shift requests",
  });
  return { company, actor };
}

export async function requestOptions(req: any, res: Response, next: NextFunction) {
  try {
    const { company, actor } = await context(req);
    const date = parseAttendanceDate(req.query.date).dateKey;
    const search = String(req.query.search || "").trim();
    if (search.length > 100) throw generateError("Search is too long", 400);
    const data = await requestChoices(company, actor._id, date, pageNumber(req.query.page), search);
    return res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

/** Only the requester and peer see history. A manager sees requests ready for their decision. */
export async function listRequests(req: any, res: Response, next: NextFunction) {
  try {
    const { company, actor } = await context(req);
    const page = pageNumber(req.query.page);
    const scope = req.query.scope || "mine";
    if (!["mine", "approvals"].includes(scope)) throw generateError("Invalid request scope", 400);
    const filter = scope === "approvals"
      ? { company, manager: actor._id, status: "pending" }
      : { company, participants: actor._id };

    const [rows, total] = await Promise.all([
      RosterRequest.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      RosterRequest.countDocuments(filter),
    ]);
    const items = rows.map(row => ({
      id: row._id, revision: row.revision, date: row.date, kind: row.kind, status: row.status,
      requester: row.requesterName, peer: row.peerName, mine: row.requester.equals(actor._id),
      from: shiftLabel(row.from), to: shiftLabel(row.to), reason: row.reason, comment: row.comment,
    }));
    return res.json({ success: true, data: { items, page, total, pages: Math.max(1, Math.ceil(total / pageSize)) } });
  } catch (error) {
    next(error);
  }
}

function note(value: unknown, required: boolean) {
  const message = typeof value === "string" ? value.trim() : "";
  if ((required && message.length < 3) || message.length > 500) {
    throw generateError("Provide a reason of 3 to 500 characters", 422);
  }
  return message;
}

/** Notify the next decision maker, or both participants when the request closes. */
async function notify(request: ShiftRequest, actor: Types.ObjectId, session: ClientSession) {
  const { status, date, company, manager, participants, peer } = request;
  const approval = status === "pending";
  const consent = status === "awaiting_peer";
  const recipients = consent ? [peer!] : approval ? [manager] : [...participants];
  if (status === "withdrawn" && request.approvalInstance) recipients.push(manager);
  const description = consent ? "needs your consent" : approval ? "needs your approval" : "was " + status;

  await createRequestNotifications({
    company, recipients, actor, entityType: "roster_request", entityId: request._id,
    eventType: "roster_request." + status, category: approval ? "approval" : "request",
    title: request.kind === "swap" ? "Shift swap" : "Shift change",
    message: "The shift request for " + date + " " + description + ".",
    actionUrl: "/dashboard/requests?shifts=" + (approval ? "approvals" : "mine"),
  }, session);
}

/** Consent opens one approval for the shared manager; no live shift is changed here. */
async function routeToManager(request: ShiftRequest, person: Person, session: ClientSession) {
  const result = await createRosterApproval({
    company: request.company, requestId: request._id, employee: person, actorId: request.requester, session,
  });
  request.approvalInstance = result.instance._id;
  request.status = "pending";
}

export async function submitRequest(req: any, res: Response, next: NextFunction) {
  try {
    const { company, actor } = await context(req);
    const body = req.body || {};
    const date = parseAttendanceDate(body.date).dateKey;
    if (!["change", "swap"].includes(body.kind)) throw generateError("Choose change or swap", 400);
    const peer = body.kind === "swap" ? new Types.ObjectId(validateObjectId(body.peerId, "coworker")) : undefined;
    const schedule = peer ? undefined : validateObjectId(body.scheduleId, "shift");
    const from = { kind: "shift", version: validateObjectId(body.fromVersionId, "current version") };
    const to = { kind: "shift", schedule, version: validateObjectId(body.toVersionId, "requested version") };
    const reason = note(body.reason, true);

    // This Mongo driver returns the commit result, not the callback's return value.
    let data;
    await mongoose.connection.transaction(async session => {
      const request = new RosterRequest({
        company, date, kind: body.kind, requester: actor._id, peer, reason, from, to,
        participants: peer ? [actor._id, peer] : [actor._id],
        status: peer ? "awaiting_peer" : "pending",
      });
      const { person } = await validateProposal(request, session);
      if (!peer) await routeToManager(request, person, session);
      await request.save({ session });
      await notify(request, actor._id, session);
      data = { id: request._id, revision: request.revision, status: request.status };
    });
    return res.status(201).json({ success: true, data });
  } catch (error: any) {
    next(error?.code === 11000 ? generateError("A shift request is already open for this date.", 409) : error);
  }
}

/** Re-check both rosters and publish both sides of a swap in the approval transaction. */
async function publish(
  request: ShiftRequest, actor: ReturnType<typeof getEmployeeRequestActor>, comment: string, session: ClientSession
) {
  const { company, participants } = request;
  await lockSchedules(company, participants.map(String), session);
  const { edits } = await validateProposal(request, session);
  const approval = await approveApprovalInstance({
    company, requestModel: "RosterRequest", requestId: request._id, actor, comment, session,
  });
  if (!approval.finalApproved) throw generateError("Approval is incomplete", 409);

  for (const { employee, date, shift, revision, previous } of edits) {
    const identity = { employee, date, company };
    const published = { ...shift, publishedRevision: revision + 1 };
    const result = await RosterDay.updateOne(
      { ...identity, revision, draft: null },
      { $set: { published, revision: revision + 1 } },
      { upsert: revision === 0, session }
    );
    if (!result.matchedCount && !result.upsertedCount) throw generateError(stale, 409);

    await RosterEvent.create([{
      ...identity, action: "publish", revision: revision + 1, previous, next: published,
      actor: actor._id, actorName: actor.name || "Manager", at: new Date(),
      reason: "Approved shift " + request.kind + ": " + request._id,
    }], { session });
  }
}

/** Bind every transition to one actor and one revision. Withdrawal remains possible on blocked dates. */
export async function decideRequest(req: any, res: Response, next: NextFunction) {
  try {
    const { company, actor } = await context(req);
    const requestId = validateObjectId(req.params.requestId, "request");
    const { action } = req.params;
    if (!["accept", "decline", "withdraw", "approve", "reject"].includes(action)) {
      throw generateError("Unknown decision", 400);
    }
    const revision = req.body?.revision;
    if (!Number.isSafeInteger(revision) || revision < 1) throw generateError("Request revision required", 400);
    const comment = note(req.body.comment, action === "decline" || action === "reject");
    const consent = action === "accept" || action === "decline";
    const withdraw = action === "withdraw";
    const owner = consent ? { peer: actor._id } : withdraw ? { requester: actor._id } : { manager: actor._id };

    let data;
    await mongoose.connection.transaction(async session => {
      const request = await RosterRequest.findOne({ company, _id: requestId, ...owner }).session(session);
      if (!request) throw generateError("Request not found", 404);
      const expected = consent ? "awaiting_peer" : "pending";
      if (!request.active || revision !== request.revision || (!withdraw && request.status !== expected)) {
        throw generateError(stale, 409);
      }

      const options = { company, requestModel: "RosterRequest" as const, requestId: request._id, actor, comment, session };
      if (action === "accept") {
        const { person } = await validateProposal(request, session);
        request.acceptedAt = new Date();
        await routeToManager(request, person, session);
      } else {
        if (action === "approve") {
          await publish(request, actor, comment, session);
          request.status = "approved";
        } else if (action === "reject") {
          await rejectApprovalInstance(options);
          request.status = "rejected";
        } else if (withdraw) {
          if (request.approvalInstance) await cancelApprovalInstance(options);
          request.status = "withdrawn";
        } else {
          request.status = "declined";
        }
        request.active = false;
        request.comment = comment;
        request.resolvedAt = new Date();
        request.resolvedBy = actor._id;
      }

      request.revision++;
      await request.save({ session });
      await notify(request, actor._id, session);
      data = { id: request._id, status: request.status, revision: request.revision };
    });
    return res.json({ success: true, data });
  } catch (error: any) {
    next(error?.code === 11000 || error?.name === "VersionError" ? generateError(stale, 409) : error);
  }
}
