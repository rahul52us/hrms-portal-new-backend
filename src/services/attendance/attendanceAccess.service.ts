import mongoose from "mongoose";
import Department from "../../schemas/Department/Department.schema";
import { normalizeLeaveRole } from "../leave/leaveAccess.utils";

const id = (value: any) => String(value?._id || value || "").trim();
const values = (input: any) => (Array.isArray(input) ? input : []).map(id).filter(Boolean);
const exact = (value: string) => new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");

export async function resolveAttendanceActorScope(actor: any, company: mongoose.Types.ObjectId) {
  if (normalizeLeaveRole(actor.role) !== "departmenthead") return actor;
  const departments = await Department.find({ company, deletedAt: null, departmentHead: actor._id })
    .select("_id departmentName").lean();
  // The calendar visibility helpers also consume these resolved relationships.
  return { ...actor, calendarDepartments: departments };
}

export function attendanceScopeMatch(actor: any, currentEmployee = false) {
  const role = normalizeLeaveRole(actor.role);
  if (["superadmin", "admin", "hradmin"].includes(role)) return {};
  const departmentField = currentEmployee ? "department" : "departmentNameSnapshot";
  const teamField = currentEmployee ? "team" : "teamNameSnapshot";
  if (role === "departmenthead") {
    const departments = Array.isArray(actor.calendarDepartments) ? actor.calendarDepartments : [];
    const names = departments.map((department: any) => id(department.departmentName)).filter(Boolean).map(exact);
    if (currentEmployee) return { department: { $in: names } };
    const ids = departments.map(id).filter(mongoose.Types.ObjectId.isValid).map((value: string) => new mongoose.Types.ObjectId(value));
    // Match snapshot IDs first; only legacy snapshots without an ID may fall back to names.
    return { $or: [
      { department: { $in: ids } },
      { department: null, departmentNameSnapshot: { $in: names } },
    ] };
  }
  if (role === "hr") {
    const departments = values(actor.hrScope?.departments);
    if (!departments.length) return { _id: { $exists: false } };
    const match: any = { [departmentField]: { $in: departments.map(exact) } };
    const teams = values(actor.hrScope?.teams), locations = values(actor.hrScope?.officeLocations);
    if (teams.length) match[teamField] = { $in: teams.map(exact) };
    if (locations.length) match.officeLocation = { $in: locations.filter(mongoose.Types.ObjectId.isValid).map(value => new mongoose.Types.ObjectId(value)) };
    return match;
  }
  return { reportingManager: actor._id };
}
