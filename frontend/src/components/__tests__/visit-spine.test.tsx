import * as React from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { User, VisitQueueResponse, VisitSummary } from "@/api/types";
import type { Role } from "@/lib/permissions";
import { ToastProvider } from "@/components/ui/toast";
import { VisitQueueTab } from "@/components/appointments/visit-queue-tab";
import { RecordVisitPage } from "@/pages/record-visit-page";

const authState = {
  user: null as User | null,
};

const mocks = vi.hoisted(() => ({
  getVisitQueue: vi.fn(),
  createWalkIn: vi.fn(),
  startVisit: vi.fn(),
  sendVisitToBilling: vi.fn(),
  leaveVisit: vi.fn(),
  undoCheckIn: vi.fn(),
  reassignVisit: vi.fn(),
  getVisit: vi.fn(),
  updateVisit: vi.fn(),
  createVisit: vi.fn(),
  listServices: vi.fn(),
  listTreatmentPlans: vi.fn(),
  updatePrescriptionNotes: vi.fn(),
  patientsList: vi.fn(),
  patientsGet: vi.fn(),
  listVisitsNeedingReview: vi.fn(),
  getVisitsNeedsAttention: vi.fn(),
  listPatientInsurances: vi.fn(),
  recordPayment: vi.fn(),
  reversePayment: vi.fn(),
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
    sendVisitToBilling: mocks.sendVisitToBilling,
    leaveVisit: mocks.leaveVisit,
    undoCheckIn: mocks.undoCheckIn,
    reassignVisit: mocks.reassignVisit,
    getVisit: mocks.getVisit,
    updateVisit: mocks.updateVisit,
    createVisit: mocks.createVisit,
    listServices: mocks.listServices,
    listTreatmentPlans: mocks.listTreatmentPlans,
    updatePrescriptionNotes: mocks.updatePrescriptionNotes,
    listVisitsNeedingReview: mocks.listVisitsNeedingReview,
    getVisitsNeedsAttention: mocks.getVisitsNeedsAttention,
  },
  billingApi: {
    listPatientInsurances: mocks.listPatientInsurances,
    recordPayment: mocks.recordPayment,
    reversePayment: mocks.reversePayment,
  },
  patientsApi: {
    list: mocks.patientsList,
    get: mocks.patientsGet,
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

function makeUser(role: Role, id = 2, name = "Test Staff"): User {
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
    status: "waiting_for_doctor",
    source: "appointment",
    visited_at: "2026-12-18T09:00:00+03:00",
    checked_in_at: "2026-12-18T09:00:00+03:00",
    started_at: null,
    sent_to_billing_at: null,
    completed_at: null,
    left_at: null,
    status_reason: null,
    checked_in_by: 3,
    waiting_minutes: 12,
    chief_complaint: "Toothache",
    diagnosis: null,
    treatment_notes: null,
    teeth_treated: null,
    follow_up_date: null,
    ...overrides,
  };
}

function makeQueueResponse(
  visits: VisitSummary[],
  metaOverrides: Partial<VisitQueueResponse["meta"]> = {}
): VisitQueueResponse {
  return {
    data: visits,
    meta: {
      date: "2026-12-18",
      clinic_now: "2026-12-18T10:00:00+03:00",
      counts: {
        waiting_for_doctor: visits.filter((v) => v.status === "waiting_for_doctor").length,
        with_doctor: visits.filter((v) => v.status === "with_doctor").length,
        ready_for_billing: visits.filter((v) => v.status === "ready_for_billing").length,
        completed: visits.filter((v) => v.status === "completed").length,
      },
      walk_in_cutoff_minutes: 0,
      on_duty_dentists: [
        {
          id: 2,
          name: "Dr. Ruth",
          waiting_count: 2,
          minutes_remaining: 60,
          boundary_at: "2026-12-18T13:00:00+03:00",
          boundary_label: "lunch",
          walk_in_allowed: true,
          walk_in_blocked_reason: null,
        },
      ],
      clinic_status_message: null,
      ...metaOverrides,
    },
  };
}

function renderWithProviders(ui: React.ReactElement, initialEntry = "/appointments?view=queue") {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe("VisitQueueTab role and status actions", () => {
  const waitingOwn = makeVisit({ id: 1, dentist_id: 2, patient_name: "Patient Waiting Own", status: "waiting_for_doctor" });
  const waitingOther = makeVisit({ id: 2, dentist_id: 5, dentist_name: "Dr. Paul", patient_name: "Patient Waiting Other", status: "waiting_for_doctor" });
  const withDoctorOwn = makeVisit({ id: 3, dentist_id: 2, patient_name: "Patient With Doctor", status: "with_doctor" });
  const readyBilling = makeVisit({ id: 4, dentist_id: 2, patient_name: "Patient Ready Billing", status: "ready_for_billing" });
  const completed = makeVisit({ id: 5, dentist_id: 2, patient_name: "Patient Completed", status: "completed" });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listVisitsNeedingReview.mockResolvedValue({ data: [], meta: { count: 0 } });
    mocks.getVisitsNeedsAttention.mockResolvedValue({
      data: { stale_open: [], needing_review: [], closed_with_balance: [], total_count: 0 },
    });
    mocks.listPatientInsurances.mockResolvedValue({ data: [] });
    mocks.patientsList.mockResolvedValue({
      data: [
        {
          id: 101,
          patient_number: "TD-000101",
          full_name: "Namukasa Grace",
        },
      ],
    });
  });

  it("shows Walk-in and Reassign/Left/Undo only on waiting rows for Receptionist", async () => {
    authState.user = makeUser("receptionist", 3, "Nakato Brenda");
    mocks.getVisitQueue.mockResolvedValue(
      makeQueueResponse([waitingOwn, withDoctorOwn, readyBilling, completed])
    );

    renderWithProviders(<VisitQueueTab />);

    expect(await screen.findByText("Patient Waiting Own")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Walk-in" })).toBeInTheDocument();

    const waitingRow = screen.getByText("Patient Waiting Own").closest("tr")!;
    expect(within(waitingRow).getByRole("button", { name: "Reassign" })).toBeInTheDocument();
    expect(within(waitingRow).getByRole("button", { name: "Left" })).toBeInTheDocument();
    expect(within(waitingRow).getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(within(waitingRow).queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
    expect(within(waitingRow).queryByRole("link", { name: "Open visit" })).not.toBeInTheDocument();

    const withDocRow = screen.getByText("Patient With Doctor").closest("tr")!;
    expect(within(withDocRow).queryAllByRole("button")).toHaveLength(0);
    expect(within(withDocRow).queryByRole("link", { name: "Open visit" })).not.toBeInTheDocument();

    const readyRow = screen.getByText("Patient Ready Billing").closest("tr")!;
    expect(within(readyRow).getByRole("link", { name: /Review bill/i })).toHaveAttribute(
      "href",
      "/visits/4/billing"
    );

    const completedRow = screen.getByText("Patient Completed").closest("tr")!;
    expect(within(completedRow).getByRole("link", { name: /Print statement/i })).toBeInTheDocument();
  });

  it("shows Start and Open visit only on assigned Dentist rows and hides management buttons", async () => {
    authState.user = makeUser("dentist", 2, "Dr. Ruth");
    mocks.getVisitQueue.mockResolvedValue(
      makeQueueResponse([waitingOwn, waitingOther, withDoctorOwn], { on_duty_dentists: [] })
    );

    renderWithProviders(<VisitQueueTab />);

    expect(await screen.findByText("My queue")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Walk-in" })).not.toBeInTheDocument();

    const ownWaitingRow = (await screen.findByText("Patient Waiting Own")).closest("tr")!;
    expect(within(ownWaitingRow).getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(within(ownWaitingRow).queryByRole("button", { name: "Reassign" })).not.toBeInTheDocument();
    expect(within(ownWaitingRow).queryByRole("button", { name: "Left" })).not.toBeInTheDocument();
    expect(within(ownWaitingRow).queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();

    const otherWaitingRow = screen.getByText("Patient Waiting Other").closest("tr")!;
    expect(within(otherWaitingRow).queryByRole("button", { name: "Start" })).not.toBeInTheDocument();

    const withDoctorRow = screen.getByText("Patient With Doctor").closest("tr")!;
    expect(within(withDoctorRow).getByRole("link", { name: "Open visit" })).toHaveAttribute(
      "href",
      "/patients/101/visits/3"
    );
  });

  it("shows both clinical and queue management actions for Admin", async () => {
    authState.user = makeUser("admin", 1, "Admin User");
    mocks.getVisitQueue.mockResolvedValue(
      makeQueueResponse([waitingOwn, withDoctorOwn, readyBilling])
    );

    renderWithProviders(<VisitQueueTab />);

    expect(await screen.findByRole("button", { name: "Walk-in" })).toBeInTheDocument();

    const waitingRow = (await screen.findByText("Patient Waiting Own")).closest("tr")!;
    expect(within(waitingRow).getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(within(waitingRow).getByRole("button", { name: "Reassign" })).toBeInTheDocument();
    expect(within(waitingRow).getByRole("button", { name: "Left" })).toBeInTheDocument();
    expect(within(waitingRow).getByRole("button", { name: "Undo" })).toBeInTheDocument();

    const withDoctorRow = screen.getByText("Patient With Doctor").closest("tr")!;
    expect(within(withDoctorRow).getByRole("link", { name: "Open visit" })).toBeInTheDocument();

    const readyRow = screen.getByText("Patient Ready Billing").closest("tr")!;
    expect(within(readyRow).getByRole("link", { name: /Review bill/i })).toBeInTheDocument();
  });

  it("shows no Walk-in or row action buttons for Accountant", async () => {
    authState.user = makeUser("accountant", 4, "Mugisha Ronald");
    mocks.getVisitQueue.mockResolvedValue(
      makeQueueResponse([waitingOwn, withDoctorOwn, readyBilling])
    );

    renderWithProviders(<VisitQueueTab />);

    expect(await screen.findByText("Patient Waiting Own")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Walk-in" })).not.toBeInTheDocument();

    for (const name of ["Patient Waiting Own", "Patient With Doctor", "Patient Ready Billing"]) {
      const row = screen.getByText(name).closest("tr")!;
      expect(within(row).queryAllByRole("button")).toHaveLength(0);
      expect(within(row).queryByRole("link", { name: "Open visit" })).not.toBeInTheDocument();
    }
  });
});

describe("Walk-in dialog states", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.user = makeUser("receptionist", 3, "Nakato Brenda");
    mocks.patientsList.mockResolvedValue({
      data: [
        {
          id: 101,
          patient_number: "TD-000101",
          full_name: "Namukasa Grace",
        },
      ],
    });
  });

  it("shows no-dentist-on-duty message and disables submit when none are on duty", async () => {
    mocks.getVisitQueue.mockResolvedValue(
      makeQueueResponse([], { on_duty_dentists: [], clinic_status_message: null })
    );

    renderWithProviders(<VisitQueueTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Walk-in" }));

    expect(
      await screen.findByText("No dentists are currently on duty. Walk-ins cannot be queued right now.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to queue" })).toBeDisabled();
  });

  it("shows lunchtime message and disables submit during clinic lunch break", async () => {
    mocks.getVisitQueue.mockResolvedValue(
      makeQueueResponse([], {
        on_duty_dentists: [],
        clinic_status_message: "The clinic is on lunch break (13:00–14:00).",
      })
    );

    renderWithProviders(<VisitQueueTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Walk-in" }));

    expect(
      await screen.findByText("The clinic is on lunch break (13:00–14:00).")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to queue" })).toBeDisabled();
  });

  it("shows N waiting count for on-duty dentists and disables submit when cutoff blocks walk-ins", async () => {
    mocks.getVisitQueue.mockResolvedValue(
      makeQueueResponse([], {
        on_duty_dentists: [
          {
            id: 2,
            name: "Dr. Ruth",
            waiting_count: 2,
            minutes_remaining: 5,
            boundary_at: "2026-12-18T17:00:00+03:00",
            boundary_label: "closing",
            walk_in_allowed: false,
            walk_in_blocked_reason: "Walk-ins stop 10 minutes before clinic closing time (17:00). Only 5 minutes remain.",
          },
        ],
        walk_in_cutoff_minutes: 10,
      })
    );

    renderWithProviders(<VisitQueueTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Walk-in" }));

    expect((await screen.findAllByText("Dr. Ruth (2 waiting)")).length).toBeGreaterThan(0);
    expect(
      await screen.findByText("Walk-ins stop 10 minutes before clinic closing time (17:00). Only 5 minutes remain.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to queue" })).toBeDisabled();
  });
});

describe("Leave and Undo reason dialogs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.user = makeUser("receptionist", 3, "Nakato Brenda");
    mocks.getVisitQueue.mockResolvedValue(
      makeQueueResponse([makeVisit({ id: 77, patient_name: "Kato Peter", status: "waiting_for_doctor" })])
    );
    mocks.leaveVisit.mockResolvedValue({ data: makeVisit({ id: 77, status: "left_without_being_seen" }) });
    mocks.undoCheckIn.mockResolvedValue({ data: makeVisit({ id: 77, status: "cancelled" }) });
  });

  it("requires a reason before submitting Leave", async () => {
    renderWithProviders(<VisitQueueTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Left" }));

    expect(await screen.findByText("Mark as left without being seen")).toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Could not wait" } });
    expect(confirm).not.toBeDisabled();
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(mocks.leaveVisit).toHaveBeenCalledWith(77, "Could not wait");
    });
  });

  it("requires a reason before submitting Undo check-in", async () => {
    renderWithProviders(<VisitQueueTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));

    expect(await screen.findByText("Undo check-in")).toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Wrong patient" } });
    expect(confirm).not.toBeDisabled();
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(mocks.undoCheckIn).toHaveBeenCalledWith(77, "Wrong patient");
    });
  });
});

describe("Send to billing confirmation", () => {
  it("saves notes, opens confirmation dialog, and calls sendVisitToBilling on confirm", async () => {
    vi.clearAllMocks();
    authState.user = makeUser("dentist", 2, "Dr. Ruth");
    mocks.patientsGet.mockResolvedValue({
      data: {
        id: 101,
        patient_number: "TD-000101",
        full_name: "Namukasa Grace",
        upcoming_appointments: [],
      },
    });
    mocks.listServices.mockResolvedValue({ data: [] });
    mocks.listTreatmentPlans.mockResolvedValue({ data: [] });
    mocks.updatePrescriptionNotes.mockResolvedValue({ data: null });
    const activeVisit = makeVisit({
      id: 88,
      patient_id: 101,
      dentist_id: 2,
      status: "with_doctor",
      chief_complaint: "Toothache lower left",
      diagnosis: "Deep caries tooth 36",
      treatment_notes: "Placed composite filling.",
      services: [
        {
          id: 501,
          visit_id: 88,
          service_id: 4,
          description: "Composite filling",
          tooth_number: "36",
          quantity: 1,
          unit_price: 150000,
          line_total: 150000,
          treatment_plan_item_id: null,
          billed_invoice_id: null,
          is_billed: false,
        },
      ],
      workspace_summary: {
        services_count: 1,
        services_total: 150000,
        medicines_count: 0,
        clinic_medicines_count: 0,
        medicines_total: 0,
        estimated_total: 150000,
      },
    });
    mocks.getVisit.mockResolvedValue({ data: activeVisit });
    mocks.updateVisit.mockResolvedValue({ data: activeVisit });
    mocks.sendVisitToBilling.mockResolvedValue({
      data: { ...activeVisit, status: "ready_for_billing" },
    });

    renderWithProviders(
      <Routes>
        <Route path="/patients/:id/visits/:visitId" element={<RecordVisitPage />} />
        <Route path="/appointments" element={<div>Queue page</div>} />
      </Routes>,
      "/patients/101/visits/88"
    );

    const sendBtn = await screen.findByRole("button", { name: "Send to billing" });
    fireEvent.click(sendBtn);

    await waitFor(() => {
      expect(mocks.updateVisit).toHaveBeenCalledWith(
        88,
        expect.objectContaining({
          chief_complaint: "Toothache lower left",
          diagnosis: "Deep caries tooth 36",
          treatment_notes: "Placed composite filling.",
        })
      );
    });

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Send visit to billing?")).toBeInTheDocument();
    expect(mocks.sendVisitToBilling).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Send to billing" }));

    await waitFor(() => {
      expect(mocks.sendVisitToBilling).toHaveBeenCalledWith(88, undefined);
    });
    expect(await screen.findByText("Queue page")).toBeInTheDocument();
  });
});
