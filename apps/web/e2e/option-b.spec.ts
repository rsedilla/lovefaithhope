import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Page, expect, test } from '@playwright/test';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';

// The Option B look (design/emc-style/spec-option-b.md; build plan step 1b). The hero carousel's keyboard order
// and reduced motion, parent stories hidden while there are none, the sign-in paste and error rules, a
// production build with no samples or account pages but with its approval flags, and the spec §8 checks automation can do: 3 px focus, 44 px targets,
// no sideways scrolling at 320 px and at 200 % zoom, forced colours. Synthetic data only (SKILL.md §1.3).

const PROD = 'http://localhost:8081';
const STORIES = (JSON.parse(readFileSync(new URL('../src/content/stories.json', import.meta.url), 'utf8')) as { stories: unknown[] })
  .stories;
const PUBLIC = (
  JSON.parse(readFileSync(new URL('../src/content/public-pages.json', import.meta.url), 'utf8')) as {
    pages: { path: string; needsStories?: boolean }[];
  }
).pages;

async function noSidewaysScroll(page: Page, label: string): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${label}: page scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
}

/** Every visible button and button-styled link in `scope` is at least 44 × 44 px (SKILL.md §13.4, spec §8). */
async function expectTargets(page: Page, scope = 'body'): Promise<void> {
  const small = await page.evaluate((sel) => {
    const out: string[] = [];
    const root = document.querySelector(sel);
    if (!root) return ['no scope'];
    for (const el of root.querySelectorAll<HTMLElement>('button, .btn, .icon-btn, .car-btn, .s-nav, .tile, .round-btn, .radio label')) {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || style.visibility === 'hidden') continue;
      if (el.closest('[aria-hidden="true"], .hp, .skip')) continue;
      if (r.height < 44 || r.width < 44) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  }, scope);
  expect(small, 'targets under 44 x 44 px').toEqual([]);
}

test.describe('hero carousel (spec §3.1)', () => {
  test('controls: Previous, dots, Next in Tab order; 48 px arrows, 44 px dots; no auto-advance, no Pause', async ({ page }, info) => {
    const problems = watchConsole(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    const car = page.getByRole('region', { name: 'Pictures of the clinic and our services' });
    await expect(car).toHaveAttribute('aria-roledescription', 'carousel');
    const prev = car.getByRole('button', { name: 'Previous slide' });
    const next = car.getByRole('button', { name: 'Next slide' });
    const dots = car.locator('.car-dots button');
    await expect(dots).toHaveCount(4);

    // Keyboard order: Previous, Slide 1..4, Next.
    await prev.focus();
    for (let i = 1; i <= 4; i += 1) {
      await page.keyboard.press('Tab');
      await expect(car.getByRole('button', { name: `Slide ${i} of 4` })).toBeFocused();
    }
    await page.keyboard.press('Tab');
    await expect(next).toBeFocused();
    const ring = await next.evaluate((el) => getComputedStyle(el).outlineWidth);
    expect(ring).toBe('3px');

    // Sizes.
    for (const b of [prev, next]) {
      const box = await b.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(48);
      expect(box!.height).toBeGreaterThanOrEqual(48);
    }
    for (let i = 0; i < 4; i += 1) {
      const box = await dots.nth(i).boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }

    // Live region is off until the visitor acts; the slide not shown is hidden from screen readers.
    const view = car.locator('.car-view');
    await expect(view).toHaveAttribute('aria-live', 'off');
    await expect(car.getByRole('button', { name: 'Slide 1 of 4' })).toHaveAttribute('aria-current', 'true');
    await expect(car.locator('.slide').nth(1)).toHaveAttribute('aria-hidden', 'true');
    await page.keyboard.press('Enter'); // on Next
    await expect(car.getByRole('button', { name: 'Slide 2 of 4' })).toHaveAttribute('aria-current', 'true');
    await expect(view).toHaveAttribute('aria-live', 'polite');
    await expect(car.locator('.car-count')).toHaveText('2 of 4');
    await expect(car.locator('.slide').nth(1)).not.toHaveAttribute('aria-hidden', 'true');
    // Wraps around both ways.
    await car.getByRole('button', { name: 'Slide 1 of 4' }).click();
    await prev.click();
    await expect(car.getByRole('button', { name: 'Slide 4 of 4' })).toHaveAttribute('aria-current', 'true');

    // Auto-advance is off: nothing moves by itself, and there is no Pause button.
    await page.waitForTimeout(7000);
    await expect(car.getByRole('button', { name: 'Slide 4 of 4' })).toHaveAttribute('aria-current', 'true');
    await expect(car.getByRole('button', { name: /pause/i })).toHaveCount(0);
    // Every slide has its own alt text.
    await expect(car.locator('.slide svg[role="img"][aria-label]')).toHaveCount(4);
    await expectNoAxeViolations(page);
    await shot(page, info, '01b-home-carousel-slide-4', false);
    expect(problems).toEqual([]);
  });

  test('reduced motion: the slide change has no animation', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/', { waitUntil: 'networkidle' });
    const track = page.locator('.car-track');
    expect(await track.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s');
    await page.getByRole('button', { name: 'Next slide' }).click();
    // With no transition the track is at slide 2 straight away.
    const x = await track.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
    const w = await page.locator('.car-view').evaluate((el) => el.clientWidth);
    expect(Math.round(-x)).toBe(w);
    await ctx.close();
  });

  test('with scripting off, all four slides are a readable list', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('.car-ctl')).toBeHidden();
    await expect(page.locator('.car .slide[aria-hidden="true"]')).toHaveCount(0);
    for (const cap of ['Face-to-face sessions', 'Online sessions by Zoom', 'Parent Coaching:', 'AAC:']) {
      await expect(page.locator('.car figcaption', { hasText: cap })).toBeVisible();
    }
    await ctx.close();
  });
});

test.describe('parent stories (spec §3.1, PRD FR-06)', () => {
  test('with zero approved stories nothing renders, the footer and menus do not link to them, the page is 404', async ({ page }, info) => {
    test.skip(STORIES.length > 0, 'Only while content/stories.json is empty');
    const problems = watchConsole(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('#tst-h')).toHaveCount(0);
    await expect(page.getByText('Parent stories', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/no reviews|no stories/i)).toHaveCount(0);
    await expect(page.locator('a[href="/testimonials"]')).toHaveCount(0);
    await expect(page.locator('footer').getByRole('link', { name: /stories|testimonials/i })).toHaveCount(0);
    if (info.project.name === 'phone') await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.locator('a[href="/testimonials"]')).toHaveCount(0);
    expect(problems).toEqual([]);

    const res = await page.goto('/testimonials');
    expect(res?.status()).toBe(404);
    const sitemap = await (await page.request.get('/sitemap.xml')).text();
    expect(sitemap).not.toContain('/testimonials');
  });

  test('staging only: ?stories=sample shows the flagged sample layout', async ({ page }, info) => {
    test.skip(STORIES.length > 0, 'Only while content/stories.json is empty');
    const problems = watchConsole(page);
    await page.goto('/?stories=sample', { waitUntil: 'networkidle' });
    const sec = page.locator('section[data-sample="true"]');
    await expect(sec.getByRole('heading', { name: /In parents.+own words/ })).toBeVisible();
    await expect(sec.locator('.tcard')).toHaveCount(3);
    await expect(sec.getByText(/SAMPLE LAYOUT/)).toBeVisible();
    // Never a star, a number or a "Read more" link with 3 or fewer.
    await expect(sec.getByText('Read more parent stories')).toHaveCount(0);
    await expectNoAxeViolations(page);
    await sec.scrollIntoViewIfNeeded();
    await shot(page, info, '01c-home-stories-sample');
    expect(problems).toEqual([]);
  });
});

test.describe('sign-in (spec §3.3, SKILL.md §3.3)', () => {
  test('a password can be pasted from the clipboard; the hint says so', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:8080' });
    await page.goto('/sign-in', { waitUntil: 'networkidle' });
    const pw = page.getByLabel('Password', { exact: true });
    await expect(pw).toHaveAttribute('autocomplete', 'current-password');
    await expect(page.getByText('You can paste your password or use a password manager.')).toBeVisible();
    await page.evaluate(() => navigator.clipboard.writeText('synthetic pasted 1234'));
    await pw.focus();
    await page.keyboard.press('ControlOrMeta+V');
    await expect(pw).toHaveValue('synthetic pasted 1234');
    const email = page.getByLabel('Email');
    await page.evaluate(() => navigator.clipboard.writeText('parent.a@example.test'));
    await email.focus();
    await page.keyboard.press('ControlOrMeta+V');
    await expect(email).toHaveValue('parent.a@example.test');
  });
});

test.describe('spec §8 checks', () => {
  for (const url of ['/', '/request', '/services', '/fees', '/contact', '/sign-in', '/staff/preview']) {
    test(`no sideways scrolling at 320 px and at 200 % zoom: ${url}`, async ({ page }, info) => {
      test.skip(info.project.name !== 'laptop', 'Sizes are set in the test');
      for (const width of [320, 640]) {
        // 640 CSS px wide is what a 1280 px window shows at 200 % zoom.
        await page.setViewportSize({ width, height: 900 });
        await page.goto(url, { waitUntil: 'networkidle' });
        await noSidewaysScroll(page, `${url} at ${width}px`);
      }
    });
  }

  for (const url of ['/', '/request', '/sign-in', '/staff/preview']) {
    test(`targets are at least 44 x 44 px: ${url}`, async ({ page }) => {
      await page.goto(url, { waitUntil: 'networkidle' });
      await expectTargets(page);
    });
  }

  test('calendar days stay 44 x 44 px on a 360 px screen', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'Phone size');
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/staff/preview', { waitUntil: 'networkidle' });
    const days = page.locator('.cal-grid button');
    await expect(days).toHaveCount(31);
    for (const i of [0, 12, 30]) {
      const box = await days.nth(i).boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByRole('button', { name: '13 January, today, has sessions' })).toHaveAttribute('aria-current', 'date');
    await noSidewaysScroll(page, 'staff preview at 360px');
  });

  test('focus ring is 3 px on buttons and links', async ({ page }) => {
    await page.goto('/request', { waitUntil: 'networkidle' });
    await page.keyboard.press('Tab');
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      const w = await page.evaluate(() => (document.activeElement ? getComputedStyle(document.activeElement).outlineWidth : ''));
      expect(w).toBe('3px');
    }
  });

  test('status chips carry an icon and a word, not colour alone', async ({ page }) => {
    await page.goto('/staff/preview', { waitUntil: 'networkidle' });
    const chips = page.locator('.chip-status');
    await expect(chips.first()).toBeVisible();
    for (const chip of await chips.all()) {
      await expect(chip.locator('.ic')).toHaveCount(1);
      expect((await chip.innerText()).trim().length).toBeGreaterThan(3);
    }
  });

  test('forced colours: focus stays visible and the current dot stays marked', async ({ browser }) => {
    const ctx = await browser.newContext({ forcedColors: 'active' });
    const page = await ctx.newPage();
    await page.goto('/', { waitUntil: 'networkidle' });
    const next = page.getByRole('button', { name: 'Next slide' });
    await next.focus();
    expect(await next.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    const cur = page.locator('.car-dots button[aria-current="true"] span');
    const other = page.locator('.car-dots button:not([aria-current]) span').first();
    const [a, b] = await Promise.all([cur.boundingBox(), other.boundingBox()]);
    expect(a!.width).toBeGreaterThan(b!.width); // the current dot is wider, not only another colour
    await ctx.close();
  });

  test('Nunito for headings, Lexend for text, no Quicksand', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const h1 = await page.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily);
    const body = await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily);
    expect(h1).toMatch(/nunito/i);
    expect(body).toMatch(/lexend/i);
    const html = await page.content();
    expect(html).not.toMatch(/quicksand/i);
    expect(html).not.toContain('fonts.googleapis.com');
  });
});

test.describe('staff Today frame (spec §5)', () => {
  test('staging preview with synthetic data: tiles, calendar, next session, schedule', async ({ page }, info) => {
    const problems = watchConsole(page);
    await page.goto('/staff/preview', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Today');
    await expect(page.getByText(/SAMPLE LAYOUT/)).toBeVisible();
    const tiles = page.getByRole('list', { name: 'Waiting for you' });
    await expect(tiles.getByText('Payment proofs')).toBeVisible();
    // Payments are counts only, never an amount (F3).
    expect(await page.locator('main').innerText()).not.toMatch(/₱|PHP\s*\d/);
    await expect(page.getByRole('heading', { name: 'January 2027' })).toBeVisible();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByRole('heading', { name: 'February 2027' })).toBeVisible();
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(page.locator('.srow.cancelled')).toHaveCount(1);
    await expectNoAxeViolations(page);
    await shot(page, info, '41-staff-today-preview');
    if (info.project.name === 'phone') {
      await page.getByRole('button', { name: 'Menu' }).click();
      await expect(page.locator('#staff-drawer')).toBeFocused();
      await shot(page, info, '42-staff-drawer-preview', false);
    }
    expect(problems).toEqual([]);
  });
});

test.describe('production build (ADR 0029: no samples, no account pages; approval flags stay)', () => {
  // Needs out-production/ from `npm run build:all` (scripts/build-production-check.mjs), served on port 8081.
  const paths = [...PUBLIC.filter((p) => !p.needsStories || STORIES.length > 0).map((p) => p.path), '/?stories=sample'];

  /** The text of every approval flag on the page, in order, leaving out staging-only sample and placeholder slots. */
  async function flagsOn(page: Page): Promise<string[]> {
    return page.evaluate(() =>
      [...document.querySelectorAll('.flag')]
        .filter((el) => !el.closest('.therapist, [data-sample]'))
        .map((el) => `${el.getAttribute('data-flag')}|${(el.textContent ?? '').trim()}`),
    );
  }

  test('no sample story, no sample flag, no therapist placeholder on any public page', async ({ page }) => {
    for (const p of paths) {
      const res = await page.goto(`${PROD}${p}`, { waitUntil: 'networkidle' });
      expect(res?.status(), p).toBe(200);
      const text = await page.locator('body').innerText();
      expect(text, p).not.toMatch(/SAMPLE LAYOUT/);
      expect(text, p).not.toMatch(/\[Parent’s own words|\[First name or initials\]/);
      await expect(page.locator('.flag[data-flag="sample"]'), p).toHaveCount(0);
      await expect(page.locator('.therapist'), p).toHaveCount(0);
      await expect(page.locator('section[data-sample]'), p).toHaveCount(0);
    }
  });

  test('approval flags show in production exactly as in staging: no build hides a flag (SKILL.md §14.1, §2.7)', async ({ page }) => {
    let total = 0;
    for (const p of paths) {
      await page.goto(p, { waitUntil: 'networkidle' });
      const staging = await flagsOn(page);
      await page.goto(`${PROD}${p}`, { waitUntil: 'networkidle' });
      const production = await flagsOn(page);
      expect(production, `flags on ${p}`).toEqual(staging);
      // A flag in the page is a flag a reader can see: none is display:none or emptied.
      const unseen = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.flag')].filter(
          (el) => getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden' || !(el.textContent ?? '').trim(),
        ).length,
      );
      expect(unseen, `hidden or empty flags on ${p}`).toBe(0);
      total += production.length;
    }
    expect(total).toBeGreaterThan(0);
  });

  test('home, vision and story still carry their flags and sign-off notes in production', async ({ page }, info) => {
    const problems = watchConsole(page);
    await page.goto(`${PROD}/about/vision`, { waitUntil: 'networkidle' });
    await expect(page.locator('.callout').getByText("The clinic owner's own text.")).toBeVisible();
    await expect(page.locator('.callout .flag[data-flag="slp"]')).toBeVisible();
    await page.goto(`${PROD}/about/story`, { waitUntil: 'networkidle' });
    await expect(page.locator('.callout').getByText("The clinic owner's own words.")).toBeVisible();
    await expect(page.locator('.callout .flag[data-flag="slp"]')).toBeVisible();
    await expect(page.locator('.callout').getByText('Her title in the text waits for her PRC licence number.')).toBeVisible();
    await expect(page.locator('.callout .flag[data-flag="clinic"]')).toBeVisible();
    await expect(page.locator('.aside-card .flag[data-flag="clinic"]')).toBeVisible();
    await page.goto(`${PROD}/team`, { waitUntil: 'networkidle' });
    await expect(page.locator('.slot .flag[data-flag="clinic"]').first()).toBeVisible();

    await page.goto(`${PROD}/`, { waitUntil: 'networkidle' });
    await expect(page.locator('.facts-flag .flag')).toHaveText(/NEEDS CLINIC APPROVAL/);
    await expect(page.locator('.facts-flag .flag')).toBeVisible();
    // "Every service starts with an Initial Assessment" is open (SKILL.md §16.29), so it is flagged.
    const lede = page.locator('section[aria-labelledby="svc-h"] .sec-head .lede');
    await expect(lede).toContainText('Every service starts with an Initial Assessment.');
    await expect(lede.locator('.flag[data-flag="slp"]')).toBeVisible();
    await expect(page.locator('.svc-flag .flag')).toHaveText(/NEEDS SLP APPROVAL/);
    await expectNoAxeViolations(page);
    await shot(page, info, '50-home-production-build');
    expect(problems).toEqual([]);
  });

  test('the staging-only staff preview is not in a production build', async ({ page }) => {
    const res = await page.goto(`${PROD}/staff/preview`);
    expect(res?.status()).toBe(404);
  });

  test('Launch 1 has no logins: no Sign in link, no account pages, none in the sitemap or the cache (SKILL.md §3.1)', async ({
    page,
  }, info) => {
    for (const p of PUBLIC.filter((x) => !x.needsStories || STORIES.length > 0).map((x) => x.path)) {
      await page.goto(`${PROD}${p}`, { waitUntil: 'networkidle' });
      if (info.project.name === 'phone') await page.getByRole('button', { name: 'Menu' }).click();
      await expect(page.getByRole('link', { name: 'Sign in' }), p).toHaveCount(0);
      await expect(page.locator('a[href^="/sign-in"], a[href^="/sign-up"], a[href^="/portal"], a[href^="/staff"]'), p).toHaveCount(0);
      await expect(page.getByText('Families and staff'), p).toHaveCount(0);
    }
    for (const p of ['/sign-in', '/sign-in/code', '/sign-up', '/sign-up/confirm', '/forgot-password', '/portal', '/staff', '/staff/soon', '/portal/children', '/portal/children/add', '/portal/children/edit', '/portal/children/withdraw', '/portal/children.html', '/portal/children/add.txt', '/staff/child-links', '/staff/child-links.txt', '/staff/clients', '/staff/clients/client', '/staff/clients/new', '/staff/clients/new.txt', '/staff/history', '/sign-in.html', '/portal.txt']) {
      const res = await page.request.get(`${PROD}${p}`);
      expect(res.status(), p).toBe(404);
    }
    const sitemap = await (await page.request.get(`${PROD}/sitemap.xml`)).text();
    expect(sitemap).not.toMatch(/sign-in|sign-up|portal|staff|forgot-password/);
    const sw = await (await page.request.get(`${PROD}/sw.js`)).text();
    expect(sw).not.toMatch(/"\/(sign-in|sign-up|portal|staff|forgot-password)/);
  });

  test('the scripts carry no account screen and no sample data (compiled out, not only unlinked)', async ({}, info) => {
    test.skip(info.project.name !== 'laptop', 'Reads the built files; once is enough');
    // Words from the sign-in, sign-up, portal and staff screens, the sign-in API paths, and the staging samples.
    const marks = ['paste your password', 'Waiting for you', 'Signed in as', 'sign-in/code', 'Family portal', 'auth/sign-in', 'portal/children', 'staff/child-links', 'Send to the clinic', 'Compare the two, and check who', 'Therapist 1', 'Child A1', '[Parent’s own words'];
    const found = (dir: string): string[] => {
      const root = fileURLToPath(new URL(`../${dir}/_next/static`, import.meta.url));
      const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.js'));
      expect(files.length, `${dir} has scripts`).toBeGreaterThan(5);
      const all = files.map((f) => readFileSync(path.join(root, f), 'utf8')).join('\n');
      return marks.filter((m) => all.includes(m));
    };
    // The staging build holds every one of them, so the check below is not passing on a typo.
    expect(found('out')).toEqual(marks);
    expect(found('out-production')).toEqual([]);
  });
});

test.describe('1280 px screenshots (Option B brief)', () => {
  // The laptop project is 1366 px (SKILL.md §15.12); the owner also asked for 1280 px shots of the changed screens.
  const SCREENS: readonly (readonly [string, string])[] = [
    ['01-home', '/'],
    ['01c-home-stories-sample', '/?stories=sample'],
    ['20-request-form', '/request'],
    ['44-sign-in', '/sign-in'],
    ['41-staff-today-preview', '/staff/preview'],
  ];
  for (const [name, url] of SCREENS) {
    test(`${name} at 1280 px`, async ({ page }, info) => {
      test.skip(info.project.name !== 'laptop', 'Laptop only');
      await page.setViewportSize({ width: 1280, height: 900 });
      const problems = watchConsole(page);
      await page.goto(url, { waitUntil: 'networkidle' });
      await shot(page, { ...info, project: { ...info.project, name: '1280' } } as typeof info, name);
      expect(problems).toEqual([]);
    });
  }
});
