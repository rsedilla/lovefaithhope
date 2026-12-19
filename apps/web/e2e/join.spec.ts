import { type Page, expect, test } from '@playwright/test';
import { ownClientIp, sql } from './account-kit';
import { watchConsole } from './helpers';
import {
  LINK,
  type Family,
  SHOTS,
  type Where,
  at,
  blockTabs,
  card,
  checkScreen,
  clockAt,
  dayName,
  expectNoLinkKept,
  expectRing,
  expectSolid,
  family,
  joinLog,
  jump,
  listen,
  openPage,
  scriptJoin,
  session,
  setSeat,
  setVisible,
  signInParent,
  zone,
} from './join-kit';

// "Join on Zoom" in the browser (design/join-session/spec.md; ADR 0050; PRD FR-32; SKILL.md §7.4, §7.8, §9.9):
// every row of §4 and §5 on the portal's first page and the appointment page. The real link is fetched from the
// real API for sessions that start five minutes from the database's now; the states through a whole day use a
// session ten days ahead and the browser's own clock, so no test depends on the hour it runs at.
// example.invalid never resolves: the tab gets a synthetic page. Zoom is never called (§7.1).

const PAGES: readonly Where[] = ['first page', 'appointment page'];
const JOIN = /^Join on Zoom/;
const HERE = /^Open Zoom here/;
const JZ10 = 'We couldn’t open Zoom for this session';
const JZ11 = 'We couldn’t open Zoom';
const READS = /\/api\/v1\/portal\/appointments(\/[0-9a-f-]+)?$/;
const short = (w: Where) => (w === 'first page' ? 'home' : 's4');
const join = (page: Page) => page.getByRole('button', { name: JOIN });
const alertBox = (page: Page, title: string) => page.getByRole('alert').filter({ has: page.getByText(title, { exact: true }) });
/** The browser tells of the failed requests a test itself asked for. */
const unexpected = (problems: string[]) => problems.filter((p) => !/Failed to load resource/.test(p));

test.beforeEach(async ({ context }) => {
  test.setTimeout(180_000);
  await ownClientIp(context);
  await meeting(context, 200);
});

/** What the meeting's address answers: a synthetic page, or 204 (the phone opened the app; our page stays). */
async function meeting(context: import('@playwright/test').BrowserContext, status: 200 | 204): Promise<void> {
  await context.unroute('https://example.invalid/**');
  await context.route('https://example.invalid/**', (r) =>
    r.fulfill(status === 204 ? { status } : { status, contentType: 'text/html', body: '<title>Synthetic meeting</title><p>Synthetic meeting</p>' }),
  );
}

/** One confirmed online session for Mika on the tests' day, 3:00 to 4:00 PM, with the browser's clock at `clock`. */
async function oneAt(page: Page, where: Where, clock: string, offset = 0): Promise<{ f: Family; id: string }> {
  const f = await family(['Mika']);
  const id = await session(f, 'Mika', { start: at('15:00') });
  await signInParent(page, f.email);
  await clockAt(page, at(clock, offset));
  await openPage(page, where, id);
  return { f, id };
}

type Body = Record<string, unknown>;
/** Changes what the browser reads from the API for this session, as a change by the clinic would. Null: not there. */
async function apiSays(page: Page, id: string, change: (a: Body) => Body | null): Promise<void> {
  await page.unroute(READS);
  await page.route(READS, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Body & { appointments?: Body[] };
    if (body.appointments) {
      const list = body.appointments.map((a) => (a.id === id ? change(a) : a)).filter((a) => a !== null);
      return route.fulfill({ response, json: { ...body, appointments: list } });
    }
    const one = change(body);
    return one
      ? route.fulfill({ response, json: one })
      : route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{"title":"Synthetic","status":404,"code":"not_found"}' });
  });
}
const later = (a: Body): Body => ({ ...a, start: at('17:00'), end: at('18:00') });

/** A tap by keyboard, so the part that takes focus next shows its ring. */
async function pressJoin(page: Page): Promise<void> {
  await join(page).focus();
  await page.keyboard.press('Enter');
}

async function comeBack(page: Page): Promise<void> {
  await setVisible(page, 'hidden');
  await setVisible(page, 'visible');
}

for (const where of PAGES) {
  const n = short(where);

  test.describe(`Join on Zoom, ${where}`, () => {
    test('the real link, from the real API: one tap opens it in a new tab; it is kept nowhere (case 3, case 14)', async ({ page, context }, info) => {
      const problems = watchConsole(page);
      const f = await family(['Mika']);
      const id = await session(f, 'Mika', { start: '+5 minutes' });
      await signInParent(page, f.email);
      await page.evaluate(async () => void (await navigator.serviceWorker.ready));
      await openPage(page, where, id);
      const said = await listen(page);
      await expectSolid(page, ['Join on Zoom']);
      // The button's name has the child's name, also when it is not visible (JZ-21); heading and date describe it.
      await expect(page.getByRole('button', { name: 'Join on Zoom for Mika', exact: true })).toBeVisible();
      await expect(join(page)).toHaveAccessibleDescription(/^Mika’s Speech Therapy \w{3} \d/);
      await expect(zone(page)).toContainText(/You can join until \d{1,2}:\d{2} [AP]M\. The therapist lets you in from Zoom’s waiting room\./);
      expect(await said(), 'nothing is said when the page opens with Join already there').toEqual([]);
      if (info.project.name === 'phone') {
        const box = (await join(page).boundingBox())!;
        expect(box.y + box.height, 'Join is inside the first screen').toBeLessThanOrEqual(844);
        expect(box.height).toBeGreaterThanOrEqual(52);
      }

      const popup = context.waitForEvent('page');
      await join(page).focus();
      await expectRing(page);
      await page.keyboard.press('Enter');
      const tab = await popup;
      await tab.waitForURL('https://example.invalid/**');
      expect(tab.url() === LINK, 'the session’s own link').toBe(true);
      expect(await tab.evaluate(() => window.opener === null), 'no handle on our page').toBe(true);
      await expect(zone(page)).toContainText('Zoom should be open now.');
      await expect(zone(page)).toContainText('Please wait there. The therapist lets you in from Zoom’s waiting room. Not open? Tap Join on Zoom again.');
      await expect(join(page)).toBeFocused();
      expect(await said()).toEqual(['Opening Zoom. Please wait a moment.', 'Zoom should be open now.']);
      await checkScreen(page, info, `${n}-04-opened`);
      await expectNoLinkKept(page);

      const again = context.waitForEvent('page');
      await join(page).click();
      await (await again).waitForURL('https://example.invalid/**');
      await expect.poll(() => joinLog(f.userId)).toBe('allowed,allowed');
      await expectNoLinkKept(page);
      expect(unexpected(problems)).toEqual([]);
    });

    for (const seat of ['attended', 'no_show'] as const) test(`recorded ${seat} while it runs: the page keeps Join and its chip, and the real link opens (case 3)`, async ({ page, context }) => {
      const problems = watchConsole(page);
      const f = await family(['Mika']);
      const id = await session(f, 'Mika', { start: '-20 minutes' });
      setSeat(id, seat);
      await signInParent(page, f.email);
      await openPage(page, where, id);
      await expectSolid(page, ['Join on Zoom']);
      await expect(page.locator('.pb-chips-row').first()).toContainText('Confirmed');
      const popup = context.waitForEvent('page');
      await join(page).click();
      await (await popup).waitForURL('https://example.invalid/**');
      await expect(zone(page)).toContainText('Zoom should be open now.');
      expect(joinLog(f.userId)).toBe('allowed');
      expect(unexpected(problems)).toEqual([]);
    });

    test('time passing: the day before, the same day, the opening, the start, the end (JZ-02, 01, 04, 05, 14)', async ({ page }, info) => {
      const problems = watchConsole(page);
      const { id } = await oneAt(page, where, '23:59', -1);
      const said = await listen(page);
      const line = page.locator(`[data-line="${id}"]`);
      await expect(line).toContainText(`You can join from 2:45 PM on ${dayName()}. The button shows here by itself.`);
      await expect(join(page)).toHaveCount(0);
      await checkScreen(page, info, `${n}-01-before-other-day`);

      await jump(page, at('00:00')); // midnight in the Philippines
      await expect(line).toContainText('You can join from 2:45 PM. The button shows here by itself.');
      await jump(page, at('14:44'));
      await expect(join(page)).toHaveCount(0);
      await checkScreen(page, info, `${n}-02-before-today`);

      await page.locator('main h1').focus();
      await jump(page, at('14:45'));
      await expect(join(page)).toBeVisible();
      await expect(line).toContainText('You can join until 4:00 PM. The therapist lets you in from Zoom’s waiting room.');
      await expect(page.locator('main h1'), 'focus does not move').toBeFocused();
      await expectSolid(page, ['Join on Zoom']);
      expect(await said()).toEqual(['You can join Mika’s session now.']);
      await checkScreen(page, info, `${n}-03-open`);

      await jump(page, at('15:00'));
      await expect(line).toContainText('Started at 3:00 PM. You can still join until 4:00 PM.');
      expect(await said(), 'nothing is said at the start').toHaveLength(1);
      await expect(page.getByText('NEEDS SLP APPROVAL: §16.83')).toBeVisible();
      await checkScreen(page, info, `${n}-05-started`);

      const change = page.locator('#pb-change-h');
      if (where === 'appointment page') await expect(change).toBeVisible();
      await join(page).focus();
      await jump(page, at('16:00'));
      await expect(line).toContainText('This session has ended. Couldn’t get in? Message us and we’ll help.');
      await expect(join(page)).toHaveCount(0);
      await expect(where === 'first page' ? card(page, id).locator('h3') : page.locator('main h1'), 'the button had focus and is gone').toBeFocused();
      await expectRing(page);
      expect(await said()).toEqual(['You can join Mika’s session now.', 'Mika’s session has ended.']);
      await expect(line.getByRole('link', { name: 'Message us' })).toHaveAttribute('href', /m\.me/);
      await checkScreen(page, info, `${n}-12-ended`);
      if (where === 'appointment page') {
        await expect(change, 'Move and Cancel go away at the end').toHaveCount(0);
        await jump(page, at('00:00', 1));
        await expect(zone(page), 'JZ-14 only on the day it ended').toHaveCount(0);
      }
      expect(unexpected(problems)).toEqual([]);
    });

    test('waiting for the answer: the tab’s own page, one ask for two taps, 20 seconds and no more (JZ-07, JZ-30, JZ-11)', async ({ page, context }, info) => {
      const problems = watchConsole(page);
      await oneAt(page, where, '14:50');
      const api = await scriptJoin(page);
      const said = await listen(page);
      api.mode = 'hold';
      const popup = context.waitForEvent('page');
      await pressJoin(page);
      const tab = await popup;
      await expect(tab).toHaveTitle('Opening Zoom…');
      await expect(tab.locator('p')).toHaveText(['Opening Zoom…', 'Please wait a moment. If nothing happens, close this tab and go back to the clinic’s page.']);
      expect(
        await tab.evaluate(() => {
          const s = getComputedStyle(document.body);
          return [document.documentElement.lang, s.backgroundColor, s.color, s.fontSize, s.paddingLeft];
        }),
      ).toEqual(['en', 'rgb(251, 247, 242)', 'rgb(49, 81, 102)', '18px', '24px']);
      await tab.screenshot({ path: `${SHOTS}/${n}-03c-new-tab-waiting-${info.project.name}.png` });

      const waiting = page.getByRole('button', { name: 'Opening Zoom…', exact: true });
      await expect(waiting).toBeFocused();
      await expect(waiting).toHaveAttribute('aria-disabled', 'true');
      await expect(zone(page)).toContainText('Please wait a moment.');
      await expectSolid(page, []);
      await waiting.click({ force: true });
      await page.keyboard.press('Enter');
      expect(api.calls, 'a second tap does nothing').toBe(1);
      expect(await said()).toEqual(['Opening Zoom. Please wait a moment.']);
      await checkScreen(page, info, `${n}-03b-opening`);

      const closed = tab.waitForEvent('close');
      await page.clock.fastForward(20_000);
      await closed;
      const box = alertBox(page, JZ11);
      await expect(box).toBeFocused();
      await expectRing(page);
      await expect(box).toContainText(
        'The connection dropped or something went wrong on our side. Check your signal or Wi-Fi, then tap Join on Zoom again. Our latest email about this session may also have the Zoom link.',
      );
      await expectSolid(page, ['Join on Zoom']);
      await checkScreen(page, info, `${n}-08-no-connection`);
      api.release(); // the late answer
      await page.waitForTimeout(300);
      await expect(box).toBeVisible();
      expect(context.pages()).toHaveLength(1);

      // No connection at all, and a server error: the same message again, each time with focus.
      for (const mode of ['abort', 500] as const) {
        api.mode = mode;
        await page.keyboard.press('Tab');
        await expect(join(page)).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(box).toBeFocused();
        await expect.poll(() => context.pages().length).toBe(1);
      }
      await expectNoLinkKept(page);
      expect(unexpected(problems)).toEqual([]);
    });

    test('the parent closes the tab while it waits: back to the button, no message', async ({ page, context }) => {
      await oneAt(page, where, '14:50');
      const api = await scriptJoin(page);
      api.mode = 'hold';
      const popup = context.waitForEvent('page');
      await join(page).click();
      const tab = await popup;
      await expect(tab).toHaveTitle('Opening Zoom…');
      await tab.close();
      await page.clock.runFor(1_000);
      await expect(join(page)).toBeVisible();
      await expect(zone(page)).toContainText('You can join until 4:00 PM.');
      await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    });

    test('the browser blocks the tab: "Open Zoom here" asks again and opens it on this page; Back returns (JZ-09, JZ-08)', async ({ page, context }, info) => {
      await oneAt(page, where, '14:50');
      const api = await scriptJoin(page);
      api.mode = 'link';
      const here = page.getByRole('button', { name: HERE });
      const waiting = page.getByRole('button', { name: 'Opening Zoom…', exact: true });
      await blockTabs(page);
      await join(page).click();
      const box = alertBox(page, 'Zoom didn’t open');
      await expect(box).toBeFocused();
      await expect(box).toContainText('Your browser stopped it from opening. Tap the button to open Zoom on this page.');
      expect(api.calls, 'the API is not asked: nothing was opened').toBe(0);
      await expect(page.getByRole('button', { name: 'Open Zoom here for Mika', exact: true })).toBeVisible();
      await expectSolid(page, ['Open Zoom here']);
      await page.keyboard.press('Tab');
      await expect(here, 'the next Tab stop is the button').toBeFocused();
      await checkScreen(page, info, `${n}-06-blocked`);

      // A failure works the same, with no tab to close; the button stays "Open Zoom here".
      api.mode = 500;
      await here.click();
      await expect(alertBox(page, JZ11)).toContainText('then tap Open Zoom here again.');

      // A phone that opens the Zoom app leaves our page where it is (a 204 does the same): JZ-08 after 10 seconds.
      await meeting(context, 204);
      api.mode = 'link';
      await here.click();
      await expect(waiting).toBeVisible();
      await expect.poll(() => api.calls).toBe(2);
      await page.waitForTimeout(500);
      await expect(waiting, 'still waiting before the 10 seconds').toBeVisible();
      await page.clock.fastForward(10_000);
      await expect(zone(page)).toContainText('Not open? Tap Open Zoom here again.');
      await expectNoLinkKept(page);

      // Or on coming back into view.
      await here.click();
      await expect.poll(() => api.calls).toBe(3);
      await page.waitForTimeout(500);
      await expect(waiting).toBeVisible();
      await comeBack(page);
      await expect(zone(page)).toContainText('Zoom should be open now.');

      // Opened on this page: the phone's Back button returns, to the normal state.
      await meeting(context, 200);
      await here.click();
      await page.waitForURL('https://example.invalid/**');
      await page.goBack();
      await expect(join(page)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Opening Zoom…' })).toHaveCount(0);
      await expectNoLinkKept(page);
    });

    test('refused, and nothing changed: the real API before the window; Messenger, Call, Try again (JZ-10)', async ({ page, context }, info) => {
      const problems = watchConsole(page);
      // The browser's clock says the window is open, the database's clock says no: the API decides (§7.4).
      const { f } = await oneAt(page, where, '14:50');
      await pressJoin(page);
      const box = alertBox(page, JZ10);
      await expect(box).toBeFocused();
      await expectRing(page);
      await expect(box).toContainText('Please check the date and time above. If it’s time for your session, message or call the clinic and we’ll help. Paki-message o tawagan po kami.');
      await expect.poll(() => context.pages().length, { message: 'the tab is closed' }).toBe(1);
      expect(joinLog(f.userId)).toBe('denied');
      await expectSolid(page, ['Message us on Messenger']);
      await expect(join(page)).toHaveCount(0);
      await page.keyboard.press('Tab');
      await expect(box.getByRole('link', { name: 'Message us on Messenger' })).toBeFocused();
      await checkScreen(page, info, `${n}-07-refused`);

      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(box.getByRole('button', { name: 'Try again' })).toBeFocused();
      const api = await scriptJoin(page);
      api.mode = 'hold';
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Opening Zoom…', exact: true }), 'focus goes on to the waiting button').toBeFocused();
      await expect.poll(() => api.calls).toBe(1);
      api.release();
      await expect(zone(page)).toContainText('Zoom should be open now.');

      // Refused, and the session can't be read again: the same JZ-10.
      api.mode = 403;
      await page.route(READS, (r) => r.abort());
      await join(page).click();
      await expect(box).toBeFocused();
      expect(unexpected(problems)).toEqual([]);
    });

    test('refused, because the session changed: JZ-12 above what is now true', async ({ page }, info) => {
      const { id } = await oneAt(page, where, '14:50');
      const api = await scriptJoin(page);
      api.mode = 404;
      await apiSays(page, id, later);
      await join(page).click();
      const box = alertBox(page, 'This session has changed');
      await expect(box).toBeFocused();
      await expect(box).toContainText('Please check the date, time and status above. Questions? Message us or call the clinic.');
      await expect(page.locator('.pb-when')).toContainText('5:00 to 6:00 PM');
      await expect(zone(page)).toContainText('You can join from 4:45 PM.');
      await checkScreen(page, info, `${n}-09-changed`);

      await page.unroute(READS);
      await page.reload({ waitUntil: 'networkidle' });
      await apiSays(page, id, (a) => ({ ...a, mode: 'face_to_face', joinWindowMinutes: null }));
      await join(page).click();
      await expect(box).toBeFocused();
      await expect(zone(page).getByRole('button')).toHaveCount(0);
      await expect(zone(page)).not.toContainText('You can join');
    });

    test('refused, and only the clinic’s window changed: JZ-10 while it is open; not open yet: its line, no JZ-12, focus on the heading', async ({ page }) => {
      const { id } = await oneAt(page, where, '14:50');
      const api = await scriptJoin(page);
      api.mode = 404;
      await apiSays(page, id, (a) => ({ ...a, joinWindowMinutes: 12 }));
      await pressJoin(page);
      const box = alertBox(page, JZ10);
      await expect(box).toBeFocused();
      await expectSolid(page, ['Message us on Messenger']);

      await apiSays(page, id, (a) => ({ ...a, joinWindowMinutes: 5 }));
      await box.getByRole('button', { name: 'Try again' }).focus();
      await page.keyboard.press('Enter');
      await expect(zone(page)).toContainText('You can join from 2:55 PM. The button shows here by itself.');
      await expect(zone(page).getByRole('button')).toHaveCount(0);
      await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
      const heading = where === 'first page' ? card(page, id).locator('h3') : page.locator('main h1');
      await expect(heading, 'the button had focus and is gone').toBeFocused();

      // The new window opens: the button, not the old refusal, and focus stays.
      await jump(page, at('14:55'));
      await expect(join(page)).toBeVisible();
      await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
      await expect(heading).toBeFocused();
    });

    test('refused, and the session has ended: JZ-14 with focus, not said twice', async ({ page }) => {
      const { id } = await oneAt(page, where, '15:30');
      const api = await scriptJoin(page);
      const said = await listen(page);
      api.mode = 404;
      await apiSays(page, id, (a) => ({ ...a, status: 'completed' }));
      await pressJoin(page);
      const line = page.locator(`[data-line="${id}"]`);
      await expect(line).toContainText('This session has ended.');
      await expect(line).toBeFocused();
      await expectRing(page);
      await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
      expect(await said()).toEqual(['Opening Zoom. Please wait a moment.']);
    });

    test('signed out: the tab closes and the sign-in page opens (case 11)', async ({ page, context }) => {
      await oneAt(page, where, '14:50');
      // Signed out on another device: this page still shows its button.
      expect(await page.evaluate(async () => (await fetch('/api/v1/auth/sign-out', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).ok)).toBe(true);
      await join(page).click();
      await page.waitForURL('**/sign-in');
      await expect.poll(() => context.pages().length).toBe(1);
    });

    test('coming back into view: the clock at once, then a quiet read; a failed read changes nothing', async ({ page }) => {
      const { id } = await oneAt(page, where, '14:30');
      const said = await listen(page);
      await page.locator('main h1').focus();
      // The phone slept through the opening: no timer ran, only the clock moved on.
      await setVisible(page, 'hidden');
      await page.clock.setSystemTime(new Date(at('14:50')));
      await page.route(READS, (r) => r.abort());
      await setVisible(page, 'visible');
      await expect(join(page)).toBeVisible();
      await expect.poll(said).toEqual(['You can join Mika’s session now.']);
      await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
      await expect(page.locator('main h1')).toBeFocused();

      // The clinic moved it meanwhile: the quiet read shows it, with no skeleton and no message.
      await apiSays(page, id, later);
      await comeBack(page);
      await expect(zone(page)).toContainText('You can join from 4:45 PM.');
      await expect(page.locator('.skel')).toHaveCount(0);
      await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
      await expect(page.locator('main h1')).toBeFocused();
      expect(await said()).toHaveLength(1);
    });

    test('a quiet read never replaces the zone while a tap waits; it is done afterwards', async ({ page, context }) => {
      const { id } = await oneAt(page, where, '14:50');
      const api = await scriptJoin(page);
      api.mode = 'hold';
      const popup = context.waitForEvent('page');
      await join(page).click();
      await popup;
      await apiSays(page, id, later);
      await comeBack(page);
      await page.waitForTimeout(400);
      await expect(page.getByRole('button', { name: 'Opening Zoom…', exact: true })).toBeVisible();
      await expect(page.locator('.pb-when')).toContainText('3:00 to 4:00 PM');
      api.release();
      await expect(page.locator('.pb-when')).toContainText('5:00 to 6:00 PM');
      await expect(zone(page)).toContainText('You can join from 4:45 PM.');
    });

    test('the window is the clinic’s setting in the database: a new value changes the page, with no code change (§5.11)', async ({ page }) => {
      await oneAt(page, where, '14:30');
      await expect(zone(page)).toContainText('You can join from 2:45 PM.');
      const before = sql('SELECT join_window_before FROM lfh.clinic_setting;');
      try {
        sql(`UPDATE lfh.clinic_setting SET join_window_before = interval '40 minutes';`);
        await page.reload({ waitUntil: 'networkidle' });
        await expect(join(page)).toBeVisible();
      } finally {
        sql(`UPDATE lfh.clinic_setting SET join_window_before = :'w'::interval;`, { w: before });
      }
    });
  });
}

test.describe('Join on Zoom, the first page only', () => {
  test('two children, back to back: one solid button, both names, then one after the first ends (JZ-06, JZ-21)', async ({ page, context }, info) => {
    const problems = watchConsole(page);
    const f = await family(['Mika', 'Paolo']);
    const a = await session(f, 'Mika', { start: at('15:00') });
    const b = await session(f, 'Paolo', { start: at('16:00') });
    await signInParent(page, f.email);
    await clockAt(page, at('15:44'));
    await openPage(page, 'first page', a);
    const said = await listen(page);
    await expectSolid(page, ['Join on Zoom']);
    await expect(card(page, b)).toContainText('You can join from 3:45 PM.');

    await jump(page, at('15:45'));
    await expect(join(page)).toHaveCount(2);
    await expectSolid(page, ['Join on Zoom for Mika']);
    await expect(join(page).locator('.sr'), 'both names are visible').toHaveCount(0);
    await expect(card(page, b)).toContainText('Starts at 4:00 PM. You can join now and wait in Zoom.');
    expect(await said()).toEqual(['You can join Paolo’s session now.']);
    await checkScreen(page, info, 'home-10-two-children');

    // A tap on one changes nothing on the other; a refused second card has outlined buttons only.
    const api = await scriptJoin(page);
    api.mode = 404;
    await card(page, b).getByRole('button', { name: JOIN }).click();
    await expect(alertBox(page, JZ10)).toBeFocused();
    await expect(card(page, a)).toContainText('Started at 3:00 PM.');
    await expectSolid(page, ['Join on Zoom for Mika']);
    await expect(card(page, b).getByRole('link', { name: 'Message us on Messenger' })).toHaveClass(/btn-ghost/);
    await checkScreen(page, info, 'home-11-two-children-one-refused');
    api.mode = 'link';
    await card(page, b).getByRole('button', { name: 'Try again' }).click();
    await expect(card(page, b)).toContainText('Zoom should be open now.');
    await expect.poll(() => context.pages().length).toBe(2);

    await jump(page, at('16:00'));
    await expect(card(page, a)).toContainText('This session has ended.');
    await expectSolid(page, ['Join on Zoom']);
    await expect(page.getByRole('button', { name: 'Join on Zoom for Paolo', exact: true })).toBeVisible();
    await expect(card(page, b), 'the start does not remove the result').toContainText('Zoom should be open now.');
    expect(unexpected(problems)).toEqual([]);
  });

  test('refused, and the session is no longer in the list: JZ-13 above the list', async ({ page, context }, info) => {
    const f = await family(['Mika']);
    const id = await session(f, 'Mika', { start: at('15:00') });
    await session(f, 'Mika', { start: at('10:00', 2) });
    await signInParent(page, f.email);
    await clockAt(page, at('14:50'));
    await openPage(page, 'first page', id);
    setSeat(id, 'cancelled'); // for real: the API refuses the link and leaves the session out of the list
    await join(page).click();
    const box = alertBox(page, 'This session is no longer in your appointments');
    await expect(box).toBeFocused();
    await expect(box).toContainText('It may have ended or been cancelled. Questions? Message us or call the clinic.');
    await expect(card(page, id)).toHaveCount(0);
    await expect.poll(() => context.pages().length).toBe(1);
    expect(joinLog(f.userId)).toBe('denied');
    await page.keyboard.press('Tab');
    await expect(box.getByRole('link', { name: 'Message us on Messenger' })).toBeFocused();
    await checkScreen(page, info, 'home-13-gone');
  });

  test('a card that leaves in a quiet read just goes; focus goes to "Your appointments"', async ({ page }) => {
    const { id } = await oneAt(page, 'first page', '14:50');
    await join(page).focus();
    await apiSays(page, id, () => null);
    await comeBack(page);
    await expect(page.getByRole('heading', { name: 'No upcoming appointments' })).toBeVisible();
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    await expect(page.locator('#pb-up-h')).toBeFocused();
  });

  test('"See this appointment" is a text link on every card; face-to-face and unconfirmed sessions have no button (JZ-03)', async ({ page }, info) => {
    const f = await family(['Mika', 'Paolo', 'Sam']);
    const waits = await session(f, 'Mika', { start: at('15:00'), seat: 'pending' });
    const inPerson = await session(f, 'Paolo', { start: at('15:00'), mode: 'face_to_face' });
    const unpaid = await session(f, 'Sam', { start: at('15:00'), seat: 'pending', paid: true });
    await signInParent(page, f.email);
    await clockAt(page, at('14:50'));
    await openPage(page, 'first page', waits);
    for (const id of [waits, unpaid]) await expect(zone(page, id)).toContainText('After the clinic confirms this booking, you’ll see here when you can join on Zoom.');
    await expect(zone(page, inPerson)).toHaveCount(0);
    await expect(join(page)).toHaveCount(0);
    const links = page.getByRole('link', { name: 'See this appointment' });
    await expect(links).toHaveCount(3);
    for (const l of await links.all()) await expect(l).toHaveClass('link-btn');
    await checkScreen(page, info, 'home-14-not-confirmed');
  });
});

test.describe('Join on Zoom, the appointment page only', () => {
  test('not confirmed: JZ-03; with "What happens next" it is left out; face-to-face: the address', async ({ page }, info) => {
    const f = await family(['Mika', 'Paolo']);
    const unpaid = await session(f, 'Mika', { start: at('15:00'), seat: 'pending', paid: true });
    const inPerson = await session(f, 'Paolo', { start: at('15:00'), mode: 'face_to_face' });
    await signInParent(page, f.email);
    await clockAt(page, at('14:50'));
    await openPage(page, 'appointment page', unpaid);
    await expect(zone(page)).toContainText('After the clinic confirms this booking, you’ll see here when you can join on Zoom.');
    await expectSolid(page, ['Upload payment proof']);
    await checkScreen(page, info, 's4-14-not-confirmed');
    await apiSays(page, unpaid, (a) => ({
      ...a,
      seats: (a.seats as { payment: Body }[]).map((s) => ({ ...s, payment: { ...s.payment, proofs: 1, latest: { status: 'submitted', from: 'portal', sentAt: at('09:00') } } })),
    }));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'What happens next' })).toBeVisible();
    await expect(zone(page)).toHaveCount(0);
    await page.unroute(READS);
    await openPage(page, 'appointment page', inPerson);
    await expect(zone(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Get directions/ })).toBeVisible();
  });

  test('"Too close" with Join: its buttons are outlined, and gone while JZ-10 shows; one solid button (spec §7)', async ({ page }, info) => {
    const { id } = await oneAt(page, 'appointment page', '14:50');
    await apiSays(page, id, (a) => ({ ...a, canChange: false, changeUntil: at('15:00', -1) }));
    await page.reload({ waitUntil: 'networkidle' });
    const close = page.locator('.warn-box').filter({ hasText: 'Too close to the session to change it here' });
    await expect(close.getByRole('link', { name: 'Message us on Messenger' })).toHaveClass(/btn-ghost/);
    await expectSolid(page, ['Join on Zoom']);
    await checkScreen(page, info, 's4-03d-open-too-close');
    const api = await scriptJoin(page);
    api.mode = 404;
    await join(page).click();
    await expect(alertBox(page, JZ10)).toBeFocused();
    await expect(close).toBeVisible();
    await expect(close.getByRole('link')).toHaveCount(0);
    await expectSolid(page, ['Message us on Messenger']);
    await checkScreen(page, info, 's4-07b-refused-too-close');
    await jump(page, at('16:00'));
    await expect(close).toHaveCount(0);
  });

  test('refused: cancelled shows JZ-12; not found any more shows "We couldn’t find this appointment" (PB-20)', async ({ page }, info) => {
    const { id } = await oneAt(page, 'appointment page', '14:50');
    const api = await scriptJoin(page);
    api.mode = 404;
    await apiSays(page, id, (a) => ({ ...a, status: 'cancelled', seats: (a.seats as object[]).map((s) => ({ ...s, state: 'cancelled' })) }));
    await join(page).click();
    await expect(alertBox(page, 'This session has changed')).toBeFocused();
    await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
    await expect(join(page)).toHaveCount(0);
    await checkScreen(page, info, 's4-09b-changed-cancelled');

    await page.unroute(READS);
    await page.reload({ waitUntil: 'networkidle' });
    await apiSays(page, id, () => null);
    await join(page).click();
    const heading = page.getByRole('heading', { name: 'We couldn’t find this appointment' });
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
  });

  test('a seat with no name: "your child" (JZ-21, JZ-40)', async ({ page }) => {
    const { id } = await oneAt(page, 'appointment page', '14:44');
    await apiSays(page, id, (a) => ({ ...a, seats: (a.seats as object[]).map((s) => ({ ...s, firstName: null })) }));
    await page.reload({ waitUntil: 'networkidle' });
    const said = await listen(page);
    await jump(page, at('14:45'));
    await expect(page.getByRole('button', { name: 'Join on Zoom for your child', exact: true })).toBeVisible();
    expect(await said()).toEqual(['You can join your child’s session now.']);
  });
});

test('staff Today: no promise of a time for Open Zoom (spec §9)', async ({ page }, info) => {
  await page.goto('/staff/preview', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Next session, today' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Open Zoom shows here at');
  await checkScreen(page, info, 'staff-today');
});
