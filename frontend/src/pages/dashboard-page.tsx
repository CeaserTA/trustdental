import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarPlus,
  Check,
  Copy,
  CreditCard,
  Link2,
  MessageSquare,
  Receipt,
  Settings,
  UserCog,
  UserPlus,
  Users,
} from "lucide-react";
import {
  appointmentsApi,
  billingApi,
  patientsApi,
  reportsApi,
  schedulesApi,
  usersApi,
  type DentistDutyStatus,
} from "@/api";
import { useAuth } from "@/context/auth-context";
import { bookingRequestsEnabled, bookingRequestsApi, newBookingCountKey } from "@/api/booking-requests";
import { APPOINTMENT_STATUS_LABELS } from "@/lib/appointment-utils";
import {
  formatClinicDayLabel,
  formatDate,
  formatTime,
  formatUGX,
  getClinicDateOffsetIso,
  getClinicTodayIso,
} from "@/lib/formatters";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import {
  QuickActionsGrid,
  StatCard,
  UpcomingAppointmentsPanel,
  type QuickActionItem,
} from "@/components/patterns/dashboard-patterns";
import { appointmentStatusVariant } from "@/components/appointments/appointment-detail-modal";
import { AdminDashboardAnalytics } from "@/components/dashboard/admin-dashboard-analytics";
import { PendingWaiverAlertBar } from "@/components/dashboard/pending-waiver-alert-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { VISIT_STATUS_LABELS, visitStatusVariant } from "@/lib/visit-utils";
import { invoiceBadgeVariant, invoiceStatusLabel } from "@/pages/invoice-detail-page";

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const CLINIC_TODAY = getClinicTodayIso();
  const CLINIC_TOMORROW = getClinicDateOffsetIso(1);
  const todayFullLabel = formatClinicDayLabel(CLINIC_TODAY);
  const todayShortLabel = formatClinicDayLabel(CLINIC_TODAY, true);
  const tomorrowShortLabel = formatClinicDayLabel(CLINIC_TOMORROW, true);

  const [copiedInviteId, setCopiedInviteId] = React.useState<number | null>(null);

  const role = user?.role ?? "receptionist";
  const canViewBilling = can(role, "billing.view");
  const canViewReports = can(role, "reports.view");
  const showBookingCount = bookingRequestsEnabled() && can(role, "booking_requests.manage");
  const bookings = useQuery({
    queryKey: newBookingCountKey,
    queryFn: () => bookingRequestsApi.list({ status: "new", per_page: 1 }),
    enabled: showBookingCount,
  });

  const pendingInvitesQuery = useQuery({
    queryKey: ["users", "pending-invites"],
    queryFn: () => usersApi.pendingInvites(),
    enabled: role === "admin",
  });

  const onDutyTodayQuery = useQuery({
    queryKey: ["schedules", "on-duty-today"],
    queryFn: () => schedulesApi.onDutyToday(),
    enabled: role === "admin" || role === "receptionist",
  });

  const todayApptsQuery = useQuery({
    queryKey: ["appointments", "dashboard", "today", role, user?.id],
    queryFn: () =>
      appointmentsApi.list({
        date: CLINIC_TODAY,
        dentist_id: role === "dentist" ? user?.id : undefined,
        per_page: 50,
      }),
  });

  const tomorrowApptsQuery = useQuery({
    queryKey: ["appointments", "dashboard", "tomorrow", role, user?.id],
    queryFn: () =>
      appointmentsApi.list({
        date: CLINIC_TOMORROW,
        dentist_id: role === "dentist" ? user?.id : undefined,
        per_page: 50,
      }),
  });

  const invoicesQuery = useQuery({
    queryKey: ["invoices", "dashboard"],
    queryFn: () => billingApi.listInvoices({ per_page: 50 }),
    enabled: canViewBilling,
  });

  const patientsQuery = useQuery({
    queryKey: ["patients", "dashboard"],
    queryFn: () => patientsApi.list({ per_page: 100 }),
  });

  const reportsQuery = useQuery({
    queryKey: ["reports", "dashboard", "month"],
    queryFn: () => reportsApi.getSummary("2026-11-01", "2026-12-31"),
    enabled: canViewReports,
  });

  const checkInMutation = useMutation({
    mutationFn: (id: number) => appointmentsApi.checkIn(id),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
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
        toast({
          variant: "success",
          title: `${res.data.patient_name ?? "Patient"} checked in`,
          description: `${res.data.dentist_name} · Added to waiting queue`,
        });
      }
    },
  });

  const todayAppts = todayApptsQuery.data?.data ?? [];
  const tomorrowAppts = tomorrowApptsQuery.data?.data ?? [];
  const invoices = canViewBilling ? invoicesQuery.data?.data ?? [] : [];
  const patients = patientsQuery.data?.data ?? [];

  const checkedInCount = todayAppts.filter((a) => a.status === "checked_in").length;
  const openInvoices = invoices.filter((i) => i.balance > 0 && i.status !== "void");
  const totalOutstanding = openInvoices.reduce((s, i) => s + i.balance, 0);
  const todayRevenue = invoices
    .flatMap((i) => i.payments)
    .filter((p) => p.paid_at.slice(0, 10) === CLINIC_TODAY)
    .reduce((s, p) => s + p.amount, 0);

  const upcomingGroups = [
    {
      dayLabel: `Today · ${todayShortLabel}`,
      items: todayAppts
        .filter((a) => a.status !== "cancelled" && a.status !== "no_show")
        .slice(0, 4)
        .map((a) => ({
          id: a.id,
          time: formatTime(a.starts_at),
          patientName: a.patient_name,
          reason: a.reason,
          dentistName: a.dentist_name,
          statusLabel: APPOINTMENT_STATUS_LABELS[a.status],
          statusVariant: appointmentStatusVariant(a.status),
        })),
    },
    {
      dayLabel: `Tomorrow · ${tomorrowShortLabel}`,
      items: tomorrowAppts.slice(0, 4).map((a) => ({
        id: a.id,
        time: formatTime(a.starts_at),
        patientName: a.patient_name,
        reason: a.reason,
        dentistName: a.dentist_name,
        statusLabel: APPOINTMENT_STATUS_LABELS[a.status],
        statusVariant: appointmentStatusVariant(a.status),
      })),
    },
  ].filter((g) => g.items.length > 0);

  const quickActions: QuickActionItem[] = React.useMemo(() => {
    if (role === "admin") {
      return [
        {
          id: "reg",
          label: "Register patient",
          icon: <UserPlus className="h-4 w-4" strokeWidth={1.75} />,
          primary: true,
          onClick: () => navigate("/patients/new"),
        },
        {
          id: "book",
          label: "Book appointment",
          icon: <CalendarPlus className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => navigate("/appointments/new", { state: { fromDashboard: true } }),
        },
        {
          id: "reports",
          label: "Financial reports",
          icon: <BarChart3 className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => navigate("/reports"),
        },
        {
          id: "users",
          label: "Manage staff",
          icon: <UserCog className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => navigate("/users"),
        },
        {
          id: "billing",
          label: "View billing",
          icon: <Receipt className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => navigate("/billing"),
        },
        {
          id: "settings",
          label: "Clinic settings",
          icon: <Settings className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => navigate("/settings"),
        },
      ];
    }

    if (role === "dentist") {
      return [
        {
          id: "queue",
          label: "Open today's queue",
          icon: <CalendarPlus className="h-4 w-4" strokeWidth={1.75} />,
          primary: true,
          onClick: () => navigate("/appointments"),
        },
        {
          id: "patients",
          label: "Find patient record",
          icon: <Users className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => navigate("/patients"),
        },
      ];
    }

    if (role === "accountant") {
      return [
        {
          id: "billing",
          label: "Invoices & payments",
          icon: <CreditCard className="h-4 w-4" strokeWidth={1.75} />,
          primary: true,
          onClick: () => navigate("/billing"),
        },
        {
          id: "reports",
          label: "Expenses & reports",
          icon: <BarChart3 className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => navigate("/reports"),
        },
        {
          id: "patients",
          label: "Patient directory",
          icon: <Users className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => navigate("/patients"),
        },
        {
          id: "sms",
          label: "View SMS logs",
          icon: <MessageSquare className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => navigate("/sms"),
        },
      ];
    }

    // Receptionist
    return [
      {
        id: "reg",
        label: "Register patient",
        icon: <UserPlus className="h-4 w-4" strokeWidth={1.75} />,
        primary: true,
        onClick: () => navigate("/patients/new"),
      },
      {
        id: "book",
        label: "Book appointment",
        icon: <CalendarPlus className="h-4 w-4" strokeWidth={1.75} />,
        onClick: () => navigate("/appointments/new", { state: { fromDashboard: true } }),
      },
      {
        id: "pay",
        label: "Take payment",
        icon: <CreditCard className="h-4 w-4" strokeWidth={1.75} />,
        onClick: () => navigate("/billing"),
      },
      {
        id: "sms",
        label: "Send SMS reminder",
        icon: <MessageSquare className="h-4 w-4" strokeWidth={1.75} />,
        onClick: () => navigate("/sms"),
      },
    ];
  }, [role, navigate]);

  return (
    <div className="flex flex-col gap-xl">
      <section
        aria-label="Today's summary"
        className={cn(
          "grid grid-cols-1 sm:grid-cols-2",
          showBookingCount ? "gap-md lg:grid-cols-5" : "gap-lg lg:grid-cols-4"
        )}
      >
        {showBookingCount && (
          <Link
            to="/booking-requests"
            aria-label="New booking requests"
            className="min-w-0 rounded hover:underline"
          >
            <StatCard
              compact
              label="New booking requests"
              value={bookings.data?.counts.new ?? "—"}
              context="Review website appointment requests"
            />
          </Link>
        )}
        {role === "accountant" ? (
          <>
            <StatCard
              label="Today's income"
              value={formatUGX(todayRevenue)}
              context="Payments recorded today"
            />
            <StatCard
              label="Period income"
              value={formatUGX(reportsQuery.data?.data.totalIncome ?? 0)}
              context="Selected reporting period"
            />
            <StatCard
              label="Outstanding balances"
              value={formatUGX(totalOutstanding)}
              context={`${openInvoices.length} open invoices`}
            />
            <StatCard
              label="Recorded expenses"
              value={formatUGX(reportsQuery.data?.data.totalExpenses ?? 0)}
              context="Selected reporting period"
            />
          </>
        ) : role === "dentist" ? (
          <>
            <StatCard
              label="My patients today"
              value={todayAppts.length}
              context={todayFullLabel}
            />
            <StatCard
              label="Patients waiting"
              value={checkedInCount}
              context="Checked in at reception"
            />
            <StatCard
              label="Next patient"
              value={
                todayAppts.find((a) => a.status === "checked_in" || a.status === "scheduled")
                  ?.patient_name ?? "None"
              }
              context="In chronological order"
            />
            <StatCard
              label="Active patients"
              value={patients.length}
              context="Clinic patient directory"
            />
          </>
        ) : role === "admin" ? (
          <>
            <StatCard
              compact={showBookingCount}
              label="Today's appointments"
              value={todayAppts.length}
              context={`${checkedInCount} checked in`}
            />
            <StatCard
              compact={showBookingCount}
              label="Today's revenue"
              value={formatUGX(todayRevenue)}
              context="Whole UGX collected today"
            />
            <StatCard
              compact={showBookingCount}
              label="Outstanding balances"
              value={formatUGX(totalOutstanding)}
              context={`${openInvoices.length} unpaid invoices`}
            />
            <StatCard
              compact={showBookingCount}
              label="Registered patients"
              value={patients.length}
              context="Active clinic records"
            />
          </>
        ) : (
          <>
            <StatCard
              compact={showBookingCount}
              label="Today's appointments"
              value={todayAppts.length}
              context={todayFullLabel}
            />
            <StatCard
              compact={showBookingCount}
              label="Checked in"
              value={checkedInCount}
              context="Ready for dentist"
            />
            <StatCard
              compact={showBookingCount}
              label="Awaiting payment"
              value={openInvoices.length}
              context={formatUGX(totalOutstanding)}
            />
            <StatCard
              compact={showBookingCount}
              label="Registered patients"
              value={patients.length}
              context="Active clinic directory"
            />
          </>
        )}
      </section>

      {/* Main role-specific content + Quick actions & Upcoming appointments */}
      <section className="grid grid-cols-1 gap-xl xl:grid-cols-3 items-start">
        <div className="flex flex-col gap-md xl:col-span-2">
          {role === "accountant" ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="font-title text-section-title text-text-primary">
                  Open invoices &amp; balances
                </h2>
                <Link to="/billing" className="font-label text-label-sm text-primary hover:underline">
                  View all invoices
                </Link>
              </div>
              <div className="overflow-x-auto rounded border border-border bg-surface">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle">
                      <th className="px-md py-md font-label text-label-sm uppercase text-text-secondary">Invoice</th>
                      <th className="px-md py-md font-label text-label-sm uppercase text-text-secondary">Patient</th>
                      <th className="px-md py-md font-label text-label-sm uppercase text-text-secondary">Due date</th>
                      <th className="px-md py-md text-right font-label text-label-sm uppercase text-text-secondary">Balance</th>
                      <th className="px-md py-md font-label text-label-sm uppercase text-text-secondary">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {openInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-background">
                        <td className="px-md py-md font-body text-body-medium tabular-nums">
                          <Link to={`/billing/invoices/${inv.id}`} className="text-primary hover:underline">
                            {inv.invoice_number}
                          </Link>
                        </td>
                        <td className="px-md py-md font-body text-body-medium text-text-primary">
                          {inv.patient_name}
                        </td>
                        <td className="px-md py-md font-body text-body-md tabular-nums text-text-secondary">
                          {formatDate(inv.due_date)}
                        </td>
                        <td className="px-md py-md text-right font-body text-body-medium tabular-nums text-status-overdue-text">
                          {formatUGX(inv.balance)}
                        </td>
                        <td className="px-md py-md">
                          <Badge variant={invoiceBadgeVariant(inv.status)}>
                            {invoiceStatusLabel(inv.status)}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              {role === "admin" ? <PendingWaiverAlertBar /> : null}
              <div className="flex items-center justify-between">
                <h2 className="font-title text-section-title text-text-primary">
                  Today&apos;s appointments
                </h2>
                <span className="font-body text-body-md text-text-secondary">
                  {todayFullLabel}
                </span>
              </div>
              <div className="overflow-x-auto rounded border border-border bg-surface">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle">
                      <th className="px-md py-md font-label text-label-sm uppercase text-text-secondary">Time</th>
                      <th className="px-md py-md font-label text-label-sm uppercase text-text-secondary">Patient</th>
                      <th className="px-md py-md font-label text-label-sm uppercase text-text-secondary">Dentist</th>
                      <th className="px-md py-md font-label text-label-sm uppercase text-text-secondary">Reason</th>
                      <th className="px-md py-md font-label text-label-sm uppercase text-text-secondary">Status</th>
                      <th className="px-md py-md text-right font-label text-label-sm uppercase text-text-secondary">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {todayAppts.map((appt) => {
                      const canCheckIn =
                        (can(role, "appointments.edit_all") ||
                          (can(role, "appointments.edit_own") && appt.dentist_id === user?.id)) &&
                        (appt.status === "scheduled" || appt.status === "confirmed");
                      return (
                        <tr key={appt.id} className="hover:bg-background">
                          <td className="px-md py-md font-body text-body-medium tabular-nums text-text-primary">
                            {formatTime(appt.starts_at)}
                          </td>
                          <td className="px-md py-md">
                            <div className="flex flex-col">
                              <Link
                                to={`/patients/${appt.patient_id}`}
                                className="font-body text-body-medium text-text-primary hover:text-primary hover:underline"
                              >
                                {appt.patient_name}
                              </Link>
                              <span className="font-caption text-caption tabular-nums text-text-secondary">
                                {appt.patient_number}
                              </span>
                            </div>
                          </td>
                          <td className="px-md py-md font-body text-body-md text-text-secondary">
                            {appt.dentist_name}
                          </td>
                          <td className="px-md py-md font-body text-body-md text-text-primary">
                            {appt.reason}
                          </td>
                          <td className="px-md py-md whitespace-nowrap">
                            {appt.visit_status &&
                            ["ready_for_billing", "awaiting_payment", "awaiting_medicine"].includes(
                              appt.visit_status
                            ) ? (
                              <Badge variant={visitStatusVariant(appt.visit_status)} className="whitespace-nowrap">
                                {VISIT_STATUS_LABELS[appt.visit_status]}
                              </Badge>
                            ) : (
                              <Badge variant={appointmentStatusVariant(appt.status)} className="whitespace-nowrap">
                                {APPOINTMENT_STATUS_LABELS[appt.status]}
                              </Badge>
                            )}
                          </td>
                          <td className="px-md py-md text-right whitespace-nowrap">
                            {canCheckIn ? (
                              <Button
                                variant="primary"
                                size="sm"
                                className="whitespace-nowrap"
                                disabled={checkInMutation.isPending}
                                onClick={() => checkInMutation.mutate(appt.id)}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                <span>Check in</span>
                              </Button>
                            ) : appt.visit_id &&
                              appt.visit_status &&
                              ["ready_for_billing", "awaiting_payment", "awaiting_medicine"].includes(
                                appt.visit_status
                              ) ? (
                              <Button variant="secondary" size="sm" className="whitespace-nowrap" asChild>
                                <Link to={`/visits/${appt.visit_id}/billing`}>
                                  {appt.visit_status === "ready_for_billing"
                                    ? "Review bill"
                                    : appt.visit_status === "awaiting_payment"
                                      ? "Take payment"
                                      : "Collect medicine"}
                                </Link>
                              </Button>
                            ) : (
                              <Button variant="secondary" size="sm" asChild>
                                <Link to={`/patients/${appt.patient_id}`}>View</Link>
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {role === "admin" ? <AdminDashboardAnalytics /> : null}
            </>
          )}
        </div>

        {/* Right column: Quick actions grid + Upcoming appointments grouped by day */}
        <aside className="flex flex-col gap-xl xl:col-span-1">
          <QuickActionsGrid actions={quickActions} />
          {role === "admin" && (pendingInvitesQuery.data?.data.length ?? 0) > 0 ? (
            <section className="rounded border border-border bg-surface p-lg">
              <div className="mb-md flex items-center justify-between gap-sm">
                <div className="flex items-center gap-xs">
                  <Link2 className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
                  <h2 className="font-title text-card-title text-text-primary">
                    Pending staff invite links
                  </h2>
                </div>
                <Badge variant="pending">
                  {pendingInvitesQuery.data?.data.length ?? 0} unused
                </Badge>
              </div>
              <p className="mb-md font-caption text-caption text-text-secondary">
                Share a one-time setup link if needed. Each link expires immediately once used.
              </p>
              <ul className="flex flex-col gap-sm">
                {(pendingInvitesQuery.data?.data ?? []).map((inv) => (
                  <li
                    key={inv.id}
                    className="flex flex-col gap-xs rounded border border-border bg-background p-sm"
                  >
                    <div className="flex items-center justify-between gap-sm">
                      <div className="min-w-0">
                        <p className="truncate font-body text-body-medium text-text-primary">
                          {inv.user_name}
                        </p>
                        <p className="truncate font-caption text-caption text-text-secondary">
                          {ROLE_LABELS[inv.user_role]} · {inv.user_email}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          await navigator.clipboard.writeText(inv.invite_link);
                          setCopiedInviteId(inv.id);
                          toast({
                            variant: "success",
                            title: "Invite link copied",
                            description: `One-time setup link for ${inv.user_name} copied.`,
                          });
                          setTimeout(() => setCopiedInviteId(null), 2000);
                        }}
                      >
                        {copiedInviteId === inv.id ? (
                          <>
                            <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span>Copy link</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {(role === "admin" || role === "receptionist") ? (
            <section
              aria-label="Dentists on duty today"
              className="rounded border border-border bg-surface p-lg"
            >
              <div className="mb-md flex items-center justify-between gap-sm">
                <h2 className="font-title text-card-title text-text-primary">
                  Dentists on duty today
                </h2>
                <Link
                  to="/appointments?view=schedules"
                  className="font-label text-label-sm text-primary hover:underline"
                >
                  Schedules
                </Link>
              </div>
              {(onDutyTodayQuery.data?.data ?? []).length === 0 ? (
                <p className="font-body text-body-md text-text-secondary">
                  No active dentists found.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {(onDutyTodayQuery.data?.data ?? []).map((item) => {
                    const statusBadge: Record<
                      DentistDutyStatus,
                      { label: string; variant: "paid" | "scheduled" | "neutral" | "pending" }
                    > = {
                      on_duty_now: { label: "On duty now", variant: "paid" },
                      lunch_break: { label: "Lunch break", variant: "neutral" },
                      later_today: { label: "Later today", variant: "scheduled" },
                      off: { label: "Off", variant: "neutral" },
                      on_leave: { label: "On leave", variant: "pending" },
                    };
                    const meta = statusBadge[item.status];
                    return (
                      <li
                        key={item.dentist_id}
                        className="flex items-center justify-between gap-sm py-sm first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-body text-body-medium text-text-primary">
                            {item.dentist_name}
                          </p>
                          <p className="font-caption text-caption tabular-nums text-text-secondary">
                            {item.shifts_label}
                          </p>
                        </div>
                        <Badge variant={meta.variant} className="shrink-0">
                          {meta.label}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}
          {upcomingGroups.length > 0 ? (
            <UpcomingAppointmentsPanel groups={upcomingGroups} />
          ) : null}
        </aside>
      </section>

    </div>
  );
}
