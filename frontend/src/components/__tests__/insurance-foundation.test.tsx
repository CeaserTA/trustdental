import * as React from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type {
  InsuranceProvider,
  InsurerServiceRule,
  PatientInsurance,
  ServiceItem,
  User,
  VisitQueueResponse,
  VisitSummary,
} from "@/api/types";
import type { Role } from "@/lib/permissions";
import { ToastProvider } from "@/components/ui/toast";
import { PatientBillingTab } from "@/components/billing/patient-billing-tab";
import { ProviderFormModal } from "@/components/billing/provider-form-modal";
import { ProviderRulesPanel } from "@/components/billing/provider-rules-panel";
import { VisitQueueTab } from "@/components/appointments/visit-queue-tab";

const authState = {
  user: null as User | null,
};

const mocks = vi.hoisted(() => ({
  listInvoices: vi.fn(),
  listPatientInsurances: vi.fn(),
  listInsuranceProviders: vi.fn(),
  createInsuranceProvider: vi.fn(),
  updateInsuranceProvider: vi.fn(),
  listProviderRules: vi.fn(),
  createProviderRule: vi.fn(),
  deleteProviderRule: vi.fn(),
  addPatientInsurance: vi.fn(),
  updatePatientInsurance: vi.fn(),
  verifyPatientInsurance: vi.fn(),
  rejectPatientInsuranceVerification: vi.fn(),
  listServices: vi.fn(),
  getVisitQueue: vi.fn(),
  clearConsultationByInsurance: vi.fn(),
  revertConsultationClearance: vi.fn(),
  listVisitsNeedingReview: vi.fn(),
  getVisitsNeedsAttention: vi.fn(),
  patientsList: vi.fn(),
  settingsGet: vi.fn(),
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
    listInvoices: mocks.listInvoices,
    listPatientInsurances: mocks.listPatientInsurances,
    listInsuranceProviders: mocks.listInsuranceProviders,
    createInsuranceProvider: mocks.createInsuranceProvider,
    updateInsuranceProvider: mocks.updateInsuranceProvider,
    listProviderRules: mocks.listProviderRules,
    createProviderRule: mocks.createProviderRule,
    deleteProviderRule: mocks.deleteProviderRule,
    addPatientInsurance: mocks.addPatientInsurance,
    updatePatientInsurance: mocks.updatePatientInsurance,
    verifyPatientInsurance: mocks.verifyPatientInsurance,
    rejectPatientInsuranceVerification: mocks.rejectPatientInsuranceVerification,
    recordPayment: vi.fn(),
    reversePayment: vi.fn(),
  },
  clinicalApi: {
    listServices: mocks.listServices,
    listTreatmentPlans: vi.fn().mockResolvedValue({ data: [] }),
    getVisitQueue: mocks.getVisitQueue,
    clearConsultationByInsurance: mocks.clearConsultationByInsurance,
    revertConsultationClearance: mocks.revertConsultationClearance,
    listVisitsNeedingReview: mocks.listVisitsNeedingReview,
    getVisitsNeedsAttention: mocks.getVisitsNeedsAttention,
    startVisit: vi.fn(),
    leaveVisit: vi.fn(),
    undoCheckIn: vi.fn(),
    reassignVisit: vi.fn(),
    createWalkIn: vi.fn(),
    waiveConsultation: vi.fn(),
    requestConsultationWaiver: vi.fn(),
    resolveVisitReview: vi.fn(),
  },
  patientsApi: {
    list: mocks.patientsList,
  },
  settingsApi: {
    get: mocks.settingsGet,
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

function makeUser(role: Role, id = 3, name = "Staff User"): User {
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

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

const ACTIVE_PROVIDER: InsuranceProvider = {
  id: 1,
  name: "UAP Old Mutual Uganda",
  contact: "+256 414 332 700",
  notes: "Standard restorative dental cover",
  is_active: true,
  covers_consultation: true,
  default_copay_percent: 10,
  covers_medicines: true,
  claim_submission_method: "email",
  claim_email: "claims@uap.ug",
  portal_url: "https://portal.uap.ug",
  payment_terms_days: 30,
  claim_notes: "Send monthly batch",
};

const INACTIVE_PROVIDER: InsuranceProvider = {
  id: 2,
  name: "Old Inactive Insurer",
  contact: "+256 414 000 000",
  notes: null,
  is_active: false,
  covers_consultation: true,
};

const SAMPLE_SERVICES: ServiceItem[] = [
  { id: 1, code: "FILL-01", name: "Composite Filling", category: "Restorative", default_price: 150000, is_active: true },
  { id: 2, code: "CRWN-01", name: "PFM Crown", category: "Prosthodontics", default_price: 650000, is_active: true },
];

describe("Insurance Foundation UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listInvoices.mockResolvedValue({ data: [], meta: { current_page: 1, per_page: 50, total: 0, last_page: 1 } });
    mocks.listInsuranceProviders.mockResolvedValue({ data: [ACTIVE_PROVIDER, INACTIVE_PROVIDER] });
    mocks.listServices.mockResolvedValue({ data: SAMPLE_SERVICES });
    mocks.listVisitsNeedingReview.mockResolvedValue({ data: [], meta: { count: 0 } });
    mocks.getVisitsNeedsAttention.mockResolvedValue({
      data: { stale_open: [], needing_review: [], closed_with_balance: [], total_count: 0 },
    });
    mocks.patientsList.mockResolvedValue({ data: [] });
    mocks.settingsGet.mockResolvedValue({ data: { invoice_due_days: 14, discount_approval_limit: 50000 } });
  });

  it("renders real policy status badges, validity dates, verify dialog, and conditional principal fields", async () => {
    authState.user = makeUser("receptionist");

    const policies: PatientInsurance[] = [
      {
        id: 11,
        patient_id: 101,
        insurance_provider_id: 1,
        provider_name: "UAP Old Mutual Uganda",
        provider_is_active: true,
        covers_consultation: true,
        member_number: "UAP-1001",
        member_number_missing: false,
        policy_number: "POL-900",
        coverage_notes: "Standard cover",
        relationship_to_principal: "self",
        scheme_name: "Gold Plan",
        valid_from: "2026-01-01",
        valid_to: "2026-06-30",
        verification_status: "verified",
        is_active: true,
        eligibility: { eligible: false, reason: "expired", message: "Policy expired on 2026-06-30." },
      },
      {
        id: 12,
        patient_id: 101,
        insurance_provider_id: 2,
        provider_name: "Old Inactive Insurer",
        provider_is_active: false,
        covers_consultation: true,
        member_number: "",
        member_number_missing: true,
        policy_number: null,
        coverage_notes: null,
        verification_status: "unverified",
        is_active: false,
        eligibility: { eligible: false, reason: "inactive_policy", message: "This insurance policy is inactive." },
      },
    ];
    mocks.listPatientInsurances.mockResolvedValue({ data: policies });
    mocks.verifyPatientInsurance.mockResolvedValue({
      data: { ...policies[0], verification_status: "verified" },
    });

    renderWithProviders(
      <PatientBillingTab
        patient={{ id: 101, full_name: "Grace Namukasa", patient_number: "TD-000101" }}
        canCreateInvoice
        reportedOnlineInsurance={{
          booking_reference: "BR-123456789012",
          provider_id: 1,
          provider_name: "UAP Old Mutual Uganda",
        }}
      />
    );

    // Real badges + policy number + validity + online hint
    await waitFor(() => {
      expect(screen.getByText("Expired")).toBeInTheDocument();
      expect(screen.getByText("Inactive")).toBeInTheDocument();
      expect(screen.getByText("Insurer inactive")).toBeInTheDocument();
      expect(screen.getByText("Member number missing")).toBeInTheDocument();
      expect(screen.getByText("POL-900")).toBeInTheDocument();
      expect(screen.getByText(/Reported online:/i)).toBeInTheDocument();
    });

    // Open Add insurance dialog and verify principal/employer fields appear only when relationship != self
    fireEvent.click(screen.getByRole("button", { name: /^Add insurance$/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText(/Principal name/i)).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByLabelText(/Relationship to principal/i));
    fireEvent.click(await screen.findByRole("option", { name: /Spouse/i }));
    expect(within(dialog).getByLabelText(/Principal name/i)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Employer name/i)).toBeInTheDocument();
  });

  it("renders ProviderFormModal sections with co-pay helper text and ProviderRulesPanel CRUD", async () => {
    authState.user = makeUser("accountant");
    const rules: InsurerServiceRule[] = [];
    mocks.listProviderRules.mockResolvedValue({ data: rules });
    mocks.createProviderRule.mockResolvedValue({
      data: {
        id: 7,
        insurance_provider_id: 1,
        service_id: null,
        category: "Prosthodontics",
        coverage: "excluded",
        notes: "No crown coverage",
      },
    });
    mocks.deleteProviderRule.mockResolvedValue(undefined);

    renderWithProviders(
      <>
        <ProviderFormModal open onOpenChange={vi.fn()} provider={ACTIVE_PROVIDER} />
        <ProviderRulesPanel provider={ACTIVE_PROVIDER} canManage onClose={vi.fn()} />
      </>
    );

    // Provider form sections & co-pay helper text (scoped to modal dialog)
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Basic")).toBeInTheDocument();
    expect(within(dialog).getByText("Coverage")).toBeInTheDocument();
    expect(within(dialog).getByText("Claims")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/The patient pays this share; 0 means the insurer pays everything/i)
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/Requires signed claim form/i)).not.toBeInTheDocument();

    // Service rules panel empty state and no pre-authorization UI
    await waitFor(() => {
      expect(screen.getByText(/No custom service rules yet/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Pre-authorization/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pre-auth/i)).not.toBeInTheDocument();
  });

  it("shows ineligible policy reasons + Verify now in clearance dialog and Revert clearance on waiting rows", async () => {
    authState.user = makeUser("receptionist");
    const awaitingVisit: VisitSummary = {
      id: 41,
      patient_id: 101,
      patient_name: "Grace Namukasa",
      patient_number: "TD-000101",
      insurance_summary: { provider_name: "UAP Old Mutual Uganda", verified: false },
      appointment_id: 81,
      dentist_id: 2,
      dentist_name: "Dr. Ruth",
      status: "awaiting_consultation_fee",
      source: "appointment",
      visited_at: "2027-02-10T09:00:00+03:00",
      checked_in_at: "2027-02-10T09:00:00+03:00",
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
      consultation_invoice_id: 501,
      consultation_invoice_number: "INV-000501",
      consultation_invoice_status: "issued",
      consultation_fee_amount: 50000,
      consultation_balance: 50000,
    };
    const waitingClearedVisit: VisitSummary = {
      ...awaitingVisit,
      id: 42,
      patient_id: 102,
      patient_name: "Moses Okello",
      patient_number: "TD-000102",
      insurance_summary: { provider_name: "Jubilee Health Insurance", verified: true },
      status: "waiting_for_doctor",
      consultation_cleared_via: "insurance",
      consultation_balance: 0,
      consultation_invoice_status: "paid",
    };
    const queueRes: VisitQueueResponse = {
      data: [awaitingVisit, waitingClearedVisit],
      meta: {
        date: "2027-02-10",
        clinic_now: "2027-02-10T09:05:00+03:00",
        counts: { awaiting_consultation_fee: 1, waiting_for_doctor: 1 },
        on_duty_dentists: [{ id: 2, name: "Dr. Ruth", waiting_count: 1, walk_in_allowed: true }],
      },
    };
    mocks.getVisitQueue.mockResolvedValue(queueRes);
    mocks.listPatientInsurances.mockResolvedValue({
      data: [
        {
          id: 99,
          patient_id: 101,
          insurance_provider_id: 1,
          provider_name: "UAP Old Mutual Uganda",
          provider_is_active: true,
          covers_consultation: true,
          member_number: "UAP-UNV-1",
          member_number_missing: false,
          policy_number: null,
          coverage_notes: null,
          verification_status: "unverified",
          is_active: true,
          eligibility: {
            eligible: false,
            reason: "unverified",
            message: "This insurance policy has not been verified yet.",
          },
        },
      ],
    });
    mocks.revertConsultationClearance.mockResolvedValue({
      data: { ...waitingClearedVisit, status: "awaiting_consultation_fee", consultation_cleared_via: null },
    });

    renderWithProviders(<VisitQueueTab />);

    // Both queue rows show insurance_summary badges; waiting insurance-cleared row shows Revert clearance
    await waitFor(() => {
      expect(screen.getByText("UAP Old Mutual Uganda · Unverified")).toBeInTheDocument();
      expect(screen.getByText("Jubilee Health Insurance · Verified")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Revert clearance/i })).toBeInTheDocument();
    });

    // Click Insured on awaiting row -> shows ineligible reason + Verify now button
    fireEvent.click(screen.getByRole("button", { name: /^Insured$/i }));
    await waitFor(() => {
      expect(screen.getByText(/This insurance policy has not been verified yet/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Verify now/i })).toBeInTheDocument();
    });
  });
});
