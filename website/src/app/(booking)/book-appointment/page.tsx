import Link from 'next/link';
import { Suspense } from 'react';
import { BookingForm } from '@/booking/booking-form';
import { bookingDates, bookingOptions, testSiteKey } from '@/booking/details';
import { CallLink } from '@/components/site-actions';
import { SiteHeader } from '@/components/site-shell';
import { phoneHref } from '@/content/public-details';
import { pageMetadata } from '@/content/seo';
import { getSite } from '@/content/site';

export const metadata = pageMetadata(getSite(), 'booking', '/book-appointment');

export default function BookingPage() {
  const site = getSite();
  const { clinic } = site;
  const { services, dentists, insurance, consent } = bookingOptions(site);
  const dates = bookingDates(site.hours);
  const mockEnabled = process.env.NODE_ENV === 'development';
  const canBook = mockEnabled && services.length > 0 && dates.some(({ availability }) => !availability) && consent;

  return (
    <>
      <SiteHeader site={site} booking />
      <main id="main" tabIndex={-1} className={`site-container py-6 lg:py-8 ${canBook ? 'max-w-6xl' : 'max-w-lg'}`}>
        <div className="mb-4 flex flex-col gap-1">
          <h1 className="text-hero-small font-semibold">Book an appointment</h1>
          {canBook && <p className="text-secondary">Send us a request and we will confirm by SMS or phone.</p>}
        </div>
        {canBook ? (
          <Suspense fallback={<p role="status" className="text-secondary">Loading booking form…</p>}>
            <BookingForm
              services={services}
              dentists={dentists}
              insurance={insurance}
              dates={dates}
              consent={consent}
              siteKey={process.env.TURNSTILE_TEST_SITE_KEY || testSiteKey}
            />
          </Suspense>
        ) : (
          <div className="card flex flex-col items-start gap-4 p-4">
            <p className="text-secondary">
              {phoneHref(clinic.phone)
                ? 'Call reception to find an appointment time that works for you.'
                : 'Booking is temporarily unavailable. Check the clinic’s contact information on the home page.'}
            </p>
            <CallLink phone={clinic.phone} label={`Call ${clinic.phone}`} />
            <Link href="/" className="text-link">Back to home</Link>
          </div>
        )}
      </main>
    </>
  );
}
