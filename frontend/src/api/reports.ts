import { apiRequest } from "@/api/client";
import type {
  ConsultationExceptionsReport,
  Expense,
  ExpenseCategory,
  PaymentMethod,
  SingleResponse,
} from "@/api/types";
import type { ReportSummary } from "@/lib/report-utils";

export interface CreateExpensePayload {
  expense_category_id: number;
  description: string;
  amount: number;
  expense_date: string;
  payment_method: PaymentMethod;
  reference?: string | null;
}

export const reportsApi = {
  listExpenseCategories() {
    return apiRequest<{ data: ExpenseCategory[] }>("/expense-categories", {
      method: "GET",
      module: "expenses",
    });
  },
  createExpenseCategory(name: string) {
    return apiRequest<SingleResponse<ExpenseCategory>>("/expense-categories", {
      method: "POST",
      module: "expenses",
      body: { name },
    });
  },
  listExpenses(params: { from?: string; to?: string; expense_category_id?: number } = {}) {
    return apiRequest<{ data: Expense[] }>("/expenses", {
      method: "GET",
      module: "expenses",
      query: { ...params },
    });
  },
  createExpense(payload: CreateExpensePayload) {
    return apiRequest<SingleResponse<Expense>>("/expenses", {
      method: "POST",
      module: "expenses",
      body: payload,
    });
  },
  deleteExpense(id: number) {
    return apiRequest<void>(`/expenses/${id}`, {
      method: "DELETE",
      module: "expenses",
    });
  },
  getSummary(from: string, to: string) {
    return apiRequest<{ data: ReportSummary }>("/reports/profit-loss", {
      method: "GET",
      module: "reports",
      query: { from, to },
    });
  },
  getConsultationExceptions(from: string, to: string) {
    return apiRequest<{ data: ConsultationExceptionsReport }>("/reports/consultation-exceptions", {
      method: "GET",
      module: "reports",
      query: { from, to },
    });
  },
};
