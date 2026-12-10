import Link from 'next/link';
import { CallLink } from '@/components/site-actions';
import { SiteHeader } from '@/components/site-shell';
import { phoneHref } from '@/content/public-details';
import { pageMetadata } from '@/content/seo';
import { getSite } from '@/content/site';

export const metadata = pageMetadata(getSite(), 'booking', '/book-appointment');

export default function BookingPage() {
  const site = getSite();
  const { clinic } = site;
  const canCall = Boolean(phoneHref(clinic.phone));
  return (
    <>
      <SiteHeader site={site} booking />
      <main id="main" tabIndex={-1} className="site-container max-w-lg py-6 lg:py-12">
        <h1 className="text-hero-small font-semibold">Book an appointment</h1>
        <div className="card mt-6 flex flex-col items-start gap-4 p-4">
          <p className="text-secondary">
            {canCall
              ? 'Call reception to find an appointment time that works for you.'
              : 'Booking is temporarily unavailable. Check the clinic’s contact information on the home page.'}
          </p>
          <CallLink phone={clinic.phone} label={`Call ${clinic.phone}`} />
          <Link href="/" className="text-link">Back to home</Link>
        </div>
      </main>
    </>
  );
}
