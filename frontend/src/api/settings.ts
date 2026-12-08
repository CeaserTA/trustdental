import { apiRequest } from "@/api/client";
import type { ClinicSettings, SingleResponse } from "@/api/types";

export const settingsApi = {
  get() {
    return apiRequest<SingleResponse<ClinicSettings>>("/settings", {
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
