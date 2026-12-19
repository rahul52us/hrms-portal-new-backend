import assert from "node:assert/strict";
import { attendanceCsvCell, buildAttendanceStatementCsv } from "./attendance.service";

assert.equal(attendanceCsvCell("plain"), "plain");
assert.equal(attendanceCsvCell('Office, "North"'), '"Office, ""North"""');
for (const value of ['=1+1', '+SUM(A1:A2)', '-1+2', '@SUM(A1)', '  =1+1', '\t+1', '\r\n@SUM(A1)', '\u0000=1', '\uFEFF=1']) {
  const encoded = attendanceCsvCell(value);
  assert.ok(encoded.startsWith("'") || encoded.startsWith('"\''), `Formula prefix escaped: ${JSON.stringify(value)}`);
}
assert.equal(attendanceCsvCell(480), '480');
assert.equal(attendanceCsvCell('2026-09-19'), '2026-09-19');
assert.equal(attendanceCsvCell('Delhi - North'), 'Delhi - North');

const csv = buildAttendanceStatementCsv([
  {
    attendanceDate: "2026-09-19",
    status: "present",
    dayTypeSnapshot: "working_day",
    workMode: "office",
    punchSessions: [
      {
        punchIn: "2026-09-19T03:30:00.000Z",
        punchOut: "2026-09-19T12:30:00.000Z",
      },
    ],
    workedMinutes: 540,
    lateMinutes: 0,
    earlyExitMinutes: 0,
    overtimeMinutes: 60,
    officeLocationNameSnapshot: "Delhi, North",
    state: "calculated",
  },
]);

assert.match(csv, /^Date,Day,Status,/);
assert.match(csv, /2026-09-19,Saturday,present,working_day,office/);
assert.match(csv, /"Delhi, North",calculated$/);
const malicious = buildAttendanceStatementCsv([{ attendanceDate: '2026-09-19', officeLocationNameSnapshot: '=HYPERLINK("https://example.invalid","Office")', workedMinutes: 480 }]);
assert.ok(malicious.includes('"\'=HYPERLINK(""https://example.invalid"",""Office"")"'));

console.log("attendance history tests passed");
