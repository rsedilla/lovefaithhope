// What a build leaves out (design/emc-style/spec-option-b.md §3.1; PRD FR-06; SKILL.md §1.8, §14.6). Shared by
// postbuild-gating.mjs, precache.mjs and their tests.
import { readFileSync } from 'node:fs';

const storiesFile = new URL('../src/content/stories.json', import.meta.url);

/** True when at least one real, approved parent story exists (content/stories.json). */
export function hasStories() {
  const { stories } = JSON.parse(readFileSync(storiesFile, 'utf8'));
  return Array.isArray(stories) && stories.length > 0;
}

/** True for a production build: no flags, no samples, no staging-only pages (src/lib/site.ts). */
export function isProductionBuild(env = process.env) {
  return env.NEXT_PUBLIC_LFH_SITE === 'production';
}

/** Built files to delete: the testimonials page when there are no stories; staging-only pages in production. */
export function filesToRemove({ stories, production }) {
  const out = [];
  if (!stories) out.push('testimonials.html', 'testimonials.txt', 'testimonials');
  if (production) out.push('staff/preview.html', 'staff/preview.txt', 'staff/preview');
  return out;
}

/** Whether a public-page entry is built (an entry with needsStories exists only when stories exist). */
export function pageIsBuilt(page, stories = hasStories()) {
  return !page.needsStories || stories;
}
