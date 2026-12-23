import { apiRequest } from "@/api/client";
import type {
  FileCategory,
  PatientFile,
  ServiceItem,
  SingleResponse,
  TreatmentPlan,
  TreatmentPlanItem,
  TreatmentPlanStatus,
  VisitNeedingReviewItem,
  VisitQueueResponse,
  VisitSummary,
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
  listServices() {
    return apiRequest<{ data: ServiceItem[] }>("/services", {
      method: "GET",
      module: "clinical",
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
  sendVisitToBilling(visitId: number) {
    return apiRequest<SingleResponse<VisitSummary>>(`/visits/${visitId}/send-to-billing`, {
      method: "POST",
      module: "clinical",
    });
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
  clearConsultationByInsurance(visitId: number, patientInsuranceId: number) {
    return apiRequest<SingleResponse<VisitSummary>>(
      `/visits/${visitId}/consultation/insurance-clear`,
      {
        method: "POST",
        module: "clinical",
        body: { patient_insurance_id: patientInsuranceId },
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
