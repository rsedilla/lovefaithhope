// What the service worker precaches (SKILL.md §9.4–9.7). Shared by build-sw.mjs and its test.
import { readFileSync } from 'node:fs';
import { pageIsBuilt } from './gating.mjs';

const pagesFile = new URL('../src/content/public-pages.json', import.meta.url);

/** The one public-page list (§9.5) plus the offline page, without pages this build leaves out (gating.mjs). */
export function precachePagePaths() {
  const { pages } = JSON.parse(readFileSync(pagesFile, 'utf8'));
  return [...pages.filter((p) => pageIsBuilt(p)).map((p) => p.path), '/offline'];
}

/** "/" -> "index.html", "/about/story" -> "about/story.html" (next export, trailingSlash false). */
export function pageFile(path) {
  return path === '/' ? 'index.html' : `${path.slice(1)}.html`;
}

/** The reverse, for precache URLs that match how Caddy serves pages ("/about/story"). */
export function cleanUrl(file) {
  if (file === 'index.html') return '/';
  if (file.endsWith('.html')) return `/${file.slice(0, -'.html'.length)}`;
  return `/${file}`;
}

/** Files under out/ the worker may precache (globs relative to out/). */
export function globPatterns() {
  return [
    '_next/static/**/*.{js,css,woff2}',
    'icons/*.png',
    'manifest.webmanifest',
    ...precachePagePaths().map(pageFile),
  ];
}

/** §9.6–9.7: these must never be in the precache list. */
export const PRIVATE_PATHS = ['/api', '/portal', '/staff', '/account', '/sign-in', '/sign-up', '/forgot-password'];

export function isPrivate(url) {
  const path = new URL(url, 'https://x.invalid').pathname;
  return PRIVATE_PATHS.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}.`));
}

/** Throws if any precache URL is private. */
export function assertNoPrivateUrls(urls) {
  const bad = urls.filter(isPrivate);
  if (bad.length > 0) {
    throw new Error(`Private URLs in the precache list (SKILL.md §9.7): ${bad.join(', ')}`);
  }
  return urls;
}
