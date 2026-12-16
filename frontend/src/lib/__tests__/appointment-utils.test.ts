import { describe, expect, it } from "vitest";
import type { Appointment } from "@/api/types";
import {
  appointmentFormSchema,
  findDentistConflict,
  findNextFreeSlot,
} from "../appointment-utils";

const SAMPLE_APPTS: Appointment[] = [
  {
    id: 1,
    patient_id: 101,
    patient_name: "Namukasa Grace",
    patient_number: "TD-000123",
    dentist_id: 2,
    dentist_name: "Dr. Nabukenya Ruth",
    starts_at: "2026-12-08T09:00:00+03:00",
    ends_at: "2026-12-08T09:45:00+03:00",
    status: "checked_in",
    reason: "Root canal follow-up",
    notes: null,
    created_by: 3,
  },
  {
    id: 2,
    patient_id: 105,
    patient_name: "Tumwine Robert",
    patient_number: "TD-000095",
    dentist_id: 2,
    dentist_name: "Dr. Nabukenya Ruth",
    starts_at: "2026-12-08T11:00:00+03:00",
    ends_at: "2026-12-08T11:30:00+03:00",
    status: "cancelled",
    reason: "Crown cementation",
    notes: null,
    created_by: 3,
  },
];

describe("appointment conflict detection and slot suggestion", () => {
  it("detects overlapping bookings for the same dentist", () => {
    const conflict = findDentistConflict(
      SAMPLE_APPTS,
      2,
      "2026-12-08T09:15:00+03:00",
      "2026-12-08T09:45:00+03:00"
    );
    expect(conflict?.id).toBe(1);
  });

  it("allows adjacent bookings and bookings for a different dentist", () => {
    expect(
      findDentistConflict(
        SAMPLE_APPTS,
        2,
        "2026-12-08T09:45:00+03:00",
        "2026-12-08T10:15:00+03:00"
      )
    ).toBeNull();

    expect(
      findDentistConflict(
        SAMPLE_APPTS,
        5,
        "2026-12-08T09:00:00+03:00",
        "2026-12-08T09:30:00+03:00"
      )
    ).toBeNull();
  });

  it("ignores cancelled appointments and excluded appointment IDs", () => {
    expect(
      findDentistConflict(
        SAMPLE_APPTS,
        2,
        "2026-12-08T11:00:00+03:00",
        "2026-12-08T11:30:00+03:00"
      )
    ).toBeNull();

    expect(
      findDentistConflict(
        SAMPLE_APPTS,
        2,
        "2026-12-08T09:00:00+03:00",
        "2026-12-08T09:45:00+03:00",
        1
      )
    ).toBeNull();
  });

  it("suggests the next free slot after a conflict and skips clinic lunch break", () => {
    const afterMorning = findNextFreeSlot(SAMPLE_APPTS, 2, "2026-12-08T09:00:00+03:00", 30);
    expect(afterMorning).toEqual({
      starts_at: "2026-12-08T09:45:00+03:00",
      ends_at: "2026-12-08T10:15:00+03:00",
    });

    const duringLunch = findNextFreeSlot(SAMPLE_APPTS, 2, "2026-12-08T13:00:00+03:00", 30);
    expect(duringLunch).toEqual({
      starts_at: "2026-12-08T14:00:00+03:00",
      ends_at: "2026-12-08T14:30:00+03:00",
    });

    const customLunch = findNextFreeSlot(
      SAMPLE_APPTS,
      2,
      "2026-12-08T12:00:00+03:00",
      30,
      undefined,
      { enabled: true, start: "12:00", end: "13:00" }
    );
    expect(customLunch).toEqual({
      starts_at: "2026-12-08T13:00:00+03:00",
      ends_at: "2026-12-08T13:30:00+03:00",
    });

    const lunchDisabled = findNextFreeSlot(
      SAMPLE_APPTS,
      2,
      "2026-12-08T13:00:00+03:00",
      30,
      undefined,
      { enabled: false, start: "13:00", end: "14:00" }
    );
    expect(lunchDisabled).toEqual({
      starts_at: "2026-12-08T13:00:00+03:00",
      ends_at: "2026-12-08T13:30:00+03:00",
    });
  });

  it("validates appointment booking form schema", () => {
    expect(
      appointmentFormSchema.safeParse({
        patient_id: 101,
        dentist_id: 2,
        date: "2026-12-08",
        start_time: "10:00",
        duration_minutes: 30,
        reason: "Routine check-up",
      }).success
    ).toBe(true);

    expect(
      appointmentFormSchema.safeParse({
        patient_id: 0,
        dentist_id: 0,
        date: "",
        start_time: "bad",
        duration_minutes: 5,
        reason: "",
      }).success
    ).toBe(false);
  });
});
