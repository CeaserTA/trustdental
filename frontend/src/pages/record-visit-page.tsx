import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, Lock, Send } from "lucide-react";
import { clinicalApi, patientsApi, type PatientDetail, type VisitSummary } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDateTime } from "@/lib/formatters";
import { VISIT_STATUS_LABELS, visitStatusVariant } from "@/lib/visit-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

const visitSchema = z.object({
  chief_complaint: z.string().trim().min(2, "Enter the chief complaint."),
  diagnosis: z.string().trim().min(2, "Enter the clinical diagnosis."),
  treatment_notes: z.string().trim().min(2, "Enter treatment notes."),
  teeth_treated: z.string().trim().optional().or(z.literal("")),
  follow_up_date: z.string().optional().or(z.literal("")),
  edit_reason: z.string().trim().optional().or(z.literal("")),
});

type VisitFormValues = z.infer<typeof visitSchema>;

export function RecordVisitPage() {
  const { id, visitId: rawVisitId } = useParams();
  const patientId = Number(id);
  const visitId = rawVisitId ? Number(rawVisitId) : null;
  const validPatientId = Number.isSafeInteger(patientId) && patientId > 0;
  const validVisitId = visitId !== null && Number.isSafeInteger(visitId) && visitId > 0;
  const historyPath = `/patients/${patientId}?tab=visits`;

  const patientQuery = useQuery({
    queryKey: ["patients", patientId],
    queryFn: () => patientsApi.get(patientId),
    enabled: validPatientId,
  });

  const visitQuery = useQuery({
    queryKey: ["clinical", "visit", visitId],
    queryFn: () => clinicalApi.getVisit(visitId!),
    enabled: validVisitId,
  });

  const patient = patientQuery.data?.data;
  const visit = visitQuery.data?.data;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-lg">
      <PageHeader
        title={validVisitId ? "Clinical visit" : "Record historical visit (Admin)"}
        description={
          patient
            ? `${patient.full_name} · ${patient.patient_number}${visit?.checked_in_at ? ` · Checked in ${formatDateTime(visit.checked_in_at)}` : ""}`
            : undefined
        }
        actions={
          <div className="flex items-center gap-sm">
            {visit ? (
              <Badge variant={visitStatusVariant(visit.status)}>
                {VISIT_STATUS_LABELS[visit.status]}
              </Badge>
            ) : null}
            <Button variant="secondary" asChild>
              <Link to={patient ? historyPath : "/patients"} replace>
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                {patient ? "Back to visits" : "Back to patients"}
              </Link>
            </Button>
          </div>
        }
      />
      <Card>
        <CardContent>
          {patientQuery.isLoading || (validVisitId && visitQuery.isLoading) ? (
            <p role="status" className="font-body text-body-md text-text-secondary">
              Loading visit record...
            </p>
          ) : !patient ? (
            <p role="alert" className="font-body text-body-md text-alert-danger-text">
              {getPlainErrorMessage(patientQuery.error, "Patient record not found.")}
            </p>
          ) : validVisitId && !visit ? (
            <p role="alert" className="font-body text-body-md text-alert-danger-text">
              {getPlainErrorMessage(visitQuery.error, "Visit record not found.")}
            </p>
          ) : validVisitId && visit && visit.patient_id !== patient.id ? (
            <p role="alert" className="font-body text-body-md text-alert-danger-text">
              This visit does not belong to the selected patient.
            </p>
          ) : validVisitId && visit ? (
            <ActiveVisitForm key={visit.id} patient={patient} visit={visit} historyPath={historyPath} />
          ) : (
            <HistoricalVisitForm key={patient.id} patient={patient} historyPath={historyPath} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ActiveVisitForm({
  patient,
  visit,
  historyPath,
}: {
  patient: PatientDetail;
  visit: VisitSummary;
  historyPath: string;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [confirmSendOpen, setConfirmSendOpen] = React.useState(false);

  const isAdmin = user?.role === "admin";
  const isAssignedDentist = user?.role === "dentist" && visit.dentist_id === user.id;
  const isWithDoctor = visit.status === "with_doctor";
  const isLocked = !isWithDoctor;
  const canEdit = (isWithDoctor && (isAssignedDentist || isAdmin)) || (isLocked && isAdmin);
  const canSendToBilling = isWithDoctor && (isAssignedDentist || isAdmin);

  const form = useForm<VisitFormValues>({
    resolver: zodResolver(visitSchema),
    defaultValues: {
      chief_complaint: visit.chief_complaint ?? "",
      diagnosis: visit.diagnosis ?? "",
      treatment_notes: visit.treatment_notes ?? "",
      teeth_treated: visit.teeth_treated ?? "",
      follow_up_date: visit.follow_up_date ?? "",
      edit_reason: "",
    },
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["clinical", "visit", visit.id] });
    queryClient.invalidateQueries({ queryKey: ["clinical", "visits", patient.id] });
    queryClient.invalidateQueries({ queryKey: ["visits"] });
    queryClient.invalidateQueries({ queryKey: ["patients", patient.id] });
    queryClient.invalidateQueries({ queryKey: ["appointments"] });
  };

  const saveVisit = async (values: VisitFormValues) => {
    setServerError(null);
    if (isLocked && isAdmin && (!values.edit_reason || values.edit_reason.trim().length < 3)) {
      setServerError("Enter a reason (at least 3 characters) to edit a locked visit.");
      return false;
    }
    try {
      await clinicalApi.updateVisit(visit.id, {
        chief_complaint: values.chief_complaint,
        diagnosis: values.diagnosis,
        treatment_notes: values.treatment_notes,
        teeth_treated: values.teeth_treated || null,
        follow_up_date: values.follow_up_date || null,
        ...(isLocked && isAdmin ? { edit_reason: values.edit_reason?.trim() } : {}),
      });
      invalidateAll();
      toast({
        variant: "success",
        title: "Visit notes saved",
      });
      return true;
    } catch (err) {
      setServerError(getPlainErrorMessage(err));
      return false;
    }
  };

  const sendToBillingMutation = useMutation({
    mutationFn: () => clinicalApi.sendVisitToBilling(visit.id),
    onSuccess: () => {
      invalidateAll();
      toast({
        variant: "success",
        title: "Visit sent to billing",
        description: `${patient.full_name} is now ready for billing.`,
      });
      setConfirmSendOpen(false);
      navigate("/appointments?view=queue", { replace: true });
    },
    onError: (err) => {
      setConfirmSendOpen(false);
      setServerError(getPlainErrorMessage(err));
    },
  });

  return (
    <>
      {isLocked ? (
        <div className="mb-lg flex items-center gap-sm rounded border border-border bg-surface-subtle px-md py-sm font-body text-body-md text-text-secondary">
          <Lock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>
            Clinical notes are locked because this visit is{" "}
            <strong>{VISIT_STATUS_LABELS[visit.status]}</strong>.
            {isAdmin ? " As Admin, you may still edit with a required reason." : ""}
          </span>
        </div>
      ) : null}

      {serverError ? (
        <div
          role="alert"
          className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
        >
          {serverError}
        </div>
      ) : null}

      <form
        onSubmit={form.handleSubmit(async (values) => {
          await saveVisit(values);
        })}
        className="flex flex-col gap-md"
        noValidate
      >
        <FormField
          label="Chief complaint"
          htmlFor="vf-complaint"
          required
          error={form.formState.errors.chief_complaint?.message}
        >
          <Input
            id="vf-complaint"
            disabled={!canEdit}
            placeholder="e.g. Toothache lower left molar"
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
            disabled={!canEdit}
            placeholder="e.g. Dental caries, tooth 36"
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
            disabled={!canEdit}
            placeholder="Procedures performed, anaesthesia used, materials, post-op advice..."
            error={Boolean(form.formState.errors.treatment_notes)}
            {...form.register("treatment_notes")}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <FormField label="Teeth treated" htmlFor="vf-teeth" hint="Simple FDI numbers, e.g. 16, 26">
            <Input id="vf-teeth" disabled={!canEdit} placeholder="e.g. 36" {...form.register("teeth_treated")} />
          </FormField>

          <FormField label="Follow-up date" htmlFor="vf-followup">
            <DatePicker
              id="vf-followup"
              disabled={!canEdit}
              value={form.watch("follow_up_date") ?? ""}
              onChange={(v) => form.setValue("follow_up_date", v)}
            />
          </FormField>
        </div>

        {isLocked && isAdmin ? (
          <FormField
            label="Admin edit reason"
            htmlFor="vf-edit-reason"
            required
            hint="Recorded in the audit log."
          >
            <Textarea
              id="vf-edit-reason"
              placeholder="Explain why you are editing locked clinical notes"
              {...form.register("edit_reason")}
            />
          </FormField>
        ) : null}

        <div className="mt-xl flex flex-col-reverse gap-sm border-t border-border pt-lg sm:flex-row sm:items-center sm:justify-between">
          <Button variant="secondary" asChild>
            <Link to={historyPath} replace>
              Back to patient
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-sm">
            {canEdit ? (
              <Button type="submit" variant={canSendToBilling ? "secondary" : "primary"} disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Saving..." : "Save notes"}
              </Button>
            ) : null}
            {canSendToBilling ? (
              <Button
                type="button"
                variant="primary"
                disabled={form.formState.isSubmitting || sendToBillingMutation.isPending}
                onClick={async () => {
                  const ok = await form.trigger();
                  if (!ok) return;
                  const saved = await saveVisit(form.getValues());
                  if (saved) setConfirmSendOpen(true);
                }}
              >
                <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Send to billing</span>
              </Button>
            ) : null}
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={confirmSendOpen}
        onOpenChange={setConfirmSendOpen}
        title="Send visit to billing?"
        description={`This will mark ${patient.full_name}'s visit as Ready for billing, complete the appointment, and lock clinical notes for editing.`}
        confirmLabel="Send to billing"
        isLoading={sendToBillingMutation.isPending}
        onConfirm={() => sendToBillingMutation.mutate()}
      />
    </>
  );
}

function HistoricalVisitForm({
  patient,
  historyPath,
}: {
  patient: PatientDetail;
  historyPath: string;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState("");

  const form = useForm<VisitFormValues>({
    resolver: zodResolver(visitSchema),
    defaultValues: {
      chief_complaint: "",
      diagnosis: "",
      treatment_notes: "",
      teeth_treated: "",
      follow_up_date: "",
    },
  });

  if (user?.role !== "admin") {
    return (
      <div className="flex flex-col gap-md">
        <p className="font-body text-body-md text-text-secondary">
          Visits start from check-in. Check the patient in from Today&apos;s appointments or the Walk-in queue, then click Start to open the visit.
        </p>
        <div>
          <Button variant="secondary" asChild>
            <Link to="/appointments?view=queue">Open Today&apos;s queue</Link>
          </Button>
        </div>
      </div>
    );
  }

  const onSubmit = async (values: VisitFormValues) => {
    setServerError(null);
    if (reason.trim().length < 3) {
      setServerError("A reason is required to record a historical visit.");
      return;
    }
    try {
      await clinicalApi.createVisit(patient.id, {
        visited_at: new Date().toISOString(),
        chief_complaint: values.chief_complaint,
        diagnosis: values.diagnosis,
        treatment_notes: values.treatment_notes,
        teeth_treated: values.teeth_treated || null,
        follow_up_date: values.follow_up_date || null,
        reason: reason.trim(),
      });
      queryClient.invalidateQueries({ queryKey: ["clinical", "visits", patient.id] });
      queryClient.invalidateQueries({ queryKey: ["patients", patient.id] });
      toast({ variant: "success", title: "Historical visit recorded" });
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
        <FormField label="Reason for historical entry" htmlFor="vf-hist-reason" required>
          <Input
            id="vf-hist-reason"
            placeholder="e.g. Backfilling paper chart from before system go-live"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>

        <FormField
          label="Chief complaint"
          htmlFor="vf-complaint"
          required
          error={form.formState.errors.chief_complaint?.message}
        >
          <Input id="vf-complaint" {...form.register("chief_complaint")} />
        </FormField>

        <FormField
          label="Diagnosis"
          htmlFor="vf-diagnosis"
          required
          error={form.formState.errors.diagnosis?.message}
        >
          <Input id="vf-diagnosis" {...form.register("diagnosis")} />
        </FormField>

        <FormField
          label="Treatment notes"
          htmlFor="vf-notes"
          required
          error={form.formState.errors.treatment_notes?.message}
        >
          <Textarea id="vf-notes" {...form.register("treatment_notes")} />
        </FormField>

        <div className="mt-xl flex justify-end gap-sm border-t border-border pt-lg">
          <Button variant="secondary" asChild>
            <Link to={historyPath} replace>Cancel</Link>
          </Button>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? "Saving..." : "Record historical visit"}
          </Button>
        </div>
      </form>
    </>
  );
}
