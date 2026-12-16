import { apiRequest } from "@/api/client";
import type {
  DentalHistory,
  EmergencyContact,
  MedicalHistory,
  PaginatedResponse,
  Patient,
  PatientAgeGroupKey,
  PatientDataQualityReport,
  PatientDetail,
  PatientGenderFilterKey,
  PatientInsightsData,
  PatientInsightsGranularity,
  PatientInsightsRange,
  PatientSummaryData,
  RegistrationSource,
  SingleResponse,
} from "@/api/types";

export interface PatientListParams {
  page?: number;
  per_page?: number;
  search?: string;
  balance?: "all" | "outstanding" | "gt0" | "clear";
  last_visit?: "any" | "30d" | "6m";
  recall?: "all" | "due";
  upcoming?: "all" | "none";
  insurance?: "all" | "insured" | "self_pay";
  registered?: "all" | "this_month";
  registered_from?: string;
  registered_to?: string;
  registration_source?: "all" | RegistrationSource;
  age_group?: "all" | PatientAgeGroupKey;
  gender?: "all" | PatientGenderFilterKey;
  sort?: string;
}

export interface PatientUpsertPayload {
  first_name: string;
  last_name: string;
  date_of_birth: string;
  gender: "male" | "female" | "other";
  phone: string;
  alternative_phone?: string | null;
  email?: string | null;
  address?: string | null;
  district?: string | null;
  occupation?: string | null;
  national_id?: string | null;
  notes?: string | null;
  registration_source?: RegistrationSource;
}

export interface DuplicateMatch {
  id: number;
  patient_number: string;
  full_name: string;
  phone: string;
  date_of_birth: string;
  reason: string;
}

export interface EmergencyContactPayload {
  name: string;
  relationship: string;
  phone: string;
}

export interface MedicalHistoryPayload {
  allergies: string | null;
  current_medications: string | null;
  chronic_conditions: string | null;
  previous_surgeries: string | null;
  is_pregnant: boolean;
  smoker: boolean;
  other_notes: string | null;
}

export interface DentalHistoryPayload {
  last_dental_visit: string | null;
  chief_complaint_at_registration: string | null;
  previous_treatments: string | null;
  habits: string | null;
  notes: string | null;
}

export const patientsApi = {
  summary() {
    return apiRequest<SingleResponse<PatientSummaryData>>("/patients/summary", {
      method: "GET",
      module: "patients",
    });
  },
  insights(params: { range: PatientInsightsRange; granularity?: PatientInsightsGranularity }) {
    return apiRequest<SingleResponse<PatientInsightsData>>("/patients/insights", {
      method: "GET",
      module: "patients",
      query: { ...params },
    });
  },
  dataQuality() {
    return apiRequest<SingleResponse<PatientDataQualityReport>>("/patients/data-quality", {
      method: "GET",
      module: "patients",
    });
  },
  list(params: PatientListParams = {}) {
    return apiRequest<PaginatedResponse<Patient>>("/patients", {
      method: "GET",
      module: "patients",
      query: { ...params },
    });
  },
  get(id: number) {
    return apiRequest<SingleResponse<PatientDetail>>(`/patients/${id}`, {
      method: "GET",
      module: "patients",
    });
  },
  checkDuplicate(payload: { first_name: string; last_name: string; phone: string }) {
    return apiRequest<{ matches: DuplicateMatch[] }>("/patients/check-duplicate", {
      method: "POST",
      module: "patients",
      body: payload,
    });
  },
  create(payload: PatientUpsertPayload) {
    return apiRequest<SingleResponse<Patient>>("/patients", {
      method: "POST",
      module: "patients",
      body: payload,
    });
  },
  update(id: number, payload: PatientUpsertPayload) {
    return apiRequest<SingleResponse<Patient>>(`/patients/${id}`, {
      method: "PUT",
      module: "patients",
      body: payload,
    });
  },
  addEmergencyContact(patientId: number, payload: EmergencyContactPayload) {
    return apiRequest<SingleResponse<EmergencyContact>>(
      `/patients/${patientId}/emergency-contacts`,
      {
        method: "POST",
        module: "patients",
        body: payload,
      }
    );
  },
  updateEmergencyContact(
    patientId: number,
    contactId: number,
    payload: EmergencyContactPayload
  ) {
    return apiRequest<SingleResponse<EmergencyContact>>(
      `/patients/${patientId}/emergency-contacts/${contactId}`,
      {
        method: "PUT",
        module: "patients",
        body: payload,
      }
    );
  },
  deleteEmergencyContact(patientId: number, contactId: number) {
    return apiRequest<void>(`/patients/${patientId}/emergency-contacts/${contactId}`, {
      method: "DELETE",
      module: "patients",
    });
  },
  updateMedicalHistory(patientId: number, payload: MedicalHistoryPayload) {
    return apiRequest<SingleResponse<MedicalHistory>>(`/patients/${patientId}/medical-history`, {
      method: "PUT",
      module: "patients",
      body: payload,
    });
  },
  updateDentalHistory(patientId: number, payload: DentalHistoryPayload) {
    return apiRequest<SingleResponse<DentalHistory>>(`/patients/${patientId}/dental-history`, {
      method: "PUT",
      module: "patients",
      body: payload,
    });
  },
};
