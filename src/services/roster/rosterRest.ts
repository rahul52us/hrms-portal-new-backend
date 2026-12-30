import { ClientSession, Schema, model, Types } from "mongoose";
import { generateError } from "../../config/Error/functions";
import type { RosterChoice } from "../../schemas/WorkforcePolicy/RosterDay.schema";
import { addDateDays, localInstant } from "../timesheet/timesheet.utils";

export type ShiftChange = { employee: string; date: string; shift: RosterChoice | null };

// Serialize adjacent-day publications, even when neither day has an existing roster row.
const ScheduleFence = model("RosterScheduleFence", new Schema({
  _id: { type: Schema.Types.ObjectId, required: true },
  company: { type: Schema.Types.ObjectId, required: true },
  sequence: { type: Number, required: true },
}));

/** Lock in a consistent order, before loading the schedule used to check rest. */
export async function lockSchedules(company: Types.ObjectId, ids: string[], session: ClientSession) {
  await ScheduleFence.bulkWrite([...ids].sort().map(id => ({
    updateOne: {
      filter: { _id: new Types.ObjectId(id), company },
      update: { $inc: { sequence: 1 } },
      upsert: true,
    },
  })), { session });
}

export function minimumRestMinutes() {
  const minutes = Number(process.env.ROSTER_MIN_REST_MINUTES?.trim() || 480);
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440 ? minutes : 480;
}

// Allow nearly 48h to overnight end, a 26h timezone difference, and up to 24h rest.
export const boundaryDays = 4;

/** Convert wall-clock schedule rules to real instants before comparing adjacent shifts. */
function interval(date: string, shift: RosterChoice) {
  const rules = shift.rules;
  if (!rules || rules.startTime === rules.endTime) throw generateError("Invalid shift hours", 422);
  const { startTime, endTime, timezone } = rules;
  const endDate = endTime < startTime ? addDateDays(date, 1) : date;
  const start = localInstant(date, startTime, timezone).getTime();
  const end = localInstant(endDate, endTime, timezone).getTime();
  if (end <= start) throw generateError("Invalid shift duration", 422);
  return { start, end };
}

/** Overlay the whole batch first. Unselected drafts must not make a publication look safe. */
export function checkRest(
  changes: ShiftChange[],
  live: (employee: string, date: string) => RosterChoice | null,
  minimum = minimumRestMinutes()
) {
  const proposed = new Map(changes.map(item => [`${item.employee}:${item.date}`, item.shift]));
  const times = new Map<string, ReturnType<typeof interval>>();

  function getTimes(date: string, shift: RosterChoice) {
    const key = `${date}:${shift.version}`;
    if (!times.has(key)) times.set(key, interval(date, shift));
    return times.get(key)!;
  }

  for (const { employee, date, shift } of changes) {
    if (shift?.kind !== "shift") continue;
    const current = getTimes(date, shift);

    for (let offset = -boundaryDays; offset <= boundaryDays; offset++) {
      if (offset === 0) continue;
      const adjacent = addDateDays(date, offset);
      const key = `${employee}:${adjacent}`;
      const other = proposed.has(key) ? proposed.get(key) : live(employee, adjacent);
      if (other?.kind !== "shift") continue;

      const neighbor = getTimes(adjacent, other);
      const gap = Math.max(current.start - neighbor.end, neighbor.start - current.end);
      if (gap < 0) throw generateError(`Shifts overlap on ${date} and ${adjacent}.`, 409);
      if (gap < minimum * 60000) {
        throw generateError(`At least ${minimum / 60} hours of rest are required between ${date} and ${adjacent}.`, 409);
      }
    }
  }
}
