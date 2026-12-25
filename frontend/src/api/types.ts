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
  code?: string;
  can_override?: boolean;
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

export interface EmergencyContact {
  id: number;
  patient_id: number;
  name: string;
  relationship: string;
  phone: string;
}

export interface MedicalHistory {
  patient_id: number;
  allergies: string | null;
  current_medications: string | null;
  chronic_conditions: string | null;
  previous_surgeries: string | null;
  is_pregnant: boolean;
  smoker: boolean;
  other_notes: string | null;
  updated_at: string;
  updated_by_name: string | null;
}

export interface DentalHistory {
  patient_id: number;
  last_dental_visit: string | null;
  chief_complaint_at_registration: string | null;
  previous_treatments: string | null;
  habits: string | null;
  notes: string | null;
  updated_at: string;
}

export type VisitStatus =
  | "awaiting_consultation_fee"
  | "waiting_for_doctor"
  | "with_doctor"
  | "ready_for_billing"
  | "awaiting_payment"
  | "awaiting_medicine"
  | "completed"
  | "left_without_being_seen"
  | "cancelled";

export type ConsultationClearedVia =
  | "payment"
  | "insurance"
  | "waiver"
  | "credit"
  | "not_required";

export type VisitSource = "appointment" | "walk_in";

export interface PendingWaiverSummary {
  id: number;
  reason: string;
  requested_by: number;
  requested_by_name: string;
  created_at: string;
}

export interface VisitServiceLine {
  id: number;
  visit_id: number;
  service_id: number;
  description: string;
  tooth_number: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
  treatment_plan_item_id: number | null;
  billed_invoice_id: number | null;
  is_billed: boolean;
}

export type MedicineCollectionStatus = "pending" | "handed_over" | "not_collected";

export interface PrescriptionItemLine {
  id: number;
  prescription_id: number;
  service_id: number | null;
  medicine_name: string;
  strength: string | null;
  unit: string | null;
  dose: string;
  frequency: string;
  duration_days: number | null;
  quantity: number;
  instructions: string | null;
  supplied_by_clinic: boolean;
  unit_price: number;
  line_total: number;
  billed_invoice_id: number | null;
  collection_status?: MedicineCollectionStatus;
  handed_over_at?: string | null;
  not_collected_reason?: string | null;
}

export interface PrescriptionRecord {
  id: number;
  visit_id: number;
  patient_id: number;
  dentist_id: number;
  notes: string | null;
  printed_at: string | null;
  items: PrescriptionItemLine[];
}

export interface VisitWorkspaceSummary {
  services_count: number;
  services_total: number;
  medicines_count: number;
  clinic_medicines_count: number;
  medicines_total: number;
  estimated_total: number;
}

export interface VisitSummary {
  id: number;
  patient_id: number;
  patient_name?: string;
  patient_number?: string;
  insurance_summary?: InsuranceSummary | null;
  appointment_id: number | null;
  dentist_id: number;
  dentist_name: string;
  status: VisitStatus;
  source: VisitSource;
  visited_at: string;
  checked_in_at: string | null;
  started_at: string | null;
  sent_to_billing_at: string | null;
  billing_issued_at?: string | null;
  completed_at: string | null;
  closed_with_balance?: boolean;
  closed_with_balance_reason?: string | null;
  medicine_released_early?: boolean;
  medicine_released_early_reason?: string | null;
  returned_to_doctor_count?: number;
  left_at: string | null;
  status_reason: string | null;
  checked_in_by: number | null;
  waiting_minutes: number | null;
  chief_complaint: string | null;
  diagnosis: string | null;
  treatment_notes: string | null;
  teeth_treated: string | null;
  follow_up_date: string | null;
  consultation_required?: boolean;
  consultation_invoice_id?: number | null;
  consultation_invoice_number?: string | null;
  consultation_invoice_status?: InvoiceStatus | null;
  consultation_fee_amount?: number | null;
  consultation_insurance_amount?: number;
  consultation_insurance_provider_name?: string | null;
  consultation_amount_paid?: number | null;
  consultation_balance?: number | null;
  consultation_cleared_via?: ConsultationClearedVia | null;
  consultation_cleared_note?: string | null;
  consultation_cleared_at?: string | null;
  consultation_cleared_by_name?: string | null;
  patient_insurance_id?: number | null;
  insurance_card_seen_at?: string | null;
  insurance_form_status?: "not_needed" | "not_printed" | "pending_signature" | "signed" | null;
  has_unsigned_insurance_form?: boolean;
  credited_from_visit_id?: number | null;
  treatment_invoice_id?: number | null;
  treatment_invoice_number?: string | null;
  treatment_invoice_status?: InvoiceStatus | null;
  treatment_total?: number | null;
  treatment_amount_paid?: number | null;
  treatment_balance?: number | null;
  latest_receipt_payment_id?: number | null;
  pending_medicines_count?: number;
  needs_admin_review?: boolean;
  review_note?: string | null;
  pending_waiver_request?: PendingWaiverSummary | null;
  services?: VisitServiceLine[];
  prescription?: PrescriptionRecord | null;
  workspace_summary?: VisitWorkspaceSummary;
}

export interface WaiverRequestItem {
  id: number;
  visit_id: number;
  patient_id: number | null;
  patient_name: string;
  patient_number: string;
  dentist_name: string;
  consultation_fee_amount: number | null;
  consultation_invoice_number: string | null;
  requested_by: number;
  requested_by_name: string;
  reason: string;
  status: "pending" | "approved" | "rejected";
  decided_by: number | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

export interface VisitNeedingReviewItem {
  visit_id: number;
  patient_id: number;
  patient_name: string;
  patient_number: string;
  dentist_name: string;
  date: string | null;
  invoice_id: number | null;
  invoice_number: string | null;
  amount_paid: number;
  payment_id: number | null;
  receipt_number: string | null;
  review_note: string | null;
}

export interface ConsultationExceptionRow {
  visit_id: number;
  date: string | null;
  patient_id: number;
  patient_name: string;
  patient_number: string;
  invoice_id: number | null;
  invoice_number: string | null;
  amount: number;
  method: "insurance" | "waiver";
  detail: string;
  actor_id: number | null;
  actor_name: string;
}

export interface ConsultationExceptionsReport {
  from: string;
  to: string;
  rows: ConsultationExceptionRow[];
  totals: {
    insurance_count: number;
    insurance_total: number;
    insurance_copay_count?: number;
    insurance_copay_total?: number;
    waiver_count: number;
    waiver_total: number;
    total_count: number;
    total_amount: number;
  };
}

export interface VisitQueueResponse {
  data: VisitSummary[];
  meta: {
    date: string;
    clinic_now: string;
    counts: Partial<Record<VisitStatus, number>>;
    on_duty_dentists: Array<{
      id: number;
      name: string;
      waiting_count: number;
      minutes_remaining?: number | null;
      boundary_at?: string | null;
      boundary_label?: "shift" | "lunch" | "closing" | null;
      walk_in_allowed?: boolean;
      walk_in_blocked_reason?: string | null;
    }>;
    walk_in_cutoff_minutes?: number;
    clinic_status_message?: string | null;
    needs_review_count?: number;
    pending_waiver_count?: number;
    needs_attention_count?: number;
  };
}

export interface VisitBillPreviewLine {
  kind: "service" | "medicine";
  source_id: number;
  service_id: number | null;
  treatment_plan_item_id: number | null;
  description: string;
  tooth_number: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface VisitBillMedicineItem {
  id: number;
  prescription_id: number;
  service_id: number | null;
  medicine_name: string;
  strength: string | null;
  unit: string | null;
  dose: string;
  frequency: string;
  duration_days: number | null;
  quantity: number;
  instructions: string | null;
  unit_price: number;
  line_total: number;
  collection_status: MedicineCollectionStatus;
  handed_over_at: string | null;
  handed_over_by_name: string | null;
  not_collected_reason: string | null;
  not_collected_by_name: string | null;
}

export type CoverageStatus = "covered" | "excluded" | "not_applicable";

export interface CoveragePreviewLine {
  kind?: "service" | "medicine" | "consultation";
  source_id?: number;
  service_id?: number | null;
  treatment_plan_item_id?: number | null;
  description: string;
  tooth_number?: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
  coverage_status: CoverageStatus;
  rule_source?: string;
  insurer_amount: number;
  patient_amount: number;
}

export interface CoveragePreviewResult {
  mode: "computed" | "self_pay";
  applied: boolean;
  patient_insurance_id: number | null;
  insurance_provider_id: number | null;
  provider_name: string | null;
  member_number: string | null;
  copay_percent: number | null;
  subtotal: number;
  insurer_total: number;
  patient_share_before_discount: number;
  discount_amount: number;
  patient_total: number;
  lines: CoveragePreviewLine[];
  consultation_covered?: boolean;
  not_covered_message?: string | null;
}

export interface InvoiceInsuranceSnapshot {
  provider_name: string;
  member_number: string | null;
  policy_number: string | null;
  scheme_name: string | null;
  employer_name: string | null;
  principal_name: string | null;
  principal_member_number: string | null;
  relationship_to_principal: InsuranceRelationship;
  copay_percent: number | null;
  mode: "computed" | "manual";
  manual_reason: string | null;
}

export interface InsuranceVisitFormRecord {
  id: number;
  visit_id: number;
  form_number: string;
  patient_insurance_id: number | null;
  status: "pending_signature" | "signed" | "void";
  generated_at: string | null;
  generated_by_name: string | null;
  signed_at: string | null;
  signer_type: "patient" | "guardian" | null;
  guardian_name: string | null;
  guardian_relationship: string | null;
  guardian_phone: string | null;
  signature_received_by_name: string | null;
  has_scan: boolean;
  scan_mime: string | null;
  scan_size: number | null;
  void_reason: string | null;
  voided_at: string | null;
  declaration_version: number | null;
  totals_hash: string | null;
}

export interface InsuranceVisitFormSummary {
  needed: boolean;
  insurer_total: number;
  form_status: "not_needed" | "not_printed" | "pending_signature" | "signed";
  bill_changed_since_print: boolean;
  patient_age_on_visit: number | null;
  patient_adult_age: number;
  patient_is_minor: boolean;
  form: InsuranceVisitFormRecord | null;
}

export interface UnsignedInsuranceFormRow {
  visit_id: number;
  visit_date: string;
  visit_datetime?: string;
  visit_status: VisitStatus;
  patient_id: number;
  patient_name: string;
  patient_number: string;
  dentist_name: string;
  insurance_provider_id: number | null;
  insurance_provider_name: string;
  member_number: string | null;
  insurer_amount: number;
  form_id: number | null;
  form_number: string | null;
  form_status: "not_printed" | "pending_signature";
  bill_changed_since_print: boolean;
  days_waiting: number;
}

export interface VisitBillPatientInsuranceOption {
  id: number;
  provider_id: number;
  provider_name: string;
  member_number: string;
  policy_number?: string | null;
  scheme_name?: string | null;
  is_active: boolean;
  provider_is_active?: boolean;
  covers_consultation?: boolean;
  covers_medicines?: boolean;
  copay_percent_override?: number | null;
  provider_default_copay_percent?: number;
  effective_copay_percent?: number;
  verification_status?: InsuranceVerificationStatus;
  eligibility?: PolicyEligibility;
}

export interface VisitBillPayload {
  mode: "preview" | "issued" | "no_charge";
  visit: {
    id: number;
    patient_id: number;
    patient_name: string;
    patient_number: string;
    dentist_id: number;
    dentist_name: string;
    status: VisitStatus;
    source: VisitSource;
    checked_in_at: string | null;
    sent_to_billing_at: string | null;
    billing_issued_at: string | null;
    billing_issued_by_name: string | null;
    completed_at: string | null;
    returned_to_doctor_count: number;
    closed_with_balance: boolean;
    closed_with_balance_reason: string | null;
    medicine_released_early: boolean;
    medicine_released_early_by_name: string | null;
    medicine_released_early_reason: string | null;
    consultation_cleared_via: ConsultationClearedVia | null;
    consultation_cleared_note?: string | null;
    patient_insurance_id?: number | null;
    insurance_card_seen_at?: string | null;
    insurance_card_seen_by_name?: string | null;
    prescription_id: number | null;
  };
  preview_lines: VisitBillPreviewLine[];
  coverage_preview?: CoveragePreviewResult | null;
  eligible_policies?: VisitBillPatientInsuranceOption[];
  selected_policy_id?: number | null;
  card_already_seen?: boolean;
  insurance_form?: InsuranceVisitFormSummary | null;
  consultation_invoice: {
    id: number;
    invoice_number: string;
    invoice_type: InvoiceType;
    subtotal: number;
    discount_amount: number;
    insurance_amount: number;
    insurance_provider_name: string | null;
    total: number;
    amount_paid: number;
    balance: number;
    status: InvoiceStatus;
    cleared_via: ConsultationClearedVia | null;
    payments: Array<{
      id: number;
      receipt_number: string;
      amount: number;
      method: PaymentMethod;
      reference: string | null;
      paid_at: string | null;
      received_by_name: string;
    }>;
  } | null;
  treatment_invoice: Invoice | null;
  combined: {
    consultation_subtotal: number;
    consultation_total: number;
    consultation_paid: number;
    consultation_balance: number;
    treatment_subtotal: number;
    treatment_discount: number;
    treatment_insurance: number;
    treatment_total: number;
    treatment_paid: number;
    treatment_balance: number;
    combined_total: number;
    combined_paid: number;
    combined_balance: number;
  };
  patient_insurances: VisitBillPatientInsuranceOption[];
  discount_approval_limit: number;
  invoice_due_days: number;
  default_due_date: string;
  medicines: VisitBillMedicineItem[];
  external_medicines_count: number;
}

export interface VisitMedicinesPayload {
  visit_id: number;
  visit_status: VisitStatus;
  prescription_id: number | null;
  released_early: boolean;
  released_early_by_name: string | null;
  released_early_reason: string | null;
  treatment_balance: number;
  items: VisitBillMedicineItem[];
}

export interface VisitNeedsAttentionPayload {
  stale_open: Array<{
    visit_id: number;
    patient_id: number;
    patient_name: string;
    patient_number: string;
    dentist_name: string;
    status: VisitStatus;
    checked_in_at: string | null;
    treatment_invoice_id: number | null;
    treatment_balance: number;
  }>;
  needing_review: Array<VisitNeedingReviewItem & { invoice_status?: InvoiceStatus | null }>;
  closed_with_balance: Array<{
    visit_id: number;
    patient_id: number;
    patient_name: string;
    patient_number: string;
    dentist_name: string;
    completed_at: string | null;
    invoice_id: number | null;
    invoice_number: string | null;
    balance: number;
    reason: string | null;
  }>;
  unsigned_forms?: UnsignedInsuranceFormRow[];
  total_count: number;
}

export type ServiceItemType = "service" | "medicine" | "consultation";

export interface ServiceItem {
  id: number;
  code: string;
  name: string;
  category: string;
  item_type?: ServiceItemType;
  strength?: string | null;
  unit?: string | null;
  default_price?: number;
  is_active: boolean;
  out_of_stock?: boolean;
}

export type TreatmentPlanStatus =
  | "proposed"
  | "accepted"
  | "in_progress"
  | "completed"
  | "cancelled";

export type TreatmentPlanItemStatus = "planned" | "completed" | "cancelled";

export interface TreatmentPlanItem {
  id: number;
  treatment_plan_id: number;
  service_id: number | null;
  tooth_number: string | null;
  description: string;
  quantity: number;
  unit_price?: number;
  status: TreatmentPlanItemStatus;
  completed_at: string | null;
  visit_id: number | null;
  billed_invoice_id?: number | null;
}

export interface TreatmentPlan {
  id: number;
  patient_id: number;
  dentist_id: number;
  dentist_name: string;
  title: string;
  status: TreatmentPlanStatus;
  notes: string | null;
  created_at: string;
  items: TreatmentPlanItem[];
}

export type FileCategory = "xray" | "photo" | "document" | "consent" | "other";

export interface PatientFile {
  id: number;
  patient_id: number;
  visit_id: number | null;
  category: FileCategory;
  original_name: string;
  mime_type: string;
  size: number;
  uploaded_by: number;
  uploaded_by_name: string;
  description: string | null;
  preview_url: string;
  created_at: string;
}

export type RegistrationSource = "walk_in" | "website" | "other";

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
  district?: string | null;
  occupation: string | null;
  national_id: string | null;
  notes: string | null;
  sms_opt_out: boolean;
  last_visit_at: string | null;
  outstanding_balance?: number;
  allergies?: string | null;
  chronic_conditions?: string | null;
  primary_dentist_name?: string | null;
  registered_by: number;
  registration_source?: RegistrationSource;
  insurance_summary?: InsuranceSummary | null;
  created_at: string;
}

export interface PatientSummaryBreakdownItem {
  label: string;
  count: number;
}

export interface PatientSummaryData {
  tiles: {
    total_patients: number;
    registered_this_month: number;
    registered_last_month: number;
    with_outstanding_balance?: number;
    outstanding_balance_total?: number;
    recall_months?: number;
    due_for_recall?: number;
    no_upcoming_appointment?: number;
    insured_count?: number;
    self_pay_count?: number;
  };
  breakdown: {
    age_groups?: PatientSummaryBreakdownItem[];
    gender?: PatientSummaryBreakdownItem[];
    insurance?: PatientSummaryBreakdownItem[];
    registration_source?: PatientSummaryBreakdownItem[];
  };
}

export interface PatientDataQualityReport {
  invalid_phones: {
    id: number;
    patient_number: string;
    full_name: string;
    phone: string;
  }[];
  possible_duplicates: {
    reason: string;
    patients: {
      id: number;
      patient_number: string;
      full_name: string;
      phone: string;
    }[];
  }[];
}

export type PatientInsightsRange = "30d" | "3m" | "12m" | "all";
export type PatientInsightsGranularity = "weekly" | "monthly";
export type PatientAgeGroupKey = "0-12" | "13-17" | "18-59" | "60+" | "not_recorded";
export type PatientGenderFilterKey = "female" | "male" | "not_recorded";

export interface PatientInsightsData {
  range: PatientInsightsRange;
  granularity: PatientInsightsGranularity;
  range_start: string;
  range_end: string;
  new_patients: {
    series: { period_start: string; label: string; count: number }[];
    previous_period_count: number;
    total_in_range: number;
  };
  registration_source: {
    series: {
      period_start: string;
      label: string;
      walk_in: number;
      website: number;
      other: number;
    }[];
    totals: {
      walk_in: number;
      website: number;
      other: number;
      total: number;
    };
    percentages: {
      walk_in: number;
      website: number;
      other: number;
    };
  };
  age_distribution: { key: PatientAgeGroupKey; label: string; count: number }[];
  gender: {
    female: number;
    male: number;
    not_recorded: number;
    total: number;
  };
}

export interface PatientDetail extends Patient {
  emergency_contacts?: EmergencyContact[];
  medical_history?: MedicalHistory | null;
  dental_history?: DentalHistory | null;
  recent_visits?: VisitSummary[];
  active_visit?: VisitSummary | null;
  upcoming_appointments: Appointment[];
  latest_invoice?: {
    id: number;
    invoice_number: string;
    due_date: string;
    balance: number;
    status: InvoiceStatus;
  } | null;
  reported_online_insurance?: ReportedOnlineInsurance | null;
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
  is_walk_in?: boolean;
  visit_id?: number | null;
  visit_status?: VisitStatus | null;
  reason: string;
  notes: string | null;
  created_by: number;
  override_reason?: string | null;
  overridden_by?: number | null;
}

export type InvoiceStatus = "draft" | "issued" | "partially_paid" | "paid" | "abandoned" | "void";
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
  coverage_status?: CoverageStatus;
  insurer_amount?: number;
  patient_amount?: number;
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

export type ClaimSubmissionMethod = "email" | "portal" | "hand_delivery" | "other";
export type InsuranceRelationship = "self" | "spouse" | "child" | "parent" | "other";
export type InsuranceVerificationStatus = "unverified" | "verified" | "rejected";
export type InsurerRuleCoverage = "covered" | "excluded";

export interface InsuranceSummary {
  provider_name: string;
  verified: boolean;
}

export interface ReportedOnlineInsurance {
  booking_reference: string;
  provider_id: number;
  provider_name: string;
}

export interface PolicyEligibility {
  eligible: boolean;
  reason:
    | "inactive_policy"
    | "inactive_provider"
    | "member_number_missing"
    | "rejected"
    | "unverified"
    | "not_yet_valid"
    | "expired"
    | null;
  message: string | null;
}

export interface InsuranceProvider {
  id: number;
  name: string;
  contact: string;
  notes: string | null;
  is_active: boolean;
  covers_consultation?: boolean;
  default_copay_percent?: number;
  covers_medicines?: boolean;
  claim_submission_method?: ClaimSubmissionMethod | null;
  claim_email?: string | null;
  portal_url?: string | null;
  payment_terms_days?: number | null;
  claim_notes?: string | null;
  service_rules_count?: number | null;
}

export interface InsurerServiceRule {
  id: number;
  insurance_provider_id: number;
  service_id: number | null;
  service_code?: string | null;
  service_name?: string | null;
  category: string | null;
  coverage: InsurerRuleCoverage;
  notes: string | null;
}

export interface ResolvedServiceRule {
  insurance_provider_id: number;
  service_id: number;
  service_name: string;
  service_category: string;
  coverage: InsurerRuleCoverage;
  source: "service" | "category" | "default";
  rule_id: number | null;
  notes: string | null;
}

export interface PatientInsurance {
  id: number;
  patient_id: number;
  insurance_provider_id: number;
  provider_name: string;
  provider_is_active?: boolean;
  covers_consultation?: boolean;
  provider_default_copay_percent?: number;
  member_number: string;
  member_number_missing?: boolean;
  policy_number: string | null;
  coverage_notes: string | null;
  relationship_to_principal?: InsuranceRelationship;
  principal_name?: string | null;
  principal_member_number?: string | null;
  employer_name?: string | null;
  scheme_name?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  copay_percent_override?: number | null;
  verification_status?: InsuranceVerificationStatus;
  verified_by?: number | null;
  verified_by_name?: string | null;
  verified_at?: string | null;
  verification_note?: string | null;
  is_active: boolean;
  eligibility?: PolicyEligibility;
}

export type InvoiceType = "general" | "consultation" | "treatment";

export interface Invoice {
  id: number;
  invoice_number: string;
  patient_id: number;
  patient_name: string;
  patient_number: string;
  visit_id: number | null;
  invoice_type?: InvoiceType;
  issued_at: string;
  due_date: string;
  subtotal: number;
  discount_amount: number;
  discount_reason: string | null;
  insurance_amount: number;
  insurance_provider_name?: string | null;
  insurance_provider_id?: number | null;
  patient_insurance_id?: number | null;
  insurance_snapshot?: InvoiceInsuranceSnapshot | null;
  total: number;
  amount_paid: number;
  balance: number;
  status: InvoiceStatus;
  void_reason?: string | null;
  items: InvoiceItem[];
  payments: Payment[];
}

export interface ExpenseCategory {
  id: number;
  name: string;
}

export interface Expense {
  id: number;
  expense_category_id: number;
  category_name: string;
  description: string;
  amount: number;
  expense_date: string;
  payment_method: PaymentMethod;
  reference: string | null;
  recorded_by: number;
  recorded_by_name: string;
}

export interface SmsTemplate {
  id: number;
  name: string;
  event_type: "confirmation" | "reminder" | "payment_reminder" | "follow_up" | "manual";
  body: string;
  is_active: boolean;
}

export type SmsStatus = "queued" | "sent" | "delivered" | "failed";

export interface SmsMessage {
  id: number;
  patient_id: number | null;
  patient_name: string | null;
  phone: string;
  body: string;
  event_type: string;
  status: SmsStatus;
  error: string | null;
  sent_at: string | null;
  created_by_name: string;
}

export interface SmsAutomations {
  appointment_confirmation: boolean;
  appointment_reminder: boolean;
  payment_reminder: boolean;
  post_treatment_follow_up: boolean;
  reminder_hours_before: number;
}

export interface AuditLogEntry {
  id: number;
  user_id: number;
  user_name: string;
  action: "created" | "updated" | "deleted" | "login" | "voided";
  auditable_type: string;
  auditable_id: number;
  is_financial: boolean;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  created_at: string;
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
  invoice_due_days?: number;
  recall_months?: number;
  patient_adult_age?: number;
  insurance_declaration_text?: string;
  insurance_declaration_version?: number;
  invoice_footer: string;
  allow_receptionist_override?: boolean;
  booking_past_grace_minutes?: number;
  walk_in_cutoff_minutes?: number;
  lunch_break_enabled?: boolean;
  lunch_break_start?: string;
  lunch_break_end?: string;
  consultation_fee_required?: boolean;
  consultation_service_id?: number | null;
  consultation_fee_amount?: number;
  consultation_service_name?: string | null;
  consultation_service_code?: string | null;
}

export type ScheduleMode = "weekly" | "roster";
export type TimeOffType = "leave" | "sick" | "other";
export type DentistDutyStatus = "on_duty_now" | "lunch_break" | "later_today" | "off" | "on_leave";

export interface ShiftTemplate {
  id: number;
  name: string;
  start_time: string;
  end_time: string;
}

export interface DentistShiftItem {
  id?: number;
  weekday: number;
  start_time: string;
  end_time: string;
}

export interface DentistScheduleSummary {
  id: number;
  name: string;
  schedule_mode: ScheduleMode;
  weekly_shifts: DentistShiftItem[];
}

export interface RosterEntryItem {
  id: number;
  user_id: number;
  date: string;
  mode: "off" | "template" | "full_day" | "custom";
  shift_template_id: number | null;
  shift_template_name: string | null;
  is_full_day: boolean;
  custom_start_time: string | null;
  custom_end_time: string | null;
}

export interface DentistTimeOffItem {
  id: number;
  user_id: number;
  dentist_name: string;
  starts_at: string;
  ends_at: string;
  type: TimeOffType;
  note: string | null;
  created_by: number;
  created_by_name: string;
}

export interface AffectedAppointment {
  id: number;
  patient_name: string;
  dentist_name?: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  is_walk_in?: boolean;
  visit_id?: number | null;
  visit_status?: VisitStatus | null;
  reason: string;
  conflict_code: string | null;
  conflict_message: string | null;
}

export interface AvailabilityCheckResult {
  available: boolean;
  code:
    | "in_the_past"
    | "outside_opening_hours"
    | "outside_shift"
    | "on_time_off"
    | "during_lunch_break"
    | "overlap"
    | null;
  message: string | null;
  shifts: { start: string; end: string }[];
  can_override: boolean;
  clinic_now?: string;
}

export interface DentistOnDutyOption {
  id: number;
  name: string;
  schedule_mode: ScheduleMode;
  shifts: { start: string; end: string }[];
  available: boolean;
  busy: boolean;
}

export interface DentistOnDutyToday {
  dentist_id: number;
  dentist_name: string;
  schedule_mode: ScheduleMode;
  shifts: { start: string; end: string }[];
  shifts_label: string;
  status: DentistDutyStatus;
  time_off_note: string | null;
}

export interface CalendarOverlayDay {
  shifts: { start: string; end: string; label: string }[];
  time_off: { id: number; start: string; end: string; type: TimeOffType; note: string | null }[];
}

export interface CalendarOverlayDentist {
  dentist_id: number;
  dentist_name: string;
  schedule_mode: ScheduleMode;
  days: Record<string, CalendarOverlayDay>;
}
