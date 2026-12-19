import dotenv from "dotenv";
import mongoose from "mongoose";
import { ensureLocationNameIndex } from "../services/officeLocation/officeLocationIndexes.utils";

dotenv.config();
async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
  try {
    const result = await ensureLocationNameIndex(mongoose.connection.collection("officelocations"), process.argv.includes("--apply"));
    console.log(JSON.stringify(result, null, 2));
    if (!result.ready) { console.error("Review duplicate or blank location names and their dependencies before applying the index. No documents or indexes were changed."); process.exitCode = 1; }
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
