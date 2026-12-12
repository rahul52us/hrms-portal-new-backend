import mongoose from "mongoose";
import { Response, NextFunction } from "express";
import Company from "../../schemas/company/Company";
import Department from "../../schemas/Department/Department.schema";
import User from "../../schemas/User/User";
import OfficeLocation from "../../schemas/OfficeLocation/OfficeLocation.schema";
import { generateError } from "../../config/Error/functions";
import { ensureCompanyManagementAccess } from "../company/utils/activityGuards";
import { ensurePermission, PERMISSION_KEYS } from "../permissions/permission.utils";
import {
  buildEmployeeAssignmentSnapshot,
  ensureCurrentEmployeeAssignment,
  recordEmployeeAssignmentChange,
} from "../employeeAssignment/employeeAssignment.service";
import { isUserAccountActive } from "../auth/utils/userAccountStatus";
import WorkforceAssignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import { departmentDuplicateError, departmentInput, departmentMemberMatch, exactDepartmentText, validDepartmentId } from "./departmentIdentity.utils";
import { ensureTeamUnused, liveDepartmentPolicies, syncDepartmentRename, syncTeamRename } from "./departmentDependencies.service";

const getScopedCompanyId = (req: any) => {
  const role = String(
    req.bodyData?.role ||
      req.user?.role ||
      ""
  ).toLowerCase();

  if (role === "superadmin") {
    return String(
      req.body?.companyId || req.body?.company || req.query?.companyId || ""
    ).trim();
  }

  return String(req.bodyData?.company || req.user?.company || "").trim();
};

const getRequesterRole = (req: any) =>
  String(
    req.bodyData?.role ||
      req.user?.role ||
      ""
  )
    .trim()
    .toLowerCase()
    .replace(/^department[-\s]?head$/i, "departmenthead")
    .replace(/^head[-\s]?hr$/i, "hradmin")
    .replace(/^hr[-\s]?admin$/i, "hradmin")
    .replace(/^hr[-\s]?executive$/i, "hr");

const ensureDepartmentMutationAllowed = (req: any) => {
  const role = getRequesterRole(req);
  if (!["superadmin", "admin", "hradmin"].includes(role)) {
    throw generateError("Only superadmin, admin or HR Admin can manage departments", 403);
  }
};

const normalizeText = (value: unknown) => String(value || "").trim();

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const getRequesterId = (req: any) =>
  normalizeText(req.userId || req.user?._id || req.bodyData?._id);

const normalizeRole = (value: unknown) =>
  normalizeText(value)
    .toLowerCase()
    .replace(/^department[-\s]?head$/i, "departmenthead")
    .replace(/^head[-\s]?hr$/i, "hradmin")
    .replace(/^hr[-\s]?admin$/i, "hradmin")
    .replace(/^hr[-\s]?executive$/i, "hr");

const isManagerRole = (role: unknown) => ["manager", "departmenthead"].includes(normalizeRole(role)) || /^l\d+[-\s]?manager$/i.test(normalizeRole(role));

async function ensureUniqueDepartment(company: any, input: any, exclude?: any, session?: mongoose.ClientSession) {
  const alternatives = [input.departmentName && { departmentName: exactDepartmentText(input.departmentName) }, input.code && { code: exactDepartmentText(input.code) }].filter(Boolean);
  if (await Department.exists({ company, deletedAt: null, ...(exclude ? { _id: { $ne: exclude } } : {}), $or: alternatives }).session(session || null)) {
    throw generateError("An active department with this name or code already exists in this company", 409);
  }
}

const toPlainDepartment = (department: any) =>
  typeof department?.toObject === "function" ? department.toObject() : department;

const serializeDepartmentHead = (head: any) => {
  if (!head || typeof head !== "object" || !("_id" in head)) {
    return null;
  }

  return {
    _id: head._id,
    name: head.name || "",
    username: head.username || "",
    role: head.role || "",
    department: head.department || "",
  };
};

const serializeDepartmentTeams = (teams: any[] = []) =>
  (Array.isArray(teams) ? teams : []).map((team: any) => ({
    _id: team?._id,
    name: team?.name || "",
    code: team?.code || "",
    description: team?.description || "",
    isActive: team?.isActive !== false,
    createdAt: team?.createdAt || null,
    updatedAt: team?.updatedAt || null,
  }));

const enrichDepartmentsWithStats = async (companyId: string, departments: any[]) => {
  const plainDepartments = departments.filter(Boolean).map(toPlainDepartment);
  const departmentNames = plainDepartments
    .map((department) => normalizeText(department.departmentName))
    .filter(Boolean);

  if (!companyId || !departmentNames.length || !mongoose.Types.ObjectId.isValid(companyId)) {
    return plainDepartments.map((department) => ({
      ...department,
      departmentHead: serializeDepartmentHead(department.departmentHead),
      teams: serializeDepartmentTeams(department.teams),
      teamCount: serializeDepartmentTeams(department.teams).length,
      employeeCount: 0,
      activeEmployeeCount: 0,
      managerCount: 0,
    }));
  }

  const users = await User.find({
    company: new mongoose.Types.ObjectId(companyId),
    $or: plainDepartments.map(departmentMemberMatch),
    deletedAt: null,
  })
    .select("_id department role is_enabled password")
    .lean();

  const candidateIds = [...users.map(user => user._id), ...plainDepartments.map(d => d.departmentHead?._id || d.departmentHead).filter(Boolean)];
  const reportingManagers = new Set((await User.distinct("reportingManager", { company: new mongoose.Types.ObjectId(companyId), deletedAt: null, reportingManager: { $in: candidateIds } })).map(String));

  return plainDepartments.map((department) => {
    const matchingUsers = users.filter(user => exactDepartmentText(department.departmentName).test(String(user.department)) || String(user.department) === String(department._id));
    const managerIds = new Set(matchingUsers.filter(user => isManagerRole(user.role) || reportingManagers.has(String(user._id))).map(user => String(user._id)));
    if (department.departmentHead) managerIds.add(String(department.departmentHead._id || department.departmentHead));
    const stats = { employeeCount: matchingUsers.length, activeEmployeeCount: matchingUsers.filter(isUserAccountActive).length, managerCount: managerIds.size };
    const teams = serializeDepartmentTeams(department.teams);
    return {
      ...department,
      departmentHead: serializeDepartmentHead(department.departmentHead),
      teams,
      teamCount: teams.length,
      employeeCount: stats.employeeCount || 0,
      activeEmployeeCount: stats.activeEmployeeCount || 0,
      managerCount: stats.managerCount || 0,
    };
  });
};

const findDepartmentForMutation = async (req: any, id: string, allowIncompleteIdentity = false) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw generateError("Invalid department id", 400);
  }

  const department = await Department.findOne({
    _id: id,
    deletedAt: null,
  });

  if (!department) {
    throw generateError("Department not found", 404);
  }

  await ensureCompanyManagementAccess({
    actor: req.bodyData || req.user,
    requestedCompanyId: String(department.company || ""),
    actionLabel: "manage departments for this company",
    allowSuperadminWithoutCompany: false,
  });

  if (!allowIncompleteIdentity && (!normalizeText(department.departmentName) || !normalizeText(department.code))) throw generateError("This department has an incomplete name or code. Edit the department to repair it before managing teams or archiving.", 409);

  return department;
};

const getDepartmentTeams = (department: any) =>
  Array.isArray(department?.teams) ? department.teams : [];

const normalizeScopeList = (value: any) => {
  const source = Array.isArray(value)
    ? value
    : value
      ? [value]
      : [];
  const seen = new Set<string>();
  const output: string[] = [];

  source.forEach((item: any) => {
    const normalized = normalizeText(item);
    const key = normalized.toLowerCase();
    if (!normalized || seen.has(key)) {
      return;
    }

    seen.add(key);
    output.push(normalized);
  });

  return output;
};

const getHrScopeDepartments = (req: any) =>
  normalizeScopeList((req.bodyData || req.user)?.hrScope?.departments);

const findTeamById = (department: any, teamId: string) =>
  getDepartmentTeams(department).find((team: any) => String(team?._id || "") === String(teamId || ""));

const findDuplicateTeam = (
  department: any,
  name: string,
  excludeTeamId?: string
) => {
  const normalizedName = normalizeText(name).toLowerCase();
  return getDepartmentTeams(department).find((team: any) => {
    if (excludeTeamId && String(team?._id || "") === String(excludeTeamId)) {
      return false;
    }

    return normalizeText(team?.name).toLowerCase() === normalizedName;
  });
};

const getPopulatedDepartment = (id: string) =>
  Department.findById(id).populate("departmentHead", "name username role department");

const syncCompanyDepartmentNames = async (
  companyId: string,
  options: { add?: string; remove?: string; session?: mongoose.ClientSession }
) => {
  if (!companyId || !mongoose.Types.ObjectId.isValid(companyId)) {
    return;
  }

  const addName = String(options.add || "").trim();
  const removeName = String(options.remove || "").trim();

  if (removeName && removeName !== addName) {
    const remainingDepartment = await Department.findOne({
      company: new mongoose.Types.ObjectId(companyId),
      departmentName: removeName,
      deletedAt: null,
    }).session(options.session || null).lean();

    if (!remainingDepartment) {
      await Company.findByIdAndUpdate(companyId, {
        $pull: { departments: exactDepartmentText(removeName) },
      }, { session: options.session });
    }
  }

  if (addName) {
    await Company.findByIdAndUpdate(companyId, {
      $addToSet: { departments: addName },
    }, { session: options.session });
  }
};

const getDepartmentArchiveImpact = async (department: any, session?: mongoose.ClientSession) => {
  const departmentName = normalizeText(department?.departmentName);
  const exactDepartmentName = new RegExp(`^${escapeRegex(departmentName)}$`, "i");

  const [assignedEmployees, scopedHrUsers, policyAssignments] = await Promise.all([
    User.countDocuments({
      company: department.company,
      ...departmentMemberMatch(department),
      deletedAt: null,
    }).session(session || null),
    User.countDocuments({
      company: department.company,
      "hrScope.departments": exactDepartmentName,
      deletedAt: null,
    }).session(session || null),
    WorkforceAssignment.countDocuments(liveDepartmentPolicies(department)).session(session || null),
  ]);

  const teams = getDepartmentTeams(department);
  const activeTeams = teams.filter((team: any) => team?.isActive !== false).length;
  const hasDepartmentHead = Boolean(department?.departmentHead);
  const blockers = [
    policyAssignments > 0 ? { key: "policyAssignments", count: policyAssignments, label: "Active or scheduled workforce policy assignments", resolution: "End or replace department and team policy assignments in Workforce Policies before archiving." } : null,
    assignedEmployees > 0
      ? {
          key: "employees",
          count: assignedEmployees,
          label: "Assigned employees",
          resolution: "Transfer every employee to another department.",
        }
      : null,
    hasDepartmentHead
      ? {
          key: "departmentHead",
          count: 1,
          label: "Department head",
          resolution: "Remove or reassign the department head.",
        }
      : null,
    scopedHrUsers > 0
      ? {
          key: "hrScopes",
          count: scopedHrUsers,
          label: "HR scope assignments",
          resolution: "Remove or replace this department in each HR scope.",
        }
      : null,
  ].filter(Boolean);

  return {
    department: {
      _id: department._id,
      departmentName,
      code: normalizeText(department?.code),
    },
    counts: {
      assignedEmployees,
      departmentHead: hasDepartmentHead ? 1 : 0,
      teams: teams.length,
      activeTeams,
      hrScopes: scopedHrUsers,
      policyAssignments,
    },
    blockers,
    canArchive: blockers.length === 0,
    effects: {
      teamsArchivedWithDepartment: teams.length,
      reportingManagersChanged: 0,
      historicalRecordsPreserved: true,
    },
  };
};

const getDepartmentTransferPreview = async (department: any) => {
  const departmentName = normalizeText(department?.departmentName);

  const [employees, destinations] = await Promise.all([
    User.find({
      company: department.company,
      ...departmentMemberMatch(department),
      deletedAt: null,
    })
      .select(
        "name username code role team designation officeLocation reportingManager is_enabled password"
      )
      .populate("officeLocation", "name code city state")
      .populate("reportingManager", "name username")
      .sort({ name: 1 })
      .lean(),
    Department.find({
      company: department.company,
      _id: { $ne: department._id },
      deletedAt: null,
    })
      .sort({ departmentName: 1 })
      .lean(),
  ]);

  return {
    sourceDepartment: {
      _id: department._id,
      departmentName,
      code: normalizeText(department?.code),
      teams: serializeDepartmentTeams(getDepartmentTeams(department)),
      departmentHeadId: normalizeText(department?.departmentHead),
    },
    employees: employees.map((employee: any) => ({
      _id: employee._id,
      name: employee.name || "",
      username: employee.username || "",
      code: employee.code || "",
      role: employee.role || "user",
      team: employee.team || "",
      designation: employee.designation || "",
      officeLocation: employee.officeLocation || null,
      reportingManager: employee.reportingManager || null,
      isActive: isUserAccountActive(employee),
      isDepartmentHead:
        String(employee._id) === String(department?.departmentHead || ""),
    })),
    destinations: destinations.map((destination: any) => ({
      _id: destination._id,
      departmentName: destination.departmentName || "",
      code: destination.code || "",
      teams: serializeDepartmentTeams(destination.teams).filter(
        (team: any) => team.isActive !== false
      ),
    })),
  };
};

// ================= CREATE =================
export const createDepartmentService = async (
  req: any,
  res: Response,
  next: NextFunction,
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    const company = getScopedCompanyId(req);
    const input = departmentInput(req.body, true);

    if (!company) {
      return res.status(422).send({
        status: "error",
        data: null,
        message: "companyId is required",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(company)) {
      return res.status(400).send({
        status: "error",
        data: null,
        message: "Invalid companyId",
      });
    }

    await ensureCompanyManagementAccess({
      actor: req.bodyData || req.user,
      requestedCompanyId: company,
      actionLabel: "manage departments for this company",
      allowSuperadminWithoutCompany: false,
    });

    let department: any;
    await mongoose.connection.transaction(async session => {
      await ensureUniqueDepartment(company, input, undefined, session);
      [department] = await Department.create([{ company, ...input }], { session });
      await syncCompanyDepartmentNames(company, { add: input.departmentName, session });
    });

    return res.status(201).send({
      status: "success",
      data: (await enrichDepartmentsWithStats(company, [department]))[0],
      message: "Created successfully",
    });
  } catch (err) {
    next(departmentDuplicateError(err));
  }
};

// ================= UPDATE =================
export const updateDepartmentService = async (
  req: any,
  res: Response,
  next: NextFunction
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    const id = validDepartmentId(req.params.id);
    const input = departmentInput(req.body);
    const existingDepartment = await findDepartmentForMutation(req, id, true);
    if (req.body.companyId && String(req.body.companyId) !== String(existingDepartment.company)) throw generateError("Department company cannot be changed", 403);
    await mongoose.connection.transaction(async session => {
      await ensureUniqueDepartment(existingDepartment.company, input, existingDepartment._id, session);
      const oldName = existingDepartment.departmentName;
      existingDepartment.set(input);
      await existingDepartment.save({ session });
      if (input.departmentName && input.departmentName !== oldName) {
        await syncDepartmentRename(existingDepartment, oldName, session);
        await syncCompanyDepartmentNames(String(existingDepartment.company), { remove: oldName, add: input.departmentName, session });
      }
      else if (input.code) await WorkforceAssignment.updateMany({ ...liveDepartmentPolicies(existingDepartment), scopeType: "department", scopeId: existingDepartment._id }, { $set: { scopeNameSnapshot: `${existingDepartment.departmentName} (${existingDepartment.code})` } }, { session });
    });
    const updated = await getPopulatedDepartment(id);
    if (!updated) throw generateError("Department not found", 404);

    return res.status(200).send({
      status: "success",
      data: (await enrichDepartmentsWithStats(String(updated.company), [updated]))[0],
      message: "Updated successfully",
    });
  } catch (err) {
    next(departmentDuplicateError(err));
  }
};

// ================= ARCHIVE =================
export const getDepartmentArchiveImpactService = async (
  req: any,
  res: Response,
  next: NextFunction,
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    const { id } = req.params;
    const department = await findDepartmentForMutation(req, id);
    const impact = await getDepartmentArchiveImpact(department);

    return res.status(200).send({
      status: "success",
      data: impact,
      message: impact.canArchive
        ? "Department can be archived"
        : "Resolve department dependencies before archiving",
    });
  } catch (err) {
    next(err);
  }
};

export const archiveDepartmentService = async (
  req: any,
  res: Response,
  next: NextFunction,
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    const { id } = req.params;
    const reason = normalizeText(req.body?.reason);
    const requesterId = getRequesterId(req);

    if (reason.length < 3) {
      throw generateError("Archive reason must be at least 3 characters", 422);
    }

    if (!requesterId || !mongoose.Types.ObjectId.isValid(requesterId)) {
      throw generateError("Unable to identify the user archiving this department", 401);
    }

    const department = await findDepartmentForMutation(req, id);
    await mongoose.connection.transaction(async session => {
      const impact = await getDepartmentArchiveImpact(department, session);
      if (!impact.canArchive) {
        const error = generateError("Resolve department dependencies before archiving", 409); error.data = impact; throw error;
      }
      department.deletedAt = new Date();
      department.archivedBy = requesterId as any;
      department.archiveReason = reason;
      await department.save({ session });
      await syncCompanyDepartmentNames(String(department.company), { remove: department.departmentName, session });
    });
    const archived = department;

    return res.status(200).send({
      status: "success",
      data: {
        _id: archived._id,
        departmentName: archived.departmentName,
        archivedAt: archived.deletedAt,
        archivedBy: archived.archivedBy,
        archiveReason: archived.archiveReason,
      },
      message: "Department archived successfully",
    });
  } catch (err) {
    next(err);
  }
};

export const getDepartmentTransferPreviewService = async (
  req: any,
  res: Response,
  next: NextFunction
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    ensurePermission(
      req.bodyData || req.user,
      PERMISSION_KEYS.VIEW_USERS,
      "You do not have permission to view employees"
    );

    const department = await findDepartmentForMutation(req, req.params.id);
    const preview = await getDepartmentTransferPreview(department);

    return res.status(200).send({
      status: "success",
      data: preview,
      message: "Department transfer preview retrieved successfully",
    });
  } catch (err) {
    next(err);
  }
};

export const transferDepartmentEmployeesService = async (
  req: any,
  res: Response,
  next: NextFunction
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    ensurePermission(
      req.bodyData || req.user,
      PERMISSION_KEYS.EDIT_USERS,
      "You do not have permission to transfer employees"
    );

    const department = await findDepartmentForMutation(req, req.params.id);
    const reason = normalizeText(req.body?.reason);
    const defaultTargetDepartmentId = normalizeText(
      req.body?.targetDepartmentId
    );
    const teamMappings = Array.isArray(req.body?.teamMappings)
      ? req.body.teamMappings
      : [];
    const employeeOverrides = Array.isArray(req.body?.employeeOverrides)
      ? req.body.employeeOverrides
      : [];

    if (reason.length < 3) {
      throw generateError("Transfer reason must be at least 3 characters", 422);
    }

    if (
      !defaultTargetDepartmentId ||
      !mongoose.Types.ObjectId.isValid(defaultTargetDepartmentId) ||
      defaultTargetDepartmentId === String(department._id)
    ) {
      throw generateError("Select a valid destination department", 400);
    }

    const employees = await User.find({
      company: department.company,
      ...departmentMemberMatch(department),
      deletedAt: null,
    });

    if (employees.length === 0) {
      throw generateError("This department has no employees to transfer", 400);
    }

    const employeeById = new Map(
      employees.map((employee: any) => [String(employee._id), employee])
    );
    const overrideByEmployeeId = new Map<string, any>();
    const requestedDepartmentIds = new Set<string>([
      defaultTargetDepartmentId,
    ]);

    for (const override of employeeOverrides) {
      const employeeId = normalizeText(override?.employeeId);
      if (!employeeById.has(employeeId)) {
        throw generateError(
          "One or more employee overrides are outside this department",
          400
        );
      }

      const targetDepartmentId = normalizeText(
        override?.targetDepartmentId || defaultTargetDepartmentId
      );
      if (
        !mongoose.Types.ObjectId.isValid(targetDepartmentId) ||
        targetDepartmentId === String(department._id)
      ) {
        throw generateError(
          "One or more employee destination departments are invalid",
          400
        );
      }

      requestedDepartmentIds.add(targetDepartmentId);
      overrideByEmployeeId.set(employeeId, {
        ...override,
        targetDepartmentId,
      });
    }

    const targetDepartments = await Department.find({
      _id: {
        $in: Array.from(requestedDepartmentIds).map(
          (id) => new mongoose.Types.ObjectId(id)
        ),
      },
      company: department.company,
      deletedAt: null,
    });

    if (targetDepartments.length !== requestedDepartmentIds.size) {
      throw generateError(
        "One or more destination departments are unavailable",
        400
      );
    }

    const targetDepartmentById = new Map(
      targetDepartments.map((target: any) => [String(target._id), target])
    );
    const sourceTeams = getDepartmentTeams(department);
    const sourceTeamByName = new Map<string, any>(
      sourceTeams.map((team: any) => [
        normalizeText(team?.name).toLowerCase(),
        team,
      ])
    );
    const mappingBySourceTeamId = new Map<string, any>();
    const mappingBySourceTeamName = new Map<string, any>();

    teamMappings.forEach((mapping: any) => {
      const sourceTeamId = normalizeText(mapping?.sourceTeamId);
      const sourceTeamName = normalizeText(mapping?.sourceTeamName).toLowerCase();
      if (sourceTeamId) mappingBySourceTeamId.set(sourceTeamId, mapping);
      if (sourceTeamName) mappingBySourceTeamName.set(sourceTeamName, mapping);
    });

    const resolveTargetTeam = ({
      targetDepartment,
      targetTeamId,
    }: {
      targetDepartment: any;
      targetTeamId: string;
    }) => {
      if (!targetTeamId) return null;
      const team = getDepartmentTeams(targetDepartment).find(
        (candidate: any) =>
          String(candidate?._id || "") === targetTeamId &&
          candidate?.isActive !== false
      );
      if (!team) {
        throw generateError(
          `Select a valid team in ${targetDepartment.departmentName}`,
          400
        );
      }
      return team;
    };

    const officeLocationIds = employees
      .map((employee: any) => normalizeText(employee.officeLocation))
      .filter((id: string) => mongoose.Types.ObjectId.isValid(id));
    const managerIds = employees
      .map((employee: any) => normalizeText(employee.reportingManager))
      .filter((id: string) => mongoose.Types.ObjectId.isValid(id));

    const [officeLocations, reportingManagers] = await Promise.all([
      OfficeLocation.find({ _id: { $in: officeLocationIds } })
        .select("name code")
        .lean(),
      User.find({ _id: { $in: managerIds } })
        .select("name username")
        .lean(),
    ]);

    const officeLocationById = new Map(
      officeLocations.map((location: any) => [String(location._id), location])
    );
    const reportingManagerById = new Map(
      reportingManagers.map((manager: any) => [String(manager._id), manager])
    );
    const otherDepartmentHeadCount = department.departmentHead
      ? await Department.countDocuments({
          _id: { $ne: department._id },
          company: department.company,
          departmentHead: department.departmentHead,
          deletedAt: null,
        })
      : 0;
    const plans: any[] = [];

    for (const employee of employees) {
      const employeeId = String(employee._id);
      const override = overrideByEmployeeId.get(employeeId);
      const targetDepartmentId =
        override?.targetDepartmentId || defaultTargetDepartmentId;
      const targetDepartment = targetDepartmentById.get(targetDepartmentId);

      if (!targetDepartment) {
        throw generateError("Destination department not found", 400);
      }

      const sourceTeam = sourceTeams.find((team: any) => String(team._id) === normalizeText(employee.team)) || sourceTeamByName.get(
        normalizeText(employee.team).toLowerCase()
      );
      const mapping =
        (sourceTeam &&
          mappingBySourceTeamId.get(String(sourceTeam?._id || ""))) ||
        mappingBySourceTeamName.get(
          normalizeText(employee.team).toLowerCase()
        );
      const hasOverrideTeam = override &&
        Object.prototype.hasOwnProperty.call(override, "targetTeamId");
      const targetTeamId = normalizeText(
        hasOverrideTeam ? override?.targetTeamId : mapping?.targetTeamId
      );
      const targetTeam = resolveTargetTeam({
        targetDepartment,
        targetTeamId,
      });
      const previousUser = employee.toObject({ depopulate: true });
      const isSourceDepartmentHead =
        String(department.departmentHead || "") === employeeId;
      const nextRole =
        isSourceDepartmentHead &&
        otherDepartmentHeadCount === 0 &&
        normalizeRole(employee.role) === "departmenthead"
          ? "user"
          : normalizeRole(employee.role);
      const nextUser = {
        ...previousUser,
        department: normalizeText(targetDepartment.departmentName),
        team: normalizeText(targetTeam?.name),
        role: nextRole,
      };
      const snapshotContext = {
        officeLocation:
          officeLocationById.get(normalizeText(employee.officeLocation)) || null,
        reportingManager:
          reportingManagerById.get(normalizeText(employee.reportingManager)) ||
          null,
      };
      const previousSnapshot = await buildEmployeeAssignmentSnapshot(
        previousUser,
        {
          context: {
            department,
            team: sourceTeam || null,
            ...snapshotContext,
          },
        }
      );
      const nextSnapshot = await buildEmployeeAssignmentSnapshot(nextUser, {
        context: {
          department: targetDepartment,
          team: targetTeam,
          ...snapshotContext,
        },
      });

      plans.push({
        employee,
        nextRole,
        targetDepartment,
        targetTeam,
        previousSnapshot,
        nextSnapshot,
      });
    }

    const effectiveAt = new Date();
    const changeBatchId = new mongoose.Types.ObjectId().toString();
    const requesterId = getRequesterId(req);

    await mongoose.connection.transaction(async (session) => {
      for (const plan of plans) {
        await ensureCurrentEmployeeAssignment({
          user: plan.employee,
          changedBy: requesterId,
          source: "department_closure_backfill",
          session,
        });

        plan.employee.department = normalizeText(
          plan.targetDepartment.departmentName
        );
        plan.employee.team = normalizeText(plan.targetTeam?.name);
        plan.employee.role = plan.nextRole;
        plan.employee.updatedAt = effectiveAt;
        await plan.employee.save({ session });

        await recordEmployeeAssignmentChange({
          user: plan.employee,
          previousSnapshot: plan.previousSnapshot,
          nextSnapshot: plan.nextSnapshot,
          changedBy: requesterId,
          changeReason: reason,
          changeType: "department_transfer",
          changeBatchId,
          source: "department_closure",
          effectiveAt,
          session,
        });
      }

      if (department.departmentHead) {
        department.departmentHead = undefined;
        await department.save({ session });
      }
    });

    const refreshedDepartment = await Department.findById(
      department._id
    ).populate(
      "departmentHead",
      "name username role department"
    );
    const impact = await getDepartmentArchiveImpact(refreshedDepartment);

    return res.status(200).send({
      status: "success",
      data: {
        changeBatchId,
        transferredEmployees: plans.length,
        impact,
      },
      message: `${plans.length} employees transferred successfully`,
    });
  } catch (err) {
    next(err);
  }
};

// ================= ASSIGN HEAD =================
export const assignDepartmentHeadService = async (
  req: any,
  res: Response,
  next: NextFunction
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    ensurePermission(
      req.bodyData || req.user,
      PERMISSION_KEYS.CREATE_DEPARTMENT_HEADS,
      "You do not have permission to assign department heads"
    );

    const { id } = req.params;
    const departmentHeadId = normalizeText(req.body?.departmentHeadId || req.body?.userId);

    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw generateError("Invalid department id", 400);
    }

    const department = await Department.findOne({
      _id: id,
      deletedAt: null,
    });

    if (!department) {
      throw generateError("Department not found", 404);
    }

    await ensureCompanyManagementAccess({
      actor: req.bodyData || req.user,
      requestedCompanyId: String(department.company || ""),
      actionLabel: "manage departments for this company",
      allowSuperadminWithoutCompany: false,
    });

    const previousDepartmentHeadId = normalizeText(
      department.departmentHead
    );
    const requesterId = getRequesterId(req);

    if (!departmentHeadId) {
      await mongoose.connection.transaction(async (session) => {
        if (previousDepartmentHeadId) {
          const previousHead = await User.findById(
            previousDepartmentHeadId
          ).session(session);

          if (previousHead) {
            const previousUser = previousHead.toObject({ depopulate: true });
            const otherHeadAssignments = await Department.countDocuments({
              _id: { $ne: department._id },
              company: department.company,
              departmentHead: previousHead._id,
              deletedAt: null,
            }).session(session);

            if (
              otherHeadAssignments === 0 &&
              normalizeRole(previousHead.role) ===
                "departmenthead"
            ) {
              previousHead.role = "user";
              previousHead.updatedAt = new Date();
              await previousHead.save({ session });
              await recordEmployeeAssignmentChange({
                user: previousHead,
                previousUser,
                changedBy: requesterId,
                changeType: "department_head_removed",
                changeReason:
                  normalizeText(req.body?.reason) ||
                  `Removed as head of ${department.departmentName}`,
                source: "department_head_assignment",
                session,
              });
            }
          }
        }

        department.departmentHead = undefined;
        await department.save({ session });
      });
      const updated = await Department.findById(id).populate("departmentHead", "name username role department");

      return res.status(200).send({
        status: "success",
        data: (await enrichDepartmentsWithStats(String(department.company), [updated]))[0],
        message: "Department head removed successfully",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(departmentHeadId)) {
      throw generateError("Invalid departmentHeadId", 400);
    }

    const user = await User.findOne({
      _id: new mongoose.Types.ObjectId(departmentHeadId),
      company: department.company,
      deletedAt: null,
    });

    if (!user) {
      throw generateError("User not found in this company", 404);
    }

    const targetRole = normalizeRole(user.role);
    if (["admin", "superadmin", "hradmin"].includes(targetRole)) {
      throw generateError("Choose an employee or manager, not an admin account", 400);
    }

    const selectedUserBefore = user.toObject({ depopulate: true });
    await mongoose.connection.transaction(async (session) => {
      if (
        previousDepartmentHeadId &&
        previousDepartmentHeadId !== String(user._id)
      ) {
        const previousHead = await User.findById(
          previousDepartmentHeadId
        ).session(session);

        if (previousHead) {
          const previousUser = previousHead.toObject({ depopulate: true });
          const otherHeadAssignments = await Department.countDocuments({
            _id: { $ne: department._id },
            company: department.company,
            departmentHead: previousHead._id,
            deletedAt: null,
          }).session(session);

          if (
            otherHeadAssignments === 0 &&
            normalizeRole(previousHead.role) ===
              "departmenthead"
          ) {
            previousHead.role = "user";
            previousHead.updatedAt = new Date();
            await previousHead.save({ session });
            await recordEmployeeAssignmentChange({
              user: previousHead,
              previousUser,
              changedBy: requesterId,
              changeType: "department_head_replaced",
              changeReason:
                normalizeText(req.body?.reason) ||
                `Replaced as head of ${department.departmentName}`,
              source: "department_head_assignment",
              session,
            });
          }
        }
      }

      if (targetRole !== "hr" && targetRole !== "hradmin") user.role = "departmenthead";
      user.updatedAt = new Date();
      await user.save({ session });
      await recordEmployeeAssignmentChange({
        user,
        previousUser: selectedUserBefore,
        changedBy: requesterId,
        changeType: "department_head_assigned",
        changeReason:
          normalizeText(req.body?.reason) ||
          `Assigned as head of ${department.departmentName}`,
        source: "department_head_assignment",
        session,
      });

      department.departmentHead = user._id;
      await department.save({ session });
    });

    const updated = await Department.findById(id).populate("departmentHead", "name username role department");

    return res.status(200).send({
      status: "success",
      data: (await enrichDepartmentsWithStats(String(department.company), [updated]))[0],
      message: "Department head assigned successfully",
    });
  } catch (err) {
    next(err);
  }
};

// ================= ADD TEAM =================
export const addDepartmentTeamService = async (
  req: any,
  res: Response,
  next: NextFunction
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    const { id } = req.params;
    const name = normalizeText(req.body?.name || req.body?.teamName);
    const code = normalizeText(req.body?.code);
    const description = normalizeText(req.body?.description);

    if (!name) {
      throw generateError("Team name is required", 400);
    }
    if (req.body?.isActive !== undefined && typeof req.body.isActive !== "boolean") throw generateError("isActive must be a boolean", 422);

    const department = await findDepartmentForMutation(req, id);
    if (findDuplicateTeam(department, name)) {
      throw generateError("Team already exists in this department", 400);
    }

    (department as any).teams = [
      ...getDepartmentTeams(department),
      {
        name,
        code,
        description,
        isActive: req.body?.isActive !== false,
        createdAt: new Date(),
      },
    ];
    await department.save();

    const updated = await getPopulatedDepartment(id);

    return res.status(201).send({
      status: "success",
      data: (await enrichDepartmentsWithStats(String(department.company), [updated]))[0],
      message: "Team added successfully",
    });
  } catch (err) {
    next(err);
  }
};

// ================= UPDATE TEAM =================
export const updateDepartmentTeamService = async (
  req: any,
  res: Response,
  next: NextFunction
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    const { id, teamId } = req.params;
    validDepartmentId(teamId, "team id");
    const department = await findDepartmentForMutation(req, id);
    const team = findTeamById(department, teamId);

    if (!team) {
      throw generateError("Team not found", 404);
    }

    const oldName = normalizeText(team.name);
    const hasName = Object.prototype.hasOwnProperty.call(req.body || {}, "name") ||
      Object.prototype.hasOwnProperty.call(req.body || {}, "teamName");
    const nextName = hasName ? normalizeText(req.body?.name || req.body?.teamName) : oldName;

    if (!nextName) {
      throw generateError("Team name is required", 400);
    }

    if (
      nextName.toLowerCase() !== oldName.toLowerCase() &&
      findDuplicateTeam(department, nextName, teamId)
    ) {
      throw generateError("Team already exists in this department", 400);
    }

    if (req.body?.isActive !== undefined && typeof req.body.isActive !== "boolean") throw generateError("isActive must be a boolean", 422);
    await mongoose.connection.transaction(async session => {
      if (req.body?.isActive === false && team.isActive !== false) await ensureTeamUnused(department, team, session);
      team.name = nextName;
      if (Object.prototype.hasOwnProperty.call(req.body || {}, "code")) {
        team.code = normalizeText(req.body?.code);
      }
      if (Object.prototype.hasOwnProperty.call(req.body || {}, "description")) {
        team.description = normalizeText(req.body?.description);
      }
      if (Object.prototype.hasOwnProperty.call(req.body || {}, "isActive")) {
        team.isActive = req.body?.isActive !== false;
      }
      team.updatedAt = new Date();

      await department.save({ session });
      if (oldName !== nextName) await syncTeamRename(department, team, oldName, session);
    });

    const updated = await getPopulatedDepartment(id);

    return res.status(200).send({
      status: "success",
      data: (await enrichDepartmentsWithStats(String(department.company), [updated]))[0],
      message: "Team updated successfully",
    });
  } catch (err) {
    next(err);
  }
};

// ================= DELETE TEAM =================
export const deleteDepartmentTeamService = async (
  req: any,
  res: Response,
  next: NextFunction
) => {
  try {
    ensureDepartmentMutationAllowed(req);
    const { id, teamId } = req.params;
    validDepartmentId(teamId, "team id");
    const department = await findDepartmentForMutation(req, id);
    const team = findTeamById(department, teamId);

    if (!team) {
      throw generateError("Team not found", 404);
    }

    await mongoose.connection.transaction(async session => {
      await ensureTeamUnused(department, team, session);
      (department as any).teams = getDepartmentTeams(department).filter(
        (item: any) => String(item?._id || "") !== String(teamId)
      );
      await department.save({ session });
    });

    const updated = await getPopulatedDepartment(id);

    return res.status(200).send({
      status: "success",
      data: (await enrichDepartmentsWithStats(String(department.company), [updated]))[0],
      message: "Team deleted successfully",
    });
  } catch (err) {
    next(err);
  }
};

// ================= GET ALL =================
export const getDepartmentsService = async (
  req: any,
  res: Response,
  next: NextFunction,
) => {
  try {
    const role = getRequesterRole(req);
    const company = getScopedCompanyId(req);
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw generateError("Invalid department pagination: page must be positive and limit must be 1-100", 400);
    const search = normalizeText(req.query.search);
    if (search.length > 100) throw generateError("Department search is too long", 400);

    ensurePermission(
      req.bodyData || req.user,
      PERMISSION_KEYS.VIEW_DEPARTMENTS,
      "You do not have permission to view departments"
    );

    if (!company) {
      return res.status(200).send({
        status: "success",
        data: [],
        pagination: {
          total: 0,
          page,
          limit,
          totalPages: 0,
        },
      });
    }

    if (!mongoose.Types.ObjectId.isValid(company)) {
      return res.status(400).send({
        status: "error",
        data: null,
        message: "Invalid companyId",
      });
    }

    const match: any = { company, deletedAt: null };
    if (role === "departmenthead") match.departmentHead = getRequesterId(req);
    if (role === "hr") match.$or = [{ departmentName: { $in: getHrScopeDepartments(req).map(exactDepartmentText) } }, { departmentHead: getRequesterId(req) }];
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      match.$and = [{ $or: [{ departmentName: pattern }, { code: pattern }] }];
    }
    const [data, total] = await Promise.all([
      Department.find(match).populate("departmentHead", "name username role department").sort({ departmentName: 1, _id: 1 }).skip((page - 1) * limit).limit(limit),
      Department.countDocuments(match),
    ]);
    const scopeNotice = role === "hr" && !getHrScopeDepartments(req).length && !total
      ? "Your HR department coverage is not configured. Ask an HR Admin to assign your HR scope. This does not mean the company has no departments."
      : role === "departmenthead" && !total && !search ? "No active departments currently list you as their head. Ask an HR Admin to review your head assignments." : undefined;
    return res.status(200).send({ status: "success", data: await enrichDepartmentsWithStats(company, data), scopeNotice, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } });
  } catch (err) {
    next(err);
  }
};
