import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft } from "lucide-react";
import { clinicalApi, patientsApi, type PatientDetail } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDate } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DatePicker } from "@/components/ui/date-picker";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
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

export function RecordVisitPage() {
  const { id } = useParams();
  const patientId = Number(id);
  const validPatientId = Number.isSafeInteger(patientId) && patientId > 0;
  const historyPath = `/patients/${patientId}?tab=visits`;
  const patientQuery = useQuery({
    queryKey: ["patients", patientId],
    queryFn: () => patientsApi.get(patientId),
    enabled: validPatientId,
  });
  const patient = patientQuery.data?.data;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-lg">
      <PageHeader
        title="Record clinical visit"
        description={patient ? `${patient.full_name} · ${patient.patient_number}` : undefined}
        actions={
          <Button variant="secondary" asChild>
            <Link to={patient ? historyPath : "/patients"} replace>
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              {patient ? "Back to visits" : "Back to patients"}
            </Link>
          </Button>
        }
      />
      <Card>
        <CardContent>
          {patient ? (
            <VisitForm key={patient.id} patient={patient} historyPath={historyPath} />
          ) : patientQuery.isLoading ? (
            <p role="status" className="font-body text-body-md text-text-secondary">Loading patient record...</p>
          ) : (
            <p role="alert" className="font-body text-body-md text-alert-danger-text">
              {getPlainErrorMessage(patientQuery.error, "Patient record not found.")}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function VisitForm({ patient, historyPath }: { patient: PatientDetail; historyPath: string }) {
  const { id: patientId, upcoming_appointments: upcomingAppointments } = patient;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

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
      navigate(historyPath, { replace: true });
    } catch (err) {
      setServerError(getPlainErrorMessage(err));
    }
  };

  return (
    <>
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

        <div className="mt-xl flex flex-col-reverse gap-sm border-t border-border pt-lg sm:flex-row sm:justify-end">
          <Button variant="secondary" asChild>
            <Link to={historyPath} replace>Cancel</Link>
          </Button>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving..." : "Save visit"}
          </Button>
        </div>
      </form>
    </>
  );
}
