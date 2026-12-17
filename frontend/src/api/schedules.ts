import { apiRequest } from "@/api/client";
import type {
  AffectedAppointment,
  AvailabilityCheckResult,
  CalendarOverlayDentist,
  DentistOnDutyOption,
  DentistOnDutyToday,
  DentistScheduleSummary,
  DentistShiftItem,
  DentistTimeOffItem,
  RosterEntryItem,
  ScheduleMode,
  ShiftTemplate,
  TimeOffType,
} from "@/api/types";

export interface RosterUpsertPayload {
  user_id: number;
  date: string;
  mode: "off" | "template" | "full_day" | "custom";
  shift_template_id?: number | null;
  custom_start_time?: string | null;
  custom_end_time?: string | null;
}

export interface TimeOffCreatePayload {
  user_id: number;
  starts_at: string;
  ends_at: string;
  type: TimeOffType;
  note?: string | null;
}

export const schedulesApi = {
  // Shift templates
  listShiftTemplates() {
    return apiRequest<{ data: ShiftTemplate[] }>("/shift-templates", {
      method: "GET",
      module: "appointments",
    });
  },
  createShiftTemplate(payload: { name: string; start_time: string; end_time: string }) {
    return apiRequest<{ data: ShiftTemplate }>("/shift-templates", {
      method: "POST",
      module: "appointments",
      body: payload,
    });
  },
  updateShiftTemplate(id: number, payload: { name: string; start_time: string; end_time: string }) {
    return apiRequest<{ data: ShiftTemplate }>(`/shift-templates/${id}`, {
      method: "PUT",
      module: "appointments",
      body: payload,
    });
  },
  deleteShiftTemplate(id: number) {
    return apiRequest<{ message: string }>(`/shift-templates/${id}`, {
      method: "DELETE",
      module: "appointments",
    });
  },

  // Dentist weekly schedules & mode
  listDentists() {
    return apiRequest<{ data: DentistScheduleSummary[] }>("/schedules/dentists", {
      method: "GET",
      module: "appointments",
    });
  },
  updateWeekly(
    dentistId: number,
    payload: { schedule_mode?: ScheduleMode; shifts: Omit<DentistShiftItem, "id">[] }
  ) {
    return apiRequest<{
      data: DentistScheduleSummary;
      affected_appointments: AffectedAppointment[];
    }>(`/schedules/dentists/${dentistId}/weekly`, {
      method: "PUT",
      module: "appointments",
      body: payload,
    });
  },
  updateMode(dentistId: number, schedule_mode: ScheduleMode) {
    return apiRequest<{
      data: { id: number; name: string; schedule_mode: ScheduleMode };
      affected_appointments: AffectedAppointment[];
    }>(`/schedules/dentists/${dentistId}/mode`, {
      method: "PUT",
      module: "appointments",
      body: { schedule_mode },
    });
  },

  // Roster
  listRoster(from: string, to: string) {
    return apiRequest<{ data: RosterEntryItem[] }>("/schedules/roster", {
      method: "GET",
      module: "appointments",
      query: { from, to },
    });
  },
  upsertRoster(payload: RosterUpsertPayload) {
    return apiRequest<{
      data: RosterEntryItem | null;
      affected_appointments: AffectedAppointment[];
    }>("/schedules/roster", {
      method: "PUT",
      module: "appointments",
      body: payload,
    });
  },
  copyPreviousWeek(week_start: string) {
    return apiRequest<{
      data: RosterEntryItem[];
      affected_appointments: AffectedAppointment[];
    }>("/schedules/roster/copy-previous-week", {
      method: "POST",
      module: "appointments",
      body: { week_start },
    });
  },

  // Time off
  listTimeOff(params: { dentist_id?: number; from?: string; to?: string } = {}) {
    return apiRequest<{ data: DentistTimeOffItem[] }>("/schedules/time-off", {
      method: "GET",
      module: "appointments",
      query: { ...params },
    });
  },
  createTimeOff(payload: TimeOffCreatePayload) {
    return apiRequest<{
      data: DentistTimeOffItem;
      affected_appointments: AffectedAppointment[];
    }>("/schedules/time-off", {
      method: "POST",
      module: "appointments",
      body: payload,
    });
  },
  updateTimeOff(id: number, payload: TimeOffCreatePayload) {
    return apiRequest<{
      data: DentistTimeOffItem;
      affected_appointments: AffectedAppointment[];
    }>(`/schedules/time-off/${id}`, {
      method: "PUT",
      module: "appointments",
      body: payload,
    });
  },
  deleteTimeOff(id: number) {
    return apiRequest<{ message: string }>(`/schedules/time-off/${id}`, {
      method: "DELETE",
      module: "appointments",
    });
  },

  // Availability & overlays
  checkAvailability(params: {
    dentist_id: number;
    starts_at: string;
    ends_at: string;
    exclude_appointment_id?: number;
  }) {
    return apiRequest<AvailabilityCheckResult>("/schedules/availability/check", {
      method: "GET",
      module: "appointments",
      query: { ...params },
    });
  },
  onDuty(params: {
    starts_at: string;
    ends_at: string;
    exclude_appointment_id?: number;
    include_busy?: boolean;
  }) {
    return apiRequest<{ data: DentistOnDutyOption[] }>("/schedules/on-duty", {
      method: "GET",
      module: "appointments",
      query: { ...params },
    });
  },
  calendarOverlay(params: { from: string; to: string; dentist_id?: number }) {
    return apiRequest<{ data: CalendarOverlayDentist[] }>("/schedules/calendar-overlay", {
      method: "GET",
      module: "appointments",
      query: { ...params },
    });
  },
  onDutyToday() {
    return apiRequest<{ data: DentistOnDutyToday[] }>("/schedules/on-duty-today", {
      method: "GET",
      module: "appointments",
    });
  },
};
