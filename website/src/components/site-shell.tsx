import { Phone } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { staffLoginHref } from '@/content/public-api';
import { clinicName, getHomeSections, httpUrl, initials, mapLinks, phoneHref, weeklyRows } from '@/content/public-details';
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

function homeLinks(site: SiteContent) {
  const { services, dentists, hours, hasLocation, faqs } = getHomeSections(site);
  const links: NavigationItem[] = [];
  if (services.length) links.push({ href: '/#services', label: 'Services' });
  if (dentists.length) links.push({ href: '/#dentists', label: 'Dentists' });
  if (hours.length || hasLocation) links.push({ href: '/#hours', label: 'Hours and location' });
  if (faqs.length) links.push({ href: '/#faq', label: 'FAQ' });
  return links;
}

export function SiteHeader({ site, booking = false, receipt = false }: {
  site: SiteContent;
  booking?: boolean;
  receipt?: boolean;
}) {
  const links = homeLinks(site);
  const staffLogin = staffLoginHref();
  if (staffLogin) links.push({ href: staffLogin, label: 'Staff login' });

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
              <nav aria-label="Website navigation" className="hidden items-center gap-3 text-sm md:flex lg:gap-6 lg:text-base">
                {links.map(({ href, label }) => (
                  <a key={href} href={href} className="shrink-0 rounded-control py-2 text-secondary hover:text-ink">{label}</a>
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

const footerHeading = 'text-base font-semibold text-ink';
const footerLink = 'hover:text-primary hover:underline underline-offset-4';

export function SiteFooter({ site, home = false }: { site: SiteContent; home?: boolean }) {
  const { clinic } = site;
  const phone = phoneHref(clinic.phone);
  const whatsapp = phoneHref(clinic.whatsapp)?.slice(4).replace('+', '');
  const hours = weeklyRows(site.hours?.weekly);
  const links = homeLinks(site);
  const directions = mapLinks(clinic.map, clinic.address).directions;
  const name = clinicName(site);
  const credits = home ? site.photo_credits ?? [] : [];

  return (
    <footer className={`bg-surface py-8 text-secondary lg:pt-12 ${home ? 'home-footer' : ''}`}>
      <div className="site-container">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1.4fr]">
          <div className="flex flex-col items-start gap-3">
            <div className="mb-2 text-xl text-ink lg:text-2xl"><Brand site={site} /></div>
            {clinic.address?.trim() && <span>{clinic.address}</span>}
            {phone && <a className={`${footerLink} tabular-nums`} href={phone}>{clinic.phone}</a>}
            {clinic.email?.trim() && <a className={`${footerLink} break-all`} href={`mailto:${clinic.email.trim()}`}>{clinic.email}</a>}
            {whatsapp && <a href={`https://wa.me/${whatsapp}`} className={footerLink}>WhatsApp</a>}
          </div>
          {links.length > 0 && (
            <nav aria-label="Clinic" className="flex flex-col items-start gap-3">
              <h2 className={footerHeading}>{name}</h2>
              {links.map(({ href, label }) => <a key={href} href={href} className={footerLink}>{label}</a>)}
            </nav>
          )}
          <nav aria-label="Helpful links" className="flex flex-col items-start gap-3">
            <h2 className={footerHeading}>Helpful links</h2>
            <Link href={bookingPath} className={footerLink}>Book appointment</Link>
            {directions && <a href={directions} className={footerLink}>Get directions</a>}
            <Link href="/privacy" className={footerLink}>Privacy notice</Link>
          </nav>
          {hours.length > 0 && (
            <div className="flex flex-col gap-3">
              <h2 className={footerHeading}>Opening times</h2>
              {hours.map(({ day, label }) => (
                <span key={day} className="tabular-nums"><span className="text-primary">{day}:</span> {label}</span>
              ))}
            </div>
          )}
        </div>
        <div className="mt-8 flex flex-col gap-3 border-t border-line pt-6 text-sm md:flex-row md:items-center md:justify-between lg:mt-12">
          <small className="text-sm">© {new Date().getUTCFullYear()} {name}</small>
          {Boolean(clinic.social_links?.length) && (
            <div className="flex flex-wrap gap-4">
              {clinic.social_links?.map(({ url, label }) => {
                const href = httpUrl(url);
                return href && label.trim() ? <a key={href} href={href} className={footerLink}>{label}</a> : null;
              })}
            </div>
          )}
          {credits.length > 0 && (
            <small className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {credits.map(({ label, author, source_url, license, license_url }) => (
                <span key={source_url}>
                  <a href={source_url} className="underline underline-offset-2">{label}</a> by {author},{' '}
                  <a href={license_url} className="underline underline-offset-2">{license}</a>, cropped
                </span>
              ))}
            </small>
          )}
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
