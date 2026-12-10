import type { BookingRequest, BookingStatus } from "@/api/booking-requests";
import { combineDateAndTime } from "@/lib/appointment-utils";
import { getClinicDateOffsetIso } from "@/lib/formatters";
import type { MockDatabase } from "@/mocks/db";

export function seedBookingRequests(db: MockDatabase): BookingRequest[] {
  const firstPatient = db.patients[0];
  const service = db.services.find(item => item.is_active);
  const provider = db.insuranceProviders.find(item => item.is_active);
  const dentist = db.users.find(user => user.role === "dentist" && user.is_active);
  let offset = 1;
  while ([0, 6].includes(new Date(`${getClinicDateOffsetIso(offset)}T12:00:00Z`).getUTCDay())) offset++;
  const statuses: BookingStatus[] = ["new", "new", "alternative_proposed", "confirmed", "declined", "spam", "expired"];
  return statuses.map((status, index) => {
    const created = new Date(Date.now() - (index === 6 ? 8 : index < 2 ? 0 : 1) * 86_400_000 - index * 3_600_000).toISOString();
    const time = combineDateAndTime(getClinicDateOffsetIso(offset + (index > 1 ? 1 : 0)), index === 0 ? "11:45" : "10:15");
    const existingAppointment = status === "confirmed" ? db.appointments.find(appointment => appointment.status === "confirmed") : undefined;
    const existingPatient = existingAppointment ? db.patients.find(patient => patient.id === existingAppointment.patient_id) : undefined;
    const requester = index === 0 ? firstPatient : existingPatient;
    return {
      id: 123 + index, reference: `BR-${String(123 + index).padStart(6, "0")}`, status,
      full_name: requester?.full_name || ["Sarah Nabirye", "Lydia Nansubuga", "Joan Auma", "John Mugisha", "Amina Ssenkungu", "Peter Kato", "Grace Nalubega"][index],
      phone: requester?.phone || `+256 774 810 00${index}`,
      email: null, service_id: service?.id ?? 0, service_name: service?.name ?? "Dental consultation",
      preferred_dentist_id: index === 0 ? dentist?.id ?? null : null,
      preferred_dentist_name: index === 0 ? dentist?.name ?? null : null,
      preferred_starts_at: time, is_returning_patient: index === 0 ? "yes" : "unsure",
      insurance_provider_id: index === 0 ? provider?.id ?? null : null,
      insurance_provider_name: index === 0 ? provider?.name ?? null : null,
      insurance_other: index === 1 ? "Employer plan" : null, reason: index === 0 ? "Routine check-up" : null,
      consent_text_version: 1, consent_given_at: created, created_at: created,
      proposed_starts_at: status === "alternative_proposed" ? time : null,
      proposed_dentist_id: status === "alternative_proposed" ? dentist?.id ?? null : null,
      staff_note: status === "alternative_proposed" ? "Reception will call to offer this time." : null,
      decline_reason: status === "declined" ? "No suitable time" : null,
      handled_at: status === "new" ? null : created, handled_by: status === "new" || status === "expired" ? null : 3,
      appointment_id: existingAppointment?.id ?? null, patient_id: existingAppointment?.patient_id ?? null,
      confirmed_starts_at: existingAppointment?.starts_at ?? null,
    };
  });
}
