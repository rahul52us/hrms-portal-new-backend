import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import mongoose from "mongoose";
import { decodePDFRawStream, PDFDocument, PDFHexString, PDFRawStream, rgb } from "pdf-lib";
import { createPayslipPdfText, normalizePayslipPdfText } from "./payslipPdfText";
import { setAuthenticatedCompany } from "../../modules/config/requestCompanyContext";
import PayrollRun from "../../schemas/Payroll/PayrollRun.schema";
import PayrollFinalizedResult from "../../schemas/Payroll/PayrollFinalizedResult.schema";
import PayrollAccessLog from "../../schemas/Payroll/PayrollAccessLog.schema";
import PayrollPayslip, { PAYSLIP_TEMPLATE_VERSION } from "../../schemas/Payroll/PayrollPayslip.schema";
import {
  buildPayrollPayslipDocuments,
  downloadMyPayrollPayslipService,
  listMyPayrollPayslipsService,
  normalizePayslipPeriodFilter,
  payrollPayslipNumber,
  payslipContentHash,
  renderPayrollPayslipPdf,
} from "./payrollPayslip.service";

const objectId = () => new mongoose.Types.ObjectId();

async function testPayslipDocumentsAndPdf() {
  const company = objectId();
  const employee = objectId();
  const run = {
    _id: objectId(),
    company,
    companyNameSnapshot: "Acme Technologies",
    companyCodeSnapshot: "ACME",
    periodKey: "2026-09",
    cycleStartDate: "2026-08-26",
    cycleEndDate: "2026-09-25",
    finalizationVersion: 2,
    currency: "INR",
    currencyMinorUnits: 2,
  };
  const result = {
    _id: objectId(),
    employee,
    identity: { name: "Asha Sharma", code: "ACME-101", username: "asha@example.com" },
    organization: {
      designation: "Software Engineer",
      departmentName: "Engineering",
      teamName: "Platform",
      officeLocationName: "Delhi",
    },
    payrollDays: { paidDays: 29, unpaidDays: 1, totalDays: 30, approvedOvertimeMinutes: 60 },
    recurringComponents: [
      { componentName: "Basic salary", componentCode: "BASIC", category: "earning", payableAmountMinor: 5000000 },
      { componentName: "Provident fund", componentCode: "PF_MANUAL", category: "deduction", payableAmountMinor: 0 },
    ],
    oneTimeInputs: [
      { componentName: "Performance bonus", componentCode: "BONUS", inputType: "earning", amountMinor: 250000 },
      { componentName: "Travel reimbursement", componentCode: "TRAVEL", inputType: "reimbursement", amountMinor: 50000 },
    ],
    statutoryContributions: [
      { name: "Employee provident fund", code: "EPF_EMPLOYEE", side: "employee_deduction", amountMinor: 180000 },
      { name: "Employer provident fund", code: "EPF_EMPLOYER", side: "employer_contribution", amountMinor: 180000 },
    ],
    totals: {
      grossEarningsMinor: 5250000,
      totalDeductionsMinor: 180000,
      totalReimbursementsMinor: 50000,
      employerContributionsMinor: 180000,
      netPayMinor: 5120000,
    },
    currency: "INR",
    currencyMinorUnits: 2,
    snapshotHash: "a".repeat(64),
  };
  const issuedAt = new Date("2026-10-06T05:30:00.000Z");
  const [document] = buildPayrollPayslipDocuments({
    run,
    results: [result],
    company: {
      company_name: "Acme Technologies",
      companyCode: "ACME",
      logo: {
        name: "acme.png",
        type: "image/png",
        url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAAA8CAYAAADha7EVAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAJ4SURBVHhe7ZjNTQMxEEZphpoogEKQKIQLTaSANJAWOCEhIXHggHIw4i8h+33etVcRIzxvpHdZ2c5hX74Z78Xl9VMBiOJi+gDgL0FACAUBIRQEhFAQEEJBQAgFASEUBIRQEBBCQUAIBQEhFASEUBAQQkFACAUBIRQEhFAQEEJBQAglpYA3u+Jr9yJre7na7KenHuph8yzrs5NQwJeynZpxqLdyI+vbqErt6gyij0I+Ae/epjqc1PbO7JllTuiZenwtV3JWPtIJuJhUXWKslO+nSMJkAt6+locTA/Zlu5vObPtyf2v2Cs/l/nGy9bvcrFcTvz9xxyKVgHJB+Eg7kdILJNhWvjBDuj1diTseiQTUxPoSTZ8vS2H2NCanJmHbvlHJI6Ak3fHFSzIuSSFndcxzhxRc+I0kpBFQJPudcr1CmVaafZZbSxIB9bZ6Oue5llqf50Rm0mw1OQSUxDJyyZp6qjHHnY8UAoowtr1qSvp15jwEXE0CAVWs9mQzSWnXIeBahhdQ5zUv1SemDbtvgnpmXWqYZ3AB3eWis9w3wUZRPcdERtrRBXSfV7rLtFd3bmVeFIy8mUUcWkDXKteUpptLViOq4PbNjAQJGFhAvXysrsY2vCSTXl46knNQxhXQCNLa6pwoutel2Vfp2tqfoSU1x2ZYAVWi+XQ6wchrk8rNgh2lrT0fgwqoidP3snV/VeC1EjqhEzKkgHr56G91mqCutf5Qb8eu6ufkY0ABjQzuErGES7aGc1T+YyGeMqCA8J9AQAgFASEUBIRQEBBCQUAIBQEhFASEUBAQQkFACAUBIRQEhFAQEEJBQAgFASEUBIRQEBBCQUAI5R0sQHpIZYdC4gAAAABJRU5ErkJggg==",
      },
      registeredAddress: {
        addressLine1: "12 Connaught Place",
        addressLine2: "Block A",
        city: "New Delhi",
        state: "Delhi",
        postalCode: "110001",
        country: "India",
      },
    },
    actorId: objectId(),
    issuedAt,
  });

  assert.equal(document.payslipNumber, "ACME-202609-ACME-101-F2");
  assert.equal(document.templateVersion, PAYSLIP_TEMPLATE_VERSION);
  assert.equal(document.contentHash.length, 64);
  assert.deepEqual(document.companySnapshot.registeredAddress, {
    addressLine1: "12 Connaught Place",
    addressLine2: "Block A",
    city: "New Delhi",
    state: "Delhi",
    postalCode: "110001",
    country: "India",
  });
  assert.equal(document.companySnapshot.logo?.type, "image/png");
  assert.equal(document.amountsSnapshot.totalReimbursementsMinor, 50000);
  assert.equal(document.amountsSnapshot.netPayMinor, document.amountsSnapshot.grossEarningsMinor - document.amountsSnapshot.totalDeductionsMinor + document.amountsSnapshot.totalReimbursementsMinor);
  assert.equal(document.contentHash, payslipContentHash({
    payslipNumber: document.payslipNumber,
    templateVersion: document.templateVersion,
    periodKey: document.periodKey,
    finalizationVersion: document.finalizationVersion,
    currency: document.currency,
    currencyMinorUnits: document.currencyMinorUnits,
    companySnapshot: document.companySnapshot,
    employeeSnapshot: document.employeeSnapshot,
    amountsSnapshot: document.amountsSnapshot,
    sourceSnapshotHash: document.sourceSnapshotHash,
    issuedAt: document.issuedAt,
  }));

  const model = new PayrollPayslip(document);
  await model.validate();
  const pdf = await renderPayrollPayslipPdf({ payslip: document, run, result });
  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  const loaded = await PDFDocument.load(pdf);
  assert.ok(loaded.getPageCount() >= 1);
  if (process.env.PAYSLIP_SAMPLE_PATH) {
    await mkdir(dirname(process.env.PAYSLIP_SAMPLE_PATH), { recursive: true });
    await writeFile(process.env.PAYSLIP_SAMPLE_PATH, pdf);
  }
  const [unicodeDocument] = buildPayrollPayslipDocuments({
    run: { ...run, companyNameSnapshot: "Acme \u092d\u093e\u0930\u0924" }, results: [{ ...result, identity: { ...result.identity, name: "Ren\u00e9e \u091c\u094b\u0936\u0940" } }],
    company: { company_name: "Acme \u092d\u093e\u0930\u0924", companyCode: "ACME", registeredAddress: {
      addressLine1: "12, \u0932\u0915\u094d\u0937\u094d\u092e\u0940 \u0930\u094b\u0921, Caf\u00e9 \u20b9",
      city: "\u092a\u0941\u0923\u0947", state: "\u092e\u0939\u093e\u0930\u093e\u0937\u094d\u091f\u094d\u0930", postalCode: "411001", country: "India",
    } }, actorId: objectId(), issuedAt,
  });
  const unicodePdf = await renderPayrollPayslipPdf({ payslip: unicodeDocument, run, result });
  assert.equal((await PDFDocument.load(unicodePdf)).getAuthor(), "Acme \u092d\u093e\u0930\u0924");
  if (process.env.PAYSLIP_UNICODE_SAMPLE_PATH) await writeFile(process.env.PAYSLIP_UNICODE_SAMPLE_PATH, unicodePdf);
  await testSelfServiceGuards(run, result, { ...document, _id: objectId() });
}

async function testSelfServiceGuards(run: any, result: any, payslip: any) {
  const restore: Array<() => void> = [], accessEvents: any[] = [];
  const patch = (model: any, key: string, value: any) => { const before = model[key]; restore.push(() => { model[key] = before; }); model[key] = value; };
  const query = (data: any) => { const value: any = { sort: () => value, skip: () => value, limit: () => value, lean: async () => data }; return value; };
  async function call(handler: any, actorId = payslip.employee, filters = {}) {
    let body: any, error: any, status = 200;
    const headers: Record<string, any> = {};
    const res: any = { status: (value: number) => { status = value; return res; }, setHeader: (key: string, value: any) => { headers[key] = value; }, send: (value: any) => { body = value; return res; } }; res.json = res.send;
    const req = { user: { _id: actorId, company: run.company, role: "user" }, params: { payslipId: String(payslip._id) }, query: filters, headers: {} };
    setAuthenticatedCompany(req, { _id: run.company, company_name: "Fixture company", payrollSettings: {} });
    await handler(req, res, (value: any) => { error = value; });
    return { body, error, status, headers };
  }
  try {
    patch(PayrollPayslip, "findOne", (match: any) => {
      assert.equal(String(match.company), String(run.company));
      return query(String(match.employee) === String(payslip.employee) && String(match._id) === String(payslip._id) ? payslip : null);
    });
    patch(PayrollRun, "findOne", () => query(run));
    patch(PayrollFinalizedResult, "findOne", (match: any) => { assert.equal(String(match.employee), String(payslip.employee)); assert.equal(match.finalizationVersion, payslip.finalizationVersion); return query(result); });
    patch(PayrollAccessLog, "create", async (event: any) => { accessEvents.push(event); return event; });
    let response = await call(downloadMyPayrollPayslipService);
    assert.equal(response.error, undefined); assert.equal(response.status, 200); assert.ok(Buffer.isBuffer(response.body));
    assert.equal(response.headers["Content-Type"], "application/pdf"); assert.match(response.headers["Cache-Control"], /private.*no-store/); assert.equal(accessEvents.length, 1);
    response = await call(downloadMyPayrollPayslipService, objectId()); assert.equal(response.error.statusCode, 404); assert.equal(response.body, undefined); assert.equal(accessEvents.length, 1);
    const originalHash = payslip.contentHash;
    payslip.contentHash = "0".repeat(64); response = await call(downloadMyPayrollPayslipService); assert.equal(response.error.statusCode, 409); assert.equal(response.body, undefined); payslip.contentHash = originalHash;
    patch(PayrollPayslip, "find", (match: any) => { assert.equal(String(match.employee), String(payslip.employee)); assert.equal(match.periodKey, "2026-09"); return query([payslip, { ...payslip, finalizationVersion: 1 }]); });
    patch(PayrollPayslip, "countDocuments", async () => 2);
    patch(PayrollPayslip, "aggregate", async () => [{ _id: "2026-09", finalizationVersion: 2 }]);
    response = await call(listMyPayrollPayslipsService, payslip.employee, { periodKey: "2026-09" });
    assert.equal(response.error, undefined); assert.equal(response.body.data[0].isLatest, true); assert.equal(response.body.data[1].isLatest, false); assert.equal(response.body.data[0].amountsSnapshot.totalReimbursementsMinor, 50000);
    for (const periodKey of ["2026-13", "0000-01"]) { response = await call(listMyPayrollPayslipsService, payslip.employee, { periodKey }); assert.equal(response.error.statusCode, 400); }
    assert.equal(mongoose.connection.readyState, 0);
  } finally { restore.reverse().forEach(reset => reset()); }
}

async function testUnicodeFontCoverage() {
  const samples = [
    "Ren\u00e9e Caf\u00e9 \u2013 \u20b9", "\u092a\u0941\u0923\u0947", "\u0995\u09b2\u0995\u09be\u09a4\u09be",
    "\u0a05\u0a70\u0a2e\u0a4d\u0a30\u0a3f\u0a24\u0a38\u0a30", "\u0a85\u0aae\u0aa6\u0abe\u0ab5\u0abe\u0aa6",
    "\u0b2d\u0b41\u0b2c\u0b28\u0b47\u0b36\u0b4d\u0b71\u0b30", "\u0b9a\u0bc6\u0ba9\u0bcd\u0ba9\u0bc8",
    "\u0c39\u0c48\u0c26\u0c30\u0c3e\u0c2c\u0c3e\u0c26\u0c4d", "\u0cac\u0cc6\u0c82\u0c97\u0cb3\u0cc2\u0cb0\u0cc1", "\u0d15\u0d4a\u0d1a\u0d4d\u0d1a\u0d3f",
  ];
  assert.equal(normalizePayslipPdfText("\u20b9 \u092a\u0941\u0923\u0947"), "\u20b9 \u092a\u0941\u0923\u0947");
  const pdf = await PDFDocument.create(), page = pdf.addPage([595, 842]);
  const renderer = await createPayslipPdfText(pdf, samples);
  samples.forEach((sample, index) => {
    renderer.draw(page, sample, 42, 790 - index * 58, 14, "Regular", rgb(0, 0, 0));
    renderer.draw(page, sample, 300, 790 - index * 58, 14, "Bold", rgb(0, 0, 0));
    const fitted = renderer.fit(sample.repeat(4), "Regular", 14, 110);
    assert.ok(renderer.width(fitted, "Regular", 14) <= 110.01);
  });
  renderer.draw(page, "\u6f22", 42, 150, 12, "Regular", rgb(0, 0, 0));
  const bytes = await pdf.save({ useObjectStreams: false });
  const loaded = await PDFDocument.load(bytes);
  const streams = loaded.context.enumerateIndirectObjects().flatMap(([, value]) => value instanceof PDFRawStream ? [Buffer.from(decodePDFRawStream(value).decode()).toString("utf8")] : []).join("\n");
  for (const sample of samples) assert.ok(streams.includes(PDFHexString.fromText(sample).toString()), `Unicode ActualText preserved: ${sample}`);
  assert.ok(streams.includes(PDFHexString.fromText("[U+6F22]").toString()));
  if (process.env.PAYSLIP_FONT_SAMPLE_PATH) await writeFile(process.env.PAYSLIP_FONT_SAMPLE_PATH, bytes);
  assert.equal(mongoose.connection.readyState, 0);
}

function testNumberNormalizationAndIndexes() {
  assert.equal(payrollPayslipNumber({
    companyCode: "ac me",
    periodKey: "2026-09",
    employeeCode: "emp / 7",
    finalizationVersion: 1,
  }), "AC-ME-202609-EMP-7-F1");
  const indexes = PayrollPayslip.schema.indexes();
  assert.ok(indexes.some(([fields, options]) =>
    fields.company === 1
    && fields.payrollRun === 1
    && fields.finalizationVersion === 1
    && fields.employee === 1
    && options.unique
  ));
}

function testPayslipPeriodFilter() {
  assert.equal(normalizePayslipPeriodFilter(undefined), "");
  assert.equal(normalizePayslipPeriodFilter("2026-09"), "2026-09");
  assert.throws(
    () => normalizePayslipPeriodFilter("09-2026"),
    /Payslip month must use YYYY-MM format/
  );
  assert.throws(
    () => normalizePayslipPeriodFilter("2026-13"),
    /Payslip month must use YYYY-MM format/
  );
  assert.throws(() => normalizePayslipPeriodFilter("0000-01"), /Payslip month must use YYYY-MM format/);
}

Promise.resolve()
  .then(testPayslipDocumentsAndPdf)
  .then(testUnicodeFontCoverage)
  .then(testNumberNormalizationAndIndexes)
  .then(testPayslipPeriodFilter)
  .then(() => console.log("Payslip QA passed: snapshots/reimbursements, schema/hash integrity, private self-service download, foreign-owner rejection, versions/month validation, Unicode/Indic shaping and regular/bold PDF subsets. No DB connection."));
