import { type Page, type TestInfo, expect, test } from '@playwright/test';
import { createStaff, ownClientIp, sql } from './account-kit';
import { expectFocusOn, expectNoTrace, hold, loseReply, menu, screen, tab } from './children-kit';
import { watchConsole } from './helpers';
import { type Family, family, session } from './join-kit';
import { SHOTS, clearBookingRequests, emailsOf, moveByADay, phoneAt375, refuseOnce, sessionState } from './leftovers-kit';
import { createTherapist, manilaDate, setUsualHours, signInStaff } from './schedule-kit';

// The clinic's Booking requests in a browser (design/staff-dashboard/booking-requests/spec.md, Option B; ADR 0056;
// SKILL.md §5.35, §13.4, §15.12): the list, the one-tap Confirm, the "Can't confirm" page, the "Time has passed"
// group and the menu count, with the keyboard alone as well. Every booking is synthetic (§1.3). The permission cases
// are tested through the API in apps/api/test/permissions-booking-requests.test.ts.

const PAGE = '/staff/booking-requests';
const CONFIRM = /booking-requests\/[0-9a-f-]+\/confirm$/;
const DECLINE = /booking-requests\/[0-9a-f-]+\/decline$/;
const LIST_API = /\/api\/v1\/staff\/booking-requests$/;

test.beforeEach(async ({ context, page }, info) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  // A client address of its own per test, so the per-address sign-in limit isn't shared (§3.18).
  await ownClientIp(context);
  await phoneAt375(page, info);
  clearBookingRequests();
});

/** An instant `days` ahead of today in clinic time. */
const at = (clock: string, days: number): string => `${manilaDate(days)}T${clock}:00+08:00`;

const shotOf = (page: Page, info: TestInfo, name: string) => screen(page, info, name, SHOTS);
const row = (page: Page, id: string) => page.locator(`[data-booking="${id}"]`);

/** A family whose booking waits for the clinic, `days` ahead at `clock`. */
async function waiting(child: string, days: number, clock = '10:00'): Promise<{ f: Family; id: string }> {
  const f = await family([child]);
  const id = await session(f, child, { start: at(clock, days), seat: 'pending' });
  return { f, id };
}

async function openList(page: Page): Promise<void> {
  await page.goto(PAGE, { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toHaveText('Booking requests');
}

const count = async (page: Page, info: TestInfo): Promise<string> => {
  const nav = await menu(page, info, 'Staff menu');
  const link = nav.getByRole('link', { name: /^Booking requests/ });
  const text = (await link.locator('.cnt').count()) > 0 ? await link.locator('.cnt').innerText() : '0';
  if (info.project.name === 'phone') await page.keyboard.press('Escape');
  return text.replace(/\s+/g, ' ').trim();
};

test('the list: soonest first, one-tap Confirm, the confirmed box takes focus, the menu count drops, one email', async ({ page }, info) => {
  const problems = watchConsole(page);
  const later = await waiting('Rina', 9, '11:00');
  const soon = await waiting('Yna', 2, '15:00');
  await signInStaff(page, await createStaff('coordinator'));

  // BQ-20: loading.
  const list = await hold(page, LIST_API, 'GET');
  await page.goto(PAGE);
  await expect(page.getByRole('status').filter({ hasText: 'Loading the bookings.' })).toBeAttached();
  await shotOf(page, info, 'bq-01-loading');
  list.go();
  await page.unrouteAll({ behavior: 'wait' });

  // BQ-01 to BQ-12, BQ-18: the heading has focus; rows in session order; no phone, email, note or link.
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.getByText('Bookings that wait for your answer. Soonest session first.')).toBeVisible();
  const rows = page.locator('.bq-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute('data-booking', soon.id);
  await expect(rows.nth(0).locator('.bq-when b')).toHaveText(/, 3:00 to 4:00 PM$/);
  await expect(rows.nth(0).locator('.bq-when span')).toHaveText('In 2 days');
  await expect(rows.nth(0).locator('.bq-who')).toContainText('Yna H.');
  await expect(rows.nth(0).locator('.bq-who')).toContainText('Parent: Ana H.');
  await expect(rows.nth(0).locator('.bq-what')).toContainText('Speech Therapy, online');
  await expect(rows.nth(0).locator('.bq-what')).toContainText(/Booked today, \d{1,2}:\d\d [AP]M/);
  await expect(rows.nth(1).locator('.bq-when b')).toHaveText(/, 11:00 AM to 12:00 PM$/);
  await expect(page.getByRole('button', { name: /^Confirm Yna’s booking, .+, 3:00 PM$/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Can’t confirm Yna’s booking' })).toHaveAttribute('href', `${PAGE}/cant-confirm?id=${soon.id}`);
  await expect(page.getByText('Bookings that need payment aren’t listed here.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Open Payment proofs' })).toHaveAttribute('href', '/staff/payments');
  await expect(page.getByRole('main')).not.toContainText(/@|\+1555|example\.invalid|zoom/i);
  await expect(page.getByRole('main').getByText('NEEDS CLINIC APPROVAL').first()).toBeVisible();
  expect(await count(page, info)).toBe('2 waiting');
  expect(await page.title()).toBe('Booking requests, staff | Love Faith Hope');
  await shotOf(page, info, 'bq-02-list');

  // BQ-30: while it is sent the button says so and can't be sent twice.
  const post = await hold(page, CONFIRM, 'POST');
  const button = row(page, soon.id).getByRole('button');
  await button.click();
  await expect(button).toHaveText('Confirming…');
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await button.click({ force: true });
  await shotOf(page, info, 'bq-03-confirming');
  post.go();

  // BQ-31: the row becomes a box that takes focus; the other row is untouched; the count drops by one.
  const box = page.getByRole('status').filter({ hasText: 'Yna’s booking is confirmed' });
  await expect(box).toBeFocused();
  await expect(box).toContainText('An email with the session details is on its way to Ana.');
  await expect(box.getByRole('link', { name: 'Open that day in my calendar' })).toHaveAttribute('href', `/staff/calendar?view=day&date=${at('15:00', 2).slice(0, 10)}`);
  expect(post.count()).toBe(1);
  await expect(row(page, soon.id)).toHaveCount(0);
  await expect(row(page, later.id)).toBeVisible();
  expect(await count(page, info)).toBe('1 waiting');
  expect(sessionState(soon.id)).toBe('confirmed confirmed 1');
  expect(emailsOf(soon.id, 'booking_confirmed')).toBe(1);
  expect(emailsOf(later.id, 'booking_confirmed')).toBe(0);
  expect(sessionState(later.id)).toBe('pending pending 1');
  await shotOf(page, info, 'bq-04-confirmed');
  await expectNoTrace(page, ['Yna', 'Rina', 'Halimbawa']);
  await page.unrouteAll({ behavior: 'wait' });
  expect(problems, 'console errors').toEqual([]);
});

test('with the keyboard alone: Tab reaches Confirm with a visible ring, Enter confirms, focus lands on the box', async ({ page }) => {
  const b = await waiting('Gab', 3, '14:00');
  await signInStaff(page, await createStaff('admin'));
  await openList(page);
  await expect(page.locator('h1')).toBeFocused();
  const first = await tab(page);
  expect(first).toMatch(/^Confirm Gab’s booking, /);
  expect(await tab(page)).toBe('Can’t confirm Gab’s booking');
  expect(await tab(page)).toBe('Open Payment proofs');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expectFocusOn(page, 'Gab’s booking is confirmed');
  expect(await tab(page)).toBe('Open that day in my calendar');
  expect(sessionState(b.id)).toBe('confirmed confirmed 1');
});

test('"We couldn’t tell": the same key goes again, so one confirmation and one email (SKILL.md §11.5)', async ({ page }, info) => {
  const b = await waiting('Yna', 2);
  await signInStaff(page, await createStaff('coordinator'));
  await openList(page);
  const lost = await loseReply(page, CONFIRM, 'POST');
  await row(page, b.id).getByRole('button').click();
  const box = page.getByRole('alert').filter({ hasText: 'We couldn’t tell if Yna’s booking was confirmed' });
  await expect(box).toBeFocused();
  await expect(box).toContainText('Check the connection, then try again. It won’t be confirmed twice, and Ana won’t get two emails.');
  const again = page.getByRole('button', { name: /^Try confirming again Yna’s booking/ });
  await expect(again).toHaveText('Try confirming again');
  await shotOf(page, info, 'bq-05-not-sure');
  await again.click();
  await expect(page.getByRole('status').filter({ hasText: 'Yna’s booking is confirmed' })).toBeFocused();
  expect(lost.keys).toHaveLength(2);
  expect(lost.keys[0]).toBe(lost.keys[1]);
  expect(emailsOf(b.id, 'booking_confirmed')).toBe(1);
  await page.unrouteAll({ behavior: 'wait' });
});

test('the family moved it meanwhile: nothing is confirmed, the row shows the new time, and Confirm then names it', async ({ page }, info) => {
  const b = await waiting('Yna', 4, '10:00');
  await signInStaff(page, await createStaff('coordinator'));
  await openList(page);
  moveByADay(b.id);
  await row(page, b.id).getByRole('button').click();
  const box = page.getByRole('alert').filter({ hasText: 'Ana moved this booking' });
  await expect(box).toBeFocused();
  await expect(box).toContainText(/It is now \w{3} \d{1,2} \w{3}, 10:00 to 11:00 AM\. Nothing was confirmed\. Check the new time, then confirm\./);
  await expect(row(page, b.id).locator('.bq-when span')).toHaveText('In 5 days');
  expect(sessionState(b.id)).toBe('pending pending 2');
  await shotOf(page, info, 'bq-06-family-moved-it');
  await row(page, b.id).getByRole('button').click();
  await expect(page.getByRole('status').filter({ hasText: 'Yna’s booking is confirmed' })).toBeFocused();
  expect(sessionState(b.id)).toBe('confirmed confirmed 2');
});

test('cancelled or confirmed meanwhile, payment first, time passed, and a refusal with no words of its own', async ({ page }, info) => {
  const gone = await waiting('Yna', 2);
  const done = await waiting('Gab', 3);
  const pay = await waiting('Rina', 4);
  const late = await waiting('Paolo', 5);
  const odd = await waiting('Mika', 6);
  await signInStaff(page, await createStaff('coordinator'));
  await openList(page);

  // BQ-35: the family cancelled.
  sql(`UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE appointment_id = :'a';
       UPDATE lfh.appointment SET status = 'cancelled' WHERE id = :'a' AND status <> 'cancelled';`, { a: gone.id });
  await row(page, gone.id).getByRole('button').click();
  const cancelled = page.getByRole('alert').filter({ hasText: 'Yna’s booking was cancelled' });
  await expect(cancelled).toBeFocused();
  await expect(cancelled).toContainText('It was cancelled before you answered, so there is nothing to confirm. Nothing was changed just now.');
  await expect(row(page, gone.id)).toHaveCount(0);

  // BQ-36: confirmed in another tab.
  sql(`UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE appointment_id = :'a';`, { a: done.id });
  await row(page, done.id).getByRole('button').click();
  const already = page.getByRole('status').filter({ hasText: 'Gab’s booking is already confirmed' });
  await expect(already).toBeFocused();
  await expect(already).toContainText('Nothing was changed just now.');
  await expect(row(page, done.id)).toHaveCount(0);
  expect(await count(page, info)).toBe('3 waiting');
  await shotOf(page, info, 'bq-07-cancelled-and-already-confirmed');

  // BQ-37: the API says payment first (the list never shows such a seat; this is the answer if one slips through).
  await refuseOnce(page, CONFIRM, 409, 'payment_needed');
  await row(page, pay.id).getByRole('button').click();
  const payment = page.getByRole('alert').filter({ hasText: 'This booking needs payment first' });
  await expect(payment).toBeFocused();
  await expect(payment).toContainText('It is confirmed when you approve the payment proof. Nothing was changed.');
  await expect(payment.getByRole('link', { name: 'Open Payment proofs' })).toHaveAttribute('href', '/staff/payments');
  await page.unrouteAll({ behavior: 'wait' });

  // BQ-40: any other refusal (an ended link has words of its own: BQ-76, tested below).
  await refuseOnce(page, CONFIRM, 409, 'rule_not_met');
  await row(page, odd.id).getByRole('button').click();
  const refused = page.getByRole('alert').filter({ hasText: 'We couldn’t confirm this booking' });
  await expect(refused).toBeFocused();
  await expect(refused).toContainText('Nothing was changed. Try again, or open it in your calendar.');
  await page.unrouteAll({ behavior: 'wait' });
  await shotOf(page, info, 'bq-08-payment-first-and-refused');

  // BQ-38: the session's time passed while the page was open.
  await refuseOnce(page, CONFIRM, 409, 'session_over');
  await row(page, late.id).getByRole('button').click();
  const over = page.getByRole('alert').filter({ hasText: 'This session’s time has passed' });
  await expect(over).toBeFocused();
  await expect(over).toContainText('Nothing was confirmed. Record it or cancel it below.');
  await page.unrouteAll({ behavior: 'wait' });
  for (const b of [pay, late, odd]) expect(sessionState(b.id)).toBe('pending pending 1');
});

test('nothing waiting, and a list that didn’t load', async ({ page }, info) => {
  await signInStaff(page, await createStaff('coordinator'));
  await openList(page);
  await expect(page.getByText('No bookings waiting')).toBeVisible();
  await expect(page.getByText('When a family books in the portal, the booking shows here until you answer.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Back to my calendar' })).toHaveAttribute('href', '/staff/calendar');
  await expect(page.getByText('Bookings that need payment aren’t listed here.')).toBeVisible();
  expect(await count(page, info)).toBe('0');
  await shotOf(page, info, 'bq-09-empty');

  let fail = true;
  await page.route(LIST_API, (route) => (fail ? route.abort('connectionreset') : route.fallback()));
  await page.goto(PAGE);
  const box = page.getByRole('alert').filter({ hasText: 'The list didn’t load' });
  await expect(box).toBeFocused();
  await expect(box).toContainText('Nothing was changed. Check the connection, then try again.');
  await shotOf(page, info, 'bq-10-could-not-load');
  fail = false;
  await box.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No bookings waiting')).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
});

test('"Time has passed": a booking nobody answered is recorded in Session history or cancelled, never confirmed here', async ({ page }, info) => {
  const f = await family(['Paolo']);
  const past = await session(f, 'Paolo', { start: '-3 hours', seat: 'pending' });
  const next = await waiting('Yna', 2);
  await signInStaff(page, await createStaff('admin'));
  await openList(page);
  const group = page.getByRole('region', { name: 'Time has passed' });
  await expect(group).toBeVisible();
  await expect(group).toContainText('Nobody answered this one before its session time. If the session happened, record it: that confirms it, and no email goes out. If it didn’t, cancel it: the Cancel page says whether the family is emailed.');
  await expect(group).not.toContainText('gets the cancellation email');
  await expect(group.locator('.bq-row')).toHaveCount(1);
  await expect(group.locator('.bq-row')).toHaveAttribute('data-booking', past);
  await expect(group.getByRole('button')).toHaveCount(0);
  await expect(group.getByRole('link', { name: 'Record Paolo’s session in Session history' })).toHaveAttribute('href', `/staff/history?client=${f.kids.Paolo}`);
  await expect(group.getByRole('link', { name: 'Cancel Paolo’s session' })).toHaveAttribute('href', `/staff/cancel?id=${past}`);
  // The waiting one comes first; both count in the menu.
  await expect(page.locator('.bq-row').first()).toHaveAttribute('data-booking', next.id);
  expect(await count(page, info)).toBe('2 waiting');
  await shotOf(page, info, 'bq-11-time-has-passed');

  // Both ways out open the built pages for this very session.
  await group.getByRole('link', { name: 'Cancel Paolo’s session' }).click();
  await page.waitForURL(`**/staff/cancel?id=${past}`);
  await expect(page.locator('h1')).toContainText('Cancel');
  await page.goto(`/staff/history?client=${f.kids.Paolo}`, { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toContainText('all sessions');
  await expect(page.getByRole('main')).toContainText('Paolo');

  // Its "Can't confirm" page offers no Decline either (BQ-38 on that page).
  await page.goto(`${PAGE}/cant-confirm?id=${past}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('alert').filter({ hasText: 'This session’s time has passed' })).toContainText('Nothing was declined. Record it or cancel it from the list.');
  await expect(page.getByRole('button', { name: 'Decline this booking' })).toHaveCount(0);
  expect(sessionState(past)).toBe('pending pending 1');
});

test('"Can’t confirm": what declining does, Decline with one email, back on the list with the box in focus', async ({ page }, info) => {
  const problems = watchConsole(page);
  const b = await waiting('Yna', 2, '15:00');
  const other = await waiting('Gab', 3);
  await signInStaff(page, await createStaff('coordinator'));
  await openList(page);
  await page.getByRole('link', { name: 'Can’t confirm Yna’s booking' }).click();
  await page.waitForURL(`**${PAGE}/cant-confirm?id=${b.id}`);

  // BQ-50 to BQ-59.
  const h1 = page.locator('h1');
  await expect(h1).toHaveText('Can’t confirm Yna’s booking?');
  await expect(h1).toBeFocused();
  await expect(page.locator('.phead p')).toHaveText(/^Speech Therapy, online\. \w{3} \d{1,2} \w{3}, 3:00 to 4:00 PM\. Parent: Ana H\.$/);
  await expect(page.getByRole('link', { name: 'All booking requests' })).toHaveAttribute('href', PAGE);
  const steps = page.getByRole('region', { name: 'What declining does' }).getByRole('listitem');
  await expect(steps).toHaveText([
    'The booking is cancelled, and the time is free again.',
    'Ana gets an email that the clinic could not confirm this booking. It doesn’t say why.',
    'Ana can book another time in the portal.',
  ]);
  await expect(page.getByText('Would another time work?')).toBeVisible();
  await expect(page.getByText('Moving keeps the booking and emails Ana the new time. It still waits for your answer after the move.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Move to another time' })).toHaveAttribute('href', `/staff/move?id=${b.id}`);
  await expect(page.getByRole('link', { name: 'Keep it waiting' })).toHaveAttribute('href', PAGE);
  // No reason is asked for (owner's decision): no field on the page.
  await expect(page.getByRole('main').locator('input, textarea, select')).toHaveCount(0);
  expect(await page.title()).toBe('Can’t confirm a booking, staff | Love Faith Hope');
  await shotOf(page, info, 'bq-12-cant-confirm');

  // Keyboard order: back link, Decline, Move, Keep it waiting; each shows a ring.
  await h1.focus();
  expect(await tab(page)).toBe('Decline this booking');
  expect(await tab(page)).toBe('Move to another time');
  expect(await tab(page)).toBe('Keep it waiting');

  // BQ-60: sending.
  const post = await hold(page, DECLINE, 'POST');
  const decline = page.getByRole('button', { name: 'Decline this booking' });
  await decline.click();
  const busy = page.getByRole('button', { name: 'Declining…' });
  await expect(busy).toHaveAttribute('aria-disabled', 'true');
  await busy.click({ force: true });
  await shotOf(page, info, 'bq-13-declining');
  post.go();

  // BQ-62: the list, with the box at the top in focus; nothing personal in the address.
  await page.waitForURL(`**${PAGE}`);
  const box = page.getByRole('status').filter({ hasText: 'Yna’s booking is declined' });
  await expect(box).toBeFocused();
  await expect(box).toContainText('The time is free again. An email is on its way to Ana. It doesn’t say why.');
  expect(post.count()).toBe(1);
  await expect(row(page, b.id)).toHaveCount(0);
  await expect(row(page, other.id)).toBeVisible();
  expect(await count(page, info)).toBe('1 waiting');
  expect(sessionState(b.id)).toBe('cancelled cancelled 1');
  expect(sql(`SELECT cancellation_reason FROM lfh.appointment WHERE id = :'a';`, { a: b.id })).toBe('clinic_declined');
  expect(emailsOf(b.id, 'appointment_cancelled')).toBe(1);
  expect(emailsOf(b.id, 'booking_confirmed')).toBe(0);
  await shotOf(page, info, 'bq-14-declined');
  await expectNoTrace(page, ['Yna', 'Gab', 'Halimbawa']);
  // The box shows once: it is gone after the page is opened again.
  await page.unrouteAll({ behavior: 'wait' });
  await openList(page);
  await expect(page.getByText('Yna’s booking is declined')).toHaveCount(0);
  expect(problems, 'console errors').toEqual([]);
});

/** The clinic ends the contact's link to the child (ADR 0055), as the client's page does. */
function endLink(f: Family, child: string): void {
  sql(
    `UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_at = now(), revoke_reason = 'custody_change',
            revoked_by_user_id = (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')
     WHERE guardian_id = :'g' AND client_id = :'c';`,
    { g: f.guardianId, c: f.kids[child]! },
  );
}

const ENDED_BODY =
  'Ana’s link to Yna has ended, so the booking can’t be confirmed with them. Decline it. If the session should still happen, book it again with a contact who is linked to Yna.';
const ENDED_ROW = /^Ana H\.’s link to Yna H\. has ended, so this booking can’t be confirmed\./;
const NO_EMAIL = 'No email goes out for this one. Please tell the family yourself.';
/** BQ-78, and the last part of BQ-63 for an ended link. */
const ENDED_NO_EMAIL = 'No email goes out for this one. Decide who needs to know, then tell them yourself.';

test('a contact whose link ended: Confirm is refused in words of its own, the row loses Confirm, and the page only declines', async ({ page }, info) => {
  const problems = watchConsole(page);
  const b = await waiting('Yna', 2);
  await signInStaff(page, await createStaff('coordinator'));
  await openList(page);
  const confirm = page.getByRole('button', { name: /Yna’s booking/ });
  await expect(confirm).toHaveText('Confirm');

  // BQ-76: the link ended after the list loaded. The API refuses (409 link_ended); the box takes focus and never says "try again".
  endLink(b.f, 'Yna');
  const answered = page.waitForResponse((r) => CONFIRM.test(r.url()) && r.request().method() === 'POST');
  await confirm.focus();
  await page.keyboard.press('Enter');
  expect((await answered).status()).toBe(409);
  const box = page.getByRole('alert').filter({ hasText: 'This booking can’t be confirmed' });
  await expect(box).toBeFocused();
  await expect(box).toContainText(ENDED_BODY);
  await expect(page.getByRole('main')).not.toContainText(/try again/i);
  await expect(page.getByRole('main')).not.toContainText('We couldn’t confirm this booking');
  // The row stays, without Confirm: BQ-75 and the "Can't confirm" link. The menu count doesn't change.
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  await expect(row(page, b.id).locator('.bq-ended')).toHaveText(ENDED_ROW);
  expect(await tab(page)).toBe('Can’t confirm Yna’s booking');
  expect(await count(page, info)).toBe('1 waiting');
  expect(sessionState(b.id)).toBe('pending pending 1');
  expect(emailsOf(b.id, 'booking_confirmed')).toBe(0);
  await shotOf(page, info, 'bq-24-link-ended-confirm-refused');

  // BQ-75: opened again, the list says so before any tap: no Confirm button at all, with the keyboard too.
  await openList(page);
  await expect(page.locator('h1')).toBeFocused();
  await expect(row(page, b.id).locator('.bq-ended')).toHaveText(ENDED_ROW);
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  await expect(page.getByText('This booking can’t be confirmed', { exact: true })).toHaveCount(0);
  expect(await tab(page)).toBe('Can’t confirm Yna’s booking');
  expect(await tab(page)).toBe('Open Payment proofs');
  expect(await count(page, info)).toBe('1 waiting');
  await shotOf(page, info, 'bq-25-link-ended-row');

  // BQ-77: the page says why, promises no email and no portal booking, and offers no Move.
  await page.getByRole('link', { name: 'Can’t confirm Yna’s booking' }).click();
  await page.waitForURL(`**${PAGE}/cant-confirm?id=${b.id}`);
  await expect(page.locator('h1')).toBeFocused();
  const note = page.locator('[data-ended]');
  await expect(note).toContainText('This booking can’t be confirmed');
  await expect(note).toContainText(ENDED_BODY);
  // The box doesn't touch the card under it.
  const card = page.getByRole('region', { name: 'What declining does' });
  const [noteBox, cardBox] = [(await note.boundingBox())!, (await card.boundingBox())!];
  expect(cardBox.y - (noteBox.y + noteBox.height), 'gap under the box').toBeGreaterThanOrEqual(16);
  const steps = page.getByRole('region', { name: 'What declining does' }).getByRole('listitem');
  await expect(steps).toHaveText(['The booking is cancelled, and the time is free again.', ENDED_NO_EMAIL]);
  await expect(page.getByRole('main')).not.toContainText('can book another time in the portal');
  await expect(page.getByText('Would another time work?')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Move to another time' })).toHaveCount(0);
  await page.locator('h1').focus();
  expect(await tab(page)).toBe('Decline this booking');
  expect(await tab(page)).toBe('Keep it waiting');
  await expect(main(page)).not.toContainText(/tell the family/i);
  await shotOf(page, info, 'bq-15-cant-confirm-no-email');
  await screen(page, info, '05-cant-confirm', ENDED_SHOTS);
  await page.getByRole('button', { name: 'Decline this booking' }).click();
  await page.waitForURL(`**${PAGE}`);
  const declined = page.getByRole('status').filter({ hasText: 'Yna’s booking is declined' });
  await expect(declined).toBeFocused();
  await expect(declined).toContainText(`The time is free again. ${ENDED_NO_EMAIL}`);
  expect(sessionState(b.id)).toBe('cancelled cancelled 1');
  expect(emailsOf(b.id, 'appointment_cancelled')).toBe(0);
  await expect(declined).not.toContainText(/tell the family/i);
  await shotOf(page, info, 'bq-16-declined-no-email');
  await screen(page, info, '06-declined', ENDED_SHOTS);
  // The browser itself logs the refused Confirm (the 409 this test asked for); the page logs nothing else.
  expect(problems, 'console errors').toEqual(['error: Failed to load resource: the server responded with a status of 409 (Conflict)']);
});

test('a linked contact with no account and no email: Move promises no email, and nothing says they can book in the portal', async ({ page }, info) => {
  const b = await waiting('Yna', 2);
  // The clinic booked for a family that has no portal account and gave no email address (ADR 0046, ADR 0054).
  sql(`UPDATE lfh.appointment_participant SET booked_by_user_id = (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid') WHERE appointment_id = :'a';
       UPDATE lfh.guardian SET user_id = NULL, contact_email = NULL WHERE id = :'g';`, { a: b.id, g: b.f.guardianId });
  await signInStaff(page, await createStaff('coordinator'));
  await openList(page);
  // Still linked, so Confirm is offered.
  await expect(page.getByRole('button', { name: /^Confirm Yna’s booking/ })).toBeVisible();
  await expect(page.locator('.bq-ended')).toHaveCount(0);
  await page.getByRole('link', { name: 'Can’t confirm Yna’s booking' }).click();
  await page.waitForURL(`**${PAGE}/cant-confirm?id=${b.id}`);
  const steps = page.getByRole('region', { name: 'What declining does' }).getByRole('listitem');
  await expect(steps).toHaveText(['The booking is cancelled, and the time is free again.', NO_EMAIL]);
  await expect(page.getByRole('main')).not.toContainText('can book another time in the portal');
  // BQ-72.
  await expect(page.getByText('Would another time work?')).toBeVisible();
  await expect(page.getByText('Moving keeps the booking. Nobody is emailed about the new time. It still waits for your answer after the move.')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('emails Ana the new time');
  await expect(page.locator('[data-ended]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Move to another time' })).toHaveAttribute('href', `/staff/move?id=${b.id}`);
  await shotOf(page, info, 'bq-26-cant-confirm-no-account-no-email');
});

test('a session that has started can still be confirmed, and no email is promised: the worker sends none then', async ({ page }) => {
  const f = await family(['Yna']);
  const id = await session(f, 'Yna', { start: '-20 minutes', seat: 'pending' });
  await signInStaff(page, await createStaff('coordinator'));
  await openList(page);
  await row(page, id).getByRole('button').click();
  const box = page.getByRole('status').filter({ hasText: 'Yna’s booking is confirmed' });
  await expect(box).toBeFocused();
  await expect(box).toContainText(NO_EMAIL);
  await expect(box).not.toContainText('on its way');
  expect(sessionState(id)).toBe('confirmed confirmed 1');
});

/** AF-134 (add-family spec §10.3), word for word. */
const ENDED_LINK =
  'Ana’s link to Yna has ended, so Ana gets no email about Yna’s session, and nobody is emailed instead. Decide who needs to know, then tell them yourself.';
/** What is never true of an ended link: a missing address, an email, or whom to tell. */
const NOT_FOR_ENDED = /no email on file|tell the family|gets an email|on its way/i;
const ENDED_SHOTS = `${SHOTS}/ended-link`;

/** The clinic owner of Launch 2: an admin with a calendar of their own, so the free times load (SKILL.md §4.23). */
async function clinicOwner(page: Page): Promise<void> {
  const t = await createTherapist('admin');
  setUsualHours(t);
  await signInStaff(page, t);
}
/** Usual hours for the therapist of a session: Move offers that calendar's free times, not the signed-in account's. */
function hoursFor(appointmentId: string): void {
  const therapistId = sql(`SELECT therapist_id FROM lfh.appointment WHERE id = :'a';`, { a: appointmentId });
  setUsualHours({ therapistId } as Parameters<typeof setUsualHours>[0]);
}
/** A Tuesday to Friday, `from` days ahead or a little later: a full day of the usual hours. */
function weekday(from: number): number {
  const dow = new Date(`${manilaDate(from)}T00:00:00Z`).getUTCDay();
  return dow >= 2 && dow <= 5 ? from : weekday(from + 1);
}
const main = (page: Page) => page.getByRole('main');
async function saysEnded(page: Page, where = main(page)): Promise<void> {
  await expect(where.locator('[data-ended]')).toHaveCount(1);
  await expect(where.locator('[data-ended]')).toContainText(ENDED_LINK);
  await expect(main(page)).not.toContainText(NOT_FOR_ENDED);
}

test('Move and Cancel for a contact whose link ended give the true reason, before and after, with or without an address (AF-134)', async ({ page }, info) => {
  const problems = watchConsole(page);
  const f = await family(['Yna']);
  const id = await session(f, 'Yna', { start: at('10:00', weekday(6)), seat: 'confirmed' });
  hoursFor(id);
  await clinicOwner(page);
  // Positive control: while the link is live the page names the email.
  await page.goto(`/staff/cancel?id=${id}`, { waitUntil: 'networkidle' });
  await expect(page.getByText('Ana gets an email about the cancellation. It doesn’t give the reason.')).toBeVisible();
  await expect(main(page).locator('[data-ended]')).toHaveCount(0);

  endLink(f, 'Yna');
  await page.goto(`/staff/move?id=${id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('radio', { name: '2:00 PM', exact: true })).toBeVisible();
  await saysEnded(page);
  await screen(page, info, '01-move-form', ENDED_SHOTS);
  await page.getByRole('radio', { name: '2:00 PM', exact: true }).check();
  await page.getByRole('button', { name: 'Move the session' }).click();
  await saysEnded(page, page.getByRole('status').filter({ hasText: 'Moved.' }));
  expect(emailsOf(id, 'appointment_rescheduled')).toBe(0);
  await screen(page, info, '02-moved', ENDED_SHOTS);

  await page.goto(`/staff/cancel?id=${id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: 'Cancel the session' })).toBeVisible();
  await saysEnded(page);
  await screen(page, info, '03-cancel-form', ENDED_SHOTS);
  // The same with no address on file: the link is the reason, not the address.
  sql(`UPDATE lfh.appointment_participant SET booked_by_user_id = (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid') WHERE appointment_id = :'a';
       UPDATE lfh.guardian SET user_id = NULL, contact_email = NULL WHERE id = :'g';`, { a: id, g: f.guardianId });
  await page.reload({ waitUntil: 'networkidle' });
  await saysEnded(page);
  await page.getByRole('button', { name: 'Cancel the session' }).click();
  await saysEnded(page, page.getByRole('status').filter({ hasText: 'Cancelled.' }));
  expect(emailsOf(id, 'appointment_cancelled')).toBe(0);
  await screen(page, info, '04-cancelled', ENDED_SHOTS);
  expect(problems, 'console errors').toEqual([]);
});

test('the link ends while the page is open: Moved, Cancelled and the declined box use the answer, not what the page loaded', async ({ page }, info) => {
  const day = weekday(8);
  const [move, cancel, no] = [await waiting('Yna', day), await waiting('Yna', day, '11:00'), await waiting('Yna', day, '15:00')];
  hoursFor(move.id);
  await clinicOwner(page);

  await page.goto(`/staff/move?id=${move.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByText('Ana gets an email with the new time.')).toBeVisible();
  await page.getByRole('radio', { name: '2:00 PM', exact: true }).check();
  endLink(move.f, 'Yna');
  await page.getByRole('button', { name: 'Move the session' }).click();
  await saysEnded(page, page.getByRole('status').filter({ hasText: 'Moved.' }));
  expect(emailsOf(move.id, 'appointment_rescheduled')).toBe(0);

  await page.goto(`/staff/cancel?id=${cancel.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByText('Ana gets an email about the cancellation.')).toBeVisible();
  endLink(cancel.f, 'Yna');
  await page.getByRole('button', { name: 'Cancel the session' }).click();
  await saysEnded(page, page.getByRole('status').filter({ hasText: 'Cancelled.' }));
  expect(emailsOf(cancel.id, 'appointment_cancelled')).toBe(0);

  // BQ-63.
  await page.goto(`${PAGE}/cant-confirm?id=${no.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByText('Ana gets an email that the clinic could not confirm this booking.')).toBeVisible();
  endLink(no.f, 'Yna');
  await page.getByRole('button', { name: 'Decline this booking' }).click();
  await page.waitForURL(`**${PAGE}`);
  const declined = page.getByRole('status').filter({ hasText: 'Yna’s booking is declined' });
  await expect(declined).toBeFocused();
  await expect(declined).toContainText(`The time is free again. ${ENDED_NO_EMAIL}`);
  await expect(declined).not.toContainText(NOT_FOR_ENDED);
  expect(emailsOf(no.id, 'appointment_cancelled')).toBe(0);
  await screen(page, info, '07-declined-link-ended-meanwhile', ENDED_SHOTS);
});

test('"Time has passed" with an ended link: "Record it" records the session in Session history and emails nobody (BQ-74)', async ({ page }, info) => {
  const problems = watchConsole(page);
  const f = await family(['Paolo']);
  const id = await session(f, 'Paolo', { start: '-3 hours', seat: 'pending' });
  endLink(f, 'Paolo');
  const queued = () => sql(`SELECT count(*) FROM lfh.notification WHERE recipient_guardian_id = :'g';`, { g: f.guardianId });
  const before = queued();
  await signInStaff(page, await createStaff('admin'));
  await openList(page);
  const group = page.getByRole('region', { name: 'Time has passed' });
  await group.getByRole('link', { name: 'Record Paolo’s session in Session history' }).click();
  await page.waitForURL(`**/staff/history?client=${f.kids.Paolo}`);
  await page.getByRole('button', { name: /^Record Paolo H\./ }).click();
  const dialog = page.getByRole('dialog', { name: 'Record a session' });
  await dialog.getByLabel('Attended', { exact: true }).check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Paolo' })).toBeVisible();
  expect(sessionState(id)).toBe('confirmed attended 1');
  expect(queued(), 'nothing new for the contact').toBe(before);
  await screen(page, info, '09-recorded-link-ended', ENDED_SHOTS);
  await openList(page);
  await expect(page.getByRole('region', { name: 'Time has passed' })).toHaveCount(0);
  expect(problems, 'console errors').toEqual([]);
});

test('BQ-64 on the page of a booking whose link ended: no email is mentioned, the same key goes again', async ({ page }, info) => {
  const b = await waiting('Yna', 2);
  endLink(b.f, 'Yna');
  await signInStaff(page, await createStaff('coordinator'));
  await page.goto(`${PAGE}/cant-confirm?id=${b.id}`, { waitUntil: 'networkidle' });
  const lost = await loseReply(page, DECLINE, 'POST');
  await page.getByRole('button', { name: 'Decline this booking' }).click();
  const box = page.getByRole('alert').filter({ hasText: 'We couldn’t tell if Yna’s booking was declined' });
  await expect(box).toBeFocused();
  await expect(box).toContainText('Check the connection, then try again. It won’t be declined twice.');
  await expect(box).not.toContainText('emails');
  await screen(page, info, '08-decline-not-sure', ENDED_SHOTS);
  await page.getByRole('button', { name: 'Try declining again' }).click();
  await page.waitForURL(`**${PAGE}`);
  await expect(page.getByRole('status').filter({ hasText: 'Yna’s booking is declined' })).toContainText(`The time is free again. ${ENDED_NO_EMAIL}`);
  expect(lost.keys).toHaveLength(2);
  expect(lost.keys[0]).toBe(lost.keys[1]);
});

test('Decline: "we couldn’t tell" keeps the key; moved, confirmed or cancelled meanwhile declines nothing', async ({ page }, info) => {
  const unsure = await waiting('Yna', 2);
  const moved = await waiting('Gab', 3, '10:00');
  const done = await waiting('Rina', 4);
  const gone = await waiting('Mika', 5);
  await signInStaff(page, await createStaff('coordinator'));

  // BQ-64.
  await page.goto(`${PAGE}/cant-confirm?id=${unsure.id}`, { waitUntil: 'networkidle' });
  const lost = await loseReply(page, DECLINE, 'POST');
  await page.getByRole('button', { name: 'Decline this booking' }).click();
  const box = page.getByRole('alert').filter({ hasText: 'We couldn’t tell if Yna’s booking was declined' });
  await expect(box).toBeFocused();
  await expect(box).toContainText('Check the connection, then try again. It won’t be declined twice, and Ana won’t get two emails.');
  await shotOf(page, info, 'bq-17-decline-not-sure');
  await page.getByRole('button', { name: 'Try declining again' }).click();
  await page.waitForURL(`**${PAGE}`);
  await expect(page.getByRole('status').filter({ hasText: 'Yna’s booking is declined' })).toBeFocused();
  expect(lost.keys).toHaveLength(2);
  expect(lost.keys[0]).toBe(lost.keys[1]);
  expect(emailsOf(unsure.id, 'appointment_cancelled')).toBe(1);
  await page.unrouteAll({ behavior: 'wait' });

  // BQ-65: the family moved it.
  await page.goto(`${PAGE}/cant-confirm?id=${moved.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toHaveText('Can’t confirm Gab’s booking?');
  moveByADay(moved.id);
  await page.getByRole('button', { name: 'Decline this booking' }).click();
  const movedBox = page.getByRole('alert').filter({ hasText: 'Ana moved this booking' });
  await expect(movedBox).toBeFocused();
  await expect(movedBox).toContainText(/It is now \w{3} \d{1,2} \w{3}, 10:00 to 11:00 AM\. Nothing was declined\. Check the new time before you answer\./);
  expect(sessionState(moved.id)).toBe('pending pending 2');
  await shotOf(page, info, 'bq-18-decline-family-moved-it');

  // BQ-66: confirmed meanwhile.
  await page.goto(`${PAGE}/cant-confirm?id=${done.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toHaveText('Can’t confirm Rina’s booking?');
  sql(`UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE appointment_id = :'a';`, { a: done.id });
  await page.getByRole('button', { name: 'Decline this booking' }).click();
  const doneBox = page.getByRole('alert').filter({ hasText: 'This booking is already confirmed' });
  await expect(doneBox).toBeFocused();
  await expect(doneBox).toContainText('It was confirmed a moment ago, maybe in another tab. Nothing was changed just now. To cancel a confirmed session, open it in your calendar.');
  await expect(doneBox.getByRole('link', { name: 'All booking requests' })).toHaveAttribute('href', PAGE);
  await expect(doneBox.getByRole('link', { name: 'Open that day in my calendar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Decline this booking' })).toHaveCount(0);
  expect(sessionState(done.id)).toMatch(/ confirmed 1$/);
  await shotOf(page, info, 'bq-19-decline-already-confirmed');

  // BQ-67: cancelled meanwhile.
  await page.goto(`${PAGE}/cant-confirm?id=${gone.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toHaveText('Can’t confirm Mika’s booking?');
  sql(`UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE appointment_id = :'a';
       UPDATE lfh.appointment SET status = 'cancelled' WHERE id = :'a' AND status <> 'cancelled';`, { a: gone.id });
  await page.getByRole('button', { name: 'Decline this booking' }).click();
  const goneBox = page.getByRole('alert').filter({ hasText: 'This booking was already cancelled' });
  await expect(goneBox).toBeFocused();
  await expect(goneBox).toContainText('There is nothing left to answer. Nothing was changed just now.');
  await shotOf(page, info, 'bq-20-decline-already-cancelled');
});

test('a booking that isn’t waiting, or an address with no ID, looks the same as one that doesn’t exist', async ({ page }, info) => {
  const f = await family(['Yna']);
  const confirmed = await session(f, 'Yna', { start: at('10:00', 2), seat: 'confirmed' });
  await signInStaff(page, await createStaff('coordinator'));
  const texts: string[] = [];
  for (const q of [`?id=${confirmed}`, '?id=00000000-0000-4000-8000-000000000000', '?id=not-an-id', '']) {
    await page.goto(`${PAGE}/cant-confirm${q}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'We couldn’t find that booking' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
    texts.push(await page.getByRole('main').innerText());
  }
  expect(new Set(texts).size).toBe(1);
  await expect(page.getByRole('main')).not.toContainText('Yna');
  await shotOf(page, info, 'bq-21-not-found');
});

test('case 10: a therapist has no menu item, no page and asks the API for nothing', async ({ page }, info) => {
  const b = await waiting('Yna', 2);
  await signInStaff(page, await createStaff('therapist'));
  const asked: string[] = [];
  page.on('request', (q) => {
    if (q.url().includes('/booking-requests')) asked.push(new URL(q.url()).pathname);
  });
  const nav = await menu(page, info, 'Staff menu');
  await expect(nav.getByRole('link', { name: 'My calendar' })).toBeVisible();
  await expect(nav.getByRole('link', { name: /Booking requests/ })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Today', exact: true })).toHaveCount(0);
  for (const url of [PAGE, `${PAGE}/cant-confirm?id=${b.id}`]) {
    await page.goto(url, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'You can’t do this' })).toBeVisible();
    await expect(page.getByText('Booking requests are answered by the clinic office: the coordinator or the clinic admin.')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/Yna|Halimbawa/);
  }
  await shotOf(page, info, 'bq-22-not-for-a-therapist');
  expect(asked.filter((p) => p.startsWith('/api/'))).toEqual([]);
  // And the API refuses the same session whatever the page does.
  const res = await page.request.get('/api/v1/staff/booking-requests');
  expect(res.status()).toBe(403);
  expect(sessionState(b.id)).toBe('pending pending 1');
});

test('an old /staff bookmark opens My calendar, and the staff menu on a phone shows the count', async ({ page }, info) => {
  await waiting('Yna', 2);
  await signInStaff(page, await createStaff('admin'));
  await page.goto('/staff');
  await page.waitForURL('**/staff/calendar');
  await expect(page.locator('h1')).toHaveText('My calendar');
  const nav = await menu(page, info, 'Staff menu');
  const link = nav.getByRole('link', { name: /^Booking requests/ });
  await expect(link).toHaveAccessibleName('Booking requests 1 waiting');
  await expect(link).toHaveAttribute('href', PAGE);
  await expect(nav.getByRole('link', { name: 'Today', exact: true })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/bq-23-menu-${info.project.name}.png`, animations: 'disabled' });
});
