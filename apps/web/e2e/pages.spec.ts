import { type Page, expect, test } from '@playwright/test';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';

// Every public page (Option B look; the testimonials page is absent while there are no stories, option-b.spec.ts), at phone and laptop size: one h1, no console
// errors or CSP violations, WCAG 2.2 AA axe checks, and a full-page screenshot.
const PAGES: readonly (readonly [string, string, string])[] = [
  ['01-home', '/', 'Training Parents, Empowering Families'],
  ['02-services', '/services', 'Our services'],
  ['03-svc-parent-coaching', '/services/parent-coaching', 'Parent Coaching Program'],
  ['05-svc-speech-therapy', '/services/speech-therapy', 'Speech Therapy'],
  ['07-svc-aac', '/services/aac', 'AAC Intervention'],
  ['08-team', '/team', 'Meet the team'],
  ['09-how-it-works', '/how-it-works', 'How it works'],
  ['10-fees-faq', '/fees', 'Fees and questions'],
  ['11-contact', '/contact', 'Visit us and contact'],
  ['12-privacy', '/privacy', 'Privacy notice'],
  ['13-prepare-online', '/prepare-online', 'How to prepare for an online session'],
  ['14-vision-mission', '/about/vision', 'Vision and mission'],
  ['15-our-story', '/about/story', 'Our story'],
  ['16-learning-center', '/learn', 'Learning Center'],
  ['17-article-what-is-aac', '/learn/what-is-aac', 'What is AAC? A short guide for families'],
  ['19-join-our-team', '/careers', 'Join our team'],
  ['20-request-form', '/request', 'Request an assessment'],
  ['21-404', '/this-page-does-not-exist', "We can't find this page"],
  ['22-offline', '/offline', "You're offline"],
];

for (const [name, url, h1] of PAGES) {
  test(`${name} ${url}`, async ({ page }, info) => {
    const problems = watchConsole(page);
    const res = await page.goto(url, { waitUntil: 'networkidle' });
    expect(res?.status()).toBe(name === '21-404' ? 404 : 200);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText(h1);
    await expectNoAxeViolations(page);
    await shot(page, info, name);
    // On the 404 page Chrome logs the page's own 404 status; nothing else is allowed.
    const own404 = 'error: Failed to load resource: the server responded with a status of 404 (Not Found)';
    const left = name === '21-404' ? problems.filter((p, i) => !(p === own404 && i === problems.indexOf(own404))) : problems;
    expect(left, 'console errors').toEqual([]);
  });
}

test('no fee amounts on any public page (SKILL.md §14.5)', async ({ page }) => {
  for (const [, url] of PAGES) {
    await page.goto(url);
    const text = await page.locator('body').innerText();
    expect(text, url).not.toMatch(/₱\s*\d|PHP\s*\d|\bP\s?\d{3,}/);
  }
});

test('unapproved lines stay visibly flagged (SKILL.md §1.9, §14.1)', async ({ page }) => {
  await page.goto('/services/aac');
  await expect(page.getByText('NEEDS SLP APPROVAL').first()).toBeVisible();
  await page.goto('/team');
  await expect(page.getByText('NEEDS CLINIC APPROVAL').first()).toBeVisible();
  await page.goto('/privacy');
  // Each of the notice's nine open points keeps its own flag (ADR 0063 Decision 6): one short means a line lost its flag.
  const notice = page.locator('main .flag');
  await expect(notice).toHaveText(Array.from({ length: 9 }, () => 'NEEDS CLINIC APPROVAL'));
  await expect(notice.first()).toBeVisible();
  await page.goto('/careers');
  await expect(page.locator('.note-muted', { hasText: 'only to review your application' }).locator('.flag')).toHaveText(['NEEDS CLINIC APPROVAL']);
});

test('home picker in use (FR-02)', async ({ page }, info) => {
  const problems = watchConsole(page);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.locator('#who-h').scrollIntoViewIfNeeded();
  await page.getByRole('radio', { name: 'My child' }).check();
  await page.getByRole('radio', { name: '3 to 5' }).check();
  await page.getByRole('radio', { name: 'Not talking yet, or fewer words than expected' }).check();
  await expect(page.getByText(/If your child is losing words/).first()).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, '36-home-picker-in-use');
  expect(problems).toEqual([]);
});

test('phone menu opens and closes with Escape', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'The menu button shows below 1240 px');
  await page.goto('/', { waitUntil: 'networkidle' });
  const btn = page.getByRole('button', { name: 'Menu' });
  await btn.click();
  await expect(page.locator('#m-menu')).toBeVisible();
  await shot(page, info, '37-phone-menu-open', false);
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-menu')).toBeHidden();
  await expect(btn).toBeFocused();
});

test('laptop About us menu', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'The desktop nav shows from 1240 px');
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'About us' }).click();
  await expect(page.locator('#dd-about')).toBeVisible();
  await shot(page, info, '37-about-menu-open', false);
});

test('skip link is the first Tab stop and reaches main', async ({ page }) => {
  await page.goto('/services', { waitUntil: 'networkidle' });
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

// Narrow phones (qa/2027-01-02-launch-1.md L4, parent test F2): nothing is cut off and nothing scrolls sideways. 195 px is a
// 390 px phone with text at 200 %. The spacing is the one WCAG 1.4.12 names.
const SPACING =
  '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }';

async function cutOff(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out = document.documentElement.scrollWidth > width ? [`page is ${document.documentElement.scrollWidth} wide, window ${width}`] : [];
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      // Left out: the carousel's other slides, the honeypot, the skip link, hidden labels, and the cropped logo picture
      // and the placeholder map (a drawing).
      if (el.closest('.car-view, .hp, .skip, .sr, [hidden], .logo-mark, .map')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > width + 0.5 || r.left < -0.5) out.push(`${el.tagName}.${el.className} ${Math.round(r.left)}-${Math.round(r.right)}`);
    }
    return out;
  });
}

for (const [width, spaced] of [[195, false], [320, false], [340, false], [360, false], [390, false], [320, true], [390, true]] as const) {
  test(`nothing cut off on any public page at ${width} px${spaced ? ' with wider text spacing' : ''}`, async ({ browser }, info) => {
    const ctx = await browser.newContext({ ...info.project.use, viewport: { width, height: 800 }, bypassCSP: true });
    const page = await ctx.newPage();
    for (const [, url] of PAGES) {
      await page.goto(`http://localhost:8080${url}`, { waitUntil: 'load' });
      if (spaced) await page.addStyleTag({ content: SPACING });
      await page.evaluate(() => document.fonts.ready);
      expect(await cutOff(page), `${url} at ${width}px`).toEqual([]);
      if (url === '/offline') continue;
      if (url === '/') {
        await page.getByRole('radio', { name: 'An adult I care for' }).check();
        await expect(page.getByRole('radio', { name: 'Needs another way to communicate' })).toBeVisible();
        expect(await cutOff(page), `Home picker at ${width}px`).toEqual([]);
        await page.evaluate(() => window.scrollTo(0, 0)); // at 195 px the header scrolls away with the page
      }
      for (const [control, word] of [[page.locator('.menu-btn'), 'Menu'], [page.locator('.actionbar a').last(), 'Call']] as const) {
        await expect(control, url).toContainText(word);
        await expect(control, url).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height), `${word} on ${url}`).toBeGreaterThanOrEqual(44);
      }
    }
    await ctx.close();
  });
}

test('at 195 px Menu opens and its links can be used', async ({ page }) => {
  await page.setViewportSize({ width: 195, height: 422 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Menu' }).click();
  expect(await cutOff(page)).toEqual([]);
  await page.locator('#m-menu').getByRole('link', { name: 'Fees & FAQ' }).click();
  await expect(page).toHaveURL(/\/fees$/);
});

/** Tabs through the whole page; returns each focused item that a fixed or sticky bar hides completely (WCAG 2.4.11). */
async function hiddenFocus(page: Page): Promise<string[]> {
  const hidden: string[] = [];
  for (let i = 0; i < 150; i += 1) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const r = el.getBoundingClientRect();
      const overlay = (n: Element | null) => {
        for (let e = n; e && e !== document.body; e = e.parentElement) {
          if (['fixed', 'sticky'].includes(getComputedStyle(e).position) && !e.contains(el)) return true;
        }
        return false;
      };
      // Look at points over the item: it is hidden when every one is off the screen or covered by a bar.
      let seen = false;
      for (const fx of [0.05, 0.5, 0.95]) {
        for (const fy of [0.1, 0.5, 0.9]) {
          const x = r.left + r.width * fx;
          const y = r.top + r.height * fy;
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
          if (!overlay(document.elementFromPoint(x, y))) seen = true;
        }
      }
      return { seen, name: `${el.tagName} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.top)}-${Math.round(r.bottom)}` };
    });
    if (at === null) {
      // Every page has at least the skip link, the logo, its own links and the footer's: fewer means Tab didn't work.
      expect(i, 'Tab stops on the page').toBeGreaterThanOrEqual(8);
      return hidden;
    }
    if (!at.seen) hidden.push(at.name);
  }
  throw new Error('more than 150 Tab stops');
}

for (const [width, height, what] of [[390, 844, 'phone'], [683, 450, '200 % zoom'], [320, 568, 'small phone']] as const) {
  test(`keyboard focus is never hidden behind a bar: ${what} ${width}x${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'laptop', 'Sizes are set in the test');
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    for (const [, url] of PAGES) {
      await page.goto(url, { waitUntil: 'load' });
      expect(await hiddenFocus(page), url).toEqual([]);
    }
  });
}

test('Home: AAC starts with a screening, as on the Services page; both lines keep their flag (SKILL.md §16.29)', async ({ page }) => {
  const line = 'Most new clients start with an Initial Assessment, so the therapist can help you choose. For AAC, an AAC screening comes first.';
  await page.goto('/');
  await expect(page.locator('main')).not.toContainText('Every service starts with');
  await expect(page.locator('.sec-head .lede', { hasText: line }).locator('.flag')).toHaveText(['NEEDS SLP APPROVAL']);
  await page.goto('/services');
  await expect(page.locator('.lede', { hasText: line }).locator('.flag')).toHaveText(['NEEDS SLP APPROVAL']);
});

test('prepare online: the two Zoom lines carry a flag (SKILL.md §16.83)', async ({ page }) => {
  await page.goto('/prepare-online');
  await expect(page.locator('main p', { hasText: 'Only the people you have told the therapist about join the call.' }).locator('.flag')).toHaveText(['NEEDS SLP APPROVAL']);
  await expect(page.locator('main li', { hasText: 'The therapist keeps a Zoom waiting room and passcode on.' }).locator('.flag')).toHaveText(['NEEDS SLP APPROVAL']);
});
