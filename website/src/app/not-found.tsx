import Link from 'next/link';
import { BookLink, CallLink } from '@/components/site-actions';
import { SiteFooter, SiteHeader } from '@/components/site-shell';
import { getSite } from '@/content/site.server';

export default async function NotFound() {
  const site = await getSite();
  return (
    <>
      <SiteHeader site={site} />
      <main id="main" tabIndex={-1} className="section">
        <div className="site-container section-stack max-w-faq">
          <h1 className="text-hero-small font-semibold lg:text-hero-large">Page not found</h1>
          <p className="text-secondary">The page you’re looking for may have moved or been removed.</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/" className="action action-secondary">Back to home</Link>
            <BookLink />
            <CallLink phone={site.clinic.phone} label="Call the clinic" />
          </div>
        </div>
      </main>
      <SiteFooter site={site} />
    </>
  );
}
