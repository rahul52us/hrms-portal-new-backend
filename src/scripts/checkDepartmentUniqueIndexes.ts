import dotenv from "dotenv";
import mongoose from "mongoose";
import { ensureDepartmentUniqueIndexes } from "../services/department/departmentIndexes.utils";

dotenv.config();
async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  try {
    const result = await ensureDepartmentUniqueIndexes(mongoose.connection.collection("departments"), process.argv.includes("--apply"));
    console.log(JSON.stringify(result, null, 2));
    if (!result.ready) { console.error("Manual review is required. No documents or indexes were changed; do not delete or merge departments without reviewing their dependencies."); process.exitCode = 1; }
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
