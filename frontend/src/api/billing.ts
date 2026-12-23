import { apiRequest } from "@/api/client";
import type {
  InsuranceProvider,
  Invoice,
  InvoiceType,
  PaginatedResponse,
  PatientInsurance,
  Payment,
  PaymentMethod,
  ServiceItem,
  SingleResponse,
} from "@/api/types";

export interface InvoiceListParams {
  page?: number;
  per_page?: number;
  search?: string;
  patient_id?: number;
  status?: string;
  invoice_type?: InvoiceType | string;
  outstanding_only?: boolean;
}

export interface CreateInvoicePayload {
  patient_id: number;
  visit_id?: number | null;
  due_date?: string;
  discount_amount?: number;
  discount_reason?: string | null;
  insurance_amount?: number;
  insurance_provider_name?: string | null;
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
  listInsuranceProviders() {
    return apiRequest<{ data: InsuranceProvider[] }>("/insurance-providers", {
      method: "GET",
      module: "billing",
    });
  },
  createInsuranceProvider(payload: Omit<InsuranceProvider, "id">) {
    return apiRequest<SingleResponse<InsuranceProvider>>("/insurance-providers", {
      method: "POST",
      module: "billing",
      body: payload,
    });
  },
  updateInsuranceProvider(
    id: number,
    payload: Partial<Pick<InsuranceProvider, "name" | "contact" | "notes" | "is_active" | "covers_consultation">>
  ) {
    return apiRequest<SingleResponse<InsuranceProvider>>(`/insurance-providers/${id}`, {
      method: "PUT",
      module: "billing",
      body: payload,
    });
  },
  listPatientInsurances(patientId: number) {
    return apiRequest<{ data: PatientInsurance[] }>(`/patients/${patientId}/insurances`, {
      method: "GET",
      module: "billing",
    });
  },
  addPatientInsurance(
    patientId: number,
    payload: {
      insurance_provider_id: number;
      member_number: string;
      policy_number?: string | null;
      coverage_notes?: string | null;
    }
  ) {
    return apiRequest<SingleResponse<PatientInsurance>>(`/patients/${patientId}/insurances`, {
      method: "POST",
      module: "billing",
      body: payload,
    });
  },
};
