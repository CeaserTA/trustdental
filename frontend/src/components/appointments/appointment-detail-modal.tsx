import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  CalendarClock,
  Check,
  ExternalLink,
  Play,
  UserCheck,
  UserX,
} from "lucide-react";
import { appointmentsApi, clinicalApi, type Appointment, type AppointmentStatus } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { APPOINTMENT_STATUS_LABELS } from "@/lib/appointment-utils";
import { formatDate, formatTime, formatUGX, getClinicTodayIso } from "@/lib/formatters";
import { can } from "@/lib/permissions";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

export function appointmentStatusVariant(status: AppointmentStatus): BadgeProps["variant"] {
  if (status === "completed" || status === "confirmed") return "paid";
  if (status === "checked_in" || status === "in_progress") return "pending";
  if (status === "cancelled" || status === "no_show") return "overdue";
  return "scheduled";
}

export interface AppointmentDetailModalProps {
  appointment: Appointment | null;
  onClose: () => void;
  onReschedule: (appt: Appointment) => void;
}

export function AppointmentDetailModal({
  appointment,
  onClose,
  onReschedule,
}: AppointmentDetailModalProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [confirmCancelOpen, setConfirmCancelOpen] = React.useState(false);

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: AppointmentStatus }) =>
      appointmentsApi.updateStatus(id, status),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      toast({
        variant: "success",
        title: `Marked as ${APPOINTMENT_STATUS_LABELS[res.data.status]}`,
        description: `${res.data.patient_name} · ${formatTime(res.data.starts_at)}`,
      });
      setConfirmCancelOpen(false);
      onClose();
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not update status",
        description: getPlainErrorMessage(err),
      });
      setConfirmCancelOpen(false);
    },
  });

  const checkInMutation = useMutation({
    mutationFn: (id: number) => appointmentsApi.checkIn(id),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      if (res.data.status === "awaiting_consultation_fee") {
        const fee = res.data.consultation_balance ?? res.data.consultation_fee_amount ?? 0;
        toast({
          variant: "success",
          title: `Consultation fee ${formatUGX(fee)} due`,
          description: `${res.data.patient_name ?? "Patient"} checked in for ${res.data.dentist_name}.`,
          action: {
            label: "Take payment now",
            onClick: () => navigate(`/appointments?view=queue&payVisitId=${res.data.id}`),
          },
        });
      } else {
        toast({ variant: "success", title: "Patient checked in" });
      }
      onClose();
    },
    onError: (err) => {
      toast({ variant: "error", title: "Could not check in", description: getPlainErrorMessage(err) });
    },
  });

  const startVisitMutation = useMutation({
    mutationFn: (visitId: number) => clinicalApi.startVisit(visitId),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      onClose();
      navigate(`/patients/${res.data.patient_id}/visits/${res.data.id}`);
    },
    onError: (err) => {
      toast({ variant: "error", title: "Could not start visit", description: getPlainErrorMessage(err) });
    },
  });

  if (!appointment) return null;

  const canCheckInRole = user?.role === "admin" || user?.role === "receptionist";
  const isToday = appointment.starts_at.slice(0, 10) === getClinicTodayIso();
  const canStartVisit =
    Boolean(appointment.visit_id) &&
    appointment.visit_status === "waiting_for_doctor" &&
    (user?.role === "admin" || (user?.role === "dentist" && appointment.dentist_id === user.id));
  const canOpenVisit =
    Boolean(appointment.visit_id) &&
    appointment.visit_status === "with_doctor" &&
    (user?.role === "admin" || (user?.role === "dentist" && appointment.dentist_id === user.id));

  const canModify =
    can(user?.role, "appointments.edit_all") ||
    (can(user?.role, "appointments.edit_own") && appointment.dentist_id === user?.id);

  const isTerminal =
    appointment.status === "completed" ||
    appointment.status === "cancelled" ||
    appointment.status === "no_show";

  return (
    <>
      <Modal open={Boolean(appointment)} onOpenChange={(open) => !open && onClose()}>
        <ModalContent
          title={appointment.patient_name}
          description={`${appointment.patient_number} · ${formatDate(appointment.starts_at)} · ${formatTime(appointment.starts_at)} – ${formatTime(appointment.ends_at)}`}
        >
          <div className="flex flex-col gap-lg">
            <div className="flex items-center justify-between gap-md rounded border border-border bg-background px-md py-sm">
              <span className="font-label text-label-sm text-text-secondary">Current status</span>
              <Badge variant={appointmentStatusVariant(appointment.status)}>
                {APPOINTMENT_STATUS_LABELS[appointment.status]}
              </Badge>
            </div>

            <dl className="grid grid-cols-2 gap-md">
              <div>
                <dt className="font-caption text-caption text-text-secondary">Dentist</dt>
                <dd className="font-body text-body-medium text-text-primary">
                  {appointment.dentist_name}
                </dd>
              </div>
              <div>
                <dt className="font-caption text-caption text-text-secondary">Patient record</dt>
                <dd>
                  <Link
                    to={`/patients/${appointment.patient_id}`}
                    onClick={onClose}
                    className="font-body text-body-medium text-primary hover:underline"
                  >
                    Open {appointment.patient_number}
                  </Link>
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="font-caption text-caption text-text-secondary">Reason</dt>
                <dd className="font-body text-body-md text-text-primary">{appointment.reason}</dd>
              </div>
              {appointment.notes ? (
                <div className="col-span-2">
                  <dt className="font-caption text-caption text-text-secondary">Notes</dt>
                  <dd className="font-body text-body-md text-text-secondary">
                    {appointment.notes}
                  </dd>
                </div>
              ) : null}
            </dl>

            {/* One-click status workflow actions */}
            {canModify && !isTerminal ? (
              <div className="flex flex-col gap-sm border-t border-border pt-md">
                <span className="font-label text-label-sm text-text-secondary">
                  Update status
                </span>
                <div className="flex flex-wrap items-center gap-sm">
                  {appointment.status === "scheduled" ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={statusMutation.isPending}
                      onClick={() =>
                        statusMutation.mutate({ id: appointment.id, status: "confirmed" })
                      }
                    >
                      <Check className="h-3.5 w-3.5 text-status-paid-text" strokeWidth={1.75} aria-hidden="true" />
                      <span>Confirm</span>
                    </Button>
                  ) : null}

                  {canCheckInRole && isToday && (appointment.status === "scheduled" || appointment.status === "confirmed") ? (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={checkInMutation.isPending}
                      onClick={() => checkInMutation.mutate(appointment.id)}
                    >
                      <UserCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Check in</span>
                    </Button>
                  ) : null}

                  {canStartVisit && appointment.visit_id ? (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={startVisitMutation.isPending}
                      onClick={() => startVisitMutation.mutate(appointment.visit_id!)}
                    >
                      <Play className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Start visit</span>
                    </Button>
                  ) : null}

                  {canOpenVisit && appointment.visit_id ? (
                    <Button variant="primary" size="sm" asChild>
                      <Link to={`/patients/${appointment.patient_id}/visits/${appointment.visit_id}`} onClick={onClose}>
                        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Open visit</span>
                      </Link>
                    </Button>
                  ) : null}

                  {appointment.status === "scheduled" || appointment.status === "confirmed" ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={statusMutation.isPending}
                        onClick={() =>
                          statusMutation.mutate({ id: appointment.id, status: "no_show" })
                        }
                      >
                        <UserX className="h-3.5 w-3.5 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
                        <span>No-show</span>
                      </Button>

                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={statusMutation.isPending}
                        onClick={() => setConfirmCancelOpen(true)}
                      >
                        <Ban className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Cancel</span>
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <ModalFooter>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            {canModify && !isTerminal ? (
              <Button
                variant="primary"
                onClick={() => {
                  const target = appointment;
                  onClose();
                  onReschedule(target);
                }}
              >
                <CalendarClock className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Reschedule / edit</span>
              </Button>
            ) : null}
          </ModalFooter>
        </ModalContent>
      </Modal>

      <ConfirmDialog
        open={confirmCancelOpen}
        onOpenChange={setConfirmCancelOpen}
        title={`Cancel appointment for ${appointment.patient_name}?`}
        description={`This will cancel the ${formatTime(appointment.starts_at)} appointment with ${appointment.dentist_name} on ${formatDate(appointment.starts_at)}.`}
        confirmLabel="Cancel appointment"
        destructive
        isLoading={statusMutation.isPending}
        onConfirm={() => statusMutation.mutate({ id: appointment.id, status: "cancelled" })}
      />
    </>
  );
}
