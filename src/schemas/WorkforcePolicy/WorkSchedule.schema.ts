import mongoose, { Document, Schema } from "mongoose";

export interface WorkScheduleI extends Document {
  company: mongoose.Types.ObjectId;
  name: string;
  code: string;
  description?: string;
  status: "active" | "archived";
  latestVersionNumber: number;
  createdBy: mongoose.Types.ObjectId;
  sourceAttendancePolicy?: mongoose.Types.ObjectId | null;
  archivedAt?: Date | null;
  archivedBy?: mongoose.Types.ObjectId | null;
  archiveReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const WorkScheduleSchema = new Schema<WorkScheduleI>(
  {
    company: { type: Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    description: { type: String, trim: true },
    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
      index: true,
    },
    latestVersionNumber: { type: Number, default: 0, min: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    sourceAttendancePolicy: {
      type: Schema.Types.ObjectId,
      ref: "AttendancePolicy",
      select: false,
    },
    archivedAt: { type: Date, default: null },
    archivedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    archiveReason: { type: String, trim: true },
  },
  { timestamps: true }
);

WorkScheduleSchema.index({ company: 1, code: 1 }, { unique: true });
WorkScheduleSchema.index(
  { company: 1, sourceAttendancePolicy: 1 },
  { name: "work_schedule_migration_source_unique", unique: true, partialFilterExpression: { sourceAttendancePolicy: { $type: "objectId" } } }
);
WorkScheduleSchema.index({ company: 1, status: 1, name: 1 });

const WorkSchedule =
  (mongoose.models.WorkSchedule as mongoose.Model<WorkScheduleI>) ||
  mongoose.model<WorkScheduleI>("WorkSchedule", WorkScheduleSchema);

export default WorkSchedule;
