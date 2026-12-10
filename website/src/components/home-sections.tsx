import {
  AlignHorizontalSpaceAround, CalendarDays, ChevronDown, CircleCheck, ClipboardList, Clock3, Heart,
  Layers, MapPin, MessageSquareText, Plus, Send, ShieldCheck, Sun, Users,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { getClinicDate, getHomeSections, initials } from '@/content/public-details';
import type { SiteContent } from '@/content/site';
import { InsuranceMarquee } from './insurance-marquee';
import { BookLink, bookingPath, CallLink } from './site-actions';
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

const defaultSteps = [
  { title: 'Send a request', description: 'Choose a service and a preferred day and time.', icon: Send },
  { title: 'We confirm by SMS or phone', description: 'Reception will contact you to confirm your visit.', icon: MessageSquareText },
  { title: 'Visit us', description: 'Come to the clinic at your confirmed appointment time.', icon: MapPin },
];

type HomeSections = ReturnType<typeof getHomeSections>;

export function Hero({ site }: { site: SiteContent }) {
  const { hero, clinic, hours } = site;
  const title = hero?.headline?.trim() || clinic.tagline?.trim() || clinic.name?.trim() || 'Trust Dental';
  const highlights = (hero?.highlights ?? []).filter((item) => item.enabled && item.label.trim()).slice(0, 4);

  return (
    <section className="section bg-background">
      <div className="site-container grid items-center gap-4 lg:grid-cols-2 lg:gap-8">
        <div className="flex min-w-0 flex-col gap-4">
          <h1 className="text-hero-small font-semibold text-balance lg:text-hero-large">{title}</h1>
          {hero?.intro?.trim() && (
            <p className="max-w-xl text-pretty text-secondary lg:text-lg/7">{hero.intro}</p>
          )}
          <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:gap-3 lg:pt-1">
            <BookLink className="lg:px-6" />
            <CallLink phone={clinic.phone} className="lg:px-6" />
          </div>
          {highlights.length > 0 && (
            <ul className="grid grid-cols-2 gap-2 pt-1 text-xs lg:gap-x-4 lg:gap-y-3 lg:border-t lg:border-line lg:pt-3 lg:text-sm lg:font-medium">
              {highlights.map(({ label, icon }, index) => {
                const Icon = contentIcon(icon);
                return (
                  <li key={index} className="flex items-center gap-1 lg:gap-2">
                    <Icon aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0 text-primary" />
                    {label}
                  </li>
                );
              })}
            </ul>
          )}
          <TodayHours hours={hours} dateAtRender={getClinicDate()} phone={clinic.phone} />
        </div>
        <div className="relative aspect-[16/10] overflow-hidden rounded-control border border-tint-line bg-tint lg:aspect-[4/3]">
          {hero?.image_url && (
            <Image
              src={hero.image_url}
              alt={hero.image_alt?.trim() || ''}
              fill
              preload
              sizes="(min-width: 1152px) 536px, (min-width: 1024px) 50vw, 100vw"
              className="object-cover"
            />
          )}
        </div>
      </div>
    </section>
  );
}

export function ServiceSection({ services }: { services: HomeSections['services'] }) {
  if (!services.length) return null;

  return (
    <section id="services" className="section bg-surface" aria-labelledby="services-title">
      <div className="site-container section-stack">
        <h2 id="services-title" className="section-heading">Services</h2>
        <ul className="grid grid-cols-1 gap-3 min-[22.5rem]:grid-cols-2 lg:grid-cols-4 lg:gap-4">
          {services.map((service) => {
            const Icon = contentIcon(service.icon);
            return (
              <li key={service.id}>
                <Link
                  href={{ pathname: bookingPath, query: { service_id: service.id } }}
                  className="card flex h-full min-h-12 flex-col gap-1 p-3 transition-colors hover:border-primary lg:gap-2 lg:p-6"
                >
                  <div className="flex items-start gap-2">
                    <Icon aria-hidden="true" strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-primary lg:size-5" />
                    <h3 className="text-sm font-semibold wrap-anywhere lg:text-base lg:tracking-[-0.1px]">{service.name}</h3>
                  </div>
                  {service.public_description?.trim() && (
                    <p className="text-sm text-secondary lg:text-base">{service.public_description}</p>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export function BookingSteps({ steps }: { steps: SiteContent['booking_steps'] }) {
  return (
    <section className="section bg-background" aria-labelledby="steps-title">
      <div className="site-container section-stack">
        <h2 id="steps-title" className="section-heading">How booking works</h2>
        <ol className="grid gap-3 md:grid-cols-3 md:gap-6">
          {defaultSteps.map(({ title, description, icon: Icon }, index) => (
            <li key={title} className="card flex items-start gap-3 p-4 md:flex-col md:p-6">
              <span className="grid size-10 shrink-0 place-items-center rounded-control border border-tint-line bg-tint text-primary lg:size-12">
                <Icon aria-hidden="true" className="size-4 lg:size-5" strokeWidth={1.75} />
              </span>
              <div className="flex flex-col gap-1 md:gap-2">
                <h3 className="card-title">{index + 1}. {steps?.[index]?.title?.trim() || title}</h3>
                <p className="text-sm text-secondary lg:text-base">{steps?.[index]?.description?.trim() || description}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function DentistSection({ dentists }: { dentists: HomeSections['dentists'] }) {
  if (!dentists.length) return null;

  return (
    <section id="dentists" className="section bg-surface" aria-labelledby="dentists-title">
      <div className="site-container section-stack">
        <h2 id="dentists-title" className="section-heading">Our dentists</h2>
        <ul className="grid gap-4 md:grid-cols-3 md:gap-6">
          {dentists.map((dentist) => (
            <li key={dentist.id} className="card flex flex-col gap-3 p-4 lg:p-6">
              <div className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-control border border-line bg-background">
                {dentist.photo_url ? (
                  <Image
                    src={dentist.photo_url}
                    alt={dentist.photo_alt?.trim() || dentist.name}
                    fill
                    sizes="(min-width: 1152px) 302px, (min-width: 768px) 30vw, 100vw"
                    className="object-cover object-top"
                  />
                ) : (
                  <span aria-hidden="true" className="grid size-14 place-items-center rounded-control border border-line bg-surface text-xl font-semibold text-secondary">
                    {initials(dentist.name)}
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <h3 className="card-title">{dentist.name}</h3>
                {dentist.specialty?.trim() && <p className="text-sm text-primary">{dentist.specialty}</p>}
                {dentist.public_bio?.trim() && <p className="text-sm text-secondary lg:text-base">{dentist.public_bio}</p>}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function InsuranceSection({ partners, intro, phone }: {
  partners: HomeSections['insurance'];
  intro?: string | null;
  phone?: string | null;
}) {
  if (!partners.length) return null;

  return (
    <section id="insurance" className="border-b border-line bg-background py-6 lg:py-8" aria-labelledby="insurance-title">
      <div className="site-container mb-4 flex flex-col gap-1 lg:mb-6 lg:items-center lg:gap-2 lg:text-center">
        <h2 id="insurance-title" className="section-heading">Accepted insurance</h2>
        <p className="text-sm text-secondary lg:text-base">
          {intro?.trim() || 'Not sure if your plan is covered? Call us and we will check before your visit.'}
        </p>
      </div>
      <InsuranceMarquee partners={partners} />
      {phone && (
        <div className="site-container mt-4 flex justify-center lg:mt-6">
          <CallLink phone={phone} label="Verify my insurance" className="w-full lg:w-auto" />
        </div>
      )}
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
  const hasReceptionPhoto = Boolean(hasLocation && clinic.reception_image_url);
  const hourSpan = hasLocation ? (hasReceptionPhoto ? 'lg:col-span-5' : 'lg:col-span-6') : 'lg:col-span-12';
  const locationSpan = hours.length ? (hasReceptionPhoto ? 'lg:col-span-4' : 'lg:col-span-6') :
    (hasReceptionPhoto ? 'lg:col-span-9' : 'lg:col-span-12');

  return (
    <section id="hours" className="section bg-surface" aria-labelledby="hours-title">
      <div className="site-container section-stack">
        <h2 id="hours-title" className="section-heading">Opening hours and location</h2>
        <div className="grid gap-4 lg:grid-cols-12 lg:gap-6">
          {hours.length > 0 && (
            <div className={`card overflow-hidden ${hourSpan}`}>
              <table className="w-full text-left">
                <caption className="sr-only">Weekly clinic hours</caption>
                <thead className="bg-subtle text-sm text-secondary">
                  <tr><th scope="col" className="px-4 py-3 font-medium">Day</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Hours</th></tr>
                </thead>
                <tbody className="divide-y divide-line border-t border-line">
                  {hours.map(({ day, label }) => (
                    <tr key={day}>
                      <th scope="row" className="px-4 py-3 font-normal">{day}</th>
                      <td className="px-4 py-3 text-right tabular-nums">{label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {hasReceptionPhoto && clinic.reception_image_url && (
            <div className="relative aspect-[16/10] min-h-0 overflow-hidden rounded-control border border-line bg-background lg:order-2 lg:col-span-3 lg:aspect-auto lg:min-h-[200px]">
              <Image src={clinic.reception_image_url} alt={clinic.reception_image_alt?.trim() || ''} fill sizes="(min-width: 1024px) 25vw, 100vw" className="object-cover" />
            </div>
          )}
          {hasLocation && (
            <div className={`card flex flex-col items-start justify-between gap-4 p-4 lg:p-6 ${locationSpan}`}>
              <div className="flex items-start gap-3">
                <MapPin aria-hidden="true" className="mt-0.5 shrink-0 text-primary" size={20} strokeWidth={1.75} />
                <div className="flex flex-col gap-1">
                  <h3 className="card-title">{clinic.name?.trim() || 'Trust Dental'}</h3>
                  {clinic.address?.trim() && <address className="text-secondary not-italic">{clinic.address}</address>}
                  {clinic.address_note?.trim() && <p className="text-sm text-secondary">{clinic.address_note}</p>}
                </div>
              </div>
              {map.directions && <a className="action action-secondary w-full text-primary lg:w-auto" href={map.directions}>Get directions</a>}
            </div>
          )}
          {map.embed && (
            <iframe
              className="min-h-64 w-full rounded-control border border-line lg:order-3 lg:col-span-12"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              title="Map showing the clinic location"
              src={map.embed}
            />
          )}
        </div>
      </div>
    </section>
  );
}

export function FaqSection({ faqs }: { faqs: HomeSections['faqs'] }) {
  if (!faqs.length) return null;

  return (
    <section id="faq" className="section bg-background" aria-labelledby="faq-title">
      <div className="site-container section-stack max-w-faq">
        <h2 id="faq-title" className="section-heading">Frequently asked questions</h2>
        <div className="flex flex-col gap-3">
          {faqs.map(({ question, answer }, index) => (
            <details key={question} open={index === 0 ? true : undefined} className="card group px-4">
              <summary className="card-title flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-control py-4 lg:gap-3">
                {question}
                <ChevronDown aria-hidden="true" strokeWidth={1.75} className="size-4 shrink-0 text-secondary group-open:rotate-180 lg:size-5" />
              </summary>
              <p className="border-t border-line pt-2 pb-4 text-sm text-secondary lg:pt-3 lg:text-base">{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinalCallToAction({ site }: { site: SiteContent }) {
  return (
    <section className="border-b border-line bg-surface py-6 lg:py-8">
      <div className="site-container flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex flex-col gap-2">
          <h2 className="section-heading">{site.cta?.heading?.trim() || 'Ready to schedule your visit?'}</h2>
          {site.cta?.body?.trim() && <p className="text-secondary">{site.cta.body}</p>}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row lg:shrink-0">
          <BookLink className="lg:px-6" />
          <CallLink phone={site.clinic.phone} label={site.clinic.phone || 'Call now'} className="tabular-nums" />
        </div>
      </div>
    </section>
  );
}
