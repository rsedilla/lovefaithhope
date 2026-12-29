import { expect, test } from '@playwright/test';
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
