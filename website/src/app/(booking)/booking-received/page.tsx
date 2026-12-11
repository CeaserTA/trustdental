import { BookingReceipt } from '@/booking/receipt';
import { SiteHeader } from '@/components/site-shell';
import { pageMetadata } from '@/content/seo';
import { getSite } from '@/content/site.server';

export const revalidate = 300;

export async function generateMetadata() {
  return pageMetadata(await getSite(), 'booking_received', '/booking-received');
}

export default async function BookingReceivedPage() {
  const site = await getSite();
  return (
    <>
      <SiteHeader site={site} receipt />
      <main id="main" tabIndex={-1} className="mx-auto grid min-h-[calc(100dvh-80px)] max-w-lg place-items-center px-4 py-8">
        <BookingReceipt phone={site.clinic.phone} />
      </main>
    </>
  );
}
