import { apiRequest } from "@/api/client";
import type { SingleResponse, User } from "@/api/types";

export interface ChangePasswordPayload {
  current_password: string;
  password: string;
  password_confirmation: string;
}

export interface ResetPasswordPayload {
  token: string;
  email: string;
  password: string;
  password_confirmation: string;
}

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
  changePassword(payload: ChangePasswordPayload) {
    return apiRequest<{ message: string }>("/auth/password", {
      method: "PUT",
      module: "auth",
      body: payload,
    });
  },
  forgotPassword(email: string) {
    return apiRequest<{ message: string; mock_reset_token?: string }>("/auth/forgot-password", {
      method: "POST",
      module: "auth",
      body: { email },
    });
  },
  resetPassword(payload: ResetPasswordPayload) {
    return apiRequest<{ message: string }>("/auth/reset-password", {
      method: "POST",
      module: "auth",
      body: payload,
    });
  },
};
