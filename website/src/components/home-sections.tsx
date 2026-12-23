import {
  AlignHorizontalSpaceAround, CalendarDays, CircleCheck, ClipboardList, Clock3, Heart,
  Layers, Mail, MapPin, Minus, Phone, Plus, ShieldCheck, Sun, Users,
} from 'lucide-react';
import Image from 'next/image';
import { clinicName, getClinicDate, getHomeSections, initials, phoneHref } from '@/content/public-details';
import type { SiteContent } from '@/content/site';
import { DentistCarousel } from './dentist-carousel';
import { HeroMainPhoto, HeroPhotoShapes, HeroSecondPhoto } from './hero-photos';
import { InsuranceMarquee } from './insurance-marquee';
import { ServiceCarousel } from './service-carousel';
import { BookLink, CallLink } from './site-actions';
import { TodayHours } from './today-hours';

const contentIcons = {
  align: AlignHorizontalSpaceAround,
  calendar: CalendarDays,
  check: CircleCheck,
  clipboard: ClipboardList,
  clock: Clock3,
  heart: Heart,
  layers: Layers,
  plus: Plus,
  shield: ShieldCheck,
  sun: Sun,
  users: Users,
};

function contentIcon(name?: string | null) {
  return name && Object.hasOwn(contentIcons, name)
    ? contentIcons[name as keyof typeof contentIcons]
    : CircleCheck;
}

type HomeSections = ReturnType<typeof getHomeSections>;

export function Hero({ site }: { site: SiteContent }) {
  const { hero, clinic, hours } = site;
  const title = hero?.headline?.trim() || clinic.tagline?.trim() || clinic.name?.trim() || 'Trust Dental';
  const highlights = (hero?.highlights ?? []).filter((item) => item.enabled && item.label.trim()).slice(0, 4);

  return (
    <section className="border-b border-line bg-surface">
      <HeroPhotoShapes />
      <div className="site-container py-6 lg:py-8">
        <div className="hero-layout">
          <div className="hero-copy relative z-10 flex min-w-0 flex-col items-start gap-4">
            <h1 className="text-hero-small font-semibold text-balance md:text-[2.75rem]/[3rem] md:tracking-[-1.2px] xl:text-[3.25rem]/[3.5rem]">{title}</h1>
            {hero?.intro?.trim() && (
              <p className="max-w-lg text-pretty text-secondary xl:text-lg/7">{hero.intro}</p>
            )}
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-3">
              <BookLink className="lg:px-6" />
              <CallLink phone={clinic.phone} className="border-primary text-primary lg:px-6" />
            </div>
          </div>
          <div className="hero-main">
            <HeroMainPhoto image={{ url: hero?.image_url, alt: hero?.image_alt }} badge={hero?.badge_text} mark={initials(clinicName(site))} />
          </div>
          <div className="hero-second">
            <HeroSecondPhoto image={{ url: hero?.second_image_url, alt: hero?.second_image_alt }} />
          </div>
          <div className="hero-facts flex flex-col gap-4 border-t border-line pt-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6 xl:flex-col xl:items-start xl:gap-3 xl:border-t-0 xl:pt-0">
            {highlights.length > 0 && (
              <ul className="grid grid-cols-2 gap-3 text-sm font-medium lg:flex lg:gap-6 xl:flex-col xl:gap-3">
                {highlights.map(({ label, icon }, index) => {
                  const Icon = contentIcon(icon);
                  return (
                    <li key={index} className="flex items-center gap-2">
                      <Icon aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0 text-primary" />
                      {label}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="lg:shrink-0 xl:border-t xl:border-line xl:pt-3">
              <TodayHours hours={hours} dateAtRender={getClinicDate()} phone={clinic.phone} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ServiceSection({ services }: { services: HomeSections['services'] }) {
  if (!services.length) return null;

  return (
    <section id="services" className="section bg-background" aria-labelledby="services-title">
      <div className="site-container flex flex-col gap-6 lg:gap-8">
        <div className="mx-auto flex max-w-2xl flex-col gap-3 text-center">
          <h2 id="services-title" className="section-heading">Our dental services</h2>
          <p className="text-pretty text-secondary lg:text-lg/7">Choose the care you need to start a booking request.</p>
        </div>
        <ServiceCarousel services={services} />
      </div>
    </section>
  );
}

export function DentistSection({ dentists }: { dentists: HomeSections['dentists'] }) {
  if (!dentists.length) return null;

  return (
    <section id="dentists" className="blue-panel py-12 lg:py-20" aria-labelledby="dentists-title">
      <DentistCarousel dentists={dentists} />
    </section>
  );
}

export function InsuranceSection({ partners, intro }: { partners: HomeSections['insurance']; intro?: string | null }) {
  if (!partners.length) return null;

  return (
    <section id="insurance" className="border-b border-line bg-surface py-10 lg:py-14" aria-labelledby="insurance-title">
      <InsuranceMarquee partners={partners} intro={intro} />
    </section>
  );
}

export function HoursSection({ site, hours, map, hasLocation }: {
  site: SiteContent;
  hours: HomeSections['hours'];
  map: HomeSections['map'];
  hasLocation: boolean;
}) {
  if (!hours.length && !hasLocation) return null;

  const { clinic } = site;
  const phone = phoneHref(clinic.phone);

  return (
    <section id="hours" className="section bg-background" aria-labelledby="hours-title">
      <div className="site-container grid gap-10 md:grid-cols-2 xl:grid-cols-[17rem_20rem_minmax(0,1fr)] xl:gap-14">
        <h2 id="hours-title" className="sr-only">Opening hours and location</h2>
        <div className="flex flex-col gap-5">
          <h3 className="text-2xl font-semibold tracking-[-0.3px]">Our contacts</h3>
          {hasLocation && (
            <div className="flex items-start gap-3">
              <MapPin aria-hidden="true" className="mt-0.5 shrink-0 text-primary" size={20} strokeWidth={1.75} />
              <div className="flex flex-col items-start gap-1">
                {clinic.address?.trim() && <address className="not-italic">{clinic.address}</address>}
                {clinic.address_note?.trim() && <p className="text-sm text-secondary">{clinic.address_note}</p>}
                {map.directions && <a className="text-link font-medium" href={map.directions}>Get directions</a>}
              </div>
            </div>
          )}
          {phone && (
            <div className="flex items-start gap-3">
              <Phone aria-hidden="true" className="mt-0.5 shrink-0 text-primary" size={20} strokeWidth={1.75} />
              <div className="flex flex-col items-start gap-1">
                <span>Call reception</span>
                <a className="text-link font-medium tabular-nums" href={phone}>{clinic.phone}</a>
              </div>
            </div>
          )}
          {clinic.email?.trim() && (
            <div className="flex items-start gap-3">
              <Mail aria-hidden="true" className="mt-0.5 shrink-0 text-primary" size={20} strokeWidth={1.75} />
              <div className="flex min-w-0 flex-col items-start gap-1">
                <span>Email us</span>
                <a className="text-link font-medium wrap-anywhere" href={`mailto:${clinic.email.trim()}`}>{clinic.email}</a>
              </div>
            </div>
          )}
        </div>
        {hours.length > 0 && (
          <div className="flex flex-col gap-5">
            <h3 className="text-2xl font-semibold tracking-[-0.3px]">Opening hours</h3>
            <dl className="flex flex-col gap-3">
              {hours.map(({ day, label }) => (
                <div key={day} className="flex items-center gap-4">
                  <dt>{day}</dt>
                  <div aria-hidden="true" className="h-px flex-1 bg-line-strong" />
                  <dd className={`font-medium tabular-nums ${label === 'Closed' ? 'text-secondary' : 'text-primary'}`}>{label}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {map.embed && (
          <iframe
            className="h-80 w-full rounded-xl bg-subtle md:col-span-2 xl:col-span-1 xl:h-full xl:min-h-96"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            title="Map showing the clinic location"
            src={map.embed}
            allowFullScreen
          />
        )}
        {clinic.reception_image_url && (
          <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-subtle md:col-span-2 md:aspect-[3/1] xl:col-span-3">
            <Image src={clinic.reception_image_url} alt={clinic.reception_image_alt?.trim() || ''} fill sizes="(min-width: 1344px) 1280px, 100vw" className="object-cover" />
          </div>
        )}
      </div>
    </section>
  );
}

export function FaqSection({ faqs, phone }: { faqs: HomeSections['faqs']; phone?: string | null }) {
  if (!faqs.length) return null;

  const contact = phoneHref(phone);

  return (
    <section id="faq" className="section border-b-0 bg-linear-to-b from-tint/70 via-surface to-surface" aria-labelledby="faq-title">
      <div className="site-container">
        <h2 id="faq-title" className="section-heading mx-auto max-w-2xl text-center lg:text-5xl lg:tracking-[-1.2px]">
          Frequently asked questions
        </h2>
        <div className="mx-auto mt-7 grid max-w-2xl gap-2.5 lg:mt-10 lg:gap-3">
          {faqs.map(({ question, answer }, index) => (
            <details key={question} open={index === 0 ? true : undefined} className="group rounded-control border border-line bg-surface open:border-tint-line open:bg-tint/60">
              <summary className="card-title flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-control px-4 py-3 hover:text-tint-ink group-open:text-tint-ink sm:px-5 lg:min-h-16 lg:text-lg">
                <span className="min-w-0 wrap-anywhere">{question}</span>
                <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-subtle text-tint-ink group-open:bg-primary group-open:text-on-primary">
                  <Plus strokeWidth={1.75} className="size-4 group-open:hidden" />
                  <Minus strokeWidth={1.75} className="hidden size-4 group-open:block" />
                </span>
              </summary>
              <p className="mx-4 border-t border-tint-line/70 pt-3 pb-4 text-sm leading-6 wrap-anywhere text-secondary sm:mx-5 lg:pb-5 lg:text-base">
                {answer}
              </p>
            </details>
          ))}
        </div>
        {contact && (
          <div className="mt-5 flex justify-center lg:mt-6">
            <a href={contact} className="text-link inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-sm font-medium">
              <Phone aria-hidden="true" className="size-4" strokeWidth={1.75} />
              Ask reception
            </a>
          </div>
        )}
      </div>
    </section>
  );
}

export function FinalCallToAction({ site }: { site: SiteContent }) {
  const heading = site.cta?.heading?.trim() || 'Ready to schedule your visit?';
  const body = site.cta?.body?.trim() || 'See your booking options or call us during clinic hours.';

  return (
    <section className="bg-surface pb-10 lg:pb-16" aria-labelledby="cta-title">
      <div className="site-container">
        <div className="blue-panel relative overflow-hidden rounded-[18px] p-[28px] text-left lg:flex lg:min-h-[185px] lg:flex-row lg:items-center lg:justify-between lg:gap-8 lg:px-[44px] lg:py-[40px]">
          {/* Faint interlocking rings (infinity) watermark behind right-side buttons */}
          <svg
            aria-hidden="true"
            focusable="false"
            viewBox="0 0 480 260"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="pointer-events-none absolute top-1/2 -right-14 z-0 h-[185px] w-auto -translate-y-1/2 opacity-45 select-none md:-right-6 md:h-[220px] md:opacity-65 lg:-right-2 lg:h-[190%] lg:opacity-100"
          >
            {/* Continuous smooth interlocking infinity rings (exact 45-deg tangent arcs) */}
            <path
              d="M 179.2 69.2 A 86 86 0 1 0 179.2 190.8 L 300.8 69.2 A 86 86 0 1 1 300.8 190.8 Z"
              stroke="white"
              strokeOpacity="0.10"
              strokeWidth="58"
              strokeLinejoin="round"
            />
            {/* Subtle interlocking over-pass band */}
            <line
              x1="179.2"
              y1="69.2"
              x2="300.8"
              y2="190.8"
              stroke="white"
              strokeOpacity="0.04"
              strokeWidth="58"
            />
          </svg>

          <div className="relative z-10 max-w-[560px]">
            <h2
              id="cta-title"
              className="text-[28px] leading-[1.15] font-bold tracking-[-0.02em] text-on-primary lg:text-[36px]"
            >
              {heading}
            </h2>
            <p className="mt-2 text-[15px] leading-[1.6] text-white/85">
              {body}
            </p>
          </div>

          <div className="relative z-10 mt-6 flex w-full shrink-0 flex-col gap-[10px] min-[480px]:w-auto min-[480px]:flex-row lg:mt-0">
            <BookLink className="h-[44px] min-h-[44px] w-full whitespace-nowrap rounded-full bg-surface px-5 py-0 text-[15px] font-semibold leading-none text-primary hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white min-[480px]:w-auto" />
            <CallLink
              phone={site.clinic.phone}
              label={site.clinic.phone || 'Call now'}
              className="h-[44px] min-h-[44px] w-full whitespace-nowrap rounded-full border border-white/45 bg-transparent px-5 py-0 text-[15px] font-semibold leading-none text-on-primary tabular-nums hover:border-white/75 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white min-[480px]:w-auto [&>svg]:text-on-primary"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
