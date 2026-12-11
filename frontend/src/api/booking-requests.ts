import { apiRequest, isModuleMocked } from "@/api/client";
import type { PaginatedResponse, Patient, SingleResponse } from "@/api/types";

export const bookingStatuses = ["new", "confirmed", "alternative_proposed", "declined", "spam", "expired"] as const;
export type BookingStatus = typeof bookingStatuses[number];
export const bookingStatusLabels: Record<BookingStatus, string> = {
  new: "New", confirmed: "Confirmed", alternative_proposed: "Alternative proposed",
  declined: "Declined", spam: "Spam", expired: "Expired",
};
export const declineReasons = ["No suitable time", "Service unavailable", "Duplicate request", "Other"] as const;

export interface BookingRequest {
  id: number;
  reference: string;
  status: BookingStatus;
  full_name: string;
  phone: string;
  email: string | null;
  service_id: number;
  service_name: string;
  preferred_dentist_id: number | null;
  preferred_dentist_name: string | null;
  preferred_starts_at: string;
  is_returning_patient: "yes" | "no" | "unsure" | null;
  insurance_provider_id: number | null;
  insurance_provider_name: string | null;
  insurance_other: string | null;
  reason: string | null;
  consent_text_version: number;
  consent_given_at: string;
  created_at: string;
  proposed_starts_at: string | null;
  proposed_dentist_id: number | null;
  staff_note: string | null;
  decline_reason: string | null;
  handled_at: string | null;
  handled_by: number | null;
  appointment_id: number | null;
  confirmed_starts_at?: string | null;
  patient_id: number | null;
}

export interface BookingDetail extends BookingRequest {
  possible_patients: Pick<Patient, "id" | "full_name" | "patient_number" | "phone">[];
}

export type NewBookingPatient = Pick<Patient, "first_name" | "last_name" | "date_of_birth" | "gender">;
export type BookingTime = { dentist_id: number; starts_at: string };
export type BookingAction =
  | { kind: "confirm"; data: BookingTime & ({ patient_id: number } | { new_patient: NewBookingPatient }) }
  | { kind: "propose"; data: BookingTime & { message: string } }
  | { kind: "decline"; data: { reason: string; note: string } }
  | { kind: "spam" };

type BookingFilters = { status?: BookingStatus; search?: string; date?: string; page?: number; per_page?: number };
export type BookingList = PaginatedResponse<BookingRequest> & { counts: Record<BookingStatus | "all", number> };

export function bookingPreviewEnabled() {
  return import.meta.env.DEV && (["auth", "booking-requests", "appointments", "patients", "billing"] as const).every(isModuleMocked);
}

export function bookingRequestsEnabled() {
  return !isModuleMocked("booking-requests") || bookingPreviewEnabled();
}

export const newBookingCountKey = ["booking-requests", "new-count"] as const;
export const bookingRequestsApi = {
  list(filters: BookingFilters = {}) {
    return apiRequest<BookingList>("/booking-requests", { module: "booking-requests", query: filters });
  },
  detail(id: number) {
    return apiRequest<SingleResponse<BookingDetail>>(`/booking-requests/${id}`, { module: "booking-requests" });
  },
  act(id: number, action: BookingAction) {
    return apiRequest<SingleResponse<BookingDetail>>(`/booking-requests/${id}/${action.kind}`, {
      method: "POST", module: "booking-requests", body: action.kind === "spam" ? undefined : action.data,
    });
  },
};
