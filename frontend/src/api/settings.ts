import { apiRequest } from "@/api/client";
import type { AffectedAppointment, ClinicSettings, SingleResponse } from "@/api/types";

export const settingsApi = {
  get() {
    return apiRequest<
      SingleResponse<ClinicSettings> & { lunch_affected_appointments?: AffectedAppointment[] }
    >("/settings", {
      method: "GET",
      module: "settings",
    });
  },
  resetMockData() {
    return apiRequest<{ message: string }>("/mock/reset", {
      method: "POST",
      module: "settings",
    });
  },
};
