import type { Expense, Invoice, PaymentMethod } from "@/api/types";

export interface ReportSummary {
  totalIncome: number;
  totalExpenses: number;
  netIncome: number;
  totalOutstanding: number;
  byMethod: Array<{ method: PaymentMethod; count: number; total: number }>;
  byService: Array<{ service: string; quantity: number; total: number }>;
  byExpenseCategory: Array<{ category: string; count: number; total: number }>;
  dailyRevenue: Array<{ date: string; paymentsCount: number; total: number }>;
}

/**
 * Computes exact whole-shilling financial report totals from underlying
 * invoices/payments and expenses within [from, to].
 */
export function computeFinancialReports(
  invoices: Invoice[],
  expenses: Expense[],
  from: string,
  to: string
): ReportSummary {
  const inRange = (iso: string) => {
    const d = iso.slice(0, 10);
    return (!from || d >= from) && (!to || d <= to);
  };

  const payments = invoices
    .filter((i) => i.status !== "void")
    .flatMap((i) => i.payments)
    .filter((p) => inRange(p.paid_at));

  const filteredExpenses = expenses.filter((e) => inRange(e.expense_date));

  const totalIncome = payments.reduce((sum, p) => sum + p.amount, 0);
  const totalExpenses = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalOutstanding = invoices
    .filter((i) => i.status !== "void" && i.balance > 0)
    .reduce((sum, i) => sum + i.balance, 0);

  // Income by method
  const methodMap = new Map<PaymentMethod, { count: number; total: number }>();
  for (const p of payments) {
    const prev = methodMap.get(p.method) ?? { count: 0, total: 0 };
    methodMap.set(p.method, { count: prev.count + 1, total: prev.total + p.amount });
  }
  const byMethod = Array.from(methodMap.entries()).map(([method, stats]) => ({
    method,
    ...stats,
  }));

  // Income by service (from non-void invoices issued in range)
  const serviceMap = new Map<string, { quantity: number; total: number }>();
  for (const inv of invoices) {
    if (inv.status === "void" || !inRange(inv.issued_at)) continue;
    for (const item of inv.items) {
      const prev = serviceMap.get(item.description) ?? { quantity: 0, total: 0 };
      serviceMap.set(item.description, {
        quantity: prev.quantity + item.quantity,
        total: prev.total + item.line_total,
      });
    }
  }
  const byService = Array.from(serviceMap.entries())
    .map(([service, stats]) => ({ service, ...stats }))
    .sort((a, b) => b.total - a.total);

  // Expenses by category
  const expMap = new Map<string, { count: number; total: number }>();
  for (const exp of filteredExpenses) {
    const prev = expMap.get(exp.category_name) ?? { count: 0, total: 0 };
    expMap.set(exp.category_name, { count: prev.count + 1, total: prev.total + exp.amount });
  }
  const byExpenseCategory = Array.from(expMap.entries())
    .map(([category, stats]) => ({ category, ...stats }))
    .sort((a, b) => b.total - a.total);

  // Daily revenue
  const dayMap = new Map<string, { paymentsCount: number; total: number }>();
  for (const p of payments) {
    const day = p.paid_at.slice(0, 10);
    const prev = dayMap.get(day) ?? { paymentsCount: 0, total: 0 };
    dayMap.set(day, { paymentsCount: prev.paymentsCount + 1, total: prev.total + p.amount });
  }
  const dailyRevenue = Array.from(dayMap.entries())
    .map(([date, stats]) => ({ date, ...stats }))
    .sort((a, b) => b.date.localeCompare(a.date));

  return {
    totalIncome,
    totalExpenses,
    netIncome: totalIncome - totalExpenses,
    totalOutstanding,
    byMethod,
    byService,
    byExpenseCategory,
    dailyRevenue,
  };
}

export function exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (cell: string | number) => {
    const s = String(cell ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const csv = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join(
    "\n"
  );
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
