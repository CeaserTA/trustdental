import { http, HttpResponse } from "msw";
import { z } from "zod";
import {
  bookingPreviewEnabled, bookingStatuses, declineReasons,
  type BookingDetail, type BookingRequest, type BookingStatus,
} from "@/api/booking-requests";
import type { Appointment, Patient } from "@/api/types";
import { addMinutesToIso, findDentistConflict } from "@/lib/appointment-utils";
import { getClinicTodayIso } from "@/lib/formatters";
import { normalizePhoneDigits, patientFormSchema } from "@/lib/patient-schemas";
import { seedBookingRequests } from "@/mocks/booking-seed";
import type { MockDatabase } from "@/mocks/db";
import { mockError, readMockJson, saveWebsiteMock, withWebsiteSession } from "@/mocks/website-session";

const route = "/api/v1/booking-requests";
const dateOnly = z.string().date();
const patientInput = patientFormSchema.pick({ first_name: true, last_name: true, date_of_birth: true, gender: true })
  .refine(patient => dateOnly.safeParse(patient.date_of_birth).success && patient.date_of_birth <= getClinicTodayIso(), {
    path: ["date_of_birth"], message: "Enter a valid date of birth.",
  });
const idInput = z.number().int().positive();
const timeInput = z.object({
  dentist_id: idInput,
  starts_at: z.string().datetime({ offset: true }).refine(value => Date.parse(value) > Date.now(), "Choose a future time."),
});
const proposedInput = timeInput.extend({ message: z.string().trim().min(1).max(500) });
const declinedInput = z.object({ reason: z.enum(declineReasons), note: z.string().trim().max(500).optional() });

function detail(db: MockDatabase, booking: BookingRequest): BookingDetail {
  const phone = normalizePhoneDigits(booking.phone);
  const possible_patients = phone.length >= 9
    ? db.patients.filter(patient => [patient.phone, patient.alternative_phone]
      .some(number => number && normalizePhoneDigits(number) === phone))
      .map(({ id, full_name, patient_number, phone }) => ({ id, full_name, patient_number, phone }))
    : [];
  return { ...booking, possible_patients };
}

function requests(db: MockDatabase) {
  return db.bookingRequests ??= seedBookingRequests(db);
}

function followUp(db: MockDatabase, booking: BookingRequest, patient: Patient) {
  const provider = db.insuranceProviders.find(item => item.id === booking.insurance_provider_id);
  if (provider && !db.patientInsurances.some(item => item.patient_id === patient.id && item.insurance_provider_id === provider.id)) {
    db.patientInsurances.push({
      id: Math.max(0, ...db.patientInsurances.map(item => item.id)) + 1,
      patient_id: patient.id, insurance_provider_id: provider.id, provider_name: provider.name,
      member_number: "", policy_number: null, coverage_notes: `Reported on ${booking.reference}. Verify coverage with the patient.`,
      is_active: true,
    });
  }
  if (booking.insurance_other) {
    const note = `Insurance reported on ${booking.reference}: ${booking.insurance_other}`;
    patient.notes = [patient.notes, note].filter(Boolean).join("\n");
  }
}

function createPatient(db: MockDatabase, input: z.infer<typeof patientInput>, booking: BookingRequest, staffId: number) {
  const number = Math.max(0, ...db.patients.map(item => Number(item.patient_number.replace(/^TD-/, "")) || 0)) + 1;
  const patient: Patient = {
    ...input, id: Math.max(100, ...db.patients.map(item => item.id)) + 1,
    patient_number: `TD-${String(number).padStart(6, "0")}`, full_name: `${input.last_name} ${input.first_name}`,
    phone: booking.phone, email: booking.email, alternative_phone: null, address: null, occupation: null,
    national_id: null, notes: null, sms_opt_out: false, last_visit_at: null, outstanding_balance: 0,
    registered_by: staffId, created_at: new Date().toISOString(),
  };
  db.patients.unshift(patient);
  return patient;
}

function findTime(db: MockDatabase, input: z.infer<typeof timeInput>) {
  const dentist = db.users.find(item => item.id === input.dentist_id && item.is_active && item.role === "dentist");
  if (!dentist) return { error: mockError(422, "Choose an active dentist.") };
  const end = addMinutesToIso(input.starts_at, db.settings.default_appointment_minutes);
  if (findDentistConflict(db.appointments, dentist.id, input.starts_at, end)) {
    return { error: mockError(409, "The dentist already has an appointment at this time. Choose another time.") };
  }
  return { dentist, end };
}

export const bookingHandlers = [
  http.get(route, ({ request }) => withWebsiteSession(bookingPreviewEnabled(), "booking_requests.view", db => {
    const query = new URL(request.url).searchParams;
    const date = query.get("date");
    const status = query.get("status") as BookingStatus | null;
    if ((date && !dateOnly.safeParse(date).success) || (status && !bookingStatuses.includes(status))) {
      return mockError(422, "Choose a valid status and preferred date.");
    }
    const search = query.get("search")?.trim().toLowerCase() ?? "";
    const list = requests(db).filter(item =>
      (!date || addMinutesToIso(item.preferred_starts_at, 0).slice(0, 10) === date)
      && [item.reference, item.full_name, item.phone, item.service_name].some(value => value.toLowerCase().includes(search)))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const counts = Object.fromEntries(bookingStatuses.map(key => [key, list.filter(item => item.status === key).length]));
    const filtered = status ? list.filter(item => item.status === status) : list;
    const perPage = Math.min(100, Math.max(1, Number.parseInt(query.get("per_page") ?? "20", 10) || 20));
    const last_page = Math.max(1, Math.ceil(filtered.length / perPage));
    const page = Math.min(last_page, Math.max(1, Number.parseInt(query.get("page") ?? "1", 10) || 1));
    return HttpResponse.json({
      data: filtered.slice((page - 1) * perPage, page * perPage), counts: { ...counts, all: list.length },
      meta: { current_page: page, per_page: perPage, total: filtered.length, last_page },
    });
  })),
  http.get(`${route}/:id`, ({ params }) => withWebsiteSession(bookingPreviewEnabled(), "booking_requests.view", db => {
    const item = requests(db).find(row => row.id === Number(params.id));
    return item ? HttpResponse.json({ data: detail(db, item) }) : mockError(404, "Booking request not found.");
  })),
  http.post(`${route}/:id/:action`, async ({ params, request }) => {
    const input = await readMockJson(request);
    return withWebsiteSession(bookingPreviewEnabled(), "booking_requests.manage", (db, user) => {
      const booking = requests(db).find(row => row.id === Number(params.id));
      if (!booking) return mockError(404, "Booking request not found.");
      if (booking.status !== "new" && booking.status !== "alternative_proposed") {
        return mockError(409, "This request has already been handled.");
      }
      const oldStatus = booking.status;

      switch (params.action) {
        case "confirm": {
          const parsed = timeInput.extend({ patient_id: idInput.optional(), new_patient: patientInput.optional() })
            .refine(value => Boolean(value.patient_id) !== Boolean(value.new_patient)).safeParse(input);
          if (!parsed.success) return mockError(422, "Choose a dentist, a future time, and a patient or complete the new patient details.");
          const selected = findTime(db, parsed.data);
          if (selected.error) return selected.error;
          const { patient_id, new_patient } = parsed.data;
          const patient = new_patient
            ? createPatient(db, new_patient, booking, user.id)
            : db.patients.find(item => item.id === patient_id);
          if (!patient) return mockError(422, "Choose an existing patient.");
          followUp(db, booking, patient);
          const appointment: Appointment = {
            id: Math.max(500, ...db.appointments.map(item => item.id)) + 1,
            patient_id: patient.id, patient_number: patient.patient_number, patient_name: patient.full_name,
            dentist_id: selected.dentist.id, dentist_name: selected.dentist.name, starts_at: parsed.data.starts_at,
            ends_at: selected.end, status: "confirmed", reason: booking.service_name, notes: booking.reason,
            created_by: user.id,
          };
          db.appointments.push(appointment);
          Object.assign(booking, { status: "confirmed", appointment_id: appointment.id, patient_id: patient.id, confirmed_starts_at: appointment.starts_at });
          break;
        }
        case "propose": {
          const parsed = proposedInput.safeParse(input);
          if (!parsed.success) return mockError(422, "Choose a dentist and a future time, and enter a message.");
          const selected = findTime(db, parsed.data);
          if (selected.error) return selected.error;
          Object.assign(booking, {
            status: "alternative_proposed", proposed_starts_at: parsed.data.starts_at,
            proposed_dentist_id: parsed.data.dentist_id, staff_note: parsed.data.message,
          });
          break;
        }
        case "decline": {
          const parsed = declinedInput.safeParse(input);
          if (!parsed.success) return mockError(422, "Select a decline reason and keep the note within 500 characters.");
          Object.assign(booking, { status: "declined", decline_reason: parsed.data.reason, staff_note: parsed.data.note || null });
          break;
        }
        case "spam":
          booking.status = "spam";
          break;
        default:
          return mockError(404, "Booking request action not found.");
      }
      booking.handled_at = new Date().toISOString();
      booking.handled_by = user.id;
      db.auditLogs.unshift({
        id: Math.max(0, ...db.auditLogs.map(row => row.id)) + 1, user_id: user.id, user_name: user.name,
        action: "updated", auditable_type: "BookingRequest", auditable_id: booking.id, is_financial: false,
        old_values: { status: oldStatus }, new_values: { status: booking.status, appointment_id: booking.appointment_id },
        created_at: booking.handled_at,
      });
      return saveWebsiteMock(db, HttpResponse.json({ data: detail(db, booking) }));
    });
  }),
];
