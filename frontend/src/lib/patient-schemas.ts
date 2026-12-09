import { z } from "zod";

/**
 * Only essential fields are required on patient registration so a receptionist
 * can register a patient in under a minute:
 * first_name, last_name, phone, gender, date_of_birth.
 */
export const patientFormSchema = z.object({
  first_name: z.string().trim().min(2, "Enter the patient's first name."),
  last_name: z.string().trim().min(2, "Enter the patient's surname."),
  date_of_birth: z.string().min(1, "Enter the patient's date of birth."),
  gender: z.enum(["male", "female", "other"], {
    errorMap: () => ({ message: "Select gender." }),
  }),
  phone: z
    .string()
    .trim()
    .min(9, "Enter a valid Ugandan phone number (e.g. +256 772 123 456)."),
  alternative_phone: z.string().trim().optional().or(z.literal("")),
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .optional()
    .or(z.literal("")),
  address: z.string().trim().optional().or(z.literal("")),
  district: z.string().trim().optional().or(z.literal("")),
  occupation: z.string().trim().optional().or(z.literal("")),
  national_id: z.string().trim().optional().or(z.literal("")),
  notes: z.string().trim().optional().or(z.literal("")),
});

export type PatientFormValues = z.infer<typeof patientFormSchema>;

export const emergencyContactSchema = z.object({
  name: z.string().trim().min(2, "Enter the contact's full name."),
  relationship: z.string().trim().min(2, "Enter the relationship (e.g. Spouse, Parent)."),
  phone: z.string().trim().min(9, "Enter a valid phone number (+256...)."),
});

export type EmergencyContactFormValues = z.infer<typeof emergencyContactSchema>;

export const medicalHistorySchema = z.object({
  allergies: z.string().trim().optional().or(z.literal("")),
  current_medications: z.string().trim().optional().or(z.literal("")),
  chronic_conditions: z.string().trim().optional().or(z.literal("")),
  previous_surgeries: z.string().trim().optional().or(z.literal("")),
  is_pregnant: z.boolean(),
  smoker: z.boolean(),
  other_notes: z.string().trim().optional().or(z.literal("")),
});

export type MedicalHistoryFormValues = z.infer<typeof medicalHistorySchema>;

export const dentalHistorySchema = z.object({
  last_dental_visit: z.string().trim().optional().or(z.literal("")),
  chief_complaint_at_registration: z.string().trim().optional().or(z.literal("")),
  previous_treatments: z.string().trim().optional().or(z.literal("")),
  habits: z.string().trim().optional().or(z.literal("")),
  notes: z.string().trim().optional().or(z.literal("")),
});

export type DentalHistoryFormValues = z.infer<typeof dentalHistorySchema>;

/**
 * Normalizes a Ugandan phone number to digits for duplicate matching.
 */
export function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 10) {
    return "256" + digits.slice(1);
  }
  return digits;
}
