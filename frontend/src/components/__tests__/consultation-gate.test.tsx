import * as React from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { User, VisitQueueResponse, VisitSummary } from "@/api/types";
import type { Role } from "@/lib/permissions";
import { ToastProvider } from "@/components/ui/toast";
import { VisitQueueTab } from "@/components/appointments/visit-queue-tab";
import { PendingWaiverAlertBar } from "@/components/dashboard/pending-waiver-alert-bar";

const authState = {
  user: null as User | null,
};

const mocks = vi.hoisted(() => ({
  getVisitQueue: vi.fn(),
  createWalkIn: vi.fn(),
  startVisit: vi.fn(),
  leaveVisit: vi.fn(),
  undoCheckIn: vi.fn(),
  reassignVisit: vi.fn(),
  clearConsultationByInsurance: vi.fn(),
  waiveConsultation: vi.fn(),
  requestConsultationWaiver: vi.fn(),
  listVisitsNeedingReview: vi.fn(),
  getVisitsNeedsAttention: vi.fn(),
  resolveVisitReview: vi.fn(),
  listWaiverRequests: vi.fn(),
  approveWaiverRequest: vi.fn(),
  rejectWaiverRequest: vi.fn(),
  listPatientInsurances: vi.fn(),
  recordPayment: vi.fn(),
  reversePayment: vi.fn(),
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
  clinicalApi: {
    getVisitQueue: mocks.getVisitQueue,
    createWalkIn: mocks.createWalkIn,
    startVisit: mocks.startVisit,
    leaveVisit: mocks.leaveVisit,
    undoCheckIn: mocks.undoCheckIn,
    reassignVisit: mocks.reassignVisit,
    clearConsultationByInsurance: mocks.clearConsultationByInsurance,
    previewConsultationCoverage: vi.fn().mockResolvedValue({
      data: {
        mode: "computed",
        applied: true,
        insurer_total: 50000,
        patient_total: 0,
        copay_percent: 0,
        consultation_covered: true,
        lines: [],
      },
    }),
    removeConsultationInsurance: vi.fn(),
    waiveConsultation: mocks.waiveConsultation,
    requestConsultationWaiver: mocks.requestConsultationWaiver,
    listVisitsNeedingReview: mocks.listVisitsNeedingReview,
    getVisitsNeedsAttention: mocks.getVisitsNeedsAttention,
    resolveVisitReview: mocks.resolveVisitReview,
    listWaiverRequests: mocks.listWaiverRequests,
    approveWaiverRequest: mocks.approveWaiverRequest,
    rejectWaiverRequest: mocks.rejectWaiverRequest,
  },
  billingApi: {
    listPatientInsurances: mocks.listPatientInsurances,
    recordPayment: mocks.recordPayment,
    reversePayment: mocks.reversePayment,
  },
  patientsApi: {
    list: mocks.patientsList,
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

function makeUser(role: Role, id = 3, name = "Test Staff"): User {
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

function makeAwaitingFeeVisit(overrides: Partial<VisitSummary> = {}): VisitSummary {
  return {
    id: 40,
    patient_id: 101,
    patient_name: "Namukasa Grace",
    patient_number: "TD-000101",
    appointment_id: 80,
    dentist_id: 2,
    dentist_name: "Dr. Ruth",
    status: "awaiting_consultation_fee",
    source: "appointment",
    visited_at: "2026-12-23T09:00:00+03:00",
    checked_in_at: "2026-12-23T09:00:00+03:00",
    started_at: null,
    sent_to_billing_at: null,
    completed_at: null,
    left_at: null,
    status_reason: null,
    checked_in_by: 3,
    waiting_minutes: 8,
    chief_complaint: "Toothache",
    diagnosis: null,
    treatment_notes: null,
    teeth_treated: null,
    follow_up_date: null,
    consultation_required: true,
    consultation_invoice_id: 501,
    consultation_invoice_number: "INV-000501",
    consultation_invoice_status: "issued",
    consultation_fee_amount: 50000,
    consultation_amount_paid: 0,
    consultation_balance: 50000,
    consultation_cleared_via: null,
    consultation_cleared_at: null,
    pending_waiver_request: null,
    ...overrides,
  };
}

function makeQueueResponse(visits: VisitSummary[]): VisitQueueResponse {
  return {
    data: visits,
    meta: {
      date: "2026-12-23",
      clinic_now: "2026-12-23T09:08:00+03:00",
      counts: {
        awaiting_consultation_fee: visits.filter((v) => v.status === "awaiting_consultation_fee").length,
        waiting_for_doctor: visits.filter((v) => v.status === "waiting_for_doctor").length,
        with_doctor: visits.filter((v) => v.status === "with_doctor").length,
      },
      on_duty_dentists: [{ id: 2, name: "Dr. Ruth", waiting_count: 1, walk_in_allowed: true }],
      needs_review_count: 0,
      pending_waiver_count: 0,
    },
  };
}

function renderWithProviders(ui: React.ReactElement, initialEntry = "/appointments?view=queue") {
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

describe("Consultation fee gate UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listVisitsNeedingReview.mockResolvedValue({ data: [], meta: { count: 0 } });
    mocks.getVisitsNeedsAttention.mockResolvedValue({
      data: { stale_open: [], needing_review: [], closed_with_balance: [], total_count: 0 },
    });
    mocks.listPatientInsurances.mockResolvedValue({ data: [] });
    mocks.patientsList.mockResolvedValue({ data: [] });
  });

  it("shows Receptionist queue actions (Take payment, Insured, Request emergency waiver, More) and completes payment dialog with receipt step", async () => {
    authState.user = makeUser("receptionist", 3, "Nakato Brenda");
    const visit = makeAwaitingFeeVisit();
    mocks.getVisitQueue.mockResolvedValue(makeQueueResponse([visit]));
    mocks.recordPayment.mockResolvedValue({
      data: {
        invoice: {
          id: 501,
          invoice_number: "INV-000501",
          patient_name: "Namukasa Grace",
          balance: 0,
          status: "paid",
        },
        payment: {
          id: 900,
          receipt_number: "RCP-000900",
          amount: 50000,
          method: "cash",
        },
      },
    });

    renderWithProviders(<VisitQueueTab />);

    const row = (await screen.findByText("Namukasa Grace")).closest("tr")!;
    expect(within(row).getByText("Awaiting fee")).toBeInTheDocument();
    expect(within(row).getByText("UGX 50,000 due")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: /Take payment/i })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: /Insured/i })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: /Request emergency waiver/i })).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /^Waive$/i })).not.toBeInTheDocument();

    // Open payment dialog -> prefilled with 50,000 -> save -> shows receipt step
    fireEvent.click(within(row).getByRole("button", { name: /Take payment/i }));
    expect(await screen.findByText(/Record payment/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Save payment/i }));

    await waitFor(() => {
      expect(mocks.recordPayment).toHaveBeenCalledWith(501, {
        amount: 50000,
        method: "cash",
        reference: null,
      });
    });
    expect(await screen.findByText(/Receipt RCP-000900 · UGX 50,000/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Print receipt/i })).toBeInTheDocument();
  });

  it("shows empty message in Insured dialog when no qualifying insurance exists, and clears when one qualifies", async () => {
    authState.user = makeUser("receptionist", 3, "Nakato Brenda");
    const visit = makeAwaitingFeeVisit();
    mocks.getVisitQueue.mockResolvedValue(makeQueueResponse([visit]));

    // First: non-covering insurance -> empty message
    mocks.listPatientInsurances.mockResolvedValueOnce({
      data: [
        {
          id: 7,
          patient_id: 101,
          insurance_provider_id: 2,
          provider_name: "AAR Health Services",
          provider_is_active: true,
          covers_consultation: false,
          member_number: "AAR-11",
          policy_number: null,
          coverage_notes: null,
          is_active: true,
        },
      ],
    });

    renderWithProviders(<VisitQueueTab />);
    const row = (await screen.findByText("Namukasa Grace")).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: /Insured/i }));
    expect(
      await screen.findByText(/No verified, eligible insurance policy on file covers consultation fees/i)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Cancel/i }));

    // Second: qualifying verified active insurance -> confirm clears consultation
    mocks.listPatientInsurances.mockResolvedValueOnce({
      data: [
        {
          id: 8,
          patient_id: 101,
          insurance_provider_id: 1,
          provider_name: "UAP Old Mutual Uganda",
          provider_is_active: true,
          covers_consultation: true,
          member_number: "UAP-99",
          policy_number: null,
          coverage_notes: null,
          verification_status: "verified",
          is_active: true,
          eligibility: { eligible: true, reason: null, message: null },
        },
      ],
    });
    mocks.clearConsultationByInsurance.mockResolvedValue({
      data: { ...visit, status: "waiting_for_doctor", consultation_cleared_via: "insurance" },
    });

    fireEvent.click(within(row).getByRole("button", { name: /Insured/i }));
    const cardCheckbox = await screen.findByLabelText(/I have seen the patient's insurance card/i);
    fireEvent.click(cardCheckbox);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Confirm insurance coverage/i })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirm insurance coverage/i }));
    await waitFor(() => {
      expect(mocks.clearConsultationByInsurance).toHaveBeenCalledWith(40, 8, true);
    });
  });

  it("renders Dentist awaiting-fee row greyed with Awaiting payment, no Start button, and Request emergency waiver", async () => {
    authState.user = makeUser("dentist", 2, "Dr. Ruth");
    const visit = makeAwaitingFeeVisit();
    mocks.getVisitQueue.mockResolvedValue(makeQueueResponse([visit]));

    renderWithProviders(<VisitQueueTab />);

    const row = (await screen.findByText("Namukasa Grace")).closest("tr")!;
    expect(row.className).toContain("opacity-70");
    expect(within(row).getByText("Awaiting payment")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /Start/i })).not.toBeInTheDocument();
    expect(within(row).getByRole("button", { name: /Request emergency waiver/i })).toBeInTheDocument();
  });

  it("shows Admin Waive button and Needs review section in the queue tab", async () => {
    authState.user = makeUser("admin", 1, "Kigozi David");
    const visit = makeAwaitingFeeVisit();
    mocks.getVisitQueue.mockResolvedValue(makeQueueResponse([visit]));
    mocks.listVisitsNeedingReview.mockResolvedValue({
      data: [
        {
          visit_id: 77,
          patient_id: 102,
          patient_name: "Okello Moses",
          patient_number: "TD-000102",
          dentist_name: "Dr. Ruth",
          date: "2026-12-23T08:30:00+03:00",
          invoice_id: 601,
          invoice_number: "INV-000601",
          amount_paid: 50000,
          payment_id: 901,
          receipt_number: "RCP-000901",
          review_note: "Patient left before being seen after paying UGX 50,000 on RCP-000901.",
        },
      ],
      meta: { count: 1 },
    });

    renderWithProviders(<VisitQueueTab />);

    const row = (await screen.findByText("Namukasa Grace")).closest("tr")!;
    expect(within(row).getByRole("button", { name: /^Waive$/i })).toBeInTheDocument();
    expect(await screen.findByText(/Needs review \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText("Okello Moses")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reverse payment/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Resolve/i })).toBeInTheDocument();
  });

  it("renders Admin PendingWaiverAlertBar with Approve and Reject (requiring note)", async () => {
    authState.user = makeUser("admin", 1, "Kigozi David");
    mocks.listWaiverRequests.mockResolvedValue({
      data: [
        {
          id: 12,
          visit_id: 40,
          patient_id: 101,
          patient_name: "Namukasa Grace",
          patient_number: "TD-000101",
          dentist_name: "Dr. Ruth",
          consultation_fee_amount: 50000,
          consultation_invoice_number: "INV-000501",
          requested_by: 3,
          requested_by_name: "Nakato Brenda",
          reason: "Severe bleeding emergency",
          status: "pending",
          decided_by: null,
          decided_by_name: null,
          decided_at: null,
          decision_note: null,
          created_at: "2026-12-23T09:10:00+03:00",
        },
      ],
      meta: { count: 1, pending_count: 1 },
    });
    mocks.approveWaiverRequest.mockResolvedValue({
      data: {
        waiver_request: { id: 12, status: "approved" },
        visit: { id: 40, patient_name: "Namukasa Grace", status: "waiting_for_doctor" },
      },
    });
    mocks.rejectWaiverRequest.mockResolvedValue({
      data: { id: 12, status: "rejected" },
    });

    renderWithProviders(<PendingWaiverAlertBar />);

    expect(await screen.findByText(/1 emergency waiver request/i)).toBeInTheDocument();
    expect(screen.getByText(/Namukasa Grace/i)).toBeInTheDocument();
    expect(screen.getByText(/Severe bleeding emergency/i)).toBeInTheDocument();
    expect(screen.getByText(/Nakato Brenda/i)).toBeInTheDocument();

    // Test Reject requires note
    fireEvent.click(screen.getByRole("button", { name: /Reject/i }));
    const confirmRejectBtn = await screen.findByRole("button", { name: /Reject request/i });
    expect(confirmRejectBtn).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Reason for rejecting/i), {
      target: { value: "Ask patient to pay deposit" },
    });
    expect(confirmRejectBtn).not.toBeDisabled();
    fireEvent.click(confirmRejectBtn);
    await waitFor(() => {
      expect(mocks.rejectWaiverRequest).toHaveBeenCalledWith(12, "Ask patient to pay deposit");
    });

    // Test Approve
    fireEvent.click(screen.getByRole("button", { name: /Approve/i }));
    await waitFor(() => {
      expect(mocks.approveWaiverRequest).toHaveBeenCalledWith(12);
    });
  });
});
