import { Schema, model, HydratedDocument, Types } from "mongoose";
import { choice, RosterChoice } from "./RosterDay.schema";

type RequestData = {
  company: Types.ObjectId;
  date: string;
  kind: "change" | "swap";
  requester: Types.ObjectId;
  requesterName: string;
  peer?: Types.ObjectId;
  peerName?: string;
  participants: Types.ObjectId[];
  manager: Types.ObjectId;
  from: RosterChoice;
  to: RosterChoice;
  requesterRevision: number;
  peerRevision?: number;
  reason: string;
  status: "awaiting_peer" | "pending" | "declined" | "approved" | "rejected" | "withdrawn";
  revision: number;
  active: boolean;
  acceptedAt?: Date;
  approvalInstance?: Types.ObjectId;
  comment?: string;
  resolvedAt?: Date;
  resolvedBy?: Types.ObjectId;
};

export type ShiftRequest = HydratedDocument<RequestData>;

const user = { type: Schema.Types.ObjectId, ref: "User" };
const request = new Schema<RequestData>({
  company: { type: Schema.Types.ObjectId, ref: "Company", required: true },
  date: { type: String, required: true },
  kind: { type: String, enum: ["change", "swap"], required: true },
  requester: { ...user, required: true },
  requesterName: { type: String, required: true },
  peer: user,
  peerName: String,
  participants: [user],
  manager: { ...user, required: true },
  from: { type: choice, required: true },
  to: { type: choice, required: true },
  requesterRevision: { type: Number, required: true },
  peerRevision: Number,
  reason: { type: String, required: true, maxlength: 500 },
  status: {
    type: String, required: true,
    enum: ["awaiting_peer", "pending", "declined", "approved", "rejected", "withdrawn"],
  },
  revision: { type: Number, default: 1 },
  active: { type: Boolean, default: true },
  acceptedAt: Date,
  approvalInstance: { type: Schema.Types.ObjectId, ref: "ApprovalInstance" },
  comment: { type: String, maxlength: 500 },
  resolvedAt: Date,
  resolvedBy: user,
}, { timestamps: true, optimisticConcurrency: true });

// Reserve both participants until a decision, including concurrent requests in reverse order.
request.index({ company: 1, participants: 1, date: 1 }, {
  unique: true, partialFilterExpression: { active: true },
});
request.index({ company: 1, participants: 1, createdAt: -1, _id: -1 });
request.index({ company: 1, manager: 1, status: 1, createdAt: -1, _id: -1 });

export const RosterRequest = model("RosterRequest", request);
