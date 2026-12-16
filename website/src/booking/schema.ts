import { z } from 'zod';

const nameLimit = 120;
const insurerLimit = 100;
const reasonLimit = 300;
const emailLimit = 254;

function plainText(value: string) {
  return value.replace(/<[^>]*>/g, '').trim();
}

function normalizePhone(value: string) {
  const digits = value.replace(/[^\d]/g, '');
  if (/^0[2347]\d{8}$/.test(digits)) return `+256${digits.slice(1)}`;
  if (/^256[2347]\d{8}$/.test(digits)) return `+${digits}`;
  return '';
}

function textField(limit: number, message: string) {
  return z.string().max(limit, message).transform(plainText);
}

const bookingFields = {
  full_name: textField(nameLimit, 'Enter a name of 120 characters or fewer.')
    .refine(Boolean, 'Enter your full name.'),
  phone: z.string().trim().max(30, 'Enter a valid Ugandan phone number.')
    .refine((phone) => /^[+\d\s().-]+$/.test(phone) && Boolean(normalizePhone(phone)),
      'Enter a valid Ugandan phone number, such as 0772 123 456.')
    .transform(normalizePhone),
  email: z.string().trim().max(emailLimit, 'Enter an email address of 254 characters or fewer.')
    .refine((email) => !email || z.email().safeParse(email).success, 'Enter a valid email address.'),
  is_returning_patient: z.enum(['yes', 'no', 'unsure'], { error: 'Choose Yes, No or Not sure.' }),
  insurance_other: textField(insurerLimit, 'Enter 100 characters or fewer for the insurer name.'),
  reason: textField(reasonLimit, 'Enter 300 characters or fewer for the reason.'),
  consent_given: z.literal(true, { error: 'Agree to the consent statement to continue.' }),
};

export const bookingFormSchema = z.object({
  ...bookingFields,
  service_id: z.string().regex(/^[1-9]\d*$/, 'Choose a service.'),
  preferred_dentist_id: z.string(),
  date: z.iso.date({ error: 'Choose a preferred date.' }),
  preferred_starts_at: z.iso.datetime({ offset: true, error: 'Choose a preferred time.' }),
  insurance_choice: z.string(),
  website: z.string(),
}).refine((values) => values.insurance_choice !== 'other' || Boolean(values.insurance_other), {
  path: ['insurance_other'], message: 'Enter the name of your insurer.',
});

export type BookingFormValues = Omit<z.input<typeof bookingFormSchema>, 'consent_given' | 'is_returning_patient'> & {
  consent_given: boolean;
  is_returning_patient: '' | z.input<typeof bookingFormSchema>['is_returning_patient'];
};

const positiveId = z.number().int().positive();

export const availabilitySchema = z.object({
  service_id: z.coerce.number().int().positive({ error: 'Choose a service.' }),
  dentist_id: z.coerce.number().int().positive({ error: 'Choose a dentist or Any dentist.' }).optional(),
  date: z.iso.date({ error: 'Choose a preferred date.' }),
});

export const bookingRequestSchema = z.strictObject({
  ...bookingFields,
  email: bookingFields.email.nullable(),
  service_id: positiveId,
  preferred_dentist_id: positiveId.nullable(),
  preferred_starts_at: z.iso.datetime({ offset: true, error: 'Choose a preferred time.' }),
  insurance_provider_id: positiveId.nullable(),
  insurance_other: bookingFields.insurance_other.nullable(),
  reason: bookingFields.reason.nullable(),
  consent_text_version: positiveId,
  turnstile_token: z.string().min(1).max(2048),
  website: z.string().max(256),
  form_loaded_at: z.iso.datetime(),
}).refine((values) => !values.insurance_provider_id || !values.insurance_other, {
  path: ['insurance_other'], message: 'Choose one insurance option.',
});

export type BookingRequest = z.input<typeof bookingRequestSchema>;

export type BookingError = { message: string; errors?: Record<string, string[]> };
export type AvailabilityResponse = { slots: string[] };
export type BookingReceipt = { reference: string };
