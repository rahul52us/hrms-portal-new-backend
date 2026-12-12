import mongoose from "mongoose";
import User from "../../schemas/User/User";
import Department from "../../schemas/Department/Department.schema";
import Assignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import { exactDepartmentText, teamMemberMatch } from "./departmentIdentity.utils";
import { generateError } from "../../config/Error/functions";

export const liveDepartmentPolicies = (department: any, team?: any) => ({
  company: department.company,
  $and: [
    { $or: [{ effectiveTo: null }, { effectiveTo: { $gt: new Date() } }] },
    team ? { scopeType: "team", scopeId: team._id } : { $or: [
      { scopeType: "department", scopeId: department._id },
      { scopeType: "team", scopeId: { $in: (department.teams || []).map((item: any) => item._id) } },
    ] },
  ],
});

export async function ensureTeamUnused(department: any, team: any, session?: mongoose.ClientSession) {
  const [employees, policies, hrScopes] = await Promise.all([
    User.countDocuments({ company: department.company, deletedAt: null, ...teamMemberMatch(department, team) }).session(session || null),
    Assignment.countDocuments(liveDepartmentPolicies(department, team)).session(session || null),
    User.countDocuments({ company: department.company, deletedAt: null, "hrScope.departments": exactDepartmentText(department.departmentName), "hrScope.teams": exactDepartmentText(team.name) }).session(session || null),
  ]);
  if (employees || policies || hrScopes) throw generateError(`This team has ${employees} assigned employee(s), ${policies} active or scheduled policy assignment(s), and ${hrScopes} HR scope(s). Move employees and end or replace these links before deleting or deactivating it.`, 409);
}

export async function syncDepartmentRename(department: any, oldName: string, session: mongoose.ClientSession) {
  const nextName = department.departmentName;
  await User.updateMany({ company: department.company, deletedAt: null, $or: [{ department: exactDepartmentText(oldName) }, { department: String(department._id) }] }, { $set: { department: nextName, updatedAt: new Date() } }, { session });
  // Replace case variants and deduplicate the resulting HR scope without rewriting historical snapshots.
  await User.updateMany({ company: department.company, deletedAt: null, "hrScope.departments": exactDepartmentText(oldName) }, [{ $set: {
    "hrScope.departments": { $setUnion: [{ $map: { input: "$hrScope.departments", as: "name", in: { $cond: [{ $eq: [{ $toLower: { $trim: { input: "$$name" } } }, oldName.toLowerCase()] }, nextName, "$$name"] } } }, []] },
    updatedAt: new Date(),
  } }], { session });
  await Assignment.updateMany({ ...liveDepartmentPolicies(department), scopeType: "department", scopeId: department._id }, { $set: { scopeNameSnapshot: `${nextName}${department.code ? ` (${department.code})` : ""}` } }, { session });
  // Team assignment labels include their department, but ended historical assignments keep their original label.
  for (const team of department.teams || []) await Assignment.updateMany(liveDepartmentPolicies(department, team), { $set: { scopeNameSnapshot: `${nextName} / ${team.name}` } }, { session });
}

export async function syncTeamRename(department: any, team: any, oldName: string, session: mongoose.ClientSession) {
  await User.updateMany({ company: department.company, deletedAt: null, ...teamMemberMatch(department, { ...team.toObject?.(), _id: team._id, name: oldName }) }, { $set: { team: team.name, updatedAt: new Date() } }, { session });
  const hrUsers = await User.find({ company: department.company, deletedAt: null, "hrScope.departments": exactDepartmentText(department.departmentName), "hrScope.teams": exactDepartmentText(oldName) }).session(session);
  for (const user of hrUsers) {
    const otherDepartments: any[] = await Department.find({ company: department.company, deletedAt: null, _id: { $ne: department._id }, departmentName: { $in: (user.hrScope?.departments || []).map(exactDepartmentText) }, "teams.name": exactDepartmentText(oldName) }).session(session).lean();
    // A shared team name may still be necessary for another department in this HR user's scope.
    const keepOld = otherDepartments.some(d => (d.teams || []).some((t: any) => t.isActive !== false && exactDepartmentText(oldName).test(t.name)));
    const names = (user.hrScope?.teams || []).map(name => exactDepartmentText(oldName).test(name) ? team.name : name);
    if (keepOld) names.push(oldName);
    user.set("hrScope.teams", [...new Map(names.map(name => [name.toLowerCase(), name])).values()]);
    await user.save({ session });
  }
  await Assignment.updateMany(liveDepartmentPolicies(department, team), { $set: { scopeNameSnapshot: `${department.departmentName} / ${team.name}` } }, { session });
}
