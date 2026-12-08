import { describe, expect, it } from "vitest";
import type { Expense, Invoice } from "@/api/types";
import { computeFinancialReports } from "../report-utils";

const INVOICES: Invoice[] = [
  {
    id: 1,
    invoice_number: "INV-000245",
    patient_id: 101,
    patient_name: "Namukasa Grace",
    patient_number: "TD-000123",
    visit_id: null,
    issued_at: "2026-11-24T10:10:00+03:00",
    due_date: "2026-12-15",
    subtotal: 280000,
    discount_amount: 0,
    discount_reason: null,
    insurance_amount: 0,
    total: 280000,
    amount_paid: 100000,
    balance: 180000,
    status: "partially_paid",
    items: [
      {
        id: 1,
        service_id: 5,
        treatment_plan_item_id: null,
        description: "Root canal therapy",
        tooth_number: "36",
        quantity: 1,
        unit_price: 280000,
        line_total: 280000,
      },
    ],
    payments: [
      {
        id: 1,
        receipt_number: "RCP-000812",
        invoice_id: 1,
        patient_id: 101,
        amount: 100000,
        method: "mobile_money",
        reference: null,
        paid_at: "2026-11-24T10:15:00+03:00",
        received_by: 3,
        received_by_name: "Nakato Brenda",
        notes: null,
      },
    ],
  },
  {
    id: 2,
    invoice_number: "INV-000246",
    patient_id: 103,
    patient_name: "Kato Emmanuel",
    patient_number: "TD-000118",
    visit_id: null,
    issued_at: "2026-12-08T09:05:00+03:00",
    due_date: "2026-12-22",
    subtotal: 120000,
    discount_amount: 0,
    discount_reason: null,
    insurance_amount: 0,
    total: 120000,
    amount_paid: 120000,
    balance: 0,
    status: "paid",
    items: [
      {
        id: 2,
        service_id: 3,
        treatment_plan_item_id: null,
        description: "Routine scaling & polishing",
        tooth_number: null,
        quantity: 1,
        unit_price: 120000,
        line_total: 120000,
      },
    ],
    payments: [
      {
        id: 2,
        receipt_number: "RCP-000813",
        invoice_id: 2,
        patient_id: 103,
        amount: 120000,
        method: "cash",
        reference: null,
        paid_at: "2026-12-08T09:10:00+03:00",
        received_by: 3,
        received_by_name: "Nakato Brenda",
        notes: null,
      },
    ],
  },
];

const EXPENSES: Expense[] = [
  {
    id: 1,
    expense_category_id: 1,
    category_name: "Dental supplies",
    description: "Composite syringes & gloves",
    amount: 85000,
    expense_date: "2026-12-01",
    payment_method: "mobile_money",
    reference: null,
    recorded_by: 4,
    recorded_by_name: "Mugisha Ronald",
  },
];

describe("financial report aggregations", () => {
  it("matches underlying payments, expenses, net income, and outstanding balances", () => {
    const report = computeFinancialReports(INVOICES, EXPENSES, "2026-11-01", "2026-12-31");
    expect(report.totalIncome).toBe(220000);
    expect(report.totalExpenses).toBe(85000);
    expect(report.netIncome).toBe(135000);
    expect(report.totalOutstanding).toBe(180000);
    expect(report.byMethod).toHaveLength(2);
    expect(report.byExpenseCategory[0]).toEqual({
      category: "Dental supplies",
      count: 1,
      total: 85000,
    });
  });

  it("filters strictly by date range", () => {
    const decOnly = computeFinancialReports(INVOICES, EXPENSES, "2026-12-01", "2026-12-31");
    expect(decOnly.totalIncome).toBe(120000);
    expect(decOnly.totalExpenses).toBe(85000);
    expect(decOnly.netIncome).toBe(35000);
  });
});
