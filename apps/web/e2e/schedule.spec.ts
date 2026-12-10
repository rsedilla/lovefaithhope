import { type Page, type TestInfo, expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaff, ownClientIp, sql } from './account-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';
import { addSession, addTimeOff, createTherapist, manilaDate, setUsualHours, setUsualLink, signInStaff } from './schedule-kit';

// Launch 2 Increment 2 in the browser: Availability and time off with the Zoom link (design/staff-dashboard
// screens 47, 47b-e, 48, 49, 50, 50b-c, 54, 54b-c) and the staff calendar (design/therapist-calendar, month
// option A). Synthetic accounts, children and example.invalid links only (SKILL.md §1.3, §12.12). Screenshots go
// to qa/dev-screens/increment-2 (§15.12).

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/increment-2', import.meta.url));
const PROD = 'http://localhost:8081';
const USUAL = 'https://example.invalid/j/5550001111?pwd=synthetic-usual';

test.beforeEach(async ({ context }) => {
  await ownClientIp(context);
  // example.invalid never resolves; the tab a Zoom link opens gets a synthetic page instead.
  await context.route('https://*.example.invalid/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Synthetic meeting</title>' }));
  await context.route('https://example.invalid/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Synthetic meeting</title>' }));
});

/** A day of its own per project and test, so the two seeded children are never double-booked (§6.3). */
function dayFor(info: TestInfo, n: number): string {
  return manilaDate((info.project.name === 'phone' ? 20 : 40) + n);
}

async function noSidewaysScroll(page: Page, label: string): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${label}: page scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
}

/** Every visible button, link-button and form control in `scope` is at least 44 × 44 px (SKILL.md §13.4). */
async function expectTargets(page: Page, scope = 'main'): Promise<void> {
  const small = await page.evaluate((sel) => {
    const out: string[] = [];
    const root = document.querySelector(sel);
    if (!root) return ['no scope'];
    for (const el of root.querySelectorAll<HTMLElement>('button, a.btn, a.link-btn, select, input:not([type=checkbox]):not([type=radio]), label.check, .radio label')) {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || style.visibility === 'hidden') continue;
      if (r.height < 44 || r.width < 44) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  }, scope);
  expect(small, 'targets under 44 x 44 px').toEqual([]);
}

/** The element with keyboard focus shows a visible ring (SKILL.md §13.4). */
async function expectVisibleFocus(page: Page): Promise<void> {
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return 'none';
    const s = getComputedStyle(el);
    const host = el.closest('label.check') ?? el;
    const hs = getComputedStyle(host);
    return s.outlineStyle !== 'none' ? s.outlineStyle : hs.outlineStyle !== 'none' ? hs.outlineStyle : s.boxShadow;
  });
  expect(ring, 'focus ring').not.toBe('none');
}

async function openPage(page: Page, url: string, heading: string): Promise<void> {
  await page.goto(url, { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toHaveText(heading);
}

test.describe('Availability and time off (screens 47-50)', () => {
  test('47b nothing set yet, then 48: set Monday’s hours by keyboard', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist();
    await signInStaff(page, t);
    await openPage(page, '/staff/availability', 'Availability and time off');
    await expect(page.locator('.s-side a[href="/staff/availability"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Set your weekly hours' })).toBeVisible();
    await expect(page.getByText('No time off coming up.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No Zoom link yet' })).toBeVisible();
    await expect(page.locator('.flag[data-flag="open"]')).toContainText('§16.1');
    await expect(page.getByLabel('Therapist', { exact: true })).toHaveCount(0);
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, '47b');
    await shot(page, info, '47b-availability-nothing-set', true, SHOTS);

    const opener = page.getByRole('button', { name: 'Set Monday’s hours' });
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Monday hours' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Monday hours' })).toBeFocused();
    await expect(dialog.getByLabel('From')).toHaveValue('09:00');
    await page.keyboard.press('Tab');
    await expectVisibleFocus(page);
    await dialog.getByRole('button', { name: 'Add another block' }).click();
    await expect(dialog.getByRole('group', { name: 'Second block', exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectTargets(page, 'dialog');
    await shot(page, info, '48-edit-day-hours', false, SHOTS);

    // Overlapping blocks are refused with words, next to the blocks.
    await dialog.getByRole('group', { name: 'Second block', exact: true }).getByLabel('From').selectOption('10:00');
    await dialog.getByRole('button', { name: 'Save Monday hours' }).click();
    await expect(dialog.getByRole('alert')).toContainText('The blocks overlap');
    await shot(page, info, '48b-edit-day-hours-overlap', false, SHOTS);
    await dialog.getByRole('button', { name: /Remove this block.*Second block/ }).click();
    await dialog.getByLabel('Face-to-face').uncheck();
    await dialog.getByRole('button', { name: 'Save Monday hours' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Monday hours saved.' })).toBeVisible();
    const monday = page.locator('.hours-list li').first();
    await expect(monday).toContainText('9:00 AM–5:00 PM');
    await expect(page.getByText('Changing a day never moves sessions already booked.')).toBeVisible();
    const saved = sql(`SELECT count(*) FROM lfh.therapist_weekly_hours WHERE therapist_id = :'t' AND iso_weekday = 1 AND allows_online AND NOT allows_face_to_face;`, { t: t.therapistId });
    expect(saved).toBe('1');
    await shot(page, info, '47f-availability-hours-saved', true, SHOTS);

    // Esc closes a dialog and focus goes back to the control that opened it.
    const change = page.getByRole('button', { name: 'Change Tuesday hours' });
    await change.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Tuesday hours' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(change).toBeFocused();
    await expectVisibleFocus(page);

    // "I don't work on Tuesdays" for a day with no hours saves nothing new.
    await change.click();
    const tue = page.getByRole('dialog', { name: 'Tuesday hours' });
    await tue.getByLabel('I don’t work on Tuesdays').check();
    await expect(tue.getByRole('group', { name: 'First block', exact: true })).toHaveCount(0);
    await tue.getByRole('button', { name: 'Save Tuesday hours' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Tuesday hours saved.' })).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('47 with hours, time off and a link; 49: time off over a booked session warns and still saves', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist();
    setUsualHours(t);
    setUsualLink(t, USUAL);
    const day = dayFor(info, 1);
    const far = manilaDate(75);
    addTimeOff(t, `${far}T00:00:00+08:00`, `${manilaDate(76)}T00:00:00+08:00`, 'leave');
    const session = addSession(t, { child: 'A1', date: day, time: '10:00', seat: 'confirmed' });
    await signInStaff(page, t);
    await openPage(page, '/staff/availability', 'Availability and time off');
    await expect(page.locator('.hours-list li')).toHaveCount(7);
    await expect(page.locator('.hours-list li').first()).toContainText('9:00 AM–12:00 PM, 1:00–5:00 PM');
    await expect(page.locator('.hours-list li').first()).toContainText('Online and face-to-face');
    await expect(page.locator('.hours-list li').nth(5)).toContainText('Online only');
    await expect(page.locator('.hours-list li').nth(6)).toContainText('Not working');
    await expect(page.locator('.off-list li')).toHaveCount(1);
    await expect(page.locator('.off-list li')).toContainText('all day');
    await expect(page.locator('.zoom-host')).toHaveText('example.invalid');
    await expect(page.getByText('Only the site name is shown.')).toBeVisible();
    // The link itself is nowhere in the page (SKILL.md §7.8).
    expect(await page.content()).not.toContain('5550001111');
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, '47');
    await shot(page, info, '47-availability', true, SHOTS);

    await page.getByRole('button', { name: 'Add time off' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add time off' });
    await expect(dialog.getByLabel('All day')).toBeChecked();
    await dialog.getByLabel('From').fill(day);
    await dialog.getByLabel('Until').fill(day);
    await dialog.getByLabel('Holiday').check();
    await expect(dialog.getByText('1 session is already booked in that time')).toBeVisible();
    await expect(dialog.getByText('You can still save. Time off doesn’t move or cancel them.')).toBeVisible();
    await expect(dialog.locator('.conf-list li')).toContainText('Child, Speech Therapy, online');
    await expect(dialog.getByText('No reason is needed. Families see only that the time isn’t free.')).toBeVisible();
    await expectNoAxeViolations(page);
    await expectTargets(page, 'dialog');
    await shot(page, info, '49-add-time-off', false, SHOTS);
    await dialog.getByRole('button', { name: 'Add time off' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Time off added.' })).toContainText('1 booked session is still in that time');
    await expect(page.locator('.off-list li')).toHaveCount(2);
    expect(sql(`SELECT status::text FROM lfh.appointment WHERE id = :'id';`, { id: session })).toBe('confirmed');
    await shot(page, info, '47g-availability-time-off-added', true, SHOTS);

    // Time off that overlaps time off is refused, with words at the dates.
    await page.getByRole('button', { name: 'Add time off' }).click();
    await dialog.getByLabel('From').fill(day);
    await dialog.getByLabel('Until').fill(day);
    await dialog.getByLabel('All day').uncheck();
    await expect(dialog.getByLabel('Starts at')).toBeVisible();
    await dialog.getByRole('button', { name: 'Add time off' }).click();
    await expect(dialog.getByText('There is already time off in that time.')).toBeVisible();
    await expect(dialog.getByLabel('From')).toHaveAttribute('aria-invalid', 'true');
    await shot(page, info, '49b-add-time-off-overlap', false, SHOTS);
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('button', { name: /^Remove time off/ }).first().click();
    await expect(page.getByRole('status').filter({ hasText: 'Time off removed.' })).toBeVisible();
    await expect(page.locator('.off-list li')).toHaveCount(1);
    // The browser itself logs the refused overlap (409) asked for above; nothing else may be logged.
    expect(problems.filter((p) => !p.includes('status of 409'))).toEqual([]);
  });

  test('50, 50b, 50c: change the Zoom link; 47c: saved; Test link opens it and is logged', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist();
    setUsualHours(t);
    setUsualLink(t, USUAL);
    await signInStaff(page, t);
    await openPage(page, '/staff/availability', 'Availability and time off');
    await page.getByRole('button', { name: 'Change link' }).click();
    const dialog = page.getByRole('dialog', { name: 'Change your Zoom link' });
    const field = dialog.getByLabel('New Zoom link');
    await expect(field).toHaveValue('');
    await expect(field).toHaveAttribute('maxlength', '500');
    await expect(dialog.getByText('Your current link is not shown here.')).toBeVisible();
    await expect(dialog.getByText('The change log keeps only the site name and a fingerprint, never the whole link.')).toBeVisible();
    await expectNoAxeViolations(page);
    await expectTargets(page, 'dialog');
    await shot(page, info, '50-change-zoom-link', false, SHOTS);

    await field.fill('zoom.us/j/0000000000');
    await dialog.getByRole('button', { name: 'Save link' }).click();
    await expect(dialog.getByText('This link doesn’t start with https://. Copy the whole link from Zoom and paste it again.')).toBeVisible();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAttribute('aria-describedby', /zurl-err/);
    await expectNoAxeViolations(page);
    await shot(page, info, '50b-zoom-link-not-https', false, SHOTS);

    const next = 'https://meet.example.invalid/room-synthetic-7788';
    await field.fill(next);
    await expect(dialog.getByText('This isn’t a zoom.us link. Check that it’s the right one. You can still save it.')).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, '50c-zoom-link-not-zoom', false, SHOTS);
    await dialog.getByRole('button', { name: 'Save link' }).click();
    const savedBox = page.getByRole('status').filter({ hasText: 'Zoom link saved.' });
    await expect(savedBox).toBeVisible();
    await expect(page.locator('.zoom-host')).toHaveText('meet.example.invalid');
    expect(await page.content()).not.toContain('room-synthetic-7788');
    expect(sql(`SELECT url FROM lfh.meeting_link WHERE therapist_id = :'t';`, { t: t.therapistId })).toBe(next);
    await expectNoAxeViolations(page);
    await shot(page, info, '47c-availability-link-saved', true, SHOTS);

    const logged = () => Number(sql(`SELECT count(*) FROM audit.access_log WHERE actor_user_id = :'u' AND resource = 'meeting_url' AND outcome = 'allowed';`, { u: t.id }));
    const before = logged();
    const [popup] = await Promise.all([page.waitForEvent('popup'), savedBox.getByRole('button', { name: 'Test link' }).click()]);
    await popup.waitForURL(next);
    expect(await popup.evaluate(() => window.opener)).toBeNull();
    await popup.close();
    expect(logged()).toBe(before + 1);
    expect(await page.content()).not.toContain('room-synthetic-7788');
    // Nothing about the link is kept on the device (§7.8, §9.9).
    const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    expect(stored).not.toContain('example.invalid');
    expect(problems).toEqual([]);
  });

  test('47d loading and 47e error, then Try again', async ({ page }, info) => {
    const t = await createTherapist();
    setUsualHours(t);
    await signInStaff(page, t);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/v1/staff/therapists/*/weekly-hours', async (r) => {
      await gate;
      await r.continue();
    });
    await page.goto('/staff/availability');
    await expect(page.getByText('Loading your hours…')).toBeAttached();
    await expect(page.locator('.skel').first()).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, '47d-availability-loading', true, SHOTS);
    release();
    await expect(page.locator('.hours-list li')).toHaveCount(7);

    await page.unroute('**/api/v1/staff/therapists/*/weekly-hours');
    await page.route('**/api/v1/staff/therapists/*/weekly-hours', (r) => r.fulfill({ status: 503, contentType: 'application/problem+json', body: '{"status":503,"code":"unavailable"}' }));
    await page.reload();
    const alert = page.getByRole('alert').filter({ hasText: 'Your hours didn’t load' });
    await expect(alert).toContainText('Check the connection, then try again. Nothing was changed.');
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await shot(page, info, '47e-availability-error', true, SHOTS);
    await page.unroute('**/api/v1/staff/therapists/*/weekly-hours');
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.hours-list li')).toHaveCount(7);
  });
});

test.describe('Staff calendar (day, week, month; details; screen 54)', () => {
  test('day, week and month show the sessions, unconfirmed apart from confirmed, and time off', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist();
    setUsualHours(t);
    setUsualLink(t, USUAL);
    const day = dayFor(info, 3);
    addSession(t, { child: 'A1', date: day, time: '09:00', seat: 'confirmed' });
    addSession(t, { child: 'B1', date: day, time: '11:00', mode: 'face_to_face' });
    addSession(t, { child: 'A1', date: day, time: '13:00', seat: 'cancelled' });
    addTimeOff(t, `${day}T15:00:00+08:00`, `${day}T17:00:00+08:00`, 'training');
    await signInStaff(page, t);

    // The menu item and the Today calendar lead here; it opens on today's Day view.
    await page.goto('/staff/calendar', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('My calendar');
    await expect(page.getByRole('button', { name: 'Day', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.cal-title')).toContainText('today');
    await expect(page.getByText(/^Nothing booked on /)).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, 'cal-08-day-empty', true, SHOTS);

    await openPage(page, `/staff/calendar?view=day&date=${day}`, 'My calendar');
    const sessions = page.locator('.day-grid button.sess');
    await expect(sessions).toHaveCount(4);
    await expect(page.getByRole('button', { name: /^9:00–10:00 AM, Child, Speech Therapy, online\. Open details\.$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^11:00 AM–12:00 PM, Child, Speech Therapy, face-to-face, room 1, waiting for (clinic|payment)\. Open details\.$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^1:00–2:00 PM, Child, Speech Therapy, online, cancelled\. Open details\.$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Time off, 3:00–5:00 PM. Open details.' })).toBeVisible();
    await expect(page.locator('.cal-sum')).toContainText('2 sessions');
    await expect(page.locator('.cal-sum')).toContainText('1 cancelled');
    await expect(page.locator('.sess.k-payment, .sess.k-clinic')).toHaveCount(1);
    await expect(page.locator('.sess.k-confirmed')).toHaveCount(1);
    if (info.project.name === 'phone') {
      const legend = page.getByRole('button', { name: 'What the colours and icons mean' });
      await expect(page.locator('#legend-list')).toBeHidden();
      await legend.click();
      await expect(legend).toHaveAttribute('aria-expanded', 'true');
    }
    await expect(page.locator('#legend-list')).toContainText('Waiting for payment');
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, 'day');
    await shot(page, info, 'cal-07-day', true, SHOTS);

    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`view=week&date=${day}`));
    if (info.project.name === 'laptop') {
      await expect(page.locator('table.week-grid')).toBeVisible();
      await expect(page.locator('table.week-grid button.sess')).toHaveCount(4);
      await expect(page.locator('table.week-grid td.is-off')).toHaveCount(2);
    } else {
      await expect(page.locator('.week-list > li')).toHaveCount(7);
      await expect(page.locator('.week-list button.sess')).toHaveCount(4);
      await expect(page.locator('.week-list .sess-status').first()).toBeVisible();
    }
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, 'week');
    await shot(page, info, info.project.name === 'laptop' ? 'cal-06-week' : 'cal-05-week', true, SHOTS);

    await page.getByRole('button', { name: 'Month', exact: true }).click();
    const cell = page.locator(`.mcell[data-day="${day}"]`);
    await expect(cell).toHaveAttribute('aria-label', /\. 2 sessions, 1 not confirmed yet, time off\. Open day\.$/);
    // Option A: one dot per session, filled = confirmed, ring = not confirmed yet; cancelled is not counted.
    await expect(cell.locator('.mdot')).toHaveCount(2);
    await expect(cell.locator('.mdot.ring')).toHaveCount(1);
    await expect(cell.locator('.off-tag')).toHaveText('Off');
    await expect(page.getByText('One dot per session: filled = confirmed, ring = not confirmed yet.')).toBeVisible();
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, 'month');
    await shot(page, info, info.project.name === 'laptop' ? 'cal-02-month' : 'cal-01-month', true, SHOTS);

    // Keyboard: the grid is one tab stop; arrows move by day and week; Enter opens the day.
    expect(await page.locator('.mcell[tabindex="0"]').count()).toBe(1);
    await cell.focus();
    const lastOfMonth = (await page.locator('button.mcell').last().getAttribute('data-day'))!;
    const [away, back] = day === lastOfMonth ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
    await page.keyboard.press(away);
    await expect(page.locator('button.mcell:focus')).not.toHaveAttribute('data-day', day);
    await page.keyboard.press(back);
    await expect(cell).toBeFocused();
    await expectVisibleFocus(page);
    await shot(page, info, 'cal-16-month-keyboard-focus', false, SHOTS);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`view=day&date=${day}`));
    await expect(page.locator('.cal-title')).toBeFocused();
    await expect(sessions).toHaveCount(4);
    // The URL holds the view and the date, never a name.
    expect(page.url()).not.toMatch(/Child|Liza/);

    // Back returns to the month; Previous and Next move by the view's unit; Today comes back.
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Month', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByRole('heading', { name: /^No sessions in \w+ yet$/ })).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, info.project.name === 'laptop' ? 'cal-20-empty-month' : 'cal-15-empty-month', true, SHOTS);
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(page.locator('.mcell[aria-current="date"]')).toHaveCount(1);
    expect(problems).toEqual([]);
  });

  test('details: seats and Open Zoom; screen 54, 54b, 54c: a different link for one session', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist();
    setUsualHours(t);
    setUsualLink(t, USUAL);
    const day = dayFor(info, 5);
    const confirmed = addSession(t, { child: 'A1', date: day, time: '09:00', seat: 'confirmed' });
    addSession(t, { child: 'B1', date: day, time: '11:00' });
    addSession(t, { child: 'A1', date: day, time: '13:00', seat: 'cancelled' });
    addTimeOff(t, `${day}T15:00:00+08:00`, `${day}T17:00:00+08:00`, 'training');
    await signInStaff(page, t);
    await openPage(page, `/staff/calendar?view=day&date=${day}`, 'My calendar');

    const first = page.getByRole('button', { name: /^9:00–10:00 AM, Child/ });
    await first.focus();
    await page.keyboard.press('Enter');
    const details = page.getByRole('dialog', { name: 'Speech Therapy' });
    await expect(details.getByRole('heading', { name: 'Speech Therapy' })).toBeFocused();
    await expect(details.locator('.seat-list li')).toContainText('Child');
    await expect(details.locator('.seat-list')).toContainText('Confirmed');
    await expect(details.getByText('This session uses your usual Zoom link.')).toBeVisible();
    // Not shown: family name, contact details, fees, the link.
    const text = await details.innerText();
    expect(text).not.toMatch(/A1|\+1555|example\.invalid|₱/);
    await expectNoAxeViolations(page);
    await expectTargets(page, 'dialog');
    await shot(page, info, 'cal-09-details-confirmed', false, SHOTS);

    const opened = () => Number(sql(`SELECT count(*) FROM audit.access_log WHERE actor_user_id = :'u' AND action = 'join_link' AND appointment_id = :'a' AND outcome = 'allowed';`, { u: t.id, a: confirmed }));
    const [popup] = await Promise.all([page.waitForEvent('popup'), details.getByRole('button', { name: 'Open Zoom' }).click()]);
    await popup.waitForURL(USUAL);
    await popup.close();
    expect(opened()).toBe(1);
    expect(await page.content()).not.toContain('5550001111');

    // Screen 54: a different link for this one session.
    await details.getByRole('button', { name: 'Use a different link for this session' }).click();
    const link = page.getByRole('dialog', { name: 'Zoom link for Child’s session' });
    await expect(link.locator('.zoom-host')).toHaveText('example.invalid');
    await expect(link.getByText('Uses your usual link. Only the site name is shown.')).toBeVisible();
    const field = link.getByLabel('Use a different link for this session');
    await expect(field).toHaveValue('');
    await expect(link.getByText('If the session changes to face-to-face, this link is removed.', { exact: false })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectTargets(page, 'dialog');
    await shot(page, info, '54-session-zoom-link', false, SHOTS);

    await field.fill('http://example.invalid/j/plain');
    await link.getByRole('button', { name: 'Save link for this session' }).click();
    await expect(link.getByText('This link doesn’t start with https://.', { exact: false })).toBeVisible();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expectNoAxeViolations(page);
    await shot(page, info, '54c-session-zoom-link-not-https', false, SHOTS);

    const own = 'https://example.invalid/j/own-session-4242';
    await field.fill(own);
    await link.getByRole('button', { name: 'Save link for this session' }).click();
    await expect(details.getByText('This session has its own Zoom link now.')).toBeVisible();
    await expect(details.getByText('This session has its own Zoom link.', { exact: true })).toBeVisible();
    expect(sql(`SELECT url FROM lfh.meeting_link WHERE appointment_id = :'a';`, { a: confirmed })).toBe(own);
    const [popup2] = await Promise.all([page.waitForEvent('popup'), details.getByRole('button', { name: 'Open Zoom' }).click()]);
    await popup2.waitForURL(own);
    await popup2.close();
    expect(await page.content()).not.toContain('own-session-4242');

    await details.getByRole('button', { name: 'Change this session’s link' }).click();
    await expect(link.getByText('This session has its own link. Only the site name is shown.')).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, '54b-session-zoom-link-own', false, SHOTS);
    await link.getByRole('button', { name: 'Use your usual link again' }).click();
    await expect(details.getByText('This session uses your usual link again.')).toBeVisible();
    expect(sql(`SELECT count(*) FROM lfh.meeting_link WHERE appointment_id = :'a';`, { a: confirmed })).toBe('0');
    await details.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(first).toBeFocused();

    // A seat not confirmed yet: no Open Zoom (the API would refuse it too, permission case 3).
    await page.getByRole('button', { name: /^11:00 AM–12:00 PM, Child/ }).click();
    await expect(details.locator('.seat-list')).toContainText(/Waiting for (clinic|payment)/);
    await expect(details.getByRole('button', { name: 'Open Zoom' })).toHaveCount(0);
    await expect(details.getByText('Open Zoom shows here once the session is confirmed.')).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, 'cal-11-details-waiting', false, SHOTS);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^1:00–2:00 PM, Child.*cancelled/ }).click();
    await expect(details.locator('.chips')).toContainText('Cancelled');
    await expect(details.getByRole('button', { name: 'Open Zoom' })).toHaveCount(0);
    await expect(details.getByRole('heading', { name: 'Not in this session' })).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, 'cal-12-details-cancelled', false, SHOTS);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Time off, 3:00–5:00 PM. Open details.' }).click();
    const off = page.getByRole('dialog', { name: 'Time off' });
    await expect(off).toContainText('3:00–5:00 PM');
    await expect(off).toContainText('Training');
    await expect(off.getByRole('link', { name: 'Change in Availability' })).toHaveAttribute('href', '/staff/availability');
    await expectNoAxeViolations(page);
    await shot(page, info, 'cal-14-details-time-off', false, SHOTS);
    await page.keyboard.press('Escape');
    expect(problems).toEqual([]);
  });

  test('loading and "didn’t load" with Try again', async ({ page }, info) => {
    const t = await createTherapist();
    await signInStaff(page, t);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/v1/staff/therapists/*/calendar**', async (r) => {
      await gate;
      await r.continue();
    });
    await page.goto('/staff/calendar?view=week');
    await expect(page.getByText('Loading your calendar…')).toBeAttached();
    await expect(page.locator('.skel').first()).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, info.project.name === 'laptop' ? 'cal-18-loading' : 'cal-17-loading', true, SHOTS);
    release();
    await expect(page.locator('.cal-sum')).toBeVisible();

    await page.unroute('**/api/v1/staff/therapists/*/calendar**');
    await page.route('**/api/v1/staff/therapists/*/calendar**', (r) => r.fulfill({ status: 503, contentType: 'application/problem+json', body: '{"status":503,"code":"unavailable"}' }));
    await page.reload();
    const alert = page.getByRole('alert').filter({ hasText: 'Your calendar didn’t load' });
    await expect(alert).toContainText('Check your signal or Wi-Fi, then try again. Nothing was changed.');
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await shot(page, info, 'cal-19-didnt-load', true, SHOTS);
    await page.unroute('**/api/v1/staff/therapists/*/calendar**');
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.cal-sum')).toBeVisible();
  });

  test('a coordinator has no schedule: the empty state, and no way to choose a therapist (SKILL.md §4.23)', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist('therapist', `Mara S. ${info.project.name} (synthetic)`);
    setUsualHours(t);
    setUsualLink(t, USUAL);
    const day = dayFor(info, 7);
    addSession(t, { child: 'B1', date: day, time: '10:00', seat: 'confirmed' });
    // Every schedule request the pages make by a therapist's ID. There must be none: they ask for "me" only.
    const byId: string[] = [];
    page.on('request', (r) => {
      if (/\/api\/v1\/staff\/therapists\/[0-9a-f]{8}-/.test(r.url())) byId.push(r.url());
    });
    const noChoice = async (): Promise<void> => {
      await expect(page.getByRole('heading', { name: 'This page is for a therapist’s own schedule' })).toBeVisible();
      await expect(page.getByLabel('Therapist', { exact: true })).toHaveCount(0);
      await expect(page.locator('main select, main [role="combobox"], main [role="listbox"]')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText(t.displayName);
      await expect(page.locator('main')).not.toContainText('Child');
      await expect(page.locator('main a[href*="therapist="]')).toHaveCount(0);
    };

    const coordinator = await createStaff('coordinator');
    await signInStaff(page, coordinator);
    // The old address with a therapist's ID in it changes nothing.
    await openPage(page, `/staff/calendar?view=day&date=${day}&therapist=${t.therapistId}`, 'My calendar');
    await noChoice();
    await expect(page.getByText('A calendar belongs to a therapist. This account is not set up as a therapist')).toBeVisible();
    await expect(page.locator('.cal-bar, .day-grid, button.sess')).toHaveCount(0);
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, 'calendar, not a therapist');
    await shot(page, info, 'cal-30-calendar-not-a-therapist', true, SHOTS);

    await openPage(page, `/staff/availability?therapist=${t.therapistId}`, 'Availability and time off');
    await noChoice();
    await expect(page.getByText('Weekly hours, time off and the Zoom link belong to a therapist.')).toBeVisible();
    await expect(page.locator('.hours-list, .zoom-card')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Zoom link|time off|Edit/i })).toHaveCount(0);
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, 'availability, not a therapist');
    await shot(page, info, '47h-availability-not-a-therapist', true, SHOTS);

    // A therapist who puts another therapist's ID in the URL still gets only their own schedule (case 5).
    await page.context().clearCookies();
    const other = await createTherapist('therapist', `Noel R. ${info.project.name} (synthetic)`);
    await signInStaff(page, other);
    await openPage(page, `/staff/calendar?view=day&date=${day}&therapist=${t.therapistId}`, 'My calendar');
    await expect(page.getByText('You see only your own sessions.')).toBeVisible();
    await expect(page.getByLabel('Therapist', { exact: true })).toHaveCount(0);
    await expect(page.locator('main select')).toHaveCount(0);
    await expect(page.locator('.day-grid button.sess')).toHaveCount(0);
    await expect(page.getByText(/^Nothing booked on /)).toBeVisible();
    await openPage(page, `/staff/availability?therapist=${t.therapistId}`, 'Availability and time off');
    await expect(page.getByRole('heading', { name: 'Your Zoom link' })).toBeVisible();
    await expect(page.locator('main select')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(t.displayName);
    await expect(page.locator('.zoom-card')).toContainText('No Zoom link');
    expect(byId, 'requests by a therapist ID').toEqual([]);
    expect(problems).toEqual([]);
  });
});

test.describe('private and gated', () => {
  test('signed out: both pages go to sign-in; the service worker caches neither', async ({ page }) => {
    for (const p of ['/staff/availability', '/staff/calendar']) {
      await page.goto(p);
      await page.waitForURL('**/sign-in');
    }
    await page.goto('/', { waitUntil: 'networkidle' });
    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
      }
      return urls;
    });
    for (const p of cached) expect(p).not.toMatch(/^\/(staff|api)(\/|\.|$)/);
  });

  test('the production build has neither page nor their code', async ({ page }, info) => {
    for (const p of ['/staff/availability', '/staff/calendar', '/staff/availability.html', '/staff/calendar.txt']) {
      const res = await page.request.get(`${PROD}${p}`);
      expect(res.status(), p).toBe(404);
    }
    test.skip(info.project.name !== 'laptop', 'Reads the built files; once is enough');
    const marks = ['Availability and time off', 'Add time off', 'New Zoom link', 'What the colours and icons mean', 'zoom-link/open', 'One dot per session'];
    const found = (dir: string): string[] => {
      const root = fileURLToPath(new URL(`../${dir}/_next/static`, import.meta.url));
      const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.js'));
      const all = files.map((f) => readFileSync(path.join(root, f), 'utf8')).join('\n');
      return marks.filter((m) => all.includes(m));
    };
    expect(found('out')).toEqual(marks);
    expect(found('out-production')).toEqual([]);
  });
});
