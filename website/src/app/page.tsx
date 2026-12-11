import { BookingSteps } from '@/components/booking-steps';
import {
  DentistSection, FaqSection, FinalCallToAction, Hero,
  HoursSection, InsuranceSection, ServiceSection,
} from '@/components/home-sections';
import { EmergencyStrip, MobileActions, SiteFooter, SiteHeader } from '@/components/site-shell';
import { getHomeSections } from '@/content/public-details';
import { homeStructuredData, pageMetadata } from '@/content/seo';
import { getSite } from '@/content/site.server';

export const revalidate = 300;

export async function generateMetadata() {
  return pageMetadata(await getSite(), 'home', '/');
}

export default async function HomePage() {
  const site = await getSite();
  const sections = getHomeSections(site);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: JSON.stringify(homeStructuredData(site, sections)).replace(/</g, '\\u003c'),
      }} />
      <EmergencyStrip site={site} />
      <SiteHeader site={site} />
      <main id="main" tabIndex={-1}>
        <Hero site={site} />
        <ServiceSection services={sections.services} />
        <BookingSteps steps={site.booking_steps} />
        <DentistSection dentists={sections.dentists} />
        <InsuranceSection partners={sections.insurance} intro={site.insurance?.intro} />
        <HoursSection site={site} hours={sections.hours} map={sections.map} hasLocation={sections.hasLocation} />
        <FaqSection faqs={sections.faqs} phone={site.clinic.phone} />
        <FinalCallToAction site={site} />
      </main>
      <SiteFooter site={site} home />
      <MobileActions site={site} />
    </>
  );
}
