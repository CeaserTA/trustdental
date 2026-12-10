import {
  BookingSteps, DentistSection, FaqSection, FinalCallToAction, Hero,
  HoursSection, InsuranceSection, ServiceSection,
} from '@/components/home-sections';
import { EmergencyStrip, MobileActions, SiteFooter, SiteHeader } from '@/components/site-shell';
import { getHomeSections } from '@/content/public-details';
import { homeStructuredData, pageMetadata } from '@/content/seo';
import { getSite } from '@/content/site';

export const metadata = pageMetadata(getSite(), 'home', '/');

export default function HomePage() {
  const site = getSite();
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
        <InsuranceSection partners={sections.insurance} intro={site.insurance?.intro} phone={site.clinic.phone} />
        <HoursSection site={site} hours={sections.hours} map={sections.map} hasLocation={sections.hasLocation} />
        <FaqSection faqs={sections.faqs} />
        <FinalCallToAction site={site} />
      </main>
      <SiteFooter site={site} home />
      <MobileActions site={site} />
    </>
  );
}
