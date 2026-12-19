import mongoose from "mongoose";
import { NextFunction, Response } from "express";
import { generateError } from "../../config/Error/functions";
import { create_office_location_repo, get_office_locations_repo } from "../../repository/officeLocation/officeLocation.repository";
import OfficeLocation from "../../schemas/OfficeLocation/OfficeLocation.schema";
import Assignment from "../../schemas/WorkforcePolicy/WorkforcePolicyAssignment.schema";
import { ensureCompanyManagementAccess } from "../company/utils/activityGuards";
import { ensurePermission, PERMISSION_KEYS } from "../permissions/permission.utils";
import { normalizeLeaveRole } from "../leave/leaveAccess.utils";
import { ensureLocationUnused, liveLocationPolicies, locationImpact } from "./officeLocationImpact.service";
import { locationMutationError, normalizeLocationPayload, validateLocationCoordinates } from "./officeLocation.utils";

const actor = (req: any) => req.bodyData || req.user;
const role = (req: any) => normalizeLeaveRole(actor(req)?.role);
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function companyId(req: any) {
  const own = String(actor(req)?.company || "").trim();
  const requested = String(req.body?.companyId || req.body?.company || req.query?.companyId || "").trim();
  if (role(req) !== "superadmin" && requested && requested !== own) throw generateError("You can only access locations from your company", 403);
  const value = role(req) === "superadmin" ? requested : own;
  if (!mongoose.Types.ObjectId.isValid(value)) throw generateError("A valid companyId is required", 400);
  return value;
}

function requireAccess(req: any, manage = false) {
  const roles = manage ? ["superadmin", "admin", "hradmin"] : ["superadmin", "admin", "hradmin", "hr", "departmenthead"];
  if (!roles.includes(role(req))) throw generateError(manage ? "Only company Admins and HR Admins can manage locations" : "You cannot view office locations", 403);
  ensurePermission(actor(req), manage ? PERMISSION_KEYS.MANAGE_LOCATIONS : PERMISSION_KEYS.VIEW_LOCATIONS, manage ? "You do not have permission to manage locations" : "You do not have permission to view locations");
}

async function managedLocation(req: any) {
  requireAccess(req, true);
  if (!mongoose.Types.ObjectId.isValid(String(req.params.id || ""))) throw generateError("Invalid location id", 400);
  const location = await OfficeLocation.findOne({ _id: req.params.id, deletedAt: null });
  if (!location) throw generateError("Location not found", 404);
  await ensureCompanyManagementAccess({ actor: actor(req), requestedCompanyId: String(location.company), actionLabel: "manage locations for this company", allowSuperadminWithoutCompany: false });
  return location;
}

async function ensureUnique(company: any, name: string, code: string, excludeId?: any, session?: mongoose.ClientSession) {
  const duplicate = await OfficeLocation.findOne({ company, deletedAt: null, ...(excludeId ? { _id: { $ne: excludeId } } : {}), $or: [
    { name: new RegExp(`^${escapeRegex(name)}$`, "i") }, { code: new RegExp(`^${escapeRegex(code)}$`, "i") },
  ] }).session(session || null).lean();
  if (duplicate) throw generateError("A location with this name or code already exists for this company", 409);
}

// Increment the shared location fence inside the same transaction as dependency checks and label updates.
async function saveLocation(location: any, values: any, session: mongoose.ClientSession) {
  const updated = await OfficeLocation.findOneAndUpdate({ _id: location._id, company: location.company, deletedAt: null, __v: location.__v ?? { $in: [null, 0] } },
    { $set: values, $inc: { __v: 1, assetImportFence: 1 } }, { new: true, runValidators: true, session });
  if (!updated) throw generateError("This location changed in another request. Reload before trying again.", 409);
  return updated;
}

export async function createOfficeLocationService(req: any, res: Response, next: NextFunction) {
  try {
    requireAccess(req, true);
    const company = companyId(req), payload = normalizeLocationPayload(req.body, true);
    validateLocationCoordinates(payload.latitude, payload.longitude);
    await ensureCompanyManagementAccess({ actor: actor(req), requestedCompanyId: company, actionLabel: "manage locations for this company", allowSuperadminWithoutCompany: false });
    await ensureUnique(company, payload.name, payload.code);
    const location = await create_office_location_repo({ ...payload, company });
    return res.status(201).send({ status: "success", data: location, message: "Location created successfully" });
  } catch (error) { next(locationMutationError(error)); }
}

export async function updateOfficeLocationService(req: any, res: Response, next: NextFunction) {
  try {
    const location = await managedLocation(req), payload = normalizeLocationPayload(req.body);
    if (!Object.keys(payload).length) throw generateError("Provide at least one editable location field", 422);
    const nextName = payload.name ?? location.name, nextCode = payload.code ?? location.code;
    validateLocationCoordinates(payload.latitude === undefined ? location.latitude : payload.latitude, payload.longitude === undefined ? location.longitude : payload.longitude);
    let updated: any;
    await mongoose.connection.transaction(async session => {
      await ensureUnique(location.company, nextName, nextCode, location._id, session);
      if (payload.is_active === false && location.is_active !== false) await ensureLocationUnused(location, session);
      updated = await saveLocation(location, payload, session);
      if (nextName !== location.name || nextCode !== location.code) await Assignment.updateMany(liveLocationPolicies(location), { $set: { scopeNameSnapshot: `${nextName}${nextCode ? ` (${nextCode})` : ""}` } }, { session });
    });
    return res.status(200).send({ status: "success", data: updated, message: "Location updated successfully" });
  } catch (error) { next(locationMutationError(error)); }
}

export async function getOfficeLocationImpactService(req: any, res: Response, next: NextFunction) {
  try { return res.status(200).send({ status: "success", data: await locationImpact(await managedLocation(req)) }); }
  catch (error) { next(error); }
}

export async function deleteOfficeLocationService(req: any, res: Response, next: NextFunction) {
  try {
    const location = await managedLocation(req);
    await mongoose.connection.transaction(async session => {
      await ensureLocationUnused(location, session);
      await saveLocation(location, { deletedAt: new Date(), is_active: false }, session);
    });
    return res.status(200).send({ status: "success", message: "Location deleted successfully" });
  } catch (error) { next(locationMutationError(error)); }
}

export async function getOfficeLocationsService(req: any, res: Response, next: NextFunction) {
  try {
    requireAccess(req);
    const company = companyId(req), page = req.query.page === undefined ? 1 : Number(req.query.page), limit = req.query.limit === undefined ? 10 : Number(req.query.limit);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw generateError("Location page must be positive and limit must be 1-100", 400);
    const search = String(req.query.search || "").trim();
    if (search.length > 100) throw generateError("Location search is too long", 400);
    if (req.query.activeOnly !== undefined && !["true", "false"].includes(String(req.query.activeOnly))) throw generateError("activeOnly must be true or false", 400);
    await ensureCompanyManagementAccess({ actor: actor(req), requestedCompanyId: company, actionLabel: "view locations for this company", allowSuperadminWithoutCompany: false });
    let locationIds: string[] | undefined;
    if (role(req) === "hr") {
      const scope = actor(req)?.hrScope || {}, input = scope.officeLocations || scope.officeLocationIds || scope.locations || scope.locationIds || [];
      locationIds = (Array.isArray(input) ? input : [input]).map((item: any) => String(item?._id || item || "")).filter((id: string) => mongoose.Types.ObjectId.isValid(id));
      if (!locationIds.length) return res.status(200).send({ status: "success", data: [], pagination: { total: 0, page, limit, totalPages: 0 }, scopeNotice: "Your HR office-location coverage is not configured. Ask an HR Admin to assign the offices you manage. No company-wide location access is granted." });
    }
    const data = await get_office_locations_repo(company, page, limit, search, { activeOnly: req.query.activeOnly === "true", locationIds });
    return res.status(200).send({ status: "success", ...data });
  } catch (error) { next(error); }
}
