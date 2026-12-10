import type { MetadataRoute } from 'next';
import { siteOrigin, sitemapPaths } from '@/content/seo';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapPaths.map((path) => ({ url: new URL(path, siteOrigin).href }));
}
