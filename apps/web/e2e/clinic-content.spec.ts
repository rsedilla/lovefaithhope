import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';

// The clinic owner's own Vision, Mission and "About me", and her photo (owner decision 2026-12-10). The text is
// hers, word for word, with two typos fixed and nothing else changed, so the checks below compare whole
// paragraphs, not parts. It stays flagged until she signs it off (SKILL.md §14.1, §14.17), in both builds
// (§2.7). Her title and PRC licence number are not shown yet (§14.2, §14.3).

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/clinic-content', import.meta.url));
const BUILDS = [
  ['staging', 'http://localhost:8080', 'out'],
  ['production', 'http://localhost:8081', 'out-production'],
] as const;

const VISION =
  'A leading Speech Therapy Clinic and Expert in Parent Coaching, Training, and Empowerment, delivering services remotely to Families of Children with Complex Communication Needs';
const MISSION =
  'To deliver high-quality and accessible Online and Face-to-Face Speech Therapy services to parents and families of children with complex communication needs that is based on the Parent Coaching Model';
const ABOUT_ME = [
  'Hi! I am Kim, an RSLP practicing since 2012. Since I was an intern, I have always believed that family should be included and involved in the intervention of the child with complex communication needs. This is why I took MFLCD (Master of Family Life and Child Development) at the University of the Philippines Diliman, which gave me a deeper, broader, and holistic understanding of the child in the context of the Family. I am also an Augmentative and Alternative Communication (AAC) Specialist and a Hanen-Certified Speech Language Pathologist, specializing in Early Intervention, Parent Coaching, bilingual-school aged children intervention, and AAC.',
  'I firmly believe that Parents should be trained, equipped, empowered and coached so that they can better help their child in the most natural context which is the home. In my years of practice, I have seen that improvements take place when Parents play an active role in the intervention of their child.',
  'Welcome to my website!',
];
const PHOTO = '/images/kim-clinic-owner.webp';
const PHOTO_ALT = 'Kim, clinic owner of Love Faith Hope Speech Therapy';

for (const [build, origin, outDir] of BUILDS) {
  test.describe(`${build} build`, () => {
    test('Vision and mission: her two texts, word for word, flagged for her sign-off', async ({ page }, info) => {
      const problems = watchConsole(page);
      const res = await page.goto(`${origin}/about/vision`, { waitUntil: 'networkidle' });
      expect(res?.status()).toBe(200);

      const prose = page.locator('.prose');
      await expect(prose.getByRole('heading', { level: 2 })).toHaveText(['Our vision', 'Our mission']);
      // Exactly her text and nothing more: one paragraph under each heading.
      expect(await prose.locator('p').allTextContents()).toEqual([VISION, MISSION]);
      await expect(prose.getByText(VISION, { exact: true })).toBeVisible();
      await expect(prose.getByText(MISSION, { exact: true })).toBeVisible();

      const callout = page.locator('.callout');
      await expect(callout).toContainText("The clinic owner's own text. Shown as she sent it, and waiting for her final sign-off.");
      await expect(callout.locator('.flag[data-flag="slp"]')).toHaveText('NEEDS SLP APPROVAL');
      await expect(callout.locator('.flag[data-flag="slp"]')).toBeVisible();

      // The old draft is gone; the values section and its three flags are as before.
      const text = await page.locator('main').innerText();
      expect(text).not.toMatch(/Draft for the clinic owner|across the Philippines|feel confident helping/);
      await expect(page.getByRole('heading', { name: 'What our name means to us' })).toBeVisible();
      await expect(page.locator('.values .flag[data-flag="clinic"]')).toHaveCount(3);
      await expect(page.locator('main .flag')).toHaveCount(4);

      await expectNoAxeViolations(page);
      if (build === 'staging') await shot(page, info, '14-vision-mission', true, SHOTS);
      expect(problems).toEqual([]);
    });

    test('Our story: her "About me", word for word, her photo and first name; no title or licence number', async ({ page }, info) => {
      const problems = watchConsole(page);
      const res = await page.goto(`${origin}/about/story`, { waitUntil: 'networkidle' });
      expect(res?.status()).toBe(200);

      const prose = page.locator('.prose');
      // One heading, hers; the three placeholder headings and the grey lines are gone.
      await expect(prose.getByRole('heading')).toHaveText(['About me']);
      await expect(page.locator('.ph-line, .photo-ph')).toHaveCount(0);
      expect(await prose.locator('[data-owner-text="about-me"]').allTextContents()).toEqual(ABOUT_ME);
      // Between the heading and the link there is her text only.
      expect(await prose.locator(':scope > p').allTextContents()).toEqual([...ABOUT_ME, 'Read our vision and mission']);
      for (const para of ABOUT_ME) await expect(prose.getByText(para, { exact: true })).toBeVisible();
      await expect(prose.getByRole('link', { name: 'Read our vision and mission' })).toHaveAttribute('href', '/about/vision');

      const callout = page.locator('.callout');
      await expect(callout).toContainText("The clinic owner's own words. Shown as she sent them, and waiting for her final sign-off.");
      await expect(callout.locator('.flag[data-flag="slp"]')).toHaveText('NEEDS SLP APPROVAL');
      await expect(callout.locator('.flag[data-flag="slp"]')).toBeVisible();

      // Photo: loads, at its own size, with its alt text.
      const aside = page.locator('.aside-card');
      const photo = aside.getByRole('img', { name: PHOTO_ALT });
      await expect(photo).toBeVisible();
      await expect(photo).toHaveAttribute('src', PHOTO);
      await expect(page.locator('main img')).toHaveCount(1);
      expect(await photo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth === 400 && el.naturalHeight === 533)).toBe(true);
      const file = await page.request.get(`${origin}${PHOTO}`);
      expect(file.status()).toBe(200);
      expect(file.headers()['content-type']).toBe('image/webp');
      const box = await photo.boundingBox();
      expect(Math.abs(box!.height / box!.width - 533 / 400)).toBeLessThan(0.01); // not stretched

      // First name only; the title and PRC number wait for the clinic (SKILL.md §14.2, §14.3).
      await expect(aside.locator('b')).toHaveText(['Kim']);
      await expect(aside).toContainText('Her title and PRC licence number will be shown here once the clinic has confirmed them.');
      await expect(aside.locator('.flag[data-flag="clinic"]')).toHaveText('NEEDS CLINIC APPROVAL');
      await expect(aside.locator('.flag[data-flag="clinic"]')).toBeVisible();
      const asideText = await aside.innerText();
      expect(asideText).not.toMatch(/Speech-Language Pathologist|\bSLP\b|PRC (No|Lic(ense|ence) No)\.?\s*:?\s*\d|\d{5,}/);
      await expect(aside.getByRole('link', { name: 'About Parent Coaching' })).toHaveAttribute('href', '/services/parent-coaching');
      await expect(page.locator('main .flag')).toHaveCount(2);

      await expectNoAxeViolations(page);
      if (build === 'staging') await shot(page, info, '15-our-story', true, SHOTS);
      expect(problems).toEqual([]);
    });

    test('the photo is not in the precache list; the precache holds no image at all (SKILL.md §9.4)', async ({}, info) => {
      test.skip(info.project.name !== 'laptop', 'Reads the built file; once is enough');
      const sw = readFileSync(new URL(`../${outDir}/sw.js`, import.meta.url), 'utf8');
      expect(sw).not.toContain('kim-clinic-owner');
      expect(sw).not.toMatch(/"?url"?:\s*"\/images\//);
      expect(sw).not.toMatch(/\.(webp|jpe?g)"/);
      expect(sw).toMatch(/"?url"?:\s*"\/about\/story"/); // the list is there and in the shape these checks expect
    });
  });
}

test('the service worker keeps the photo under its /images/ rule: in lfh-images, not in the precache (SKILL.md §9.4)', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state);
  await expect.poll(async () => page.evaluate(async () => (await caches.keys()).length), { timeout: 20_000 }).toBeGreaterThan(0);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await page.goto('/about/story', { waitUntil: 'networkidle' });
  const inCache = (name: string) =>
    page.evaluate(async (n) => (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname), name);
  await expect.poll(() => inCache('lfh-images')).toContain(PHOTO);
  expect(await inCache('lfh-precache-v1')).not.toContain(PHOTO);
});
