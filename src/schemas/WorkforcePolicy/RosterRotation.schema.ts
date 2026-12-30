import { Schema, model } from "mongoose";

const step = new Schema({
  days: { type: Number, min: 1, max: 56, required: true },
  kind: { type: String, enum: ["shift", "off"], required: true },
  scheduleId: { type: Schema.Types.ObjectId, ref: "WorkSchedule" },
}, { _id: false });

// Patterns are immutable. Archiving stops new uses without changing generated shifts.
const rotation = new Schema({
  company: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  effectiveFrom: { type: String, required: true },
  steps: { type: [step], required: true },
  createdBy: { type: Schema.Types.ObjectId, required: true },
  archivedBy: { type: Schema.Types.ObjectId },
  archivedAt: { type: Date, default: null },
}, { timestamps: true });

rotation.index({ company: 1, archivedAt: 1, name: 1 }, { unique: true, partialFilterExpression: { archivedAt: null } });

export const RosterRotation = model("RosterRotation", rotation);
