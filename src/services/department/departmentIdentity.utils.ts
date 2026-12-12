import mongoose from "mongoose";
import { generateError } from "../../config/Error/functions";

export const exactDepartmentText = (value: unknown) => new RegExp(`^${String(value || "").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");

// IDs are accepted on reads for old profile writes; names remain the existing public user-field contract.
export const departmentMemberMatch = (department: any) => ({ $or: [
  { department: exactDepartmentText(department.departmentName) },
  { department: String(department._id) },
] });

export const teamMemberMatch = (department: any, team: any) => ({ $and: [
  departmentMemberMatch(department),
  { $or: [{ team: exactDepartmentText(team.name) }, { team: String(team._id) }] },
] });

export function departmentInput(body: any, create = false) {
  const allowed = new Set(["departmentName", "code", "companyId", ...(create ? ["company"] : [])]);
  if (Object.keys(body || {}).some(key => !allowed.has(key))) throw generateError("Only departmentName and code can be changed; use the dedicated head/archive actions", 422);
  const result: { departmentName?: string; code?: string } = {};
  for (const key of ["departmentName", "code"] as const) {
    if (!create && !Object.prototype.hasOwnProperty.call(body || {}, key)) continue;
    if (typeof body?.[key] !== "string" || !body[key].trim()) throw generateError(`${key === "code" ? "Department code" : "Department name"} is required`, 422);
    const text = body[key].trim();
    if (text.length > (key === "code" ? 60 : 120)) throw generateError(`${key} is too long`, 422);
    result[key] = key === "code" ? text.toUpperCase() : text;
  }
  if (!Object.keys(result).length) throw generateError("Provide a department name or code", 422);
  return result;
}

export function validDepartmentId(value: unknown, label = "department id") {
  const id = String(value || "").trim();
  if (!mongoose.Types.ObjectId.isValid(id)) throw generateError(`Invalid ${label}`, 400);
  return id;
}

export function departmentDuplicateError(error: any) {
  if (error?.code === 11000) return generateError("An active department with this name or code already exists in this company", 409);
  if (error?.name === "ValidationError") return generateError("Department fields are invalid. Provide a nonblank department name and code.", 422);
  return error;
}
