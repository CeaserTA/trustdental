import { apiRequest } from "@/api/client";
import type { PaginatedResponse, Patient, SingleResponse } from "@/api/types";

export interface PatientListParams {
  page?: number;
  per_page?: number;
  search?: string;
  balance?: "all" | "outstanding" | "clear";
  sort?: string;
}

export const patientsApi = {
  list(params: PatientListParams = {}) {
    return apiRequest<PaginatedResponse<Patient>>("/patients", {
      method: "GET",
      module: "patients",
      query: { ...params },
    });
  },
  get(id: number) {
    return apiRequest<SingleResponse<Patient>>(`/patients/${id}`, {
      method: "GET",
      module: "patients",
    });
  },
};
