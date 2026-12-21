import { apiRequest } from "@/api/client";
import type {
  Appointment,
  AppointmentStatus,
  PaginatedResponse,
  SingleResponse,
  VisitSummary,
} from "@/api/types";

export interface AppointmentListParams {
  page?: number;
  per_page?: number;
  date?: string;
  from?: string;
  to?: string;
  dentist_id?: number;
  patient_id?: number;
  status?: string;
  past_open?: boolean;
  search?: string;
}

export interface AppointmentListResponse extends PaginatedResponse<Appointment> {
  meta: PaginatedResponse<Appointment>["meta"] & {
    past_open_count?: number;
  };
}

export interface DentistOption {
  id: number;
  name: string;
}

export interface AppointmentUpsertPayload {
  patient_id: number;
  dentist_id: number;
  starts_at: string;
  ends_at: string;
  reason: string;
  notes?: string | null;
  override_shift?: boolean;
  override_reason?: string | null;
}

export const appointmentsApi = {
  list(params: AppointmentListParams = {}) {
    return apiRequest<AppointmentListResponse>("/appointments", {
      method: "GET",
      module: "appointments",
      query: { ...params },
    });
  },
  dentists() {
    return apiRequest<{ data: DentistOption[] }>("/dentists", {
      method: "GET",
      module: "appointments",
    });
  },
  create(payload: AppointmentUpsertPayload) {
    return apiRequest<SingleResponse<Appointment>>("/appointments", {
      method: "POST",
      module: "appointments",
      body: payload,
    });
  },
  update(id: number, payload: AppointmentUpsertPayload) {
    return apiRequest<SingleResponse<Appointment>>(`/appointments/${id}`, {
      method: "PUT",
      module: "appointments",
      body: payload,
    });
  },
  updateStatus(id: number, status: AppointmentStatus, notes?: string) {
    return apiRequest<SingleResponse<Appointment>>(`/appointments/${id}/status`, {
      method: "PATCH",
      module: "appointments",
      body: { status, notes },
    });
  },
  checkIn(appointmentId: number) {
    return apiRequest<SingleResponse<VisitSummary>>(`/appointments/${appointmentId}/check-in`, {
      method: "POST",
      module: "appointments",
    });
  },
};
