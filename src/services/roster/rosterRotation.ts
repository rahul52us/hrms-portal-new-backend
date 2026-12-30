import { Types, ClientSession } from "mongoose";
import { generateError } from "../../config/Error/functions";
import { RosterRotation } from "../../schemas/WorkforcePolicy/RosterRotation.schema";
import Schedule from "../../schemas/WorkforcePolicy/WorkSchedule.schema";
import Version from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import { parseAttendanceDate } from "../attendance/employeeDayContext.utils";
import { validateObjectId } from "../workforcePolicy/workforcePolicy.utils";

type Step = { days: number; kind: string; scheduleId?: Types.ObjectId | null };

/** Anchor to calendar days, not the first selected cell. Gaps and month changes do not reset the cycle. */
export function rotationStep(rotation: { effectiveFrom: string; steps: Step[] }, date: string) {
  const start = parseAttendanceDate(rotation.effectiveFrom).date;
  const elapsed = (parseAttendanceDate(date).date.getTime() - start.getTime()) / 86400000;
  if (elapsed < 0) throw generateError("Selected date precedes the rotation start", 422);

  const length = rotation.steps.reduce((sum, step) => sum + step.days, 0);
  let offset = elapsed % length;
  for (const step of rotation.steps) {
    if (offset < step.days) return step;
    offset -= step.days;
  }
  throw generateError("Invalid rotation pattern", 422);
}

export async function activeRotation(company: Types.ObjectId, id: unknown, session: ClientSession) {
  const rotation = await RosterRotation.findOne({
    company, _id: validateObjectId(id, "rotation"), archivedAt: null,
  }).session(session).lean();
  if (!rotation) throw generateError("Rotation is unavailable", 404);
  return rotation;
}

/** Store only template references. Each generated day resolves its own effective version. */
export async function createPattern(company: Types.ObjectId, createdBy: Types.ObjectId, body: any) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80) throw generateError("Use a rotation name of 1-80 characters", 422);
  const effectiveFrom = parseAttendanceDate(body.effectiveFrom).dateKey;
  if (!Array.isArray(body.steps) || !body.steps.length || body.steps.length > 56) {
    throw generateError("Provide a rotation of 1 to 56 days", 422);
  }

  const steps: Step[] = body.steps.map((step: any) => {
    if (!Number.isInteger(step?.days) || step.days < 1 || step.days > 56) {
      throw generateError("Each part needs a whole number of days from 1 to 56", 422);
    }
    if (step.kind === "off") return { kind: "off", days: step.days };
    if (step.kind !== "shift") throw generateError("Select a shift or weekly off", 422);
    const scheduleId = new Types.ObjectId(validateObjectId(step.scheduleId, "shift"));
    return { kind: "shift", days: step.days, scheduleId };
  });

  if (steps.reduce((sum, step) => sum + step.days, 0) > 56) {
    throw generateError("One rotation cycle cannot exceed 56 days", 422);
  }

  const ids = [...new Set(steps.filter(step => step.scheduleId).map(step => String(step.scheduleId)))];
  if (!ids.length) throw generateError("Include at least one working shift", 422);
  const schedules = await Schedule.distinct("_id", { company, status: "active", _id: { $in: ids } });
  const published = await Version.distinct("schedule", {
    company, schedule: { $in: schedules }, status: "published", effectiveFrom: { $ne: null },
  });
  if (published.length !== ids.length) throw generateError("Choose active published shifts", 422);

  try {
    return await RosterRotation.create({ company, createdBy, name, effectiveFrom, steps });
  } catch (error: any) {
    if (error.code === 11000) throw generateError("An active rotation already has this name", 409);
    throw error;
  }
}
