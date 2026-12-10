import { Phone } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { clinicName, getHomeSections, httpUrl, initials, phoneHref, weeklyRows } from '@/content/public-details';
import type { SiteContent } from '@/content/site';
import { MobileMenu, type NavigationItem } from './mobile-menu';
import { BookLink, bookingPath, CallLink } from './site-actions';

export function EmergencyStrip({ site }: { site: SiteContent }) {
  const copy = site.hero?.emergency?.text?.trim();
  const phone = phoneHref(site.clinic.phone);
  if (!site.hero?.emergency?.enabled || !copy || !phone) return null;

  return (
    <div className="border-b border-tint-line bg-tint text-center text-sm font-medium text-tint-ink">
      <div className="site-container flex items-center justify-center gap-2 py-1 lg:py-2">
        <Phone aria-hidden="true" className="hidden shrink-0 lg:block" size={16} strokeWidth={1.75} />
        <span>
          {copy}{' '}
          <a href={phone} className="inline-block font-semibold tabular-nums underline underline-offset-2">
            {site.clinic.phone}
          </a>
        </span>
      </div>
    </div>
  );
}

function Brand({ site }: { site: SiteContent }) {
  const name = clinicName(site);
  return (
    <Link href="/" className="flex min-w-0 items-center gap-2 rounded-control font-semibold tracking-[-0.1px] lg:gap-3">
      {site.clinic.logo_url ? (
        <Image
          src={site.clinic.logo_url}
          alt={site.clinic.logo_alt?.trim() === name ? '' : site.clinic.logo_alt?.trim() || ''}
          width={36}
          height={36}
          className="size-8 shrink-0 object-contain lg:size-9"
        />
      ) : (
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-control bg-primary text-sm text-on-primary lg:size-9">
          {initials(name)}
        </span>
      )}
      <span>{name}</span>
    </Link>
  );
}

export function SiteHeader({ site, booking = false, receipt = false }: {
  site: SiteContent;
  booking?: boolean;
  receipt?: boolean;
}) {
  const { services, dentists, hours, hasLocation, faqs } = getHomeSections(site);
  const links: NavigationItem[] = [];
  if (services.length) links.push({ href: '/#services', label: 'Services' });
  if (dentists.length) links.push({ href: '/#dentists', label: 'Dentists' });
  if (hours.length || hasLocation) links.push({ href: '/#hours', label: 'Hours and location' });
  if (faqs.length) links.push({ href: '/#faq', label: 'FAQ' });

  return (
    <header className={`border-b border-line bg-surface ${receipt ? '' : 'sticky top-0 z-20'}`}>
      <div className={`site-container flex items-center justify-between gap-3 py-1 md:gap-4 ${receipt ? 'min-h-20' : 'min-h-16 lg:min-h-20'}`}>
        <Brand site={site} />
        {booking && (
          <CallLink phone={site.clinic.phone} label="Call" className="min-h-10 gap-1 px-3 py-1 text-sm" />
        )}
        {!booking && !receipt && (
          <>
            {links.length > 0 && (
              <nav aria-label="Website navigation" className="hidden items-center gap-4 md:flex lg:gap-6">
                {links.map(({ href, label }) => (
                  <a key={href} href={href} className="rounded-control py-2 text-secondary hover:text-ink">{label}</a>
                ))}
              </nav>
            )}
            <BookLink className="hidden shrink-0 md:inline-flex lg:px-6" />
            <MobileMenu links={links} />
          </>
        )}
      </div>
    </header>
  );
}

export function SiteFooter({ site, home = false }: { site: SiteContent; home?: boolean }) {
  const { clinic } = site;
  const phone = phoneHref(clinic.phone);
  const whatsapp = phoneHref(clinic.whatsapp)?.slice(4).replace('+', '');
  const hours = weeklyRows(site.hours?.weekly);
  const name = clinicName(site);

  return (
    <footer className={`bg-surface py-6 text-sm text-secondary md:bg-background md:py-8 ${home ? 'home-footer' : ''}`}>
      <div className="site-container flex flex-col gap-4 md:flex-row md:justify-between md:gap-6">
        <div className="flex flex-col items-start gap-2">
          <span className="card-title text-ink">{name}</span>
          {clinic.address?.trim() && <span>{clinic.address}</span>}
          {phone && <a className="text-link tabular-nums" href={phone}>{clinic.phone}</a>}
          {clinic.email?.trim() && <a className="text-link break-all" href={`mailto:${clinic.email.trim()}`}>{clinic.email}</a>}
          {whatsapp && <a href={`https://wa.me/${whatsapp}`} className="text-link">WhatsApp</a>}
          {clinic.social_links?.map(({ url, label }) => {
            const href = httpUrl(url);
            return href && label.trim() ? <a key={href} href={href} className="text-link">{label}</a> : null;
          })}
        </div>
        {hours.length > 0 && (
          <div className="flex flex-col gap-2">
            <strong className="font-semibold text-ink">Opening hours</strong>
            {hours.map(({ day, label }) => <span key={day} className="tabular-nums">{day}: {label}</span>)}
          </div>
        )}
        <div className="flex flex-col items-start gap-2">
          <strong className="hidden font-semibold text-ink md:block">Patient information</strong>
          <div className="flex flex-wrap gap-x-4 gap-y-2 md:flex-col">
            <Link href={bookingPath} className="text-link">Book appointment</Link>
            <Link href="/privacy" className="text-link">Privacy notice</Link>
          </div>
          <small className="mt-1 text-xs">© {new Date().getUTCFullYear()} {name}</small>
        </div>
      </div>
    </footer>
  );
}

export function MobileActions({ site }: { site: SiteContent }) {
  const phone = phoneHref(site.clinic.phone);
  return (
    <nav
      aria-label="Appointment actions"
      className={`mobile-actions fixed inset-x-0 bottom-0 z-30 grid gap-3 border-t border-line bg-surface px-4 pt-3 md:hidden ${phone ? 'grid-cols-2' : 'grid-cols-1'}`}
    >
      <CallLink phone={site.clinic.phone} label="Call" className="gap-1 px-2" />
      <BookLink className="gap-1 px-1 text-sm whitespace-nowrap min-[25rem]:text-base max-[22.5rem]:[&>svg]:hidden" />
    </nav>
  );
}
