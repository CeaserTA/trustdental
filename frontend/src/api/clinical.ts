import { apiRequest } from "@/api/client";
import type {
  FileCategory,
  PatientFile,
  ServiceItem,
  SingleResponse,
  TreatmentPlan,
  TreatmentPlanItem,
  TreatmentPlanStatus,
  VisitSummary,
} from "@/api/types";

export interface CreateVisitPayload {
  appointment_id?: number | null;
  visited_at: string;
  chief_complaint: string;
  diagnosis: string;
  treatment_notes: string;
  teeth_treated?: string | null;
  follow_up_date?: string | null;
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
  completeTreatmentPlanItem(itemId: number, visitId?: number | null) {
    return apiRequest<SingleResponse<TreatmentPlanItem>>(
      `/treatment-plan-items/${itemId}/complete`,
      {
        method: "PATCH",
        module: "clinical",
        body: { visit_id: visitId ?? null },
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
