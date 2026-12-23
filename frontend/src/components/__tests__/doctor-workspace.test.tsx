import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ServiceItem, TreatmentPlan, User, VisitSummary } from "@/api/types";
import type { Role } from "@/lib/permissions";
import { ToastProvider } from "@/components/ui/toast";
import { AddPrescriptionPage } from "@/pages/add-prescription-page";
import { RecordVisitPage } from "@/pages/record-visit-page";

const authState = {
  user: null as User | null,
};

const mocks = vi.hoisted(() => ({
  getVisit: vi.fn(),
  updateVisit: vi.fn(),
  sendVisitToBilling: vi.fn(),
  listServices: vi.fn(),
  listTreatmentPlans: vi.fn(),
  addVisitService: vi.fn(),
  addVisitServiceFromPlanItem: vi.fn(),
  deleteVisitService: vi.fn(),
  addPrescriptionItem: vi.fn(),
  deletePrescriptionItem: vi.fn(),
  updatePrescriptionNotes: vi.fn(),
  createTreatmentPlan: vi.fn(),
  addTreatmentPlanItem: vi.fn(),
  patientsGet: vi.fn(),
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
    getVisit: mocks.getVisit,
    updateVisit: mocks.updateVisit,
    sendVisitToBilling: mocks.sendVisitToBilling,
    listServices: mocks.listServices,
    listTreatmentPlans: mocks.listTreatmentPlans,
    addVisitService: mocks.addVisitService,
    addVisitServiceFromPlanItem: mocks.addVisitServiceFromPlanItem,
    deleteVisitService: mocks.deleteVisitService,
    addPrescriptionItem: mocks.addPrescriptionItem,
    deletePrescriptionItem: mocks.deletePrescriptionItem,
    updatePrescriptionNotes: mocks.updatePrescriptionNotes,
    createTreatmentPlan: mocks.createTreatmentPlan,
    addTreatmentPlanItem: mocks.addTreatmentPlanItem,
  },
  patientsApi: {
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

function makeUser(role: Role, id = 2, name = "Dr. Ruth"): User {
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

const CATALOG: ServiceItem[] = [
  {
    id: 1,
    code: "CONS-01",
    name: "Dental consultation & exam",
    category: "Consultation",
    item_type: "consultation",
    strength: null,
    unit: null,
    out_of_stock: false,
    default_price: 50000,
    is_active: true,
  },
  {
    id: 4,
    code: "REST-01",
    name: "Composite filling",
    category: "Restorative",
    item_type: "service",
    strength: null,
    unit: null,
    out_of_stock: false,
    default_price: 150000,
    is_active: true,
  },
  {
    id: 10,
    code: "MED-01",
    name: "Amoxicillin",
    category: "Medicines",
    item_type: "medicine",
    strength: "500mg",
    unit: "capsule",
    out_of_stock: false,
    default_price: 1500,
    is_active: true,
  },
  {
    id: 11,
    code: "MED-02",
    name: "Ibuprofen",
    category: "Medicines",
    item_type: "medicine",
    strength: "400mg",
    unit: "tablet",
    out_of_stock: true,
    default_price: 1000,
    is_active: true,
  },
];

const PLANS: TreatmentPlan[] = [
  {
    id: 401,
    patient_id: 101,
    dentist_id: 2,
    dentist_name: "Dr. Ruth",
    title: "Tooth 36 Restoration",
    status: "in_progress",
    notes: null,
    created_at: "2026-12-10T10:00:00Z",
    items: [
      {
        id: 4003,
        treatment_plan_id: 401,
        service_id: 4,
        tooth_number: "36",
        description: "Composite filling",
        quantity: 1,
        unit_price: 150000,
        status: "planned",
        completed_at: null,
        visit_id: null,
        billed_invoice_id: null,
      },
    ],
  },
];

function makeVisit(overrides: Partial<VisitSummary> = {}): VisitSummary {
  return {
    id: 90,
    patient_id: 101,
    patient_name: "Namukasa Grace",
    patient_number: "TD-000123",
    appointment_id: 50,
    dentist_id: 2,
    dentist_name: "Dr. Ruth",
    status: "with_doctor",
    source: "appointment",
    visited_at: "2026-12-23T09:00:00Z",
    checked_in_at: "2026-12-23T09:00:00Z",
    started_at: "2026-12-23T09:05:00Z",
    sent_to_billing_at: null,
    completed_at: null,
    left_at: null,
    status_reason: null,
    checked_in_by: 3,
    waiting_minutes: 0,
    consultation_required: true,
    consultation_cleared_via: "payment",
    chief_complaint: "Toothache lower left",
    diagnosis: "Deep caries tooth 36",
    treatment_notes: "Composite placement",
    teeth_treated: "36",
    follow_up_date: null,
    services: [
      {
        id: 701,
        visit_id: 90,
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
    prescription: {
      id: 801,
      visit_id: 90,
      patient_id: 101,
      dentist_id: 2,
      notes: "Complete the full course.",
      printed_at: null,
      items: [
        {
          id: 901,
          prescription_id: 801,
          service_id: 10,
          medicine_name: "Amoxicillin",
          strength: "500mg",
          unit: "capsule",
          dose: "1 capsule",
          frequency: "3 times a day",
          duration_days: 5,
          quantity: 15,
          instructions: "Take after meals",
          supplied_by_clinic: true,
          unit_price: 1500,
          line_total: 22500,
          billed_invoice_id: null,
        },
      ],
    },
    ...overrides,
  };
}

function renderWorkspace(initialEntry = "/patients/101/visits/90") {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/patients/:id/visits/:visitId" element={<RecordVisitPage />} />
            <Route
              path="/patients/:id/visits/:visitId/prescription/add"
              element={<AddPrescriptionPage />}
            />
            <Route path="/appointments" element={<div>Queue page</div>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe("Doctor Workspace (RecordVisitPage)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.patientsGet.mockResolvedValue({
      data: {
        id: 101,
        patient_number: "TD-000123",
        full_name: "Namukasa Grace",
        date_of_birth: "1992-03-12",
        allergies: "Amoxicillin",
        chronic_conditions: "Hypertension",
        last_visit_at: "2026-11-24T10:00:00+03:00",
        upcoming_appointments: [],
      },
    });
    mocks.listServices.mockResolvedValue({ data: CATALOG });
    mocks.listTreatmentPlans.mockResolvedValue({ data: PLANS });
    mocks.updateVisit.mockResolvedValue({ data: makeVisit() });
    mocks.updatePrescriptionNotes.mockResolvedValue({ data: makeVisit().prescription });
    mocks.addVisitService.mockResolvedValue({ data: makeVisit().services![0] });
    mocks.addPrescriptionItem.mockResolvedValue({
      data: makeVisit().prescription!.items[0],
      prescription: makeVisit().prescription,
      allergy_warning: false,
      allergy_warning_message: null,
      out_of_stock_warning: false,
    });
    mocks.sendVisitToBilling.mockResolvedValue({
      data: makeVisit({ status: "ready_for_billing" }),
      summary: {
        services_count: 1,
        services_total: 150000,
        medicines_count: 1,
        clinic_medicines_count: 1,
        medicines_total: 22500,
        estimated_total: 172500,
      },
    });
  });

  it("renders all 7 workspace sections, allergy banner, consultation badge, and sticky totals footer", async () => {
    authState.user = makeUser("dentist", 2, "Dr. Ruth");
    mocks.getVisit.mockResolvedValue({ data: makeVisit() });

    renderWorkspace();

    expect(await screen.findByText("Namukasa Grace")).toBeInTheDocument();
    expect(screen.getByText("TD-000123")).toBeInTheDocument();
    expect(screen.getByText("Consultation paid")).toBeInTheDocument();
    expect(screen.getByText(/Allergies: Amoxicillin/)).toBeInTheDocument();
    expect(screen.getByText(/Chronic conditions: Hypertension/)).toBeInTheDocument();

    expect(screen.getByText("Complaint & diagnosis")).toBeInTheDocument();
    expect(screen.getByText("Services performed")).toBeInTheDocument();
    expect(screen.getByText("Treatment plan")).toBeInTheDocument();
    expect(screen.getByText("Prescription")).toBeInTheDocument();
    expect(screen.getByText("Clinical notes & follow-up")).toBeInTheDocument();

    const footer = screen.getByRole("contentinfo", { name: "Visit billing summary and actions" });
    expect(within(footer).getByText(/Services UGX 150,000/)).toBeInTheDocument();
    expect(within(footer).getByText(/Medicines UGX 22,500/)).toBeInTheDocument();
    expect(within(footer).getByText(/UGX 172,500/)).toBeInTheDocument();
  });

  it("AddServiceDialog filters out consultation and medicines and submits a performed service", async () => {
    authState.user = makeUser("dentist", 2, "Dr. Ruth");
    mocks.getVisit.mockResolvedValue({ data: makeVisit({ services: [] }) });

    renderWorkspace();
    fireEvent.click(await screen.findByRole("button", { name: "Add service" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Composite filling")).toBeInTheDocument();
    expect(within(dialog).queryByText("Dental consultation & exam")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Amoxicillin")).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByText("Composite filling"));
    fireEvent.change(within(dialog).getByLabelText(/Tooth number/), { target: { value: "36" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add service" }));

    await waitFor(() => {
      expect(mocks.addVisitService).toHaveBeenCalledWith(
        90,
        expect.objectContaining({ service_id: 4, quantity: 1, tooth_number: "36" })
      );
    });
  });

  it("AddPrescriptionPage opens as a dedicated page, defaults out-of-stock off, and enforces allergy confirmation before submit", async () => {
    authState.user = makeUser("dentist", 2, "Dr. Ruth");
    mocks.getVisit.mockResolvedValue({ data: makeVisit({ prescription: null }) });

    renderWorkspace();
    fireEvent.click(await screen.findByRole("button", { name: "Add prescription" }));

    // Navigated to dedicated page (no modal dialog)
    expect(await screen.findByRole("heading", { name: "Add prescription" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // 1. Out-of-stock medicine (Ibuprofen) shows warning and defaults supplied_by_clinic off
    fireEvent.click(screen.getByText("Ibuprofen"));
    expect(screen.getByText(/is marked/)).toBeInTheDocument();
    const suppliedCheckbox = screen.getByRole("switch", { name: /Supplied by the clinic/i });
    expect(suppliedCheckbox).not.toBeChecked();

    // 2. Allergy match (Amoxicillin vs patient allergies "Amoxicillin") blocks submit until confirmed
    fireEvent.click(screen.getByText("Amoxicillin"));
    expect(screen.getByText(/Allergy warning:/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Dose/), { target: { value: "1 capsule" } });
    fireEvent.change(screen.getByLabelText(/Frequency/), { target: { value: "3 times a day" } });

    const submitBtn = screen.getByRole("button", { name: "Save & return to visit" });
    expect(submitBtn).toBeDisabled();

    const allergyCheck = screen.getByRole("checkbox", { name: /I reviewed the allergy alert/i });
    fireEvent.click(allergyCheck);
    expect(submitBtn).not.toBeDisabled();

    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(mocks.addPrescriptionItem).toHaveBeenCalledWith(
        90,
        expect.objectContaining({
          service_id: 10,
          dose: "1 capsule",
          frequency: "3 times a day",
          acknowledge_allergy: true,
        })
      );
    });
  });

  it("asks confirmation when sending an empty visit and passes confirm_empty: true", async () => {
    authState.user = makeUser("dentist", 2, "Dr. Ruth");
    mocks.getVisit.mockResolvedValue({
      data: makeVisit({ services: [], prescription: null, diagnosis: "Healthy exam" }),
    });

    renderWorkspace();
    fireEvent.click(await screen.findByRole("button", { name: "Send to billing" }));

    const alertDialog = await screen.findByRole("alertdialog");
    expect(
      within(alertDialog).getByText(/No services or medicines were recorded\. Send anyway\?/i)
    ).toBeInTheDocument();

    fireEvent.click(within(alertDialog).getByRole("button", { name: "Send to billing" }));
    await waitFor(() => {
      expect(mocks.sendVisitToBilling).toHaveBeenCalledWith(90, { confirm_empty: true });
    });
  });

  it("enforces role modes: locked Dentist, read-only Receptionist, blocked Accountant, and Admin Edit with reason", async () => {
    // 1. Accountant gets access denied
    authState.user = makeUser("accountant", 4, "Mugisha Ronald");
    mocks.getVisit.mockResolvedValue({ data: makeVisit() });
    const { unmount } = renderWorkspace();
    expect(
      await screen.findByText(/You do not have access/i)
    ).toBeInTheDocument();
    unmount();

    // 2. Receptionist gets read-only view with Print prescription link and no edit buttons
    authState.user = makeUser("receptionist", 3, "Nakato Brenda");
    mocks.getVisit.mockResolvedValue({ data: makeVisit() });
    const r2 = renderWorkspace();
    expect(await screen.findByText(/Read-only view for Receptionist/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Print prescription/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add service" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add prescription" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send to billing" })).not.toBeInTheDocument();
    r2.unmount();

    // 3. Dentist on a locked (ready_for_billing) visit has no edit buttons or Edit with reason
    authState.user = makeUser("dentist", 2, "Dr. Ruth");
    mocks.getVisit.mockResolvedValue({ data: makeVisit({ status: "ready_for_billing" }) });
    const r3 = renderWorkspace();
    expect(await screen.findByText(/This visit is locked/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit with reason" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add service" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Print prescription/i })).toBeInTheDocument();
    r3.unmount();

    // 4. Admin on a locked visit sees "Edit with reason" which reveals the reason input and edit controls
    authState.user = makeUser("admin", 1, "Admin User");
    mocks.getVisit.mockResolvedValue({ data: makeVisit({ status: "ready_for_billing" }) });
    const r4 = renderWorkspace();
    const editBtn = await screen.findByRole("button", { name: "Edit with reason" });
    fireEvent.click(editBtn);
    expect(await screen.findByLabelText(/Admin edit reason/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add service" })).toBeInTheDocument();
    r4.unmount();
  });
});
