import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { User, VisitBillPayload, VisitQueueResponse, VisitSummary } from "@/api/types";
import type { Role } from "@/lib/permissions";
import { ToastProvider } from "@/components/ui/toast";
import { VisitQueueTab } from "@/components/appointments/visit-queue-tab";
import { VisitBillingPage } from "@/pages/visit-billing-page";

const authState = {
  user: null as User | null,
};

const mocks = vi.hoisted(() => ({
  getVisitQueue: vi.fn(),
  listVisitsNeedingReview: vi.fn(),
  getVisitsNeedsAttention: vi.fn(),
  getVisitBill: vi.fn(),
  issueVisitBill: vi.fn(),
  returnVisitToDoctor: vi.fn(),
  closeVisitWithBalance: vi.fn(),
  handOverVisitMedicines: vi.fn(),
  markMedicineNotCollected: vi.fn(),
  releaseVisitMedicinesEarly: vi.fn(),
  recordPayment: vi.fn(),
  listPatientInsurances: vi.fn(),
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
    listVisitsNeedingReview: mocks.listVisitsNeedingReview,
    getVisitsNeedsAttention: mocks.getVisitsNeedsAttention,
    getVisitBill: mocks.getVisitBill,
    previewVisitBillCoverage: vi.fn().mockResolvedValue({
      data: {
        mode: "self_pay",
        applied: false,
        patient_insurance_id: null,
        insurance_provider_id: null,
        provider_name: null,
        member_number: null,
        copay_percent: null,
        subtotal: 172500,
        insurer_total: 0,
        patient_share_before_discount: 172500,
        discount_amount: 0,
        patient_total: 172500,
        lines: [],
      },
    }),
    issueVisitBill: mocks.issueVisitBill,
    returnVisitToDoctor: mocks.returnVisitToDoctor,
    closeVisitWithBalance: mocks.closeVisitWithBalance,
    handOverVisitMedicines: mocks.handOverVisitMedicines,
    markMedicineNotCollected: mocks.markMedicineNotCollected,
    releaseVisitMedicinesEarly: mocks.releaseVisitMedicinesEarly,
  },
  billingApi: {
    recordPayment: mocks.recordPayment,
    listPatientInsurances: mocks.listPatientInsurances,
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

function makeVisit(overrides: Partial<VisitSummary>): VisitSummary {
  return {
    id: 10,
    patient_id: 101,
    patient_name: "Namukasa Grace",
    patient_number: "TD-000101",
    appointment_id: 50,
    dentist_id: 2,
    dentist_name: "Dr. Ruth",
    status: "ready_for_billing",
    source: "appointment",
    visited_at: "2026-12-23T09:00:00+03:00",
    checked_in_at: "2026-12-23T09:00:00+03:00",
    started_at: "2026-12-23T09:05:00+03:00",
    sent_to_billing_at: "2026-12-23T09:30:00+03:00",
    completed_at: null,
    left_at: null,
    status_reason: null,
    checked_in_by: 3,
    waiting_minutes: 5,
    chief_complaint: "Toothache",
    diagnosis: null,
    treatment_notes: null,
    teeth_treated: null,
    follow_up_date: null,
    ...overrides,
  };
}

function makeBill(overrides: Partial<VisitBillPayload> = {}): VisitBillPayload {
  return {
    mode: "preview",
    visit: {
      id: 42,
      patient_id: 101,
      patient_name: "Namukasa Grace",
      patient_number: "TD-000123",
      dentist_id: 2,
      dentist_name: "Dr. Ruth",
      status: "ready_for_billing",
      source: "appointment",
      checked_in_at: "2026-12-23T09:00:00+03:00",
      sent_to_billing_at: "2026-12-23T09:35:00+03:00",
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
      prescription_id: 700,
    },
    preview_lines: [
      {
        kind: "service",
        source_id: 1,
        service_id: 4,
        treatment_plan_item_id: null,
        description: "Composite filling",
        tooth_number: "36",
        quantity: 1,
        unit_price: 150000,
        line_total: 150000,
      },
      {
        kind: "medicine",
        source_id: 2,
        service_id: 10,
        treatment_plan_item_id: null,
        description: "Amoxicillin 500mg",
        tooth_number: null,
        quantity: 15,
        unit_price: 1500,
        line_total: 22500,
      },
    ],
    consultation_invoice: {
      id: 500,
      invoice_number: "INV-000500",
      invoice_type: "consultation",
      subtotal: 50000,
      discount_amount: 0,
      insurance_amount: 0,
      insurance_provider_name: null,
      total: 50000,
      amount_paid: 50000,
      balance: 0,
      status: "paid",
      cleared_via: "payment",
      payments: [],
    },
    treatment_invoice: null,
    combined: {
      consultation_subtotal: 50000,
      consultation_total: 50000,
      consultation_paid: 50000,
      consultation_balance: 0,
      treatment_subtotal: 172500,
      treatment_discount: 0,
      treatment_insurance: 0,
      treatment_total: 172500,
      treatment_paid: 0,
      treatment_balance: 172500,
      combined_total: 222500,
      combined_paid: 50000,
      combined_balance: 172500,
    },
    patient_insurances: [
      {
        id: 11,
        provider_id: 1,
        provider_name: "UAP Old Mutual Uganda",
        member_number: "UAP-7721",
        is_active: true,
      },
    ],
    discount_approval_limit: 50000,
    invoice_due_days: 14,
    default_due_date: "2027-01-06",
    medicines: [
      {
        id: 801,
        prescription_id: 700,
        service_id: 10,
        medicine_name: "Amoxicillin",
        strength: "500mg",
        unit: "capsule",
        dose: "1 capsule",
        frequency: "3 times a day",
        duration_days: 5,
        quantity: 15,
        instructions: "Take after meals",
        unit_price: 1500,
        line_total: 22500,
        collection_status: "pending",
        handed_over_at: null,
        handed_over_by_name: null,
        not_collected_reason: null,
        not_collected_by_name: null,
      },
    ],
    external_medicines_count: 1,
    ...overrides,
  };
}

function renderApp(ui: React.ReactElement, initialEntry = "/visits/42/billing") {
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

describe("VisitQueueTab billing & handover actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listVisitsNeedingReview.mockResolvedValue({ data: [], meta: { count: 0 } });
    mocks.getVisitsNeedsAttention.mockResolvedValue({
      data: { stale_open: [], needing_review: [], closed_with_balance: [], total_count: 0 },
    });
    mocks.listPatientInsurances.mockResolvedValue({ data: [] });
  });

  it("shows Review bill, Take payment + Print statement, Hand over medicine, and Completed print actions for Receptionist", async () => {
    authState.user = makeUser("receptionist", 3, "Nakato Brenda");
    const response: VisitQueueResponse = {
      data: [
        makeVisit({ id: 21, patient_name: "Patient Ready", status: "ready_for_billing" }),
        makeVisit({
          id: 22,
          patient_name: "Patient Paying",
          status: "awaiting_payment",
          treatment_invoice_id: 601,
          treatment_invoice_number: "INV-000601",
          treatment_balance: 150000,
        }),
        makeVisit({
          id: 23,
          patient_name: "Patient Medicine",
          status: "awaiting_medicine",
          pending_medicines_count: 2,
        }),
        makeVisit({
          id: 24,
          patient_name: "Patient Done",
          status: "completed",
          latest_receipt_payment_id: 901,
        }),
      ],
      meta: {
        date: "2026-12-23",
        clinic_now: "2026-12-23T10:00:00+03:00",
        counts: {
          ready_for_billing: 1,
          awaiting_payment: 1,
          awaiting_medicine: 1,
          completed: 1,
        },
        on_duty_dentists: [],
      },
    };
    mocks.getVisitQueue.mockResolvedValue(response);

    renderApp(<VisitQueueTab />, "/appointments?view=queue");

    const readyRow = (await screen.findByText("Patient Ready")).closest("tr")!;
    // Status pills present
    expect(screen.getByRole("button", { name: /Ready for billing/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Awaiting payment/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Collect medicine/i })).toBeInTheDocument();
    expect(within(readyRow).getByRole("link", { name: /Review bill/i })).toHaveAttribute(
      "href",
      "/visits/21/billing"
    );

    const payRow = screen.getByText("Patient Paying").closest("tr")!;
    expect(within(payRow).getByRole("button", { name: /Take payment/i })).toBeInTheDocument();
    expect(within(payRow).getByRole("link", { name: /Print statement/i })).toBeInTheDocument();

    const medRow = screen.getByText("Patient Medicine").closest("tr")!;
    expect(within(medRow).getByRole("link", { name: /Hand over medicine/i })).toHaveAttribute(
      "href",
      "/visits/23/billing#medicines"
    );

    const doneRow = screen.getByText("Patient Done").closest("tr")!;
    expect(within(doneRow).getByRole("link", { name: /Print statement/i })).toBeInTheDocument();
    expect(within(doneRow).getByRole("link", { name: /Print receipt/i })).toBeInTheDocument();
  });

  it("shows Admin Needs attention with stale open visits and closed-with-balance visits", async () => {
    authState.user = makeUser("admin", 1, "Clinic Admin");
    mocks.getVisitQueue.mockResolvedValue({
      data: [],
      meta: { date: "2026-12-23", clinic_now: "2026-12-23T10:00:00+03:00", counts: {}, on_duty_dentists: [] },
    });
    mocks.getVisitsNeedsAttention.mockResolvedValue({
      data: {
        stale_open: [
          {
            visit_id: 77,
            patient_id: 101,
            patient_name: "Stale Patient",
            patient_number: "TD-000101",
            dentist_name: "Dr. Ruth",
            status: "awaiting_payment",
            checked_in_at: "2026-12-21T09:00:00+03:00",
            treatment_invoice_id: 800,
            treatment_balance: 90000,
          },
        ],
        needing_review: [],
        closed_with_balance: [
          {
            visit_id: 88,
            patient_id: 102,
            patient_name: "Balance Patient",
            patient_number: "TD-000102",
            dentist_name: "Dr. Ruth",
            completed_at: "2026-12-22T15:00:00+03:00",
            invoice_id: 801,
            invoice_number: "INV-000801",
            balance: 45000,
            reason: "Agreed to pay next week",
          },
        ],
        total_count: 2,
      },
    });

    renderApp(<VisitQueueTab />, "/appointments?view=queue");

    expect(await screen.findByText(/Needs attention \(2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Stale Patient/)).toBeInTheDocument();
    expect(screen.getByText(/Balance Patient/)).toBeInTheDocument();
    expect(screen.getByText("UGX 45,000")).toBeInTheDocument();
  });
});

describe("VisitBillingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks Accountant and Dentist with You do not have access", async () => {
    authState.user = makeUser("accountant", 4, "Mugisha Ronald");
    const r1 = renderApp(
      <Routes>
        <Route path="/visits/:visitId/billing" element={<VisitBillingPage />} />
      </Routes>
    );
    expect(await screen.findByText("You do not have access")).toBeInTheDocument();
    r1.unmount();

    authState.user = makeUser("dentist", 2, "Dr. Ruth");
    const r2 = renderApp(
      <Routes>
        <Route path="/visits/:visitId/billing" element={<VisitBillingPage />} />
      </Routes>
    );
    expect(await screen.findByText("You do not have access")).toBeInTheDocument();
    r2.unmount();
  });

  it("renders preview bill, enforces Receptionist discount limit, and supports Return to doctor modal", async () => {
    authState.user = makeUser("receptionist", 3, "Nakato Brenda");
    mocks.getVisitBill.mockResolvedValue({ data: makeBill() });
    mocks.returnVisitToDoctor.mockResolvedValue({
      data: makeVisit({ id: 42, status: "with_doctor" }),
    });

    renderApp(
      <Routes>
        <Route path="/visits/:visitId/billing" element={<VisitBillingPage />} />
        <Route path="/appointments" element={<div>Queue Screen</div>} />
      </Routes>
    );

    expect(await screen.findByText("Visit #42 Billing")).toBeInTheDocument();
    expect(screen.getByText("Composite filling")).toBeInTheDocument();
    expect(screen.getByText("Amoxicillin 500mg")).toBeInTheDocument();
    expect(screen.getByText("Settled (UGX 0 due)")).toBeInTheDocument();

    // Discount above Receptionist limit (50,000) shows live warning and disables Issue bill
    const discountInput = screen.getByLabelText(/Discount \(UGX\)/i);
    fireEvent.change(discountInput, { target: { value: "70000" } });
    expect(
      await screen.findByText(/Discounts above UGX 50,000 require Admin or Accountant approval/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Issue bill" })).toBeDisabled();

    // Return to doctor requires reason
    fireEvent.click(screen.getByRole("button", { name: "Return to doctor" }));
    const dialog = await screen.findByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: "Return to doctor" });
    expect(confirmBtn).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText(/Reason/i), {
      target: { value: "Wrong tooth number recorded" },
    });
    expect(confirmBtn).not.toBeDisabled();
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mocks.returnVisitToDoctor).toHaveBeenCalledWith(42, "Wrong tooth number recorded");
    });
    expect(await screen.findByText("Queue Screen")).toBeInTheDocument();
  });

  it("blocks medicine handover before payment and lets Admin open Release medicines early and Close with balance", async () => {
    authState.user = makeUser("admin", 1, "Clinic Admin");
    const awaitingPayBill = makeBill({
      mode: "issued",
      visit: {
        ...makeBill().visit,
        status: "awaiting_payment",
        billing_issued_at: "2026-12-23T09:40:00+03:00",
      },
      treatment_invoice: {
        id: 610,
        invoice_number: "INV-000610",
        patient_id: 101,
        patient_name: "Namukasa Grace",
        patient_number: "TD-000123",
        visit_id: 42,
        invoice_type: "treatment",
        issued_at: "2026-12-23T09:40:00+03:00",
        due_date: "2027-01-06",
        subtotal: 172500,
        discount_amount: 0,
        discount_reason: null,
        insurance_amount: 0,
        insurance_provider_name: null,
        total: 172500,
        amount_paid: 0,
        balance: 172500,
        status: "issued",
        void_reason: null,
        items: [
          {
            id: 1,
            service_id: 4,
            treatment_plan_item_id: null,
            description: "Composite filling",
            tooth_number: "36",
            quantity: 1,
            unit_price: 150000,
            line_total: 150000,
          },
        ],
        payments: [],
      },
    });
    mocks.getVisitBill.mockResolvedValue({ data: awaitingPayBill });
    mocks.releaseVisitMedicinesEarly.mockResolvedValue({ data: makeVisit({ id: 42, status: "awaiting_payment" }) });

    renderApp(
      <Routes>
        <Route path="/visits/:visitId/billing" element={<VisitBillingPage />} />
      </Routes>
    );

    expect(await screen.findByText(/The bill has not been paid yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hand over" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Close with balance" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Release medicines early" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/i), {
      target: { value: "Approved corporate guarantee" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve early release" }));

    await waitFor(() => {
      expect(mocks.releaseVisitMedicinesEarly).toHaveBeenCalledWith(42, "Approved corporate guarantee");
    });
  });

  it("allows Hand over all and Not collected with reason when status is awaiting_medicine", async () => {
    authState.user = makeUser("receptionist", 3, "Nakato Brenda");
    const medBill = makeBill({
      mode: "issued",
      visit: { ...makeBill().visit, status: "awaiting_medicine" },
      combined: {
        ...makeBill().combined,
        treatment_paid: 172500,
        treatment_balance: 0,
        combined_paid: 222500,
        combined_balance: 0,
      },
    });
    mocks.getVisitBill.mockResolvedValue({ data: medBill });
    mocks.handOverVisitMedicines.mockResolvedValue({
      data: {
        visit: makeVisit({ id: 42, status: "completed" }),
        medicines: { visit_id: 42, visit_status: "completed", prescription_id: 700, released_early: false, released_early_by_name: null, released_early_reason: null, treatment_balance: 0, items: [] },
      },
    });
    mocks.markMedicineNotCollected.mockResolvedValue({
      data: {
        visit: makeVisit({ id: 42, status: "completed" }),
        medicines: { visit_id: 42, visit_status: "completed", prescription_id: 700, released_early: false, released_early_by_name: null, released_early_reason: null, treatment_balance: 0, items: [] },
      },
    });

    renderApp(
      <Routes>
        <Route path="/visits/:visitId/billing" element={<VisitBillingPage />} />
      </Routes>
    );

    const handOverAllBtn = await screen.findByRole("button", { name: /Hand over all \(1\)/i });
    fireEvent.click(handOverAllBtn);
    await waitFor(() => {
      expect(mocks.handOverVisitMedicines).toHaveBeenCalledWith(42, { all: true });
    });

    fireEvent.click(screen.getByRole("button", { name: "Not collected" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/i), {
      target: { value: "Patient already has Amoxicillin at home" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm not collected" }));
    await waitFor(() => {
      expect(mocks.markMedicineNotCollected).toHaveBeenCalledWith(
        801,
        "Patient already has Amoxicillin at home"
      );
    });
  });
});
