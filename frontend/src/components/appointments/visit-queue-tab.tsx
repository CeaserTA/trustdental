import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  MoreVertical,
  Pill,
  Play,
  Printer,
  Receipt,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  UserPlus,
  UserX,
} from "lucide-react";
import {
  billingApi,
  clinicalApi,
  patientsApi,
  type PatientInsurance,
  type VisitNeedingReviewItem,
  type VisitStatus,
  type VisitSummary,
} from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatClinicDayLabel, formatDateTime, formatTime, formatUGX, getClinicTodayIso } from "@/lib/formatters";
import { insuranceKeys } from "@/lib/insurance-keys";
import { formatWaitingDuration, VISIT_STATUS_LABELS, visitStatusVariant } from "@/lib/visit-utils";
import { InsuranceSummaryBadge } from "@/components/billing/insurance-badge";
import { VerifyInsuranceModal } from "@/components/billing/patient-insurance-modals";
import { RecordPaymentModal } from "@/components/billing/record-payment-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

const QUEUE_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All" },
  { value: "awaiting_consultation_fee", label: "Awaiting fee" },
  { value: "waiting_for_doctor", label: "Waiting" },
  { value: "with_doctor", label: "With doctor" },
  { value: "ready_for_billing", label: "Ready for billing" },
  { value: "awaiting_payment", label: "Awaiting payment" },
  { value: "awaiting_medicine", label: "Collect medicine" },
  { value: "completed", label: "Completed" },
  { value: "left_without_being_seen", label: "Left" },
  { value: "cancelled", label: "Cancelled" },
];

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export function VisitQueueTab() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const isDentist = user?.role === "dentist";
  const isAdmin = user?.role === "admin";
  const isReceptionist = user?.role === "receptionist";
  const canManageQueue = isAdmin || isReceptionist;

  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [tickMinutes, setTickMinutes] = React.useState(0);
  const [openMenuVisitId, setOpenMenuVisitId] = React.useState<number | null>(null);

  // Refresh waiting time every minute
  React.useEffect(() => {
    const id = window.setInterval(() => {
      setTickMinutes((t) => t + 1);
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const queueQuery = useQuery({
    queryKey: ["visits", "queue", "today", isDentist ? "dentist" : statusFilter],
    queryFn: () =>
      clinicalApi.getVisitQueue({
        date: "today",
        status: !isDentist && statusFilter !== "all" ? statusFilter : undefined,
      }),
    refetchInterval: 60_000,
  });

  const needingReviewQuery = useQuery({
    queryKey: ["visits", "needing-review"],
    queryFn: () => clinicalApi.listVisitsNeedingReview(),
    enabled: isAdmin,
    refetchInterval: 60_000,
  });

  const needsAttentionQuery = useQuery({
    queryKey: ["visits", "needs-attention"],
    queryFn: () => clinicalApi.getVisitsNeedsAttention(),
    enabled: isAdmin,
    refetchInterval: 60_000,
  });

  // Reset minute offset whenever fresh server data arrives
  React.useEffect(() => {
    setTickMinutes(0);
  }, [queueQuery.dataUpdatedAt]);

  // Walk-in modal state
  const [walkInOpen, setWalkInOpen] = React.useState(false);
  const [walkInPatientSearch, setWalkInPatientSearch] = React.useState("");
  const [walkInPatientId, setWalkInPatientId] = React.useState("");
  const [walkInDentistId, setWalkInDentistId] = React.useState("");
  const [walkInReason, setWalkInReason] = React.useState("");
  const [walkInError, setWalkInError] = React.useState<string | null>(null);

  const patientsQuery = useQuery({
    queryKey: ["patients", "walk-in-picker", walkInPatientSearch],
    queryFn: () => patientsApi.list({ search: walkInPatientSearch.trim() || undefined, per_page: 50 }),
    enabled: walkInOpen,
  });

  // Consultation / Treatment Payment Modal state
  const [payingVisit, setPayingVisit] = React.useState<VisitSummary | null>(null);
  const [payingTreatmentVisit, setPayingTreatmentVisit] = React.useState<VisitSummary | null>(null);

  // Insurance clearance dialog state
  const [insuringVisit, setInsuringVisit] = React.useState<VisitSummary | null>(null);
  const [selectedInsuranceId, setSelectedInsuranceId] = React.useState("");
  const [cardSeenConfirmed, setCardSeenConfirmed] = React.useState(false);
  const [verifyingPolicyInQueue, setVerifyingPolicyInQueue] = React.useState<PatientInsurance | null>(null);
  const [revertingVisit, setRevertingVisit] = React.useState<VisitSummary | null>(null);
  const [revertReason, setRevertReason] = React.useState("");
  const [removingInsVisit, setRemovingInsVisit] = React.useState<VisitSummary | null>(null);
  const [removeInsReason, setRemoveInsReason] = React.useState("");
  const patientInsurancesQuery = useQuery({
    queryKey: insuranceKeys.patientPolicies(insuringVisit?.patient_id ?? 0),
    queryFn: () => billingApi.listPatientInsurances(insuringVisit!.patient_id),
    enabled: Boolean(insuringVisit),
  });
  const consultationPreviewQuery = useQuery({
    queryKey: [
      "visits",
      "consultation-coverage-preview",
      insuringVisit?.id ?? 0,
      selectedInsuranceId,
    ],
    queryFn: () =>
      clinicalApi.previewConsultationCoverage(
        insuringVisit!.id,
        Number(selectedInsuranceId)
      ),
    enabled: Boolean(insuringVisit && selectedInsuranceId),
    retry: false,
  });

  // Direct Admin Waive modal state
  const [waivingVisit, setWaivingVisit] = React.useState<VisitSummary | null>(null);
  const [waiveReason, setWaiveReason] = React.useState("");

  // Emergency Waiver Request modal state (Receptionist & Dentist)
  const [requestingWaiverVisit, setRequestingWaiverVisit] = React.useState<VisitSummary | null>(null);
  const [waiverRequestReason, setWaiverRequestReason] = React.useState("");

  // Reason dialog state (Leave / Undo check-in)
  const [reasonAction, setReasonAction] = React.useState<{
    kind: "leave" | "undo";
    visit: VisitSummary;
  } | null>(null);
  const [actionReason, setActionReason] = React.useState("");

  // Reassign dentist modal state
  const [reassignVisit, setReassignVisit] = React.useState<VisitSummary | null>(null);
  const [reassignDentistId, setReassignDentistId] = React.useState("");

  // Admin "Needs review" dialogs (Resolve & Reverse payment shortcut)
  const [resolvingReview, setResolvingReview] = React.useState<VisitNeedingReviewItem | null>(null);
  const [resolveNote, setResolveNote] = React.useState("");
  const [reversingReview, setReversingReview] = React.useState<VisitNeedingReviewItem | null>(null);
  const [reverseReason, setReverseReason] = React.useState("");

  const invalidateQueue = () => {
    queryClient.invalidateQueries({ queryKey: ["visits"] });
    queryClient.invalidateQueries({ queryKey: ["appointments"] });
    queryClient.invalidateQueries({ queryKey: ["patients"] });
    queryClient.invalidateQueries({ queryKey: ["invoices"] });
    queryClient.invalidateQueries({ queryKey: ["waiver-requests"] });
  };

  // Auto-open payment dialog when navigated with ?payVisitId=<id> (from booked check-in toast)
  const payVisitIdParam = searchParams.get("payVisitId");
  React.useEffect(() => {
    if (!payVisitIdParam || !canManageQueue || !queueQuery.data) return;
    const match = queueQuery.data.data.find(
      (v) => String(v.id) === payVisitIdParam && v.status === "awaiting_consultation_fee"
    );
    if (match) {
      setPayingVisit(match);
      const next = new URLSearchParams(searchParams);
      next.delete("payVisitId");
      setSearchParams(next, { replace: true });
    }
  }, [payVisitIdParam, canManageQueue, queueQuery.data, searchParams, setSearchParams]);

  const startMutation = useMutation({
    mutationFn: (visit: VisitSummary) => clinicalApi.startVisit(visit.id),
    onSuccess: (res) => {
      invalidateQueue();
      toast({
        variant: "success",
        title: "Visit started",
        description: `${res.data.patient_name ?? "Patient"} is now with ${res.data.dentist_name}.`,
      });
      navigate(`/patients/${res.data.patient_id}/visits/${res.data.id}`);
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not start visit",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const walkInMutation = useMutation({
    mutationFn: () =>
      clinicalApi.createWalkIn({
        patient_id: Number(walkInPatientId),
        dentist_id: Number(walkInDentistId),
        reason: walkInReason.trim() || null,
      }),
    onSuccess: (res) => {
      invalidateQueue();
      const visit = res.data;
      if (visit.status === "awaiting_consultation_fee") {
        const fee = visit.consultation_balance ?? visit.consultation_fee_amount ?? 0;
        toast({
          variant: "success",
          title: `Consultation fee ${formatUGX(fee)} due`,
          description: `${visit.patient_name ?? "Patient"} checked in for ${visit.dentist_name}.`,
          action: {
            label: "Take payment now",
            onClick: () => setPayingVisit(visit),
          },
        });
      } else {
        toast({
          variant: "success",
          title: "Walk-in checked in",
          description:
            visit.consultation_cleared_via === "credit"
              ? `${visit.patient_name ?? "Patient"} cleared via same-day consultation credit.`
              : `${visit.patient_name ?? "Patient"} added to ${visit.dentist_name}'s queue.`,
        });
      }
      setWalkInOpen(false);
      setWalkInPatientId("");
      setWalkInDentistId("");
      setWalkInReason("");
      setWalkInError(null);
    },
    onError: (err) => {
      setWalkInError(getPlainErrorMessage(err));
    },
  });

  const insuranceClearMutation = useMutation({
    mutationFn: ({
      visitId,
      patientInsuranceId,
      cardSeen,
    }: {
      visitId: number;
      patientInsuranceId: number;
      cardSeen: boolean;
    }) => clinicalApi.clearConsultationByInsurance(visitId, patientInsuranceId, cardSeen),
    onSuccess: (res) => {
      invalidateQueue();
      const visit = res.data;
      if (visit.status === "waiting_for_doctor") {
        toast({
          variant: "success",
          title: "Consultation covered by insurance",
          description: `${visit.patient_name ?? "Patient"} moved to ${visit.dentist_name}'s queue.`,
        });
      } else {
        const copayDue = visit.consultation_balance ?? 0;
        toast({
          variant: "success",
          title: `Insurance applied — Co-pay ${formatUGX(copayDue)} due`,
          description: `Collect the co-pay to move ${visit.patient_name ?? "patient"} to ${visit.dentist_name}'s queue.`,
        });
      }
      setInsuringVisit(null);
      setSelectedInsuranceId("");
      setCardSeenConfirmed(false);
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not apply insurance",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const removeConsultationInsMutation = useMutation({
    mutationFn: ({ visitId, reason }: { visitId: number; reason: string }) =>
      clinicalApi.removeConsultationInsurance(visitId, reason),
    onSuccess: (res) => {
      invalidateQueue();
      toast({
        variant: "info",
        title: "Consultation insurance removed",
        description: `${res.data.patient_name ?? "Patient"} restored to full consultation fee.`,
      });
      setRemovingInsVisit(null);
      setRemoveInsReason("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not remove insurance",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const revertClearanceMutation = useMutation({
    mutationFn: ({ visitId, reason }: { visitId: number; reason: string }) =>
      clinicalApi.revertConsultationClearance(visitId, reason),
    onSuccess: (res) => {
      invalidateQueue();
      toast({
        variant: "info",
        title: "Insurance clearance reverted",
        description: `${res.data.patient_name ?? "Patient"} returned to Awaiting fee.`,
      });
      setRevertingVisit(null);
      setRevertReason("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not revert clearance",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const waiveMutation = useMutation({
    mutationFn: ({ visitId, reason }: { visitId: number; reason: string }) =>
      clinicalApi.waiveConsultation(visitId, reason),
    onSuccess: (res) => {
      invalidateQueue();
      toast({
        variant: "success",
        title: "Consultation fee waived",
        description: `${res.data.patient_name ?? "Patient"} moved to waiting for doctor.`,
      });
      setWaivingVisit(null);
      setWaiveReason("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not waive fee",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const requestWaiverMutation = useMutation({
    mutationFn: ({ visitId, reason }: { visitId: number; reason: string }) =>
      clinicalApi.requestConsultationWaiver(visitId, reason),
    onSuccess: () => {
      invalidateQueue();
      toast({
        variant: "info",
        title: "Emergency waiver requested",
        description: "Sent to Admin for approval.",
      });
      setRequestingWaiverVisit(null);
      setWaiverRequestReason("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not request waiver",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const leaveOrUndoMutation = useMutation({
    mutationFn: ({ kind, visitId, reason }: { kind: "leave" | "undo"; visitId: number; reason: string }) =>
      kind === "leave"
        ? clinicalApi.leaveVisit(visitId, reason)
        : clinicalApi.undoCheckIn(visitId, reason),
    onSuccess: (_res, vars) => {
      invalidateQueue();
      toast({
        variant: "info",
        title: vars.kind === "leave" ? "Marked left without being seen" : "Check-in undone",
      });
      setReasonAction(null);
      setActionReason("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Action failed",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const reassignMutation = useMutation({
    mutationFn: ({ visitId, dentistId }: { visitId: number; dentistId: number }) =>
      clinicalApi.reassignVisit(visitId, dentistId),
    onSuccess: (res) => {
      invalidateQueue();
      toast({
        variant: "success",
        title: "Dentist reassigned",
        description: `${res.data.patient_name ?? "Patient"} reassigned to ${res.data.dentist_name}.`,
      });
      setReassignVisit(null);
      setReassignDentistId("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not reassign dentist",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const resolveReviewMutation = useMutation({
    mutationFn: ({ visitId, note }: { visitId: number; note: string }) =>
      clinicalApi.resolveVisitReview(visitId, note),
    onSuccess: () => {
      invalidateQueue();
      toast({ variant: "success", title: "Review item resolved" });
      setResolvingReview(null);
      setResolveNote("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not resolve review item",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const reverseReviewPaymentMutation = useMutation({
    mutationFn: ({ paymentId, reason }: { paymentId: number; reason: string }) =>
      billingApi.reversePayment(paymentId, reason),
    onSuccess: () => {
      invalidateQueue();
      toast({
        variant: "info",
        title: "Payment reversed",
        description: "Consultation invoice voided and review resolved.",
      });
      setReversingReview(null);
      setReverseReason("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not reverse payment",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const visits = queueQuery.data?.data ?? [];
  const meta = queueQuery.data?.meta;
  const counts = meta?.counts ?? {};
  const onDutyDentists = meta?.on_duty_dentists ?? [];
  const selectedWalkInDentist = onDutyDentists.find((d) => String(d.id) === walkInDentistId) ?? null;
  const selectedWalkInBlockedReason =
    selectedWalkInDentist && selectedWalkInDentist.walk_in_allowed === false
      ? selectedWalkInDentist.walk_in_blocked_reason ?? "Walk-ins are closed for this dentist right now."
      : null;
  const clinicStatusMessage = meta?.clinic_status_message;
  const displayDate = meta?.date ?? getClinicTodayIso();

  const allPatientInsurances = patientInsurancesQuery.data?.data ?? [];

  const isPolicyQualifyingForConsultation = React.useCallback((ins: PatientInsurance) => {
    const eligible = ins.eligibility
      ? ins.eligibility.eligible
      : ins.is_active &&
        ins.provider_is_active !== false &&
        ins.verification_status === "verified" &&
        ins.member_number.trim() !== "";
    return eligible && ins.covers_consultation !== false;
  }, []);

  const qualifyingInsurances = React.useMemo(
    () => allPatientInsurances.filter(isPolicyQualifyingForConsultation),
    [allPatientInsurances, isPolicyQualifyingForConsultation]
  );

  const ineligibleInsurances = React.useMemo(
    () => allPatientInsurances.filter((ins) => !isPolicyQualifyingForConsultation(ins)),
    [allPatientInsurances, isPolicyQualifyingForConsultation]
  );

  React.useEffect(() => {
    if (insuringVisit && qualifyingInsurances.length > 0 && !selectedInsuranceId) {
      setSelectedInsuranceId(String(qualifyingInsurances[0].id));
    }
  }, [insuringVisit, qualifyingInsurances, selectedInsuranceId]);

  React.useEffect(() => {
    if (walkInOpen && onDutyDentists.length > 0 && !walkInDentistId) {
      const preferred =
        onDutyDentists.find((d) => d.walk_in_allowed !== false) ?? onDutyDentists[0];
      setWalkInDentistId(String(preferred.id));
    }
  }, [walkInOpen, onDutyDentists, walkInDentistId]);

  const liveWaitingMinutes = (visit: VisitSummary): number | null => {
    if (visit.waiting_minutes === null || visit.waiting_minutes === undefined) return null;
    if (visit.status === "waiting_for_doctor" || visit.status === "awaiting_consultation_fee") {
      return visit.waiting_minutes + tickMinutes;
    }
    return visit.waiting_minutes;
  };

  const reviewItems = needingReviewQuery.data?.data ?? [];
  const attentionData = needsAttentionQuery.data?.data;
  const staleOpenVisits = attentionData?.stale_open ?? [];
  const closedBalanceVisits = attentionData?.closed_with_balance ?? [];
  const hasNeedsAttention =
    reviewItems.length > 0 || staleOpenVisits.length > 0 || closedBalanceVisits.length > 0;

  return (
    <section className="flex flex-col gap-md">
      {/* Header */}
      <div className="flex flex-col justify-between gap-md sm:flex-row sm:items-center">
        <div className="flex flex-col gap-xs">
          <h2 className="font-title text-section-title text-text-primary">
            {isDentist ? "My queue" : "Today's visit queue"}
          </h2>
          <span className="font-body text-body-md text-text-secondary">
            {formatClinicDayLabel(displayDate)} ·{" "}
            {(counts.awaiting_consultation_fee ?? 0) > 0
              ? `${counts.awaiting_consultation_fee} awaiting fee · `
              : ""}
            {counts.waiting_for_doctor ?? 0} waiting · {counts.with_doctor ?? 0} with doctor
          </span>
        </div>

        {canManageQueue ? (
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              setWalkInError(null);
              if (onDutyDentists.length > 0 && !walkInDentistId) {
                const preferred =
                  onDutyDentists.find((d) => d.walk_in_allowed !== false) ?? onDutyDentists[0];
                setWalkInDentistId(String(preferred.id));
              }
              setWalkInOpen(true);
            }}
          >
            <UserPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Walk-in</span>
          </Button>
        ) : null}
      </div>

      {/* Status filter pills (Receptionist & Admin) */}
      {!isDentist ? (
        <div className="flex flex-wrap items-center gap-xs" role="group" aria-label="Filter queue by status">
          {QUEUE_FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            const count =
              opt.value === "all"
                ? Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0)
                : counts[opt.value as VisitStatus] ?? 0;
            return (
              <Button
                key={opt.value}
                type="button"
                size="sm"
                variant={active ? "primary" : "secondary"}
                aria-pressed={active}
                onClick={() => setStatusFilter(opt.value)}
                className="gap-xs"
              >
                <span>{opt.label}</span>
                <span className="tabular-nums opacity-80">({count})</span>
              </Button>
            );
          })}
        </div>
      ) : null}

      {/* Error state */}
      {queueQuery.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-md rounded border border-alert-danger-border bg-alert-danger-bg px-lg py-md font-body text-body-md text-alert-danger-text"
        >
          <div className="flex items-center gap-sm">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{getPlainErrorMessage(queueQuery.error, "Could not load today's visit queue.")}</span>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={() => queueQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : null}

      {/* Loading skeleton */}
      {queueQuery.isLoading ? (
        <div className="flex flex-col gap-sm rounded border border-border bg-surface p-lg">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-12 animate-pulse rounded bg-surface-subtle" />
          ))}
        </div>
      ) : visits.length === 0 ? (
        <EmptyState
          icon={<Clock className="h-5 w-5" strokeWidth={1.75} />}
          title={isDentist ? "No patients waiting in your queue" : "No visits in today's queue"}
          description={
            isDentist
              ? "Patients checked in for you today will appear here in arrival order."
              : "Check in a booked appointment or register a walk-in to start a visit."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded border border-border bg-surface">
          <table className="w-full min-w-[920px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border bg-surface-subtle">
                <th className="px-md py-sm font-label text-label-sm text-text-secondary">Arrived</th>
                <th className="px-md py-sm font-label text-label-sm text-text-secondary">Waiting</th>
                <th className="px-md py-sm font-label text-label-sm text-text-secondary">Patient</th>
                <th className="px-md py-sm font-label text-label-sm text-text-secondary">Dentist</th>
                <th className="px-md py-sm font-label text-label-sm text-text-secondary">Reason</th>
                <th className="px-md py-sm font-label text-label-sm text-text-secondary">Source</th>
                <th className="px-md py-sm font-label text-label-sm text-text-secondary">Status</th>
                <th className="px-md py-sm text-right font-label text-label-sm text-text-secondary">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visits.map((visit) => {
                const isAwaitingFee = visit.status === "awaiting_consultation_fee";
                const isAssignedDentist = user?.role === "dentist" && visit.dentist_id === user.id;
                const canStart =
                  visit.status === "waiting_for_doctor" && (isAssignedDentist || isAdmin);
                const canOpenActive =
                  visit.status === "with_doctor" && (isAssignedDentist || isAdmin);
                const canReceptionManageWaiting =
                  visit.status === "waiting_for_doctor" && canManageQueue;
                const feeDue = visit.consultation_balance ?? visit.consultation_fee_amount ?? 0;
                const hasPendingWaiver = Boolean(visit.pending_waiver_request);
                const dentistGreyed = isDentist && isAwaitingFee;

                return (
                  <tr
                    key={visit.id}
                    className={
                      dentistGreyed
                        ? "bg-surface-subtle/60 opacity-70"
                        : "hover:bg-surface-subtle/40"
                    }
                  >
                    <td className="whitespace-nowrap px-md py-sm font-body text-body-medium tabular-nums text-text-primary">
                      {formatTime(visit.checked_in_at)}
                    </td>
                    <td className="whitespace-nowrap px-md py-sm font-body text-body-md tabular-nums text-text-secondary">
                      {formatWaitingDuration(liveWaitingMinutes(visit))}
                    </td>
                    <td className="px-md py-sm">
                      <div className="flex flex-col">
                        <Link
                          to={`/patients/${visit.patient_id}`}
                          className="font-body text-body-semibold text-primary hover:underline"
                        >
                          {visit.patient_name || `Patient #${visit.patient_id}`}
                        </Link>
                        {visit.patient_number ? (
                          <span className="font-caption text-caption tabular-nums text-text-secondary">
                            {visit.patient_number}
                          </span>
                        ) : null}
                        {visit.insurance_summary ? (
                          <InsuranceSummaryBadge
                            summary={visit.insurance_summary}
                            className="mt-xs w-fit"
                          />
                        ) : null}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-md py-sm font-body text-body-md text-text-primary">
                      {visit.dentist_name}
                    </td>
                    <td className="max-w-[200px] truncate px-md py-sm font-body text-body-md text-text-secondary">
                      {visit.chief_complaint || "—"}
                    </td>
                    <td className="whitespace-nowrap px-md py-sm">
                      <Badge variant={visit.source === "walk_in" ? "pending" : "neutral"}>
                        {visit.source === "walk_in" ? "Walk-in" : "Booked"}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-md py-sm">
                      <div className="flex flex-col items-start gap-xs">
                        <Badge variant={visitStatusVariant(visit.status)}>
                          {VISIT_STATUS_LABELS[visit.status]}
                        </Badge>
                        {isAwaitingFee && feeDue > 0 ? (
                          <span className="font-caption text-caption tabular-nums text-status-pending-text">
                            {(visit.consultation_insurance_amount ?? 0) > 0
                              ? `Co-pay ${formatUGX(feeDue)} due`
                              : `${formatUGX(feeDue)} due`}
                          </span>
                        ) : null}
                        {!isDentist && visit.has_unsigned_insurance_form ? (
                          <Badge variant="pending">Form unsigned</Badge>
                        ) : null}
                        {visit.status === "awaiting_payment" && (visit.treatment_balance ?? 0) > 0 ? (
                          <span className="font-caption text-caption tabular-nums text-status-pending-text">
                            {formatUGX(visit.treatment_balance ?? 0)} due
                          </span>
                        ) : null}
                        {visit.status === "awaiting_medicine" && (visit.pending_medicines_count ?? 0) > 0 ? (
                          <span className="font-caption text-caption text-text-secondary">
                            {visit.pending_medicines_count} item(s) pending
                          </span>
                        ) : null}
                        {visit.closed_with_balance ? (
                          <span className="font-caption text-caption text-status-overdue-text">
                            Closed with balance
                          </span>
                        ) : null}
                        {isAwaitingFee && hasPendingWaiver ? (
                          <span className="font-caption text-caption text-text-secondary">
                            Waiver requested
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-md py-sm text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-xs">
                        {/* Dentist view of awaiting-fee row: greyed, "Awaiting payment", no Start, Request emergency waiver */}
                        {isDentist && isAwaitingFee ? (
                          <>
                            <span className="mr-xs font-caption text-caption text-text-secondary">
                              Awaiting payment
                            </span>
                            {hasPendingWaiver ? (
                              <Badge variant="neutral">Waiver requested</Badge>
                            ) : (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setWaiverRequestReason("");
                                  setRequestingWaiverVisit(visit);
                                }}
                              >
                                <ShieldOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Request emergency waiver</span>
                              </Button>
                            )}
                          </>
                        ) : null}

                        {/* Receptionist & Admin actions on awaiting-fee rows */}
                        {canManageQueue && isAwaitingFee ? (
                          <>
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              onClick={() => setPayingVisit(visit)}
                            >
                              <CreditCard className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Take payment</span>
                            </Button>
                            {(visit.consultation_insurance_amount ?? 0) === 0 ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setSelectedInsuranceId("");
                                  setCardSeenConfirmed(false);
                                  setInsuringVisit(visit);
                                }}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Insured</span>
                              </Button>
                            ) : null}
                            {isAdmin ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setWaiveReason("");
                                  setWaivingVisit(visit);
                                }}
                              >
                                <ShieldOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Waive</span>
                              </Button>
                            ) : hasPendingWaiver ? (
                              <Badge variant="neutral">Waiver requested</Badge>
                            ) : (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setWaiverRequestReason("");
                                  setRequestingWaiverVisit(visit);
                                }}
                              >
                                <ShieldOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Request emergency waiver</span>
                              </Button>
                            )}

                            {/* Overflow menu: Reassign, Left, Undo */}
                            <div className="relative">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`More actions for ${visit.patient_name || "visit"}`}
                                aria-expanded={openMenuVisitId === visit.id}
                                onClick={() =>
                                  setOpenMenuVisitId((cur) => (cur === visit.id ? null : visit.id))
                                }
                              >
                                <MoreVertical className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                <span>More</span>
                              </Button>
                              {openMenuVisitId === visit.id ? (
                                <div
                                  role="menu"
                                  className="absolute right-0 z-20 mt-xs w-44 rounded border border-border bg-surface py-xs shadow-sm"
                                >
                                  {(visit.consultation_insurance_amount ?? 0) > 0 &&
                                  (visit.consultation_amount_paid ?? 0) === 0 ? (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className="flex w-full items-center gap-sm px-md py-xs text-left font-body text-body-md text-alert-danger-text hover:bg-surface-subtle"
                                      onClick={() => {
                                        setOpenMenuVisitId(null);
                                        setRemoveInsReason("");
                                        setRemovingInsVisit(visit);
                                      }}
                                    >
                                      <ShieldOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                      <span>Remove insurance</span>
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="flex w-full items-center gap-sm px-md py-xs text-left font-body text-body-md text-text-primary hover:bg-surface-subtle"
                                    onClick={() => {
                                      setOpenMenuVisitId(null);
                                      setReassignVisit(visit);
                                      setReassignDentistId(String(visit.dentist_id));
                                    }}
                                  >
                                    <ArrowRightLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                    <span>Reassign</span>
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="flex w-full items-center gap-sm px-md py-xs text-left font-body text-body-md text-text-primary hover:bg-surface-subtle"
                                    onClick={() => {
                                      setOpenMenuVisitId(null);
                                      setActionReason("");
                                      setReasonAction({ kind: "leave", visit });
                                    }}
                                  >
                                    <UserX className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                    <span>Left</span>
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="flex w-full items-center gap-sm px-md py-xs text-left font-body text-body-md text-text-primary hover:bg-surface-subtle"
                                    onClick={() => {
                                      setOpenMenuVisitId(null);
                                      setActionReason("");
                                      setReasonAction({ kind: "undo", visit });
                                    }}
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                    <span>Undo</span>
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </>
                        ) : null}

                        {/* Waiting for doctor / With doctor actions */}
                        {canStart ? (
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={startMutation.isPending}
                            onClick={() => startMutation.mutate(visit)}
                          >
                            <Play className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Start</span>
                          </Button>
                        ) : null}

                        {canOpenActive ? (
                          <Button type="button" variant="primary" size="sm" asChild>
                            <Link to={`/patients/${visit.patient_id}/visits/${visit.id}`}>
                              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Open visit</span>
                            </Link>
                          </Button>
                        ) : null}

                        {canReceptionManageWaiting ? (
                          <>
                            {visit.consultation_cleared_via === "insurance" ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setRevertReason("");
                                  setRevertingVisit(visit);
                                }}
                              >
                                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Revert clearance</span>
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setReassignVisit(visit);
                                setReassignDentistId(String(visit.dentist_id));
                              }}
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Reassign</span>
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setActionReason("");
                                setReasonAction({ kind: "leave", visit });
                              }}
                            >
                              <UserX className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Left</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setActionReason("");
                                setReasonAction({ kind: "undo", visit });
                              }}
                            >
                              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Undo</span>
                            </Button>
                          </>
                        ) : null}

                        {/* Billing, Payment, Handover & Completed actions (Receptionist & Admin) */}
                        {canManageQueue && visit.status === "ready_for_billing" ? (
                          <Button type="button" variant="primary" size="sm" asChild>
                            <Link to={`/visits/${visit.id}/billing`}>
                              <Receipt className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Review bill</span>
                            </Link>
                          </Button>
                        ) : null}

                        {canManageQueue && visit.status === "awaiting_payment" ? (
                          <>
                            {visit.treatment_invoice_id && (visit.treatment_balance ?? 0) > 0 ? (
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                onClick={() => setPayingTreatmentVisit(visit)}
                              >
                                <CreditCard className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>
                                  Take payment ({formatUGX(visit.treatment_balance ?? 0)})
                                </span>
                              </Button>
                            ) : null}
                            <Button type="button" variant="secondary" size="sm" asChild>
                              <a
                                href={`${API_BASE}/visits/${visit.id}/statement-pdf?format=a4`}
                                target="_blank"
                                rel="noopener"
                              >
                                <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Print statement</span>
                              </a>
                            </Button>
                            <Button type="button" variant="ghost" size="sm" asChild>
                              <Link to={`/visits/${visit.id}/billing`}>Bill</Link>
                            </Button>
                          </>
                        ) : null}

                        {canManageQueue && visit.status === "awaiting_medicine" ? (
                          <Button type="button" variant="primary" size="sm" asChild>
                            <Link to={`/visits/${visit.id}/billing#medicines`}>
                              <Pill className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Hand over medicine</span>
                            </Link>
                          </Button>
                        ) : null}

                        {canManageQueue && visit.status === "completed" ? (
                          <>
                            <Button type="button" variant="secondary" size="sm" asChild>
                              <a
                                href={`${API_BASE}/visits/${visit.id}/statement-pdf?format=a4`}
                                target="_blank"
                                rel="noopener"
                              >
                                <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Print statement</span>
                              </a>
                            </Button>
                            {visit.latest_receipt_payment_id ? (
                              <Button type="button" variant="secondary" size="sm" asChild>
                                <a
                                  href={`${API_BASE}/payments/${visit.latest_receipt_payment_id}/receipt-pdf?format=narrow`}
                                  target="_blank"
                                  rel="noopener"
                                >
                                  <Receipt className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                  <span>Print receipt</span>
                                </a>
                              </Button>
                            ) : null}
                          </>
                        ) : null}

                        {!canStart &&
                        !canOpenActive &&
                        !canReceptionManageWaiting &&
                        !isAwaitingFee &&
                        !(canManageQueue &&
                          ["ready_for_billing", "awaiting_payment", "awaiting_medicine", "completed"].includes(
                            visit.status
                          )) ? (
                          isDentist ? (
                            <span className="font-caption text-caption text-text-secondary">
                              {VISIT_STATUS_LABELS[visit.status]}
                            </span>
                          ) : null
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Admin-only "Needs attention" section (paid-but-left review, stale open >24h, closed with balance, unsigned forms) */}
      {isAdmin &&
      (hasNeedsAttention || (needsAttentionQuery.data?.data.unsigned_forms?.length ?? 0) > 0) ? (
        <section
          aria-label="Needs attention"
          className="mt-md flex flex-col gap-md rounded border border-status-pending-border bg-surface p-lg"
        >
          <div className="flex items-center justify-between gap-md">
            <div className="flex items-center gap-sm">
              <AlertTriangle
                className="h-4 w-4 text-status-pending-text"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <h3 className="font-title text-card-title text-text-primary">
                Needs attention (
                {reviewItems.length +
                  staleOpenVisits.length +
                  closedBalanceVisits.length +
                  (needsAttentionQuery.data?.data.unsigned_forms?.length ?? 0)}
                )
              </h3>
            </div>
            <span className="font-caption text-caption text-text-secondary">
              Visits requiring Admin follow-up
            </span>
          </div>

          {reviewItems.length > 0 ? (
            <div className="flex flex-col gap-xs">
              <h4 className="font-label text-label-sm text-text-secondary">
                Needs review ({reviewItems.length}) — paid consultation and left before being seen
              </h4>
              <div className="overflow-x-auto rounded border border-border">
                <table className="w-full min-w-[700px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle">
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Date</th>
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Patient</th>
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Receipt</th>
                      <th className="px-md py-sm text-right font-label text-label-sm text-text-secondary">
                        Amount paid
                      </th>
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Note</th>
                      <th className="px-md py-sm text-right font-label text-label-sm text-text-secondary">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reviewItems.map((item) => (
                      <tr key={item.visit_id}>
                        <td className="whitespace-nowrap px-md py-sm font-body text-body-md tabular-nums text-text-secondary">
                          {item.date ? formatDateTime(item.date) : "—"}
                        </td>
                        <td className="px-md py-sm">
                          <Link
                            to={`/patients/${item.patient_id}`}
                            className="font-body text-body-medium text-primary hover:underline"
                          >
                            {item.patient_name}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-md py-sm font-body text-body-md tabular-nums text-text-primary">
                          {item.receipt_number || item.invoice_number || "—"}
                        </td>
                        <td className="whitespace-nowrap px-md py-sm text-right font-body text-body-medium tabular-nums text-text-primary">
                          {formatUGX(item.amount_paid)}
                        </td>
                        <td className="max-w-[240px] truncate px-md py-sm font-caption text-caption text-text-secondary">
                          {item.review_note || "—"}
                        </td>
                        <td className="whitespace-nowrap px-md py-sm text-right">
                          <div className="inline-flex items-center gap-xs">
                            {item.payment_id ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setReverseReason("");
                                  setReversingReview(item);
                                }}
                              >
                                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Reverse payment</span>
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setResolveNote("");
                                setResolvingReview(item);
                              }}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Resolve</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {staleOpenVisits.length > 0 ? (
            <div className="flex flex-col gap-xs">
              <h4 className="font-label text-label-sm text-text-secondary">
                Open older than 24 hours ({staleOpenVisits.length})
              </h4>
              <div className="overflow-x-auto rounded border border-border">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle">
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Checked in</th>
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Patient</th>
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Status</th>
                      <th className="px-md py-sm text-right font-label text-label-sm text-text-secondary">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {staleOpenVisits.map((v) => (
                      <tr key={v.visit_id}>
                        <td className="whitespace-nowrap px-md py-sm font-body text-body-md tabular-nums text-text-secondary">
                          {v.checked_in_at ? formatDateTime(v.checked_in_at) : "—"}
                        </td>
                        <td className="px-md py-sm font-body text-body-medium text-text-primary">
                          {v.patient_name} ({v.patient_number})
                        </td>
                        <td className="px-md py-sm">
                          <Badge variant={visitStatusVariant(v.status)}>
                            {VISIT_STATUS_LABELS[v.status]}
                          </Badge>
                        </td>
                        <td className="px-md py-sm text-right">
                          <Button type="button" variant="secondary" size="sm" asChild>
                            <Link
                              to={
                                ["ready_for_billing", "awaiting_payment", "awaiting_medicine"].includes(v.status)
                                  ? `/visits/${v.visit_id}/billing`
                                  : `/patients/${v.patient_id}/visits/${v.visit_id}`
                              }
                            >
                              Open
                            </Link>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {closedBalanceVisits.length > 0 ? (
            <div className="flex flex-col gap-xs">
              <h4 className="font-label text-label-sm text-text-secondary">
                Closed with unpaid balance ({closedBalanceVisits.length})
              </h4>
              <div className="overflow-x-auto rounded border border-border">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle">
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Patient</th>
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Invoice</th>
                      <th className="px-md py-sm text-right font-label text-label-sm text-text-secondary">Balance</th>
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Reason</th>
                      <th className="px-md py-sm text-right font-label text-label-sm text-text-secondary">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {closedBalanceVisits.map((v) => (
                      <tr key={v.visit_id}>
                        <td className="px-md py-sm font-body text-body-medium text-text-primary">
                          {v.patient_name}
                        </td>
                        <td className="px-md py-sm font-body text-body-md tabular-nums">
                          {v.invoice_number ?? "—"}
                        </td>
                        <td className="px-md py-sm text-right font-body text-body-medium tabular-nums text-status-overdue-text">
                          {formatUGX(v.balance)}
                        </td>
                        <td className="max-w-[240px] truncate px-md py-sm font-caption text-caption text-text-secondary">
                          {v.reason ?? "—"}
                        </td>
                        <td className="px-md py-sm text-right">
                          <Button type="button" variant="secondary" size="sm" asChild>
                            <Link to={`/visits/${v.visit_id}/billing`}>Open bill</Link>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {(needsAttentionQuery.data?.data.unsigned_forms?.length ?? 0) > 0 ? (
            <div className="flex flex-col gap-xs">
              <h4 className="font-label text-label-sm text-text-secondary">
                Unsigned insurance visit forms ({needsAttentionQuery.data?.data.unsigned_forms?.length ?? 0})
              </h4>
              <div className="overflow-x-auto rounded border border-border">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle">
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Patient</th>
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Insurer</th>
                      <th className="px-md py-sm text-right font-label text-label-sm text-text-secondary">Insurer share</th>
                      <th className="px-md py-sm font-label text-label-sm text-text-secondary">Status</th>
                      <th className="px-md py-sm text-right font-label text-label-sm text-text-secondary">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(needsAttentionQuery.data?.data.unsigned_forms ?? []).map((u) => (
                      <tr key={u.visit_id}>
                        <td className="px-md py-sm font-body text-body-medium text-text-primary">
                          {u.patient_name} ({u.patient_number})
                        </td>
                        <td className="px-md py-sm font-body text-body-md text-text-secondary">
                          {u.insurance_provider_name}
                        </td>
                        <td className="px-md py-sm text-right font-body text-body-medium tabular-nums text-text-primary">
                          {formatUGX(u.insurer_amount)}
                        </td>
                        <td className="px-md py-sm">
                          <Badge variant={u.form_status === "pending_signature" ? "pending" : "neutral"}>
                            {u.form_status === "pending_signature" ? "Awaiting signature" : "Not printed"}
                          </Badge>
                        </td>
                        <td className="px-md py-sm text-right">
                          <Button type="button" variant="secondary" size="sm" asChild>
                            <Link to={`/visits/${u.visit_id}/billing`}>Open bill</Link>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Consultation Payment Modal (reuses shared RecordPaymentModal) */}
      <RecordPaymentModal
        open={Boolean(payingVisit)}
        onOpenChange={(open) => {
          if (!open) setPayingVisit(null);
        }}
        invoiceId={payingVisit?.consultation_invoice_id ?? null}
        invoiceNumber={payingVisit?.consultation_invoice_number}
        patientName={payingVisit?.patient_name}
        balance={payingVisit?.consultation_balance ?? payingVisit?.consultation_fee_amount ?? 0}
        methods={["cash", "mobile_money", "card"]}
        defaultMethod="cash"
        showReceiptStepOnSuccess
      />

      {/* Treatment Payment Modal (from Awaiting payment queue row) */}
      <RecordPaymentModal
        open={Boolean(payingTreatmentVisit)}
        onOpenChange={(open) => {
          if (!open) setPayingTreatmentVisit(null);
        }}
        invoiceId={payingTreatmentVisit?.treatment_invoice_id ?? null}
        invoiceNumber={payingTreatmentVisit?.treatment_invoice_number}
        patientName={payingTreatmentVisit?.patient_name}
        balance={payingTreatmentVisit?.treatment_balance ?? 0}
        defaultMethod="cash"
        showReceiptStepOnSuccess
        onSuccess={() => invalidateQueue()}
      />

      {/* Insured Clearance Modal */}
      <Modal
        open={Boolean(insuringVisit)}
        onOpenChange={(open) => {
          if (!open) setInsuringVisit(null);
        }}
      >
        <ModalContent
          title="Clear consultation via insurance"
          description={
            insuringVisit
              ? `${insuringVisit.patient_name ?? "Patient"} · ${formatUGX(
                  insuringVisit.consultation_fee_amount ?? 0
                )} consultation fee`
              : undefined
          }
        >
          {patientInsurancesQuery.isLoading ? (
            <p className="font-body text-body-md text-text-secondary">
              Loading patient insurance records...
            </p>
          ) : (
            <div className="flex flex-col gap-md">
              {qualifyingInsurances.length === 0 ? (
                <div className="flex flex-col gap-sm">
                  <div
                    role="alert"
                    className="rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-body text-body-md text-status-pending-text"
                  >
                    No verified, eligible insurance policy on file covers consultation fees for this patient.
                  </div>
                  {insuringVisit ? (
                    <Link
                      to={`/patients/${insuringVisit.patient_id}?tab=billing`}
                      className="font-label text-label-sm text-primary hover:underline"
                    >
                      Open patient Billing tab to add or manage insurance
                    </Link>
                  ) : null}
                </div>
              ) : (
                <>
                  <FormField label="Select eligible insurance policy" htmlFor="qi-ins" required>
                    <Select value={selectedInsuranceId} onValueChange={setSelectedInsuranceId}>
                      <SelectTrigger id="qi-ins">
                        <SelectValue placeholder="Choose insurance policy" />
                      </SelectTrigger>
                      <SelectContent>
                        {qualifyingInsurances.map((ins) => (
                          <SelectItem key={ins.id} value={String(ins.id)}>
                            {ins.provider_name} · Member #{ins.member_number}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>

                  {selectedInsuranceId && consultationPreviewQuery.data?.data ? (
                    consultationPreviewQuery.data.data.consultation_covered === false ? (
                      <div
                        role="alert"
                        className="rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
                      >
                        {consultationPreviewQuery.data.data.not_covered_message ??
                          "Consultation is not covered by this insurer; the patient pays the full fee."}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-sm rounded border border-border bg-surface-subtle/50 p-md">
                        <div className="flex flex-col">
                          <span className="font-caption text-caption text-text-secondary">Insurer pays</span>
                          <span className="font-body text-body-semibold tabular-nums text-primary">
                            {formatUGX(consultationPreviewQuery.data.data.insurer_total)}
                          </span>
                        </div>
                        <div className="flex flex-col">
                          <span className="font-caption text-caption text-text-secondary">
                            Patient co-pay ({consultationPreviewQuery.data.data.copay_percent ?? 0}%)
                          </span>
                          <span className="font-body text-body-semibold tabular-nums text-text-primary">
                            {formatUGX(consultationPreviewQuery.data.data.patient_total)}
                          </span>
                        </div>
                      </div>
                    )
                  ) : null}

                  <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-md text-text-primary">
                    <input
                      type="checkbox"
                      checked={cardSeenConfirmed}
                      onChange={(e) => setCardSeenConfirmed(e.target.checked)}
                    />
                    <span>I have seen the patient&apos;s insurance card (required)</span>
                  </label>
                </>
              )}

              {ineligibleInsurances.length > 0 ? (
                <div className="flex flex-col gap-xs rounded border border-border bg-surface-subtle/50 p-md">
                  <span className="font-label text-label-sm text-text-secondary">
                    Ineligible policies on file
                  </span>
                  <div className="divide-y divide-border">
                    {ineligibleInsurances.map((ins) => {
                      const reasonText =
                        ins.eligibility && !ins.eligibility.eligible
                          ? ins.eligibility.message ?? ins.eligibility.reason
                          : ins.covers_consultation === false
                            ? `${ins.provider_name} does not cover consultation fees.`
                            : "Not eligible";
                      const canQuickVerify =
                        canManageQueue &&
                        ins.is_active &&
                        ins.provider_is_active !== false &&
                        ins.covers_consultation !== false &&
                        !ins.member_number_missing &&
                        ins.member_number.trim() !== "" &&
                        (ins.verification_status ?? "unverified") !== "verified";

                      return (
                        <div
                          key={ins.id}
                          className="flex flex-wrap items-center justify-between gap-sm py-xs first:pt-0 last:pb-0"
                        >
                          <div className="flex flex-col">
                            <span className="font-body text-body-medium text-text-primary">
                              {ins.provider_name}
                              {ins.member_number.trim() ? ` · #${ins.member_number}` : ""}
                            </span>
                            <span className="font-caption text-caption text-status-pending-text">
                              {reasonText}
                            </span>
                          </div>
                          {canQuickVerify ? (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => setVerifyingPolicyInQueue(ins)}
                            >
                              <span>Verify now</span>
                            </Button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setInsuringVisit(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={
                qualifyingInsurances.length === 0 ||
                !selectedInsuranceId ||
                !cardSeenConfirmed ||
                consultationPreviewQuery.data?.data?.consultation_covered === false ||
                insuranceClearMutation.isPending
              }
              onClick={() =>
                insuringVisit &&
                insuranceClearMutation.mutate({
                  visitId: insuringVisit.id,
                  patientInsuranceId: Number(selectedInsuranceId),
                  cardSeen: cardSeenConfirmed,
                })
              }
            >
              {insuranceClearMutation.isPending ? "Applying..." : "Confirm insurance coverage"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Remove Consultation Insurance Modal (awaiting_consultation_fee with co-pay > 0, no payments) */}
      <Modal
        open={Boolean(removingInsVisit)}
        onOpenChange={(open) => !open && setRemovingInsVisit(null)}
      >
        <ModalContent
          title="Remove consultation insurance"
          description={
            removingInsVisit
              ? `Restore ${removingInsVisit.patient_name ?? "this patient"}'s consultation invoice to the full patient fee and clear the insurance snapshot.`
              : undefined
          }
        >
          <FormField label="Reason for removing insurance" htmlFor="remove-ins-reason" required>
            <Textarea
              id="remove-ins-reason"
              value={removeInsReason}
              onChange={(e) => setRemoveInsReason(e.target.value)}
              placeholder="e.g. Patient paying cash instead of using insurance"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setRemovingInsVisit(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={removeInsReason.trim().length < 3 || removeConsultationInsMutation.isPending}
              onClick={() =>
                removingInsVisit &&
                removeConsultationInsMutation.mutate({
                  visitId: removingInsVisit.id,
                  reason: removeInsReason.trim(),
                })
              }
            >
              {removeConsultationInsMutation.isPending ? "Removing..." : "Remove insurance"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Inline Verify Now Modal from Queue Clearance Dialog */}
      <VerifyInsuranceModal
        open={Boolean(verifyingPolicyInQueue)}
        onOpenChange={(open) => !open && setVerifyingPolicyInQueue(null)}
        mode="verify"
        patientId={insuringVisit?.patient_id ?? 0}
        policy={verifyingPolicyInQueue}
        onCompleted={(updated) => {
          if (updated.eligibility?.eligible && updated.covers_consultation !== false) {
            setSelectedInsuranceId(String(updated.id));
          }
        }}
      />

      {/* Revert Insurance Clearance Modal */}
      <Modal
        open={Boolean(revertingVisit)}
        onOpenChange={(open) => {
          if (!open) setRevertingVisit(null);
        }}
      >
        <ModalContent
          title="Revert insurance clearance"
          description={
            revertingVisit
              ? `Set ${revertingVisit.patient_name ?? "this patient"}'s consultation invoice back to unpaid and return the visit to Awaiting fee.`
              : undefined
          }
        >
          <FormField label="Reason for reverting clearance" htmlFor="revert-clr-reason" required>
            <Textarea
              id="revert-clr-reason"
              value={revertReason}
              onChange={(e) => setRevertReason(e.target.value)}
              placeholder="e.g. Cleared under wrong insurer — patient paying cash"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setRevertingVisit(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={revertReason.trim().length < 3 || revertClearanceMutation.isPending}
              onClick={() =>
                revertingVisit &&
                revertClearanceMutation.mutate({
                  visitId: revertingVisit.id,
                  reason: revertReason.trim(),
                })
              }
            >
              {revertClearanceMutation.isPending ? "Reverting..." : "Revert clearance"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Admin Direct Waive Modal */}
      <Modal
        open={Boolean(waivingVisit)}
        onOpenChange={(open) => {
          if (!open) setWaivingVisit(null);
        }}
      >
        <ModalContent
          title="Waive consultation fee"
          description={
            waivingVisit
              ? `${waivingVisit.patient_name ?? "Patient"} · Voids ${
                  waivingVisit.consultation_invoice_number ?? "consultation invoice"
                } (${formatUGX(waivingVisit.consultation_fee_amount ?? 0)}) and moves the patient to waiting.`
              : undefined
          }
        >
          <FormField label="Reason for waiver (min. 5 characters)" htmlFor="waive-reason" required>
            <Textarea
              id="waive-reason"
              value={waiveReason}
              onChange={(e) => setWaiveReason(e.target.value)}
              placeholder="e.g. Severe bleeding emergency — approved by clinic director"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setWaivingVisit(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={waiveReason.trim().length < 5 || waiveMutation.isPending}
              onClick={() =>
                waivingVisit &&
                waiveMutation.mutate({ visitId: waivingVisit.id, reason: waiveReason.trim() })
              }
            >
              {waiveMutation.isPending ? "Waiving..." : "Waive fee"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Request Emergency Waiver Modal (Receptionist & Dentist) */}
      <Modal
        open={Boolean(requestingWaiverVisit)}
        onOpenChange={(open) => {
          if (!open) setRequestingWaiverVisit(null);
        }}
      >
        <ModalContent
          title="Request emergency waiver"
          description={
            requestingWaiverVisit
              ? `${requestingWaiverVisit.patient_name ?? "Patient"} · An Admin will review and approve or reject this request.`
              : undefined
          }
        >
          <FormField label="Emergency reason" htmlFor="req-waiver-reason" required>
            <Textarea
              id="req-waiver-reason"
              value={waiverRequestReason}
              onChange={(e) => setWaiverRequestReason(e.target.value)}
              placeholder="e.g. Patient arrived in acute dental pain / bleeding emergency"
            />
          </FormField>
          <ModalFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRequestingWaiverVisit(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={waiverRequestReason.trim().length < 3 || requestWaiverMutation.isPending}
              onClick={() =>
                requestingWaiverVisit &&
                requestWaiverMutation.mutate({
                  visitId: requestingWaiverVisit.id,
                  reason: waiverRequestReason.trim(),
                })
              }
            >
              {requestWaiverMutation.isPending ? "Sending..." : "Send request"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Walk-in Modal */}
      <Modal open={walkInOpen} onOpenChange={setWalkInOpen}>
        <ModalContent
          title="Check in walk-in patient"
          description="Assign an on-duty dentist and add the patient directly to today's queue."
        >
          {walkInError ? (
            <div
              role="alert"
              className="mb-md rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
            >
              {walkInError}
            </div>
          ) : null}

          <div className="flex flex-col gap-md">
            <FormField label="Search patient" htmlFor="wi-patient-search">
              <Input
                id="wi-patient-search"
                value={walkInPatientSearch}
                onChange={(e) => setWalkInPatientSearch(e.target.value)}
                placeholder="Type name, phone, or TD-..."
              />
            </FormField>

            <FormField label="Patient" htmlFor="wi-patient" required>
              <Select value={walkInPatientId} onValueChange={setWalkInPatientId}>
                <SelectTrigger id="wi-patient">
                  <SelectValue placeholder="Choose a patient" />
                </SelectTrigger>
                <SelectContent>
                  {(patientsQuery.data?.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.full_name} ({p.patient_number})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="Dentist on duty" htmlFor="wi-dentist" required>
              {onDutyDentists.length === 0 ? (
                <div
                  role="alert"
                  className="rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-body text-body-md text-status-pending-text"
                >
                  {clinicStatusMessage ??
                    "No dentists are currently on duty. Walk-ins cannot be queued right now."}
                </div>
              ) : (
                <Select value={walkInDentistId} onValueChange={setWalkInDentistId}>
                  <SelectTrigger id="wi-dentist">
                    <SelectValue placeholder="Choose an on-duty dentist" />
                  </SelectTrigger>
                  <SelectContent>
                    {onDutyDentists.map((d) => (
                      <SelectItem key={d.id} value={String(d.id)}>
                        {d.name} ({d.waiting_count} waiting)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>

            {selectedWalkInBlockedReason ? (
              <div
                role="alert"
                className="rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-body text-body-md text-status-pending-text"
              >
                {selectedWalkInBlockedReason}
              </div>
            ) : null}

            <FormField label="Reason for visit" htmlFor="wi-reason">
              <Input
                id="wi-reason"
                value={walkInReason}
                onChange={(e) => setWalkInReason(e.target.value)}
                placeholder="e.g. Toothache, check-up, broken filling"
              />
            </FormField>
          </div>

          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setWalkInOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={
                !walkInPatientId ||
                !walkInDentistId ||
                onDutyDentists.length === 0 ||
                Boolean(selectedWalkInBlockedReason) ||
                walkInMutation.isPending
              }
              onClick={() => walkInMutation.mutate()}
            >
              {walkInMutation.isPending ? "Adding..." : "Add to queue"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Reason Dialog (Left without being seen / Undo check-in) */}
      <Modal
        open={Boolean(reasonAction)}
        onOpenChange={(open) => {
          if (!open) setReasonAction(null);
        }}
      >
        <ModalContent
          title={
            reasonAction?.kind === "leave" ? "Mark as left without being seen" : "Undo check-in"
          }
          description={
            reasonAction?.kind === "leave"
              ? `Cancel ${reasonAction.visit.patient_name ?? "this patient"}'s appointment and mark the visit as left without being seen.`
              : `Cancel this visit and restore ${reasonAction?.visit.patient_name ?? "the"}'s appointment to its previous status.`
          }
        >
          <FormField label="Reason" htmlFor="queue-action-reason" required>
            <Textarea
              id="queue-action-reason"
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder={
                reasonAction?.kind === "leave"
                  ? "e.g. Patient could not wait"
                  : "e.g. Checked in the wrong patient"
              }
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setReasonAction(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={actionReason.trim().length < 2 || leaveOrUndoMutation.isPending}
              onClick={() =>
                reasonAction &&
                leaveOrUndoMutation.mutate({
                  kind: reasonAction.kind,
                  visitId: reasonAction.visit.id,
                  reason: actionReason.trim(),
                })
              }
            >
              {leaveOrUndoMutation.isPending ? "Saving..." : "Confirm"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Reassign Dentist Modal */}
      <Modal
        open={Boolean(reassignVisit)}
        onOpenChange={(open) => {
          if (!open) setReassignVisit(null);
        }}
      >
        <ModalContent
          title="Reassign dentist"
          description={`Move ${reassignVisit?.patient_name ?? "patient"} to another dentist who is currently on duty.`}
        >
          <FormField label="Dentist on duty" htmlFor="reassign-dentist" required>
            {onDutyDentists.length === 0 ? (
              <p className="font-body text-body-md text-text-secondary">
                No dentists are currently on shift.
              </p>
            ) : (
              <Select value={reassignDentistId} onValueChange={setReassignDentistId}>
                <SelectTrigger id="reassign-dentist">
                  <SelectValue placeholder="Choose a dentist" />
                </SelectTrigger>
                <SelectContent>
                  {onDutyDentists.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.name} ({d.waiting_count} waiting)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setReassignVisit(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={
                !reassignDentistId ||
                onDutyDentists.length === 0 ||
                reassignMutation.isPending
              }
              onClick={() =>
                reassignVisit &&
                reassignMutation.mutate({
                  visitId: reassignVisit.id,
                  dentistId: Number(reassignDentistId),
                })
              }
            >
              {reassignMutation.isPending ? "Saving..." : "Reassign"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Admin Resolve Review Modal */}
      <Modal
        open={Boolean(resolvingReview)}
        onOpenChange={(open) => {
          if (!open) setResolvingReview(null);
        }}
      >
        <ModalContent
          title="Resolve review item"
          description={
            resolvingReview
              ? `${resolvingReview.patient_name} · ${formatUGX(resolvingReview.amount_paid)} (${
                  resolvingReview.receipt_number ?? resolvingReview.invoice_number ?? ""
                })`
              : undefined
          }
        >
          <FormField label="Resolution note" htmlFor="resolve-review-note" required>
            <Textarea
              id="resolve-review-note"
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              placeholder="e.g. Patient agreed to credit on next visit / handled manually"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setResolvingReview(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={resolveNote.trim().length < 3 || resolveReviewMutation.isPending}
              onClick={() =>
                resolvingReview &&
                resolveReviewMutation.mutate({
                  visitId: resolvingReview.visit_id,
                  note: resolveNote.trim(),
                })
              }
            >
              {resolveReviewMutation.isPending ? "Saving..." : "Mark resolved"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Admin Reverse Payment Shortcut Modal (from Needs review) */}
      <Modal
        open={Boolean(reversingReview)}
        onOpenChange={(open) => {
          if (!open) setReversingReview(null);
        }}
      >
        <ModalContent
          title={`Reverse ${reversingReview?.receipt_number ?? "payment"}?`}
          description={
            reversingReview
              ? `A negative reversal entry of - ${formatUGX(
                  reversingReview.amount_paid
                )} will be recorded for ${reversingReview.patient_name}, the consultation invoice will be voided, and this review item will be resolved.`
              : undefined
          }
        >
          <FormField label="Reason for reversal" htmlFor="review-rev-reason" required>
            <Input
              id="review-rev-reason"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="e.g. Refunded patient who left before consultation"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setReversingReview(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={reverseReason.trim().length < 3 || reverseReviewPaymentMutation.isPending}
              onClick={() =>
                reversingReview?.payment_id &&
                reverseReviewPaymentMutation.mutate({
                  paymentId: reversingReview.payment_id,
                  reason: reverseReason.trim(),
                })
              }
            >
              {reverseReviewPaymentMutation.isPending ? "Reversing..." : "Record reversal"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </section>
  );
}
