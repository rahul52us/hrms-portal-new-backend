export const WORK_SCHEDULE_SOURCE_INDEX = "work_schedule_migration_source_unique";
const key = { company: 1, sourceAttendancePolicy: 1 } as const;
const filter = { sourceAttendancePolicy: { $type: "objectId" } };
const sameKey = (index: any) => Object.keys(index.key || {}).length === 2 && index.key.company === 1 && index.key.sourceAttendancePolicy === 1;
const correct = (index: any) => sameKey(index) && index.unique === true && !index.sparse && JSON.stringify(index.partialFilterExpression) === JSON.stringify(filter);

/** Builds the replacement before dropping the known legacy index; never updates schedule documents. */
export async function repairWorkScheduleSourceIndex(collection: any, apply = false) {
  let indexes: any[];
  try { indexes = await collection.indexes(); }
  catch (error: any) { if (error.code === 26) return { apply, state: "collection_not_created", changed: false }; throw error; }
  const candidates = indexes.filter(sameKey);
  const legacy = candidates.filter((index) => index.name === "company_1_sourceAttendancePolicy_1" && index.unique === true && index.sparse === true && !index.partialFilterExpression);
  const unknown = candidates.filter((index) => !correct(index) && !legacy.includes(index));
  if (unknown.length) throw new Error("Unrecognized source index options; inspect them manually. No indexes changed.");
  const duplicateSources = await collection.aggregate([
    { $match: filter }, { $group: { _id: { company: "$company", source: "$sourceAttendancePolicy" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } }, { $limit: 1 },
  ]).toArray();
  if (duplicateSources.length) throw new Error("Duplicate populated migration sources exist. No indexes or documents changed; investigate before repair.");
  const desired = candidates.find(correct);
  const summary = { apply, legacyIndexes: legacy.map((index) => index.name), replacementExists: !!desired, changed: false };
  if (!apply) return summary;
  if (!desired) await collection.createIndex(key, { name: WORK_SCHEDULE_SOURCE_INDEX, unique: true, partialFilterExpression: filter });
  // Refuse to remove the old guard unless the desired replacement is verified in the database.
  const current = await collection.indexes();
  if (!current.some(correct)) throw new Error("Replacement index was not verified; legacy index retained.");
  for (const index of legacy) await collection.dropIndex(index.name);
  return { ...summary, changed: !desired || legacy.length > 0 };
}
