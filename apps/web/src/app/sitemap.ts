import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/content/clinic';
import { PUBLIC_PAGES } from '@/content/pages';

export const dynamic = 'force-static';

// Built from the one public-page list (SKILL.md §9.5). Pages marked sitemap: false (the empty
// testimonials page) and /offline are left out.
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.filter((p) => p.sitemap).map((p) => ({
    url: p.path === '/' ? SITE_URL : `${SITE_URL}${p.path}`,
    priority: p.priority,
  }));
}
