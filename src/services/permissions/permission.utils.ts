import Company from "../../schemas/company/Company";

export const PERMISSION_KEYS = {
  APPROVE_ASSET_DISPOSALS: "approve_asset_disposals",
  MANAGE_ASSET_DOCUMENTS: "manage_asset_documents",
  MANAGE_ASSET_CATEGORIES: "manage_asset_categories",
  IMPORT_ASSETS: "import_assets",
  EXPORT_ASSETS: "export_assets",
  VIEW_ASSETS: "view_assets",
  MANAGE_ASSETS: "manage_assets",
  APPROVE_ASSET_WRITE_OFFS: "approve_asset_write_offs",
  MANAGE_ASSET_CLEARANCES: "manage_asset_clearances",
  VIEW_ONBOARDING: "view_onboarding",
  MANAGE_ONBOARDING: "manage_onboarding",
  VIEW_ONBOARDING_TEMPLATES: "view_onboarding_templates",
  MANAGE_ONBOARDING_TEMPLATES: "manage_onboarding_templates",
  VIEW_TIMESHEETS: "view_timesheets",
  EXPORT_TIMESHEETS: "export_timesheets",
  MANAGE_TIMESHEET_EXCEPTIONS: "manage_timesheet_exceptions",
  REASSIGN_TIMESHEET_APPROVALS: "reassign_timesheet_approvals",
  VIEW_PROJECTS: "view_projects",
  MANAGE_PROJECTS: "manage_projects",
  APPROVE_TIMESHEETS: "approve_timesheets",
  VIEW_DASHBOARD: "view_dashboard",
  VIEW_USERS: "view_users",
  CREATE_USERS: "create_users",
  CREATE_HR_USERS: "create_hr_users",
  CREATE_MANAGERS: "create_managers",
  CREATE_DEPARTMENT_HEADS: "create_department_heads",
  EDIT_USERS: "edit_users",
  ASSIGN_MANAGERS: "assign_managers",
  VIEW_DEPARTMENTS: "view_departments",
  VIEW_LOCATIONS: "view_locations",
  MANAGE_LOCATIONS: "manage_locations",
  VIEW_WORKFORCE_POLICIES: "view_workforce_policies",
  MANAGE_WORKFORCE_POLICIES: "manage_workforce_policies",
  VIEW_ATTENDANCE: "view_attendance",
  ADJUST_ATTENDANCE: "adjust_attendance",
  FINALIZE_ATTENDANCE: "finalize_attendance",
  REOPEN_ATTENDANCE: "reopen_attendance",
  LOCK_ATTENDANCE_PERIOD: "lock_attendance_period",
  REOPEN_ATTENDANCE_PERIOD: "reopen_attendance_period",
  IMPORT_ATTENDANCE: "import_attendance",
  VIEW_ATTENDANCE_REPORTS: "view_attendance_reports",
  EXPORT_ATTENDANCE_REPORTS: "export_attendance_reports",
  MANAGE_ATTENDANCE_PAYROLL: "manage_attendance_payroll",
  VIEW_PAYROLL: "view_payroll",
  MANAGE_PAYROLL_CONFIGURATION: "manage_payroll_configuration",
  MANAGE_EMPLOYEE_COMPENSATION: "manage_employee_compensation",
  MANAGE_EMPLOYEE_STATUTORY: "manage_employee_statutory",
  MANAGE_PAYROLL_RUNS: "manage_payroll_runs",
  APPROVE_PAYROLL_RUNS: "approve_payroll_runs",
  FINALIZE_PAYROLL_RUNS: "finalize_payroll_runs",
  REOPEN_PAYROLL_RUNS: "reopen_payroll_runs",
  APPROVE_ATTENDANCE_REGULARIZATIONS: "approve_attendance_regularizations",
  APPROVE_ATTENDANCE_OVERTIME: "approve_attendance_overtime",
  VIEW_LEAVE_REQUESTS: "view_leave_requests",
  APPROVE_LEAVE_REQUESTS: "approve_leave_requests",
  MANAGE_LEAVE_BALANCES: "manage_leave_balances",
  VIEW_REMOTE_WORK_REQUESTS: "view_remote_work_requests",
  APPROVE_REMOTE_WORK_REQUESTS: "approve_remote_work_requests",
  MANAGE_REMOTE_WORK_REQUESTS: "manage_remote_work_requests",
  VIEW_ASSIGNED_COURSES: "view_assigned_courses",
  VIEW_ALL_COURSES: "view_all_courses",
  CREATE_COURSES: "create_courses",
  EDIT_COURSES: "edit_courses",
  DELETE_COURSES: "delete_courses",
  ASSIGN_COURSES: "assign_courses",
  VIEW_BATCHES: "view_batches",
  MANAGE_BATCHES: "manage_batches",
  VIEW_LEARNER_PROGRESS_RESULTS: "view_learner_progress_results",
  MANAGE_PERMISSIONS: "manage_permissions",
  COMPANY_SETTINGS: "company_settings",
  VIEW_PROFILE: "view_profile",
} as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[keyof typeof PERMISSION_KEYS];

type PermissionDefinition = {
  key: PermissionKey;
  label: string;
  description: string;
  category: string;
  systemOnly?: boolean;
};

const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  { key: PERMISSION_KEYS.APPROVE_ASSET_DISPOSALS, label: "Approve Asset Disposal", description: "Independently approve/reject sale, scrap or donation of retired company-held equipment. Requires View/Manage Assets; no requester self-approval. Approval is not physical disposal, payment, depreciation or accounting posting.", category: "Assets" },
  { key: PERMISSION_KEYS.MANAGE_ASSET_DOCUMENTS, label: "Manage Asset Documents", description: "Upload/replace, edit details, archive and restore company inventory files with retained versions and audit. Requires View Assets, not physical custody authority. Files remain private to inventory viewers, not employee My Assets.", category: "Assets" },
  { key: PERMISSION_KEYS.MANAGE_ASSET_CATEGORIES, label: "Manage Asset Categories", description: "Create, rename, archive and restore company asset categories with audit history. Requires View Assets, not custody-management authority. Built-ins stay fixed; historical equipment and published onboarding references remain intact.", category: "Assets" },
  { key: PERMISSION_KEYS.IMPORT_ASSETS, label: "Import Asset Inventory", description: "Preview and create new equipment from bounded CSV imports. Requires View/Manage Assets; creator confirms the reviewed batch. Never updates existing equipment or creates custody.", category: "Assets" },
  { key: PERMISSION_KEYS.EXPORT_ASSETS, label: "Export Asset Inventory", description: "Download filtered CSV/XLSX inventory including custodian names/codes and internal notes, queue private expiring large CSV exports, or generate QR label PDFs without employee data. Requires View Assets. Inventory exports are audited; label generation is read-only.", category: "Assets" },
  { key: PERMISSION_KEYS.MANAGE_ASSET_CLEARANCES, label: "Manage Asset Clearances", description: "Open employee asset-clearance cases, freeze new issues, review outstanding custody and certify/reopen/cancel clearance. Company-wide; requires View/Manage Assets and another employee. No employee exit, account disabling or payroll settlement.", category: "Assets" },
  { key: PERMISSION_KEYS.APPROVE_ASSET_WRITE_OFFS, label: "Approve Asset Write-offs", description: "Independently approve/reject confirmed loss write-offs and record/reverse recovery receipts. Requires View/Manage Assets; no self/requester approval, salary deduction, payment or general-ledger posting.", category: "Assets" },
  { key: PERMISSION_KEYS.VIEW_ASSETS, label: "View Asset Inventory", description: "View company-wide inventory, private files, purchase costs/warranties, disposal terms, custody, incidents, service costs, loss/recovery register, clearances and audit. Separate from employee My Assets and scoped employee-profile/payroll permissions.", category: "Assets" },
  { key: PERMISSION_KEYS.MANAGE_ASSETS, label: "Manage Assets", description: "Manage inventory/custody, repairs, retirement, purchase/warranty profiles and reminders; propose/record independently approved physical disposal. Company-wide authority; no payroll/accounting payment, depreciation or receipt acknowledgement for another employee.", category: "Assets" },
  { key: PERMISSION_KEYS.VIEW_ONBOARDING, label: "View Employee Onboarding", description: "View employee checklists within company, HR department/team/location, department-head or direct-report scope. Employees and assigned task owners retain their own task access.", category: "Onboarding" },
  { key: PERMISSION_KEYS.MANAGE_ONBOARDING, label: "Manage Employee Onboarding", description: "Assign published checklists, reassign tasks, review documents, waive/reopen tasks, reschedule and cancel within employee scope. Separate from company-wide template configuration.", category: "Onboarding" },
  { key: PERMISSION_KEYS.VIEW_ONBOARDING_TEMPLATES, label: "View Onboarding Templates", description: "View company-wide joining checklist templates, published versions and template history. Does not grant access to employee onboarding records.", category: "Onboarding" },
  { key: PERMISSION_KEYS.MANAGE_ONBOARDING_TEMPLATES, label: "Manage Onboarding Templates", description: "Create, edit, publish, archive and restore company-wide checklist templates; search active company task owners. Does not grant access to employee onboarding records.", category: "Onboarding" },
  { key: PERMISSION_KEYS.VIEW_TIMESHEETS, label: "View Timesheets", description: "View company timesheets and reports. HR and department heads retain their assigned organization scope; reporting/project relations independently permit scoped reports.", category: "Timesheets" },
  { key: PERMISSION_KEYS.EXPORT_TIMESHEETS, label: "Export Timesheets", description: "Download scoped timesheet reports; no salary data is included.", category: "Timesheets" },
  { key: PERMISSION_KEYS.MANAGE_TIMESHEET_EXCEPTIONS, label: "Manage Timesheet Exceptions", description: "Grant/revoke audited employee-day exemptions and deadline extensions within organization scope. Cannot change your own day or locked/pending/approved work.", category: "Timesheets" },
  { key: PERMISSION_KEYS.REASSIGN_TIMESHEET_APPROVALS, label: "Reassign Timesheet Approvals", description: "Replace a pending reviewer in the current level within historical HR scope. Preserves work, decisions and any/all rules; no self-assignment or own-request reassignment.", category: "Timesheets" },
  { key: PERMISSION_KEYS.APPROVE_TIMESHEETS, label: "Approve Timesheets", description: "Participate in scoped HR timesheet approval queues. Reporting-manager and named-user approval still follows the snapshotted workflow.", category: "Timesheets" },
  { key: PERMISSION_KEYS.VIEW_PROJECTS, label: "View Projects", description: "View the project management workspace when managing projects or employees, or as Company Admin / HR Admin. Employees select assigned projects inside timesheets.", category: "Projects" },
  { key: PERMISSION_KEYS.MANAGE_PROJECTS, label: "Manage Projects", description: "Create projects and manage work types and employee assignments within scope. Project managers also manage their assigned projects.", category: "Projects" },
  {
    key: PERMISSION_KEYS.VIEW_DASHBOARD,
    label: "View Dashboard",
    description: "Open the dashboard and see analytics within the role's allowed scope.",
    category: "Navigation",
  },
  {
    key: PERMISSION_KEYS.VIEW_USERS,
    label: "View Users",
    description: "Open the users module and browse users within the allowed scope.",
    category: "Users",
  },
  {
    key: PERMISSION_KEYS.CREATE_USERS,
    label: "Create Users",
    description: "Create employee accounts.",
    category: "Users",
  },
  {
    key: PERMISSION_KEYS.CREATE_HR_USERS,
    label: "Create HR Users",
    description: "Create HR Admin and scoped HR accounts.",
    category: "Users",
  },
  {
    key: PERMISSION_KEYS.CREATE_MANAGERS,
    label: "Create Managers",
    description: "Create manager accounts within the allowed scope.",
    category: "Users",
  },
  {
    key: PERMISSION_KEYS.CREATE_DEPARTMENT_HEADS,
    label: "Create Department Heads",
    description: "Create department head accounts.",
    category: "Users",
  },
  {
    key: PERMISSION_KEYS.EDIT_USERS,
    label: "Edit Users",
    description: "Edit user profile details and account settings within scope.",
    category: "Users",
  },
  {
    key: PERMISSION_KEYS.ASSIGN_MANAGERS,
    label: "Assign Managers",
    description: "Assign or change manager hierarchy relationships.",
    category: "Users",
  },
  {
    key: PERMISSION_KEYS.VIEW_DEPARTMENTS,
    label: "View Departments",
    description: "Open the departments module.",
    category: "Navigation",
  },
  {
    key: PERMISSION_KEYS.VIEW_LOCATIONS,
    label: "View Locations",
    description: "Open the office locations module.",
    category: "Navigation",
  },
  {
    key: PERMISSION_KEYS.MANAGE_LOCATIONS,
    label: "Manage Locations",
    description: "Create, update, deactivate, and delete office locations.",
    category: "Company",
  },
  {
    key: PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES,
    label: "View Workforce Policies",
    description: "View effective-dated attendance, workweek, holiday, and assignment history.",
    category: "Workforce Policies",
  },
  {
    key: PERMISSION_KEYS.MANAGE_WORKFORCE_POLICIES,
    label: "Manage Workforce Policies",
    description: "Create, publish, assign, and archive workforce policy configurations.",
    category: "Workforce Policies",
  },
  {
    key: PERMISSION_KEYS.VIEW_ATTENDANCE,
    label: "View Attendance",
    description: "View organization attendance within the role's effective employee scope.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.ADJUST_ATTENDANCE,
    label: "Adjust Attendance",
    description: "Create, correct, recalculate, and bulk-update attendance within employee scope.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.FINALIZE_ATTENDANCE,
    label: "Finalize Attendance",
    description: "Finalize calculated attendance records and prevent further ordinary changes.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.REOPEN_ATTENDANCE,
    label: "Reopen Attendance",
    description: "Reopen finalized attendance with a mandatory audited reason.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.LOCK_ATTENDANCE_PERIOD,
    label: "Lock Attendance Period",
    description: "Lock a completed company attendance month after operational checks pass.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.REOPEN_ATTENDANCE_PERIOD,
    label: "Reopen Attendance Period",
    description: "Reopen a locked company attendance month with a mandatory audited reason.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.IMPORT_ATTENDANCE,
    label: "Import Attendance",
    description: "Preview and apply audited CSV or XLSX attendance imports.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS,
    label: "View Attendance Reports",
    description: "View daily, monthly, exception, trend, and payroll-ready attendance summaries within employee scope.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.EXPORT_ATTENDANCE_REPORTS,
    label: "Export Attendance Reports",
    description: "Download scoped attendance reports as CSV or XLSX with applied filter metadata.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.MANAGE_ATTENDANCE_PAYROLL,
    label: "Manage Attendance Payroll",
    description: "Lock and export immutable company-wide attendance inputs for payroll.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.VIEW_PAYROLL,
    label: "View Payroll",
    description: "Open the payroll workspace and view company payroll configuration.",
    category: "Payroll",
  },
  {
    key: PERMISSION_KEYS.MANAGE_PAYROLL_CONFIGURATION,
    label: "Manage Payroll Configuration",
    description: "Create and maintain salary components and future payroll configuration.",
    category: "Payroll",
  },
  {
    key: PERMISSION_KEYS.MANAGE_EMPLOYEE_COMPENSATION,
    label: "Manage Employee Compensation",
    description: "Assign published salary structures and view employee compensation history.",
    category: "Payroll",
  },
  {
    key: PERMISSION_KEYS.MANAGE_EMPLOYEE_STATUTORY,
    label: "Manage Employee Statutory Data",
    description: "Maintain effective-dated employee identifiers and review annual tax declarations.",
    category: "Payroll",
  },
  {
    key: PERMISSION_KEYS.MANAGE_PAYROLL_RUNS,
    label: "Manage Payroll Runs",
    description: "Create and process company payroll runs from locked attendance inputs.",
    category: "Payroll",
  },
  {
    key: PERMISSION_KEYS.APPROVE_PAYROLL_RUNS,
    label: "Approve Payroll Runs",
    description: "Approve or return reviewed payroll runs submitted by another payroll user.",
    category: "Payroll",
  },
  {
    key: PERMISSION_KEYS.FINALIZE_PAYROLL_RUNS,
    label: "Finalize Payroll Runs",
    description: "Create immutable final payroll result snapshots after independent approval.",
    category: "Payroll",
  },
  {
    key: PERMISSION_KEYS.REOPEN_PAYROLL_RUNS,
    label: "Reopen Payroll Runs",
    description: "Reopen finalized payroll for corrections before payout processing starts.",
    category: "Payroll",
  },
  {
    key: PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS,
    label: "Approve Attendance Corrections",
    description: "Approve or reject attendance regularization requests within employee scope.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME,
    label: "Approve Attendance Overtime",
    description: "Approve or reject finalized overtime within employee scope.",
    category: "Attendance",
  },
  {
    key: PERMISSION_KEYS.VIEW_LEAVE_REQUESTS,
    label: "View Leave Requests",
    description: "View leave requests and balances within the role's employee scope.",
    category: "Leave",
  },
  {
    key: PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS,
    label: "Approve Leave Requests",
    description: "Approve or reject leave requests within the role's employee scope.",
    category: "Leave",
  },
  {
    key: PERMISSION_KEYS.MANAGE_LEAVE_BALANCES,
    label: "Manage Leave Balances",
    description: "Post audited opening balances and manual leave adjustments.",
    category: "Leave",
  },
  {
    key: PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS,
    label: "View Remote Work Requests",
    description: "View WFH requests within the role's employee scope.",
    category: "Remote Work",
  },
  {
    key: PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS,
    label: "Approve Remote Work Requests",
    description: "Approve or reject WFH requests within the role's employee scope.",
    category: "Remote Work",
  },
  {
    key: PERMISSION_KEYS.MANAGE_REMOTE_WORK_REQUESTS,
    label: "Manage Remote Work Requests",
    description: "Cancel approved WFH requests and manage operational exceptions within scope.",
    category: "Remote Work",
  },
  {
    key: PERMISSION_KEYS.VIEW_ASSIGNED_COURSES,
    label: "View Assigned Courses",
    description: "Open the course workspace and view assigned or in-scope courses.",
    category: "Courses",
  },
  {
    key: PERMISSION_KEYS.VIEW_ALL_COURSES,
    label: "View All Courses",
    description: "View the broader course library allowed for the role.",
    category: "Courses",
  },
  {
    key: PERMISSION_KEYS.CREATE_COURSES,
    label: "Create Courses",
    description: "Create new courses within the allowed scope.",
    category: "Courses",
  },
  {
    key: PERMISSION_KEYS.EDIT_COURSES,
    label: "Edit Courses",
    description: "Edit existing courses within the allowed scope.",
    category: "Courses",
  },
  {
    key: PERMISSION_KEYS.DELETE_COURSES,
    label: "Delete Courses",
    description: "Delete courses within the allowed scope when they are not assigned.",
    category: "Courses",
  },
  {
    key: PERMISSION_KEYS.ASSIGN_COURSES,
    label: "Assign Courses",
    description: "Assign courses to companies, departments, users, or batches within scope.",
    category: "Courses",
  },
  {
    key: PERMISSION_KEYS.VIEW_BATCHES,
    label: "View Batches",
    description: "Open the batches module and browse accessible batches.",
    category: "Batches",
  },
  {
    key: PERMISSION_KEYS.MANAGE_BATCHES,
    label: "Manage Batches",
    description: "Create, update, and delete batches within scope.",
    category: "Batches",
  },
  {
    key: PERMISSION_KEYS.VIEW_LEARNER_PROGRESS_RESULTS,
    label: "View Learner Progress & Results",
    description: "View scoped learner progress, quiz submissions, answers, and scores.",
    category: "Learning Results",
  },
  {
    key: PERMISSION_KEYS.VIEW_PROFILE,
    label: "View Profile",
    description: "Open the profile and settings module.",
    category: "Navigation",
  },
  {
    key: PERMISSION_KEYS.COMPANY_SETTINGS,
    label: "Company Settings",
    description: "Open and manage the company HRMS settings.",
    category: "Company",
  },
  {
    key: PERMISSION_KEYS.MANAGE_PERMISSIONS,
    label: "Manage Permissions",
    description: "Edit role defaults and user-level permission overrides.",
    category: "Permissions",
    systemOnly: true,
  },
];

export const PERMISSION_CATALOG = PERMISSION_DEFINITIONS.filter((permission) => !permission.systemOnly);
export const ALL_PERMISSION_KEYS = Object.values(PERMISSION_KEYS);
const SYSTEM_ONLY_PERMISSION_KEYS = new Set(
  PERMISSION_DEFINITIONS.filter((permission) => permission.systemOnly).map(
    (permission) => permission.key
  )
);

export const CONFIGURABLE_PERMISSION_ROLES = [
  "admin",
  "hradmin",
  "hr",
  "departmenthead",
  "payrollexecutive",
] as const;

export const ASSIGNABLE_ACCESS_ROLES = ["payrollexecutive"] as const;

const PERMISSION_METADATA_BY_KEY = PERMISSION_DEFINITIONS.reduce<Record<string, PermissionDefinition>>(
  (acc, permission) => {
    acc[permission.key] = permission;
    return acc;
  },
  {}
);

const ADMIN_ALLOWED_PERMISSION_KEYS: PermissionKey[] = [
  PERMISSION_KEYS.APPROVE_ASSET_DISPOSALS,
  PERMISSION_KEYS.MANAGE_ASSET_DOCUMENTS,
  PERMISSION_KEYS.MANAGE_ASSET_CATEGORIES,
  PERMISSION_KEYS.IMPORT_ASSETS, PERMISSION_KEYS.EXPORT_ASSETS,
  PERMISSION_KEYS.MANAGE_ASSET_CLEARANCES,
  PERMISSION_KEYS.APPROVE_ASSET_WRITE_OFFS,
  PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS,
  PERMISSION_KEYS.VIEW_ONBOARDING, PERMISSION_KEYS.MANAGE_ONBOARDING,
  PERMISSION_KEYS.VIEW_ONBOARDING_TEMPLATES, PERMISSION_KEYS.MANAGE_ONBOARDING_TEMPLATES,
  PERMISSION_KEYS.REASSIGN_TIMESHEET_APPROVALS,
  PERMISSION_KEYS.MANAGE_TIMESHEET_EXCEPTIONS,
  PERMISSION_KEYS.VIEW_TIMESHEETS, PERMISSION_KEYS.EXPORT_TIMESHEETS,
  PERMISSION_KEYS.APPROVE_TIMESHEETS,
  PERMISSION_KEYS.VIEW_PROJECTS,
  PERMISSION_KEYS.MANAGE_PROJECTS,
  PERMISSION_KEYS.VIEW_DASHBOARD,
  PERMISSION_KEYS.VIEW_USERS,
  PERMISSION_KEYS.CREATE_USERS,
  PERMISSION_KEYS.CREATE_HR_USERS,
  PERMISSION_KEYS.CREATE_MANAGERS,
  PERMISSION_KEYS.CREATE_DEPARTMENT_HEADS,
  PERMISSION_KEYS.EDIT_USERS,
  PERMISSION_KEYS.ASSIGN_MANAGERS,
  PERMISSION_KEYS.VIEW_DEPARTMENTS,
  PERMISSION_KEYS.VIEW_LOCATIONS,
  PERMISSION_KEYS.MANAGE_LOCATIONS,
  PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES,
  PERMISSION_KEYS.MANAGE_WORKFORCE_POLICIES,
  PERMISSION_KEYS.VIEW_ATTENDANCE,
  PERMISSION_KEYS.ADJUST_ATTENDANCE,
  PERMISSION_KEYS.FINALIZE_ATTENDANCE,
  PERMISSION_KEYS.REOPEN_ATTENDANCE,
  PERMISSION_KEYS.LOCK_ATTENDANCE_PERIOD,
  PERMISSION_KEYS.REOPEN_ATTENDANCE_PERIOD,
  PERMISSION_KEYS.IMPORT_ATTENDANCE,
  PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS,
  PERMISSION_KEYS.EXPORT_ATTENDANCE_REPORTS,
  PERMISSION_KEYS.MANAGE_ATTENDANCE_PAYROLL,
  PERMISSION_KEYS.VIEW_PAYROLL,
  PERMISSION_KEYS.MANAGE_PAYROLL_CONFIGURATION,
  PERMISSION_KEYS.MANAGE_EMPLOYEE_COMPENSATION,
  PERMISSION_KEYS.MANAGE_EMPLOYEE_STATUTORY,
  PERMISSION_KEYS.MANAGE_PAYROLL_RUNS,
  PERMISSION_KEYS.APPROVE_PAYROLL_RUNS,
  PERMISSION_KEYS.FINALIZE_PAYROLL_RUNS,
  PERMISSION_KEYS.REOPEN_PAYROLL_RUNS,
  PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS,
  PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME,
  PERMISSION_KEYS.VIEW_LEAVE_REQUESTS,
  PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS,
  PERMISSION_KEYS.MANAGE_LEAVE_BALANCES,
  PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.MANAGE_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.VIEW_ASSIGNED_COURSES,
  PERMISSION_KEYS.VIEW_ALL_COURSES,
  PERMISSION_KEYS.CREATE_COURSES,
  PERMISSION_KEYS.EDIT_COURSES,
  PERMISSION_KEYS.DELETE_COURSES,
  PERMISSION_KEYS.ASSIGN_COURSES,
  PERMISSION_KEYS.VIEW_BATCHES,
  PERMISSION_KEYS.MANAGE_BATCHES,
  PERMISSION_KEYS.VIEW_LEARNER_PROGRESS_RESULTS,
  PERMISSION_KEYS.MANAGE_PERMISSIONS,
  PERMISSION_KEYS.COMPANY_SETTINGS,
  PERMISSION_KEYS.VIEW_PROFILE,
];

const HR_ADMIN_ALLOWED_PERMISSION_KEYS: PermissionKey[] = [
  PERMISSION_KEYS.APPROVE_ASSET_DISPOSALS,
  PERMISSION_KEYS.MANAGE_ASSET_DOCUMENTS,
  PERMISSION_KEYS.MANAGE_ASSET_CATEGORIES,
  PERMISSION_KEYS.IMPORT_ASSETS, PERMISSION_KEYS.EXPORT_ASSETS,
  PERMISSION_KEYS.MANAGE_ASSET_CLEARANCES,
  PERMISSION_KEYS.APPROVE_ASSET_WRITE_OFFS,
  PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS,
  PERMISSION_KEYS.VIEW_ONBOARDING, PERMISSION_KEYS.MANAGE_ONBOARDING,
  PERMISSION_KEYS.VIEW_ONBOARDING_TEMPLATES, PERMISSION_KEYS.MANAGE_ONBOARDING_TEMPLATES,
  PERMISSION_KEYS.REASSIGN_TIMESHEET_APPROVALS,
  PERMISSION_KEYS.MANAGE_TIMESHEET_EXCEPTIONS,
  PERMISSION_KEYS.VIEW_TIMESHEETS, PERMISSION_KEYS.EXPORT_TIMESHEETS,
  PERMISSION_KEYS.APPROVE_TIMESHEETS,
  PERMISSION_KEYS.VIEW_PROJECTS,
  PERMISSION_KEYS.MANAGE_PROJECTS,
  PERMISSION_KEYS.VIEW_DASHBOARD,
  PERMISSION_KEYS.VIEW_USERS,
  PERMISSION_KEYS.CREATE_USERS,
  PERMISSION_KEYS.CREATE_HR_USERS,
  PERMISSION_KEYS.CREATE_MANAGERS,
  PERMISSION_KEYS.CREATE_DEPARTMENT_HEADS,
  PERMISSION_KEYS.EDIT_USERS,
  PERMISSION_KEYS.ASSIGN_MANAGERS,
  PERMISSION_KEYS.VIEW_DEPARTMENTS,
  PERMISSION_KEYS.VIEW_LOCATIONS,
  PERMISSION_KEYS.MANAGE_LOCATIONS,
  PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES,
  PERMISSION_KEYS.MANAGE_WORKFORCE_POLICIES,
  PERMISSION_KEYS.VIEW_ATTENDANCE,
  PERMISSION_KEYS.ADJUST_ATTENDANCE,
  PERMISSION_KEYS.FINALIZE_ATTENDANCE,
  PERMISSION_KEYS.REOPEN_ATTENDANCE,
  PERMISSION_KEYS.LOCK_ATTENDANCE_PERIOD,
  PERMISSION_KEYS.REOPEN_ATTENDANCE_PERIOD,
  PERMISSION_KEYS.IMPORT_ATTENDANCE,
  PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS,
  PERMISSION_KEYS.EXPORT_ATTENDANCE_REPORTS,
  PERMISSION_KEYS.MANAGE_ATTENDANCE_PAYROLL,
  PERMISSION_KEYS.VIEW_PAYROLL,
  PERMISSION_KEYS.MANAGE_PAYROLL_CONFIGURATION,
  PERMISSION_KEYS.MANAGE_EMPLOYEE_COMPENSATION,
  PERMISSION_KEYS.MANAGE_EMPLOYEE_STATUTORY,
  PERMISSION_KEYS.MANAGE_PAYROLL_RUNS,
  PERMISSION_KEYS.APPROVE_PAYROLL_RUNS,
  PERMISSION_KEYS.FINALIZE_PAYROLL_RUNS,
  PERMISSION_KEYS.REOPEN_PAYROLL_RUNS,
  PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS,
  PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME,
  PERMISSION_KEYS.VIEW_LEAVE_REQUESTS,
  PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS,
  PERMISSION_KEYS.MANAGE_LEAVE_BALANCES,
  PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.MANAGE_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.VIEW_BATCHES,
  PERMISSION_KEYS.MANAGE_BATCHES,
  PERMISSION_KEYS.MANAGE_PERMISSIONS,
  PERMISSION_KEYS.COMPANY_SETTINGS,
  PERMISSION_KEYS.VIEW_PROFILE,
];

const HR_ALLOWED_PERMISSION_KEYS: PermissionKey[] = [
  PERMISSION_KEYS.APPROVE_ASSET_DISPOSALS,
  PERMISSION_KEYS.MANAGE_ASSET_DOCUMENTS,
  PERMISSION_KEYS.MANAGE_ASSET_CATEGORIES,
  PERMISSION_KEYS.IMPORT_ASSETS, PERMISSION_KEYS.EXPORT_ASSETS,
  PERMISSION_KEYS.MANAGE_ASSET_CLEARANCES,
  PERMISSION_KEYS.APPROVE_ASSET_WRITE_OFFS,
  PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS,
  PERMISSION_KEYS.VIEW_ONBOARDING, PERMISSION_KEYS.MANAGE_ONBOARDING,
  PERMISSION_KEYS.VIEW_ONBOARDING_TEMPLATES, PERMISSION_KEYS.MANAGE_ONBOARDING_TEMPLATES,
  PERMISSION_KEYS.REASSIGN_TIMESHEET_APPROVALS,
  PERMISSION_KEYS.MANAGE_TIMESHEET_EXCEPTIONS,
  PERMISSION_KEYS.VIEW_TIMESHEETS, PERMISSION_KEYS.EXPORT_TIMESHEETS,
  PERMISSION_KEYS.APPROVE_TIMESHEETS,
  PERMISSION_KEYS.VIEW_PROJECTS,
  PERMISSION_KEYS.MANAGE_PROJECTS,
  PERMISSION_KEYS.VIEW_DASHBOARD,
  PERMISSION_KEYS.VIEW_USERS,
  PERMISSION_KEYS.CREATE_USERS,
  PERMISSION_KEYS.CREATE_MANAGERS,
  PERMISSION_KEYS.EDIT_USERS,
  PERMISSION_KEYS.ASSIGN_MANAGERS,
  PERMISSION_KEYS.VIEW_DEPARTMENTS,
  PERMISSION_KEYS.VIEW_LOCATIONS,
  PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES,
  PERMISSION_KEYS.MANAGE_WORKFORCE_POLICIES,
  PERMISSION_KEYS.VIEW_ATTENDANCE,
  PERMISSION_KEYS.ADJUST_ATTENDANCE,
  PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS,
  PERMISSION_KEYS.EXPORT_ATTENDANCE_REPORTS,
  PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS,
  PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME,
  PERMISSION_KEYS.VIEW_LEAVE_REQUESTS,
  PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS,
  PERMISSION_KEYS.MANAGE_LEAVE_BALANCES,
  PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.MANAGE_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.VIEW_PROFILE,
];

const DEPARTMENT_HEAD_ALLOWED_PERMISSION_KEYS: PermissionKey[] = [
  PERMISSION_KEYS.APPROVE_ASSET_DISPOSALS,
  PERMISSION_KEYS.MANAGE_ASSET_DOCUMENTS,
  PERMISSION_KEYS.MANAGE_ASSET_CATEGORIES,
  PERMISSION_KEYS.IMPORT_ASSETS, PERMISSION_KEYS.EXPORT_ASSETS,
  PERMISSION_KEYS.MANAGE_ASSET_CLEARANCES,
  PERMISSION_KEYS.APPROVE_ASSET_WRITE_OFFS,
  PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS,
  PERMISSION_KEYS.VIEW_ONBOARDING, PERMISSION_KEYS.MANAGE_ONBOARDING,
  PERMISSION_KEYS.VIEW_TIMESHEETS, PERMISSION_KEYS.EXPORT_TIMESHEETS,
  PERMISSION_KEYS.APPROVE_TIMESHEETS,
  PERMISSION_KEYS.VIEW_PROJECTS,
  PERMISSION_KEYS.MANAGE_PROJECTS,
  PERMISSION_KEYS.VIEW_DASHBOARD,
  PERMISSION_KEYS.VIEW_USERS,
  PERMISSION_KEYS.CREATE_USERS,
  PERMISSION_KEYS.CREATE_MANAGERS,
  PERMISSION_KEYS.EDIT_USERS,
  PERMISSION_KEYS.ASSIGN_MANAGERS,
  PERMISSION_KEYS.VIEW_DEPARTMENTS,
  PERMISSION_KEYS.VIEW_LOCATIONS,
  PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES,
  PERMISSION_KEYS.VIEW_ATTENDANCE,
  PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS,
  PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS,
  PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME,
  PERMISSION_KEYS.VIEW_LEAVE_REQUESTS,
  PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS,
  PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS,
  PERMISSION_KEYS.VIEW_ASSIGNED_COURSES,
  PERMISSION_KEYS.CREATE_COURSES,
  PERMISSION_KEYS.EDIT_COURSES,
  PERMISSION_KEYS.DELETE_COURSES,
  PERMISSION_KEYS.ASSIGN_COURSES,
  PERMISSION_KEYS.VIEW_BATCHES,
  PERMISSION_KEYS.MANAGE_BATCHES,
  PERMISSION_KEYS.VIEW_LEARNER_PROGRESS_RESULTS,
  PERMISSION_KEYS.VIEW_PROFILE,
];

const PAYROLL_EXECUTIVE_ALLOWED_PERMISSION_KEYS: PermissionKey[] = [
  PERMISSION_KEYS.VIEW_PROJECTS,
  PERMISSION_KEYS.VIEW_PAYROLL,
  PERMISSION_KEYS.MANAGE_PAYROLL_CONFIGURATION,
  PERMISSION_KEYS.MANAGE_EMPLOYEE_COMPENSATION,
  PERMISSION_KEYS.MANAGE_EMPLOYEE_STATUTORY,
  PERMISSION_KEYS.MANAGE_PAYROLL_RUNS,
  PERMISSION_KEYS.APPROVE_PAYROLL_RUNS,
  PERMISSION_KEYS.FINALIZE_PAYROLL_RUNS,
  PERMISSION_KEYS.REOPEN_PAYROLL_RUNS,
  PERMISSION_KEYS.VIEW_PROFILE,
];

export const INDIVIDUAL_OVERRIDE_PERMISSION_KEYS: PermissionKey[] = [
  PERMISSION_KEYS.APPROVE_ASSET_DISPOSALS,
  PERMISSION_KEYS.MANAGE_ASSET_DOCUMENTS,
  PERMISSION_KEYS.MANAGE_ASSET_CATEGORIES,
  PERMISSION_KEYS.IMPORT_ASSETS, PERMISSION_KEYS.EXPORT_ASSETS,
  PERMISSION_KEYS.MANAGE_ASSET_CLEARANCES,
  PERMISSION_KEYS.APPROVE_ASSET_WRITE_OFFS,
  PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS,
  PERMISSION_KEYS.VIEW_ONBOARDING, PERMISSION_KEYS.MANAGE_ONBOARDING,
  PERMISSION_KEYS.VIEW_ONBOARDING_TEMPLATES, PERMISSION_KEYS.MANAGE_ONBOARDING_TEMPLATES,
  PERMISSION_KEYS.REASSIGN_TIMESHEET_APPROVALS,
  PERMISSION_KEYS.MANAGE_TIMESHEET_EXCEPTIONS,
  PERMISSION_KEYS.VIEW_TIMESHEETS, PERMISSION_KEYS.EXPORT_TIMESHEETS,
  PERMISSION_KEYS.VIEW_PROJECTS,
  PERMISSION_KEYS.MANAGE_PROJECTS,
  PERMISSION_KEYS.VIEW_PAYROLL,
  PERMISSION_KEYS.MANAGE_PAYROLL_CONFIGURATION,
  PERMISSION_KEYS.MANAGE_EMPLOYEE_COMPENSATION,
  PERMISSION_KEYS.MANAGE_EMPLOYEE_STATUTORY,
  PERMISSION_KEYS.MANAGE_PAYROLL_RUNS,
  PERMISSION_KEYS.APPROVE_PAYROLL_RUNS,
  PERMISSION_KEYS.FINALIZE_PAYROLL_RUNS,
  PERMISSION_KEYS.REOPEN_PAYROLL_RUNS,
];

const ROLE_ALLOWED_PERMISSION_KEYS: Record<string, PermissionKey[]> = {
  superadmin: ALL_PERMISSION_KEYS,
  admin: ADMIN_ALLOWED_PERMISSION_KEYS,
  hradmin: HR_ADMIN_ALLOWED_PERMISSION_KEYS,
  hr: HR_ALLOWED_PERMISSION_KEYS,
  departmenthead: DEPARTMENT_HEAD_ALLOWED_PERMISSION_KEYS,
  payrollexecutive: PAYROLL_EXECUTIVE_ALLOWED_PERMISSION_KEYS,
  default: [PERMISSION_KEYS.VIEW_PROFILE, PERMISSION_KEYS.VIEW_PROJECTS],
};

export const PERMISSION_DEPENDENCIES: Partial<Record<PermissionKey, PermissionKey[]>> = {
  [PERMISSION_KEYS.MANAGE_ASSET_DOCUMENTS]: [PERMISSION_KEYS.VIEW_ASSETS],
  [PERMISSION_KEYS.MANAGE_ASSET_CATEGORIES]: [PERMISSION_KEYS.VIEW_ASSETS],
  [PERMISSION_KEYS.IMPORT_ASSETS]: [PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS],
  [PERMISSION_KEYS.EXPORT_ASSETS]: [PERMISSION_KEYS.VIEW_ASSETS],
  [PERMISSION_KEYS.MANAGE_ASSET_CLEARANCES]: [PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS],
  [PERMISSION_KEYS.APPROVE_ASSET_WRITE_OFFS]: [PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS],
  [PERMISSION_KEYS.APPROVE_ASSET_DISPOSALS]: [PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS],
  [PERMISSION_KEYS.MANAGE_ASSETS]: [PERMISSION_KEYS.VIEW_ASSETS],
  [PERMISSION_KEYS.MANAGE_ONBOARDING]: [PERMISSION_KEYS.VIEW_ONBOARDING],
  [PERMISSION_KEYS.MANAGE_ONBOARDING_TEMPLATES]: [PERMISSION_KEYS.VIEW_ONBOARDING_TEMPLATES],
  [PERMISSION_KEYS.REASSIGN_TIMESHEET_APPROVALS]: [PERMISSION_KEYS.VIEW_TIMESHEETS],
  [PERMISSION_KEYS.MANAGE_TIMESHEET_EXCEPTIONS]: [PERMISSION_KEYS.VIEW_TIMESHEETS],
  [PERMISSION_KEYS.MANAGE_PROJECTS]: [PERMISSION_KEYS.VIEW_PROJECTS],
  [PERMISSION_KEYS.CREATE_USERS]: [PERMISSION_KEYS.VIEW_USERS],
  [PERMISSION_KEYS.CREATE_HR_USERS]: [PERMISSION_KEYS.VIEW_USERS],
  [PERMISSION_KEYS.CREATE_MANAGERS]: [PERMISSION_KEYS.VIEW_USERS],
  [PERMISSION_KEYS.CREATE_DEPARTMENT_HEADS]: [PERMISSION_KEYS.VIEW_USERS],
  [PERMISSION_KEYS.EDIT_USERS]: [PERMISSION_KEYS.VIEW_USERS],
  [PERMISSION_KEYS.ASSIGN_MANAGERS]: [PERMISSION_KEYS.VIEW_USERS],
  [PERMISSION_KEYS.MANAGE_LOCATIONS]: [PERMISSION_KEYS.VIEW_LOCATIONS],
  [PERMISSION_KEYS.MANAGE_WORKFORCE_POLICIES]: [PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES],
  [PERMISSION_KEYS.ADJUST_ATTENDANCE]: [PERMISSION_KEYS.VIEW_ATTENDANCE],
  [PERMISSION_KEYS.FINALIZE_ATTENDANCE]: [PERMISSION_KEYS.VIEW_ATTENDANCE],
  [PERMISSION_KEYS.REOPEN_ATTENDANCE]: [PERMISSION_KEYS.VIEW_ATTENDANCE],
  [PERMISSION_KEYS.LOCK_ATTENDANCE_PERIOD]: [PERMISSION_KEYS.VIEW_ATTENDANCE],
  [PERMISSION_KEYS.REOPEN_ATTENDANCE_PERIOD]: [PERMISSION_KEYS.VIEW_ATTENDANCE],
  [PERMISSION_KEYS.IMPORT_ATTENDANCE]: [PERMISSION_KEYS.VIEW_ATTENDANCE],
  [PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS]: [PERMISSION_KEYS.VIEW_ATTENDANCE],
  [PERMISSION_KEYS.EXPORT_ATTENDANCE_REPORTS]: [PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS],
  [PERMISSION_KEYS.MANAGE_ATTENDANCE_PAYROLL]: [PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS],
  [PERMISSION_KEYS.MANAGE_PAYROLL_CONFIGURATION]: [PERMISSION_KEYS.VIEW_PAYROLL],
  [PERMISSION_KEYS.MANAGE_EMPLOYEE_COMPENSATION]: [PERMISSION_KEYS.VIEW_PAYROLL],
  [PERMISSION_KEYS.MANAGE_EMPLOYEE_STATUTORY]: [PERMISSION_KEYS.VIEW_PAYROLL],
  [PERMISSION_KEYS.MANAGE_PAYROLL_RUNS]: [PERMISSION_KEYS.VIEW_PAYROLL],
  [PERMISSION_KEYS.APPROVE_PAYROLL_RUNS]: [PERMISSION_KEYS.MANAGE_PAYROLL_RUNS],
  [PERMISSION_KEYS.FINALIZE_PAYROLL_RUNS]: [PERMISSION_KEYS.APPROVE_PAYROLL_RUNS],
  [PERMISSION_KEYS.REOPEN_PAYROLL_RUNS]: [PERMISSION_KEYS.FINALIZE_PAYROLL_RUNS],
  [PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS]: [PERMISSION_KEYS.VIEW_ATTENDANCE],
  [PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME]: [PERMISSION_KEYS.VIEW_ATTENDANCE],
  [PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS]: [PERMISSION_KEYS.VIEW_LEAVE_REQUESTS],
  [PERMISSION_KEYS.MANAGE_LEAVE_BALANCES]: [PERMISSION_KEYS.VIEW_LEAVE_REQUESTS],
  [PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS]: [PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS],
  [PERMISSION_KEYS.MANAGE_REMOTE_WORK_REQUESTS]: [PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS],
  [PERMISSION_KEYS.VIEW_ALL_COURSES]: [PERMISSION_KEYS.VIEW_ASSIGNED_COURSES],
  [PERMISSION_KEYS.CREATE_COURSES]: [PERMISSION_KEYS.VIEW_ASSIGNED_COURSES],
  [PERMISSION_KEYS.EDIT_COURSES]: [PERMISSION_KEYS.VIEW_ASSIGNED_COURSES],
  [PERMISSION_KEYS.DELETE_COURSES]: [PERMISSION_KEYS.VIEW_ASSIGNED_COURSES],
  [PERMISSION_KEYS.ASSIGN_COURSES]: [PERMISSION_KEYS.VIEW_ASSIGNED_COURSES],
  [PERMISSION_KEYS.MANAGE_BATCHES]: [PERMISSION_KEYS.VIEW_BATCHES],
};

const LEGACY_PERMISSION_ALIASES: Record<string, PermissionKey[]> = {
  view_courses: [PERMISSION_KEYS.VIEW_ASSIGNED_COURSES, PERMISSION_KEYS.VIEW_ALL_COURSES],
  manage_courses: [
    PERMISSION_KEYS.CREATE_COURSES,
    PERMISSION_KEYS.EDIT_COURSES,
    PERMISSION_KEYS.DELETE_COURSES,
    PERMISSION_KEYS.VIEW_ASSIGNED_COURSES,
  ],
  view_companies: [],
};

function normalizeRole(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^department[-\s]?head$/i, "departmenthead")
    .replace(/^head[-\s]?hr$/i, "hradmin")
    .replace(/^hr[-\s]?admin$/i, "hradmin")
    .replace(/^hr[-\s]?executive$/i, "hr")
    .replace(/^payroll[-\s]?executive$/i, "payrollexecutive");
}

function buildEmptyPermissionRecord() {
  return ALL_PERMISSION_KEYS.reduce<Record<string, boolean>>((acc, key) => {
    acc[key] = false;
    return acc;
  }, {});
}

export function buildCompletePermissionRecord(value: any) {
  return {
    ...buildEmptyPermissionRecord(),
    ...normalizePermissionRecord(value),
  };
}

function getRoleLabel(roleInput: unknown) {
  const role = normalizeRole(roleInput);
  if (role === "departmenthead") {
    return "Department Head";
  }

  if (role === "hradmin") {
    return "HR Admin";
  }

  if (role === "hr") {
    return "HR";
  }

  if (role === "superadmin") {
    return "Super Admin";
  }

  if (role === "payrollexecutive") {
    return "Payroll Executive";
  }

  return role ? `${role.charAt(0).toUpperCase()}${role.slice(1)}` : "Role";
}

export function getAllowedPermissionKeysForRole(roleInput: unknown) {
  const role = normalizeRole(roleInput);
  return ROLE_ALLOWED_PERMISSION_KEYS[role] || ROLE_ALLOWED_PERMISSION_KEYS.default;
}

export function getAllowedUserOverridePermissionKeys(
  roleInput: unknown,
  accessRoleInput?: unknown
) {
  const role = normalizeRole(roleInput);
  if (role === "superadmin") return ALL_PERMISSION_KEYS;

  const allowed = new Set<PermissionKey>(getAllowedPermissionKeysForRole(role));
  const accessRole = normalizeRole(accessRoleInput);
  if (
    accessRole &&
    ASSIGNABLE_ACCESS_ROLES.includes(accessRole as (typeof ASSIGNABLE_ACCESS_ROLES)[number])
  ) {
    getAllowedPermissionKeysForRole(accessRole).forEach((key) => allowed.add(key));
  }
  INDIVIDUAL_OVERRIDE_PERMISSION_KEYS.forEach((key) => allowed.add(key));
  SYSTEM_ONLY_PERMISSION_KEYS.forEach((key) => allowed.delete(key));
  return Array.from(allowed);
}

function createPermissionRecord(enabledKeys: string[]) {
  const base = buildEmptyPermissionRecord();
  enabledKeys.forEach((key) => {
    if (ALL_PERMISSION_KEYS.includes(key as PermissionKey)) {
      base[key] = true;
    }
  });
  return base;
}

export function getDefaultPermissionsForRole(roleInput: unknown) {
  const role = normalizeRole(roleInput);

  if (role === "superadmin") {
    return createPermissionRecord(ALL_PERMISSION_KEYS);
  }

  if (role === "admin") {
    return createPermissionRecord([
      PERMISSION_KEYS.APPROVE_ASSET_DISPOSALS,
      PERMISSION_KEYS.MANAGE_ASSET_DOCUMENTS,
      PERMISSION_KEYS.MANAGE_ASSET_CATEGORIES,
      PERMISSION_KEYS.IMPORT_ASSETS, PERMISSION_KEYS.EXPORT_ASSETS,
      PERMISSION_KEYS.MANAGE_ASSET_CLEARANCES,
      PERMISSION_KEYS.APPROVE_ASSET_WRITE_OFFS,
      PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS,
      PERMISSION_KEYS.VIEW_ONBOARDING, PERMISSION_KEYS.MANAGE_ONBOARDING,
      PERMISSION_KEYS.VIEW_ONBOARDING_TEMPLATES, PERMISSION_KEYS.MANAGE_ONBOARDING_TEMPLATES,
      PERMISSION_KEYS.REASSIGN_TIMESHEET_APPROVALS,
      PERMISSION_KEYS.MANAGE_TIMESHEET_EXCEPTIONS,
      PERMISSION_KEYS.VIEW_TIMESHEETS, PERMISSION_KEYS.EXPORT_TIMESHEETS,
      PERMISSION_KEYS.APPROVE_TIMESHEETS,
      PERMISSION_KEYS.VIEW_PROJECTS,
      PERMISSION_KEYS.MANAGE_PROJECTS,
      PERMISSION_KEYS.VIEW_DASHBOARD,
      PERMISSION_KEYS.VIEW_USERS,
      PERMISSION_KEYS.CREATE_USERS,
      PERMISSION_KEYS.CREATE_HR_USERS,
      PERMISSION_KEYS.CREATE_MANAGERS,
      PERMISSION_KEYS.CREATE_DEPARTMENT_HEADS,
      PERMISSION_KEYS.EDIT_USERS,
      PERMISSION_KEYS.ASSIGN_MANAGERS,
      PERMISSION_KEYS.VIEW_DEPARTMENTS,
      PERMISSION_KEYS.VIEW_LOCATIONS,
      PERMISSION_KEYS.MANAGE_LOCATIONS,
      PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES,
      PERMISSION_KEYS.MANAGE_WORKFORCE_POLICIES,
      PERMISSION_KEYS.VIEW_ATTENDANCE,
      PERMISSION_KEYS.ADJUST_ATTENDANCE,
      PERMISSION_KEYS.FINALIZE_ATTENDANCE,
      PERMISSION_KEYS.REOPEN_ATTENDANCE,
      PERMISSION_KEYS.LOCK_ATTENDANCE_PERIOD,
      PERMISSION_KEYS.REOPEN_ATTENDANCE_PERIOD,
      PERMISSION_KEYS.IMPORT_ATTENDANCE,
      PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS,
      PERMISSION_KEYS.EXPORT_ATTENDANCE_REPORTS,
      PERMISSION_KEYS.MANAGE_ATTENDANCE_PAYROLL,
      PERMISSION_KEYS.VIEW_PAYROLL,
      PERMISSION_KEYS.MANAGE_PAYROLL_CONFIGURATION,
      PERMISSION_KEYS.MANAGE_EMPLOYEE_COMPENSATION,
      PERMISSION_KEYS.MANAGE_EMPLOYEE_STATUTORY,
      PERMISSION_KEYS.MANAGE_PAYROLL_RUNS,
      PERMISSION_KEYS.APPROVE_PAYROLL_RUNS,
      PERMISSION_KEYS.FINALIZE_PAYROLL_RUNS,
      PERMISSION_KEYS.REOPEN_PAYROLL_RUNS,
      PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS,
      PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME,
      PERMISSION_KEYS.VIEW_LEAVE_REQUESTS,
      PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS,
      PERMISSION_KEYS.MANAGE_LEAVE_BALANCES,
      PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.MANAGE_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.VIEW_ASSIGNED_COURSES,
      PERMISSION_KEYS.VIEW_ALL_COURSES,
      PERMISSION_KEYS.CREATE_COURSES,
      PERMISSION_KEYS.EDIT_COURSES,
      PERMISSION_KEYS.DELETE_COURSES,
      PERMISSION_KEYS.ASSIGN_COURSES,
      PERMISSION_KEYS.VIEW_BATCHES,
      PERMISSION_KEYS.MANAGE_BATCHES,
      PERMISSION_KEYS.VIEW_LEARNER_PROGRESS_RESULTS,
      PERMISSION_KEYS.MANAGE_PERMISSIONS,
      PERMISSION_KEYS.COMPANY_SETTINGS,
      PERMISSION_KEYS.VIEW_PROFILE,
    ]);
  }

  if (role === "hradmin") {
    return createPermissionRecord([
      PERMISSION_KEYS.APPROVE_ASSET_DISPOSALS,
      PERMISSION_KEYS.MANAGE_ASSET_DOCUMENTS,
      PERMISSION_KEYS.MANAGE_ASSET_CATEGORIES,
      PERMISSION_KEYS.IMPORT_ASSETS, PERMISSION_KEYS.EXPORT_ASSETS,
      PERMISSION_KEYS.MANAGE_ASSET_CLEARANCES,
      PERMISSION_KEYS.APPROVE_ASSET_WRITE_OFFS,
      PERMISSION_KEYS.VIEW_ASSETS, PERMISSION_KEYS.MANAGE_ASSETS,
      PERMISSION_KEYS.VIEW_ONBOARDING, PERMISSION_KEYS.MANAGE_ONBOARDING,
      PERMISSION_KEYS.VIEW_ONBOARDING_TEMPLATES, PERMISSION_KEYS.MANAGE_ONBOARDING_TEMPLATES,
      PERMISSION_KEYS.REASSIGN_TIMESHEET_APPROVALS,
      PERMISSION_KEYS.MANAGE_TIMESHEET_EXCEPTIONS,
      PERMISSION_KEYS.VIEW_TIMESHEETS, PERMISSION_KEYS.EXPORT_TIMESHEETS,
      PERMISSION_KEYS.APPROVE_TIMESHEETS,
      PERMISSION_KEYS.VIEW_PROJECTS,
      PERMISSION_KEYS.MANAGE_PROJECTS,
      PERMISSION_KEYS.VIEW_DASHBOARD,
      PERMISSION_KEYS.VIEW_USERS,
      PERMISSION_KEYS.CREATE_USERS,
      PERMISSION_KEYS.CREATE_HR_USERS,
      PERMISSION_KEYS.CREATE_MANAGERS,
      PERMISSION_KEYS.CREATE_DEPARTMENT_HEADS,
      PERMISSION_KEYS.EDIT_USERS,
      PERMISSION_KEYS.ASSIGN_MANAGERS,
      PERMISSION_KEYS.VIEW_DEPARTMENTS,
      PERMISSION_KEYS.VIEW_LOCATIONS,
      PERMISSION_KEYS.MANAGE_LOCATIONS,
      PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES,
      PERMISSION_KEYS.MANAGE_WORKFORCE_POLICIES,
      PERMISSION_KEYS.VIEW_ATTENDANCE,
      PERMISSION_KEYS.ADJUST_ATTENDANCE,
      PERMISSION_KEYS.FINALIZE_ATTENDANCE,
      PERMISSION_KEYS.REOPEN_ATTENDANCE,
      PERMISSION_KEYS.LOCK_ATTENDANCE_PERIOD,
      PERMISSION_KEYS.REOPEN_ATTENDANCE_PERIOD,
      PERMISSION_KEYS.IMPORT_ATTENDANCE,
      PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS,
      PERMISSION_KEYS.EXPORT_ATTENDANCE_REPORTS,
      PERMISSION_KEYS.MANAGE_ATTENDANCE_PAYROLL,
      PERMISSION_KEYS.VIEW_PAYROLL,
      PERMISSION_KEYS.MANAGE_PAYROLL_CONFIGURATION,
      PERMISSION_KEYS.MANAGE_EMPLOYEE_COMPENSATION,
      PERMISSION_KEYS.MANAGE_EMPLOYEE_STATUTORY,
      PERMISSION_KEYS.MANAGE_PAYROLL_RUNS,
      PERMISSION_KEYS.APPROVE_PAYROLL_RUNS,
      PERMISSION_KEYS.FINALIZE_PAYROLL_RUNS,
      PERMISSION_KEYS.REOPEN_PAYROLL_RUNS,
      PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS,
      PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME,
      PERMISSION_KEYS.VIEW_LEAVE_REQUESTS,
      PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS,
      PERMISSION_KEYS.MANAGE_LEAVE_BALANCES,
      PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.MANAGE_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.VIEW_BATCHES,
      PERMISSION_KEYS.MANAGE_BATCHES,
      PERMISSION_KEYS.MANAGE_PERMISSIONS,
      PERMISSION_KEYS.COMPANY_SETTINGS,
      PERMISSION_KEYS.VIEW_PROFILE,
    ]);
  }

  if (role === "hr") {
    return createPermissionRecord([
      PERMISSION_KEYS.VIEW_ONBOARDING, PERMISSION_KEYS.MANAGE_ONBOARDING,
      PERMISSION_KEYS.VIEW_TIMESHEETS, PERMISSION_KEYS.EXPORT_TIMESHEETS,
      PERMISSION_KEYS.APPROVE_TIMESHEETS,
      PERMISSION_KEYS.VIEW_PROJECTS,
      PERMISSION_KEYS.VIEW_DASHBOARD,
      PERMISSION_KEYS.VIEW_USERS,
      PERMISSION_KEYS.CREATE_USERS,
      PERMISSION_KEYS.CREATE_MANAGERS,
      PERMISSION_KEYS.EDIT_USERS,
      PERMISSION_KEYS.ASSIGN_MANAGERS,
      PERMISSION_KEYS.VIEW_DEPARTMENTS,
      PERMISSION_KEYS.VIEW_LOCATIONS,
      PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES,
      PERMISSION_KEYS.VIEW_ATTENDANCE,
      PERMISSION_KEYS.ADJUST_ATTENDANCE,
      PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS,
      PERMISSION_KEYS.EXPORT_ATTENDANCE_REPORTS,
      PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS,
      PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME,
      PERMISSION_KEYS.VIEW_LEAVE_REQUESTS,
      PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS,
      PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.MANAGE_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.VIEW_PROFILE,
    ]);
  }

  if (role === "departmenthead") {
    return createPermissionRecord([
      PERMISSION_KEYS.VIEW_TIMESHEETS, PERMISSION_KEYS.EXPORT_TIMESHEETS,
      PERMISSION_KEYS.APPROVE_TIMESHEETS,
      PERMISSION_KEYS.VIEW_PROJECTS,
      PERMISSION_KEYS.VIEW_DASHBOARD,
      PERMISSION_KEYS.VIEW_USERS,
      PERMISSION_KEYS.CREATE_USERS,
      PERMISSION_KEYS.CREATE_MANAGERS,
      PERMISSION_KEYS.EDIT_USERS,
      PERMISSION_KEYS.ASSIGN_MANAGERS,
      PERMISSION_KEYS.VIEW_DEPARTMENTS,
      PERMISSION_KEYS.VIEW_LOCATIONS,
      PERMISSION_KEYS.VIEW_WORKFORCE_POLICIES,
      PERMISSION_KEYS.VIEW_ATTENDANCE,
      PERMISSION_KEYS.VIEW_ATTENDANCE_REPORTS,
      PERMISSION_KEYS.APPROVE_ATTENDANCE_REGULARIZATIONS,
      PERMISSION_KEYS.APPROVE_ATTENDANCE_OVERTIME,
      PERMISSION_KEYS.VIEW_LEAVE_REQUESTS,
      PERMISSION_KEYS.APPROVE_LEAVE_REQUESTS,
      PERMISSION_KEYS.VIEW_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.APPROVE_REMOTE_WORK_REQUESTS,
      PERMISSION_KEYS.VIEW_ASSIGNED_COURSES,
      PERMISSION_KEYS.CREATE_COURSES,
      PERMISSION_KEYS.EDIT_COURSES,
      PERMISSION_KEYS.DELETE_COURSES,
      PERMISSION_KEYS.ASSIGN_COURSES,
      PERMISSION_KEYS.VIEW_BATCHES,
      PERMISSION_KEYS.MANAGE_BATCHES,
      PERMISSION_KEYS.VIEW_LEARNER_PROGRESS_RESULTS,
      PERMISSION_KEYS.VIEW_PROFILE,
    ]);
  }

  if (role === "payrollexecutive") {
    return createPermissionRecord([
      PERMISSION_KEYS.VIEW_PROJECTS,
      PERMISSION_KEYS.VIEW_PAYROLL,
      PERMISSION_KEYS.MANAGE_PAYROLL_CONFIGURATION,
      PERMISSION_KEYS.MANAGE_EMPLOYEE_COMPENSATION,
      PERMISSION_KEYS.MANAGE_EMPLOYEE_STATUTORY,
      PERMISSION_KEYS.MANAGE_PAYROLL_RUNS,
      PERMISSION_KEYS.VIEW_PROFILE,
    ]);
  }

  return createPermissionRecord([PERMISSION_KEYS.VIEW_PROFILE, PERMISSION_KEYS.VIEW_PROJECTS]);
}

export function normalizePermissionRecord(value: any) {
  const normalized: Record<string, boolean> = {};

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return normalized;
  }

  for (const [rawKey, rawValue] of Object.entries(value)) {
    if (typeof rawValue !== "boolean") {
      continue;
    }

    if (ALL_PERMISSION_KEYS.includes(rawKey as PermissionKey)) {
      normalized[rawKey] = rawValue;
      continue;
    }

    const aliasTargets = LEGACY_PERMISSION_ALIASES[rawKey];
    if (!aliasTargets?.length) {
      continue;
    }

    aliasTargets.forEach((aliasKey) => {
      normalized[aliasKey] = rawValue;
    });
  }

  return normalized;
}

function applyPermissionDependencies(value: Record<string, boolean>) {
  const next = { ...buildEmptyPermissionRecord(), ...value };
  let changed = true;

  while (changed) {
    changed = false;

    for (const [permissionKey, dependencies] of Object.entries(PERMISSION_DEPENDENCIES)) {
      if (!next[permissionKey]) {
        continue;
      }

      if ((dependencies || []).some((dependencyKey) => !next[dependencyKey])) {
        next[permissionKey] = false;
        changed = true;
      }
    }
  }

  return next;
}

export function sanitizePermissionRecordForRole(roleInput: unknown, value: any) {
  const role = normalizeRole(roleInput);
  const allowedKeys = new Set(getAllowedPermissionKeysForRole(role));
  const requestedPermissions = buildCompletePermissionRecord(value);
  const roleDefaults = getDefaultPermissionsForRole(role);

  if (role === "superadmin") {
    return createPermissionRecord(ALL_PERMISSION_KEYS);
  }

  const next = buildEmptyPermissionRecord();
  for (const permissionKey of ALL_PERMISSION_KEYS) {
    next[permissionKey] = allowedKeys.has(permissionKey)
      ? SYSTEM_ONLY_PERMISSION_KEYS.has(permissionKey)
        ? roleDefaults[permissionKey]
        : requestedPermissions[permissionKey]
      : false;
  }

  return applyPermissionDependencies(next);
}

export function validatePermissionRecordForRole(options: {
  role: unknown;
  permissions: any;
}) {
  const role = normalizeRole(options.role);
  const errors: string[] = [];
  const requestedPermissions = buildCompletePermissionRecord(options.permissions);
  const allowedKeys = new Set(getAllowedPermissionKeysForRole(role));

  if (!CONFIGURABLE_PERMISSION_ROLES.includes(role as (typeof CONFIGURABLE_PERMISSION_ROLES)[number])) {
    errors.push(`${getRoleLabel(role)} permissions cannot be configured here.`);
  }

  for (const permissionKey of ALL_PERMISSION_KEYS) {
    if (!requestedPermissions[permissionKey]) {
      continue;
    }

    if (!allowedKeys.has(permissionKey)) {
      const label = PERMISSION_METADATA_BY_KEY[permissionKey]?.label || permissionKey;
      errors.push(`${label} is not allowed for ${getRoleLabel(role)}.`);
    }
  }

  for (const [permissionKey, dependencies] of Object.entries(PERMISSION_DEPENDENCIES)) {
    if (!requestedPermissions[permissionKey]) {
      continue;
    }

    const missingDependencies = (dependencies || []).filter((dependencyKey) => !requestedPermissions[dependencyKey]);
    if (!missingDependencies.length) {
      continue;
    }

    const missingLabels = missingDependencies.map(
      (dependencyKey) => PERMISSION_METADATA_BY_KEY[dependencyKey]?.label || dependencyKey
    );
    const permissionLabel = PERMISSION_METADATA_BY_KEY[permissionKey]?.label || permissionKey;
    errors.push(`${permissionLabel} requires ${missingLabels.join(", ")}.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitizedPermissions: sanitizePermissionRecordForRole(role, requestedPermissions),
  };
}

export function validateUserPermissionOverrides(options: {
  role: unknown;
  accessRole?: unknown;
  permissions: any;
  rolePermissionOverrides?: any;
  accessRolePermissionOverrides?: any;
}) {
  const errors: string[] = [];
  const sanitizedPermissions: Record<string, boolean> = {};
  const allowedKeys = new Set(
    getAllowedUserOverridePermissionKeys(options.role, options.accessRole)
  );

  if (
    !options.permissions ||
    typeof options.permissions !== "object" ||
    Array.isArray(options.permissions)
  ) {
    errors.push("Permission overrides must be an object.");
  } else {
    for (const [permissionKey, permissionValue] of Object.entries(options.permissions)) {
      if (!ALL_PERMISSION_KEYS.includes(permissionKey as PermissionKey)) {
        errors.push(`Unknown permission: ${permissionKey}.`);
        continue;
      }
      if (!allowedKeys.has(permissionKey as PermissionKey)) {
        const label = PERMISSION_METADATA_BY_KEY[permissionKey]?.label || permissionKey;
        errors.push(`${label} cannot be delegated to this user.`);
        continue;
      }
      if (typeof permissionValue !== "boolean") {
        errors.push(`${permissionKey} must be true or false.`);
        continue;
      }
      sanitizedPermissions[permissionKey] = permissionValue;
    }
  }

  const effectivePermissions = computeEffectivePermissions({
    role: options.role,
    rolePermissionOverrides: options.rolePermissionOverrides,
    accessRole: options.accessRole,
    accessRolePermissionOverrides: options.accessRolePermissionOverrides,
    userOverrides: sanitizedPermissions,
  });

  for (const [permissionKey, permissionValue] of Object.entries(sanitizedPermissions)) {
    if (!permissionValue || effectivePermissions[permissionKey]) continue;
    const missingDependencies = (PERMISSION_DEPENDENCIES[permissionKey as PermissionKey] || [])
      .filter((dependencyKey) => !effectivePermissions[dependencyKey]);
    if (!missingDependencies.length) continue;
    const permissionLabel = PERMISSION_METADATA_BY_KEY[permissionKey]?.label || permissionKey;
    const dependencyLabels = missingDependencies.map(
      (dependencyKey) => PERMISSION_METADATA_BY_KEY[dependencyKey]?.label || dependencyKey
    );
    errors.push(`${permissionLabel} requires ${dependencyLabels.join(", ")}.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitizedPermissions,
    effectivePermissions,
  };
}

export function normalizeRolePermissionMap(value: any) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {} as Record<string, Record<string, boolean>>;
  }

  return Object.entries(value).reduce<Record<string, Record<string, boolean>>>((acc, [roleKey, permissions]) => {
    const role = normalizeRole(roleKey);
    acc[role] = sanitizePermissionRecordForRole(role, {
      ...getDefaultPermissionsForRole(role),
      ...normalizePermissionRecord(permissions),
    });
    return acc;
  }, {});
}

export function computeEffectivePermissions(options: {
  role: unknown;
  rolePermissionOverrides?: any;
  accessRole?: unknown;
  accessRolePermissionOverrides?: any;
  userOverrides?: any;
}) {
  const role = normalizeRole(options.role);

  if (role === "superadmin") {
    return createPermissionRecord(ALL_PERMISSION_KEYS);
  }

  const accessRole = normalizeRole(options.accessRole);
  const permissionRoles = [role];
  if (
    accessRole &&
    accessRole !== role &&
    ASSIGNABLE_ACCESS_ROLES.includes(accessRole as (typeof ASSIGNABLE_ACCESS_ROLES)[number])
  ) {
    permissionRoles.push(accessRole);
  }

  const mergedPermissions = buildEmptyPermissionRecord();
  const allowedKeys = new Set<PermissionKey>();
  permissionRoles.forEach((permissionRole) => {
    getAllowedPermissionKeysForRole(permissionRole).forEach((key) => allowedKeys.add(key));
    const overrides = permissionRole === role
      ? options.rolePermissionOverrides
      : options.accessRolePermissionOverrides;
    const rolePermissions = sanitizePermissionRecordForRole(permissionRole, {
      ...getDefaultPermissionsForRole(permissionRole),
      ...(overrides && typeof overrides === "object" ? overrides : {}),
    });
    for (const permissionKey of ALL_PERMISSION_KEYS) {
      if (rolePermissions[permissionKey]) {
        mergedPermissions[permissionKey] = true;
      }
    }
  });
  INDIVIDUAL_OVERRIDE_PERMISSION_KEYS.forEach((key) => allowedKeys.add(key));

  if (options.userOverrides && typeof options.userOverrides === "object") {
    const normalizedUserOverrides = normalizePermissionRecord(options.userOverrides);

    for (const [permissionKey, permissionValue] of Object.entries(normalizedUserOverrides)) {
      if (allowedKeys.has(permissionKey as PermissionKey)) {
        mergedPermissions[permissionKey] = permissionValue;
      }
    }
  }

  const sanitized = buildEmptyPermissionRecord();
  for (const permissionKey of ALL_PERMISSION_KEYS) {
    sanitized[permissionKey] = allowedKeys.has(permissionKey) && Boolean(mergedPermissions[permissionKey]);
  }
  return applyPermissionDependencies(sanitized);
}

export function attachEffectivePermissions(options: {
  user: any;
  company?: any;
}) {
  const user = options.user || {};
  const normalizedRolePermissions = normalizeRolePermissionMap(options.company?.rolePermissions);
  const role = normalizeRole(user?.role);
  const accessRole = normalizeRole(user?.accessRole);
  const rolePermissionDefaults = computeEffectivePermissions({
    role,
    rolePermissionOverrides: normalizedRolePermissions[role],
    accessRole,
    accessRolePermissionOverrides: normalizedRolePermissions[accessRole],
  });
  const permissionOverrides = normalizePermissionRecord(user?.permissions);
  const effectivePermissions =
    role === "superadmin"
      ? createPermissionRecord(ALL_PERMISSION_KEYS)
      : computeEffectivePermissions({
          role,
          rolePermissionOverrides: normalizedRolePermissions[role],
          accessRole,
          accessRolePermissionOverrides: normalizedRolePermissions[accessRole],
          userOverrides: permissionOverrides,
        });

  return {
    ...user,
    accessRole: accessRole || null,
    permissions: permissionOverrides,
    permissionOverrides,
    rolePermissionDefaults,
    effectivePermissions,
  };
}

export function hasPermission(user: any, permissionKey: string) {
  const role = normalizeRole(user?.role);
  if (role === "superadmin") {
    return true;
  }

  if (!ALL_PERMISSION_KEYS.includes(permissionKey as PermissionKey)) {
    return false;
  }

  if (typeof user?.effectivePermissions?.[permissionKey] === "boolean") {
    return user.effectivePermissions[permissionKey];
  }

  return computeEffectivePermissions({
    role,
    accessRole: user?.accessRole,
    userOverrides: user?.permissions,
  })[permissionKey];
}

export function hasAnyCourseViewPermission(user: any) {
  return (
    hasPermission(user, PERMISSION_KEYS.VIEW_ASSIGNED_COURSES) ||
    hasPermission(user, PERMISSION_KEYS.VIEW_ALL_COURSES) ||
    hasPermission(user, PERMISSION_KEYS.CREATE_COURSES) ||
    hasPermission(user, PERMISSION_KEYS.EDIT_COURSES) ||
    hasPermission(user, PERMISSION_KEYS.DELETE_COURSES) ||
    hasPermission(user, PERMISSION_KEYS.ASSIGN_COURSES)
  );
}

export function hasAnyCourseManagementPermission(user: any) {
  return (
    hasPermission(user, PERMISSION_KEYS.CREATE_COURSES) ||
    hasPermission(user, PERMISSION_KEYS.EDIT_COURSES) ||
    hasPermission(user, PERMISSION_KEYS.DELETE_COURSES)
  );
}

export function ensureCourseViewPermission(user: any, message?: string) {
  if (!hasAnyCourseViewPermission(user)) {
    const error: any = new Error(message || "You do not have permission to view courses");
    error.statusCode = 403;
    throw error;
  }
}

export function ensurePermission(user: any, permissionKey: string, message?: string) {
  if (!hasPermission(user, permissionKey)) {
    const error: any = new Error(message || "You do not have permission to perform this action");
    error.statusCode = 403;
    throw error;
  }
}

export function getPermissionRoleOptions() {
  return [
    { value: "admin", label: "Admin" },
    { value: "hradmin", label: "HR Admin" },
    { value: "hr", label: "HR" },
    { value: "departmenthead", label: "Department Head" },
    { value: "payrollexecutive", label: "Payroll Executive" },
  ].map((option) => ({
    ...option,
    allowedPermissionKeys: getAllowedPermissionKeysForRole(option.value),
  }));
}

export function getAssignableAccessRoleOptions() {
  return [
    { value: "payrollexecutive", label: "Payroll Executive" },
  ];
}

export async function resolvePermissionCompany(options: {
  actor: any;
  requestedCompanyId?: string;
}) {
  if (normalizeRole(options.actor?.role) !== "superadmin") {
    return options.actor?.company
      ? await Company.findById(options.actor.company)
      : options.actor?.companyId
        ? await Company.findById(options.actor.companyId)
        : null;
  }

  const companyId = String(options.requestedCompanyId || options.actor?.company || options.actor?.companyId || "").trim();
  if (!companyId) {
    return null;
  }

  return Company.findById(companyId);
}
