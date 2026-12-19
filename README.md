# HRMS Backend

Use Node.js **22.12 or newer** and run backend commands from this directory.
Install dependencies with `npm install`; configure secrets only in the backend
environment, never in source control or the Postman collection.

Payslip PDFs use `fontkit` and licensed local fonts in `assets/fonts`. Keep these
assets in deployments; `vercel.json` includes them in the API bundle. No remote
font requests or system-font installation are needed. See
[font coverage and license](assets/fonts/README.md).

Run `npm run test:payroll-payslips` for generated-snapshot PDF, integrity and
regional-font checks without a database connection. Additional API examples and
QA flows are maintained in `../docs/postman` and `../docs/HRMS_TESTING.md`.
