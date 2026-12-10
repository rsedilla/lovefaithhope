import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/content/clinic';
import { PUBLIC_PAGES } from '@/content/pages';

export const dynamic = 'force-static';

// Built from the one public-page list (SKILL.md §9.5). /offline and pages this build leaves out (the
// testimonials page while there are no approved stories, content/pages.ts) are not listed.
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.filter((p) => p.sitemap).map((p) => ({
    url: p.path === '/' ? SITE_URL : `${SITE_URL}${p.path}`,
    priority: p.priority,
  }));
}
