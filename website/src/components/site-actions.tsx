import { CalendarDays, Phone } from 'lucide-react';
import Link from 'next/link';
import { phoneHref } from '@/content/public-details';

export const bookingPath = '/book-appointment';

export function BookLink({ className = '' }: { className?: string }) {
  return (
    <Link className={`action action-primary ${className}`} href={bookingPath}>
      <CalendarDays aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
      Book appointment
    </Link>
  );
}

export function CallLink({
  phone,
  label = 'Call now',
  className = '',
}: {
  phone?: string | null;
  label?: string;
  className?: string;
}) {
  const href = phoneHref(phone);
  if (!href) return null;

  return (
    <a className={`action action-secondary ${className}`} href={href}>
      <Phone aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0 text-primary" />
      {label}
    </a>
  );
}
