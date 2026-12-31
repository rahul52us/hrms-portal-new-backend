import { ClientSession, Types } from "mongoose";
import { generateError } from "../../config/Error/functions";
import User from "../../schemas/User/User";
import { ShiftRequest } from "../../schemas/WorkforcePolicy/RosterRequest.schema";
import { calendarEmployeeActive } from "../calendar/calendar.utils";
import { escapeRegex, WORKFORCE_ROLE_PATTERN } from "../workforcePolicy/workforcePolicy.utils";
import { loadRosterPlan, Person, shiftLabel } from "./rosterPlan";

const fields = "_id name code officeLocation reportingManager joiningDate createdAt employmentEndDate";
const pageSize = 20;
const stale = "The shift or reporting manager changed. Review the schedule and submit a new request.";

type Plan = Awaited<ReturnType<typeof loadRosterPlan>>;
type Cell = NonNullable<ReturnType<Plan["cell"]>>;

function sameId(a?: Types.ObjectId, b?: Types.ObjectId) {
  return !!a && !!b && String(a) === String(b);
}

function staff(company: Types.ObjectId) {
  return { company, deletedAt: null, is_enabled: { $ne: false }, role: { $regex: WORKFORCE_ROLE_PATTERN } };
}

/** Both people must report to the same active manager now and on the requested date. */
async function checkManager(company: Types.ObjectId, person: Person, date: string, session: ClientSession | null) {
  const id = person.reportingManager;
  const manager = id && !sameId(id, person._id) && await User.findOne({ ...staff(company), _id: id })
    .session(session).select(fields).lean<Person | null>();
  if (!manager || !calendarEmployeeActive(manager, date)) {
    throw generateError("An active reporting manager is required for shift requests.", 422);
  }
  return manager._id;
}

function eligible(cell: Cell, manager: Types.ObjectId) {
  return !cell.blocked && !cell.row?.draft && cell.current?.kind === "shift" && sameId(manager, cell.manager);
}

/** Expose only available shifts, never the reason a colleague is unavailable. */
export async function requestChoices(
  company: Types.ObjectId, employee: Types.ObjectId, date: string, page: number, search: string
) {
  const person = await User.findOne({ ...staff(company), _id: employee }).select(fields).lean<Person | null>();
  if (!person) throw generateError("Employee not found", 403);
  const manager = await checkManager(company, person, date, null);
  const pattern = new RegExp(escapeRegex(search), "i");
  const people = await User.find({
    ...staff(company), reportingManager: manager, _id: { $nin: [employee, manager] },
    ...(search ? { $or: [{ name: pattern }, { code: pattern }] } : {}),
  }).select(fields).sort({ name: 1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize + 1).lean<Person[]>();

  const peers = people.slice(0, pageSize);
  const plan = await loadRosterPlan(company, null, [person, ...peers], [date], true);
  const own = plan.cell(person, date)!;
  if (!eligible(own, manager)) {
    throw generateError(own.blocked || (own.row?.draft ? "HR is editing this date." :
      "Choose a scheduled working day under your current manager."), 409);
  }

  const current = own.current!;
  const alternatives = plan.options.filter(item => !sameId(item.id, current.schedule))
    .map(item => own.resolve("shift", String(item.id)));
  const canTransfer = plan.options.some(item => sameId(item.id, current.schedule) &&
    sameId(own.resolve("shift", String(item.id)).version, current.version));
  const coworkers = peers.flatMap(peer => {
    const cell = plan.cell(peer, date)!;
    const transferable = alternatives.some(item => sameId(item.version, cell.current?.version));
    if (!canTransfer || !eligible(cell, manager) || !transferable) return [];
    return [{ id: peer._id, name: peer.name, code: peer.code, shift: shiftLabel(cell.current) }];
  });
  return { current: shiftLabel(current), shifts: alternatives.map(shiftLabel), peers: coworkers, more: people.length > pageSize };
}

/** Rebuild the proposal from authoritative shifts on submission, consent and publication. */
export async function validateProposal(request: ShiftRequest, session: ClientSession) {
  const { company, date, requester, peer, participants } = request;
  const people = await User.find({ ...staff(company), _id: { $in: participants } })
    .session(session).select(fields).lean<Person[]>();
  const person = people.find(p => p._id.equals(requester));
  const other = people.find(p => sameId(p._id, peer));
  if (!person || (peer && (!other || peer.equals(requester)))) throw generateError("Employee unavailable", 409);

  const manager = await checkManager(company, person, date, session);
  if (sameId(manager, peer) || (other && !sameId(manager, other.reportingManager)) ||
      (!request.isNew && !manager.equals(request.manager))) {
    throw generateError("Both employees must have the same active reporting manager.", 409);
  }

  const plan = await loadRosterPlan(company, null, people, [date], true, session, "rest");
  const own = plan.cell(person, date)!;
  const theirs = other ? plan.cell(other, date)! : null;
  if (!eligible(own, manager) || (theirs && !eligible(theirs, manager))) {
    throw generateError("A selected day is no longer available for a shift request.", 409);
  }

  const from = own.current!;
  const to = own.resolve("shift", String(theirs ? theirs.current!.schedule : request.to.schedule));
  if (sameId(from.schedule, to.schedule)) throw generateError("Select a different shift.", 422);
  if (!sameId(from.version, request.from.version) || !sameId(to.version, request.to.version) ||
      (theirs && !sameId(to.version, theirs.current!.version))) throw generateError(stale, 409);

  const ownRevision = own.row?.revision || 0;
  const otherRevision = theirs?.row?.revision || 0;
  if (!request.isNew && (request.requesterRevision !== ownRevision ||
      (theirs && request.peerRevision !== otherRevision))) throw generateError(stale, 409);

  const edits = [{ employee: requester, date, previous: from, shift: to, revision: ownRevision }];
  if (peer && theirs) {
    const replacement = theirs.resolve("shift", String(from.schedule));
    if (!sameId(from.version, replacement.version)) throw generateError(stale, 409);
    edits.push({ employee: peer, date, previous: theirs.current!, shift: replacement, revision: otherRevision });
  }
  plan.validateRest(edits.map(edit => ({ ...edit, employee: String(edit.employee) })));

  if (request.isNew) {
    request.set({ from, to, manager, requesterRevision: ownRevision, peerRevision: otherRevision,
      requesterName: person.name, peerName: other?.name });
  }
  return { person, edits };
}
