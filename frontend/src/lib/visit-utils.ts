import type { VisitStatus } from "@/api/types";
import type { BadgeProps } from "@/components/ui/badge";

export const VISIT_STATUS_LABELS: Record<VisitStatus, string> = {
  awaiting_consultation_fee: "Awaiting fee",
  waiting_for_doctor: "Waiting for doctor",
  with_doctor: "With doctor",
  ready_for_billing: "Ready for billing",
  awaiting_payment: "Awaiting payment",
  awaiting_medicine: "Collect medicine",
  completed: "Completed",
  left_without_being_seen: "Left without being seen",
  cancelled: "Cancelled",
};

/**
 * Badge variant mapping:
 * - green (paid): completed
 * - amber (pending): awaiting_consultation_fee, waiting_for_doctor, awaiting_payment
 * - blue (scheduled): with_doctor, ready_for_billing, awaiting_medicine
 * - grey/slate (neutral): left, cancelled
 */
export function visitStatusVariant(status: VisitStatus): BadgeProps["variant"] {
  if (status === "completed") return "paid";
  if (
    status === "awaiting_consultation_fee" ||
    status === "waiting_for_doctor" ||
    status === "awaiting_payment"
  ) {
    return "pending";
  }
  if (
    status === "with_doctor" ||
    status === "ready_for_billing" ||
    status === "awaiting_medicine"
  ) {
    return "scheduled";
  }
  return "neutral";
}

export function formatWaitingDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || minutes < 0) return "—";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
