/**
 * Authoritative clinic clock in Africa/Kampala (UTC+03:00, no DST).
 *
 * Syncs an offset against the server's `X-Clinic-Now` response header so a
 * wrong user device clock cannot make past dates or time slots appear bookable.
 */

const EAT_OFFSET_MS = 3 * 3600_000;

let serverOffsetMs = 0;

/**
 * Sync the clinic clock offset from the server's ISO-8601 `X-Clinic-Now` header.
 */
export function syncClinicClockFromHeader(headerValue: string | null | undefined): void {
  if (!headerValue) return;
  const serverMs = Date.parse(headerValue);
  if (Number.isNaN(serverMs)) return;
  serverOffsetMs = serverMs - Date.now();
}

/**
 * Current UTC epoch milliseconds adjusted by the server clock offset.
 */
export function getClinicNowMs(): number {
  return Date.now() + serverOffsetMs;
}

/**
 * Override clock offset (for tests only).
 */
export function setClinicClockOffsetForTest(offsetMs: number): void {
  serverOffsetMs = offsetMs;
}

export function resetClinicClock(): void {
  serverOffsetMs = 0;
}

export interface ClinicNowParts {
  date: string; // YYYY-MM-DD in Africa/Kampala
  time: string; // HH:MM in Africa/Kampala
  minutesOfDay: number; // 0..1439
  iso: string; // YYYY-MM-DDTHH:MM:SS+03:00
}

/**
 * Decompose an epoch timestamp (defaulting to authoritative server now) into
 * Africa/Kampala calendar parts without relying on the browser's local timezone.
 */
export function getClinicNowParts(nowMs: number = getClinicNowMs()): ClinicNowParts {
  const eat = new Date(nowMs + EAT_OFFSET_MS);
  const y = eat.getUTCFullYear();
  const m = String(eat.getUTCMonth() + 1).padStart(2, "0");
  const d = String(eat.getUTCDate()).padStart(2, "0");
  const hh = eat.getUTCHours();
  const mm = eat.getUTCMinutes();
  const ss = eat.getUTCSeconds();
  const hhStr = String(hh).padStart(2, "0");
  const mmStr = String(mm).padStart(2, "0");
  const ssStr = String(ss).padStart(2, "0");
  const date = `${y}-${m}-${d}`;
  const time = `${hhStr}:${mmStr}`;

  return {
    date,
    time,
    minutesOfDay: hh * 60 + mm,
    iso: `${date}T${hhStr}:${mmStr}:${ssStr}+03:00`,
  };
}

/**
 * Returns true if the YYYY-MM-DD date is strictly before today in Africa/Kampala.
 */
export function isDateInPast(isoDate: string, nowMs: number = getClinicNowMs()): boolean {
  if (!isoDate) return false;
  return isoDate < getClinicNowParts(nowMs).date;
}

/**
 * Returns true if the (isoDate, hhmm) slot in Africa/Kampala is strictly earlier
 * than (clinicNow - graceMinutes).
 */
export function isSlotInPast(
  isoDate: string,
  hhmm: string,
  graceMinutes = 15,
  nowMs: number = getClinicNowMs()
): boolean {
  if (!isoDate || !hhmm) return false;
  const slotMs = Date.parse(`${isoDate}T${hhmm}:00+03:00`);
  if (Number.isNaN(slotMs)) return false;
  const cutoffMs = nowMs - Math.max(0, graceMinutes) * 60_000;
  return slotMs < cutoffMs;
}

/**
 * Returns true if a calendar hour cell (e.g. 16 -> 16:00) is in the past
 * relative to (clinicNow - graceMinutes) in Africa/Kampala.
 */
export function isCalendarHourPast(
  isoDate: string,
  hour: number,
  graceMinutes = 15,
  nowMs: number = getClinicNowMs()
): boolean {
  const hh = String(hour).padStart(2, "0");
  return isSlotInPast(isoDate, `${hh}:00`, graceMinutes, nowMs);
}
