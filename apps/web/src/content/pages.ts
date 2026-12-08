import data from './public-pages.json';

export interface PublicPage {
  readonly path: string;
  readonly sitemap: boolean;
  readonly priority: number;
  readonly offlineLabel?: string;
}

/** SKILL.md §9.5: one list for the sitemap, the service worker and the offline page. */
export const PUBLIC_PAGES: readonly PublicPage[] = data.pages;
