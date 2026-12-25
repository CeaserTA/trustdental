import { apiRequest } from "@/api/client";
import type {
  ClaimSubmissionMethod,
  CoveragePreviewResult,
  InsuranceProvider,
  InsuranceRelationship,
  InsuranceVisitFormRecord,
  InsuranceVisitFormSummary,
  InsurerRuleCoverage,
  InsurerServiceRule,
  Invoice,
  InvoiceType,
  PaginatedResponse,
  PatientInsurance,
  Payment,
  PaymentMethod,
  ResolvedServiceRule,
  ServiceItem,
  SingleResponse,
  UnsignedInsuranceFormRow,
} from "@/api/types";

export interface InvoiceListParams {
  page?: number;
  per_page?: number;
  search?: string;
  patient_id?: number;
  status?: string;
  invoice_type?: InvoiceType | string;
  outstanding_only?: boolean;
  insured_only?: boolean;
}

export interface CreateInvoicePayload {
  patient_id: number;
  visit_id?: number | null;
  due_date?: string;
  discount_amount?: number;
  discount_reason?: string | null;
  apply_insurance?: boolean;
  insurance_mode?: "computed" | "manual";
  manual_reason?: string | null;
  insurance_amount?: number;
  insurance_provider_name?: string | null;
  insurance_provider_id?: number | null;
  patient_insurance_id?: number | null;
  items: Array<{
    service_id?: number | null;
    treatment_plan_item_id?: number | null;
    description: string;
    tooth_number?: string | null;
    quantity: number;
    unit_price: number;
  }>;
}

export interface RecordPaymentPayload {
  amount: number;
  method: PaymentMethod;
  reference?: string | null;
  paid_at?: string;
  notes?: string | null;
}

export interface SaveInsuranceProviderPayload {
  name: string;
  contact: string;
  notes?: string | null;
  is_active?: boolean;
  covers_consultation?: boolean;
  default_copay_percent?: number;
  covers_medicines?: boolean;
  claim_submission_method?: ClaimSubmissionMethod | null;
  claim_email?: string | null;
  portal_url?: string | null;
  payment_terms_days?: number | null;
  claim_notes?: string | null;
}

export interface SaveInsurerServiceRulePayload {
  service_id?: number | null;
  category?: string | null;
  coverage: InsurerRuleCoverage;
  notes?: string | null;
}

export interface SavePatientInsurancePayload {
  insurance_provider_id: number;
  member_number: string;
  policy_number?: string | null;
  coverage_notes?: string | null;
  relationship_to_principal?: InsuranceRelationship;
  principal_name?: string | null;
  principal_member_number?: string | null;
  employer_name?: string | null;
  scheme_name?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  copay_percent_override?: number | null;
  is_active?: boolean;
  reason?: string | null;
}

export const billingApi = {
  listInvoices(params: InvoiceListParams = {}) {
    return apiRequest<PaginatedResponse<Invoice>>("/invoices", {
      method: "GET",
      module: "billing",
      query: { ...params },
    });
  },
  getInvoice(id: number) {
    return apiRequest<SingleResponse<Invoice>>(`/invoices/${id}`, {
      method: "GET",
      module: "billing",
    });
  },
  createInvoice(payload: CreateInvoicePayload) {
    return apiRequest<SingleResponse<Invoice>>("/invoices", {
      method: "POST",
      module: "billing",
      body: payload,
    });
  },
  previewInvoiceCoverage(payload: {
    patient_id: number;
    patient_insurance_id: number | null;
    discount_amount?: number;
    items: Array<{
      service_id?: number | null;
      description: string;
      quantity: number;
      unit_price: number;
    }>;
  }) {
    return apiRequest<SingleResponse<CoveragePreviewResult>>("/invoices/preview-coverage", {
      method: "POST",
      module: "billing",
      body: payload,
    });
  },
  getVisitInsuranceForm(visitId: number) {
    return apiRequest<SingleResponse<InsuranceVisitFormSummary>>(
      `/visits/${visitId}/insurance-form`,
      { method: "GET", module: "billing" }
    );
  },
  markInsuranceFormSigned(
    visitId: number,
    payload: {
      signer_type: "patient" | "guardian";
      guardian_name?: string;
      guardian_relationship?: string;
      guardian_phone?: string;
      signed_at?: string;
      scan?: File | null;
    }
  ) {
    if (payload.scan) {
      const formData = new FormData();
      formData.append("signer_type", payload.signer_type);
      if (payload.guardian_name) formData.append("guardian_name", payload.guardian_name);
      if (payload.guardian_relationship) {
        formData.append("guardian_relationship", payload.guardian_relationship);
      }
      if (payload.guardian_phone) formData.append("guardian_phone", payload.guardian_phone);
      if (payload.signed_at) formData.append("signed_at", payload.signed_at);
      formData.append("scan", payload.scan);
      return apiRequest<{ data: InsuranceVisitFormSummary; form: InsuranceVisitFormRecord }>(
        `/visits/${visitId}/insurance-form/mark-signed`,
        {
          method: "POST",
          module: "billing",
          body: formData,
        }
      );
    }
    return apiRequest<{ data: InsuranceVisitFormSummary; form: InsuranceVisitFormRecord }>(
      `/visits/${visitId}/insurance-form/mark-signed`,
      {
        method: "POST",
        module: "billing",
        body: {
          signer_type: payload.signer_type,
          guardian_name: payload.guardian_name || null,
          guardian_relationship: payload.guardian_relationship || null,
          guardian_phone: payload.guardian_phone || null,
          signed_at: payload.signed_at || null,
        },
      }
    );
  },
  voidInsuranceForm(visitId: number, reason: string) {
    return apiRequest<SingleResponse<InsuranceVisitFormSummary>>(
      `/visits/${visitId}/insurance-form/void`,
      {
        method: "POST",
        module: "billing",
        body: { reason },
      }
    );
  },
  listUnsignedInsuranceForms(params?: { from?: string; to?: string; provider_id?: number }) {
    return apiRequest<{
      data: UnsignedInsuranceFormRow[];
      meta: { count: number; status: string; total_insurer_amount?: number };
    }>("/insurance-forms", {
      method: "GET",
      module: "billing",
      query: { status: "unsigned", ...(params ?? {}) },
    });
  },
  voidInvoice(id: number, reason: string) {
    return apiRequest<SingleResponse<Invoice>>(`/invoices/${id}/void`, {
      method: "POST",
      module: "billing",
      body: { reason },
    });
  },
  recordPayment(invoiceId: number, payload: RecordPaymentPayload) {
    return apiRequest<SingleResponse<{ invoice: Invoice; payment: Payment }>>(
      `/invoices/${invoiceId}/payments`,
      {
        method: "POST",
        module: "billing",
        body: payload,
      }
    );
  },
  reversePayment(paymentId: number, reason: string) {
    return apiRequest<SingleResponse<Invoice>>(`/payments/${paymentId}/reverse`, {
      method: "POST",
      module: "billing",
      body: { reason },
    });
  },
  createService(payload: Omit<ServiceItem, "id">) {
    return apiRequest<SingleResponse<ServiceItem>>("/services", {
      method: "POST",
      module: "billing",
      body: payload,
    });
  },
  updateService(id: number, payload: Partial<Omit<ServiceItem, "id">>) {
    return apiRequest<SingleResponse<ServiceItem>>(`/services/${id}`, {
      method: "PUT",
      module: "billing",
      body: payload,
    });
  },
  toggleServiceOutOfStock(id: number, outOfStock?: boolean) {
    return apiRequest<SingleResponse<ServiceItem>>(`/services/${id}/out-of-stock`, {
      method: "PATCH",
      module: "billing",
      body: outOfStock !== undefined ? { out_of_stock: outOfStock } : {},
    });
  },
  listInsuranceProviders(params?: { is_active?: boolean }) {
    return apiRequest<{ data: InsuranceProvider[] }>("/insurance-providers", {
      method: "GET",
      module: "billing",
      query: params ? { ...params } : undefined,
    });
  },
  createInsuranceProvider(payload: SaveInsuranceProviderPayload) {
    return apiRequest<SingleResponse<InsuranceProvider>>("/insurance-providers", {
      method: "POST",
      module: "billing",
      body: payload,
    });
  },
  updateInsuranceProvider(id: number, payload: Partial<SaveInsuranceProviderPayload>) {
    return apiRequest<SingleResponse<InsuranceProvider>>(`/insurance-providers/${id}`, {
      method: "PUT",
      module: "billing",
      body: payload,
    });
  },
  listProviderRules(providerId: number) {
    return apiRequest<{ data: InsurerServiceRule[] }>(
      `/insurance-providers/${providerId}/service-rules`,
      {
        method: "GET",
        module: "billing",
      }
    );
  },
  createProviderRule(providerId: number, payload: SaveInsurerServiceRulePayload) {
    return apiRequest<SingleResponse<InsurerServiceRule>>(
      `/insurance-providers/${providerId}/service-rules`,
      {
        method: "POST",
        module: "billing",
        body: payload,
      }
    );
  },
  updateProviderRule(
    providerId: number,
    ruleId: number,
    payload: Partial<SaveInsurerServiceRulePayload>
  ) {
    return apiRequest<SingleResponse<InsurerServiceRule>>(
      `/insurance-providers/${providerId}/service-rules/${ruleId}`,
      {
        method: "PUT",
        module: "billing",
        body: payload,
      }
    );
  },
  deleteProviderRule(providerId: number, ruleId: number) {
    return apiRequest<void>(`/insurance-providers/${providerId}/service-rules/${ruleId}`, {
      method: "DELETE",
      module: "billing",
    });
  },
  resolveProviderRule(providerId: number, serviceId: number) {
    return apiRequest<SingleResponse<ResolvedServiceRule>>(
      `/insurance-providers/${providerId}/service-rules/resolve`,
      {
        method: "GET",
        module: "billing",
        query: { service_id: serviceId },
      }
    );
  },
  listPatientInsurances(patientId: number) {
    return apiRequest<{ data: PatientInsurance[] }>(`/patients/${patientId}/insurances`, {
      method: "GET",
      module: "billing",
    });
  },
  addPatientInsurance(patientId: number, payload: SavePatientInsurancePayload) {
    return apiRequest<SingleResponse<PatientInsurance>>(`/patients/${patientId}/insurances`, {
      method: "POST",
      module: "billing",
      body: payload,
    });
  },
  updatePatientInsurance(
    patientId: number,
    insuranceId: number,
    payload: Partial<SavePatientInsurancePayload>
  ) {
    return apiRequest<SingleResponse<PatientInsurance>>(
      `/patients/${patientId}/insurances/${insuranceId}`,
      {
        method: "PUT",
        module: "billing",
        body: payload,
      }
    );
  },
  verifyPatientInsurance(patientId: number, insuranceId: number, note: string) {
    return apiRequest<SingleResponse<PatientInsurance>>(
      `/patients/${patientId}/insurances/${insuranceId}/verify`,
      {
        method: "POST",
        module: "billing",
        body: { note },
      }
    );
  },
  rejectPatientInsuranceVerification(patientId: number, insuranceId: number, note: string) {
    return apiRequest<SingleResponse<PatientInsurance>>(
      `/patients/${patientId}/insurances/${insuranceId}/reject-verification`,
      {
        method: "POST",
        module: "billing",
        body: { note },
      }
    );
  },
};
