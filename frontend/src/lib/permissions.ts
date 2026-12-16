export type Role = "admin" | "dentist" | "receptionist" | "accountant";

export type PermissionAction =
  // Users & roles
  | "users.manage"
  // Patients
  | "patients.view"
  | "patients.view_full"
  | "patients.create"
  | "patients.edit"
  | "patients.delete"
  // Medical & dental history
  | "clinical.history.view"
  | "clinical.history.edit"
  // Treatment notes & plans
  | "clinical.records.view"
  | "clinical.records.edit"
  // Files (X-rays & documents)
  | "files.view"
  | "files.upload_clinical"
  | "files.upload_document"
  | "files.delete"
  // Appointments
  | "appointments.view"
  | "appointments.create"
  | "appointments.edit_all"
  | "appointments.edit_own"
  // Billing (invoices & payments)
  | "billing.view"
  | "billing.create_invoice"
  | "billing.take_payment"
  | "billing.approve_discount"
  | "billing.request_discount"
  | "billing.void_refund"
  | "billing.manage_catalog"
  // Expenses & financial reports
  | "expenses.manage"
  | "reports.view"
  // SMS
  | "sms.view_logs"
  | "sms.send"
  | "sms.manage_templates"
  // Audit logs
  | "audit.view_all"
  | "audit.view_financial"
  // Settings
  | "settings.manage"
  | "booking_requests.view"
  | "booking_requests.manage"
  | "website.manage"
  // Dentist schedules
  | "schedules.view"
  | "schedules.edit_weekly"
  | "schedules.edit_roster"
  | "schedules.edit_time_off"
  | "shift_templates.manage";

const PERMISSION_MATRIX: Record<Role, ReadonlySet<PermissionAction>> = {
  admin: new Set<PermissionAction>([
    "users.manage",
    "patients.view",
    "patients.view_full",
    "patients.create",
    "patients.edit",
    "patients.delete",
    "clinical.history.view",
    "clinical.history.edit",
    "clinical.records.view",
    "clinical.records.edit",
    "files.view",
    "files.upload_clinical",
    "files.upload_document",
    "files.delete",
    "appointments.view",
    "appointments.create",
    "appointments.edit_all",
    "appointments.edit_own",
    "billing.view",
    "billing.create_invoice",
    "billing.take_payment",
    "billing.approve_discount",
    "billing.request_discount",
    "billing.void_refund",
    "billing.manage_catalog",
    "expenses.manage",
    "reports.view",
    "sms.view_logs",
    "sms.send",
    "sms.manage_templates",
    "audit.view_all",
    "audit.view_financial",
    "settings.manage",
    "booking_requests.view",
    "booking_requests.manage",
    "website.manage",
    "schedules.view",
    "schedules.edit_weekly",
    "schedules.edit_roster",
    "schedules.edit_time_off",
    "shift_templates.manage",
  ]),

  dentist: new Set<PermissionAction>([
    "patients.view",
    "patients.view_full",
    "patients.edit",
    "clinical.history.view",
    "clinical.history.edit",
    "clinical.records.view",
    "clinical.records.edit",
    "files.view",
    "files.upload_clinical",
    "files.upload_document",
    "files.delete",
    "appointments.view",
    "appointments.edit_own",
    "schedules.view",
  ]),

  receptionist: new Set<PermissionAction>([
    "patients.view",
    "patients.view_full",
    "patients.create",
    "patients.edit",
    "clinical.history.view",
    "clinical.records.view",
    "files.view",
    "files.upload_document",
    "appointments.view",
    "appointments.create",
    "appointments.edit_all",
    "appointments.edit_own",
    "billing.view",
    "billing.create_invoice",
    "billing.take_payment",
    "billing.request_discount",
    "sms.view_logs",
    "sms.send",
    "booking_requests.view",
    "booking_requests.manage",
    "schedules.view",
    "schedules.edit_roster",
    "schedules.edit_time_off",
  ]),

  accountant: new Set<PermissionAction>([
    "patients.view",
    "appointments.view",
    "billing.view",
    "billing.create_invoice",
    "billing.take_payment",
    "billing.approve_discount",
    "billing.request_discount",
    "billing.void_refund",
    "billing.manage_catalog",
    "expenses.manage",
    "reports.view",
    "sms.view_logs",
    "audit.view_financial",
  ]),
};

export function can(role: Role | null | undefined, action: PermissionAction): boolean {
  if (!role) return false;
  return PERMISSION_MATRIX[role]?.has(action) ?? false;
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  dentist: "Dentist",
  receptionist: "Receptionist",
  accountant: "Accountant",
};
