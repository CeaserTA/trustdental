import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Clock, ShieldAlert } from "lucide-react";
import { ApiError, appointmentsApi, patientsApi, schedulesApi, settingsApi, type Appointment } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { getClinicNowParts, isSlotInPast } from "@/lib/clinic-clock";
import { getClinicTodayIso } from "@/lib/formatters";
import {
  addMinutesToIso,
  appointmentFormSchema,
  combineDateAndTime,
  type AppointmentFormValues,
} from "@/lib/appointment-utils";
import { formatTime } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

const ALL_QUARTER_SLOTS: string[] = Array.from({ length: 36 }, (_, idx) => {
  const totalMins = 8 * 60 + idx * 15;
  const hh = String(Math.floor(totalMins / 60)).padStart(2, "0");
  const mm = String(totalMins % 60).padStart(2, "0");
  return `${hh}:${mm}`;
});

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

const DURATIONS = [15, 30, 45, 60, 90];

export interface AppointmentFormProps {
  onCancel: () => void;
  appointment?: Appointment | null;
  lockedPatient?: { id: number; full_name: string; patient_number: string } | null;
  defaultDate?: string;
  defaultStartTime?: string;
  defaultDentistId?: number;
  initialOverride?: boolean;
  onSaved?: (saved: Appointment) => void;
}

export function AppointmentForm({
  onCancel,
  appointment,
  lockedPatient,
  defaultDate = getClinicTodayIso(),
  defaultStartTime,
  defaultDentistId,
  initialOverride = false,
  onSaved,
}: AppointmentFormProps) {
  const isEdit = Boolean(appointment);
  const lockedPatientId = lockedPatient?.id;
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [serverError, setServerError] = React.useState<string | null>(null);
  const [suggestedSlot, setSuggestedSlot] = React.useState<{
    starts_at: string;
    ends_at: string;
  } | null>(null);
  const [showAllDentists, setShowAllDentists] = React.useState(false);
  const [overrideShift, setOverrideShift] = React.useState(initialOverride);
  const [overrideReason, setOverrideReason] = React.useState("");

  const clinicToday = getClinicNowParts().date;
  const isAdmin = user?.role === "admin";

  const dentistsQuery = useQuery({
    queryKey: ["dentists"],
    queryFn: () => appointmentsApi.dentists(),
  });

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => settingsApi.get(),
  });

  const lunchBreak = React.useMemo(() => {
    const s = settingsQuery.data?.data;
    return {
      enabled: s?.lunch_break_enabled ?? true,
      start: s?.lunch_break_start ?? "13:00",
      end: s?.lunch_break_end ?? "14:00",
    };
  }, [settingsQuery.data]);

  const pastGraceMinutes = settingsQuery.data?.data?.booking_past_grace_minutes ?? 15;

  const patientsQuery = useQuery({
    queryKey: ["patients", "picker"],
    queryFn: () => patientsApi.list({ per_page: 100 }),
    enabled: !lockedPatient,
  });

  const form = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentFormSchema),
    defaultValues: {
      patient_id: lockedPatientId ?? 0,
      dentist_id: 0,
      date: defaultDate,
      start_time: "09:00",
      duration_minutes: 30,
      reason: "",
      notes: "",
    },
  });

  React.useEffect(() => {
    setServerError(null);
    setSuggestedSlot(null);

    if (appointment) {
      const duration = Math.max(
        15,
        Math.round(
          (new Date(appointment.ends_at).getTime() - new Date(appointment.starts_at).getTime()) /
            60_000
        )
      );
      form.reset({
        patient_id: appointment.patient_id,
        dentist_id: appointment.dentist_id,
        date: appointment.starts_at.slice(0, 10),
        start_time: formatTime(appointment.starts_at),
        duration_minutes: DURATIONS.includes(duration) ? duration : 30,
        reason: appointment.reason,
        notes: appointment.notes ?? "",
      });
    } else {
      form.reset({
        patient_id: lockedPatientId ?? 0,
        dentist_id: defaultDentistId ?? 0,
        date: defaultDate,
        start_time: defaultStartTime ?? "09:00",
        duration_minutes: 30,
        reason: "",
        notes: "",
      });
    }
  }, [appointment, lockedPatientId, defaultDate, defaultStartTime, defaultDentistId, form]);

  const watchedDate = form.watch("date");
  const watchedTime = form.watch("start_time");
  const watchedDuration = form.watch("duration_minutes");
  const watchedDentistId = form.watch("dentist_id");

  const slotRange = React.useMemo(() => {
    if (!watchedDate || !watchedTime) return null;
    const starts_at = combineDateAndTime(watchedDate, watchedTime);
    const ends_at = addMinutesToIso(starts_at, watchedDuration || 30);
    return { starts_at, ends_at };
  }, [watchedDate, watchedTime, watchedDuration]);

  const onDutyQuery = useQuery({
    queryKey: ["schedules", "on-duty", slotRange?.starts_at, slotRange?.ends_at, appointment?.id],
    queryFn: () =>
      schedulesApi.onDuty({
        starts_at: slotRange!.starts_at,
        ends_at: slotRange!.ends_at,
        exclude_appointment_id: appointment?.id,
        include_busy: true,
      }),
    enabled: Boolean(slotRange),
  });

  const availabilityCheckQuery = useQuery({
    queryKey: [
      "schedules",
      "availability-check",
      watchedDentistId,
      slotRange?.starts_at,
      slotRange?.ends_at,
      appointment?.id,
    ],
    queryFn: () =>
      schedulesApi.checkAvailability({
        dentist_id: watchedDentistId,
        starts_at: slotRange!.starts_at,
        ends_at: slotRange!.ends_at,
        exclude_appointment_id: appointment?.id,
      }),
    enabled: Boolean(slotRange && watchedDentistId > 0),
  });

  const availabilityCheck = availabilityCheckQuery.data;
  const localSlotInPast = Boolean(
    watchedDate && watchedTime && isSlotInPast(watchedDate, watchedTime, pastGraceMinutes)
  );
  const isScheduleUnchangedOnEdit = Boolean(
    isEdit &&
      appointment &&
      watchedDentistId === appointment.dentist_id &&
      watchedDate === appointment.starts_at.slice(0, 10) &&
      watchedTime === formatTime(appointment.starts_at) &&
      slotRange?.ends_at.slice(0, 16) === appointment.ends_at.slice(0, 16)
  );
  const isShiftBlocked = Boolean(
    !isScheduleUnchangedOnEdit &&
      ((availabilityCheck &&
        !availabilityCheck.available &&
        (availabilityCheck.code === "in_the_past" ||
          availabilityCheck.code === "outside_opening_hours" ||
          availabilityCheck.code === "outside_shift" ||
          availabilityCheck.code === "on_time_off" ||
          availabilityCheck.code === "during_lunch_break")) ||
        (!availabilityCheck && localSlotInPast))
  );
  const blockedMessage =
    availabilityCheck?.message ??
    (localSlotInPast ? "This time has already passed. Please choose a later time." : null);
  const canOverrideBlocked = Boolean(
    isShiftBlocked &&
      (availabilityCheck ? availabilityCheck.can_override : localSlotInPast && isAdmin)
  );

  const availableTimeSlots = React.useMemo(() => {
    const currentStart = form.watch("start_time");
    if (!lunchBreak.enabled) {
      return ALL_QUARTER_SLOTS;
    }
    const lunchStartMin = toMinutes(lunchBreak.start);
    const lunchEndMin = toMinutes(lunchBreak.end);
    return ALL_QUARTER_SLOTS.filter((slot) => {
      // Keep the existing start time visible when rescheduling an appointment that was already inside lunch
      if (isEdit && slot === currentStart) return true;
      const m = toMinutes(slot);
      return !(m >= lunchStartMin && m < lunchEndMin);
    });
  }, [lunchBreak, isEdit, form]);

  React.useEffect(() => {
    setOverrideShift(initialOverride && localSlotInPast && isAdmin);
    setOverrideReason("");
  }, [watchedDentistId, watchedDate, watchedTime, watchedDuration, initialOverride, localSlotInPast, isAdmin]);

  const onDutyDentists = onDutyQuery.data?.data ?? [];
  const allDentists = dentistsQuery.data?.data ?? [];

  // Default to first on-duty dentist when creating a new appointment
  React.useEffect(() => {
    if (isEdit) return;
    const currentId = form.getValues("dentist_id");
    if (!showAllDentists && onDutyQuery.isSuccess) {
      if (onDutyDentists.length > 0 && !onDutyDentists.some((d) => d.id === currentId)) {
        form.setValue("dentist_id", onDutyDentists[0].id);
      } else if (onDutyDentists.length === 0 && currentId !== 0) {
        form.setValue("dentist_id", 0);
      }
    }
  }, [isEdit, showAllDentists, onDutyQuery.isSuccess, onDutyDentists, form]);

  const applySuggestedSlot = () => {
    if (!suggestedSlot) return;
    form.setValue("date", suggestedSlot.starts_at.slice(0, 10), { shouldValidate: true });
    form.setValue("start_time", formatTime(suggestedSlot.starts_at), { shouldValidate: true });
    setServerError(null);
    setSuggestedSlot(null);
  };

  const onSubmit = async (values: AppointmentFormValues) => {
    setServerError(null);
    setSuggestedSlot(null);

    if (isShiftBlocked && (!overrideShift || !overrideReason.trim())) {
      setServerError(
        canOverrideBlocked
          ? "Tick 'Override shift schedule' and enter a reason to book outside the dentist's shift."
          : availabilityCheck?.message ?? "Selected dentist is not available at this time."
      );
      return;
    }

    const startsAt = combineDateAndTime(values.date, values.start_time);
    const endsAt = addMinutesToIso(startsAt, values.duration_minutes);
    const payload = {
      patient_id: values.patient_id,
      dentist_id: values.dentist_id,
      starts_at: startsAt,
      ends_at: endsAt,
      reason: values.reason,
      notes: values.notes || null,
      ...(overrideShift && overrideReason.trim()
        ? { override_shift: true, override_reason: overrideReason.trim() }
        : {}),
    };

    try {
      const res =
        isEdit && appointment
          ? await appointmentsApi.update(appointment.id, payload)
          : await appointmentsApi.create(payload);

      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      toast({
        variant: "success",
        title: isEdit ? "Appointment updated" : "Appointment booked",
        description: `${res.data.patient_name} with ${res.data.dentist_name} at ${formatTime(res.data.starts_at)}.`,
      });
      onSaved?.(res.data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.payload?.next_free_slot) {
        setSuggestedSlot(err.payload.next_free_slot);
      }
      setServerError(getPlainErrorMessage(err));
    }
  };

  const visibleDentists = React.useMemo(() => {
    if (showAllDentists || !onDutyQuery.isSuccess) {
      return allDentists.map((d) => ({ id: d.id, name: d.name, busy: false }));
    }
    const list = onDutyDentists.map((d) => ({ id: d.id, name: d.name, busy: d.busy }));
    // Keep currently assigned dentist visible when rescheduling
    if (isEdit && appointment && !list.some((d) => d.id === appointment.dentist_id)) {
      const existing = allDentists.find((d) => d.id === appointment.dentist_id);
      if (existing) {
        list.unshift({ id: existing.id, name: `${existing.name} (off shift)`, busy: false });
      }
    }
    return list;
  }, [showAllDentists, onDutyQuery.isSuccess, onDutyDentists, allDentists, isEdit, appointment]);

  const patients = patientsQuery.data?.data ?? [];

  return (
    <>
      {serverError ? (
        <div
          role="alert"
          className="mb-lg flex flex-col gap-sm rounded border border-alert-danger-border bg-alert-danger-bg p-md text-alert-danger-text"
        >
          <div className="flex items-start gap-sm font-body text-body-md">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{serverError}</span>
          </div>
          {suggestedSlot ? (
            <div className="flex flex-wrap items-center justify-between gap-sm rounded-sm border border-alert-danger-border bg-surface px-md py-sm text-text-primary">
              <div className="flex items-center gap-xs font-body text-body-md">
                <Clock className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Next free slot:{" "}
                  <strong className="tabular-nums">
                    {formatTime(suggestedSlot.starts_at)} – {formatTime(suggestedSlot.ends_at)}
                  </strong>
                </span>
              </div>
              <Button type="button" variant="secondary" size="sm" onClick={applySuggestedSlot}>
                Use suggested slot
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-md" noValidate>
        <FormField
          label="Patient"
          htmlFor="af-patient"
          required
          error={form.formState.errors.patient_id?.message}
        >
          {lockedPatient ? (
            <Input
              id="af-patient"
              value={`${lockedPatient.full_name} (${lockedPatient.patient_number})`}
              disabled
            />
          ) : (
            <Select
              value={form.watch("patient_id") ? String(form.watch("patient_id")) : ""}
              onValueChange={(v) =>
                form.setValue("patient_id", Number(v), { shouldValidate: true })
              }
            >
              <SelectTrigger id="af-patient" error={Boolean(form.formState.errors.patient_id)}>
                <SelectValue placeholder="Select patient" />
              </SelectTrigger>
              <SelectContent>
                {patients.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.full_name} ({p.patient_number})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>

        <FormField
          label="Dentist"
          htmlFor="af-dentist"
          required
          error={form.formState.errors.dentist_id?.message}
          hint={
            !showAllDentists && onDutyQuery.isSuccess && onDutyDentists.length === 0
              ? "No dentists are on duty for the chosen date and time. Choose another time."
              : undefined
          }
        >
          <div className="flex flex-col gap-xs">
            <Select
              value={form.watch("dentist_id") ? String(form.watch("dentist_id")) : ""}
              onValueChange={(v) => form.setValue("dentist_id", Number(v), { shouldValidate: true })}
              disabled={visibleDentists.length === 0}
            >
              <SelectTrigger id="af-dentist" error={Boolean(form.formState.errors.dentist_id)}>
                <SelectValue
                  placeholder={
                    visibleDentists.length === 0
                      ? "No dentists on duty at this time"
                      : "Select dentist on duty"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {visibleDentists.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>
                    {d.name}
                    {d.busy ? " (booked)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(user?.role === "admin" || user?.role === "receptionist") ? (
              <label className="inline-flex cursor-pointer items-center gap-xs font-caption text-caption text-text-secondary">
                <input
                  type="checkbox"
                  checked={showAllDentists}
                  onChange={(e) => setShowAllDentists(e.target.checked)}
                />
                <span>Show all dentists (including off-shift)</span>
              </label>
            ) : null}
          </div>
        </FormField>

        {/* Inline shift / past-time / opening-hours warning before submit */}
        {isShiftBlocked && blockedMessage ? (
          <div
            role="alert"
            className="flex flex-col gap-sm rounded border border-alert-danger-border bg-alert-danger-bg p-md text-alert-danger-text"
          >
            <div className="flex items-start gap-sm font-body text-body-md">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{blockedMessage}</span>
            </div>

            {canOverrideBlocked ? (
              <div className="flex flex-col gap-sm rounded border border-border bg-surface p-md text-text-primary">
                <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-medium">
                  <input
                    type="checkbox"
                    checked={overrideShift}
                    onChange={(e) => setOverrideShift(e.target.checked)}
                  />
                  <span>
                    {availabilityCheck?.code === "in_the_past" || localSlotInPast
                      ? "Override past-time restriction"
                      : "Override shift schedule"}
                  </span>
                </label>
                {overrideShift ? (
                  <FormField
                    label="Override reason"
                    htmlFor="af-override-reason"
                    required
                    hint="Recorded on the appointment and in the audit log."
                  >
                    <Textarea
                      id="af-override-reason"
                      placeholder="e.g. Emergency extraction approved by clinic director"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                    />
                  </FormField>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <FormField
            label="Date"
            htmlFor="af-date"
            required
            error={form.formState.errors.date?.message}
          >
            <DatePicker
              id="af-date"
              min={isAdmin && initialOverride ? undefined : clinicToday}
              value={form.watch("date")}
              onChange={(v) => form.setValue("date", v, { shouldValidate: true })}
              error={Boolean(form.formState.errors.date)}
            />
          </FormField>

          <FormField
            label="Start time"
            htmlFor="af-time"
            required
            error={form.formState.errors.start_time?.message}
          >
            <Select
              value={form.watch("start_time")}
              onValueChange={(v) => form.setValue("start_time", v, { shouldValidate: true })}
            >
              <SelectTrigger id="af-time" error={Boolean(form.formState.errors.start_time)}>
                <SelectValue placeholder="Time" />
              </SelectTrigger>
              <SelectContent>
                {availableTimeSlots.map((slot) => {
                  const slotPast =
                    Boolean(watchedDate) &&
                    isSlotInPast(watchedDate, slot, pastGraceMinutes) &&
                    !(isEdit && slot === watchedTime);
                  const disabledSlot = slotPast && !isAdmin;
                  return (
                    <SelectItem key={slot} value={slot} disabled={disabledSlot}>
                      {slot}
                      {slotPast ? " (passed)" : ""}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </FormField>

          <FormField label="Duration" htmlFor="af-duration" required>
            <Select
              value={String(form.watch("duration_minutes"))}
              onValueChange={(v) =>
                form.setValue("duration_minutes", Number(v), { shouldValidate: true })
              }
            >
              <SelectTrigger id="af-duration">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DURATIONS.map((mins) => (
                  <SelectItem key={mins} value={String(mins)}>
                    {mins} min
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </div>

        <FormField
          label="Reason for visit"
          htmlFor="af-reason"
          required
          error={form.formState.errors.reason?.message}
        >
          <Input
            id="af-reason"
            placeholder="e.g. Routine scaling & polishing, Root canal follow-up (36)"
            error={Boolean(form.formState.errors.reason)}
            {...form.register("reason")}
          />
        </FormField>

        <FormField label="Notes" htmlFor="af-notes">
          <Textarea id="af-notes" placeholder="Optional scheduling notes" {...form.register("notes")} />
        </FormField>

        <div className="mt-xl flex flex-col-reverse gap-sm border-t border-border pt-lg sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={
              form.formState.isSubmitting ||
              (isShiftBlocked && (!canOverrideBlocked || !overrideShift || !overrideReason.trim()))
            }
          >
            {form.formState.isSubmitting
              ? "Saving..."
              : isEdit
                ? "Save changes"
                : "Book appointment"}
          </Button>
        </div>
      </form>
    </>
  );
}
