import { CallLink } from '@/components/site-actions';
import { SiteFooter, SiteHeader } from '@/components/site-shell';
import { pageMetadata } from '@/content/seo';
import { getSite } from '@/content/site.server';

export const revalidate = 300;

export async function generateMetadata() {
  return pageMetadata(await getSite(), 'privacy', '/privacy');
}

export default async function PrivacyPage() {
  const site = await getSite();
  const notice = site.privacy_notice;
  const sections = notice?.body?.filter(({ text }) => text.trim()) ?? [];

  return (
    <>
      <SiteHeader site={site} />
      <main id="main" tabIndex={-1} className="section">
        <div className="site-container section-stack max-w-faq">
          <h1 className="text-hero-small font-semibold lg:text-hero-large">Privacy notice</h1>
          {notice?.version && sections.length ? (
            <>
              <p className="text-sm text-secondary">Version {notice.version}</p>
              <div className="card flex flex-col gap-6 p-4 lg:p-6">
                {sections.map(({ heading, text }, index) => (
                  <div key={index} className="flex flex-col gap-2">
                    {heading?.trim() && <h2 className="card-title">{heading}</h2>}
                    <p className="whitespace-pre-line text-secondary">{text}</p>
                  </div>
                ))}
              </div>
              <div><CallLink phone={site.clinic.phone} label="Call the clinic" /></div>
            </>
          ) : (
            <div className="card flex flex-col items-start gap-4 p-4 lg:p-6">
              <p className="text-secondary">The privacy notice is temporarily unavailable.</p>
              <CallLink phone={site.clinic.phone} label="Call the clinic" />
            </div>
          )}
        </div>
      </main>
      <SiteFooter site={site} />
    </>
  );
}
