import { getClinicDate, getHomeSections, hoursLabel } from '@/content/public-details';
import type { SiteContent } from '@/content/site';

export const availabilityPath = '/api/v1/public/availability';
export const bookingRequestsPath = '/api/v1/public/booking-requests';
export const receivedPath = '/booking-received';
export const returningOptions = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'Not sure' },
] as const;

export const invalidRequestMessage = 'We couldn’t send your request. Check the form and try again.';
export const limitedMessage = 'Too many requests. Please try again later.';
export const unavailableSlotMessage = 'This time is no longer available. Choose another time.';
export const serviceErrorMessage = 'The booking service is temporarily unavailable. Please try again.';
export const testSiteKey = '1x00000000000000000000AA';

export type BookingOption = { id: number; name: string };

export function bookingOptions(site: SiteContent) {
  const { services, dentists, insurance } = getHomeSections(site);
  const consent = site.consent;
  const notice = site.privacy_notice;
  const hasConsent = consent?.text?.trim() && Number.isInteger(consent.version) && consent.version > 0
    && notice?.version && notice.body?.some(({ text }) => text.trim());

  return {
    services: services.map(({ id, name }) => ({ id, name })),
    dentists: dentists.filter(({ id }) => id > 0).map(({ id, name }) => ({ id, name })),
    insurance: insurance.map(({ id, name }) => ({ id, name })),
    consent: hasConsent ? consent : undefined,
  };
}

function shiftDate(date: string, days: number) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

const dateLabel = new Intl.DateTimeFormat('en-UG', {
  weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});

export function dateLimits(now = new Date()) {
  const today = getClinicDate(now);
  return { min: shiftDate(today, 1), max: shiftDate(today, 30) };
}

export function clinicSchedule(date: string, hours: SiteContent['hours']) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return hours?.closed_dates?.includes(date) ? undefined : hours?.weekly?.find((entry) => entry.day === day);
}

export function bookingDates(hours: SiteContent['hours'], now = new Date()) {
  const { min, max } = dateLimits(now);
  const options = [];
  for (let date = min; date <= max; date = shiftDate(date, 1)) {
    const schedule = clinicSchedule(date, hours);
    const closed = schedule?.closed || hours?.closed_dates?.includes(date);
    const availability = closed ? 'Closed' : hoursLabel(schedule) ? undefined : 'Unavailable';
    options.push({
      value: date,
      label: dateLabel.format(new Date(`${date}T00:00:00Z`)),
      availability,
    });
  }
  return options;
}

const timeLabel = new Intl.DateTimeFormat('en-UG', {
  timeZone: 'Africa/Kampala', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function slotLabel(startsAt: string) {
  return timeLabel.format(new Date(startsAt));
}
