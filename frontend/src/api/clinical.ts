import { apiRequest } from "@/api/client";
import type {
  FileCategory,
  PatientFile,
  PrescriptionItemLine,
  PrescriptionRecord,
  ServiceItem,
  ServiceItemType,
  SingleResponse,
  TreatmentPlan,
  TreatmentPlanItem,
  TreatmentPlanStatus,
  VisitBillPayload,
  VisitMedicinesPayload,
  VisitNeedingReviewItem,
  VisitNeedsAttentionPayload,
  VisitQueueResponse,
  VisitServiceLine,
  VisitSummary,
  VisitWorkspaceSummary,
  WaiverRequestItem,
} from "@/api/types";

export interface CreateVisitPayload {
  appointment_id?: number | null;
  visited_at: string;
  chief_complaint: string;
  diagnosis: string;
  treatment_notes: string;
  teeth_treated?: string | null;
  follow_up_date?: string | null;
  reason?: string;
}

export interface UpdateVisitPayload {
  chief_complaint?: string | null;
  diagnosis?: string | null;
  treatment_notes?: string | null;
  teeth_treated?: string | null;
  follow_up_date?: string | null;
  edit_reason?: string;
}

export interface WalkInPayload {
  patient_id: number;
  dentist_id: number;
  reason?: string | null;
  override_shift?: boolean;
  override_reason?: string | null;
}

export interface CreateTreatmentPlanPayload {
  title: string;
  notes?: string | null;
  items: Array<{
    service_id?: number | null;
    tooth_number?: string | null;
    description: string;
    quantity: number;
    unit_price: number;
  }>;
}

export interface AddPlanItemPayload {
  service_id?: number | null;
  tooth_number?: string | null;
  description: string;
  quantity: number;
  unit_price?: number;
}

export interface UploadFilePayload {
  category: FileCategory;
  original_name: string;
  mime_type: string;
  size: number;
  description?: string | null;
  visit_id?: number | null;
  preview_url: string;
}

export const clinicalApi = {
  listServices(params?: { item_type?: ServiceItemType; for_workspace?: boolean; is_active?: boolean }) {
    return apiRequest<{ data: ServiceItem[] }>("/services", {
      method: "GET",
      module: "clinical",
      query: params ? { ...params } : undefined,
    });
  },
  listVisits(patientId: number) {
    return apiRequest<{ data: VisitSummary[] }>(`/patients/${patientId}/visits`, {
      method: "GET",
      module: "clinical",
    });
  },
  createVisit(patientId: number, payload: CreateVisitPayload) {
    return apiRequest<SingleResponse<VisitSummary>>(`/patients/${patientId}/visits`, {
      method: "POST",
      module: "clinical",
      body: payload,
    });
  },
  getVisit(visitId: number) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}`, {
      method: "GET",
      module: "clinical",
    });
  },
  updateVisit(visitId: number, payload: UpdateVisitPayload) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}`, {
      method: "PUT",
      module: "clinical",
      body: payload,
    });
  },
  getVisitQueue(params: { date?: string; status?: string } = {}) {
    return apiRequest<VisitQueueResponse>("/visits/queue", {
      method: "GET",
      module: "clinical",
      query: { ...params },
    });
  },
  createWalkIn(payload: WalkInPayload) {
    return apiRequest<SingleResponse<VisitSummary>>("/visits/walk-in", {
      method: "POST",
      module: "clinical",
      body: payload,
    });
  },
  startVisit(visitId: number) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/start`, {
      method: "POST",
      module: "clinical",
    });
  },
  sendVisitToBilling(visitId: number, payload?: { confirm_empty?: boolean }) {
    return apiRequest<SingleResponse<VisitSummary> & { summary?: VisitWorkspaceSummary }>(
      `/visits/${visitId}/send-to-billing`,
      {
        method: "POST",
        module: "clinical",
        body: payload ?? {},
      }
    );
  },
  listVisitServices(visitId: number) {
    return apiRequest<{ data: VisitServiceLine[]; summary: VisitWorkspaceSummary }>(
      `/visits/${visitId}/services`,
      { method: "GET", module: "clinical" }
    );
  },
  addVisitService(
    visitId: number,
    payload: { service_id: number; quantity?: number; tooth_number?: string | null; edit_reason?: string }
  ) {
    return apiRequest<{ data: VisitServiceLine; summary: VisitWorkspaceSummary }>(
      `/visits/${visitId}/services`,
      { method: "POST", module: "clinical", body: payload }
    );
  },
  addVisitServiceFromPlanItem(
    visitId: number,
    payload: { treatment_plan_item_id: number; edit_reason?: string }
  ) {
    return apiRequest<{ data: VisitServiceLine; summary: VisitWorkspaceSummary }>(
      `/visits/${visitId}/services/from-plan-item`,
      { method: "POST", module: "clinical", body: payload }
    );
  },
  updateVisitService(
    visitId: number,
    visitServiceId: number,
    payload: { quantity?: number; tooth_number?: string | null; edit_reason?: string }
  ) {
    return apiRequest<{ data: VisitServiceLine; summary: VisitWorkspaceSummary }>(
      `/visits/${visitId}/services/${visitServiceId}`,
      { method: "PUT", module: "clinical", body: payload }
    );
  },
  deleteVisitService(visitId: number, visitServiceId: number, editReason?: string) {
    return apiRequest<{ summary: VisitWorkspaceSummary }>(
      `/visits/${visitId}/services/${visitServiceId}`,
      {
        method: "DELETE",
        module: "clinical",
        query: editReason ? { edit_reason: editReason } : undefined,
      }
    );
  },
  getPrescription(visitId: number) {
    return apiRequest<{ data: PrescriptionRecord | null; summary: VisitWorkspaceSummary }>(
      `/visits/${visitId}/prescription`,
      { method: "GET", module: "clinical" }
    );
  },
  updatePrescriptionNotes(visitId: number, notes: string | null, editReason?: string) {
    return apiRequest<{ data: PrescriptionRecord; summary: VisitWorkspaceSummary }>(
      `/visits/${visitId}/prescription`,
      {
        method: "PUT",
        module: "clinical",
        body: { notes, ...(editReason ? { edit_reason: editReason } : {}) },
      }
    );
  },
  addPrescriptionItem(
    visitId: number,
    payload: {
      service_id?: number | null;
      medicine_name?: string | null;
      strength?: string | null;
      unit?: string | null;
      dose: string;
      frequency: string;
      duration_days?: number | null;
      quantity: number;
      instructions?: string | null;
      supplied_by_clinic?: boolean;
      acknowledge_allergy?: boolean;
      edit_reason?: string;
    }
  ) {
    return apiRequest<{
      data: PrescriptionItemLine;
      prescription: PrescriptionRecord;
      allergy_warning: boolean;
      allergy_warning_message: string | null;
      out_of_stock_warning: boolean;
      summary: VisitWorkspaceSummary;
    }>(`/visits/${visitId}/prescription/items`, {
      method: "POST",
      module: "clinical",
      body: payload,
    });
  },
  updatePrescriptionItem(
    visitId: number,
    itemId: number,
    payload: {
      dose?: string;
      frequency?: string;
      duration_days?: number | null;
      quantity?: number;
      instructions?: string | null;
      supplied_by_clinic?: boolean;
      edit_reason?: string;
    }
  ) {
    return apiRequest<{ data: PrescriptionItemLine; summary: VisitWorkspaceSummary }>(
      `/visits/${visitId}/prescription/items/${itemId}`,
      { method: "PUT", module: "clinical", body: payload }
    );
  },
  deletePrescriptionItem(visitId: number, itemId: number, editReason?: string) {
    return apiRequest<{ summary: VisitWorkspaceSummary }>(
      `/visits/${visitId}/prescription/items/${itemId}`,
      {
        method: "DELETE",
        module: "clinical",
        query: editReason ? { edit_reason: editReason } : undefined,
      }
    );
  },
  leaveVisit(visitId: number, reason: string) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/leave`, {
      method: "POST",
      module: "clinical",
      body: { reason },
    });
  },
  undoCheckIn(visitId: number, reason: string) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/undo-check-in`, {
      method: "POST",
      module: "clinical",
      body: { reason },
    });
  },
  reassignVisit(visitId: number, dentistId: number) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/reassign`, {
      method: "POST",
      module: "clinical",
      body: { dentist_id: dentistId },
    });
  },
  previewConsultationCoverage(visitId: number, patientInsuranceId: number) {
    return apiRequest<SingleResponse<import("@/api/types").CoveragePreviewResult>>(
      `/visits/${visitId}/consultation/preview-coverage`,
      {
        method: "POST",
        module: "clinical",
        body: { patient_insurance_id: patientInsuranceId },
      }
    );
  },
  clearConsultationByInsurance(visitId: number, patientInsuranceId: number, cardSeen = true) {
    return apiRequest<SingleResponse<VisitSummary>>(
      `/visits/${visitId}/consultation/insurance-clear`,
      {
        method: "POST",
        module: "clinical",
        body: { patient_insurance_id: patientInsuranceId, card_seen: cardSeen },
      }
    );
  },
  removeConsultationInsurance(visitId: number, reason: string) {
    return apiRequest<SingleResponse<VisitSummary>>(
      `/visits/${visitId}/consultation/remove-insurance`,
      {
        method: "POST",
        module: "clinical",
        body: { reason },
      }
    );
  },
  revertConsultationClearance(visitId: number, reason: string) {
    return apiRequest<SingleResponse<VisitSummary>>(
      `/visits/${visitId}/consultation/revert-clearance`,
      {
        method: "POST",
        module: "clinical",
        body: { reason },
      }
    );
  },
  waiveConsultation(visitId: number, reason: string) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/consultation/waive`, {
      method: "POST",
      module: "clinical",
      body: { reason },
    });
  },
  requestConsultationWaiver(visitId: number, reason: string) {
    return apiRequest<SingleResponse<WaiverRequestItem>>(
      `/visits/${visitId}/consultation/waiver-request`,
      {
        method: "POST",
        module: "clinical",
        body: { reason },
      }
    );
  },
  listWaiverRequests(params: { status?: "pending" | "approved" | "rejected" } = {}) {
    return apiRequest<{ data: WaiverRequestItem[]; meta: { count: number; pending_count: number } }>(
      "/waiver-requests",
      {
        method: "GET",
        module: "clinical",
        query: { ...params },
      }
    );
  },
  approveWaiverRequest(id: number, note?: string) {
    return apiRequest<
      SingleResponse<{ waiver_request: WaiverRequestItem; visit: VisitSummary }>
    >(`/waiver-requests/${id}/approve`, {
      method: "POST",
      module: "clinical",
      body: note ? { note } : {},
    });
  },
  rejectWaiverRequest(id: number, note: string) {
    return apiRequest<SingleResponse<WaiverRequestItem>>(`/waiver-requests/${id}/reject`, {
      method: "POST",
      module: "clinical",
      body: { note },
    });
  },
  listVisitsNeedingReview() {
    return apiRequest<{ data: VisitNeedingReviewItem[]; meta: { count: number } }>(
      "/visits/needing-review",
      {
        method: "GET",
        module: "clinical",
      }
    );
  },
  resolveVisitReview(visitId: number, note: string) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/resolve-review`, {
      method: "POST",
      module: "clinical",
      body: { note },
    });
  },
  getVisitsNeedsAttention() {
    return apiRequest<SingleResponse<VisitNeedsAttentionPayload>>("/visits/needs-attention", {
      method: "GET",
      module: "clinical",
    });
  },
  getVisitBill(visitId: number) {
    return apiRequest<SingleResponse<VisitBillPayload>>(`/visits/${visitId}/bill`, {
      method: "GET",
      module: "clinical",
    });
  },
  previewVisitBillCoverage(
    visitId: number,
    payload: { patient_insurance_id: number | null; discount_amount?: number }
  ) {
    return apiRequest<SingleResponse<import("@/api/types").CoveragePreviewResult>>(
      `/visits/${visitId}/billing/preview-coverage`,
      {
        method: "POST",
        module: "clinical",
        body: payload,
      }
    );
  },
  issueVisitBill(
    visitId: number,
    payload: {
      discount_amount?: number;
      discount_reason?: string | null;
      apply_insurance?: boolean;
      insurance_mode?: "computed" | "manual";
      manual_reason?: string | null;
      self_pay_reason?: string | null;
      card_seen?: boolean;
      insurance_amount?: number;
      insurance_provider_name?: string | null;
      insurance_provider_id?: number | null;
      patient_insurance_id?: number | null;
      due_date?: string | null;
      no_charge_note?: string | null;
    } = {}
  ) {
    return apiRequest<{
      data: {
        visit: VisitSummary;
        invoice: import("@/api/types").Invoice | null;
        bill: VisitBillPayload;
      };
    }>(`/visits/${visitId}/billing/issue`, {
      method: "POST",
      module: "clinical",
      body: payload,
    });
  },
  returnVisitToDoctor(visitId: number, reason: string) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/return-to-doctor`, {
      method: "POST",
      module: "clinical",
      body: { reason },
    });
  },
  closeVisitWithBalance(visitId: number, reason: string) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/close-with-balance`, {
      method: "POST",
      module: "clinical",
      body: { reason },
    });
  },
  getVisitMedicines(visitId: number) {
    return apiRequest<SingleResponse<VisitMedicinesPayload>>(`/visits/${visitId}/medicines`, {
      method: "GET",
      module: "clinical",
    });
  },
  handOverVisitMedicines(visitId: number, payload: { item_ids?: number[]; all?: boolean }) {
    return apiRequest<{
      data: { visit: VisitSummary; medicines: VisitMedicinesPayload };
    }>(`/visits/${visitId}/medicines/hand-over`, {
      method: "POST",
      module: "clinical",
      body: payload,
    });
  },
  markMedicineNotCollected(itemId: number, reason: string) {
    return apiRequest<{
      data: { visit: VisitSummary; medicines: VisitMedicinesPayload };
    }>(`/prescription-items/${itemId}/not-collected`, {
      method: "POST",
      module: "clinical",
      body: { reason },
    });
  },
  releaseVisitMedicinesEarly(visitId: number, reason: string) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/medicines/release-early`, {
      method: "POST",
      module: "clinical",
      body: { reason },
    });
  },
  listTreatmentPlans(patientId: number) {
    return apiRequest<{ data: TreatmentPlan[] }>(`/patients/${patientId}/treatment-plans`, {
      method: "GET",
      module: "clinical",
    });
  },
  createTreatmentPlan(patientId: number, payload: CreateTreatmentPlanPayload) {
    return apiRequest<SingleResponse<TreatmentPlan>>(`/patients/${patientId}/treatment-plans`, {
      method: "POST",
      module: "clinical",
      body: payload,
    });
  },
  updateTreatmentPlanStatus(planId: number, status: TreatmentPlanStatus) {
    return apiRequest<SingleResponse<TreatmentPlan>>(`/treatment-plans/${planId}`, {
      method: "PUT",
      module: "clinical",
      body: { status },
    });
  },
  addTreatmentPlanItem(planId: number, payload: AddPlanItemPayload) {
    return apiRequest<SingleResponse<TreatmentPlanItem>>(`/treatment-plans/${planId}/items`, {
      method: "POST",
      module: "clinical",
      body: payload,
    });
  },
  completeTreatmentPlanItem(
    itemId: number,
    visitId?: number | null,
    historicalReason?: string | null
  ) {
    return apiRequest<SingleResponse<TreatmentPlanItem>>(
      `/treatment-plan-items/${itemId}/complete`,
      {
        method: "PATCH",
        module: "clinical",
        body: {
          visit_id: visitId ?? null,
          ...(historicalReason ? { historical_reason: historicalReason } : {}),
        },
      }
    );
  },
  cancelTreatmentPlanItem(itemId: number) {
    return apiRequest<SingleResponse<TreatmentPlanItem>>(
      `/treatment-plan-items/${itemId}/cancel`,
      {
        method: "PATCH",
        module: "clinical",
      }
    );
  },
  listFiles(patientId: number) {
    return apiRequest<{ data: PatientFile[] }>(`/patients/${patientId}/files`, {
      method: "GET",
      module: "clinical",
    });
  },
  uploadFile(patientId: number, payload: UploadFilePayload) {
    return apiRequest<SingleResponse<PatientFile>>(`/patients/${patientId}/files`, {
      method: "POST",
      module: "clinical",
      body: payload,
    });
  },
  deleteFile(fileId: number) {
    return apiRequest<void>(`/files/${fileId}`, {
      method: "DELETE",
      module: "clinical",
    });
  },
};
