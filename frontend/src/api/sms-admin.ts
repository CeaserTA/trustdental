import { apiRequest } from "@/api/client";
import type {
  AffectedAppointment,
  AuditLogEntry,
  ClinicSettings,
  SingleResponse,
  SmsAutomations,
  SmsMessage,
  SmsTemplate,
} from "@/api/types";

export const smsAdminApi = {
  listTemplates() {
    return apiRequest<{ data: SmsTemplate[] }>("/sms/templates", {
      method: "GET",
      module: "sms",
    });
  },
  updateTemplate(id: number, payload: { name: string; body: string; is_active: boolean }) {
    return apiRequest<SingleResponse<SmsTemplate>>(`/sms/templates/${id}`, {
      method: "PUT",
      module: "sms",
      body: payload,
    });
  },
  listMessages(params: { patient_id?: number; status?: string; search?: string } = {}) {
    return apiRequest<{ data: SmsMessage[] }>("/sms/messages", {
      method: "GET",
      module: "sms",
      query: { ...params },
    });
  },
  sendMessage(payload: { patient_id?: number | null; phone: string; body: string }) {
    return apiRequest<SingleResponse<SmsMessage>>("/sms/messages", {
      method: "POST",
      module: "sms",
      body: payload,
    });
  },
  resendMessage(id: number) {
    return apiRequest<SingleResponse<SmsMessage>>(`/sms/messages/${id}/resend`, {
      method: "POST",
      module: "sms",
    });
  },
  getAutomations() {
    return apiRequest<SingleResponse<SmsAutomations>>("/sms/automations", {
      method: "GET",
      module: "sms",
    });
  },
  updateAutomations(payload: SmsAutomations) {
    return apiRequest<SingleResponse<SmsAutomations>>("/sms/automations", {
      method: "PUT",
      module: "sms",
      body: payload,
    });
  },
  togglePatientSmsOptOut(patientId: number, sms_opt_out: boolean) {
    return apiRequest<{ data: { sms_opt_out: boolean } }>(`/patients/${patientId}/sms-opt-out`, {
      method: "PATCH",
      module: "sms",
      body: { sms_opt_out },
    });
  },
  listAuditLogs(params: { action?: string; auditable_type?: string; search?: string } = {}) {
    return apiRequest<{ data: AuditLogEntry[] }>("/audit-logs", {
      method: "GET",
      module: "audit",
      query: { ...params },
    });
  },
  updateSettings(payload: ClinicSettings) {
    return apiRequest<
      SingleResponse<ClinicSettings> & { affected_appointments?: AffectedAppointment[] }
    >("/settings", {
      method: "PUT",
      module: "settings",
      body: payload,
    });
  },
};
