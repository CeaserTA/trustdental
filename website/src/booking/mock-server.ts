import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { getClinicDate, hoursLabel } from '@/content/public-details';
import { getSite } from '@/content/site';
import {
  bookingOptions, clinicSchedule, dateLimits, invalidRequestMessage, limitedMessage, serviceErrorMessage,
  unavailableSlotMessage,
} from './details';
import { availabilitySchema, bookingRequestSchema, type BookingError } from './schema';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const confirmedFixture = new Map([
  [1, new Set(['09:00', '09:30', '14:30'])],
  [2, new Set(['08:30', '10:00', '14:30'])],
  [3, new Set(['10:30', '11:00', '14:30'])],
]);

const rateLimits = new Map<string, number[]>();
let nextReference = 123;

function json(data: unknown, status: number, headers?: HeadersInit) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

function error(status: number, message: string, errors?: BookingError['errors']) {
  return json({ message, ...(errors && { errors }) }, status);
}

function validated(errors: BookingError['errors']) {
  return error(422, invalidRequestMessage, errors);
}

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function clientKey(request: Request) {
  // Next supplies the local address in development. Production uses the backend's trusted proxy configuration.
  const forwarded = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  return hash(forwarded && isIP(forwarded) ? forwarded : 'loopback');
}

function consumeLimit(key: string, max: number, windowMs: number, now: number) {
  const recent = (rateLimits.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= max) {
    return json({ message: limitedMessage }, 429, {
      'Retry-After': String(Math.ceil((recent[0] + windowMs - now) / 1000)),
    });
  }

  for (const [storedKey, timestamps] of rateLimits) {
    if (now - timestamps[timestamps.length - 1] >= day) rateLimits.delete(storedKey);
  }
  recent.push(now);
  rateLimits.set(key, recent);
  return undefined;
}

function availableSlots(date: string, dentistId: number | undefined, now: Date) {
  const site = getSite();
  const schedule = clinicSchedule(date, site.hours);
  if (!schedule?.opens || !schedule.closes || schedule.closed || !hoursLabel(schedule)) return [];

  const dentistIds = dentistId ? [dentistId] : [...confirmedFixture.keys()];
  const start = new Date(`${date}T${schedule.opens}:00+03:00`).getTime();
  const end = new Date(`${date}T${schedule.closes}:00+03:00`).getTime();
  const slots = [];
  for (let timestamp = start; timestamp + 30 * minute <= end; timestamp += 30 * minute) {
    if (timestamp < now.getTime() + 2 * hour) continue;
    const time = new Date(timestamp + 3 * hour).toISOString().slice(11, 16);
    if (dentistIds.some((id) => !confirmedFixture.get(id)?.has(time))) slots.push(`${date}T${time}:00+03:00`);
  }
  return slots;
}

async function verifyTurnstile(token: string) {
  // Some test keys return a preset response. Keep arbitrary tokens out of the mock.
  if (token !== 'XXXX.DUMMY.TOKEN.XXXX') return 'rejected';
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: process.env.TURNSTILE_TEST_SECRET_KEY || '1x0000000000000000000000000000000AA',
        response: token,
      }),
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) return 'unavailable';
    return (await response.json()).success === true ? 'verified' : 'rejected';
  } catch {
    return 'unavailable';
  }
}

function accepted() {
  const reference = `BR-${String(nextReference++).padStart(6, '0')}`;
  return json({ reference }, 201);
}

export function mockAvailability(request: Request) {
  if (process.env.NODE_ENV !== 'development') return error(404, 'Page not found.');
  const now = new Date();
  const limited = consumeLimit(`availability:${clientKey(request)}`, 60, minute, now.getTime());
  if (limited) return limited;

  const query = new URL(request.url).searchParams;
  const parsed = availabilitySchema.safeParse({
    service_id: query.get('service_id'),
    dentist_id: query.get('dentist_id') || undefined,
    date: query.get('date'),
  });
  if (!parsed.success) return error(422, 'Choose a valid service, dentist and date.');
  const { service_id, dentist_id, date } = parsed.data;
  const { services, dentists } = bookingOptions(getSite());
  const { min, max } = dateLimits(now);
  if (!services.some(({ id }) => id === service_id) ||
      (dentist_id && !dentists.some(({ id }) => id === dentist_id)) || date < min || date > max) {
    return error(422, 'Choose a valid service, dentist and date.');
  }
  return json({ slots: availableSlots(date, dentist_id, now) }, 200);
}

export async function mockBookingRequest(request: Request) {
  if (process.env.NODE_ENV !== 'development') return error(404, 'Page not found.');
  const now = new Date();
  const ip = clientKey(request);
  const limited = consumeLimit(`submit:${ip}`, 5, hour, now.getTime());
  if (limited) return limited;

  let input: unknown;
  try {
    const body = await request.text();
    if (body.length > 12_000) return error(422, invalidRequestMessage);
    input = JSON.parse(body);
  } catch {
    return error(422, invalidRequestMessage);
  }
  if (input && typeof input === 'object' && 'website' in input && typeof input.website === 'string' && input.website.trim()) {
    return accepted();
  }

  const parsed = bookingRequestSchema.safeParse(input);
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors;
    const actionable = { ...fields };
    delete actionable.turnstile_token;
    delete actionable.website;
    delete actionable.form_loaded_at;
    return Object.keys(actionable).length ? validated(actionable) : error(422, invalidRequestMessage);
  }

  const inputFields = parsed.data;
  if (now.getTime() - Date.parse(inputFields.form_loaded_at) < 3_000) return error(422, invalidRequestMessage);
  const choices = bookingOptions(getSite());
  if (!choices.services.some(({ id }) => id === inputFields.service_id)) {
    return validated({ service_id: ['Choose an available service.'] });
  }
  if (inputFields.preferred_dentist_id && !choices.dentists.some(({ id }) => id === inputFields.preferred_dentist_id)) {
    return validated({ preferred_dentist_id: ['Choose an available dentist or Any dentist.'] });
  }
  if (inputFields.insurance_provider_id && !choices.insurance.some(({ id }) => id === inputFields.insurance_provider_id)) {
    return validated({ insurance_provider_id: ['Choose an available insurance option.'] });
  }
  if (!choices.consent || choices.consent.version !== inputFields.consent_text_version) {
    return validated({ consent_text_version: ['The consent statement changed. Reload the page and read it again.'] });
  }

  const slot = new Date(inputFields.preferred_starts_at);
  const date = getClinicDate(slot);
  const { min, max } = dateLimits(now);
  if (date < min || date > max ||
      !availableSlots(date, inputFields.preferred_dentist_id ?? undefined, now)
        .some((candidate) => Date.parse(candidate) === slot.getTime())) {
    return validated({ preferred_starts_at: [unavailableSlotMessage] });
  }

  const verification = await verifyTurnstile(inputFields.turnstile_token);
  if (verification === 'unavailable') return error(503, serviceErrorMessage);
  if (verification === 'rejected') return error(422, invalidRequestMessage);
  const phoneLimited = consumeLimit(`phone:${hash(inputFields.phone)}`, 3, day, Date.now());
  if (phoneLimited) return phoneLimited;

  // Local acknowledgements are process-scoped. The mock never retains patient contact details.
  return accepted();
}
