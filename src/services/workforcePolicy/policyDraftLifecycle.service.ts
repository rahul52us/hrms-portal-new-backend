import mongoose from "mongoose";
import { NextFunction, Response } from "express";
import { generateError } from "../../config/Error/functions";
import Attendance from "../../schemas/WorkforcePolicy/AttendancePolicy.schema";
import AttendanceVersion from "../../schemas/WorkforcePolicy/AttendancePolicyVersion.schema";
import Schedule from "../../schemas/WorkforcePolicy/WorkSchedule.schema";
import ScheduleVersion from "../../schemas/WorkforcePolicy/WorkScheduleVersion.schema";
import Holiday from "../../schemas/WorkforcePolicy/HolidayCalendar.schema";
import HolidayVersion from "../../schemas/WorkforcePolicy/HolidayCalendarVersion.schema";
import Remote from "../../schemas/WorkforcePolicy/RemoteWorkPolicy.schema";
import RemoteVersion from "../../schemas/WorkforcePolicy/RemoteWorkPolicyVersion.schema";
import { ensurePolicyManager, getPolicyActorId, normalizeText, resolvePolicyCompany, validateObjectId, writePolicyAudit } from "./workforcePolicy.utils";

const targets = {
  attendance: { parent: Attendance, version: AttendanceVersion, param: "policyId", field: "policy", entityType: "attendance_version" },
  schedule: { parent: Schedule, version: ScheduleVersion, param: "scheduleId", field: "schedule", entityType: "work_schedule_version" },
  holiday: { parent: Holiday, version: HolidayVersion, param: "calendarId", field: "calendar", entityType: "holiday_version" },
  remote: { parent: Remote, version: RemoteVersion, param: "policyId", field: "policy", entityType: "remote_work_version" },
} as const;

export function cancelPolicyDraft(kind: keyof typeof targets) {
  return async (req: any, res: Response, next: NextFunction) => {
    let session: mongoose.ClientSession | undefined;
    try {
      ensurePolicyManager(req);
      const { companyObjectId } = await resolvePolicyCompany(req, req.body.companyId || req.query.companyId, true);
      const config = targets[kind], parent: any = config.parent, versions: any = config.version;
      const parentId = new mongoose.Types.ObjectId(validateObjectId(req.params[config.param], "configuration id"));
      const versionId = new mongoose.Types.ObjectId(validateObjectId(req.params.versionId, "version id"));
      const actor = getPolicyActorId(req), reason = normalizeText(req.body.reason || req.body.cancellationReason);
      if (reason.length < 3 || reason.length > 500) throw generateError("Cancellation reason must contain 3-500 characters", 422);
      session = await mongoose.startSession();
      let data: any, repeated = false;
      await session.withTransaction(async () => {
        if (!await parent.findOne({ _id: parentId, company: companyObjectId }).session(session).lean()) throw generateError("Configuration not found", 404);
        const match = { _id: versionId, company: companyObjectId, [config.field]: parentId };
        const version = await versions.findOne(match).session(session).lean();
        if (!version) throw generateError("Configuration version not found", 404);
        if (version.status === "cancelled") { data = version; repeated = true; return; }
        if (version.status !== "draft") throw generateError("Only draft versions can be discarded. Published history cannot be changed.", 409);
        // Bump __v so a concurrently loaded publish/edit cannot restore this discarded draft.
        data = await versions.findOneAndUpdate({ ...match, status: "draft" }, { $set: { status: "cancelled", cancelledAt: new Date(), cancelledBy: actor, cancellationReason: reason }, $inc: { __v: 1 } }, { new: true, session }).lean();
        if (!data) throw generateError("The draft changed. Reload before trying again.", 409);
        await writePolicyAudit({ company: companyObjectId, entityType: config.entityType, entityId: versionId, action: "draft_cancelled", actor, details: { resourceId: parentId, versionNumber: version.versionNumber, reason } }, session);
      });
      return res.status(200).json({ success: true, message: repeated ? "Draft was already discarded" : "Draft discarded; published history is unchanged", data });
    } catch (error) { next(error); }
    finally { await session?.endSession(); }
  };
}
