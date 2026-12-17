import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Copy,
  Pencil,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import {
  schedulesApi,
  type AffectedAppointment,
  type DentistScheduleSummary,
  type DentistTimeOffItem,
  type RosterEntryItem,
  type ScheduleMode,
  type ShiftTemplate,
  type TimeOffType,
} from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { combineDateAndTime, getMondayOfWeek, toIsoDate } from "@/lib/appointment-utils";
import { formatDate, formatDateTime, formatTime, getClinicTodayIso } from "@/lib/formatters";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePicker } from "@/components/ui/date-picker";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

const WEEKDAYS = [
  { weekday: 1, label: "Monday", short: "Mon" },
  { weekday: 2, label: "Tuesday", short: "Tue" },
  { weekday: 3, label: "Wednesday", short: "Wed" },
  { weekday: 4, label: "Thursday", short: "Thu" },
  { weekday: 5, label: "Friday", short: "Fri" },
  { weekday: 6, label: "Saturday", short: "Sat" },
  { weekday: 0, label: "Sunday", short: "Sun" },
] as const;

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

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

interface DayShiftRow {
  start_time: string;
  end_time: string;
}

type WeeklyDraft = Record<number, DayShiftRow[]>;

function buildWeeklyDraft(dentist?: DentistScheduleSummary): WeeklyDraft {
  const draft: WeeklyDraft = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  if (!dentist) return draft;
  for (const s of dentist.weekly_shifts) {
    draft[s.weekday] = [...(draft[s.weekday] ?? []), { start_time: s.start_time, end_time: s.end_time }];
  }
  return draft;
}

function timeOffTypeLabel(type: TimeOffType): string {
  if (type === "sick") return "Sick leave";
  if (type === "leave") return "Leave";
  return "Other";
}

function extractClinicDateAndTime(iso: string): { date: string; time: string } {
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (match) {
    return { date: match[1], time: match[2] };
  }
  const d = new Date(iso);
  return {
    date: toIsoDate(d),
    time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`,
  };
}

interface SchedulesTabProps {
  onRescheduleAppointment?: (appointmentId: number) => void;
}

export function SchedulesTab({ onRescheduleAppointment }: SchedulesTabProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const canEditWeekly = can(user?.role, "schedules.edit_weekly");
  const canEditRoster = can(user?.role, "schedules.edit_roster");
  const canEditTimeOff = can(user?.role, "schedules.edit_time_off");

  const [affectedWarning, setAffectedWarning] = React.useState<AffectedAppointment[]>([]);

  // Queries
  const dentistsQuery = useQuery({
    queryKey: ["schedules", "dentists"],
    queryFn: () => schedulesApi.listDentists(),
  });

  const templatesQuery = useQuery({
    queryKey: ["shift-templates"],
    queryFn: () => schedulesApi.listShiftTemplates(),
  });

  const dentists = dentistsQuery.data?.data ?? [];
  const templates = templatesQuery.data?.data ?? [];

  // 1. Weekly Pattern state
  const [selectedDentistId, setSelectedDentistId] = React.useState<number | null>(null);
  const selectedDentist = React.useMemo(
    () => dentists.find((d) => d.id === selectedDentistId) ?? dentists[0] ?? null,
    [dentists, selectedDentistId]
  );

  React.useEffect(() => {
    if (!selectedDentistId && dentists.length > 0) {
      setSelectedDentistId(dentists[0].id);
    }
  }, [dentists, selectedDentistId]);

  const [weeklyDraft, setWeeklyDraft] = React.useState<WeeklyDraft>({
    0: [],
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
    6: [],
  });
  const [copySourceDay, setCopySourceDay] = React.useState<number | null>(null);
  const [copyTargets, setCopyTargets] = React.useState<number[]>([]);

  React.useEffect(() => {
    if (selectedDentist) {
      setWeeklyDraft(buildWeeklyDraft(selectedDentist));
      setCopySourceDay(null);
      setCopyTargets([]);
    }
  }, [selectedDentist]);

  const updateWeeklyMutation = useMutation({
    mutationFn: (payload: { dentistId: number; shifts: { weekday: number; start_time: string; end_time: string }[] }) =>
      schedulesApi.updateWeekly(payload.dentistId, { shifts: payload.shifts }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      setAffectedWarning(res.affected_appointments ?? []);
      toast({
        variant: "success",
        title: "Weekly schedule saved",
        description:
          (res.affected_appointments?.length ?? 0) > 0
            ? `${res.affected_appointments.length} existing appointment(s) fall outside the updated shifts.`
            : `Updated weekly shifts for ${res.data.name}.`,
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not save weekly schedule",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const updateModeMutation = useMutation({
    mutationFn: ({ dentistId, mode }: { dentistId: number; mode: ScheduleMode }) =>
      schedulesApi.updateMode(dentistId, mode),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      setAffectedWarning(res.affected_appointments ?? []);
      toast({
        variant: "success",
        title: "Schedule mode updated",
        description: `${res.data.name} is now in ${res.data.schedule_mode === "roster" ? "Roster" : "Weekly"} mode.`,
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not update schedule mode",
        description: getPlainErrorMessage(err),
      });
    },
  });

  // 2. Roster Grid state
  const [rosterAnchor, setRosterAnchor] = React.useState<string>(getClinicTodayIso());
  const rosterDays = React.useMemo(() => {
    const mon = getMondayOfWeek(rosterAnchor);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      return {
        iso: toIsoDate(d),
        label: `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`,
      };
    });
  }, [rosterAnchor]);

  const rosterQuery = useQuery({
    queryKey: ["schedules", "roster", rosterDays[0].iso, rosterDays[6].iso],
    queryFn: () => schedulesApi.listRoster(rosterDays[0].iso, rosterDays[6].iso),
  });

  const rosterMap = React.useMemo(() => {
    const map = new Map<string, RosterEntryItem>();
    for (const entry of rosterQuery.data?.data ?? []) {
      map.set(`${entry.user_id}:${entry.date}`, entry);
    }
    return map;
  }, [rosterQuery.data]);

  const [customCell, setCustomCell] = React.useState<{
    userId: number;
    date: string;
    start: string;
    end: string;
  } | null>(null);

  const upsertRosterMutation = useMutation({
    mutationFn: schedulesApi.upsertRoster,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      setCustomCell(null);
      if ((res.affected_appointments?.length ?? 0) > 0) {
        setAffectedWarning(res.affected_appointments);
      }
      toast({ variant: "success", title: "Roster updated" });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not update roster",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const copyPrevWeekMutation = useMutation({
    mutationFn: (weekStart: string) => schedulesApi.copyPreviousWeek(weekStart),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      setAffectedWarning(res.affected_appointments ?? []);
      toast({
        variant: "success",
        title: "Previous week copied",
        description: `Applied ${res.data.length} roster entries to this week.`,
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not copy previous week",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const shiftRosterWeek = (days: number) => {
    const d = new Date(`${rosterAnchor}T12:00:00+03:00`);
    d.setDate(d.getDate() + days);
    setRosterAnchor(toIsoDate(d));
  };

  // 3. Time Off state
  const timeOffQuery = useQuery({
    queryKey: ["schedules", "time-off"],
    queryFn: () => schedulesApi.listTimeOff(),
  });

  const [editingTimeOffId, setEditingTimeOffId] = React.useState<number | null>(null);
  const [timeOffDentistId, setTimeOffDentistId] = React.useState<string>("");
  const [timeOffStartDate, setTimeOffStartDate] = React.useState<string>(getClinicTodayIso());
  const [timeOffStartTime, setTimeOffStartTime] = React.useState<string>("08:00");
  const [timeOffEndDate, setTimeOffEndDate] = React.useState<string>(getClinicTodayIso());
  const [timeOffEndTime, setTimeOffEndTime] = React.useState<string>("17:00");
  const [timeOffType, setTimeOffType] = React.useState<TimeOffType>("leave");
  const [timeOffNote, setTimeOffNote] = React.useState<string>("");

  const resetTimeOffForm = React.useCallback(() => {
    setEditingTimeOffId(null);
    setTimeOffStartDate(getClinicTodayIso());
    setTimeOffStartTime("08:00");
    setTimeOffEndDate(getClinicTodayIso());
    setTimeOffEndTime("17:00");
    setTimeOffType("leave");
    setTimeOffNote("");
  }, []);

  const startEditTimeOff = (item: DentistTimeOffItem) => {
    const start = extractClinicDateAndTime(item.starts_at);
    const end = extractClinicDateAndTime(item.ends_at);
    setEditingTimeOffId(item.id);
    setTimeOffDentistId(String(item.user_id));
    setTimeOffStartDate(start.date);
    setTimeOffStartTime(start.time);
    setTimeOffEndDate(end.date);
    setTimeOffEndTime(end.time);
    setTimeOffType(item.type);
    setTimeOffNote(item.note ?? "");
  };

  React.useEffect(() => {
    if (!timeOffDentistId && dentists.length > 0) {
      setTimeOffDentistId(String(dentists[0].id));
    }
  }, [dentists, timeOffDentistId]);

  const createTimeOffMutation = useMutation({
    mutationFn: schedulesApi.createTimeOff,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      setTimeOffNote("");
      setAffectedWarning(res.affected_appointments ?? []);
      toast({
        variant: "success",
        title: "Time off added",
        description:
          (res.affected_appointments?.length ?? 0) > 0
            ? `${res.affected_appointments.length} existing appointment(s) overlap this time off.`
            : `Recorded ${timeOffTypeLabel(res.data.type).toLowerCase()} for ${res.data.dentist_name}.`,
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not add time off",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const updateTimeOffMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Parameters<typeof schedulesApi.updateTimeOff>[1] }) =>
      schedulesApi.updateTimeOff(id, payload),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      resetTimeOffForm();
      setAffectedWarning(res.affected_appointments ?? []);
      toast({
        variant: "success",
        title: "Time off updated",
        description:
          (res.affected_appointments?.length ?? 0) > 0
            ? `${res.affected_appointments.length} existing appointment(s) overlap this time off.`
            : `Updated ${timeOffTypeLabel(res.data.type).toLowerCase()} for ${res.data.dentist_name}.`,
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not update time off",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const deleteTimeOffMutation = useMutation({
    mutationFn: (id: number) => schedulesApi.deleteTimeOff(id),
    onSuccess: (_res, id) => {
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      if (editingTimeOffId === id) {
        resetTimeOffForm();
      }
      toast({ variant: "success", title: "Time off removed" });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not remove time off",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const handleAddShift = (weekday: number) => {
    setWeeklyDraft((prev) => {
      const existing = prev[weekday] ?? [];
      const nextSlot: DayShiftRow =
        existing.length === 0
          ? { start_time: "08:00", end_time: "17:00" }
          : { start_time: "14:00", end_time: "17:00" };
      return { ...prev, [weekday]: [...existing, nextSlot] };
    });
  };

  const handleUpdateShift = (weekday: number, index: number, field: "start_time" | "end_time", value: string) => {
    setWeeklyDraft((prev) => ({
      ...prev,
      [weekday]: (prev[weekday] ?? []).map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    }));
  };

  const handleRemoveShift = (weekday: number, index: number) => {
    setWeeklyDraft((prev) => ({
      ...prev,
      [weekday]: (prev[weekday] ?? []).filter((_, i) => i !== index),
    }));
  };

  const handleApplyCopyDay = () => {
    if (copySourceDay === null || copyTargets.length === 0) return;
    const sourceRows = weeklyDraft[copySourceDay] ?? [];
    setWeeklyDraft((prev) => {
      const next = { ...prev };
      for (const target of copyTargets) {
        next[target] = sourceRows.map((r) => ({ ...r }));
      }
      return next;
    });
    setCopySourceDay(null);
    setCopyTargets([]);
    toast({ variant: "success", title: "Copied shifts to selected days (click Save to apply)" });
  };

  const handleSaveWeekly = () => {
    if (!selectedDentist) return;
    const shifts: { weekday: number; start_time: string; end_time: string }[] = [];
    for (const day of WEEKDAYS) {
      for (const row of weeklyDraft[day.weekday] ?? []) {
        shifts.push({ weekday: day.weekday, start_time: row.start_time, end_time: row.end_time });
      }
    }
    updateWeeklyMutation.mutate({ dentistId: selectedDentist.id, shifts });
  };

  const handleRosterSelect = (dentistId: number, date: string, value: string) => {
    if (value === "off") {
      upsertRosterMutation.mutate({ user_id: dentistId, date, mode: "off" });
      return;
    }
    if (value === "full_day") {
      upsertRosterMutation.mutate({ user_id: dentistId, date, mode: "full_day" });
      return;
    }
    if (value === "custom") {
      const current = rosterMap.get(`${dentistId}:${date}`);
      setCustomCell({
        userId: dentistId,
        date,
        start: current?.custom_start_time ?? "09:00",
        end: current?.custom_end_time ?? "15:00",
      });
      return;
    }
    if (value.startsWith("template:")) {
      const templateId = Number(value.replace("template:", ""));
      upsertRosterMutation.mutate({
        user_id: dentistId,
        date,
        mode: "template",
        shift_template_id: templateId,
      });
    }
  };

  const getRosterCellValue = (entry?: RosterEntryItem): string => {
    if (!entry || entry.mode === "off") return "off";
    if (entry.mode === "full_day") return "full_day";
    if (entry.mode === "custom") return "custom";
    if (entry.mode === "template" && entry.shift_template_id) return `template:${entry.shift_template_id}`;
    return "off";
  };

  const handleSubmitTimeOff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!timeOffDentistId) return;
    const payload = {
      user_id: Number(timeOffDentistId),
      starts_at: combineDateAndTime(timeOffStartDate, timeOffStartTime),
      ends_at: combineDateAndTime(timeOffEndDate, timeOffEndTime),
      type: timeOffType,
      note: timeOffNote.trim() || null,
    };
    if (editingTimeOffId !== null) {
      updateTimeOffMutation.mutate({ id: editingTimeOffId, payload });
    } else {
      createTimeOffMutation.mutate(payload);
    }
  };

  const timeOffList = timeOffQuery.data?.data ?? [];

  return (
    <div className="flex flex-col gap-xl">
      {/* Warning banner for existing future appointments affected by a schedule/time-off change */}
      {affectedWarning.length > 0 ? (
        <div
          role="alert"
          className="flex flex-col gap-md rounded border border-status-pending-border bg-status-pending-bg p-lg text-status-pending-text"
        >
          <div className="flex items-start justify-between gap-md">
            <div className="flex items-start gap-sm">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <div>
                <p className="font-title text-card-title text-text-primary">
                  {affectedWarning.length} existing appointment{affectedWarning.length === 1 ? "" : "s"} now fall outside the dentist&apos;s hours
                </p>
                <p className="font-body text-body-md text-text-secondary">
                  These appointments were not cancelled automatically. Review and reschedule them as needed.
                </p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setAffectedWarning([])}>
              Dismiss
            </Button>
          </div>
          <ul className="flex flex-col gap-xs">
            {affectedWarning.map((appt) => (
              <li
                key={appt.id}
                className="flex flex-wrap items-center justify-between gap-sm rounded border border-border bg-surface px-md py-sm text-text-primary"
              >
                <div className="flex flex-col">
                  <span className="font-body text-body-medium">
                    {appt.patient_name} · {formatDate(appt.starts_at)} {formatTime(appt.starts_at)}–{formatTime(appt.ends_at)}
                  </span>
                  <span className="font-caption text-caption text-text-secondary">
                    {appt.reason} — {appt.conflict_message}
                  </span>
                </div>
                {onRescheduleAppointment ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onRescheduleAppointment(appt.id)}
                  >
                    Reschedule
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* SECTION 1: WEEKLY PATTERN */}
      <Card>
        <CardHeader className="flex flex-col gap-md sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Weekly pattern</CardTitle>
            <p className="mt-xs font-body text-body-md text-text-secondary">
              Set a dentist&apos;s repeating weekly shifts or switch them to per-date roster mode.
            </p>
          </div>
          {selectedDentist ? (
            <div className="flex flex-wrap items-center gap-md">
              <div className="w-56">
                <Select
                  value={String(selectedDentist.id)}
                  onValueChange={(v) => setSelectedDentistId(Number(v))}
                >
                  <SelectTrigger aria-label="Choose dentist">
                    <SelectValue placeholder="Choose dentist" />
                  </SelectTrigger>
                  <SelectContent>
                    {dentists.map((d) => (
                      <SelectItem key={d.id} value={String(d.id)}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div
                role="group"
                aria-label="Schedule mode"
                className="inline-flex items-center overflow-hidden rounded border border-border bg-surface"
              >
                {(
                  [
                    { id: "weekly", label: "Weekly" },
                    { id: "roster", label: "Roster" },
                  ] as const
                ).map((modeOpt, idx) => {
                  const active = selectedDentist.schedule_mode === modeOpt.id;
                  return (
                    <button
                      key={modeOpt.id}
                      type="button"
                      disabled={!canEditWeekly || updateModeMutation.isPending}
                      onClick={() => {
                        if (!active) {
                          updateModeMutation.mutate({
                            dentistId: selectedDentist.id,
                            mode: modeOpt.id,
                          });
                        }
                      }}
                      className={cn(
                        "h-10 px-md font-label text-label-sm transition-colors",
                        idx > 0 && "border-l border-border",
                        active
                          ? "bg-primary-tint text-primary-tint-text"
                          : "bg-surface text-text-secondary hover:bg-surface-subtle",
                        !canEditWeekly && "cursor-default opacity-80"
                      )}
                    >
                      {modeOpt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </CardHeader>

        <CardContent className="flex flex-col gap-md">
          {selectedDentist?.schedule_mode === "roster" ? (
            <div className="rounded border border-border bg-surface-subtle px-md py-sm font-body text-body-md text-text-secondary">
              {selectedDentist.name} is currently in <strong>Roster mode</strong>. Their shifts come from the
              Roster grid below. You can still view or edit their fallback weekly pattern here.
            </div>
          ) : null}

          <div className="divide-y divide-border rounded border border-border">
            {WEEKDAYS.map((day) => {
              const rows = weeklyDraft[day.weekday] ?? [];
              const isCopySource = copySourceDay === day.weekday;
              return (
                <div key={day.weekday} className="flex flex-col gap-sm p-md">
                  <div className="flex flex-col gap-sm md:flex-row md:items-start md:justify-between">
                    <div className="w-32 shrink-0 pt-xs font-body text-body-medium text-text-primary">
                      {day.label}
                    </div>

                    <div className="flex flex-1 flex-col gap-xs">
                      {rows.length === 0 ? (
                        <span className="pt-xs font-body text-body-md text-text-muted">Off</span>
                      ) : (
                        rows.map((row, idx) => (
                          <div key={idx} className="flex flex-wrap items-center gap-sm">
                            <Input
                              type="time"
                              aria-label={`${day.label} shift ${idx + 1} start`}
                              value={row.start_time}
                              disabled={!canEditWeekly}
                              onChange={(e) => handleUpdateShift(day.weekday, idx, "start_time", e.target.value)}
                              className="w-36 tabular-nums"
                            />
                            <span className="font-body text-body-md text-text-secondary">to</span>
                            <Input
                              type="time"
                              aria-label={`${day.label} shift ${idx + 1} end`}
                              value={row.end_time}
                              disabled={!canEditWeekly}
                              onChange={(e) => handleUpdateShift(day.weekday, idx, "end_time", e.target.value)}
                              className="w-36 tabular-nums"
                            />
                            {canEditWeekly ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Remove ${day.label} shift ${idx + 1}`}
                                onClick={() => handleRemoveShift(day.weekday, idx)}
                              >
                                <Trash2 className="h-4 w-4 text-text-secondary" strokeWidth={1.75} />
                              </Button>
                            ) : null}
                          </div>
                        ))
                      )}
                    </div>

                    {canEditWeekly ? (
                      <div className="flex flex-wrap items-center gap-xs shrink-0">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => handleAddShift(day.weekday)}
                        >
                          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>Add shift</span>
                        </Button>
                        {rows.length > 0 ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              if (isCopySource) {
                                setCopySourceDay(null);
                                setCopyTargets([]);
                              } else {
                                setCopySourceDay(day.weekday);
                                setCopyTargets([]);
                              }
                            }}
                          >
                            <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Copy to other days</span>
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {isCopySource && canEditWeekly ? (
                    <div className="mt-xs flex flex-wrap items-center gap-md rounded border border-border bg-surface-subtle p-sm">
                      <span className="font-caption text-caption text-text-secondary">
                        Copy {day.label}&apos;s shifts to:
                      </span>
                      {WEEKDAYS.filter((d) => d.weekday !== day.weekday).map((target) => {
                        const checked = copyTargets.includes(target.weekday);
                        return (
                          <label
                            key={target.weekday}
                            className="inline-flex cursor-pointer items-center gap-xs font-body text-body-md text-text-primary"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setCopyTargets((prev) =>
                                  e.target.checked
                                    ? [...prev, target.weekday]
                                    : prev.filter((w) => w !== target.weekday)
                                )
                              }
                            />
                            <span>{target.short}</span>
                          </label>
                        );
                      })}
                      <div className="ml-auto flex items-center gap-xs">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={copyTargets.length === 0}
                          onClick={handleApplyCopyDay}
                        >
                          Apply
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setCopySourceDay(null);
                            setCopyTargets([]);
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          {canEditWeekly && selectedDentist ? (
            <div className="flex justify-end pt-sm">
              <Button
                type="button"
                variant="primary"
                disabled={updateWeeklyMutation.isPending}
                onClick={handleSaveWeekly}
              >
                <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{updateWeeklyMutation.isPending ? "Saving..." : "Save weekly pattern"}</span>
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* SECTION 2: ROSTER GRID */}
      <Card>
        <CardHeader className="flex flex-col gap-md sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Roster grid</CardTitle>
            <p className="mt-xs font-body text-body-md text-text-secondary">
              Assign shifts per date for dentists in roster mode. No entry means off.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-sm">
            <div className="inline-flex items-center overflow-hidden rounded border border-border bg-surface">
              <button
                type="button"
                aria-label="Previous roster week"
                onClick={() => shiftRosterWeek(-7)}
                className="inline-flex h-10 w-10 items-center justify-center border-r border-border text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => setRosterAnchor(getClinicTodayIso())}
                className="inline-flex h-10 items-center justify-center border-r border-border px-md font-label text-label-sm text-text-primary hover:bg-surface-subtle"
              >
                This week
              </button>
              <button
                type="button"
                aria-label="Next roster week"
                onClick={() => shiftRosterWeek(7)}
                className="inline-flex h-10 w-10 items-center justify-center text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            {canEditRoster ? (
              <Button
                type="button"
                variant="secondary"
                disabled={copyPrevWeekMutation.isPending}
                onClick={() => copyPrevWeekMutation.mutate(rosterDays[0].iso)}
              >
                <Copy className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{copyPrevWeekMutation.isPending ? "Copying..." : "Copy last week"}</span>
              </Button>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-md">
          <div className="overflow-x-auto rounded border border-border">
            <table className="w-full min-w-[920px] border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-surface-subtle">
                  <th className="w-48 border-r border-border px-md py-md font-label text-label-sm text-text-secondary">
                    Dentist
                  </th>
                  {rosterDays.map((day, idx) => (
                    <th
                      key={day.iso}
                      className={cn(
                        "px-sm py-md font-label text-label-sm text-text-secondary",
                        idx < 6 && "border-r border-border"
                      )}
                    >
                      {day.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {dentists.map((dentist) => {
                  const isRoster = dentist.schedule_mode === "roster";
                  return (
                    <tr key={dentist.id}>
                      <td className="border-r border-border px-md py-md align-middle">
                        <div className="flex flex-col gap-xs">
                          <span className="font-body text-body-medium text-text-primary">
                            {dentist.name}
                          </span>
                          <Badge variant={isRoster ? "scheduled" : "neutral"} className="w-fit">
                            {isRoster ? "Roster" : "Weekly"}
                          </Badge>
                        </div>
                      </td>
                      {rosterDays.map((day, idx) => {
                        if (!isRoster) {
                          return (
                            <td
                              key={day.iso}
                              className={cn(
                                "bg-surface-subtle/40 px-sm py-md font-caption text-caption text-text-muted",
                                idx < 6 && "border-r border-border"
                              )}
                            >
                              Weekly pattern
                            </td>
                          );
                        }

                        const entry = rosterMap.get(`${dentist.id}:${day.iso}`);
                        const val = getRosterCellValue(entry);
                        const isEditingCustom =
                          customCell?.userId === dentist.id && customCell?.date === day.iso;

                        return (
                          <td
                            key={day.iso}
                            className={cn("p-xs align-top", idx < 6 && "border-r border-border")}
                          >
                            <Select
                              value={val}
                              disabled={!canEditRoster || upsertRosterMutation.isPending}
                              onValueChange={(nextVal) => handleRosterSelect(dentist.id, day.iso, nextVal)}
                            >
                              <SelectTrigger
                                aria-label={`${dentist.name} ${day.label} shift`}
                                className="h-9 text-xs"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="off">Off</SelectItem>
                                {templates.map((t: ShiftTemplate) => (
                                  <SelectItem key={t.id} value={`template:${t.id}`}>
                                    {t.name} ({t.start_time}–{t.end_time})
                                  </SelectItem>
                                ))}
                                <SelectItem value="full_day">Full clinic hours</SelectItem>
                                <SelectItem value="custom">Custom shift</SelectItem>
                              </SelectContent>
                            </Select>

                            {entry?.mode === "custom" && !isEditingCustom ? (
                              <button
                                type="button"
                                disabled={!canEditRoster}
                                onClick={() =>
                                  setCustomCell({
                                    userId: dentist.id,
                                    date: day.iso,
                                    start: entry.custom_start_time ?? "09:00",
                                    end: entry.custom_end_time ?? "15:00",
                                  })
                                }
                                className="mt-xs block font-caption text-caption tabular-nums text-primary hover:underline"
                              >
                                {entry.custom_start_time}–{entry.custom_end_time}
                              </button>
                            ) : null}

                            {isEditingCustom && customCell ? (
                              <div className="mt-xs flex flex-col gap-xs rounded border border-border bg-surface-subtle p-xs">
                                <Input
                                  type="time"
                                  value={customCell.start}
                                  onChange={(e) =>
                                    setCustomCell({ ...customCell, start: e.target.value })
                                  }
                                  className="h-8 text-xs tabular-nums"
                                />
                                <Input
                                  type="time"
                                  value={customCell.end}
                                  onChange={(e) =>
                                    setCustomCell({ ...customCell, end: e.target.value })
                                  }
                                  className="h-8 text-xs tabular-nums"
                                />
                                <div className="flex gap-xs">
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    className="h-7 flex-1 px-xs text-xs"
                                    onClick={() =>
                                      upsertRosterMutation.mutate({
                                        user_id: customCell.userId,
                                        date: customCell.date,
                                        mode: "custom",
                                        custom_start_time: customCell.start,
                                        custom_end_time: customCell.end,
                                      })
                                    }
                                  >
                                    Save
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-xs text-xs"
                                    onClick={() => setCustomCell(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            ) : null}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* SECTION 3: TIME OFF */}
      <div className="grid grid-cols-1 gap-xl xl:grid-cols-3">
        <Card className={cn(canEditTimeOff ? "xl:col-span-2" : "xl:col-span-3")}>
          <CardHeader>
            <CardTitle>Time off</CardTitle>
            <p className="mt-xs font-body text-body-md text-text-secondary">
              Leave, sick days, and partial-day absences override both weekly and roster shifts.
            </p>
          </CardHeader>
          <CardContent>
            {timeOffList.length === 0 ? (
              <div className="flex items-center gap-sm rounded border border-border bg-surface-subtle p-lg font-body text-body-md text-text-secondary">
                <CalendarClock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>No time-off entries recorded.</span>
              </div>
            ) : (
              <div className="divide-y divide-border rounded border border-border">
                {timeOffList.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-md p-md"
                  >
                    <div className="flex flex-col gap-xs">
                      <div className="flex flex-wrap items-center gap-sm">
                        <span className="font-body text-body-medium text-text-primary">
                          {item.dentist_name}
                        </span>
                        <Badge variant={item.type === "sick" ? "overdue" : "pending"}>
                          {timeOffTypeLabel(item.type)}
                        </Badge>
                      </div>
                      <span className="font-caption text-caption tabular-nums text-text-secondary">
                        {formatDateTime(item.starts_at)} – {formatDateTime(item.ends_at)}
                      </span>
                      {item.note ? (
                        <span className="font-body text-body-md text-text-secondary">{item.note}</span>
                      ) : null}
                    </div>
                    {canEditTimeOff ? (
                      <div className="flex items-center gap-xs">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => startEditTimeOff(item)}
                        >
                          <Pencil className="h-4 w-4 text-text-secondary" strokeWidth={1.75} />
                          <span>Edit</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={deleteTimeOffMutation.isPending}
                          onClick={() => deleteTimeOffMutation.mutate(item.id)}
                        >
                          <Trash2 className="h-4 w-4 text-text-secondary" strokeWidth={1.75} />
                          <span>Remove</span>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {canEditTimeOff ? (
          <Card>
            <CardHeader>
              <CardTitle>{editingTimeOffId !== null ? "Edit time off" : "Add time off"}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmitTimeOff} className="flex flex-col gap-md">
                <FormField label="Dentist" htmlFor="to-dentist" required>
                  <Select value={timeOffDentistId} onValueChange={setTimeOffDentistId}>
                    <SelectTrigger id="to-dentist">
                      <SelectValue placeholder="Select dentist" />
                    </SelectTrigger>
                    <SelectContent>
                      {dentists.map((d) => (
                        <SelectItem key={d.id} value={String(d.id)}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>

                <div className="grid grid-cols-2 gap-sm">
                  <FormField label="Start date" htmlFor="to-start-date" required>
                    <DatePicker
                      id="to-start-date"
                      value={timeOffStartDate}
                      onChange={(v) => {
                        setTimeOffStartDate(v);
                        if (v > timeOffEndDate) setTimeOffEndDate(v);
                      }}
                    />
                  </FormField>
                  <FormField label="Start time" htmlFor="to-start-time" required>
                    <Input
                      id="to-start-time"
                      type="time"
                      value={timeOffStartTime}
                      onChange={(e) => setTimeOffStartTime(e.target.value)}
                      className="tabular-nums"
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-2 gap-sm">
                  <FormField label="End date" htmlFor="to-end-date" required>
                    <DatePicker
                      id="to-end-date"
                      value={timeOffEndDate}
                      onChange={setTimeOffEndDate}
                    />
                  </FormField>
                  <FormField label="End time" htmlFor="to-end-time" required>
                    <Input
                      id="to-end-time"
                      type="time"
                      value={timeOffEndTime}
                      onChange={(e) => setTimeOffEndTime(e.target.value)}
                      className="tabular-nums"
                    />
                  </FormField>
                </div>

                <FormField label="Type" htmlFor="to-type" required>
                  <Select value={timeOffType} onValueChange={(v) => setTimeOffType(v as TimeOffType)}>
                    <SelectTrigger id="to-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="leave">Leave</SelectItem>
                      <SelectItem value="sick">Sick leave</SelectItem>
                      <SelectItem value="other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>

                <FormField label="Note" htmlFor="to-note">
                  <Textarea
                    id="to-note"
                    placeholder="Optional note (e.g. Conference, personal leave)"
                    value={timeOffNote}
                    onChange={(e) => setTimeOffNote(e.target.value)}
                  />
                </FormField>

                <div className="flex items-center gap-sm">
                  <Button
                    type="submit"
                    variant="primary"
                    className="flex-1"
                    disabled={
                      createTimeOffMutation.isPending ||
                      updateTimeOffMutation.isPending ||
                      !timeOffDentistId
                    }
                  >
                    {editingTimeOffId !== null ? (
                      <>
                        <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>{updateTimeOffMutation.isPending ? "Saving..." : "Save changes"}</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>{createTimeOffMutation.isPending ? "Adding..." : "Add time off"}</span>
                      </>
                    )}
                  </Button>
                  {editingTimeOffId !== null ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={updateTimeOffMutation.isPending}
                      onClick={resetTimeOffForm}
                    >
                      Cancel
                    </Button>
                  ) : null}
                </div>
              </form>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
