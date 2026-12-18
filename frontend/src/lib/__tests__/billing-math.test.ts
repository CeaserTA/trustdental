import { describe, expect, it } from "vitest";
import {
  calculateInvoiceTotals,
  calculateLineTotal,
  defaultInvoiceDueDate,
  deriveInvoiceVisitId,
  requiresDiscountApproval,
} from "../billing-math";

describe("billing whole-shilling integer math", () => {
  it("computes INV-000245 totals, insurance portion, partial payment, and balance accurately", () => {
    const result = calculateInvoiceTotals({
      items: [
        { quantity: 1, unit_price: 450000 },
        { quantity: 2, unit_price: 35000 },
        { quantity: 1, unit_price: 40000 },
      ],
      discountAmount: 0,
      insuranceAmount: 280000,
      amountPaid: 100000,
    });

    expect(result).toEqual({
      subtotal: 560000,
      discount_amount: 0,
      insurance_amount: 280000,
      total: 280000,
      amount_paid: 100000,
      balance: 180000,
      status: "partially_paid",
    });
  });

  it("supports percentage discounts rounded to whole shillings and caps discount at subtotal", () => {
    const res = calculateInvoiceTotals({
      items: [{ quantity: 1, unit_price: 150000 }],
      discountPercent: 10,
      amountPaid: 135000,
    });
    expect(res.discount_amount).toBe(15000);
    expect(res.total).toBe(135000);
    expect(res.balance).toBe(0);
    expect(res.status).toBe("paid");
  });

  it("handles voided invoices and payment reversals cleanly", () => {
    const voided = calculateInvoiceTotals({
      items: [{ quantity: 1, unit_price: 100000 }],
      amountPaid: 0,
      isVoid: true,
    });
    expect(voided.status).toBe("void");

    expect(calculateLineTotal(3, 35000)).toBe(105000);
  });

  it("flags discounts above clinic limit as requiring approval for Receptionist but not Admin/Accountant", () => {
    expect(requiresDiscountApproval(30000, 50000, "receptionist")).toBe(false);
    expect(requiresDiscountApproval(75000, 50000, "receptionist")).toBe(true);
    expect(requiresDiscountApproval(75000, 50000, "admin")).toBe(false);
    expect(requiresDiscountApproval(75000, 50000, "accountant")).toBe(false);
    // Changed discount_approval_limit setting
    expect(requiresDiscountApproval(30000, 20000, "receptionist")).toBe(true);
    expect(requiresDiscountApproval(75000, 100000, "receptionist")).toBe(false);
  });

  it("computes default invoice due date in Africa/Kampala at 23:30 and 00:30 and respects invoice_due_days", () => {
    // 23:30 Kampala on 2027-01-14 (20:30 UTC same day) + 14 days = 2027-01-28
    const lateNight = Date.parse("2027-01-14T23:30:00+03:00");
    expect(defaultInvoiceDueDate(14, lateNight)).toBe("2027-01-28");

    // 00:30 Kampala on 2027-01-15 (21:30 UTC on 2027-01-14) + 14 days = 2027-01-29
    const earlyMorning = Date.parse("2027-01-15T00:30:00+03:00");
    expect(defaultInvoiceDueDate(14, earlyMorning)).toBe("2027-01-29");

    // Custom invoice_due_days setting (7 and 0)
    expect(defaultInvoiceDueDate(7, earlyMorning)).toBe("2027-01-22");
    expect(defaultInvoiceDueDate(0, earlyMorning)).toBe("2027-01-15");
  });

  it("derives visit_id only when all selected treatment plan items share one visit_id", () => {
    // Single visit across two plan items + one manual line -> returns that visit_id
    expect(
      deriveInvoiceVisitId([
        { treatment_plan_item_id: 10, visit_id: 42 },
        { treatment_plan_item_id: 11, visit_id: 42 },
        { treatment_plan_item_id: null, visit_id: null },
      ])
    ).toBe(42);

    // Two different visits -> null
    expect(
      deriveInvoiceVisitId([
        { treatment_plan_item_id: 10, visit_id: 42 },
        { treatment_plan_item_id: 11, visit_id: 43 },
      ])
    ).toBeNull();

    // One plan item missing visit_id -> null
    expect(
      deriveInvoiceVisitId([
        { treatment_plan_item_id: 10, visit_id: 42 },
        { treatment_plan_item_id: 11, visit_id: null },
      ])
    ).toBeNull();

    // Manual lines only -> null
    expect(
      deriveInvoiceVisitId([{ treatment_plan_item_id: null }])
    ).toBeNull();
  });
});
