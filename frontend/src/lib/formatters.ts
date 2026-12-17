import { getClinicNowMs } from "@/lib/clinic-clock";

/**
 * Domain formatting helpers for Trust Dental (Kampala, Uganda).
 * Money rule: all amounts are stored as integers in whole shillings (UGX).
 * Never use floats for money.
 */

export function formatUGX(amount: number, currency = "UGX"): string {
  const whole = Math.round(Number.isFinite(amount) ? amount : 0);
  const absFormatted = Math.abs(whole).toLocaleString("en-UG");
  return whole < 0 ? `- ${currency} ${absFormatted}` : `${currency} ${absFormatted}`;
}

export function parseUGX(raw: string): number {
  const cleaned = raw.replace(/[^0-9-]/g, "");
  if (!cleaned || cleaned === "-") return 0;
  const parsed = parseInt(cleaned, 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const day = String(d.getDate()).padStart(2, "0");
  const month = MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Returns today's date (or offset by `offsetDays`) in YYYY-MM-DD in East Africa Time (UTC+03:00).
 */
export function getClinicDateOffsetIso(offsetDays = 0): string {
  const eatMs = getClinicNowMs() + 3 * 3600_000 + offsetDays * 86_400_000;
  const d = new Date(eatMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getClinicTodayIso(): string {
  return getClinicDateOffsetIso(0);
}

/**
 * Formats a YYYY-MM-DD date string as "Wednesday, 9 Dec 2026" (or "Wed, 9 Dec 2026").
 */
export function formatClinicDayLabel(isoDate: string, shortWeekday = false): string {
  const d = new Date(`${isoDate}T12:00:00+03:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  const weekday = new Intl.DateTimeFormat("en-GB", {
    weekday: shortWeekday ? "short" : "long",
    timeZone: "Africa/Kampala",
  }).format(d);
  const dayNum = d.getUTCDate();
  const month = MONTHS_SHORT[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  return `${weekday}, ${dayNum} ${month} ${year}`;
}

export function formatTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const datePart = formatDate(value);
  const timePart = formatTime(value);
  if (datePart === "—" || timePart === "—") return "—";
  return `${datePart} · ${timePart}`;
}

export function calculateAge(dateOfBirth: string | Date | null | undefined, refDate = new Date()): number | null {
  if (!dateOfBirth) return null;
  const dob = typeof dateOfBirth === "string" ? new Date(dateOfBirth) : dateOfBirth;
  if (Number.isNaN(dob.getTime())) return null;
  let age = refDate.getFullYear() - dob.getFullYear();
  const monthDiff = refDate.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && refDate.getDate() < dob.getDate())) {
    age--;
  }
  return age >= 0 ? age : null;
}

export function formatPhoneUG(phone: string | null | undefined): string {
  if (!phone) return "—";
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("256") && digits.length === 12) {
    return `+256 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9, 12)}`;
  }
  if (digits.startsWith("0") && digits.length === 10) {
    return `+256 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 10)}`;
  }
  return phone;
}
