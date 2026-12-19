import { generateError } from "../../config/Error/functions";

export function normalizeLocationPayload(body: any, create = false) {
  const payload: Record<string, any> = {};
  const required = new Set(["name", "code", "city"]);
  for (const key of ["name", "code", "address", "city", "state", "country", "pinCode"]) {
    const source = key === "pinCode" && !Object.prototype.hasOwnProperty.call(body || {}, key) ? "postalCode" : key;
    if (!create && !Object.prototype.hasOwnProperty.call(body || {}, source)) continue;
    const value = body?.[source];
    if (value != null && typeof value !== "string") throw generateError(`${key} must be text`, 422);
    const text = String(value ?? "").trim();
    if (required.has(key) && !text) throw generateError(`Location ${key} is required`, 422);
    payload[key] = key === "code" ? text.toUpperCase() : text;
  }
  for (const key of ["latitude", "longitude"]) {
    if (!Object.prototype.hasOwnProperty.call(body || {}, key)) continue;
    const value = body[key];
    if (value === null || value === undefined || typeof value === "string" && !value.trim()) payload[key] = null;
    else {
      if (!["string", "number"].includes(typeof value) || !Number.isFinite(Number(value))) throw generateError(`${key} must be a number`, 422);
      payload[key] = Number(value);
    }
  }
  if (Object.prototype.hasOwnProperty.call(body || {}, "is_active")) {
    if (typeof body.is_active !== "boolean") throw generateError("is_active must be a boolean", 422);
    payload.is_active = body.is_active;
  }
  return payload;
}

export function validateLocationCoordinates(latitude: any, longitude: any) {
  const hasLatitude = latitude !== null && latitude !== undefined;
  const hasLongitude = longitude !== null && longitude !== undefined;
  if (hasLatitude !== hasLongitude) throw generateError("Latitude and longitude must be provided together", 422);
  if (hasLatitude && (latitude < -90 || latitude > 90)) throw generateError("Latitude must be between -90 and 90", 422);
  if (hasLongitude && (longitude < -180 || longitude > 180)) throw generateError("Longitude must be between -180 and 180", 422);
}

export function locationMutationError(error: any) {
  if (error?.code === 11000) return generateError("A location with this name or code already exists for this company", 409);
  if (error?.name === "ValidationError") return generateError("Location values are invalid. Check the name, code, city and coordinates.", 422);
  return error;
}
