import { ArrowUpRight, Clock, Mail, MapPin, Phone } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { staffLoginHref } from '@/content/public-api';
import { clinicName, getHomeSections, httpUrl, mapLinks, phoneHref, weeklyRows } from '@/content/public-details';
import type { SiteContent } from '@/content/site';
import { MobileMenu, type NavigationItem } from './mobile-menu';
import { BookLink, bookingPath, CallLink } from './site-actions';

export function EmergencyStrip({ site }: { site: SiteContent }) {
  const copy = site.hero?.emergency?.text?.trim();
  const phone = phoneHref(site.clinic.phone);
  if (!site.hero?.emergency?.enabled || !copy || !phone) return null;

  return (
    <div className="border-b border-accent-line bg-accent-bg text-center text-sm font-medium text-ink">
      <div className="site-container flex items-center justify-center gap-2 py-1 lg:py-2">
        <Phone aria-hidden="true" className="hidden shrink-0 text-accent lg:block" size={16} strokeWidth={1.75} />
        <span>
          {copy}{' '}
          <a href={phone} className="inline-block font-semibold text-accent tabular-nums underline underline-offset-2">
            {site.clinic.phone}
          </a>
        </span>
      </div>
    </div>
  );
}

function Brand({ site, large = false }: { site: SiteContent; large?: boolean }) {
  const name = clinicName(site);
  const logoSrc = site.clinic.logo_url || '/images/trust-dental-logo.png';
  return (
    <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-control font-semibold tracking-[-0.1px] lg:gap-3">
      <Image
        src={logoSrc}
        alt={site.clinic.logo_alt?.trim() === name ? '' : site.clinic.logo_alt?.trim() || ''}
        width={64}
        height={64}
        className={
          large
            ? 'size-14 shrink-0 rounded-full bg-surface p-0.5 object-contain shadow-xs lg:size-16'
            : 'size-12 shrink-0 rounded-full object-contain lg:size-14'
        }
      />
      <span className="text-lg lg:text-xl">{name}</span>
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
const landingFooterLink = 'rounded-control text-[#d8eedb] underline-offset-4 hover:text-on-primary hover:underline focus-visible:outline-tint-line';

function LandingFooter({ site }: { site: SiteContent }) {
  const { clinic } = site;
  const name = clinicName(site);
  const phone = phoneHref(clinic.phone);
  const whatsapp = phoneHref(clinic.whatsapp)?.slice(4).replace('+', '');
  const directions = mapLinks(clinic.map, clinic.address).directions;
  const hours = weeklyRows(site.hours?.weekly);
  const links = homeLinks(site);

  return (
    <footer className="home-footer border-t-2 border-t-accent bg-[#103819] pt-10 text-on-primary lg:pt-14">
      <div className="site-container">
        <div className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_minmax(0,1fr)] lg:gap-x-12">
          <div className="min-w-0 sm:col-span-2 lg:col-span-1">
            <div className="mb-5 inline-flex text-xl [&_a:focus-visible]:outline-tint-line lg:text-2xl">
              <Brand site={site} large />
            </div>
            <address className="flex min-w-0 flex-col items-start gap-3 text-sm leading-6 not-italic">
              {clinic.address?.trim() && (
                <span className="flex items-start gap-2.5 text-[#d8eedb]">
                  <MapPin aria-hidden="true" className="mt-1 size-4 shrink-0 text-tint-line" />
                  <span className="wrap-anywhere">{clinic.address}</span>
                </span>
              )}
              {phone && (
                <a href={phone} className={`inline-flex max-w-full items-start gap-2.5 tabular-nums ${landingFooterLink}`}>
                  <Phone aria-hidden="true" className="mt-1 size-4 shrink-0 text-tint-line" />
                  <span className="wrap-anywhere">{clinic.phone}</span>
                </a>
              )}
              {clinic.email?.trim() && (
                <a href={`mailto:${clinic.email.trim()}`} className={`inline-flex max-w-full items-start gap-2.5 ${landingFooterLink}`}>
                  <Mail aria-hidden="true" className="mt-1 size-4 shrink-0 text-tint-line" />
                  <span className="wrap-anywhere">{clinic.email}</span>
                </a>
              )}
            </address>
          </div>
          <nav aria-labelledby="footer-visit" className="border-t border-on-primary/15 pt-6 sm:border-0 sm:pt-0">
            <h2 id="footer-visit" className="mb-3 text-base font-semibold">Plan your visit</h2>
            <ul className="grid gap-2.5 text-sm leading-6">
              <li>
                <Link href={bookingPath} className={`inline-flex items-center gap-2 font-semibold ${landingFooterLink}`}>
                  Book appointment <ArrowUpRight aria-hidden="true" className="size-4 text-tint-line" />
                </Link>
              </li>
              {directions && <li><a href={directions} className={landingFooterLink}>Get directions</a></li>}
              {whatsapp && <li><a href={`https://wa.me/${whatsapp}`} className={landingFooterLink}>WhatsApp</a></li>}
              {links.map(({ href, label }) => <li key={href}><a href={href} className={landingFooterLink}>{label}</a></li>)}
            </ul>
          </nav>
          {hours.length > 0 && (
            <section aria-labelledby="footer-hours" className="min-w-0 self-start rounded-control border border-on-primary/15 bg-surface/10 p-5 lg:p-6">
              <h2 id="footer-hours" className="flex items-center gap-2.5 text-base font-semibold">
                <Clock aria-hidden="true" className="size-4 text-tint-line" /> Opening hours
              </h2>
              <dl className="mt-3 divide-y divide-on-primary/15 text-sm leading-6 text-[#d8eedb] tabular-nums">
                {hours.map(({ day, label }) => (
                  <div key={day} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 last:pb-0">
                    <dt>{day}</dt><dd className="text-on-primary">{label}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
        <div className="mt-8 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-3 border-t border-on-primary/15 pt-5 text-sm text-[#d8eedb] lg:mt-12">
          <small className="text-sm">© {new Date().getUTCFullYear()} {name}</small>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/privacy" className={landingFooterLink}>Privacy notice</Link>
            {clinic.social_links?.map(({ url, label }) => {
              const href = httpUrl(url);
              return href && label.trim() ? <a key={href} href={href} className={landingFooterLink}>{label}</a> : null;
            })}
          </div>
        </div>
        {Boolean(site.photo_credits?.length) && (
          <small className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-[#c6e3ca]">
            {site.photo_credits?.map(({ label, author, source_url, license, license_url }) => (
              <span key={source_url}>
                <a href={source_url} className={`underline ${landingFooterLink}`}>{label}</a> by {author},{' '}
                <a href={license_url} className={`underline ${landingFooterLink}`}>{license}</a>, cropped
              </span>
            ))}
          </small>
        )}
      </div>
    </footer>
  );
}

export function SiteFooter({ site, home = false }: { site: SiteContent; home?: boolean }) {
  if (home) return <LandingFooter site={site} />;

  const { clinic } = site;
  const phone = phoneHref(clinic.phone);
  const whatsapp = phoneHref(clinic.whatsapp)?.slice(4).replace('+', '');
  const hours = weeklyRows(site.hours?.weekly);
  const links = homeLinks(site);
  const directions = mapLinks(clinic.map, clinic.address).directions;
  const name = clinicName(site);
  return (
    <footer className="bg-surface py-8 text-secondary lg:pt-12">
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
