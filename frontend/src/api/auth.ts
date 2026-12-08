import { apiRequest } from "@/api/client";
import type { SingleResponse, User } from "@/api/types";

export const authApi = {
  login(email: string, password: string) {
    return apiRequest<SingleResponse<User>>("/auth/login", {
      method: "POST",
      module: "auth",
      body: { email, password },
    });
  },
  logout() {
    return apiRequest<void>("/auth/logout", {
      method: "POST",
      module: "auth",
    });
  },
  me() {
    return apiRequest<SingleResponse<User>>("/auth/me", {
      method: "GET",
      module: "auth",
    });
  },
};
