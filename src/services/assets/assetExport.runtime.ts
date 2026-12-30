import type { Model } from "mongoose";

const verified = new WeakSet<Promise<unknown>>();

/**
 * Mongoose caches Model.init(), including rejected promises. A transient startup
 * failure can otherwise break every later poll and manual retry in this process.
 * Verify the actual indexes before recovering; never rebuild or drop them here.
 */
export async function ensureExportModel(model: Model<any>) {
  const initialization = model.init();
  if (verified.has(initialization)) return;

  try {
    await initialization;
  } catch (error) {
    const { toCreate, toDrop } = await model.diffIndexes();
    if (toCreate.length || toDrop.length) throw error;

    verified.add(initialization);
    console.warn("Asset export startup recovered after verifying indexes", {
      model: model.modelName,
      ...exportErrorDetails(error),
    });
  }
}

const databaseErrors: Record<number, string> = {
  13: "MongoDB access denied",
  18: "MongoDB authentication failed",
  20: "Unsupported database operation; check replica set configuration",
  26: "Export collection missing",
  50: "Database query timed out",
  85: "Index options conflict",
  86: "Index keys conflict",
  112: "Concurrent write conflict",
  239: "Database snapshot expired",
  251: "Database transaction no longer active",
  11000: "Duplicate unique key",
};

const knownNames = new Set([
  "MongoNetworkError", "MongoNetworkTimeoutError", "MongoServerSelectionError",
  "MongooseServerSelectionError", "MongoServerError", "MongoNotConnectedError",
  "MongooseError", "CastError", "ValidationError", "TypeError", "MongoExpiredSessionError",
]);

/** Never log raw driver messages, queries, object keys, job data or credentials. */
export function exportErrorDetails(error: unknown) {
  const issue = error as { name?: string; code?: number; statusCode?: number } | null;
  const type = issue?.name && knownNames.has(issue.name) ? issue.name : "Error";
  const code = issue?.code;
  if (typeof code === "number" && Number.isInteger(code)) {
    return { type, code, reason: databaseErrors[code] || "Database operation failed" };
  }
  if (Number.isInteger(issue?.statusCode)) return { type, status: issue?.statusCode };
  return { type };
}

let lastFailure: { key: string; time: number } | undefined;

/** Keep retrying every minute, but repeat an identical alert at most every 15 minutes. */
export function reportExportFailure(stage: string, error: unknown) {
  const details = { stage, ...exportErrorDetails(error) };
  const key = JSON.stringify(details);
  const time = Date.now();
  if (lastFailure?.key === key && time - lastFailure.time < 15 * 60_000) return;

  lastFailure = { key, time };
  console.error("Asset export worker failed", details);
}

export function reportExportRecovery() {
  if (!lastFailure) return;
  lastFailure = undefined;
  console.info("Asset export worker recovered");
}
