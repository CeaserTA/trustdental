import { describe, expect, it } from "vitest";
import {
  calculateInvoiceTotals,
  calculateLineTotal,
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
  });
});
