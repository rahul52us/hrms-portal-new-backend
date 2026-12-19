import mongoose from "mongoose";
import User from "../../schemas/User/User";
import Assignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import { Asset } from "../../schemas/Assets/Asset.schema";
import { generateError } from "../../config/Error/functions";

export const liveLocationPolicies = (location: any) => ({ company: location.company, scopeType: "location", scopeId: location._id, $or: [{ effectiveTo: null }, { effectiveTo: { $gt: new Date() } }] });

export async function locationImpact(location: any, session?: mongoose.ClientSession) {
  const membership = { company: location.company, officeLocation: location._id, deletedAt: null };
  const [employees, enabledEmployees, hrScopes, policyAssignments, assets] = await Promise.all([
    User.countDocuments(membership).session(session || null),
    User.countDocuments({ ...membership, is_enabled: { $ne: false } }).session(session || null),
    User.countDocuments({ company: location.company, deletedAt: null, $or: ["officeLocations", "officeLocationIds", "locations", "locationIds"].map(key => ({ [`hrScope.${key}`]: { $in: [location._id, String(location._id)] } })) }).session(session || null),
    Assignment.countDocuments(liveLocationPolicies(location)).session(session || null),
    Asset.countDocuments({ company: location.company, officeLocation: location._id }).session(session || null),
  ]);
  const blockers = [
    { key: "employees", count: employees, label: "Assigned employees", resolution: "Assign every employee, including disabled accounts, to another active office.", href: `/dashboard/users?officeLocationId=${location._id}` },
    { key: "hrScopes", count: hrScopes, label: "HR access assignments", resolution: "Remove or replace this office in the affected HR access scopes.", href: "/dashboard/users" },
    { key: "policyAssignments", count: policyAssignments, label: "Active or scheduled policy assignments", resolution: "End or replace the office assignments in Workforce Policies.", href: "/dashboard/workforce-policies" },
    { key: "assets", count: assets, label: "Inventory assets", resolution: "Move inventory assets to another active office.", href: "/dashboard/assets" },
  ].filter(blocker => blocker.count > 0);
  return { location: { _id: location._id, name: location.name, code: location.code }, counts: { employees, enabledEmployees, hrScopes, policyAssignments, assets }, blockers, canDelete: !blockers.length, canDeactivate: !blockers.length };
}

export async function ensureLocationUnused(location: any, session?: mongoose.ClientSession) {
  const impact = await locationImpact(location, session);
  if (impact.blockers.length) {
    const error = generateError(`This location is in use: ${impact.blockers.map(blocker => `${blocker.count} ${blocker.label.toLowerCase()}`).join(", ")}. Resolve these links before deleting or deactivating it.`, 409);
    error.data = impact; throw error;
  }
  return impact;
}
