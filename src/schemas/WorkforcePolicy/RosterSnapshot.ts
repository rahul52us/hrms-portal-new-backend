import { Schema } from "mongoose";

// The publish event is identified by company, employee, date and this revision.
// Draft edits increment the day revision but never change the live snapshot.
export type RosterSnapshot = {
  revision: number;
  kind: "shift" | "off";
  name?: string;
  code?: string;
  versionNumber?: number;
  startTime?: string;
  endTime?: string;
  timezone?: string;
  expectedMinutes?: number | null;
};

export const rosterSnapshotSchema = new Schema<RosterSnapshot>({
  revision: { type: Number, min: 1, required: true },
  kind: { type: String, enum: ["shift", "off"], required: true },
  name: String,
  code: String,
  versionNumber: Number,
  startTime: String,
  endTime: String,
  timezone: String,
  expectedMinutes: { type: Number, min: 0 },
}, { _id: false });
