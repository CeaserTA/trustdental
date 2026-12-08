import { apiRequest } from "@/api/client";
import type { Appointment, PaginatedResponse } from "@/api/types";

export interface AppointmentListParams {
  page?: number;
  per_page?: number;
  date?: string;
  dentist_id?: number;
  status?: string;
  search?: string;
}

export const appointmentsApi = {
  list(params: AppointmentListParams = {}) {
    return apiRequest<PaginatedResponse<Appointment>>("/appointments", {
      method: "GET",
      module: "appointments",
      query: { ...params },
    });
  },
};
