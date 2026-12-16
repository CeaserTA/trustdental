import { z } from "zod";
import type { Appointment, AppointmentStatus } from "@/api/types";

const isoDateSchema = z.string().date();

export function parseAppointmentDate(value: string | null): string | undefined {
  const result = isoDateSchema.safeParse(value);
  return result.success ? result.data : undefined;
}

export const appointmentFormSchema = z.object({
  patient_id: z.number({ invalid_type_error: "Select a patient." }).min(1, "Select a patient."),
  dentist_id: z.number({ invalid_type_error: "Select a dentist." }).min(1, "Select a dentist."),
  date: z.string().min(1, "Select an appointment date."),
  start_time: z.string().regex(/^\d{2}:\d{2}$/, "Select a start time."),
  duration_minutes: z.number().min(15).max(180),
  reason: z.string().trim().min(2, "Enter the reason for the visit."),
  notes: z.string().trim().optional().or(z.literal("")),
});

export type AppointmentFormValues = z.infer<typeof appointmentFormSchema>;

const INACTIVE_STATUSES: ReadonlySet<AppointmentStatus> = new Set(["cancelled", "no_show"]);

export function combineDateAndTime(date: string, time: string): string {
  return `${date}T${time}:00+03:00`;
}

export function addMinutesToIso(isoStart: string, minutes: number): string {
  const start = new Date(isoStart);
  return formatEatIso(new Date(start.getTime() + minutes * 60_000));
}

/**
 * Checks whether a candidate [startsAt, endsAt) overlaps any active appointment
 * for the same dentist (optionally ignoring excludeId when rescheduling).
 */
export function findDentistConflict(
  appointments: Appointment[],
  dentistId: number,
  startsAt: string,
  endsAt: string,
  excludeId?: number
): Appointment | null {
  const startMs = new Date(startsAt).getTime();
  const endMs = new Date(endsAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return null;

  for (const appt of appointments) {
    if (appt.dentist_id !== dentistId) continue;
    if (excludeId !== undefined && appt.id === excludeId) continue;
    if (INACTIVE_STATUSES.has(appt.status)) continue;

    const aStart = new Date(appt.starts_at).getTime();
    const aEnd = new Date(appt.ends_at).getTime();
    if (startMs < aEnd && endMs > aStart) {
      return appt;
    }
  }
  return null;
}

export interface LunchBreakConfig {
  enabled: boolean;
  start: string;
  end: string;
}

const DEFAULT_LUNCH_BREAK: LunchBreakConfig = {
  enabled: true,
  start: "13:00",
  end: "14:00",
};

/**
 * Finds the next free slot for a dentist on the same date (08:00–17:00, skipping configured lunch break)
 * at or after the requested start time.
 */
export function findNextFreeSlot(
  appointments: Appointment[],
  dentistId: number,
  requestedStartsAt: string,
  durationMinutes = 30,
  excludeId?: number,
  lunchBreak: LunchBreakConfig = DEFAULT_LUNCH_BREAK
): { starts_at: string; ends_at: string } | null {
  const datePart = requestedStartsAt.slice(0, 10);
  const reqMs = new Date(requestedStartsAt).getTime();

  const lunchStart = new Date(`${datePart}T${lunchBreak.start}:00+03:00`).getTime();
  const lunchEnd = new Date(`${datePart}T${lunchBreak.end}:00+03:00`).getTime();
  const dayStart = new Date(`${datePart}T08:00:00+03:00`).getTime();
  const dayEnd = new Date(`${datePart}T17:00:00+03:00`).getTime();

  // Step in 15-minute increments starting from max(reqMs, dayStart)
  let cursor = Math.max(reqMs, dayStart);
  const stepMs = 15 * 60_000;
  cursor = Math.ceil(cursor / stepMs) * stepMs;

  while (cursor + durationMinutes * 60_000 <= dayEnd) {
    const slotEnd = cursor + durationMinutes * 60_000;
    const hitsLunch = lunchBreak.enabled && lunchEnd > lunchStart && cursor < lunchEnd && slotEnd > lunchStart;
    if (!hitsLunch) {
      const startIso = formatEatIso(new Date(cursor));
      const endIso = formatEatIso(new Date(slotEnd));
      if (!findDentistConflict(appointments, dentistId, startIso, endIso, excludeId)) {
        return { starts_at: startIso, ends_at: endIso };
      }
    }
    cursor += stepMs;
  }
  return null;
}

/** Formats an instant in East Africa Time (Africa/Kampala, UTC+03:00) regardless of host TZ. */
function formatEatIso(d: Date): string {
  const eat = new Date(d.getTime() + 3 * 3600_000);
  const y = eat.getUTCFullYear();
  const m = String(eat.getUTCMonth() + 1).padStart(2, "0");
  const day = String(eat.getUTCDate()).padStart(2, "0");
  const hh = String(eat.getUTCHours()).padStart(2, "0");
  const mm = String(eat.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${day}T${hh}:${mm}:00+03:00`;
}

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: "Scheduled",
  confirmed: "Confirmed",
  checked_in: "Checked in",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
};

export function getMondayOfWeek(isoDate: string): Date {
  const d = new Date(`${isoDate}T12:00:00+03:00`);
  const day = d.getDay(); // 0=Sun, 1=Mon, ...
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
