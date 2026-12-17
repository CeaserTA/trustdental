import * as React from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Calendar as CalendarIcon,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  List,
  Play,
  Plus,
} from "lucide-react";
import { appointmentsApi, schedulesApi, settingsApi, type Appointment, type AppointmentStatus } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import {
  APPOINTMENT_STATUS_LABELS,
  getMondayOfWeek,
  parseAppointmentDate,
  toIsoDate,
} from "@/lib/appointment-utils";
import { formatDate, formatTime, formatClinicDayLabel, getClinicTodayIso } from "@/lib/formatters";
import { isCalendarHourPast } from "@/lib/clinic-clock";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type TableColumn } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import {
  AppointmentDetailModal,
  appointmentStatusVariant,
} from "@/components/appointments/appointment-detail-modal";
import { AppointmentFormModal } from "@/components/appointments/appointment-form-modal";
import { SchedulesTab } from "@/components/appointments/schedules-tab";

type ViewMode = "week" | "day" | "list" | "queue" | "schedules";

function hourIntervalStatus(
  daySchedule:
    | {
        shifts: { start: string; end: string; label: string }[];
        time_off: { id: number; start: string; end: string; type: string; note: string | null }[];
      }
    | undefined,
  hour: number
): "on_shift" | "time_off" | "off_shift" {
  if (!daySchedule) return "off_shift";
  const slotStart = `${String(hour).padStart(2, "0")}:00`;
  const slotEnd = `${String(hour + 1).padStart(2, "0")}:00`;

  const hasTimeOff = daySchedule.time_off.some(
    (off) => off.start < slotEnd && off.end > slotStart
  );
  if (hasTimeOff) return "time_off";

  const hasShift = daySchedule.shifts.some(
    (shift) => shift.start < slotEnd && shift.end > slotStart
  );
  return hasShift ? "on_shift" : "off_shift";
}

const CLINIC_TODAY = getClinicTodayIso();
const BASE_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16] as const;
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function calendarCardClass(status: AppointmentStatus): string {
  if (status === "completed" || status === "confirmed") {
    return "bg-status-paid-bg border-status-paid-border text-status-paid-text";
  }
  if (status === "checked_in" || status === "in_progress") {
    return "bg-status-pending-bg border-status-pending-border text-status-pending-text";
  }
  if (status === "cancelled" || status === "no_show") {
    return "bg-status-overdue-bg border-status-overdue-border text-status-overdue-text";
  }
  return "bg-status-scheduled-bg border-status-scheduled-border text-status-scheduled-text";
}

export function AppointmentsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const requestedView = params.get("view");
  const canViewSchedules = can(user?.role, "schedules.view");
  const defaultView = user?.role === "dentist" ? "queue" : "week";
  const view: ViewMode =
    requestedView === "week" ||
    requestedView === "day" ||
    requestedView === "list" ||
    requestedView === "queue" ||
    (requestedView === "schedules" && canViewSchedules)
      ? requestedView
      : defaultView;
  const anchorDate = parseAppointmentDate(params.get("date")) ?? CLINIC_TODAY;
  const bookingPath = `/appointments/new?${new URLSearchParams({ date: anchorDate, view })}`;

  const updateCalendarParam = (name: "date" | "view", value: string) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set(name, value);
    setParams(nextParams, { replace: true });
  };
  const [dentistFilter, setDentistFilter] = React.useState<string>(
    user?.role === "dentist" ? String(user.id) : "all"
  );
  const [listScope, setListScope] = React.useState<"today" | "upcoming" | "all">("today");
  const [pastOpenOnly, setPastOpenOnly] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [search, setSearch] = React.useState("");

  const [editingAppointment, setEditingAppointment] = React.useState<Appointment | null>(null);
  const [selectedAppointment, setSelectedAppointment] = React.useState<Appointment | null>(null);
  const [quickCreateSlot, setQuickCreateSlot] = React.useState<{
    date: string;
    startTime: string;
    dentistId?: number;
    isPastOverride?: boolean;
  } | null>(null);

  const canCreate = can(user?.role, "appointments.create");
  const isAdmin = user?.role === "admin";

  const dentistsQuery = useQuery({
    queryKey: ["dentists"],
    queryFn: () => appointmentsApi.dentists(),
  });

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => settingsApi.get(),
  });

  const lunchBreak = React.useMemo(() => {
    const s = settingsQuery.data?.data;
    return {
      enabled: s?.lunch_break_enabled ?? true,
      start: s?.lunch_break_start ?? "13:00",
      end: s?.lunch_break_end ?? "14:00",
    };
  }, [settingsQuery.data]);
  const pastGraceMinutes = settingsQuery.data?.data?.booking_past_grace_minutes ?? 15;

  const calendarRows = React.useMemo(() => {
    const rows: (number | "lunch")[] = [];
    const lunchStartHour = Number(lunchBreak.start.slice(0, 2));
    const lunchEndHour = Number(lunchBreak.end.slice(0, 2));
    const lunchEndMin = Number(lunchBreak.end.slice(3, 5));
    let lunchInserted = false;

    for (const h of BASE_HOURS) {
      if (lunchBreak.enabled && !lunchInserted && h >= lunchStartHour) {
        rows.push("lunch");
        lunchInserted = true;
      }
      // If this entire hour row is fully covered by the lunch break (e.g. 13:00–14:00), omit the duplicate empty hour row
      const fullyInsideLunch =
        lunchBreak.enabled &&
        h >= lunchStartHour &&
        (h + 1 < lunchEndHour || (h + 1 === lunchEndHour && lunchEndMin === 0)) &&
        Number(lunchBreak.start.slice(3, 5)) === 0;
      if (!fullyInsideLunch) {
        rows.push(h);
      }
    }
    return rows;
  }, [lunchBreak]);

  // Week date range (Mon–Sat)
  const weekDays = React.useMemo(() => {
    const mon = getMondayOfWeek(anchorDate);
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      return {
        iso: toIsoDate(d),
        label: `${DAY_SHORT[d.getDay()]} · ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`,
        isToday: toIsoDate(d) === CLINIC_TODAY,
      };
    });
  }, [anchorDate]);

  const queryParams = React.useMemo(() => {
    const dentist_id = dentistFilter !== "all" ? Number(dentistFilter) : undefined;
    if (view === "week") {
      return {
        from: weekDays[0].iso,
        to: weekDays[5].iso,
        dentist_id,
        per_page: 200,
      };
    }
    if (view === "day") {
      return { date: anchorDate, dentist_id, per_page: 100 };
    }
    if (view === "queue") {
      return { date: CLINIC_TODAY, dentist_id, per_page: 100 };
    }
    // list view
    if (pastOpenOnly) {
      return {
        past_open: true,
        dentist_id,
        search: search.trim() || undefined,
        per_page: 50,
      };
    }
    return {
      date: listScope === "today" ? CLINIC_TODAY : undefined,
      from: listScope === "upcoming" ? CLINIC_TODAY : undefined,
      dentist_id,
      status: statusFilter,
      search: search.trim() || undefined,
      per_page: 50,
    };
  }, [view, weekDays, anchorDate, dentistFilter, listScope, pastOpenOnly, statusFilter, search]);

  const appointmentsQuery = useQuery({
    queryKey: ["appointments", view, queryParams],
    queryFn: () => appointmentsApi.list(queryParams),
    enabled: view !== "schedules",
  });
  const pastOpenCount = appointmentsQuery.data?.meta.past_open_count ?? 0;

  const overlayQuery = useQuery({
    queryKey: [
      "schedules",
      "calendar-overlay",
      view === "week" ? weekDays[0].iso : anchorDate,
      view === "week" ? weekDays[5].iso : anchorDate,
      dentistFilter,
    ],
    queryFn: () =>
      schedulesApi.calendarOverlay({
        from: view === "week" ? weekDays[0].iso : anchorDate,
        to: view === "week" ? weekDays[5].iso : anchorDate,
        dentist_id: dentistFilter !== "all" ? Number(dentistFilter) : undefined,
      }),
    enabled: (view === "week" || view === "day") && canViewSchedules,
  });

  const overlayDentists = overlayQuery.data?.data ?? [];

  const quickStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: AppointmentStatus }) =>
      appointmentsApi.updateStatus(id, status),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      toast({
        variant: "success",
        title: `${res.data.patient_name} — ${APPOINTMENT_STATUS_LABELS[res.data.status]}`,
        description: `${formatTime(res.data.starts_at)} · ${res.data.dentist_name}`,
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not update status",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const shiftDate = (days: number) => {
    const d = new Date(`${anchorDate}T12:00:00+03:00`);
    d.setDate(d.getDate() + days);
    updateCalendarParam("date", toIsoDate(d));
  };

  const canModifyAppt = (appt: Appointment) =>
    can(user?.role, "appointments.edit_all") ||
    (can(user?.role, "appointments.edit_own") && appt.dentist_id === user?.id);

  const appointments = appointmentsQuery.data?.data ?? [];
  const dentists = dentistsQuery.data?.data ?? [];

  const rangeHeading =
    view === "week"
      ? `${weekDays[0].label.split(" · ")[1]} – ${weekDays[5].label.split(" · ")[1]} ${weekDays[5].iso.slice(0, 4)}`
      : formatDate(anchorDate);

  const listColumns: TableColumn<Appointment>[] = [
    {
      key: "time",
      header: "Date & Time",
      className: "whitespace-nowrap",
      render: (row) => (
        <div className="flex flex-col tabular-nums">
          <span className="font-body text-body-medium text-text-primary">
            {formatTime(row.starts_at)} – {formatTime(row.ends_at)}
          </span>
          <span className="font-caption text-caption text-text-secondary">
            {formatDate(row.starts_at)}
          </span>
        </div>
      ),
    },
    {
      key: "patient",
      header: "Patient",
      className: "whitespace-nowrap",
      render: (row) => (
        <div className="flex flex-col">
          <Link
            to={`/patients/${row.patient_id}`}
            className="font-body text-body-medium text-text-primary hover:text-primary hover:underline"
          >
            {row.patient_name}
          </Link>
          <span className="font-caption text-caption tabular-nums text-text-secondary">
            {row.patient_number}
          </span>
        </div>
      ),
    },
    {
      key: "dentist",
      header: "Dentist",
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-md text-text-secondary">{row.dentist_name}</span>
      ),
    },
    {
      key: "reason",
      header: "Reason",
      render: (row) => (
        <span className="font-body text-body-md text-text-primary">{row.reason}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      className: "whitespace-nowrap",
      render: (row) => (
        <Badge variant={appointmentStatusVariant(row.status)}>
          {APPOINTMENT_STATUS_LABELS[row.status]}
        </Badge>
      ),
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      className: "whitespace-nowrap",
      render: (row) => {
        const canEdit = canModifyAppt(row);
        const canCheckIn =
          canEdit && (row.status === "scheduled" || row.status === "confirmed");
        return (
          <div className="inline-flex items-center justify-end gap-xs">
            {canCheckIn ? (
              <Button
                variant="primary"
                size="sm"
                disabled={quickStatusMutation.isPending}
                onClick={() =>
                  quickStatusMutation.mutate({ id: row.id, status: "checked_in" })
                }
              >
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Check in</span>
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedAppointment(row)}
            >
              View
            </Button>
          </div>
        );
      },
    },
  ];

  // Queue items: exclude cancelled/no_show for today's active queue
  const queueItems = React.useMemo(
    () => appointments.filter((a) => a.status !== "cancelled" && a.status !== "no_show"),
    [appointments]
  );

  return (
    <div className="flex flex-col gap-lg">
      {/* Toolbar matching docs/design/screens/appointments_week_view/code.html */}
      <div className="flex flex-col justify-between gap-md xl:flex-row xl:items-center">
        <div className="flex flex-wrap items-center gap-md">
          {/* View mode segmented buttons */}
          <div
            role="group"
            aria-label="Appointment view mode"
            className="inline-flex items-center overflow-hidden rounded border border-border bg-surface"
          >
            {(
              [
                { id: "week", label: "Week", icon: CalendarIcon },
                { id: "day", label: "Day", icon: CalendarIcon },
                { id: "list", label: "List", icon: List },
                { id: "queue", label: "Today's queue", icon: ClipboardList },
                ...(canViewSchedules
                  ? ([{ id: "schedules", label: "Schedules", icon: CalendarClock }] as const)
                  : []),
              ] as const
            ).map((item, idx) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateCalendarParam("view", item.id)}
                  className={cn(
                    "inline-flex h-10 items-center gap-xs px-md font-label text-label-sm transition-colors duration-state-change",
                    idx > 0 && "border-l border-border",
                    active
                      ? "bg-primary-tint text-primary-tint-text"
                      : "bg-surface text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Date stepper (for Week and Day views) */}
          {view === "week" || view === "day" ? (
            <>
              <div className="inline-flex items-center overflow-hidden rounded border border-border bg-surface">
                <button
                  type="button"
                  aria-label={view === "week" ? "Previous week" : "Previous day"}
                  onClick={() => shiftDate(view === "week" ? -7 : -1)}
                  className="inline-flex h-10 w-10 items-center justify-center border-r border-border text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => updateCalendarParam("date", CLINIC_TODAY)}
                  className="inline-flex h-10 items-center justify-center border-r border-border px-lg font-label text-label-lg text-text-primary hover:bg-surface-subtle"
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-label={view === "week" ? "Next week" : "Next day"}
                  onClick={() => shiftDate(view === "week" ? 7 : 1)}
                  className="inline-flex h-10 w-10 items-center justify-center text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                >
                  <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              <span className="font-title text-section-title tabular-nums text-text-primary">
                {rangeHeading}
              </span>
            </>
          ) : null}

          {/* Dentist filter */}
          {view !== "schedules" ? (
            <div className="w-52">
              <Select value={dentistFilter} onValueChange={setDentistFilter}>
                <SelectTrigger aria-label="Select dentist">
                  <SelectValue placeholder="All dentists" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All dentists ({dentists.length || 3})</SelectItem>
                  {dentists.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>

        {canCreate ? (
          <Button variant="primary" className="shrink-0" asChild>
            <Link to={bookingPath}>
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Book appointment</span>
            </Link>
          </Button>
        ) : null}
      </div>

      {/* List-view secondary filters */}
      {view === "list" ? (
        <div className="flex flex-wrap items-center gap-md">
          <SearchInput
            value={search}
            onChange={setSearch}
            label="Search appointments"
            placeholder="Search patient, dentist or reason"
            className="w-full sm:w-72"
          />
          <div className="w-44">
            <Select
              value={listScope}
              onValueChange={(v) => setListScope(v as "today" | "upcoming" | "all")}
            >
              <SelectTrigger aria-label="Date range">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Today (8 Dec)</SelectItem>
                <SelectItem value="upcoming">Upcoming</SelectItem>
                <SelectItem value="all">All appointments</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="w-44">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label="Filter by status">
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="scheduled">Scheduled</SelectItem>
                <SelectItem value="confirmed">Confirmed</SelectItem>
                <SelectItem value="checked_in">Checked in</SelectItem>
                <SelectItem value="in_progress">In progress</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
                <SelectItem value="no_show">No-show</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant={pastOpenOnly ? "primary" : "secondary"}
            size="sm"
            aria-pressed={pastOpenOnly}
            onClick={() => setPastOpenOnly((prev) => !prev)}
            className="h-10 gap-sm"
          >
            <span>Past and still open</span>
            <Badge
              variant={pastOpenOnly ? "neutral" : pastOpenCount > 0 ? "pending" : "neutral"}
              className="tabular-nums"
            >
              {pastOpenCount}
            </Badge>
          </Button>
        </div>
      ) : null}

      {/* Status legend (Week & Day calendar views) */}
      {view === "week" || view === "day" ? (
        <div className="flex flex-wrap items-center gap-lg text-text-secondary">
          <span className="font-label text-label-sm">Status:</span>
          <div className="flex items-center gap-xs">
            <span className="inline-block h-3 w-3 rounded-sm border border-status-scheduled-border bg-status-scheduled-bg" />
            <span className="font-caption text-caption text-text-primary">Scheduled</span>
          </div>
          <div className="flex items-center gap-xs">
            <span className="inline-block h-3 w-3 rounded-sm border border-status-pending-border bg-status-pending-bg" />
            <span className="font-caption text-caption text-text-primary">
              Checked in / In progress
            </span>
          </div>
          <div className="flex items-center gap-xs">
            <span className="inline-block h-3 w-3 rounded-sm border border-status-paid-border bg-status-paid-bg" />
            <span className="font-caption text-caption text-text-primary">
              Confirmed / Completed
            </span>
          </div>
          <div className="flex items-center gap-xs">
            <span className="inline-block h-3 w-3 rounded-sm border border-status-overdue-border bg-status-overdue-bg" />
            <span className="font-caption text-caption text-text-primary">
              Cancelled / No-show
            </span>
          </div>
          {canViewSchedules ? (
            <>
              <span className="mx-xs text-border">|</span>
              <div className="flex items-center gap-xs">
                <span className="inline-block h-3 w-3 rounded-sm border border-primary/30 bg-primary-tint/60" />
                <span className="font-caption text-caption text-text-primary">On shift</span>
              </div>
              <div className="flex items-center gap-xs">
                <span className="inline-block h-3 w-3 rounded-sm border border-border bg-surface-subtle" />
                <span className="font-caption text-caption text-text-primary">Time off / Off shift</span>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {appointmentsQuery.isError ? (
        <div
          role="alert"
          className="flex items-center gap-sm rounded border border-alert-danger-border bg-alert-danger-bg px-lg py-md font-body text-body-md text-alert-danger-text"
        >
          <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{getPlainErrorMessage(appointmentsQuery.error, "Could not load appointments.")}</span>
        </div>
      ) : null}

      {/* WEEK VIEW */}
      {view === "week" ? (
        <div className="overflow-x-auto rounded border border-border bg-surface">
          <table className="w-full min-w-[900px] table-fixed border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-subtle">
                <th
                  scope="col"
                  className="w-20 border-r border-border px-md py-md text-left font-label text-label-sm text-text-secondary"
                >
                  Time
                </th>
                {weekDays.map((day, idx) => (
                  <th
                    key={day.iso}
                    scope="col"
                    className={cn(
                      "px-md py-md text-left font-label text-label-sm",
                      idx < 5 && "border-r border-border",
                      day.isToday
                        ? "bg-primary-tint text-primary-tint-text"
                        : "text-text-secondary"
                    )}
                  >
                    {day.label}
                    {day.isToday ? " (Today)" : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {calendarRows.map((hour) => {
                if (hour === "lunch") {
                  return (
                    <tr
                      key="lunch"
                      aria-label="Lunch break"
                      className="select-none bg-surface-subtle align-top"
                    >
                      <td className="border-r border-border px-md py-sm font-caption text-caption tabular-nums text-text-secondary">
                        {lunchBreak.start}
                      </td>
                      <td
                        colSpan={6}
                        className="px-md py-sm text-center font-label text-label-sm text-text-secondary"
                      >
                        Lunch break ({lunchBreak.start} – {lunchBreak.end})
                      </td>
                    </tr>
                  );
                }

                const hourStr = `${String(hour).padStart(2, "0")}:00`;
                return (
                  <tr key={hour} className="align-top">
                    <td className="border-r border-border px-md py-md font-caption text-caption tabular-nums text-text-secondary">
                      {hourStr}
                    </td>
                    {weekDays.map((day, idx) => {
                      const cellAppts = appointments.filter((a) => {
                        if (a.starts_at.slice(0, 10) !== day.iso) return false;
                        const apptHour = Number(formatTime(a.starts_at).slice(0, 2));
                        return apptHour === hour;
                      });
                      const statuses = overlayDentists.map((od) =>
                        hourIntervalStatus(od.days[day.iso], hour)
                      );
                      const hasAnyOnShift = statuses.includes("on_shift");
                      const allTimeOff =
                        statuses.length > 0 && statuses.every((s) => s === "time_off");
                      const singleDentistTimeOff =
                        dentistFilter !== "all" && statuses.length === 1 && statuses[0] === "time_off";
                      const singleDentistOff =
                        dentistFilter !== "all" && statuses.length === 1 && statuses[0] === "off_shift";
                      const isPastCell = isCalendarHourPast(day.iso, hour, pastGraceMinutes);
                      const canClickCell = canCreate && (!isPastCell || isAdmin);

                      return (
                        <td
                          key={day.iso}
                          onClick={(e) => {
                            if (e.target !== e.currentTarget || !canClickCell) return;
                            setQuickCreateSlot({
                              date: day.iso,
                              startTime: hourStr,
                              dentistId: dentistFilter !== "all" ? Number(dentistFilter) : undefined,
                              isPastOverride: isPastCell && isAdmin,
                            });
                          }}
                          title={
                            isPastCell
                              ? isAdmin
                                ? "Past time slot (Admin override available)"
                                : "This time has already passed"
                              : canCreate
                                ? `Click to book at ${hourStr}`
                                : undefined
                          }
                          className={cn(
                            "p-xs",
                            idx < 5 && "border-r border-border",
                            isPastCell
                              ? cn("bg-surface-subtle/80 text-text-muted", isAdmin ? "cursor-pointer" : "cursor-not-allowed")
                              : allTimeOff || singleDentistTimeOff
                                ? "bg-surface-subtle"
                                : singleDentistOff
                                  ? "bg-surface-subtle/50"
                                  : hasAnyOnShift
                                    ? cn("bg-primary-tint/20", canCreate && "cursor-pointer hover:bg-primary-tint/35")
                                    : cn(day.isToday && "bg-primary-tint/30", canCreate && "cursor-pointer hover:bg-surface-subtle/40")
                          )}
                        >
                          {cellAppts.length === 0 && (allTimeOff || singleDentistTimeOff) ? (
                            <span className="block px-xs py-0.5 font-caption text-caption text-text-muted">
                              Time off
                            </span>
                          ) : null}
                          <div className="flex flex-col gap-xs">
                            {cellAppts.map((appt) => (
                              <button
                                key={appt.id}
                                type="button"
                                onClick={() => setSelectedAppointment(appt)}
                                className={cn(
                                  "w-full rounded border p-sm text-left transition-opacity duration-state-change hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                                  calendarCardClass(appt.status)
                                )}
                              >
                                <p className="font-label text-label-sm tabular-nums">
                                  {formatTime(appt.starts_at)}
                                </p>
                                <p className="truncate font-body text-body-medium">
                                  {appt.patient_name}
                                </p>
                                <p className="truncate font-caption text-caption">
                                  {appt.reason}
                                </p>
                              </button>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* DAY VIEW */}
      {view === "day" ? (
        <div className="overflow-x-auto rounded border border-border bg-surface">
          <table className="w-full min-w-[680px] table-fixed border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-subtle">
                <th
                  scope="col"
                  className="w-20 border-r border-border px-md py-md text-left font-label text-label-sm text-text-secondary"
                >
                  Time
                </th>
                {(dentistFilter === "all"
                  ? dentists
                  : dentists.filter((d) => String(d.id) === dentistFilter)
                ).map((dentist, idx, arr) => (
                  <th
                    key={dentist.id}
                    scope="col"
                    className={cn(
                      "px-md py-md text-left font-label text-label-sm text-text-primary",
                      idx < arr.length - 1 && "border-r border-border"
                    )}
                  >
                    {dentist.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {calendarRows.map((hour) => {
                const visibleDentists =
                  dentistFilter === "all"
                    ? dentists
                    : dentists.filter((d) => String(d.id) === dentistFilter);
                if (hour === "lunch") {
                  return (
                    <tr
                      key="lunch"
                      aria-label="Lunch break"
                      className="select-none bg-surface-subtle align-top"
                    >
                      <td className="border-r border-border px-md py-sm font-caption text-caption tabular-nums text-text-secondary">
                        {lunchBreak.start}
                      </td>
                      <td
                        colSpan={Math.max(1, visibleDentists.length)}
                        className="px-md py-sm text-center font-label text-label-sm text-text-secondary"
                      >
                        Lunch break ({lunchBreak.start} – {lunchBreak.end})
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={hour} className="align-top">
                    <td className="border-r border-border px-md py-md font-caption text-caption tabular-nums text-text-secondary">
                      {String(hour).padStart(2, "0")}:00
                    </td>
                    {visibleDentists.map((dentist, idx) => {
                      const cellAppts = appointments.filter(
                        (a) =>
                          a.dentist_id === dentist.id &&
                          Number(formatTime(a.starts_at).slice(0, 2)) === hour
                      );
                      const od = overlayDentists.find((d) => d.dentist_id === dentist.id);
                      const cellStatus = od ? hourIntervalStatus(od.days[anchorDate], hour) : null;
                      const hourStr = `${String(hour).padStart(2, "0")}:00`;
                      const isPastCell = isCalendarHourPast(anchorDate, hour, pastGraceMinutes);
                      const canClickCell = canCreate && (!isPastCell || isAdmin);
                      return (
                        <td
                          key={dentist.id}
                          onClick={(e) => {
                            if (e.target !== e.currentTarget || !canClickCell) return;
                            setQuickCreateSlot({
                              date: anchorDate,
                              startTime: hourStr,
                              dentistId: dentist.id,
                              isPastOverride: isPastCell && isAdmin,
                            });
                          }}
                          title={
                            isPastCell
                              ? isAdmin
                                ? "Past time slot (Admin override available)"
                                : "This time has already passed"
                              : canCreate
                                ? `Click to book with ${dentist.name} at ${hourStr}`
                                : undefined
                          }
                          className={cn(
                            "p-xs",
                            idx < visibleDentists.length - 1 && "border-r border-border",
                            isPastCell
                              ? cn("bg-surface-subtle/80 text-text-muted", isAdmin ? "cursor-pointer" : "cursor-not-allowed")
                              : cellStatus === "time_off"
                                ? "bg-surface-subtle"
                                : cellStatus === "off_shift"
                                  ? "bg-surface-subtle/50"
                                  : cellStatus === "on_shift"
                                    ? cn("bg-primary-tint/20", canCreate && "cursor-pointer hover:bg-primary-tint/35")
                                    : canCreate
                                      ? "cursor-pointer hover:bg-surface-subtle/40"
                                      : undefined
                          )}
                        >
                          {cellAppts.length === 0 && cellStatus === "time_off" ? (
                            <span className="block px-xs py-0.5 font-caption text-caption text-text-muted">
                              Time off
                            </span>
                          ) : null}
                          <div className="flex flex-col gap-xs">
                            {cellAppts.map((appt) => (
                              <button
                                key={appt.id}
                                type="button"
                                onClick={() => setSelectedAppointment(appt)}
                                className={cn(
                                  "w-full rounded border p-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                                  calendarCardClass(appt.status)
                                )}
                              >
                                <div className="flex items-center justify-between gap-xs">
                                  <span className="font-label text-label-sm tabular-nums">
                                    {formatTime(appt.starts_at)} – {formatTime(appt.ends_at)}
                                  </span>
                                  <span className="font-caption text-caption">
                                    {APPOINTMENT_STATUS_LABELS[appt.status]}
                                  </span>
                                </div>
                                <p className="font-body text-body-medium">{appt.patient_name}</p>
                                <p className="font-caption text-caption">{appt.reason}</p>
                              </button>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* LIST VIEW */}
      {view === "list" ? (
        <DataTable
          columns={listColumns}
          data={appointments}
          rowKey={(r) => r.id}
          dense
          emptyTitle="No appointments found"
          emptyDescription="Try changing the date range, dentist, or status filter, or book a new appointment."
          emptyAction={
            canCreate ? (
              <Button variant="primary" asChild>
                <Link to={bookingPath}>
                  <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Book appointment</span>
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {/* DENTIST'S TODAY'S QUEUE VIEW */}
      {view === "queue" ? (
        <section className="flex flex-col gap-md">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-section-title text-text-primary">
              Today&apos;s patient queue
            </h2>
            <span className="font-body text-body-md text-text-secondary">
              {formatClinicDayLabel(CLINIC_TODAY)} · {queueItems.length} patient{queueItems.length === 1 ? "" : "s"}
            </span>
          </div>

          {queueItems.length === 0 ? (
            <EmptyState
              title="No patients in today's queue"
              description="There are no active appointments scheduled for today under the selected dentist."
            />
          ) : (
            <div className="flex flex-col gap-sm">
              {queueItems.map((appt, idx) => {
                const canEdit = canModifyAppt(appt);
                return (
                  <article
                    key={appt.id}
                    className="flex flex-col justify-between gap-md rounded border border-border bg-surface p-lg sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-lg min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-border bg-surface-subtle font-body text-body-semibold tabular-nums text-text-primary">
                        #{idx + 1}
                      </div>
                      <div className="flex min-w-0 flex-col gap-xs">
                        <div className="flex flex-wrap items-center gap-sm">
                          <span className="font-body text-body-semibold tabular-nums text-text-primary">
                            {formatTime(appt.starts_at)}
                          </span>
                          <Link
                            to={`/patients/${appt.patient_id}`}
                            className="font-body text-body-semibold text-primary hover:underline"
                          >
                            {appt.patient_name}
                          </Link>
                          <span className="font-caption text-caption tabular-nums text-text-secondary">
                            {appt.patient_number}
                          </span>
                          <Badge variant={appointmentStatusVariant(appt.status)}>
                            {APPOINTMENT_STATUS_LABELS[appt.status]}
                          </Badge>
                        </div>
                        <p className="font-body text-body-md text-text-primary">{appt.reason}</p>
                        <p className="font-caption text-caption text-text-secondary">
                          {appt.dentist_name}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-xs shrink-0">
                      {canEdit && (appt.status === "scheduled" || appt.status === "confirmed") ? (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={quickStatusMutation.isPending}
                          onClick={() =>
                            quickStatusMutation.mutate({ id: appt.id, status: "checked_in" })
                          }
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>Check in</span>
                        </Button>
                      ) : null}

                      {canEdit && appt.status === "checked_in" ? (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={quickStatusMutation.isPending}
                          onClick={() =>
                            quickStatusMutation.mutate({ id: appt.id, status: "in_progress" })
                          }
                        >
                          <Play className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>Start visit</span>
                        </Button>
                      ) : null}

                      {canEdit && appt.status === "in_progress" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={quickStatusMutation.isPending}
                          onClick={() =>
                            quickStatusMutation.mutate({ id: appt.id, status: "completed" })
                          }
                        >
                          <CheckCircle2
                            className="h-3.5 w-3.5 text-status-paid-text"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>Complete</span>
                        </Button>
                      ) : null}

                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setSelectedAppointment(appt)}
                      >
                        Details
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* SCHEDULES TAB */}
      {view === "schedules" && canViewSchedules ? (
        <SchedulesTab
          onRescheduleAppointment={async (apptId) => {
            try {
              const res = await appointmentsApi.list({ per_page: 200 });
              const found = res.data.find((a) => a.id === apptId);
              if (found) {
                setEditingAppointment(found);
              } else {
                updateCalendarParam("view", "list");
              }
            } catch {
              updateCalendarParam("view", "list");
            }
          }}
        />
      ) : null}

      {/* Modals */}
      <AppointmentFormModal
        open={Boolean(editingAppointment) || Boolean(quickCreateSlot)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingAppointment(null);
            setQuickCreateSlot(null);
          }
        }}
        appointment={editingAppointment}
        defaultDate={quickCreateSlot?.date}
        defaultStartTime={quickCreateSlot?.startTime}
        defaultDentistId={quickCreateSlot?.dentistId}
        initialOverride={Boolean(quickCreateSlot?.isPastOverride)}
      />

      <AppointmentDetailModal
        appointment={selectedAppointment}
        onClose={() => setSelectedAppointment(null)}
        onReschedule={setEditingAppointment}
      />
    </div>
  );
}
