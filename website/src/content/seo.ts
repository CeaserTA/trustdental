import type { Metadata } from 'next';
import { clinicName, getHomeSections, hoursLabel, phoneHref } from './public-details';
import type { SiteContent, SitePage } from './site';

export const siteOrigin = new URL(process.env.SITE_URL || 'http://localhost:3000');
export const shareImagePath = '/share-image';
export const defaultIconPath = '/images/trust-dental-logo.png';
export const sitemapPaths = ['/', '/book-appointment', '/privacy'] as const;

const defaultMetadata: Record<SitePage, { title: string; description: string }> = {
  home: { title: 'Family dental care', description: 'Explore dental services, opening hours and appointment options.' },
  booking: { title: 'Book an appointment', description: 'Contact the clinic to arrange an appointment.' },
  booking_received: { title: 'Booking request received', description: 'Confirmation that the clinic received your appointment request.' },
  privacy: { title: 'Privacy notice', description: 'Learn how the clinic handles information when you arrange a visit.' },
  not_found: { title: 'Page not found', description: 'Find your way back to the clinic website.' },
};

export function pageMetadata(site: SiteContent, page: SitePage, path?: string): Metadata {
  const name = clinicName(site);
  const copy = site.search_settings?.[page];
  const title = copy?.title?.trim() || `${defaultMetadata[page].title} | ${name}`;
  const description = copy?.description?.trim() || defaultMetadata[page].description;
  const index = page !== 'not_found' && page !== 'booking_received';
  const image = { url: shareImagePath, width: 1200, height: 630, alt: name };

  return {
    metadataBase: siteOrigin,
    title,
    description,
    alternates: path ? { canonical: path } : undefined,
    robots: { index, follow: true },
    openGraph: { title, description, siteName: name, type: 'website', url: path, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
    icons: {
      icon: { url: site.clinic.favicon_url?.trim() || defaultIconPath, type: 'image/png' },
      apple: { url: site.clinic.favicon_url?.trim() || defaultIconPath, type: 'image/png' },
    },
  };
}

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function homeStructuredData(site: SiteContent, sections: ReturnType<typeof getHomeSections>) {
  const [latitude, longitude] = sections.map.coordinates?.split(',').map(Number) ?? [];
  const openingHoursSpecification = site.hours?.weekly?.flatMap((entry) =>
    hoursLabel(entry) && !entry.closed && days[entry.day]
      ? [{
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: `https://schema.org/${days[entry.day]}`,
        opens: entry.opens,
        closes: entry.closes,
      }]
      : [],
  );
  const clinic = {
    '@type': 'Dentist',
    '@id': new URL('/#clinic', siteOrigin).href,
    name: clinicName(site),
    url: siteOrigin.href,
    telephone: phoneHref(site.clinic.phone)?.slice(4),
    address: site.clinic.address?.trim()
      ? { '@type': 'PostalAddress', streetAddress: site.clinic.address.trim(), addressCountry: 'UG' }
      : undefined,
    geo: latitude !== undefined && longitude !== undefined ? { '@type': 'GeoCoordinates', latitude, longitude } : undefined,
    hasMap: sections.map.directions,
    openingHoursSpecification: openingHoursSpecification?.length ? openingHoursSpecification : undefined,
  };
  const faq = {
    '@type': 'FAQPage',
    '@id': new URL('/#faq', siteOrigin).href,
    mainEntity: sections.faqs.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };

  return { '@context': 'https://schema.org', '@graph': sections.faqs.length ? [clinic, faq] : [clinic] };
}
