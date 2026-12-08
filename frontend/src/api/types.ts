import type { Role } from "@/lib/permissions";

export interface PaginationMeta {
  current_page: number;
  per_page: number;
  total: number;
  last_page: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface SingleResponse<T> {
  data: T;
}

export interface ApiErrorPayload {
  message: string;
  errors?: Record<string, string[]>;
  next_free_slot?: {
    starts_at: string;
    ends_at: string;
  };
}

export interface User {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: Role;
  is_active: boolean;
  last_login_at: string | null;
}

export interface Patient {
  id: number;
  patient_number: string;
  first_name: string;
  last_name: string;
  full_name: string;
  date_of_birth: string;
  gender: "male" | "female" | "other";
  phone: string;
  alternative_phone: string | null;
  email: string | null;
  address: string | null;
  occupation: string | null;
  national_id: string | null;
  notes: string | null;
  sms_opt_out: boolean;
  last_visit_at: string | null;
  outstanding_balance: number;
  allergies?: string | null;
  registered_by: number;
  created_at: string;
}

export type AppointmentStatus =
  | "scheduled"
  | "confirmed"
  | "checked_in"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_show";

export interface Appointment {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_number: string;
  dentist_id: number;
  dentist_name: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  reason: string;
  notes: string | null;
  created_by: number;
}

export type InvoiceStatus = "draft" | "issued" | "partially_paid" | "paid" | "void";
export type PaymentMethod = "cash" | "card" | "mobile_money" | "insurance" | "other";

export interface InvoiceItem {
  id: number;
  service_id: number | null;
  treatment_plan_item_id: number | null;
  description: string;
  tooth_number: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface Payment {
  id: number;
  receipt_number: string;
  invoice_id: number;
  patient_id: number;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  paid_at: string;
  received_by: number;
  received_by_name: string;
  notes: string | null;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  patient_id: number;
  patient_name: string;
  patient_number: string;
  visit_id: number | null;
  issued_at: string;
  due_date: string;
  subtotal: number;
  discount_amount: number;
  discount_reason: string | null;
  insurance_amount: number;
  total: number;
  amount_paid: number;
  balance: number;
  status: InvoiceStatus;
  items: InvoiceItem[];
  payments: Payment[];
}

export interface ClinicSettings {
  clinic_name: string;
  branch_name: string;
  address: string;
  phone: string;
  currency: string;
  working_hours: string;
  default_appointment_minutes: number;
  discount_approval_limit: number;
  invoice_footer: string;
}
