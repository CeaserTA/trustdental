import * as React from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type {
  CoveragePreviewResult,
  InsuranceVisitFormSummary,
  User,
  VisitBillPayload,
  VisitQueueResponse,
} from "@/api/types";
import type { Role } from "@/lib/permissions";
import { ToastProvider } from "@/components/ui/toast";
import { VisitBillingPage } from "@/pages/visit-billing-page";
import { VisitQueueTab } from "@/components/appointments/visit-queue-tab";
import { BillingPage } from "@/pages/billing-page";
import {
  InsuranceVisitFormCard,
  MarkFormSignedModal,
} from "@/components/billing/insurance-visit-form-card";
import { RecordPaymentModal } from "@/components/billing/record-payment-modal";

const authState = {
  user: null as User | null,
};

const mocks = vi.hoisted(() => ({
  getVisitBill: vi.fn(),
  previewVisitBillCoverage: vi.fn(),
  issueVisitBill: vi.fn(),
  returnVisitToDoctor: vi.fn(),
  getVisitQueue: vi.fn(),
  previewConsultationCoverage: vi.fn(),
  clearConsultationByInsurance: vi.fn(),
  removeConsultationInsurance: vi.fn(),
  listPatientInsurances: vi.fn(),
  listVisitsNeedingReview: vi.fn(),
  getVisitsNeedsAttention: vi.fn(),
  getVisitInsuranceForm: vi.fn(),
  markInsuranceFormSigned: vi.fn(),
  voidInsuranceForm: vi.fn(),
  listUnsignedInsuranceForms: vi.fn(),
  listInvoices: vi.fn(),
  listInsuranceProviders: vi.fn(),
  listServices: vi.fn(),
  patientsList: vi.fn(),
}));

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({
    user: authState.user,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("@/api", () => ({
  billingApi: {
    listPatientInsurances: mocks.listPatientInsurances,
    getVisitInsuranceForm: mocks.getVisitInsuranceForm,
    markInsuranceFormSigned: mocks.markInsuranceFormSigned,
    voidInsuranceForm: mocks.voidInsuranceForm,
    listUnsignedInsuranceForms: mocks.listUnsignedInsuranceForms,
    listInvoices: mocks.listInvoices,
    listInsuranceProviders: mocks.listInsuranceProviders,
    recordPayment: vi.fn(),
    reversePayment: vi.fn(),
  },
  clinicalApi: {
    getVisitBill: mocks.getVisitBill,
    previewVisitBillCoverage: mocks.previewVisitBillCoverage,
    issueVisitBill: mocks.issueVisitBill,
    returnVisitToDoctor: mocks.returnVisitToDoctor,
    getVisitQueue: mocks.getVisitQueue,
    previewConsultationCoverage: mocks.previewConsultationCoverage,
    clearConsultationByInsurance: mocks.clearConsultationByInsurance,
    removeConsultationInsurance: mocks.removeConsultationInsurance,
    revertConsultationClearance: vi.fn(),
    listVisitsNeedingReview: mocks.listVisitsNeedingReview,
    getVisitsNeedsAttention: mocks.getVisitsNeedsAttention,
    listServices: mocks.listServices,
    listTreatmentPlans: vi.fn().mockResolvedValue({ data: [] }),
    startVisit: vi.fn(),
    leaveVisit: vi.fn(),
    undoCheckIn: vi.fn(),
    reassignVisit: vi.fn(),
    createWalkIn: vi.fn(),
    waiveConsultation: vi.fn(),
    requestConsultationWaiver: vi.fn(),
    resolveVisitReview: vi.fn(),
    handOverVisitMedicines: vi.fn(),
    markMedicineNotCollected: vi.fn(),
    releaseVisitMedicinesEarly: vi.fn(),
    closeVisitWithBalance: vi.fn(),
  },
  patientsApi: {
    list: mocks.patientsList,
  },
  settingsApi: {
    get: vi.fn().mockResolvedValue({ data: { invoice_due_days: 14, discount_approval_limit: 50000 } }),
  },
}));

beforeAll(() => {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
});

function makeUser(role: Role, id = 3, name = "Nakato Brenda"): User {
  return {
    id,
    name,
    email: `${role}@trustdental.ug`,
    phone: "+256772000001",
    role,
    is_active: true,
    last_login_at: null,
  };
}

function renderApp(ui: React.ReactElement, initialEntry = "/") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe("Insurance Coverage & Visit Form UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listVisitsNeedingReview.mockResolvedValue({ data: [], meta: { count: 0 } });
    mocks.getVisitsNeedsAttention.mockResolvedValue({
      data: { stale_open: [], needing_review: [], closed_with_balance: [], unsigned_forms: [], total_count: 0 },
    });
    mocks.patientsList.mockResolvedValue({ data: [] });
    mocks.listServices.mockResolvedValue({ data: [] });
    mocks.listInsuranceProviders.mockResolvedValue({ data: [] });
    mocks.listInvoices.mockResolvedValue({
      data: [],
      meta: { current_page: 1, per_page: 50, total: 0, last_page: 1 },
    });
  });

  it("renders VisitBillingPage Insurance card, per-line coverage split, and self-pay reason toggle", async () => {
    authState.user = makeUser("receptionist");
    const preview: CoveragePreviewResult = {
      mode: "computed",
      applied: true,
      patient_insurance_id: 11,
      insurance_provider_id: 1,
      provider_name: "UAP Old Mutual Uganda",
      member_number: "UAP-7721",
      copay_percent: 20,
      subtotal: 800000,
      insurer_total: 120000,
      patient_share_before_discount: 680000,
      discount_amount: 0,
      patient_total: 680000,
      lines: [
        {
          kind: "service",
          source_id: 1,
          description: "Composite Filling",
          quantity: 1,
          unit_price: 150000,
          line_total: 150000,
          coverage_status: "covered",
          insurer_amount: 120000,
          patient_amount: 30000,
        },
        {
          kind: "service",
          source_id: 2,
          description: "PFM Crown",
          quantity: 1,
          unit_price: 650000,
          line_total: 650000,
          coverage_status: "excluded",
          insurer_amount: 0,
          patient_amount: 650000,
        },
      ],
    };

    const bill: VisitBillPayload = {
      mode: "preview",
      visit: {
        id: 55,
        patient_id: 101,
        patient_name: "Grace Namukasa",
        patient_number: "TD-000101",
        dentist_id: 2,
        dentist_name: "Dr. Ruth",
        status: "ready_for_billing",
        source: "appointment",
        checked_in_at: "2027-03-10T09:00:00+03:00",
        sent_to_billing_at: "2027-03-10T10:00:00+03:00",
        billing_issued_at: null,
        billing_issued_by_name: null,
        completed_at: null,
        returned_to_doctor_count: 0,
        closed_with_balance: false,
        closed_with_balance_reason: null,
        medicine_released_early: false,
        medicine_released_early_by_name: null,
        medicine_released_early_reason: null,
        consultation_cleared_via: "payment",
        patient_insurance_id: 11,
        insurance_card_seen_at: "2027-03-10T09:02:00+03:00",
        insurance_card_seen_by_name: "Nakato Brenda",
        prescription_id: null,
      },
      preview_lines: [
        {
          kind: "service",
          source_id: 1,
          service_id: 4,
          treatment_plan_item_id: null,
          description: "Composite Filling",
          tooth_number: "36",
          quantity: 1,
          unit_price: 150000,
          line_total: 150000,
        },
        {
          kind: "service",
          source_id: 2,
          service_id: 7,
          treatment_plan_item_id: null,
          description: "PFM Crown",
          tooth_number: "21",
          quantity: 1,
          unit_price: 650000,
          line_total: 650000,
        },
      ],
      coverage_preview: preview,
      eligible_policies: [
        {
          id: 11,
          provider_id: 1,
          provider_name: "UAP Old Mutual Uganda",
          member_number: "UAP-7721",
          is_active: true,
          effective_copay_percent: 20,
          verification_status: "verified",
          eligibility: { eligible: true, reason: null, message: null },
        },
      ],
      selected_policy_id: 11,
      card_already_seen: true,
      consultation_invoice: null,
      treatment_invoice: null,
      combined: {
        consultation_subtotal: 0,
        consultation_total: 0,
        consultation_paid: 0,
        consultation_balance: 0,
        treatment_subtotal: 800000,
        treatment_discount: 0,
        treatment_insurance: 120000,
        treatment_total: 680000,
        treatment_paid: 0,
        treatment_balance: 680000,
        combined_total: 680000,
        combined_paid: 0,
        combined_balance: 680000,
      },
      patient_insurances: [
        {
          id: 11,
          provider_id: 1,
          provider_name: "UAP Old Mutual Uganda",
          member_number: "UAP-7721",
          is_active: true,
          effective_copay_percent: 20,
          verification_status: "verified",
          eligibility: { eligible: true, reason: null, message: null },
        },
      ],
      discount_approval_limit: 50000,
      invoice_due_days: 14,
      default_due_date: "2027-03-24",
      medicines: [],
      external_medicines_count: 0,
    };

    mocks.getVisitBill.mockResolvedValue({ data: bill });
    mocks.previewVisitBillCoverage.mockResolvedValue({ data: preview });

    renderApp(
      <Routes>
        <Route path="/visits/:visitId/billing" element={<VisitBillingPage />} />
      </Routes>,
      "/visits/55/billing"
    );

    await waitFor(() => {
      expect(screen.getByText("UAP Old Mutual Uganda")).toBeInTheDocument();
      expect(screen.getByText("Member #UAP-7721")).toBeInTheDocument();
      expect(screen.getByText("Verified")).toBeInTheDocument();
      expect(screen.getByText("Co-pay 20%")).toBeInTheDocument();
      expect(screen.getByText("Covered")).toBeInTheDocument();
      expect(screen.getByText("Excluded")).toBeInTheDocument();
      expect(screen.getByText("Insurer pays (claim)")).toBeInTheDocument();
    });

    // Receptionist does NOT see Admin manual override button
    expect(screen.queryByRole("button", { name: /Adjust insurer share/i })).not.toBeInTheDocument();

    // Switching Apply insurance OFF prompts for self-pay reason
    const toggle = screen.getByRole("switch", { name: /Apply insurance/i });
    fireEvent.click(toggle);
    expect(await screen.findByLabelText(/Reason for billing as self-pay/i)).toBeInTheDocument();
  });

  it("enforces card_seen and shows co-pay split in Queue Insured dialog + Form unsigned badge", async () => {
    authState.user = makeUser("receptionist");
    const queueRes: VisitQueueResponse = {
      data: [
        {
          id: 71,
          patient_id: 101,
          patient_name: "Grace Namukasa",
          patient_number: "TD-000101",
          appointment_id: 1,
          dentist_id: 2,
          dentist_name: "Dr. Ruth",
          status: "awaiting_consultation_fee",
          source: "appointment",
          visited_at: "2027-03-10T09:00:00+03:00",
          checked_in_at: "2027-03-10T09:00:00+03:00",
          started_at: null,
          sent_to_billing_at: null,
          completed_at: null,
          left_at: null,
          status_reason: null,
          checked_in_by: 3,
          waiting_minutes: 5,
          chief_complaint: "Check-up",
          diagnosis: null,
          treatment_notes: null,
          teeth_treated: null,
          follow_up_date: null,
          consultation_required: true,
          consultation_invoice_id: 600,
          consultation_invoice_number: "INV-000600",
          consultation_invoice_status: "issued",
          consultation_fee_amount: 50000,
          consultation_insurance_amount: 0,
          consultation_balance: 50000,
        },
        {
          id: 72,
          patient_id: 102,
          patient_name: "Moses Okello",
          patient_number: "TD-000102",
          appointment_id: 2,
          dentist_id: 2,
          dentist_name: "Dr. Ruth",
          status: "completed",
          source: "appointment",
          visited_at: "2027-03-10T08:00:00+03:00",
          checked_in_at: "2027-03-10T08:00:00+03:00",
          started_at: "2027-03-10T08:15:00+03:00",
          sent_to_billing_at: "2027-03-10T08:40:00+03:00",
          completed_at: "2027-03-10T08:50:00+03:00",
          left_at: null,
          status_reason: null,
          checked_in_by: 3,
          waiting_minutes: 15,
          chief_complaint: "Filling",
          diagnosis: null,
          treatment_notes: null,
          teeth_treated: null,
          follow_up_date: null,
          has_unsigned_insurance_form: true,
        },
      ],
      meta: {
        date: "2027-03-10",
        clinic_now: "2027-03-10T09:05:00+03:00",
        counts: { awaiting_consultation_fee: 1, completed: 1 },
        on_duty_dentists: [],
      },
    };
    mocks.getVisitQueue.mockResolvedValue(queueRes);
    mocks.listPatientInsurances.mockResolvedValue({
      data: [
        {
          id: 11,
          patient_id: 101,
          insurance_provider_id: 1,
          provider_name: "UAP Old Mutual Uganda",
          provider_is_active: true,
          covers_consultation: true,
          member_number: "UAP-7721",
          verification_status: "verified",
          is_active: true,
          eligibility: { eligible: true, reason: null, message: null },
        },
      ],
    });
    mocks.previewConsultationCoverage.mockResolvedValue({
      data: {
        mode: "computed",
        applied: true,
        copay_percent: 20,
        insurer_total: 40000,
        patient_total: 10000,
        consultation_covered: true,
        lines: [],
      },
    });

    renderApp(<VisitQueueTab />, "/appointments?view=queue");

    // Completed insured visit with unsigned form shows badge
    expect(await screen.findByText("Form unsigned")).toBeInTheDocument();

    // Open Insured dialog -> Confirm disabled until Card seen checked; split displayed
    fireEvent.click(screen.getByRole("button", { name: /^Insured$/i }));
    await waitFor(() => {
      expect(screen.getByText("UGX 40,000")).toBeInTheDocument();
      expect(screen.getByText("UGX 10,000")).toBeInTheDocument();
    });

    const confirmBtn = screen.getByRole("button", { name: /Confirm insurance coverage/i });
    expect(confirmBtn).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I have seen the patient's insurance card/i));
    expect(confirmBtn).not.toBeDisabled();
  });

  it("locks MarkFormSignedModal to Guardian for minors and shows adult choice for adults + bill-changed warning", async () => {
    authState.user = makeUser("receptionist");
    const minorSummary: InsuranceVisitFormSummary = {
      needed: true,
      insurer_total: 120000,
      form_status: "pending_signature",
      bill_changed_since_print: true,
      patient_age_on_visit: 11,
      patient_adult_age: 18,
      patient_is_minor: true,
      form: {
        id: 1,
        visit_id: 80,
        form_number: "IVF-000001",
        patient_insurance_id: 11,
        status: "pending_signature",
        generated_at: "2027-03-10T10:00:00+03:00",
        generated_by_name: "Nakato Brenda",
        signed_at: null,
        signer_type: null,
        guardian_name: null,
        guardian_relationship: null,
        guardian_phone: null,
        signature_received_by_name: null,
        has_scan: false,
        scan_mime: null,
        scan_size: null,
        void_reason: null,
        voided_at: null,
        declaration_version: 1,
        totals_hash: "abc",
      },
    };
    mocks.getVisitInsuranceForm.mockResolvedValue({ data: minorSummary });

    const r1 = renderApp(
      <InsuranceVisitFormCard visitId={80} patientName="Junior Kato" initialSummary={minorSummary} />
    );
    expect(
      screen.getByText(/The bill changed after this form was printed. Print it again/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Awaiting signature")).toBeInTheDocument();
    r1.unmount();

    // Minor sign modal locks to Guardian and requires guardian fields
    const r2 = renderApp(
      <MarkFormSignedModal
        open
        onOpenChange={vi.fn()}
        visitId={80}
        patientName="Junior Kato"
        formNumber="IVF-000001"
        patientIsMinor
        patientAdultAge={18}
      />
    );
    const minorDialog = screen.getByRole("dialog");
    expect(within(minorDialog).getByText(/under 18 years old/i)).toBeInTheDocument();
    expect(within(minorDialog).getByLabelText(/Guardian full name/i)).toBeInTheDocument();
    expect(within(minorDialog).getByLabelText(/Guardian phone/i)).toBeInTheDocument();
    expect(within(minorDialog).getByRole("button", { name: /Confirm signed/i })).toBeDisabled();
    r2.unmount();

    // Adult sign modal defaults to Patient (no guardian fields shown initially)
    renderApp(
      <MarkFormSignedModal
        open
        onOpenChange={vi.fn()}
        visitId={81}
        patientName="Grace Namukasa"
        formNumber="IVF-000002"
        patientIsMinor={false}
        patientAdultAge={18}
      />
    );
    const adultDialog = screen.getByRole("dialog");
    expect(within(adultDialog).queryByLabelText(/Guardian full name/i)).not.toBeInTheDocument();
    expect(within(adultDialog).getByRole("button", { name: /Confirm signed/i })).not.toBeDisabled();
  });

  it("renders BillingPage > Insurance > Unsigned forms sub-tab and excludes Insurance from RecordPaymentModal", async () => {
    authState.user = makeUser("accountant", 4, "Mugisha Ronald");
    mocks.listUnsignedInsuranceForms.mockResolvedValue({
      data: [
        {
          visit_id: 90,
          visit_date: "2027-03-08",
          visit_status: "completed",
          patient_id: 101,
          patient_name: "Grace Namukasa",
          patient_number: "TD-000101",
          dentist_name: "Dr. Ruth",
          insurance_provider_id: 1,
          insurance_provider_name: "UAP Old Mutual Uganda",
          member_number: "UAP-7721",
          insurer_amount: 120000,
          form_id: 5,
          form_number: "IVF-000005",
          form_status: "pending_signature",
          bill_changed_since_print: false,
          days_waiting: 2,
        },
      ],
      meta: { count: 1, status: "unsigned", total_insurer_amount: 120000 },
    });

    const r1 = renderApp(<BillingPage />, "/billing?tab=insurance");
    fireEvent.click(screen.getByRole("tab", { name: /Unsigned forms/i }));

    await waitFor(() => {
      expect(screen.getByText("Grace Namukasa")).toBeInTheDocument();
      expect(screen.getByText("UAP Old Mutual Uganda")).toBeInTheDocument();
      expect(screen.getByText("UGX 120,000")).toBeInTheDocument();
      expect(screen.getByText("IVF-000005")).toBeInTheDocument();
      expect(screen.getByText("2d")).toBeInTheDocument();
    });
    r1.unmount();

    // RecordPaymentModal must NOT offer "Insurance" payment method
    renderApp(
      <RecordPaymentModal
        open
        onOpenChange={vi.fn()}
        invoiceId={10}
        invoiceNumber="INV-000010"
        balance={50000}
      />
    );
    fireEvent.click(screen.getByLabelText(/Payment method/i));
    expect(screen.queryByRole("option", { name: /^Insurance$/i })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^Cash$/i })).toBeInTheDocument();
  });
});
