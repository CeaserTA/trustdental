import type { ApiErrorPayload } from "@/api/types";
import { syncClinicClockFromHeader } from "@/lib/clinic-clock";

export type ApiModuleName =
  | "auth"
  | "users"
  | "patients"
  | "appointments"
  | "clinical"
  | "billing"
  | "expenses"
  | "reports"
  | "sms"
  | "audit"
  | "settings"
  | "dashboards"
  | "booking-requests"
  | "website";

export class ApiError extends Error {
  status: number;
  errors?: Record<string, string[]>;
  payload?: ApiErrorPayload;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message || "Request failed");
    this.name = "ApiError";
    this.status = status;
    this.errors = payload.errors;
    this.payload = payload;
  }
}

const DEFAULT_BASE_URL = "/api/v1";

function getMockedModules(): Set<string> {
  const raw = import.meta.env.VITE_MOCKED_MODULES ?? "";
  return new Set(
    raw
      .split(",")
      .map((s: string) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isModuleMocked(moduleName: ApiModuleName): boolean {
  const mocked = getMockedModules();
  return mocked.has("all") || mocked.has(moduleName);
}

export function hasAnyMockedModule(): boolean {
  return getMockedModules().size > 0;
}

function getBaseUrl(moduleName: ApiModuleName): string {
  if (isModuleMocked(moduleName)) {
    return DEFAULT_BASE_URL;
  }
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)
    ?.replace(/\s+/g, "")
    .trim();
  return configured || (import.meta.env.DEV ? "http://localhost:8000/api/v1" : DEFAULT_BASE_URL);
}

function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/XSRF-TOKEN=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: () => void) {
  unauthorizedHandler = handler;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  module: ApiModuleName;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
}

let csrfInitialized = false;

async function ensureCsrfCookie(baseUrl: string): Promise<void> {
  if (csrfInitialized || getCsrfToken()) {
    csrfInitialized = true;
    return;
  }
  const rootOrigin = new URL(baseUrl, window.location.origin).origin;
  await fetch(`${rootOrigin}/sanctum/csrf-cookie`, {
    method: "GET",
    credentials: "include",
  });
  csrfInitialized = true;
}

export async function apiRequest<T>(path: string, options: RequestOptions): Promise<T> {
  const { method = "GET", module, body, query } = options;
  const mocked = isModuleMocked(module);
  const baseUrl = getBaseUrl(module).replace(/\/$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;

  if (!mocked && method !== "GET") {
    await ensureCsrfCookie(baseUrl);
  }

  const url = new URL(`${baseUrl}${cleanPath}`, window.location.origin);
  if (query) {
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    });
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (body !== undefined && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const csrf = getCsrfToken();
  if (csrf && method !== "GET") {
    headers["X-XSRF-TOKEN"] = csrf;
  }

  const response = await fetch(url.toString(), {
    method,
    headers,
    credentials: "include",
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  });

  syncClinicClockFromHeader(response.headers.get("X-Clinic-Now"));

  if (response.status === 204) {
    return undefined as T;
  }

  const json = await response.json().catch(() => ({
    message: response.statusText || "Unexpected server response",
  }));

  if (!response.ok) {
    if (response.status === 401 && unauthorizedHandler && !cleanPath.startsWith("/auth/")) {
      unauthorizedHandler();
    }
    throw new ApiError(response.status, json as ApiErrorPayload);
  }

  return json as T;
}
