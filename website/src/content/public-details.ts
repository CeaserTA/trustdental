import type { SiteContent, SiteMap, WeeklyHours } from './site';

const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdayOrder = [1, 2, 3, 4, 5, 6, 0];
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const kampalaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Kampala',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function clinicName(site: SiteContent) {
  return site.clinic.name?.trim() || 'Trust Dental';
}

export function initials(name: string) {
  return name.replace(/^Dr\.?\s+/i, '').trim().split(/\s+/).slice(0, 2)
    .map((word) => word[0]?.toUpperCase()).join('');
}

export function phoneHref(phone?: string | null) {
  const number = phone?.replace(/[^+\d]/g, '');
  return number && /^\+?\d{7,15}$/.test(number) ? `tel:${number}` : undefined;
}

export function httpUrl(value?: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function mapLinks(map?: SiteMap | null, address?: string | null) {
  const lat = map?.latitude;
  const lng = map?.longitude;
  const coordinates = typeof lat === 'number' && typeof lng === 'number' &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? `${lat},${lng}` : undefined;
  const query = coordinates ? encodeURIComponent(coordinates) : undefined;

  const place = query || (address?.trim() ? encodeURIComponent(address.trim()) : undefined);

  return {
    coordinates,
    directions: httpUrl(map?.directions_url) ||
      (query ? `https://www.google.com/maps/dir/?api=1&destination=${query}` : undefined),
    embed: place ? `https://maps.google.com/maps?q=${place}&z=16&hl=en&output=embed` : undefined,
  };
}

export function getClinicDate(now = new Date()) {
  const fields = kampalaDate.formatToParts(now);
  const year = fields.find((field) => field.type === 'year')?.value;
  const month = fields.find((field) => field.type === 'month')?.value;
  const day = fields.find((field) => field.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

export function hoursLabel(entry?: WeeklyHours) {
  if (entry?.closed) return 'Closed';
  if (entry?.opens && entry.closes && timePattern.test(entry.opens) && timePattern.test(entry.closes)) {
    return `${entry.opens}–${entry.closes}`;
  }
  return undefined;
}

export function todayHoursLabel(date: string, hours?: SiteContent['hours']) {
  if (hours?.closed_dates?.includes(date)) return 'Closed today';
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const label = hoursLabel(hours?.weekly?.find((entry) => entry.day === weekday));
  return label === 'Closed' ? 'Closed today' : label;
}

export function dailyRows(weekly: WeeklyHours[] = []) {
  return weekdayOrder.flatMap((day) => {
    const label = hoursLabel(weekly.find((entry) => entry.day === day));
    return label ? [{ day: dayNames[day], label }] : [];
  });
}

export function weeklyRows(weekly: WeeklyHours[] = []) {
  const groups: { first: number; last: number; label: string }[] = [];
  let previous: (typeof groups)[number] | undefined;

  for (const day of weekdayOrder) {
    const label = hoursLabel(weekly.find((entry) => entry.day === day));
    if (!label) {
      previous = undefined;
      continue;
    }
    if (previous?.label === label) {
      previous.last = day;
    } else {
      previous = { first: day, last: day, label };
      groups.push(previous);
    }
  }

  return groups.map(({ first, last, label }) => ({
    day: first === last ? dayNames[first] : `${dayNames[first]}–${dayNames[last]}`,
    label,
  }));
}

export function getHomeSections(site: SiteContent) {
  const services = (site.services ?? []).filter((item) => item.id > 0 && item.name?.trim())
    .sort((a, b) => a.website_order - b.website_order);
  const dentists = (site.dentists ?? []).filter((item) => item.name?.trim())
    .sort((a, b) => a.display_order - b.display_order);
  const faqs = (site.faqs ?? []).filter((item) => item.question?.trim() && item.answer?.trim())
    .sort((a, b) => a.display_order - b.display_order);
  const insurance = (site.insurance_partners ?? []).filter((item) => item.name?.trim())
    .sort((a, b) => a.order - b.order);
  const hours = dailyRows(site.hours?.weekly);
  const map = mapLinks(site.clinic.map, site.clinic.address);
  const hasLocation = Boolean(site.clinic.address?.trim() || map.directions || map.embed);

  return { services, dentists, faqs, insurance, hours, map, hasLocation };
}
