import { apiRequest } from "@/api/client";
import type { PaginatedResponse, SingleResponse, User } from "@/api/types";
import type { Role } from "@/lib/permissions";

export interface UserListParams {
  page?: number;
  per_page?: number;
  search?: string;
  role?: Role | "all";
  is_active?: "all" | "active" | "inactive";
  sort?: string;
}

export interface CreateUserPayload {
  name: string;
  email: string;
  phone: string;
  role: Role;
  password?: string;
}

export interface CreateUserResponse {
  data: User;
  invite_link?: string | null;
  invite_expires_at?: string | null;
  email_sent?: boolean;
}

export interface PendingUserInvite {
  id: number;
  user_id: number;
  user_name: string;
  user_email: string;
  user_role: Role;
  invite_link: string;
  expires_at: string;
  created_at: string;
}

export interface UpdateUserPayload {
  name: string;
  email: string;
  phone: string;
  role: Role;
}

export const usersApi = {
  list(params: UserListParams = {}) {
    return apiRequest<PaginatedResponse<User>>("/users", {
      method: "GET",
      module: "users",
      query: { ...params },
    });
  },
  get(id: number) {
    return apiRequest<SingleResponse<User>>(`/users/${id}`, {
      method: "GET",
      module: "users",
    });
  },
  create(payload: CreateUserPayload) {
    return apiRequest<CreateUserResponse>("/users", {
      method: "POST",
      module: "users",
      body: payload,
    });
  },
  pendingInvites() {
    return apiRequest<{ data: PendingUserInvite[] }>("/users/pending-invites", {
      method: "GET",
      module: "users",
    });
  },
  update(id: number, payload: UpdateUserPayload) {
    return apiRequest<SingleResponse<User>>(`/users/${id}`, {
      method: "PUT",
      module: "users",
      body: payload,
    });
  },
  deactivate(id: number) {
    return apiRequest<SingleResponse<User>>(`/users/${id}/deactivate`, {
      method: "POST",
      module: "users",
    });
  },
  activate(id: number) {
    return apiRequest<SingleResponse<User>>(`/users/${id}/activate`, {
      method: "POST",
      module: "users",
    });
  },
  resetPassword(id: number, password: string) {
    return apiRequest<{ message: string }>(`/users/${id}/reset-password`, {
      method: "POST",
      module: "users",
      body: { password },
    });
  },
};
