import { ClientSession, Types } from "mongoose";
import AttendancePeriod from "../../schemas/Attendance/AttendancePeriod.schema";
import AttendanceRecord from "../../schemas/Attendance/AttendanceRecord.schema";
import LeaveRequest from "../../schemas/Leave/LeaveRequest.schema";
import PayrollRun from "../../schemas/Payroll/PayrollRun.schema";
import RemoteWork from "../../schemas/Request/RemoteWorkRequest.schema";
import Timesheet from "../../schemas/Timesheet/Timesheet.schema";
import DayControl from "../../schemas/Timesheet/TimesheetDayControl.schema";

/**
 * Read only blocking dates, not attendance details, salaries or leave reasons.
 * Rebuild this index inside the write transaction, not just on the preview.
 */
export async function loadRosterGuards(
  company: Types.ObjectId,
  employees: Types.ObjectId[],
  dates: string[],
  session: ClientSession | null
) {
  const from = dates[0];
  const to = dates[dates.length - 1];
  const people = { company, employee: { $in: employees } };
  const days = { ...people, attendanceDate: { $in: dates } };
  const requests = {
    ...people,
    status: { $in: ["submitted", "manager_approved", "approved"] },
    fromDate: { $lte: to },
    toDate: { $gte: from },
  };

  const periods = await AttendancePeriod.find({
    company,
    status: "locked",
    startDate: { $lte: to },
    endDate: { $gte: from },
  }).session(session).select("startDate endDate").lean();

  const runs = await PayrollRun.find({
    company,
    status: { $ne: "cancelled" },
    cycleStartDate: { $lte: to },
    cycleEndDate: { $gte: from },
  }).session(session).select("cycleStartDate cycleEndDate").lean();

  const blocked = new Map<string, string>();
  const fields = "employee attendanceDate";

  for (const row of await AttendanceRecord.find(days).session(session).select(fields).lean()) {
    blocked.set(`${row.employee}:${row.attendanceDate}`, "Attendance already recorded");
  }

  for (const row of await Timesheet.find(days).session(session).select(fields).lean()) {
    blocked.set(`${row.employee}:${row.attendanceDate}`, "Timesheet already recorded");
  }

  const controls = await DayControl.find({ ...days, payrollLockedAt: { $ne: null } })
    .session(session).select(fields).lean();

  for (const row of controls) {
    blocked.set(`${row.employee}:${row.attendanceDate}`, "Timesheet locked for payroll");
  }

  // Include intervening dates: changing a weekly off can change leave charges.
  const leave = await LeaveRequest.find(requests).session(session).select("employee fromDate toDate").lean();
  const remote = await RemoteWork.find(requests).session(session).select("employee fromDate toDate").lean();
  for (const request of [...leave, ...remote]) {
    for (const date of dates) {
      if (date >= request.fromDate && date <= request.toDate) {
        blocked.set(`${request.employee}:${date}`, "Pending or approved leave or WFH");
      }
    }
  }

  return (employee: string, date: string) => {
    if (periods.some(p => p.startDate <= date && p.endDate >= date)) return "Attendance cycle locked";
    if (runs.some(r => r.cycleStartDate <= date && r.cycleEndDate >= date)) return "Payroll in progress or finalized";
    return blocked.get(`${employee}:${date}`) || null;
  };
}
