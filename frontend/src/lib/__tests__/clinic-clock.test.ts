import { afterEach, describe, expect, it } from "vitest";
import {
  getClinicNowParts,
  isCalendarHourPast,
  isDateInPast,
  isSlotInPast,
  resetClinicClock,
  syncClinicClockFromHeader,
} from "@/lib/clinic-clock";

describe("clinic-clock (Africa/Kampala server-synced time)", () => {
  afterEach(() => {
    resetClinicClock();
  });

  it("uses server X-Clinic-Now header even if the device clock is wrong", () => {
    // Server says it is 2027-01-14 16:35 Kampala
    syncClinicClockFromHeader("2027-01-14T16:35:00+03:00");

    const parts = getClinicNowParts();
    expect(parts.date).toBe("2027-01-14");
    expect(parts.time).toBe("16:35");
  });

  it("disables past dates and past time slots while honoring grace period", () => {
    const nowMs = Date.parse("2027-01-14T16:35:00+03:00");

    expect(isDateInPast("2027-01-13", nowMs)).toBe(true);
    expect(isDateInPast("2027-01-14", nowMs)).toBe(false);
    expect(isDateInPast("2027-01-15", nowMs)).toBe(false);

    // 15-minute grace: 16:20 is at boundary (allowed), 16:30 is allowed, 16:15 and 16:00 are past
    expect(isSlotInPast("2027-01-14", "16:30", 15, nowMs)).toBe(false);
    expect(isSlotInPast("2027-01-14", "16:20", 15, nowMs)).toBe(false);
    expect(isSlotInPast("2027-01-14", "16:15", 15, nowMs)).toBe(true);
    expect(isSlotInPast("2027-01-14", "16:00", 15, nowMs)).toBe(true);

    // Calendar hour cells: 16:00 is 35 min ago -> past; 17:00 is future
    expect(isCalendarHourPast("2027-01-14", 16, 15, nowMs)).toBe(true);
    expect(isCalendarHourPast("2027-01-14", 17, 15, nowMs)).toBe(false);
  });

  it("handles UTC vs Kampala midnight crossover accurately", () => {
    // 22:30 UTC on Jan 14 == 01:30 EAT on Jan 15
    const nowMs = Date.parse("2027-01-14T22:30:00Z");
    const parts = getClinicNowParts(nowMs);
    expect(parts.date).toBe("2027-01-15");
    expect(parts.time).toBe("01:30");
    expect(isDateInPast("2027-01-14", nowMs)).toBe(true);
    expect(isDateInPast("2027-01-15", nowMs)).toBe(false);
  });
});
