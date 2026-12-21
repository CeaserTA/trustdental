import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRightLeft,
  Clock,
  ExternalLink,
  Play,
  RotateCcw,
  UserPlus,
  UserX,
} from "lucide-react";
import { clinicalApi, patientsApi, type VisitStatus, type VisitSummary } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatClinicDayLabel, formatTime, getClinicTodayIso } from "@/lib/formatters";
import { formatWaitingDuration, VISIT_STATUS_LABELS, visitStatusVariant } from "@/lib/visit-utils";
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
  { value: "waiting_for_doctor", label: "Waiting" },
  { value: "with_doctor", label: "With doctor" },
  { value: "ready_for_billing", label: "Ready for billing" },
  { value: "left_without_being_seen", label: "Left" },
  { value: "cancelled", label: "Cancelled" },
];

export function VisitQueueTab() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const isDentist = user?.role === "dentist";
  const isAdmin = user?.role === "admin";
  const canManageQueue = user?.role === "admin" || user?.role === "receptionist";

  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [tickMinutes, setTickMinutes] = React.useState(0);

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

  // Reason dialog state (Leave / Undo check-in)
  const [reasonAction, setReasonAction] = React.useState<{
    kind: "leave" | "undo";
    visit: VisitSummary;
  } | null>(null);
  const [actionReason, setActionReason] = React.useState("");

  // Reassign dentist modal state
  const [reassignVisit, setReassignVisit] = React.useState<VisitSummary | null>(null);
  const [reassignDentistId, setReassignDentistId] = React.useState("");

  const invalidateQueue = () => {
    queryClient.invalidateQueries({ queryKey: ["visits"] });
    queryClient.invalidateQueries({ queryKey: ["appointments"] });
    queryClient.invalidateQueries({ queryKey: ["patients"] });
  };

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
      toast({
        variant: "success",
        title: "Walk-in checked in",
        description: `${res.data.patient_name ?? "Patient"} added to ${res.data.dentist_name}'s queue.`,
      });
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

  React.useEffect(() => {
    if (walkInOpen && onDutyDentists.length > 0 && !walkInDentistId) {
      const preferred =
        onDutyDentists.find((d) => d.walk_in_allowed !== false) ?? onDutyDentists[0];
      setWalkInDentistId(String(preferred.id));
    }
  }, [walkInOpen, onDutyDentists, walkInDentistId]);

  const liveWaitingMinutes = (visit: VisitSummary): number | null => {
    if (visit.waiting_minutes === null || visit.waiting_minutes === undefined) return null;
    if (visit.status === "waiting_for_doctor") {
      return visit.waiting_minutes + tickMinutes;
    }
    return visit.waiting_minutes;
  };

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
                const preferred = onDutyDentists.find((d) => d.walk_in_allowed !== false) ?? onDutyDentists[0];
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
          <table className="w-full min-w-[820px] border-collapse text-left">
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
                const isAssignedDentist = user?.role === "dentist" && visit.dentist_id === user.id;
                const canStart =
                  visit.status === "waiting_for_doctor" && (isAssignedDentist || isAdmin);
                const canOpenActive =
                  visit.status === "with_doctor" && (isAssignedDentist || isAdmin);
                const canReceptionManage =
                  visit.status === "waiting_for_doctor" && canManageQueue;

                return (
                  <tr key={visit.id} className="hover:bg-surface-subtle/40">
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
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-md py-sm font-body text-body-md text-text-primary">
                      {visit.dentist_name}
                    </td>
                    <td className="max-w-[220px] truncate px-md py-sm font-body text-body-md text-text-secondary">
                      {visit.chief_complaint || "—"}
                    </td>
                    <td className="whitespace-nowrap px-md py-sm">
                      <Badge variant={visit.source === "walk_in" ? "pending" : "neutral"}>
                        {visit.source === "walk_in" ? "Walk-in" : "Booked"}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-md py-sm">
                      <Badge variant={visitStatusVariant(visit.status)}>
                        {VISIT_STATUS_LABELS[visit.status]}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-md py-sm text-right">
                      <div className="inline-flex items-center justify-end gap-xs">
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

                        {canReceptionManage ? (
                          <>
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
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* WALK-IN DIALOG */}
      <Modal open={walkInOpen} onOpenChange={setWalkInOpen}>
        <ModalContent
          title="Check in walk-in patient"
          description="Assign an on-duty dentist and add the patient to today's live queue."
        >
          {walkInError ? (
            <div
              role="alert"
              className="mb-md rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
            >
              {walkInError}
            </div>
          ) : null}

          {clinicStatusMessage || onDutyDentists.length === 0 || selectedWalkInBlockedReason ? (
            <div
              role="alert"
              className="mb-md rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-body text-body-md text-status-pending-text"
            >
              {clinicStatusMessage ||
                (onDutyDentists.length === 0
                  ? "No dentists are currently on duty. Walk-ins cannot be queued right now."
                  : selectedWalkInBlockedReason)}
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setWalkInError(null);
              if (!walkInPatientId || !walkInDentistId) {
                setWalkInError("Select both a patient and an on-duty dentist.");
                return;
              }
              walkInMutation.mutate();
            }}
            className="flex flex-col gap-md"
          >
            <FormField label="Search patient" htmlFor="wi-search">
              <div className="flex items-center gap-sm">
                <Input
                  id="wi-search"
                  placeholder="Search by name, phone, or TD-..."
                  value={walkInPatientSearch}
                  onChange={(e) => setWalkInPatientSearch(e.target.value)}
                />
                <Button type="button" variant="secondary" size="sm" asChild className="shrink-0">
                  <Link to="/patients/new">Register new</Link>
                </Button>
              </div>
            </FormField>

            <FormField label="Patient" htmlFor="wi-patient" required>
              <Select value={walkInPatientId} onValueChange={setWalkInPatientId}>
                <SelectTrigger id="wi-patient">
                  <SelectValue placeholder="Select patient" />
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

            <FormField label="On-duty dentist" htmlFor="wi-dentist" required>
              <Select
                value={walkInDentistId}
                onValueChange={setWalkInDentistId}
                disabled={onDutyDentists.length === 0}
              >
                <SelectTrigger id="wi-dentist">
                  <SelectValue
                    placeholder={
                      onDutyDentists.length === 0
                        ? "No dentists on duty right now"
                        : "Choose an on-duty dentist"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {onDutyDentists.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.name} ({d.waiting_count} waiting)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="Reason for visit" htmlFor="wi-reason">
              <Input
                id="wi-reason"
                placeholder="e.g. Toothache, broken filling (optional)"
                value={walkInReason}
                onChange={(e) => setWalkInReason(e.target.value)}
              />
            </FormField>

            <ModalFooter>
              <Button type="button" variant="secondary" onClick={() => setWalkInOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  walkInMutation.isPending ||
                  onDutyDentists.length === 0 ||
                  !walkInPatientId ||
                  !walkInDentistId ||
                  Boolean(selectedWalkInBlockedReason)
                }
              >
                {walkInMutation.isPending ? "Checking in..." : "Add to queue"}
              </Button>
            </ModalFooter>
          </form>
        </ModalContent>
      </Modal>

      {/* LEAVE / UNDO REASON DIALOG */}
      <Modal open={Boolean(reasonAction)} onOpenChange={(open) => !open && setReasonAction(null)}>
        <ModalContent
          title={
            reasonAction?.kind === "leave"
              ? "Mark as left without being seen"
              : "Undo check-in"
          }
          description={
            reasonAction
              ? `${reasonAction.visit.patient_name ?? "Patient"} · ${reasonAction.visit.dentist_name}`
              : undefined
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reasonAction || !actionReason.trim()) return;
              leaveOrUndoMutation.mutate({
                kind: reasonAction.kind,
                visitId: reasonAction.visit.id,
                reason: actionReason.trim(),
              });
            }}
            className="flex flex-col gap-md"
          >
            <FormField label="Reason" htmlFor="queue-action-reason" required>
              <Textarea
                id="queue-action-reason"
                placeholder={
                  reasonAction?.kind === "leave"
                    ? "e.g. Patient could not wait and left reception"
                    : "e.g. Checked in the wrong patient by mistake"
                }
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
              />
            </FormField>
            <ModalFooter>
              <Button type="button" variant="secondary" onClick={() => setReasonAction(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={reasonAction?.kind === "leave" ? "destructive" : "primary"}
                disabled={leaveOrUndoMutation.isPending || actionReason.trim().length < 2}
              >
                {leaveOrUndoMutation.isPending ? "Saving..." : "Confirm"}
              </Button>
            </ModalFooter>
          </form>
        </ModalContent>
      </Modal>

      {/* REASSIGN DENTIST DIALOG */}
      <Modal open={Boolean(reassignVisit)} onOpenChange={(open) => !open && setReassignVisit(null)}>
        <ModalContent
          title="Reassign dentist"
          description={
            reassignVisit
              ? `Move ${reassignVisit.patient_name ?? "patient"} to another on-duty dentist.`
              : undefined
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reassignVisit || !reassignDentistId) return;
              reassignMutation.mutate({
                visitId: reassignVisit.id,
                dentistId: Number(reassignDentistId),
              });
            }}
            className="flex flex-col gap-md"
          >
            <FormField label="New on-duty dentist" htmlFor="reassign-dentist" required>
              <Select
                value={reassignDentistId}
                onValueChange={setReassignDentistId}
                disabled={onDutyDentists.length === 0}
              >
                <SelectTrigger id="reassign-dentist">
                  <SelectValue placeholder="Choose on-duty dentist" />
                </SelectTrigger>
                <SelectContent>
                  {onDutyDentists.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.name} ({d.waiting_count} waiting)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <ModalFooter>
              <Button type="button" variant="secondary" onClick={() => setReassignVisit(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={reassignMutation.isPending || !reassignDentistId}
              >
                {reassignMutation.isPending ? "Reassigning..." : "Reassign"}
              </Button>
            </ModalFooter>
          </form>
        </ModalContent>
      </Modal>
    </section>
  );
}
