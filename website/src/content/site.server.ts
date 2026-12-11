import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { publicApiOrigin, publicApiPath, siteContentTag } from './public-api';
import type { SiteContent } from './site';
import localSite from './site.json';

function media(url: string | null | undefined, origin: string) {
  if (!url) return null;
  if (url.startsWith('/images/') && !url.includes('\\') && !url.includes('..')) return url;
  try {
    const image = new URL(url);
    return image.origin === origin && !image.username && !image.password && !image.search && !image.hash
      && /^\/api\/v1\/public\/media\/\d+$/.test(image.pathname) ? image.href : null;
  } catch {
    return null;
  }
}

const loadSite = unstable_cache(async (origin: string): Promise<SiteContent> => {
  const response = await fetch(origin + publicApiPath + '/site', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(3500),
  });
  if (!response.ok) throw new Error('Public site content is unavailable.');

  const site: SiteContent = await response.json();
  if (!site?.clinic || typeof site.clinic.name !== 'string' || !Array.isArray(site.hours?.weekly)
    || !Array.isArray(site.services) || !Array.isArray(site.dentists) || !Array.isArray(site.insurance_partners)
    || !Array.isArray(site.faqs)) {
    throw new Error('The public site response is incomplete.');
  }
  const { clinic, hero } = site;
  return {
    ...site,
    clinic: {
      ...clinic,
      logo_url: media(clinic.logo_url, origin),
      favicon_url: media(clinic.favicon_url, origin),
      reception_image_url: media(clinic.reception_image_url, origin),
    },
    hero: hero && {
      ...hero,
      image_url: media(hero.image_url, origin),
      second_image_url: media(hero.second_image_url, origin),
    },
    dentists: site.dentists.map((dentist) => ({ ...dentist, photo_url: media(dentist.photo_url, origin) })),
    insurance_partners: site.insurance_partners.map((partner) => ({ ...partner, logo_url: media(partner.logo_url, origin) })),
  };
}, [siteContentTag], { revalidate: 300, tags: [siteContentTag] });

export const getSiteResult = cache(async (): Promise<{ site: SiteContent; live: boolean }> => {
  const api = publicApiOrigin();
  if (api) {
    try {
      return { site: await loadSite(api.url.origin), live: true };
    } catch {
      // Keep a cold build usable. Failed refreshes leave the last successful cache entry intact.
    }
  }
  return { site: localSite, live: false };
});

export async function getSite() {
  return (await getSiteResult()).site;
}
