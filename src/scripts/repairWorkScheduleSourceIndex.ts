import "dotenv/config";
import mongoose from "mongoose";
import { repairWorkScheduleSourceIndex } from "../services/workforcePolicy/workScheduleIndex.utils";

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
  const apply = process.argv.includes("--apply");
  try {
    await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
    const result = await repairWorkScheduleSourceIndex(mongoose.connection.db.collection("workschedules"), apply);
    console.log(JSON.stringify({ ...result, effect: "Only the known work-schedule migration-source index is repaired. No company, employee, schedule or payroll document is updated or deleted." }));
  } finally { await mongoose.disconnect(); }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
