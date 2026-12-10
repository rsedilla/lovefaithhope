import data from './public-pages.json';
import { HAS_STORIES } from './stories';

export interface PublicPage {
  readonly path: string;
  readonly sitemap: boolean;
  readonly priority: number;
  readonly offlineLabel?: string;
  /** Built only when there is at least one approved parent story (scripts/gating.mjs). */
  readonly needsStories?: boolean;
}

/** SKILL.md §9.5: one list for the sitemap, the service worker and the offline page. */
export const PUBLIC_PAGES: readonly PublicPage[] = (data.pages as readonly PublicPage[]).filter((p) => !p.needsStories || HAS_STORIES);
