export async function ensureLocationNameIndex(collection: any, apply = false) {
  const conflicts = await collection.aggregate([
    { $match: { deletedAt: null } },
    { $group: { _id: { company: "$company", name: { $toLower: { $trim: { input: { $ifNull: ["$name", ""] } } } } }, count: { $sum: 1 }, ids: { $push: "$_id" } } },
    { $match: { $or: [{ count: { $gt: 1 } }, { "_id.name": "" }] } },
  ]).toArray();
  if (conflicts.length) return { ready: false, applied: false, conflicts };
  if (apply) await collection.createIndex({ company: 1, name: 1 }, { name: "active_office_location_name_unique", unique: true, partialFilterExpression: { deletedAt: null }, collation: { locale: "en", strength: 2 } });
  return { ready: true, applied: apply, conflicts: [] };
}
