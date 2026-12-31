import mongoose, { Schema, Types } from "mongoose";
import type { WorkScheduleRules } from "./WorkScheduleVersion.schema";

export type RosterChoice = {
  kind: "shift" | "off" | "default";
  publishedRevision?: number;
  schedule?: Types.ObjectId;
  version?: Types.ObjectId;
  versionNumber?: number;
  effectiveFrom?: Date;
  name?: string;
  code?: string;
  rules?: WorkScheduleRules;
};

export type RosterDayData = {
  company: Types.ObjectId;
  employee: Types.ObjectId;
  date: string;
  revision: number;
  draft: RosterChoice | null;
  published: RosterChoice | null;
};

// Snapshot the server-resolved version, never a rules object supplied by the browser.
export const choice = new Schema<RosterChoice>({
  publishedRevision: { type: Number, min: 1 },
  kind: { type: String, required: true, enum: ["shift", "off", "default"] },
  schedule: { type: Schema.Types.ObjectId, ref: "WorkSchedule" },
  version: { type: Schema.Types.ObjectId, ref: "WorkScheduleVersion" },
  versionNumber: Number,
  effectiveFrom: Date,
  name: String,
  code: String,
  rules: Schema.Types.Mixed,
}, { _id: false });

const identity = {
  company: { type: Schema.Types.ObjectId, ref: "Company", required: true },
  employee: { type: Schema.Types.ObjectId, ref: "User", required: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  revision: { type: Number, required: true, min: 1 },
};

const day = new Schema<RosterDayData>({
  ...identity,
  draft: { type: choice, default: null },
  published: { type: choice, default: null },
}, { timestamps: true });

day.index({ company: 1, employee: 1, date: 1 }, { unique: true });

// History is append-only and paged separately so planner reads stay small.
const event = new Schema({
  ...identity,
  actor: { type: Schema.Types.ObjectId, ref: "User", required: true },
  actorName: { type: String, required: true },
  action: { type: String, enum: ["draft", "publish", "discard"], required: true },
  previous: { type: choice, default: null },
  next: { type: choice, default: null },
  reason: { type: String, maxlength: 500 },
  at: { type: Date, required: true },
});

event.index({ company: 1, employee: 1, date: 1, revision: -1 }, { unique: true });

export const RosterDay = mongoose.model("RosterDay", day);
export const RosterEvent = mongoose.model("RosterEvent", event);
