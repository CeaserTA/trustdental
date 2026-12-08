import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarPlus,
  Check,
  CreditCard,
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
  type AppointmentStatus,
} from "@/api";
import { useAuth } from "@/context/auth-context";
import { APPOINTMENT_STATUS_LABELS } from "@/lib/appointment-utils";
import { formatDate, formatTime, formatUGX } from "@/lib/formatters";
import { can } from "@/lib/permissions";
import {
  QuickActionsGrid,
  StatCard,
  UpcomingAppointmentsPanel,
  type QuickActionItem,
} from "@/components/patterns/dashboard-patterns";
import { appointmentStatusVariant } from "@/components/appointments/appointment-detail-modal";
import { AppointmentFormModal } from "@/components/appointments/appointment-form-modal";
import { PatientFormModal } from "@/components/patients/patient-form-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { invoiceBadgeVariant, invoiceStatusLabel } from "@/pages/invoice-detail-page";

const CLINIC_TODAY = "2026-12-08";
const CLINIC_TOMORROW = "2026-12-09";

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [registerOpen, setRegisterOpen] = React.useState(false);
  const [bookOpen, setBookOpen] = React.useState(false);

  const role = user?.role ?? "receptionist";
  const canViewReports = can(role, "reports.view");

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
    mutationFn: ({ id, status }: { id: number; status: AppointmentStatus }) =>
      appointmentsApi.updateStatus(id, status),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast({
        variant: "success",
        title: `${res.data.patient_name} checked in`,
        description: `${formatTime(res.data.starts_at)} · ${res.data.dentist_name}`,
      });
    },
  });

  const todayAppts = todayApptsQuery.data?.data ?? [];
  const tomorrowAppts = tomorrowApptsQuery.data?.data ?? [];
  const invoices = invoicesQuery.data?.data ?? [];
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
      dayLabel: "Today · Tue, 8 Dec 2026",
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
      dayLabel: "Tomorrow · Wed, 9 Dec 2026",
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
          onClick: () => setRegisterOpen(true),
        },
        {
          id: "book",
          label: "Book appointment",
          icon: <CalendarPlus className="h-4 w-4" strokeWidth={1.75} />,
          onClick: () => setBookOpen(true),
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
        onClick: () => setRegisterOpen(true),
      },
      {
        id: "book",
        label: "Book appointment",
        icon: <CalendarPlus className="h-4 w-4" strokeWidth={1.75} />,
        onClick: () => setBookOpen(true),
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
      {/* Row of 4 white bordered stat cards (role-specific) */}
      <section aria-label="Today's summary" className="grid grid-cols-1 gap-lg sm:grid-cols-2 lg:grid-cols-4">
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
              context="Nov – Dec 2026"
            />
            <StatCard
              label="Outstanding balances"
              value={formatUGX(totalOutstanding)}
              context={`${openInvoices.length} open invoices`}
            />
            <StatCard
              label="Recorded expenses"
              value={formatUGX(reportsQuery.data?.data.totalExpenses ?? 0)}
              context="Nov – Dec 2026"
            />
          </>
        ) : role === "dentist" ? (
          <>
            <StatCard
              label="My patients today"
              value={todayAppts.length}
              context="Tuesday, 8 Dec 2026"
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
              label="Today's appointments"
              value={todayAppts.length}
              context={`${checkedInCount} checked in`}
            />
            <StatCard
              label="Today's revenue"
              value={formatUGX(todayRevenue)}
              context="Whole UGX collected today"
            />
            <StatCard
              label="Outstanding balances"
              value={formatUGX(totalOutstanding)}
              context={`${openInvoices.length} unpaid invoices`}
            />
            <StatCard
              label="Registered patients"
              value={patients.length}
              context="Active clinic records"
            />
          </>
        ) : (
          <>
            <StatCard
              label="Today's appointments"
              value={todayAppts.length}
              context="Tuesday, 8 Dec 2026"
            />
            <StatCard
              label="Checked in"
              value={checkedInCount}
              context="Ready for dentist"
            />
            <StatCard
              label="Awaiting payment"
              value={openInvoices.length}
              context={formatUGX(totalOutstanding)}
            />
            <StatCard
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
              <div className="flex items-center justify-between">
                <h2 className="font-title text-section-title text-text-primary">
                  Today&apos;s appointments
                </h2>
                <span className="font-body text-body-md text-text-secondary">
                  Tuesday, 8 Dec 2026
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
                          <td className="px-md py-md">
                            <Badge variant={appointmentStatusVariant(appt.status)}>
                              {APPOINTMENT_STATUS_LABELS[appt.status]}
                            </Badge>
                          </td>
                          <td className="px-md py-md text-right whitespace-nowrap">
                            {canCheckIn ? (
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={checkInMutation.isPending}
                                onClick={() =>
                                  checkInMutation.mutate({ id: appt.id, status: "checked_in" })
                                }
                              >
                                <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>Check in</span>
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
            </>
          )}
        </div>

        {/* Right column: Quick actions grid + Upcoming appointments grouped by day */}
        <aside className="flex flex-col gap-xl xl:col-span-1">
          <QuickActionsGrid actions={quickActions} />
          {upcomingGroups.length > 0 ? (
            <UpcomingAppointmentsPanel groups={upcomingGroups} />
          ) : null}
        </aside>
      </section>

      <PatientFormModal
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        onSaved={(p) => navigate(`/patients/${p.id}`)}
      />

      <AppointmentFormModal open={bookOpen} onOpenChange={setBookOpen} />
    </div>
  );
}
