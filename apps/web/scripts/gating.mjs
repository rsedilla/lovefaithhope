// What a build leaves out (design/emc-style/spec-option-b.md §3.1; PRD FR-06; SKILL.md §1.8, §3.1, §14.6). Shared
// by postbuild-gating.mjs, precache.mjs and their tests. Must agree with src/lib/site.ts.
import { readFileSync } from 'node:fs';

const storiesFile = new URL('../src/content/stories.json', import.meta.url);

/** The account routes (SKILL.md §3): sign-in, sign-up, password reset, the parent portal and the staff area. */
export const ACCOUNT_ROUTES = ['sign-in', 'sign-up', 'forgot-password', 'portal', 'staff'];

/** True when at least one real, approved parent story exists (content/stories.json). */
export function hasStories() {
  const { stories } = JSON.parse(readFileSync(storiesFile, 'utf8'));
  return Array.isArray(stories) && stories.length > 0;
}

/** True for a production build: no samples, no staging-only pages; approval flags stay (src/lib/site.ts). */
export function isProductionBuild(env = process.env) {
  return env.NEXT_PUBLIC_LFH_SITE === 'production';
}

/**
 * Whether the build has accounts (sign-in, portal, staff). Launch 1 has no logins (SKILL.md §3.1), so a production
 * build has none unless NEXT_PUBLIC_LFH_ACCOUNTS=on; a staging build has them unless NEXT_PUBLIC_LFH_ACCOUNTS=off.
 */
export function accountsOn(env = process.env) {
  const v = env.NEXT_PUBLIC_LFH_ACCOUNTS;
  return v ? v === 'on' : !isProductionBuild(env);
}

const route = (r) => [`${r}.html`, `${r}.txt`, r];

/** Built files to delete. */
export function filesToRemove({ stories, production, accounts = !production }) {
  const out = [];
  if (!stories) out.push(...route('testimonials'));
  if (!accounts) for (const r of ACCOUNT_ROUTES) out.push(...route(r));
  else if (production) out.push(...route('staff/preview'));
  return out;
}

/** Whether a public-page entry is built (an entry with needsStories exists only when stories exist). */
export function pageIsBuilt(page, stories = hasStories()) {
  return !page.needsStories || stories;
}
