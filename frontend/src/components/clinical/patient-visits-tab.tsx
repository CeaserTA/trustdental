import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Calendar, Lock, Plus, Stethoscope } from "lucide-react";
import { clinicalApi, type Appointment } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDate, formatDateTime } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePicker } from "@/components/ui/date-picker";
import { EmptyState } from "@/components/ui/empty-state";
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

const visitSchema = z.object({
  appointment_id: z.string().optional(),
  chief_complaint: z.string().trim().min(2, "Enter the chief complaint."),
  diagnosis: z.string().trim().min(2, "Enter the clinical diagnosis."),
  treatment_notes: z.string().trim().min(2, "Enter treatment notes."),
  teeth_treated: z.string().trim().optional().or(z.literal("")),
  follow_up_date: z.string().optional().or(z.literal("")),
});

type VisitFormValues = z.infer<typeof visitSchema>;

export interface PatientVisitsTabProps {
  patientId: number;
  upcomingAppointments: Appointment[];
  canEdit: boolean;
  openCreateSignal?: number;
}

export function PatientVisitsTab({
  patientId,
  upcomingAppointments,
  canEdit,
  openCreateSignal = 0,
}: PatientVisitsTabProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [modalOpen, setModalOpen] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (openCreateSignal > 0 && canEdit) {
      setModalOpen(true);
    }
  }, [openCreateSignal, canEdit]);

  const visitsQuery = useQuery({
    queryKey: ["clinical", "visits", patientId],
    queryFn: () => clinicalApi.listVisits(patientId),
  });

  const form = useForm<VisitFormValues>({
    resolver: zodResolver(visitSchema),
    defaultValues: {
      appointment_id: "none",
      chief_complaint: "",
      diagnosis: "",
      treatment_notes: "",
      teeth_treated: "",
      follow_up_date: "",
    },
  });

  const onSubmit = async (values: VisitFormValues) => {
    setServerError(null);
    try {
      await clinicalApi.createVisit(patientId, {
        appointment_id:
          values.appointment_id && values.appointment_id !== "none"
            ? Number(values.appointment_id)
            : null,
        visited_at: new Date().toISOString(),
        chief_complaint: values.chief_complaint,
        diagnosis: values.diagnosis,
        treatment_notes: values.treatment_notes,
        teeth_treated: values.teeth_treated || null,
        follow_up_date: values.follow_up_date || null,
      });
      queryClient.invalidateQueries({ queryKey: ["clinical", "visits", patientId] });
      queryClient.invalidateQueries({ queryKey: ["patients", patientId] });
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast({
        variant: "success",
        title: "Clinical visit recorded",
        description: "Visit notes added to the patient's timeline.",
      });
      form.reset();
      setModalOpen(false);
    } catch (err) {
      setServerError(getPlainErrorMessage(err));
    }
  };

  const visits = visitsQuery.data?.data ?? [];

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div className="flex flex-col gap-xs">
          <h3 className="font-title text-section-title text-text-primary">Visit history</h3>
          {!canEdit ? (
            <p className="inline-flex items-center gap-xs font-caption text-caption text-text-secondary">
              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Read-only view for Receptionist.</span>
            </p>
          ) : null}
        </div>
        {canEdit ? (
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Record visit</span>
          </Button>
        ) : null}
      </div>

      {visits.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-5 w-5" strokeWidth={1.75} />}
          title="No clinical visits recorded"
          description="Record a visit from a checked-in appointment or manually to track complaints, diagnoses, and treatment notes."
          action={
            canEdit ? (
              <Button variant="primary" onClick={() => setModalOpen(true)}>
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Record visit</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-md">
          {visits.map((visit) => (
            <Card key={visit.id}>
              <CardHeader>
                <div className="flex flex-col gap-xs">
                  <CardTitle>{visit.chief_complaint}</CardTitle>
                  <span className="font-caption text-caption tabular-nums text-text-secondary">
                    {formatDateTime(visit.visited_at)} · {visit.dentist_name}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-xs">
                  {visit.teeth_treated ? (
                    <Badge variant="primary" className="tabular-nums">
                      Teeth: {visit.teeth_treated}
                    </Badge>
                  ) : null}
                  <Badge variant="paid">Completed</Badge>
                </div>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-md md:grid-cols-2">
                <div>
                  <p className="font-caption text-caption text-text-secondary">Diagnosis</p>
                  <p className="font-body text-body-medium text-text-primary">{visit.diagnosis}</p>
                </div>
                {visit.follow_up_date ? (
                  <div>
                    <p className="font-caption text-caption text-text-secondary">Follow-up date</p>
                    <p className="inline-flex items-center gap-xs font-body text-body-medium tabular-nums text-text-primary">
                      <Calendar className="h-3.5 w-3.5 text-text-muted" strokeWidth={1.75} aria-hidden="true" />
                      <span>{formatDate(visit.follow_up_date)}</span>
                    </p>
                  </div>
                ) : null}
                <div className="md:col-span-2">
                  <p className="font-caption text-caption text-text-secondary">Treatment notes</p>
                  <p className="font-body text-body-md text-text-primary">{visit.treatment_notes}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onOpenChange={setModalOpen}>
        <ModalContent
          title="Record clinical visit"
          description="Document clinical findings, treatment notes, and teeth treated."
          className="max-h-[90vh] max-w-xl overflow-y-auto"
        >
          {serverError ? (
            <div
              role="alert"
              className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
            >
              {serverError}
            </div>
          ) : null}

          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-md" noValidate>
            {upcomingAppointments.length > 0 ? (
              <FormField label="Link to appointment (optional)" htmlFor="vf-appt">
                <Select
                  value={form.watch("appointment_id") ?? "none"}
                  onValueChange={(v) => form.setValue("appointment_id", v)}
                >
                  <SelectTrigger id="vf-appt">
                    <SelectValue placeholder="Manual visit (no linked appointment)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Manual visit (no linked appointment)</SelectItem>
                    {upcomingAppointments.map((a) => (
                      <SelectItem key={a.id} value={String(a.id)}>
                        {formatDate(a.starts_at)} — {a.reason}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            ) : null}

            <FormField
              label="Chief complaint"
              htmlFor="vf-complaint"
              required
              error={form.formState.errors.chief_complaint?.message}
            >
              <Input
                id="vf-complaint"
                placeholder="e.g. Root canal therapy — Stage 2 (Tooth 36)"
                error={Boolean(form.formState.errors.chief_complaint)}
                {...form.register("chief_complaint")}
              />
            </FormField>

            <FormField
              label="Diagnosis"
              htmlFor="vf-diagnosis"
              required
              error={form.formState.errors.diagnosis?.message}
            >
              <Input
                id="vf-diagnosis"
                placeholder="e.g. Necrotic pulp, tooth 36"
                error={Boolean(form.formState.errors.diagnosis)}
                {...form.register("diagnosis")}
              />
            </FormField>

            <FormField
              label="Treatment notes"
              htmlFor="vf-notes"
              required
              error={form.formState.errors.treatment_notes?.message}
            >
              <Textarea
                id="vf-notes"
                placeholder="Procedures performed, anaesthesia used, materials, post-op advice..."
                error={Boolean(form.formState.errors.treatment_notes)}
                {...form.register("treatment_notes")}
              />
            </FormField>

            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField label="Teeth treated" htmlFor="vf-teeth" hint="Simple FDI numbers, e.g. 16, 26">
                <Input id="vf-teeth" placeholder="e.g. 36" {...form.register("teeth_treated")} />
              </FormField>

              <FormField label="Follow-up date" htmlFor="vf-followup">
                <DatePicker
                  id="vf-followup"
                  value={form.watch("follow_up_date") ?? ""}
                  onChange={(v) => form.setValue("follow_up_date", v)}
                />
              </FormField>
            </div>

            <ModalFooter>
              <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Saving..." : "Save visit"}
              </Button>
            </ModalFooter>
          </form>
        </ModalContent>
      </Modal>
    </div>
  );
}
