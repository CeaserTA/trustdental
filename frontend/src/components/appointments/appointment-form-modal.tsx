import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Clock } from "lucide-react";
import { ApiError, appointmentsApi, patientsApi, type Appointment } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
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
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

const TIME_SLOTS = [
  "08:00",
  "08:15",
  "08:30",
  "08:45",
  "09:00",
  "09:15",
  "09:30",
  "09:45",
  "10:00",
  "10:15",
  "10:30",
  "10:45",
  "11:00",
  "11:15",
  "11:30",
  "11:45",
  "12:00",
  "13:30",
  "14:00",
  "14:15",
  "14:30",
  "14:45",
  "15:00",
  "15:15",
  "15:30",
  "15:45",
  "16:00",
  "16:15",
  "16:30",
];

const DURATIONS = [15, 30, 45, 60, 90];

export interface AppointmentFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment?: Appointment | null;
  lockedPatient?: { id: number; full_name: string; patient_number: string } | null;
  defaultDate?: string;
  onSaved?: (saved: Appointment) => void;
}

export function AppointmentFormModal({
  open,
  onOpenChange,
  appointment,
  lockedPatient,
  defaultDate = getClinicTodayIso(),
  onSaved,
}: AppointmentFormModalProps) {
  const isEdit = Boolean(appointment);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [serverError, setServerError] = React.useState<string | null>(null);
  const [suggestedSlot, setSuggestedSlot] = React.useState<{
    starts_at: string;
    ends_at: string;
  } | null>(null);

  const dentistsQuery = useQuery({
    queryKey: ["dentists"],
    queryFn: () => appointmentsApi.dentists(),
    enabled: open,
  });

  const patientsQuery = useQuery({
    queryKey: ["patients", "picker"],
    queryFn: () => patientsApi.list({ per_page: 100 }),
    enabled: open && !lockedPatient,
  });

  const form = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentFormSchema),
    defaultValues: {
      patient_id: lockedPatient?.id ?? 0,
      dentist_id: 0,
      date: defaultDate,
      start_time: "09:00",
      duration_minutes: 30,
      reason: "",
      notes: "",
    },
  });

  React.useEffect(() => {
    if (!open) return;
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
      const defaultDentistId = dentistsQuery.data?.data?.[0]?.id ?? 2;
      form.reset({
        patient_id: lockedPatient?.id ?? 0,
        dentist_id: defaultDentistId,
        date: defaultDate,
        start_time: "09:00",
        duration_minutes: 30,
        reason: "",
        notes: "",
      });
    }
  }, [open, appointment, lockedPatient, defaultDate, dentistsQuery.data, form]);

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

    const startsAt = combineDateAndTime(values.date, values.start_time);
    const endsAt = addMinutesToIso(startsAt, values.duration_minutes);
    const payload = {
      patient_id: values.patient_id,
      dentist_id: values.dentist_id,
      starts_at: startsAt,
      ends_at: endsAt,
      reason: values.reason,
      notes: values.notes || null,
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
      onOpenChange(false);
      onSaved?.(res.data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.payload?.next_free_slot) {
        setSuggestedSlot(err.payload.next_free_slot);
      }
      setServerError(getPlainErrorMessage(err));
    }
  };

  const dentists = dentistsQuery.data?.data ?? [];
  const patients = patientsQuery.data?.data ?? [];

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title={isEdit ? "Reschedule / edit appointment" : "Book appointment"}
        description={
          isEdit
            ? `Update time, dentist, or reason for ${appointment?.patient_name ?? "patient"}.`
            : "Schedule a patient visit with an available dentist."
        }
        className="max-h-[90vh] max-w-xl overflow-y-auto"
      >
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
          >
            <Select
              value={form.watch("dentist_id") ? String(form.watch("dentist_id")) : ""}
              onValueChange={(v) => form.setValue("dentist_id", Number(v), { shouldValidate: true })}
            >
              <SelectTrigger id="af-dentist" error={Boolean(form.formState.errors.dentist_id)}>
                <SelectValue placeholder="Select dentist" />
              </SelectTrigger>
              <SelectContent>
                {dentists.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
            <FormField
              label="Date"
              htmlFor="af-date"
              required
              error={form.formState.errors.date?.message}
            >
              <DatePicker
                id="af-date"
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
                  {TIME_SLOTS.map((slot) => (
                    <SelectItem key={slot} value={slot}>
                      {slot}
                    </SelectItem>
                  ))}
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

          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting
                ? "Saving..."
                : isEdit
                  ? "Save changes"
                  : "Book appointment"}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
