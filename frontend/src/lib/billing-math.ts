import type { InvoiceStatus } from "@/api/types";
import { getClinicNowMs, getClinicNowParts } from "@/lib/clinic-clock";
import { can, type Role } from "@/lib/permissions";

export interface LineItemMathInput {
  quantity: number;
  unit_price: number;
}

export interface InvoiceMathInput {
  items: LineItemMathInput[];
  discountAmount?: number;
  discountPercent?: number;
  insuranceAmount?: number;
  amountPaid?: number;
  isVoid?: boolean;
}

export interface InvoiceMathResult {
  subtotal: number;
  discount_amount: number;
  insurance_amount: number;
  total: number;
  amount_paid: number;
  balance: number;
  status: InvoiceStatus;
}

/**
 * Pure whole-shilling integer money math for Trust Dental.
 * Floats are never stored; percentages are rounded to the nearest whole UGX.
 */
export function calculateLineTotal(quantity: number, unitPrice: number): number {
  const q = Math.max(0, Math.round(quantity));
  const p = Math.max(0, Math.round(unitPrice));
  return q * p;
}

export function calculateInvoiceTotals(input: InvoiceMathInput): InvoiceMathResult {
  const subtotal = input.items.reduce(
    (sum, item) => sum + calculateLineTotal(item.quantity, item.unit_price),
    0
  );

  let discount = Math.max(0, Math.round(input.discountAmount ?? 0));
  if (discount === 0 && input.discountPercent && input.discountPercent > 0) {
    discount = Math.round((subtotal * Math.min(100, input.discountPercent)) / 100);
  }
  discount = Math.min(discount, subtotal);

  const afterDiscount = subtotal - discount;
  const insurance = Math.min(
    Math.max(0, Math.round(input.insuranceAmount ?? 0)),
    afterDiscount
  );

  const total = Math.max(0, afterDiscount - insurance);
  const amountPaid = Math.round(input.amountPaid ?? 0);
  const balance = Math.max(0, total - amountPaid);

  let status: InvoiceStatus = "issued";
  if (input.isVoid) {
    status = "void";
  } else if (total === 0 || balance === 0) {
    status = "paid";
  } else if (amountPaid > 0 && balance > 0) {
    status = "partially_paid";
  }

  return {
    subtotal,
    discount_amount: discount,
    insurance_amount: insurance,
    total,
    amount_paid: amountPaid,
    balance,
    status,
  };
}

export function requiresDiscountApproval(
  discountAmount: number,
  approvalLimit: number,
  role: Role | null | undefined
): boolean {
  if (discountAmount <= approvalLimit) return false;
  return !can(role, "billing.approve_discount");
}

/**
 * Compute default invoice due date (YYYY-MM-DD) as today in Africa/Kampala
 * plus `dueDays` (0..90), using the server-synced clinic clock.
 */
export function defaultInvoiceDueDate(
  dueDays = 14,
  nowMs: number = getClinicNowMs()
): string {
  const clampedDays = Math.max(0, Math.min(90, Math.round(dueDays)));
  const todayIso = getClinicNowParts(nowMs).date;
  const baseUtc = new Date(`${todayIso}T12:00:00Z`);
  baseUtc.setUTCDate(baseUtc.getUTCDate() + clampedDays);
  const y = baseUtc.getUTCFullYear();
  const m = String(baseUtc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(baseUtc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Derive visit_id for an invoice from selected completed treatment plan items.
 * Returns the visit_id only when at least one plan item is selected and EVERY
 * selected plan item has the same non-null visit_id; otherwise returns null.
 */
export function deriveInvoiceVisitId(
  lines: Array<{ treatment_plan_item_id: number | null; visit_id?: number | null }>
): number | null {
  const planLines = lines.filter((l) => l.treatment_plan_item_id !== null);
  if (planLines.length === 0) return null;
  const firstVisitId = planLines[0].visit_id ?? null;
  if (firstVisitId === null) return null;
  const allMatch = planLines.every((l) => (l.visit_id ?? null) === firstVisitId);
  return allMatch ? firstVisitId : null;
}
