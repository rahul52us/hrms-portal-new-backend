export async function ensureDepartmentUniqueIndexes(collection: any, apply = false) {
  const conflicts: any[] = [];
  for (const field of ["departmentName", "code"]) {
    const rows = await collection.aggregate([
      { $match: { deletedAt: null } },
      { $group: { _id: { company: "$company", value: { $toLower: { $trim: { input: { $ifNull: [`$${field}`, ""] } } } } }, count: { $sum: 1 }, ids: { $push: "$_id" } } },
      { $match: { $or: [{ count: { $gt: 1 } }, { "_id.value": "" }] } },
    ]).toArray();
    conflicts.push(...rows.map((row: any) => ({ field, ...row })));
  }
  if (conflicts.length) return { ready: false, applied: false, conflicts };
  if (apply) for (const field of ["departmentName", "code"]) await collection.createIndex(
    { company: 1, [field]: 1 },
    { name: `active_department_${field}_unique`, unique: true, partialFilterExpression: { deletedAt: null }, collation: { locale: "en", strength: 2 } }
  );
  return { ready: true, applied: apply, conflicts: [] };
}
