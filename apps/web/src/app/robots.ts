import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/content/clinic';

export const dynamic = 'force-static';

// Production robots.txt. Staging is kept out of search by Caddy (basic auth and
// X-Robots-Tag: noindex, SKILL.md §2.13), which also serves its own "Disallow: /" robots.txt.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/offline'] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
