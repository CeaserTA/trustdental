import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  AlertTriangle,
  ArrowLeft,
  ClipboardList,
  ExternalLink,
  Lock,
  Pencil,
  Pill,
  Plus,
  Printer,
  Save,
  Send,
  Trash2,
} from "lucide-react";
import {
  clinicalApi,
  patientsApi,
  type PatientDetail,
  type PrescriptionItemLine,
  type VisitServiceLine,
  type VisitSummary,
} from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { calculateAge, formatDate, formatDateTime, formatUGX } from "@/lib/formatters";
import { VISIT_STATUS_LABELS, visitStatusVariant } from "@/lib/visit-utils";
import {
  AddFromPlanDialog,
  AddMedicineDialog,
  AddServiceDialog,
  PlanNextStepsDialog,
} from "@/components/clinical/workspace-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

const visitSchema = z.object({
  chief_complaint: z.string().trim().optional().or(z.literal("")),
  diagnosis: z.string().trim().optional().or(z.literal("")),
  treatment_notes: z.string().trim().optional().or(z.literal("")),
  teeth_treated: z.string().trim().optional().or(z.literal("")),
  follow_up_date: z.string().optional().or(z.literal("")),
  edit_reason: z.string().trim().optional().or(z.literal("")),
});

type VisitFormValues = z.infer<typeof visitSchema>;

function consultationBadgeLabel(visit: VisitSummary): { label: string; variant: "paid" | "pending" | "neutral" } {
  if (visit.status === "awaiting_consultation_fee") {
    return { label: "Consultation awaiting fee", variant: "pending" };
  }
  switch (visit.consultation_cleared_via) {
    case "payment":
      return { label: "Consultation paid", variant: "paid" };
    case "insurance":
      return { label: "Consultation insured", variant: "paid" };
    case "waiver":
      return { label: "Consultation waived", variant: "pending" };
    case "credit":
      return { label: "Consultation credited", variant: "paid" };
    default:
      return { label: "Consultation not required", variant: "neutral" };
  }
}

export function RecordVisitPage() {
  const { user } = useAuth();
  const { id, visitId: rawVisitId } = useParams();
  const patientId = Number(id);
  const visitId = rawVisitId ? Number(rawVisitId) : null;
  const validPatientId = Number.isSafeInteger(patientId) && patientId > 0;
  const validVisitId = visitId !== null && Number.isSafeInteger(visitId) && visitId > 0;
  const historyPath = `/patients/${patientId}?tab=visits`;

  // Accountant cannot open clinical visit workspace
  if (user?.role === "accountant") {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-lg">
        <Card>
          <CardContent className="flex flex-col items-start gap-md py-xl">
            <div className="flex items-center gap-sm text-alert-danger-text">
              <Lock className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="font-title text-section-title">You do not have access</h2>
            </div>
            <p className="font-body text-body-md text-text-secondary">
              Clinical visits and prescriptions are restricted to clinical and front-desk staff.
            </p>
            <Button variant="secondary" asChild>
              <Link to="/billing">Back to billing</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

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
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-lg pb-24">
      <PageHeader
        title={validVisitId ? "Doctor workspace" : "Record historical visit (Admin)"}
        description={
          patient
            ? `${patient.full_name} · ${patient.patient_number}${
                visit?.checked_in_at ? ` · Checked in ${formatDateTime(visit.checked_in_at)}` : ""
              }`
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
                <span>{patient ? "Back to visits" : "Back to patients"}</span>
              </Link>
            </Button>
          </div>
        }
      />

      {patientQuery.isLoading || (validVisitId && visitQuery.isLoading) ? (
        <Card>
          <CardContent className="py-xl">
            <p role="status" className="font-body text-body-md text-text-secondary">
              Loading visit workspace...
            </p>
          </CardContent>
        </Card>
      ) : !patient ? (
        <Card>
          <CardContent className="py-xl">
            <p role="alert" className="font-body text-body-md text-alert-danger-text">
              {getPlainErrorMessage(patientQuery.error, "Patient record not found.")}
            </p>
          </CardContent>
        </Card>
      ) : validVisitId && !visit ? (
        <Card>
          <CardContent className="py-xl">
            <p role="alert" className="font-body text-body-md text-alert-danger-text">
              {getPlainErrorMessage(visitQuery.error, "Visit record not found.")}
            </p>
          </CardContent>
        </Card>
      ) : validVisitId && visit && visit.patient_id !== patient.id ? (
        <Card>
          <CardContent className="py-xl">
            <p role="alert" className="font-body text-body-md text-alert-danger-text">
              This visit does not belong to the selected patient.
            </p>
          </CardContent>
        </Card>
      ) : validVisitId && visit ? (
        <DoctorWorkspace key={visit.id} patient={patient} visit={visit} historyPath={historyPath} />
      ) : (
        <Card>
          <CardContent>
            <HistoricalVisitForm key={patient.id} patient={patient} historyPath={historyPath} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function DoctorWorkspace({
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
  const [adminUnlocked, setAdminUnlocked] = React.useState(false);
  const [adminEditReason, setAdminEditReason] = React.useState("");

  // Dialog states
  const [addServiceOpen, setAddServiceOpen] = React.useState(false);
  const [addFromPlanOpen, setAddFromPlanOpen] = React.useState(false);
  const [addMedicineOpen, setAddMedicineOpen] = React.useState(false);
  const [planNextStepsOpen, setPlanNextStepsOpen] = React.useState(false);
  const [removingService, setRemovingService] = React.useState<VisitServiceLine | null>(null);
  const [removingMed, setRemovingMed] = React.useState<PrescriptionItemLine | null>(null);
  const [confirmSendOpen, setConfirmSendOpen] = React.useState(false);

  const isAdmin = user?.role === "admin";
  const isReceptionist = user?.role === "receptionist";
  const isAssignedDentist = user?.role === "dentist" && visit.dentist_id === user.id;
  const isWithDoctor = visit.status === "with_doctor";
  const isLocked = !isWithDoctor;
  const canEdit =
    (isWithDoctor && (isAssignedDentist || isAdmin)) ||
    (isLocked && isAdmin && adminUnlocked);
  const canSendToBilling = isWithDoctor && (isAssignedDentist || isAdmin);

  const apiBase = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(/\/+$/, "");

  const servicesCatalogQuery = useQuery({
    queryKey: ["services", "workspace"],
    queryFn: () => clinicalApi.listServices({ for_workspace: true }),
    enabled: canEdit || (isLocked && isAdmin),
  });

  const plansQuery = useQuery({
    queryKey: ["clinical", "plans", patient.id],
    queryFn: () => clinicalApi.listTreatmentPlans(patient.id),
  });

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

  const [rxNotes, setRxNotes] = React.useState(visit.prescription?.notes ?? "");
  React.useEffect(() => {
    setRxNotes(visit.prescription?.notes ?? "");
  }, [visit.prescription?.notes]);

  const isDirty = form.formState.isDirty || rxNotes !== (visit.prescription?.notes ?? "");

  // Warn before closing/leaving browser tab with unsaved changes
  React.useEffect(() => {
    if (!isDirty || !canEdit) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty, canEdit]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["clinical", "visit", visit.id] });
    queryClient.invalidateQueries({ queryKey: ["clinical", "visits", patient.id] });
    queryClient.invalidateQueries({ queryKey: ["clinical", "plans", patient.id] });
    queryClient.invalidateQueries({ queryKey: ["visits"] });
    queryClient.invalidateQueries({ queryKey: ["patients", patient.id] });
    queryClient.invalidateQueries({ queryKey: ["appointments"] });
  };

  const requireAdminReasonIfLocked = (): string | undefined => {
    if (!isLocked) return undefined;
    const clean = adminEditReason.trim();
    if (clean.length < 3) {
      setServerError("Enter an Admin edit reason (at least 3 characters) before making changes to a locked visit.");
      return undefined;
    }
    return clean;
  };

  const saveVisit = async (values: VisitFormValues, silent = false) => {
    setServerError(null);
    const lockReason = isLocked && isAdmin ? adminEditReason.trim() : undefined;
    if (isLocked && isAdmin && (!lockReason || lockReason.length < 3)) {
      setServerError("Enter an Admin edit reason (at least 3 characters) to edit a locked visit.");
      return false;
    }
    try {
      await clinicalApi.updateVisit(visit.id, {
        chief_complaint: values.chief_complaint || null,
        diagnosis: values.diagnosis || null,
        treatment_notes: values.treatment_notes || null,
        teeth_treated: values.teeth_treated || null,
        follow_up_date: values.follow_up_date || null,
        ...(lockReason ? { edit_reason: lockReason } : {}),
      });
      if (rxNotes !== (visit.prescription?.notes ?? "")) {
        await clinicalApi.updatePrescriptionNotes(visit.id, rxNotes.trim() || null, lockReason);
      }
      form.reset(values);
      invalidateAll();
      if (!silent) {
        toast({ variant: "success", title: "Visit saved" });
      }
      return true;
    } catch (err) {
      setServerError(getPlainErrorMessage(err));
      return false;
    }
  };

  const addServiceMutation = useMutation({
    mutationFn: (payload: { service_id: number; quantity: number; tooth_number: string | null }) => {
      const lockReason = isLocked ? requireAdminReasonIfLocked() : undefined;
      if (isLocked && !lockReason) throw new Error("Admin edit reason is required.");
      return clinicalApi.addVisitService(visit.id, { ...payload, edit_reason: lockReason });
    },
    onSuccess: () => {
      invalidateAll();
      setAddServiceOpen(false);
      toast({ variant: "success", title: "Service added to visit" });
    },
    onError: (err) => setServerError(getPlainErrorMessage(err)),
  });

  const addFromPlanMutation = useMutation({
    mutationFn: (planItemId: number) => {
      const lockReason = isLocked ? requireAdminReasonIfLocked() : undefined;
      if (isLocked && !lockReason) throw new Error("Admin edit reason is required.");
      return clinicalApi.addVisitServiceFromPlanItem(visit.id, {
        treatment_plan_item_id: planItemId,
        edit_reason: lockReason,
      });
    },
    onSuccess: () => {
      invalidateAll();
      setAddFromPlanOpen(false);
      toast({ variant: "success", title: "Planned procedure recorded as performed" });
    },
    onError: (err) => setServerError(getPlainErrorMessage(err)),
  });

  const deleteServiceMutation = useMutation({
    mutationFn: (vs: VisitServiceLine) => {
      const lockReason = isLocked ? requireAdminReasonIfLocked() : undefined;
      if (isLocked && !lockReason) throw new Error("Admin edit reason is required.");
      return clinicalApi.deleteVisitService(visit.id, vs.id, lockReason);
    },
    onSuccess: () => {
      invalidateAll();
      setRemovingService(null);
      toast({ variant: "info", title: "Service removed from visit" });
    },
    onError: (err) => {
      setRemovingService(null);
      setServerError(getPlainErrorMessage(err));
    },
  });

  const addMedicineMutation = useMutation({
    mutationFn: (payload: Parameters<typeof clinicalApi.addPrescriptionItem>[1]) => {
      const lockReason = isLocked ? requireAdminReasonIfLocked() : undefined;
      if (isLocked && !lockReason) throw new Error("Admin edit reason is required.");
      return clinicalApi.addPrescriptionItem(visit.id, { ...payload, edit_reason: lockReason });
    },
    onSuccess: (res) => {
      invalidateAll();
      setAddMedicineOpen(false);
      toast({
        variant: "success",
        title: "Medicine added to prescription",
        description: res.allergy_warning
          ? "Allergy acknowledgement recorded in the audit log."
          : undefined,
      });
    },
    onError: (err) => setServerError(getPlainErrorMessage(err)),
  });

  const deleteMedicineMutation = useMutation({
    mutationFn: (item: PrescriptionItemLine) => {
      const lockReason = isLocked ? requireAdminReasonIfLocked() : undefined;
      if (isLocked && !lockReason) throw new Error("Admin edit reason is required.");
      return clinicalApi.deletePrescriptionItem(visit.id, item.id, lockReason);
    },
    onSuccess: () => {
      invalidateAll();
      setRemovingMed(null);
      toast({ variant: "info", title: "Medicine removed from prescription" });
    },
    onError: (err) => {
      setRemovingMed(null);
      setServerError(getPlainErrorMessage(err));
    },
  });

  const planNextStepsMutation = useMutation({
    mutationFn: async (payload: {
      planId: number | null;
      newPlanTitle: string;
      service_id: number | null;
      description: string;
      tooth_number: string | null;
      quantity: number;
      unit_price: number;
    }) => {
      if (payload.planId === null) {
        return clinicalApi.createTreatmentPlan(patient.id, {
          title: payload.newPlanTitle,
          items: [
            {
              service_id: payload.service_id,
              description: payload.description,
              tooth_number: payload.tooth_number,
              quantity: payload.quantity,
              unit_price: payload.unit_price,
            },
          ],
        });
      }
      return clinicalApi.addTreatmentPlanItem(payload.planId, {
        service_id: payload.service_id,
        description: payload.description,
        tooth_number: payload.tooth_number,
        quantity: payload.quantity,
      });
    },
    onSuccess: () => {
      invalidateAll();
      setPlanNextStepsOpen(false);
      toast({ variant: "success", title: "Added to treatment plan" });
    },
    onError: (err) => setServerError(getPlainErrorMessage(err)),
  });

  const performedServices = visit.services ?? [];
  const prescription = visit.prescription ?? null;
  const rxItems = prescription?.items ?? [];

  const servicesTotal = performedServices.reduce((sum, s) => sum + s.line_total, 0);
  const clinicMedicines = rxItems.filter((i) => i.supplied_by_clinic);
  const medicinesTotal = clinicMedicines.reduce((sum, i) => sum + i.line_total, 0);
  const estimatedTotal = servicesTotal + medicinesTotal;
  const isEmptyVisit = performedServices.length === 0 && rxItems.length === 0;

  const sendToBillingMutation = useMutation({
    mutationFn: () =>
      clinicalApi.sendVisitToBilling(
        visit.id,
        isEmptyVisit ? { confirm_empty: true } : undefined
      ),
    onSuccess: (res) => {
      invalidateAll();
      const total = res.summary?.estimated_total ?? estimatedTotal;
      toast({
        variant: "success",
        title: "Visit sent to billing",
        description: `${patient.full_name} ready for billing (Est. ${formatUGX(total)}).`,
      });
      setConfirmSendOpen(false);
      navigate("/appointments?view=queue", { replace: true });
    },
    onError: (err) => {
      setConfirmSendOpen(false);
      setServerError(getPlainErrorMessage(err));
    },
  });

  const plans = plansQuery.data?.data ?? [];
  const activePlans = plans.filter((p) => p.status !== "cancelled");
  const planStats = React.useMemo(() => {
    const allItems = activePlans.flatMap((p) => p.items.filter((i) => i.status !== "cancelled"));
    const performed = allItems.filter((i) => i.status === "completed").length;
    const remaining = allItems.filter((i) => i.status === "planned").length;
    return { total: allItems.length, performed, remaining };
  }, [activePlans]);

  const patientAge = calculateAge(patient.date_of_birth, new Date());
  const consBadge = consultationBadgeLabel(visit);
  const catalogItems = servicesCatalogQuery.data?.data ?? [];

  const handleOpenSendConfirm = async () => {
    setServerError(null);
    const values = form.getValues();
    if (!values.diagnosis || !values.diagnosis.trim()) {
      setServerError("Please record a diagnosis before sending to billing.");
      return;
    }
    const ok = await saveVisit(values, true);
    if (ok) {
      setConfirmSendOpen(true);
    }
  };

  return (
    <div className="flex flex-col gap-lg">
      {/* Locked / read-only banner */}
      {isLocked ? (
        <div className="flex flex-col justify-between gap-md rounded border border-border bg-surface-subtle px-lg py-md sm:flex-row sm:items-center">
          <div className="flex items-center gap-sm font-body text-body-md text-text-secondary">
            <Lock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>
              This visit is locked (<strong>{VISIT_STATUS_LABELS[visit.status]}</strong>).
              {isReceptionist ? " Read-only view for Receptionist." : ""}
            </span>
          </div>
          {isAdmin && !adminUnlocked ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setAdminUnlocked(true)}
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Edit with reason</span>
            </Button>
          ) : null}
        </div>
      ) : isReceptionist ? (
        <div className="flex items-center gap-sm rounded border border-border bg-surface-subtle px-lg py-md font-body text-body-md text-text-secondary">
          <Lock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Read-only view for Receptionist. You can review services and print the prescription.</span>
        </div>
      ) : null}

      {isLocked && isAdmin && adminUnlocked ? (
        <Card>
          <CardContent className="pt-lg">
            <FormField
              label="Admin edit reason (required for every change to this locked visit)"
              htmlFor="ws-admin-reason"
              required
              hint="Recorded in the audit log."
            >
              <Input
                id="ws-admin-reason"
                value={adminEditReason}
                onChange={(e) => setAdminEditReason(e.target.value)}
                placeholder="e.g. Correcting missed procedure or clinical typo"
              />
            </FormField>
          </CardContent>
        </Card>
      ) : null}

      {serverError ? (
        <div
          role="alert"
          className="rounded border border-alert-danger-border bg-alert-danger-bg px-lg py-md font-body text-body-md text-alert-danger-text"
        >
          {serverError}
        </div>
      ) : null}

      {/* SECTION 1: Patient Banner */}
      <Card>
        <CardContent className="flex flex-col gap-md pt-lg">
          <div className="flex flex-col justify-between gap-md sm:flex-row sm:items-center">
            <div className="flex flex-col gap-xs">
              <div className="flex flex-wrap items-center gap-sm">
                <Link
                  to={`/patients/${patient.id}`}
                  className="font-title text-section-title text-text-primary hover:text-primary hover:underline"
                >
                  {patient.full_name}
                </Link>
                <Badge variant="neutral" className="tabular-nums">
                  {patient.patient_number}
                </Badge>
                <span className="font-body text-body-md text-text-secondary">
                  Age {patientAge ?? "—"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-md font-caption text-caption text-text-secondary">
                <span>
                  Last visit: {patient.last_visit_at ? formatDate(patient.last_visit_at) : "First visit"}
                </span>
                <span>Dentist: {visit.dentist_name}</span>
              </div>
            </div>
            <Badge variant={consBadge.variant}>{consBadge.label}</Badge>
          </div>

          {patient.allergies || patient.chronic_conditions ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-sm rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm text-alert-danger-text"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {patient.allergies ? (
                <span className="font-body text-body-semibold">Allergies: {patient.allergies}</span>
              ) : null}
              {patient.allergies && patient.chronic_conditions ? <span aria-hidden="true">·</span> : null}
              {patient.chronic_conditions ? (
                <span className="font-body text-body-semibold">
                  Chronic conditions: {patient.chronic_conditions}
                </span>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* SECTION 2: Complaint & Diagnosis */}
      <Card>
        <CardHeader>
          <CardTitle>Complaint &amp; diagnosis</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-md md:grid-cols-2">
          <FormField label="Chief complaint" htmlFor="vf-complaint">
            <Input
              id="vf-complaint"
              disabled={!canEdit}
              placeholder="e.g. Toothache lower left molar"
              {...form.register("chief_complaint")}
            />
          </FormField>
          <FormField label="Diagnosis" htmlFor="vf-diagnosis" required>
            <Input
              id="vf-diagnosis"
              disabled={!canEdit}
              placeholder="e.g. Dental caries, tooth 36"
              {...form.register("diagnosis")}
            />
          </FormField>
        </CardContent>
      </Card>

      {/* SECTION 3: Services Performed */}
      <Card>
        <CardHeader className="flex-wrap gap-sm">
          <div className="flex flex-col gap-xs">
            <CardTitle>Services performed</CardTitle>
            <span className="font-caption text-caption text-text-secondary">
              Recorded clinical procedures become billable at checkout. Consultation fees cannot be added here.
            </span>
          </div>
          {canEdit ? (
            <div className="flex flex-wrap items-center gap-xs">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setAddFromPlanOpen(true)}
              >
                <ClipboardList className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Add from treatment plan</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setAddServiceOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Add service</span>
              </Button>
            </div>
          ) : null}
        </CardHeader>
        <CardContent>
          {performedServices.length === 0 ? (
            <p className="font-body text-body-md text-text-secondary">
              No clinical services recorded for this visit yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle">
                    <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">
                      Service
                    </th>
                    <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">
                      Tooth
                    </th>
                    <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                      Qty
                    </th>
                    <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                      Price
                    </th>
                    <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                      Line total
                    </th>
                    {canEdit ? (
                      <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                        Action
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {performedServices.map((svc) => (
                    <tr key={svc.id}>
                      <td className="px-md py-sm font-body text-body-medium text-text-primary">
                        {svc.description}
                        {svc.treatment_plan_item_id ? (
                          <Badge variant="neutral" className="ml-xs">
                            From plan
                          </Badge>
                        ) : null}
                      </td>
                      <td className="px-md py-sm font-body text-body-md tabular-nums text-text-secondary">
                        {svc.tooth_number || "—"}
                      </td>
                      <td className="px-md py-sm text-right font-body text-body-md tabular-nums text-text-primary">
                        {svc.quantity}
                      </td>
                      <td className="px-md py-sm text-right font-body text-body-md tabular-nums text-text-secondary">
                        {formatUGX(svc.unit_price)}
                      </td>
                      <td className="px-md py-sm text-right font-body text-body-medium tabular-nums text-text-primary">
                        {formatUGX(svc.line_total)}
                      </td>
                      {canEdit ? (
                        <td className="px-md py-sm text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={svc.is_billed}
                            onClick={() => setRemovingService(svc)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-alert-danger-text" strokeWidth={1.75} aria-hidden="true" />
                            <span>Remove</span>
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* SECTION 4: Treatment Plan Summary */}
      <Card>
        <CardHeader className="flex-wrap gap-sm">
          <div className="flex flex-col gap-xs">
            <CardTitle>Treatment plan</CardTitle>
            <span className="font-caption text-caption text-text-secondary">
              {activePlans.length === 0
                ? "No active treatment plans for this patient."
                : `${activePlans.length} active plan(s) · ${planStats.total} planned · ${planStats.performed} performed · ${planStats.remaining} remaining`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-xs">
            {canEdit ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setPlanNextStepsOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Plan next steps</span>
              </Button>
            ) : null}
            <Button type="button" variant="link" size="sm" asChild>
              <Link to={`/patients/${patient.id}?tab=plans`}>
                <span>Full treatment plans</span>
                <ExternalLink className="ml-xs h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </CardHeader>
      </Card>

      {/* SECTION 5: Prescription */}
      <Card>
        <CardHeader className="flex-wrap gap-sm">
          <div className="flex flex-col gap-xs">
            <CardTitle>Prescription</CardTitle>
            <span className="font-caption text-caption text-text-secondary">
              Clinic-supplied medicines are included in the billing estimate; external medicines are printed on the prescription at UGX 0.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-xs">
            {prescription && rxItems.length > 0 ? (
              <Button type="button" variant="secondary" size="sm" asChild>
                <a
                  href={`${apiBase}/prescriptions/${prescription.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Print prescription</span>
                </a>
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setAddMedicineOpen(true)}
              >
                <Pill className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Add medicine</span>
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-md">
          {rxItems.length === 0 ? (
            <p className="font-body text-body-md text-text-secondary">
              No medicines prescribed for this visit yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle">
                    <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">
                      Medicine
                    </th>
                    <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">
                      Regimen
                    </th>
                    <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                      Qty
                    </th>
                    <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">
                      Supply
                    </th>
                    <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                      Total
                    </th>
                    {canEdit ? (
                      <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                        Action
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rxItems.map((item) => (
                    <tr key={item.id}>
                      <td className="px-md py-sm">
                        <div className="flex flex-col">
                          <span className="font-body text-body-medium text-text-primary">
                            {item.medicine_name}
                            {item.strength ? ` ${item.strength}` : ""}
                          </span>
                          {item.instructions ? (
                            <span className="font-caption text-caption text-text-secondary">
                              {item.instructions}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-md py-sm font-body text-body-md text-text-secondary">
                        {item.dose} · {item.frequency}
                        {item.duration_days ? ` · ${item.duration_days}d` : ""}
                      </td>
                      <td className="px-md py-sm text-right font-body text-body-md tabular-nums text-text-primary">
                        {item.quantity}
                      </td>
                      <td className="px-md py-sm whitespace-nowrap">
                        <Badge variant={item.supplied_by_clinic ? "paid" : "neutral"}>
                          {item.supplied_by_clinic ? "Supplied by clinic" : "Buy elsewhere"}
                        </Badge>
                      </td>
                      <td className="px-md py-sm text-right font-body text-body-medium tabular-nums text-text-primary">
                        {formatUGX(item.line_total)}
                      </td>
                      {canEdit ? (
                        <td className="px-md py-sm text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={Boolean(item.billed_invoice_id)}
                            onClick={() => setRemovingMed(item)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-alert-danger-text" strokeWidth={1.75} aria-hidden="true" />
                            <span>Remove</span>
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <FormField label="Prescription notes (optional)" htmlFor="rx-notes">
            <Input
              id="rx-notes"
              disabled={!canEdit}
              value={rxNotes}
              onChange={(e) => setRxNotes(e.target.value)}
              placeholder="General instructions printed on the prescription"
            />
          </FormField>
        </CardContent>
      </Card>

      {/* SECTION 6: Notes, Teeth Treated & Follow-Up Date */}
      <Card>
        <CardHeader>
          <CardTitle>Clinical notes &amp; follow-up</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-md">
          <FormField label="Treatment notes" htmlFor="vf-notes">
            <Textarea
              id="vf-notes"
              disabled={!canEdit}
              placeholder="Procedures performed, anaesthesia used, materials, post-op advice..."
              {...form.register("treatment_notes")}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Teeth treated" htmlFor="vf-teeth" hint="FDI numbers, e.g. 16, 36">
              <Input
                id="vf-teeth"
                disabled={!canEdit}
                placeholder="e.g. 36"
                {...form.register("teeth_treated")}
              />
            </FormField>
            <FormField label="Follow-up date" htmlFor="vf-followup">
              <DatePicker
                id="vf-followup"
                disabled={!canEdit}
                value={form.watch("follow_up_date") ?? ""}
                onChange={(v) => form.setValue("follow_up_date", v, { shouldDirty: true })}
              />
            </FormField>
          </div>
        </CardContent>
      </Card>

      {/* SECTION 7: Sticky Footer */}
      <footer
        aria-label="Visit billing summary and actions"
        className="sticky bottom-0 z-10 flex flex-col justify-between gap-md rounded border border-border bg-surface px-lg py-md shadow-xs sm:flex-row sm:items-center"
      >
        <div className="font-body text-body-medium tabular-nums text-text-primary">
          Services {formatUGX(servicesTotal)} | Medicines {formatUGX(medicinesTotal)} | Total{" "}
          <strong>{formatUGX(estimatedTotal)}</strong>
        </div>

        <div className="flex flex-wrap items-center gap-sm">
          <Button variant="secondary" asChild>
            <Link to={historyPath} replace>
              Back
            </Link>
          </Button>
          {canEdit ? (
            <Button
              type="button"
              variant={canSendToBilling ? "secondary" : "primary"}
              disabled={form.formState.isSubmitting}
              onClick={() => saveVisit(form.getValues())}
            >
              <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{form.formState.isSubmitting ? "Saving..." : "Save"}</span>
            </Button>
          ) : null}
          {canSendToBilling ? (
            <Button
              type="button"
              variant="primary"
              disabled={form.formState.isSubmitting || sendToBillingMutation.isPending}
              onClick={handleOpenSendConfirm}
            >
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Send to billing</span>
            </Button>
          ) : null}
        </div>
      </footer>

      {/* Dialogs */}
      <AddServiceDialog
        open={addServiceOpen}
        onOpenChange={setAddServiceOpen}
        services={catalogItems}
        isPending={addServiceMutation.isPending}
        onSubmit={(payload) => addServiceMutation.mutate(payload)}
      />

      <AddFromPlanDialog
        open={addFromPlanOpen}
        onOpenChange={setAddFromPlanOpen}
        plans={plans}
        isPending={addFromPlanMutation.isPending}
        onSelectPlanItem={(planItemId) => addFromPlanMutation.mutate(planItemId)}
      />

      <AddMedicineDialog
        open={addMedicineOpen}
        onOpenChange={setAddMedicineOpen}
        medicines={catalogItems}
        patientAllergies={patient.allergies}
        isPending={addMedicineMutation.isPending}
        onSubmit={(payload) => addMedicineMutation.mutate(payload)}
      />

      <PlanNextStepsDialog
        open={planNextStepsOpen}
        onOpenChange={setPlanNextStepsOpen}
        plans={plans}
        services={catalogItems}
        isPending={planNextStepsMutation.isPending}
        onAddProcedure={(payload) => planNextStepsMutation.mutate(payload)}
      />

      <ConfirmDialog
        open={Boolean(removingService)}
        onOpenChange={(open) => !open && setRemovingService(null)}
        title="Remove performed service?"
        description={
          removingService
            ? `Remove "${removingService.description}" (${formatUGX(removingService.line_total)}) from this visit?`
            : ""
        }
        confirmLabel="Remove"
        destructive
        isLoading={deleteServiceMutation.isPending}
        onConfirm={() => removingService && deleteServiceMutation.mutate(removingService)}
      />

      <ConfirmDialog
        open={Boolean(removingMed)}
        onOpenChange={(open) => !open && setRemovingMed(null)}
        title="Remove prescribed medicine?"
        description={
          removingMed
            ? `Remove "${removingMed.medicine_name}" from this prescription?`
            : ""
        }
        confirmLabel="Remove"
        destructive
        isLoading={deleteMedicineMutation.isPending}
        onConfirm={() => removingMed && deleteMedicineMutation.mutate(removingMed)}
      />

      <ConfirmDialog
        open={confirmSendOpen}
        onOpenChange={setConfirmSendOpen}
        title="Send visit to billing?"
        description={
          isEmptyVisit
            ? `No services or medicines were recorded. Send anyway? This will mark ${patient.full_name}'s visit ready for billing and lock clinical records.`
            : `Services: ${performedServices.length} (${formatUGX(servicesTotal)}) · Clinic medicines: ${clinicMedicines.length} (${formatUGX(medicinesTotal)}) · Total: ${formatUGX(estimatedTotal)}. Clinical records will lock after sending.`
        }
        confirmLabel="Send to billing"
        isLoading={sendToBillingMutation.isPending}
        onConfirm={() => sendToBillingMutation.mutate()}
      />
    </div>
  );
}

const historicalSchema = z.object({
  visited_at: z.string().min(1, "Enter the visit date."),
  chief_complaint: z.string().trim().min(2, "Enter the chief complaint."),
  diagnosis: z.string().trim().min(2, "Enter the clinical diagnosis."),
  treatment_notes: z.string().trim().min(2, "Enter treatment notes."),
  teeth_treated: z.string().trim().optional().or(z.literal("")),
  follow_up_date: z.string().optional().or(z.literal("")),
  reason: z.string().trim().min(3, "Enter a reason (at least 3 characters)."),
});

type HistoricalFormValues = z.infer<typeof historicalSchema>;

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

  const form = useForm<HistoricalFormValues>({
    resolver: zodResolver(historicalSchema),
    defaultValues: {
      visited_at: new Date().toISOString().slice(0, 10),
      chief_complaint: "",
      diagnosis: "",
      treatment_notes: "",
      teeth_treated: "",
      follow_up_date: "",
      reason: "",
    },
  });

  if (user?.role !== "admin") {
    return (
      <div className="flex flex-col gap-md">
        <p role="alert" className="font-body text-body-md text-text-secondary">
          Visits start from check-in. Check in the patient&apos;s appointment or register a walk-in from Today&apos;s queue.
        </p>
        <div>
          <Button variant="primary" asChild>
            <Link to="/appointments?view=queue">Open today&apos;s queue</Link>
          </Button>
        </div>
      </div>
    );
  }

  const onSubmit = async (values: HistoricalFormValues) => {
    setServerError(null);
    try {
      await clinicalApi.createVisit(patient.id, {
        visited_at: `${values.visited_at}T10:00:00+03:00`,
        chief_complaint: values.chief_complaint,
        diagnosis: values.diagnosis,
        treatment_notes: values.treatment_notes,
        teeth_treated: values.teeth_treated || null,
        follow_up_date: values.follow_up_date || null,
        reason: values.reason,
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
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-md" noValidate>
      {serverError ? (
        <div
          role="alert"
          className="rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
        >
          {serverError}
        </div>
      ) : null}

      <FormField
        label="Visit date"
        htmlFor="hv-date"
        required
        error={form.formState.errors.visited_at?.message}
      >
        <DatePicker
          id="hv-date"
          value={form.watch("visited_at")}
          onChange={(v) => form.setValue("visited_at", v)}
        />
      </FormField>

      <FormField
        label="Chief complaint"
        htmlFor="hv-complaint"
        required
        error={form.formState.errors.chief_complaint?.message}
      >
        <Input id="hv-complaint" {...form.register("chief_complaint")} />
      </FormField>

      <FormField
        label="Diagnosis"
        htmlFor="hv-diagnosis"
        required
        error={form.formState.errors.diagnosis?.message}
      >
        <Input id="hv-diagnosis" {...form.register("diagnosis")} />
      </FormField>

      <FormField
        label="Treatment notes"
        htmlFor="hv-notes"
        required
        error={form.formState.errors.treatment_notes?.message}
      >
        <Textarea id="hv-notes" {...form.register("treatment_notes")} />
      </FormField>

      <FormField
        label="Reason for recording historical visit"
        htmlFor="hv-reason"
        required
        hint="Required for Admin backfill (audited)."
        error={form.formState.errors.reason?.message}
      >
        <Textarea
          id="hv-reason"
          placeholder="e.g. Backfilling visit from paper chart"
          {...form.register("reason")}
        />
      </FormField>

      <div className="mt-lg flex items-center justify-end gap-sm border-t border-border pt-lg">
        <Button variant="secondary" asChild>
          <Link to={historyPath} replace>
            Cancel
          </Link>
        </Button>
        <Button type="submit" variant="primary" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? "Saving..." : "Save historical visit"}
        </Button>
      </div>
    </form>
  );
}
