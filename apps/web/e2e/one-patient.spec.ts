import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';

// One patient per session (SKILL.md §5.30, ADR 0019): the Dyad and Play Group services are gone
// from the public site. Their old addresses show the 404 page, no page links to them or names
// them, and the sitemap, the service worker's page cache and the services page list the same
// service pages (§9.5, §9.7). This file names the removed services on purpose, to prove they
// are gone.

const REMOVED_ROUTES = ['/services/play-group', '/services/socialization-dyad'] as const;
const REMOVED_HREF = /play-?group|dyad/i;
const REMOVED_TEXT = /dyad|play ?group/i;
const OWN_404 = 'error: Failed to load resource: the server responded with a status of 404 (Not Found)';
const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/launch-1-one-patient', import.meta.url));

interface PublicPage {
  readonly path: string;
  readonly sitemap: boolean;
}
const PAGES: readonly PublicPage[] = (
  JSON.parse(readFileSync(new URL('../src/content/public-pages.json', import.meta.url), 'utf8')) as {
    pages: PublicPage[];
  }
).pages;

const servicePaths = (paths: readonly string[]) => [...new Set(paths.filter((p) => p.startsWith('/services/')))].sort();

for (const route of REMOVED_ROUTES) {
  for (const url of [route, `${route}.html`]) {
    test(`removed service address ${url} shows the 404 page`, async ({ page }) => {
      const problems = watchConsole(page);
      const res = await page.goto(url, { waitUntil: 'networkidle' });
      expect(res?.status()).toBe(404);
      await expect(page.locator('h1')).toHaveText("We can't find this page");
      expect(problems.filter((p) => p !== OWN_404), 'console errors').toEqual([]);
    });
  }
}

test('no page links to or names a removed service', async ({ page }) => {
  for (const url of [...PAGES.map((p) => p.path), '/offline', '/this-page-does-not-exist']) {
    await page.goto(url, { waitUntil: 'networkidle' });
    const hrefs = await page.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    expect(hrefs.filter((h) => REMOVED_HREF.test(h)), `${url} links`).toEqual([]);
    // textContent also covers closed menus and hidden picker cards.
    expect(await page.locator('body').textContent(), `${url} text`).not.toMatch(REMOVED_TEXT);
    const alts = await page.locator('img[alt]').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('alt') ?? ''));
    expect(alts.filter((a) => REMOVED_TEXT.test(a)), `${url} alt text`).toEqual([]);
  }
});

test('the request form offers only the remaining services, and ignores a removed one in the link', async ({ page }) => {
  await page.goto('/request?service=dyad', { waitUntil: 'networkidle' });
  const select = page.getByLabel('Which service are you asking about?');
  await expect(select).toHaveValue('');
  const values = await select.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(values).toEqual(['', 'unsure', 'coaching', 'speech', 'aac']);
});

test('sitemap, service worker page cache and services page list the same service pages (§9.5)', async ({ page, request }) => {
  const expected = servicePaths(PAGES.map((p) => p.path));
  expect(expected.filter((p) => REMOVED_HREF.test(p))).toEqual([]);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  const sitemapPaths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname);
  expect(servicePaths(sitemapPaths)).toEqual(expected);
  expect(sitemap).not.toMatch(REMOVED_HREF);

  const sw = await (await request.get('/sw.js')).text();
  const precached = [...sw.matchAll(/"url":"([^"]+)"/g)].map((m) => m[1]!);
  expect(servicePaths(precached)).toEqual(expected);
  expect(precached.filter((u) => REMOVED_HREF.test(u))).toEqual([]);

  await page.goto('/services', { waitUntil: 'networkidle' });
  const cards = await page.locator('.services .svc h3 a').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  expect(servicePaths(cards)).toEqual(expected);
});

// Screenshots of the changed pages for the owner and QA (SKILL.md §15.12).
const CHANGED: readonly (readonly [string, string])[] = [
  ['01-home', '/'],
  ['02-services', '/services'],
  ['03-fees-faq', '/fees'],
  ['04-request-form', '/request'],
];
for (const [name, url] of CHANGED) {
  test(`changed page ${url}: axe, no console errors, screenshot`, async ({ page }, info) => {
    const problems = watchConsole(page);
    await page.goto(url, { waitUntil: 'networkidle' });
    await expectNoAxeViolations(page);
    await shot(page, info, name, true, SHOTS);
    expect(problems, 'console errors').toEqual([]);
  });
}

test('home picker, child 13 to 17: AAC only, with the flagged note', async ({ page }, info) => {
  const problems = watchConsole(page);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('#who-h').scrollIntoViewIfNeeded();
  await page.getByRole('radio', { name: 'My child' }).check();
  await page.getByRole('radio', { name: '13 to 17' }).check();
  const result = page.locator('.picker-result');
  await expect(result).toContainText('1 service for ages 13 to 17.');
  await expect(result).toContainText('NEEDS CLINIC APPROVAL');
  await expect(page.locator('.services .svc:not([hidden])')).toHaveCount(1);
  await expect(page.locator('.services .svc[data-svc="aac"]')).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, '05-home-picker-13-to-17', true, SHOTS);
  expect(problems).toEqual([]);
});

test('fees FAQ: the online answer stays flagged NEEDS SLP APPROVAL (§14.1, §14.13)', async ({ page }) => {
  await page.goto('/fees', { waitUntil: 'networkidle' });
  const line = page.locator('p', { hasText: 'Our services can also be done online by Zoom.' });
  await expect(line).toHaveCount(1);
  await expect(line.locator('.flag')).toHaveText('NEEDS SLP APPROVAL');
});
