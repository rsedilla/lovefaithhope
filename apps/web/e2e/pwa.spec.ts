import { type BrowserContext, type Page, expect, test } from '@playwright/test';
import { createParent, createStaff, ownClientIp } from './account-kit';
import { signInFamily } from './children-kit';
import { hiddenFocus, shot } from './helpers';
import { signInStaff } from './schedule-kit';

// PWA checks (SKILL.md §9): manifest, service worker scope, the precache never holds /api/
// or private paths, and offline navigation to a page that isn't saved shows /offline.

test.describe.configure({ mode: 'serial' });

test('manifest values (§9.1–9.2)', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m).toMatchObject({ id: '/', scope: '/', start_url: '/', display: 'standalone', theme_color: '#4A6463', background_color: '#FBF7F2' });
  const sizes = m.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`);
  expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']));
  expect((await request.get('/icons/apple-touch-icon.png')).ok()).toBe(true);
});

test('sw.js is served with no-cache and the site sends the security headers', async ({ request }) => {
  const sw = await request.get('/sw.js');
  expect(sw.headers()['cache-control']).toBe('no-cache');
  const home = await request.get('/');
  const h = home.headers();
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
});

test('offline: saved pages open, other pages show /offline, nothing private cached', async ({ page, context }, info) => {
  await page.goto('/');
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.active?.state;
  });
  // Wait until the precache is filled.
  await expect
    .poll(async () => page.evaluate(async () => (await caches.keys()).length), { timeout: 20_000 })
    .toBeGreaterThan(0);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
    }
    return urls;
  });
  expect(cached).toContain('/offline');
  expect(cached).toContain('/services');
  expect(cached.filter((u) => /^\/(api|portal|staff|account|sign-in|sign-up)(\/|$)/.test(u))).toEqual([]);

  // Only the worker's two caches exist (sw/sw.ts): the precache and public images.
  const names = await page.evaluate(async () => caches.keys());
  expect(names.filter((n) => n !== 'lfh-precache-v1' && n !== 'lfh-images')).toEqual([]);

  await context.setOffline(true);
  await page.goto('/fees');
  await expect(page.locator('h1')).toHaveText('Fees and questions');
  // Ignored query values (?service=, utm_) still open the saved page.
  await page.goto('/request?service=aac&utm_source=test');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('h1')).not.toHaveText("You're offline");
  await page.goto('/portal');
  await expect(page.locator('h1')).toHaveText("You're offline");
  await shot(page, info, '39-offline-fallback-from-service-worker');
  await context.setOffline(false);
});

/** A new release: /sw.js now gives /offline another revision (scripts/serve.mjs test hook). */
async function newRelease(page: Page, context: BrowserContext, baseURL: string): Promise<void> {
  await context.addCookies([{ name: 'lfh-sw-test-rev', value: 'e2e-update', url: baseURL }]);
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
  });
}

test('update: a new release waits, the bar offers Refresh, and old precache entries go (§9.12)', async ({ page, context, baseURL }, info) => {
  /** The precache keys for /offline, as path + query. */
  const offlineKeys = () =>
    page.evaluate(async () => {
      const cache = await caches.open('lfh-precache-v1');
      return (await cache.keys())
        .map((r) => new URL(r.url))
        .filter((u) => u.pathname === '/offline')
        .map((u) => u.pathname + u.search);
    });

  // First visit: the current release installs and fills the precache.
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect.poll(offlineKeys, { timeout: 20_000 }).toHaveLength(1);
  const [oldKey] = await offlineKeys();
  expect(oldKey).toMatch(/^\/offline\?__rev=/);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const bar = page.locator('.update-bar');
  await expect(bar).toBeHidden();

  await newRelease(page, context, baseURL!);

  // The new worker waits (no skipWaiting by itself): the page offers the refresh, old entries stay.
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await expect(bar).toContainText('A new version is ready.');
  expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(true);
  expect(await offlineKeys()).toContain(oldKey);
  await shot(page, info, '40-update-ready');

  // Refresh reloads the page, so the bar waits while the request form holds answers, and comes back after.
  await page.getByRole('link', { name: 'Request an assessment' }).first().click();
  await expect(page.locator('#who-child')).toBeVisible();
  await expect(bar).toBeVisible();
  await page.locator('#who-child').check();
  await expect(bar).toBeHidden();
  await page.getByRole('link', { name: /Speech Therapy e-Clinic, home/ }).click();
  await expect(bar).toBeVisible();

  // Keyboard focus never stops behind the bar, also with very large text, when it takes more room (WCAG 2.4.11).
  const size = page.viewportSize()!;
  for (const [width, height] of [[195, 422], [260, 563], [320, 568], [390, 500], [683, 450]] as const) {
    await page.setViewportSize({ width, height });
    for (const url of ['/offline', '/sign-in', '/', '/services', '/request']) { // the first two have no phone bar
      await page.goto(url, { waitUntil: 'load' });
      await expect(bar).toBeVisible();
      expect.soft(await hiddenFocus(page), `${url} at ${width}px`).toEqual([]);
    }
  }
  await page.setViewportSize(size);

  // Refresh: the waiting worker takes over, the page reloads, and the old revision is removed.
  const reloaded = page.waitForEvent('load');
  await bar.getByRole('button', { name: 'Refresh' }).click();
  await reloaded;
  await expect.poll(offlineKeys, { timeout: 20_000 }).toEqual(['/offline?__rev=e2e-update']);
  await expect
    .poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting), { timeout: 20_000 })
    .toBe(false);
  await expect(page.locator('h1')).toBeVisible();
  await expect(bar).toBeHidden();
});

// A menu that is fixed or scrolls by itself gets no help from the page's own scroll room (WCAG 2.4.11).
const SIZES = [[195, 422], [320, 568], [390, 844], [390, 500], [683, 320]] as const;

for (const who of ['family', 'staff'] as const) {
  test(`update: the bar covers nothing in the ${who} menu; "Sign out" can be reached and used`, async ({ page, context, baseURL }, info) => {
    await ownClientIp(context);
    if (who === 'family') await signInFamily(page, (await createParent()).email);
    else await signInStaff(page, await createStaff('admin'));
    const home = page.url();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await newRelease(page, context, baseURL!);
    const bar = page.locator('.update-bar');
    await expect(bar).toBeVisible({ timeout: 20_000 });

    const drawer = page.locator('.drawer');
    const open = async () => {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await expect(drawer).toBeFocused();
    };
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.goto(home, { waitUntil: 'networkidle' });
      await expect(bar).toBeVisible();
      await open();
      if (width === 390 && height === 844) await shot(page, info, `41-${who}-menu-update-bar`, false);
      expect.soft(await hiddenFocus(page, '.drawer'), `focus at ${width}x${height}`).toEqual([]);
      // A trial click scrolls to each item and checks that a real one would land on it, not on the bar.
      for (const item of await drawer.locator('a, button').all()) await item.click({ trial: true, timeout: 5_000 });
    }
    await drawer.getByRole('button', { name: 'Sign out' }).click({ timeout: 5_000 });
    await page.waitForURL((url) => url.pathname === '/');
    expect((await page.request.get('/api/v1/auth/session')).status()).toBe(401);
  });
}

test('update: the bar covers nothing in the public Menu', async ({ page, context, baseURL }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await newRelease(page, context, baseURL!);
  await expect(page.locator('.update-bar')).toBeVisible({ timeout: 20_000 });
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('.update-bar')).toBeVisible();
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    expect.soft(await hiddenFocus(page, '#m-menu'), `focus at ${width}x${height}`).toEqual([]);
    for (const item of await page.locator('#m-menu a').all()) await item.click({ trial: true, timeout: 5_000 });
  }
});

test('iPhone Safari: Add to Home Screen guide from the footer (§9.13)', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'Phone only');
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();
  await page.goto('/', { waitUntil: 'networkidle' });
  const link = page.getByRole('button', { name: 'Add to Home Screen' });
  await link.click();
  const sheet = page.getByRole('dialog', { name: /Add Love Faith Hope to your Home Screen/ });
  await expect(sheet).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
  await shot(page, info, '38-iphone-add-to-home-screen', false);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(link).toBeFocused();
  await context.close();
});

test('other browsers show no Add to Home Screen item on the first page', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Add to Home Screen' })).toHaveCount(0);
});
