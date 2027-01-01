import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { type Page, type TestInfo, expect, test } from '@playwright/test';
import { createParent, ownClientIp, sql } from './account-kit';
import { expectFits, expectNoTrace, expectTargets, hold, loseReply, menu, offline, screen, tab } from './children-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';
import { type Family, family } from './join-kit';
import { type TherapistAccount, createTherapist, manilaDate, setUsualHours, signInStaff } from './schedule-kit';

// Clients and Session history (design/clients-history/spec.md; PRD FR-30b, FR-34, FR-35, FR-40; ADR 0053) in the browser
// against the real API and the test database. Synthetic people only (SKILL.md §1.3). The access cases are held by
// apps/api/test/permissions-clients.test.ts, the database rules by db/tests/38 and 39.

const INVITE = fileURLToPath(new URL('../../../qa/dev-screens/invite-needs-email', import.meta.url));
const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/clients-history', import.meta.url));
const coordinator = "(SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')";
const RECORD = /\/api\/v1\/staff\/appointments\/[^/]+\/clients\/[^/]+\/record$/;
const CLIENT = /\/api\/v1\/staff\/clients\/[0-9a-f-]+$/;
const SEARCH = /\/api\/v1\/staff\/clients\/search$/;
const HISTORY = /\/api\/v1\/staff\/session-history/;

test.beforeEach(async ({ context, page }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(15_000);
  await ownClientIp(context);
});

const shoot = (page: Page, info: TestInfo, name: string) => screen(page, info, name, SHOTS);

/** An open dialog: fits at 320 px, targets, axe, then the shot at the screen's size, as the design's captures. */
async function shootDialog(page: Page, info: TestInfo, name: string, scrollEnd = false, dir = SHOTS): Promise<void> {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth), `${name} fits at 320 px`).toBeLessThanOrEqual(0);
  await page.setViewportSize(size);
  await expectFits(page, name);
  await expectTargets(page, name);
  await expectNoAxeViolations(page);
  await dialog.evaluate((d, end) => d.scrollTo(0, end ? d.scrollHeight : 0), scrollEnd);
  await shot(page, info, name, false, dir);
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const ahead = (days: number, clock: string) => `${manilaDate(days)}T${clock}:00+08:00`;

/** The first step done by hand, as for a client from before the site, so later services can be booked by the fixture. */
function stepDone(clientId: string, code: string): void {
  sql(
    `INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, marked_by_user_id)
     SELECT :'c', b.id, 'marked_by_staff', ${coordinator} FROM lfh.booking_type b WHERE b.code = :'code';`,
    { c: clientId, code },
  );
}
function allow(clientId: string, code = 'speech_therapy'): void {
  sql(
    `INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id)
     SELECT :'c', b.id, 'existing_client', u.id FROM lfh.booking_type b, lfh.app_user u
     WHERE b.code = :'code' AND u.email = 'therapist.1@example.invalid';`,
    { c: clientId, code },
  );
}

/** One session on the owner login. `paid` = the service asks for a payment while this one is booked (§5.23). */
function session(
  t: TherapistAccount,
  f: Pick<Family, 'guardianId' | 'kids'>,
  child: string,
  o: { start: string; code?: string; seat?: 'pending' | 'confirmed'; paid?: boolean; mode?: 'online' | 'face_to_face' },
): string {
  const code = o.code ?? 'speech_therapy';
  const c = f.kids[child]!;
  const room = o.mode === 'face_to_face' ? sql(`INSERT INTO lfh.room (name) VALUES (:'n') RETURNING id;`, { n: `Z room ${randomUUID().slice(0, 8)}` }) : '';
  const was = sql(`SELECT requires_payment FROM lfh.booking_type WHERE code = :'code';`, { code });
  const pays = (on: string) => sql(`UPDATE lfh.booking_type SET requires_payment = :'on'::boolean WHERE code = :'code';`, { code, on });
  pays(String(o.paid ?? false));
  const id = sql(
    `INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
     SELECT :'c', b.id, :'g', s.current_consent_version, 'recorded_by_staff', ${coordinator} FROM lfh.clinic_setting s, lfh.booking_type b
     WHERE b.code = :'code' AND NOT EXISTS (SELECT 1 FROM lfh.telepractice_consent x WHERE x.client_id = :'c' AND x.booking_type_id = b.id);
     WITH a AS (INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
                SELECT b.id, :'t'::uuid, :'mode'::lfh.session_mode, nullif(:'room', '')::uuid,
                       tstzrange(:'s'::timestamptz, :'s'::timestamptz + interval '60 minutes'), ${coordinator}
                FROM lfh.booking_type b WHERE b.code = :'code' RETURNING id, booking_type_id),
          p AS (INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                SELECT a.id, :'c', :'g', ${coordinator},
                       (SELECT x.id FROM lfh.telepractice_consent x WHERE :'mode' = 'online' AND x.client_id = :'c' AND x.booking_type_id = a.booking_type_id LIMIT 1)
                FROM a RETURNING appointment_id)
     SELECT appointment_id FROM p;`,
    { c, g: f.guardianId, code, t: t.therapistId, mode: o.mode ?? 'online', room, s: o.start },
  );
  pays(was === 't' ? 'true' : 'false');
  if ((o.seat ?? (o.paid ? 'pending' : 'confirmed')) === 'confirmed') {
    sql(`UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE appointment_id = :'a' AND status = 'pending';`, { a: id });
  }
  return id;
}
function record(appointmentId: string, status: 'attended' | 'no_show', number: number | null = null): void {
  sql(`UPDATE lfh.appointment_participant SET status = :'s'::lfh.participant_status, session_number = nullif(:'n', '')::int WHERE appointment_id = :'a';`, {
    a: appointmentId,
    s: status,
    n: number === null ? '' : String(number),
  });
}
const seatOf = (appointmentId: string): string =>
  sql(`SELECT status || '/' || coalesce(session_number::text, '-') FROM lfh.appointment_participant WHERE appointment_id = :'a';`, { a: appointmentId });

async function staff(page: Page, role: 'admin' | 'therapist' = 'admin'): Promise<TherapistAccount> {
  const t = await createTherapist(role);
  setUsualHours(t);
  await signInStaff(page, t);
  return t;
}
const open = async (page: Page, f: Family, child: string) => {
  await page.goto(`/staff/clients/client?id=${f.kids[child]!}`);
  await expect(page.locator('h1')).toHaveText(`${child} H.`);
};
const saved = (page: Page, title: string) => page.getByRole('status').filter({ hasText: title });
const card = (page: Page, heading: string) => page.locator('section.card', { has: page.getByRole('heading', { name: heading, exact: true }) });
const yes = (page: Page) => page.getByLabel('Attended', { exact: true });
const no = (page: Page) => page.getByLabel('Didn’t attend', { exact: true });

async function walk(page: Page, names: readonly RegExp[]): Promise<void> {
  for (const want of names) {
    const got = await tab(page);
    expect(got, `keyboard order, with a visible ring: ${want}`).toMatch(want);
  }
}

test('Clients: cards, search, show more, no match, inactive, empty and not loaded', async ({ page }, info) => {
  const problems = watchConsole(page);
  const t = await staff(page);
  const f = await family(['Abe', 'Bea', 'Cai', 'Dan', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jan']);
  const surname = sql(`SELECT family_name FROM lfh.client WHERE id = :'c';`, { c: f.kids.Abe! });
  for (const k of ['Abe', 'Bea']) {
    stepDone(f.kids[k]!, 'initial_assessment');
    allow(f.kids[k]!);
  }
  record(session(t, f, 'Abe', { start: hoursAgo(50) }), 'attended', 12);
  session(t, f, 'Abe', { start: ahead(5, '09:00') });
  session(t, f, 'Bea', { start: ahead(6, '09:00'), paid: true });

  // From the menu (it was "coming in a later update" before).
  const loading = await hold(page, SEARCH, 'POST');
  await (await menu(page, info, 'Staff menu')).getByRole('link', { name: 'Clients', exact: true }).click();
  await page.waitForURL('**/staff/clients');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Loading clients.' })).toBeAttached();
  await shoot(page, info, '01-clients-loading');
  loading.go();
  const cards = page.locator('.ch-cards > li');
  await expect(cards.first()).toBeVisible();

  const q = page.getByLabel('Search by name');
  await q.fill(surname.toUpperCase());
  await expect(page.getByRole('status').filter({ hasText: '10 clients found.' })).toBeAttached();
  await expect(q).toBeFocused();
  await expect(cards).toHaveCount(8);
  await expect(cards.first()).toContainText(/Session 12 of 24.*Abe H\..*4 years old.*Parent: Ana Halimbawa.*Next: .*9:00 AM/s);
  await expect(cards.nth(1)).toContainText(/No sessions yet.*Bea H\..*Waiting for payment/s);
  await expect(cards.nth(2)).toContainText('Next: nothing booked');
  await expect(cards.first().getByRole('link', { name: 'Open Abe H.' })).toHaveAttribute('href', `/staff/clients/client?id=${f.kids.Abe}`);
  await shoot(page, info, '02-clients');
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(cards).toHaveCount(10);
  await expect(page.getByRole('link', { name: 'Open Ivy H.' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0);

  // CH-05 to CH-07. The words are nowhere but on the page (§1.6).
  await q.fill('zzyzx');
  await expect(page.getByRole('heading', { name: 'No clients match “zzyzx”' })).toBeVisible();
  await expect(page.getByText('This looks in active clients only.')).toBeVisible();
  await expectNoTrace(page, ['zzyzx', surname, 'Abe']);
  await shoot(page, info, '03-clients-no-match');
  await page.getByRole('button', { name: 'Look in inactive' }).click();
  await page.waitForURL('**/staff/clients?list=inactive');
  await expect(page.getByText('This looks in inactive clients only.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear the search' }).click();
  await expect(q).toBeFocused();
  await expect(page.getByRole('heading', { name: 'No inactive clients' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Inactive' })).toHaveAttribute('aria-current', 'page');
  await shoot(page, info, '04-clients-inactive');
  await page.getByRole('link', { name: 'Active', exact: true }).click();
  await expect(cards.first()).toBeVisible();
  expect(problems).toEqual([]);

  // CH-04 and CH-08, scripted: the test database always has clients.
  await page.route(SEARCH, (r) => r.fulfill({ json: { total: 0, clients: [] } }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No clients yet' })).toBeVisible();
  await shoot(page, info, '05-clients-empty');
  await page.unroute(SEARCH);
  await page.route(SEARCH, (r) => r.abort());
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'Clients didn’t load' })).toBeVisible();
  await shoot(page, info, '06-clients-not-loaded');
  await page.unroute(SEARCH);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(cards.first()).toBeVisible();
});

test('an assessment: record it, choose what the family can book, then correct it', async ({ page }, info) => {
  const problems = watchConsole(page);
  const t = await staff(page);
  const f = await family(['Noah']);
  const s = session(t, f, 'Noah', { start: hoursAgo(3), code: 'initial_assessment' });

  const loading = await hold(page, CLIENT, 'GET');
  await page.goto(`/staff/clients/client?id=${f.kids.Noah}`);
  await expect(page.getByRole('status').filter({ hasText: 'Loading the client.' })).toBeAttached();
  await shoot(page, info, '10-client-loading');
  loading.go();
  await expect(page.locator('h1')).toHaveText('Noah H.');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page).toHaveTitle('Client, staff | Love Faith Hope');
  await expect(page.locator('.phead')).toContainText(/4 years old, born \d+ \w+ \d{4}\. Active client\./);
  await expect(card(page, 'Upcoming sessions')).toContainText('Nothing booked.');
  await expect(card(page, 'What the family can book')).toContainText('After the Initial Assessment is recorded as attended, choose here what Noah’s family can book.');
  await expect(page.getByRole('button', { name: 'Choose services' })).toHaveCount(0);
  await expect(page.getByText('No notes are kept here')).toBeVisible();
  await shoot(page, info, '11-client-new');

  // Keyboard: heading, close, the answers, save, close. Nothing chosen: CH-44 at the field.
  await page.getByRole('button', { name: /^Record Noah H\./ }).click();
  const dialog = page.getByRole('dialog', { name: 'Record a session' });
  await expect(dialog.getByRole('heading', { name: 'Record a session' })).toBeFocused();
  await expect(dialog).toContainText('Did Noah attend?');
  await expect(dialog.getByLabel('Session number')).toHaveCount(0);
  await expect(yes(page)).not.toBeChecked();
  await walk(page, [/^Close$/, /^Attended$/, /^Save$/, /^Close$/]);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Choose Attended or Didn’t attend.')).toBeVisible();
  await expect(yes(page)).toBeFocused();
  await shootDialog(page, info, '12-record-no-answer');
  await page.keyboard.press('Space');
  await expect(yes(page)).toBeChecked();
  await expect(dialog).toContainText('Marking it attended completes the Initial Assessment.');
  await shootDialog(page, info, '13-record-assessment');
  // Esc closes and hands focus back; nothing was saved.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Record Noah H\./ })).toBeFocused();
  expect(seatOf(s)).toBe('confirmed/-');

  await page.getByRole('button', { name: /^Record Noah H\./ }).click();
  await yes(page).check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  const box = saved(page, 'Saved: Noah attended');
  await expect(box).toBeFocused();
  await expect(box).toContainText('The Initial Assessment is done. Next, choose what Noah’s family can book. No email was sent.');
  expect(seatOf(s)).toBe('attended/-');
  await expect(card(page, 'Past sessions')).toContainText('Attended');
  await shoot(page, info, '14-saved-assessment');

  await box.getByRole('button', { name: 'Choose for Noah' }).click();
  const choose = page.getByRole('dialog', { name: 'What can Noah’s family book?' });
  await expect(choose.getByRole('checkbox')).toHaveCount(2);
  await choose.getByLabel('Speech Therapy').check();
  await shootDialog(page, info, '15-choose-services');
  await choose.getByRole('button', { name: 'Save' }).click();
  await expect(saved(page, 'Noah’s family can now book Speech Therapy. No email was sent.')).toBeFocused();
  await expect(card(page, 'What the family can book')).toContainText(/Parent Coaching Program\s*Not open.*Speech Therapy\s*Open to book/s);
  await shoot(page, info, '16-services-saved');

  // Two booked sessions, one unpaid, then the correction (CH-49 to CH-52).
  const later = session(t, f, 'Noah', { start: ahead(4, '09:00') });
  const unpaid = session(t, f, 'Noah', { start: ahead(11, '09:00'), paid: true });
  await page.reload();
  const upcoming = card(page, 'Upcoming sessions');
  await expect(upcoming.locator('li')).toHaveCount(2);
  await expect(upcoming.getByRole('link', { name: /^Add payment screenshot/ })).toBeVisible();
  await expect(upcoming.getByRole('link', { name: /^Move/ })).toHaveCount(2);
  await expect(card(page, 'Past sessions').getByRole('link', { name: /^(Move|Cancel)/ })).toHaveCount(0);
  await shoot(page, info, '17-client');
  await page.getByRole('button', { name: /^Change Noah H\./ }).click();
  const change = page.getByRole('dialog', { name: 'Change this record' });
  await expect(change).toContainText(/Now: Attended\. Recorded by Liza T\. \(synthetic\), \w{3} \d+ \w{3} \d{4}\./);
  await expect(yes(page)).toBeChecked();
  await change.getByRole('button', { name: 'Save the change' }).click();
  await expect(change.getByText('Nothing is different yet. Change something, or close.')).toBeVisible();
  await no(page).check();
  await expect(no(page)).toBeFocused();
  await expect(change).toContainText('Noah’s Initial Assessment no longer counts as done.');
  await expect(change).toContainText('can’t be booked until one is attended, unless you make an exception.');
  await expect(change).toContainText(/Booked sessions stay: .* and .*\. Cancel them yourself if needed\./);
  await expect(change).toContainText('is still waiting for payment. It can’t be confirmed while this is missing.');
  await shootDialog(page, info, '18-change-assessment');
  await shootDialog(page, info, '19-change-assessment-end', true);
  await change.getByRole('button', { name: 'Save the change' }).click();
  await expect(saved(page, 'Changed: Noah didn’t attend')).toBeFocused();
  expect([seatOf(s), seatOf(later), seatOf(unpaid)]).toEqual(['no_show/-', 'confirmed/-', 'pending/-']);
  await expect(card(page, 'What the family can book')).toContainText('After the Initial Assessment is recorded as attended');
  await shoot(page, info, '20-changed');
  expect(problems).toEqual([]);

  // CH-08, CH-09.
  await page.route(CLIENT, (r) => r.abort());
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'This client didn’t load' })).toBeVisible();
  await shoot(page, info, '21-client-not-loaded');
  await page.unroute(CLIENT);
  await page.goto(`/staff/clients/client?id=${randomUUID()}`);
  await expect(page.locator('h1')).toHaveText('Client not found');
  await expect(page.locator('h1')).toBeFocused();
  await shoot(page, info, '22-client-not-found');
});

test('Session history: to record, numbers, unpaid, months, one client', async ({ page }, info) => {
  const problems = watchConsole(page);
  const t = await staff(page, 'therapist');
  const f = await family(['Mia', 'Kai', 'Lia']);
  for (const k of ['Mia', 'Kai', 'Lia']) {
    stepDone(f.kids[k]!, 'initial_assessment');
    allow(f.kids[k]!);
  }
  await page.goto('/staff/history');
  await expect(page.getByRole('heading', { name: 'No past sessions yet' })).toBeVisible();
  await shoot(page, info, '30-history-empty');

  record(session(t, f, 'Mia', { start: '2026-09-08T01:00:00Z' }), 'attended', 22);
  record(session(t, f, 'Mia', { start: '2026-10-06T01:00:00Z' }), 'attended', 23);
  record(session(t, f, 'Kai', { start: '2026-10-07T01:00:00Z' }), 'no_show', 3);
  const mia = session(t, f, 'Mia', { start: hoursAgo(4), mode: 'face_to_face' });
  session(t, f, 'Kai', { start: hoursAgo(6) });
  session(t, f, 'Lia', { start: hoursAgo(30), paid: true });

  const loading = await hold(page, HISTORY, 'GET');
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Loading sessions.' })).toBeAttached();
  await shoot(page, info, '31-history-loading');
  loading.go();
  const todo = card(page, 'To record');
  await expect(todo.locator('li')).toHaveCount(3);
  await expect(page.getByText('Nothing is cancelled automatically.')).toBeVisible();
  const unpaid = todo.locator('li', { hasText: 'Lia H.' });
  await expect(unpaid).toContainText('Can’t be recorded until the clinic office approves the payment.'); // CH-65
  await expect(page.locator('main')).not.toContainText('until you approve');
  await expect(unpaid.getByRole('button')).toHaveCount(0);
  await expect(unpaid.getByRole('link')).toHaveText([/^Cancel session/]); // a therapist hears nothing of a proof (§5.26)
  await expect(page.getByRole('heading', { name: 'October 2026' })).toBeVisible();

  // CH-38 to CH-40, CH-43, CH-45.
  await todo.getByRole('button', { name: /^Record Mia H\./ }).click();
  const dialog = page.getByRole('dialog', { name: 'Record a session' });
  const number = dialog.getByLabel('Session number');
  await expect(number).toHaveValue('24');
  await expect(dialog).toContainText('Suggested: one more than the last recorded (23).');
  await walk(page, [/^Close$/, /^Attended$/, /^Session number$/, /^Save$/, /^Close$/]);
  await yes(page).check();
  await shootDialog(page, info, '32-record');
  await number.fill('0');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Use a whole number, 1 or higher. Or leave it empty.')).toBeVisible();
  await expect(number).toBeFocused();
  await expect(number).toHaveAttribute('aria-invalid', 'true');
  await shootDialog(page, info, '33-record-number-error');
  await number.fill('23');
  await expect(dialog).toContainText('Mia already has a session 23. Tue 6 Oct 2026, 9:00 AM. You can still save it if that’s right.');
  await shootDialog(page, info, '34-record-same-number');
  await number.fill('25');
  await expect(dialog).toContainText('This is past session 24.');
  await no(page).check();
  await expect(dialog).toContainText('A missed session keeps the number here.');
  await shootDialog(page, info, '35-record-missed-past-length', true);
  await number.fill('24');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(saved(page, 'Saved: Mia didn’t attend')).toBeFocused();
  await expect(saved(page, 'Saved: Mia didn’t attend')).toContainText('session 24 of 24. No email was sent.');
  expect(seatOf(mia)).toBe('no_show/24');
  await expect(todo.locator('li')).toHaveCount(2);
  await shoot(page, info, '36-history-saved');

  // Only the number (CH-56), from the box.
  await page.getByRole('button', { name: 'Change this record' }).click();
  const change = page.getByRole('dialog', { name: 'Change this record' });
  await change.getByLabel('Session number').fill('');
  await expect(change).toContainText('Only this record changes.');
  await shootDialog(page, info, '37-change-number');
  await change.getByLabel('Session number').fill('20');
  await change.getByRole('button', { name: 'Save the change' }).click();
  await expect(saved(page, 'Changed: session 20')).toBeFocused();

  // Older months, one at a time; focus goes to the new heading.
  await page.reload();
  await expect(todo.locator('li')).toHaveCount(2);
  for (const month of ['October 2026', 'September 2026']) {
    await page.getByRole('button', { name: `Show ${month}` }).click();
    await expect(page.getByRole('heading', { name: month })).toBeFocused();
  }
  await expect(page.getByRole('button', { name: /^Show / })).toHaveCount(0);
  await shoot(page, info, '38-history');

  // One client's sessions.
  await page.goto(`/staff/history?client=${f.kids.Mia}`);
  await expect(page.locator('h1')).toHaveText('Mia H.: all sessions');
  await expect(page.getByText('3 past sessions')).toBeVisible();
  await expect(card(page, 'To record')).toContainText('Nothing to record. Every past session is done.');
  await expect(page.locator('main')).not.toContainText('Kai');
  await expectNoTrace(page, ['Mia']);
  await shoot(page, info, '39-one-client-history');
  await page.goto(`/staff/history?client=${f.kids.Lia}`);
  await expect(card(page, 'To record')).toContainText('Can’t be recorded until the clinic office approves the payment.');
  await shoot(page, info, '81-therapist-waiting-for-payment');
  expect(problems).toEqual([]);

  await page.route(HISTORY, (r) => r.abort());
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'Session history didn’t load' })).toBeVisible();
  await shoot(page, info, '40-history-not-loaded');
  await page.unroute(HISTORY);
  await page.goto(`/staff/history?client=${randomUUID()}`);
  await expect(page.locator('h1')).toHaveText('Client not found');
});

test('saving goes wrong: no answer, offline, recorded or moved meanwhile, too early, not loaded', async ({ page, context }, info) => {
  const t = await staff(page);
  const f = await family(['Ella']);
  stepDone(f.kids.Ella!, 'initial_assessment');
  allow(f.kids.Ella!);
  const [a, b, c] = [3, 5, 7].map((h) => session(t, f, 'Ella', { start: hoursAgo(h) })) as [string, string, string];
  await open(page, f, 'Ella');
  const rows = page.getByRole('button', { name: /^Record Ella H\./ });
  await expect(rows).toHaveCount(3);
  const dialog = page.getByRole('dialog');

  // The dialog opens at once; Save waits for the version.
  const loading = await hold(page, RECORD, 'GET');
  await rows.first().click();
  await expect(dialog).toContainText('Ella H.');
  await expect(dialog.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true');
  await shootDialog(page, info, '50-record-loading');
  loading.go();
  await expect(dialog.getByLabel('Session number')).toHaveValue('1');
  await expect(dialog).toContainText('Suggested: 1, the first recorded.');

  // CH-59: the answer is lost, the same key is sent again, and it is saved once.
  const lost = await loseReply(page, RECORD, 'PUT');
  await yes(page).check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'We couldn’t tell if it was saved' })).toBeFocused();
  await shootDialog(page, info, '51-record-not-sure', true);
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(saved(page, 'Saved: Ella attended')).toBeFocused();
  expect(lost.keys).toHaveLength(2);
  expect(lost.keys[0]).toBe(lost.keys[1]);
  expect(seatOf(a)).toBe('attended/1');
  await page.unroute(RECORD);

  // CH-62: offline, the answers stay; back online they are still there.
  await expect(rows).toHaveCount(2);
  await rows.first().click();
  await dialog.getByLabel('Session number').fill('2');
  await yes(page).check();
  await offline(context, page, true);
  await expect(dialog).toContainText('You’re offline');
  await expect(dialog.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true');
  await dialog.getByRole('button', { name: 'Save' }).click({ force: true });
  expect(seatOf(b)).toBe('confirmed/-');
  await shot(page, info, '52-record-offline', false, SHOTS);
  await offline(context, page, false);
  await expect(yes(page)).toBeChecked();
  await expect(dialog.getByLabel('Session number')).toHaveValue('2');

  // CH-58 and CH-60: recorded in another tab while she had it open.
  record(b, 'no_show', 9);
  const saving = await hold(page, RECORD, 'PUT');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('button', { name: 'Saving…' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Saving…' }).press('Enter');
  await shootDialog(page, info, '53-record-saving', true);
  expect(saving.count()).toBe(1);
  saving.go();
  const meanwhile = page.getByRole('alert').filter({ hasText: 'This session is already recorded' });
  await expect(meanwhile).toBeFocused();
  await expect(meanwhile).toContainText('didn’t attend, session 9. Nothing was changed just now.');
  await shootDialog(page, info, '54-recorded-meanwhile');
  await dialog.getByRole('button', { name: 'Change the record' }).click();
  await expect(page.getByRole('dialog', { name: 'Change this record' })).toBeVisible();
  await expect(no(page)).toBeChecked();
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await page.unroute(RECORD);

  // CH-61: cancelled meanwhile.
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  await yes(page).check();
  sql(`UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE appointment_id = :'a';`, { a: c });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'This session changed' })).toBeFocused();
  await shootDialog(page, info, '55-session-changed');
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await expect(rows).toHaveCount(0);

  // CH-63 and the record not loaded, scripted: the page offers no button before the start.
  await page.route(RECORD, async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, json: { ...(await res.json()), state: 'confirmed', canRecord: false, sessionNumber: null } });
  });
  const change = page.getByRole('button', { name: /^Change Ella H\./ }).first();
  await change.click();
  await expect(dialog).toContainText(/This session hasn’t started yet\. You can record it from \d+:\d\d [AP]M/);
  await shootDialog(page, info, '56-record-too-early');
  await page.keyboard.press('Escape');
  await page.unroute(RECORD);
  await page.route(RECORD, (r) => r.abort());
  await change.click();
  await expect(dialog.getByRole('alert')).toContainText('The session didn’t load');
  await shootDialog(page, info, '57-record-not-loaded');
});

test('a family without an account: phone and email on the press, the invite code, edit the email', async ({ page }, info) => {
  const t = await staff(page);
  const f = await family(['Rey']);
  const mark = randomUUID().slice(0, 8);
  const held = sql(
    `INSERT INTO lfh.guardian (full_name, mobile_phone, contact_email, created_by_user_id) VALUES ('Dani Halimbawa', NULL, :'e', ${coordinator}) RETURNING id;`,
    { e: `dani.${mark}@example.com` },
  );
  sql(
    `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
     VALUES (:'g', :'c', 'father', 'confirmed', ${coordinator}, ${coordinator}, now());`,
    { g: held, c: f.kids.Rey! },
  );
  session(t, f, 'Rey', { start: ahead(3, '10:00'), code: 'initial_assessment' });
  await open(page, f, 'Rey');
  const fam = card(page, 'Family');
  await expect(fam).toContainText(`Mother. Has a portal account: ${f.email}`);
  await expect(fam).toContainText('Father. No portal account yet.');
  await expect(page.locator('main')).not.toContainText(/\+1555|dani\./);
  await expect(fam.getByRole('button', { name: /^(Edit email|Create an invite code)/ })).toHaveCount(2); // the father's only

  await page.route(/\/contact$/, (r) => r.abort());
  await fam.getByRole('button', { name: /^Show phone number/ }).click();
  await expect(fam.getByRole('alert')).toContainText('The number didn’t load. Try again.');
  await page.unroute(/\/contact$/);
  await fam.getByRole('button', { name: /^Show phone number/ }).click();
  await expect(page.locator('.ch-shown')).toBeFocused();
  await expect(page.locator('.ch-shown')).toHaveText('+15550119876');
  await fam.getByRole('button', { name: /^Show phone and email/ }).click();
  await expect(page.locator('.ch-shown', { hasText: 'No number on file.' })).toContainText(`dani.${mark}@example.com`);
  await fam.getByRole('button', { name: /^Create an invite code/ }).click();
  await expect(page.locator('.ch-box')).toBeFocused();
  await expect(page.locator('.ch-box')).toContainText(/Invite code for Dani.*Shown once\. Copy it now\./s);
  await expect(page.locator('.ch-box')).toContainText('It works only with the email on file, so tell Dani which email to use.');
  await shoot(page, info, '60-family-contact-code');

  await fam.getByRole('button', { name: /^Edit email/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Dani’s email' });
  await expect(dialog).toContainText(`Email on file: dani.${mark}@example.com`);
  await dialog.getByRole('button', { name: 'Save email' }).click();
  const field = dialog.getByLabel('New email');
  await expect(dialog.getByText('Enter a full email address, like name@example.com.')).toBeVisible();
  await expect(field).toBeFocused();
  await shootDialog(page, info, '61-edit-email-error');
  await field.fill(`DANI.${mark}@example.com`);
  await dialog.getByRole('button', { name: 'Save email' }).click();
  await expect(dialog.getByText('This is already the email on file.')).toBeVisible();
  await field.fill(`new.${mark}@example.com`);
  await expect(dialog.locator('#ch-email-hint')).toHaveText(
    'Booking emails for this family go to the new address. If you already gave Dani an invite code, it stops working when you save. Create a new one after that. The change log keeps your name and the time. NEEDS CLINIC APPROVAL: wording',
  );
  await shootDialog(page, info, '62-edit-email');
  await shootDialog(page, info, '11-edit-email-on-file', false, INVITE);
  await dialog.getByRole('button', { name: 'Save email' }).click();
  await expect(saved(page, 'Dani’s email is saved')).toBeFocused();
  expect(sql(`SELECT contact_email FROM lfh.guardian WHERE id = :'g';`, { g: held })).toBe(`new.${mark}@example.com`);
  await expect(page.locator('.ch-shown', { hasText: 'No number on file.' })).toContainText(`new.${mark}@example.com`);
  // ADR 0071: the code was for the old email, so it is void: it leaves the page, and a new one can be made.
  await expect(page.locator('.ch-box')).toHaveCount(0);
  await expect(fam.getByRole('button', { name: /^Create an invite code/ })).toBeVisible();
  await expect(saved(page, 'Dani’s email is saved')).toContainText('An invite code made before no longer works. Create a new one.');
  await expect(saved(page, 'Dani’s email is saved').getByRole('button')).toHaveCount(0);
  expect(sql(`SELECT count(*) FROM lfh.link_invite WHERE guardian_id = :'g' AND voided_at IS NULL;`, { g: held })).toBe('0');
  await expectNoTrace(page, [mark]);
  await shoot(page, info, '63-email-saved');
  await screen(page, info, '12-changed-email-saved', INVITE);

  // CH-74: the parent signed up while the dialog was open.
  await fam.getByRole('button', { name: /^Edit email/ }).click();
  await expect(field).toBeVisible();
  const account = await createParent();
  sql(`UPDATE lfh.guardian SET user_id = :'u', contact_email = NULL WHERE id = :'g';`, { u: account.id, g: held });
  await field.fill(`other.${mark}@example.com`);
  await dialog.getByRole('button', { name: 'Save email' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Dani now has a portal account' })).toBeFocused();
  await shootDialog(page, info, '64-email-account-made');
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await expect(fam.getByRole('button', { name: /^Edit email/ })).toHaveCount(0);

  // /staff/book?client=: the family and the client are chosen; "Change" still works.
  await page.getByRole('link', { name: 'Book a session' }).click();
  await page.waitForURL(`**/staff/book?client=${f.kids.Rey}`);
  await expect(page.locator('#bk-family .bk-picked')).toContainText('has a portal account');
  await expect(page.locator('#bk-client')).toContainText('Rey');
  await expect(page.locator('#bk-service .radio').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back' })).toHaveAttribute('href', `/staff/clients/client?id=${f.kids.Rey}`);
  await shoot(page, info, '65-book-client-chosen');
  await page.getByRole('button', { name: 'Change the family' }).click();
  await expect(page.getByLabel('Parent’s or client’s name')).toBeFocused();
});

test('an invite code on screen is gone for good once the email changes: back to the old email, another contact', async ({ page }) => {
  const t = await staff(page);
  const f = await family(['Rey']);
  const mark = randomUUID().slice(0, 8);
  const contact = (name: string, relationship: string): string => {
    const id = sql(
      `INSERT INTO lfh.guardian (full_name, contact_email, created_by_user_id) VALUES (:'n', :'e', ${coordinator}) RETURNING id;`,
      { n: `${name} Halimbawa`, e: `${name.toLowerCase()}.${mark}@example.invalid` },
    );
    sql(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       VALUES (:'g', :'c', '${relationship}', 'confirmed', ${coordinator}, ${coordinator}, now());`,
      { g: id, c: f.kids.Rey! },
    );
    return id;
  };
  const dani = contact('Dani', 'father');
  const lola = contact('Lola', 'grandparent');
  session(t, f, 'Rey', { start: ahead(3, '10:00'), code: 'initial_assessment' });
  await open(page, f, 'Rey');
  const row = (name: string) => card(page, 'Family').locator('.ch-list > li').filter({ hasText: `${name} Halimbawa` });
  const box = (name: string) => row(name).locator('.ch-box');
  const make = async (name: string): Promise<string> => {
    await row(name).getByRole('button', { name: /^Create an invite code/ }).click();
    await expect(box(name)).toBeFocused();
    return (await box(name).locator('.ch-code').innerText()).trim();
  };
  const live = (id: string) => sql(`SELECT count(*) FROM lfh.link_invite WHERE guardian_id = :'g' AND voided_at IS NULL;`, { g: id });
  const dialog = page.getByRole('dialog');
  const change = async (name: string, to: string): Promise<void> => {
    await row(name).getByRole('button', { name: /^Edit email/ }).click();
    await dialog.getByLabel('New email').fill(to);
    await dialog.getByRole('button', { name: 'Save email' }).click();
  };
  const savedFor = (name: string) => expect(saved(page, `${name}’s email is saved`)).toBeFocused();

  await row('Dani').getByRole('button', { name: /^Show phone and email/ }).click();
  await expect(row('Dani').locator('.ch-shown')).toContainText(`dani.${mark}@example.invalid`);
  await change('Dani', `b.${mark}@example.invalid`);
  await savedFor('Dani');
  await make('Dani');
  await make('Lola');
  await change('Dani', `c.${mark}@example.invalid`);
  await savedFor('Dani');
  await expect(box('Dani')).toHaveCount(0);
  await expect(box('Lola')).toBeVisible(); // her email didn't change, and her code still works
  expect([live(dani), live(lola)]).toEqual(['0', '1']);

  // Back to the email the code was made with: that code stays dead, so it stays away.
  await change('Dani', `b.${mark}@example.invalid`);
  await savedFor('Dani');
  await expect(box('Dani')).toHaveCount(0);
  expect(live(dani)).toBe('0');

  // Changing another contact's email doesn't bring it back either, and a new code for the one stays.
  const fresh = await make('Dani');
  await change('Lola', `lola2.${mark}@example.invalid`);
  await savedFor('Lola');
  await expect(box('Lola')).toHaveCount(0);
  await expect(box('Dani').locator('.ch-code')).toHaveText(fresh);
  await expect(row('Dani').locator('.ch-shown')).toContainText(`b.${mark}@example.invalid`); // still the new one, not the one loaded first
  expect([live(dani), live(lola)]).toEqual(['1', '0']);

  // CH-73 asks for a new code only until one is made: after that it could be read as about the new one.
  await change('Dani', `e.${mark}@example.invalid`);
  await savedFor('Dani');
  const savedBox = saved(page, 'Dani’s email is saved');
  await expect(savedBox).toContainText('An invite code made before no longer works. Create a new one.');
  await make('Dani');
  await expect(savedBox).toContainText('An invite code made before no longer works. NEEDS CLINIC APPROVAL: wording');
  await expect(savedBox).not.toContainText('Create a new one');
});

test('the email after a save without an answer: nothing old stays on screen, and a late answer puts the page right', async ({ page }) => {
  const t = await staff(page);
  const f = await family(['Rey']);
  const mark = randomUUID().slice(0, 8);
  const at = (x: string) => `${x}.${mark}@example.invalid`;
  const contact = (name: string, relationship: string): string => {
    const id = sql(
      `INSERT INTO lfh.guardian (full_name, contact_email, created_by_user_id) VALUES (:'n', :'e', ${coordinator}) RETURNING id;`,
      { n: `${name} Halimbawa`, e: at(name.toLowerCase()) },
    );
    sql(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       VALUES (:'g', :'c', '${relationship}', 'confirmed', ${coordinator}, ${coordinator}, now());`,
      { g: id, c: f.kids.Rey! },
    );
    return id;
  };
  const dani = contact('Dani', 'father');
  contact('Lola', 'grandparent');
  session(t, f, 'Rey', { start: ahead(3, '10:00'), code: 'initial_assessment' });
  await open(page, f, 'Rey');
  const row = (name: string) => card(page, 'Family').locator('.ch-list > li').filter({ hasText: `${name} Halimbawa` });
  const button = (name: string, label: RegExp) => row(name).getByRole('button', { name: label });
  const shownMail = async (): Promise<void> => {
    await button('Dani', /^Show phone and email/).click();
    await expect(row('Dani').locator('.ch-shown')).toBeFocused();
  };
  const emailOf = () => sql(`SELECT contact_email FROM lfh.guardian WHERE id = :'g';`, { g: dani });
  const live = () => sql(`SELECT count(*) FROM lfh.link_invite WHERE guardian_id = :'g' AND voided_at IS NULL;`, { g: dani });
  const dialog = page.getByRole('dialog');
  const savedBox = saved(page, 'Dani’s email is saved');
  const change = async (to: string): Promise<void> => {
    await button('Dani', /^Edit email/).click();
    await dialog.getByLabel('New email').fill(to);
    await dialog.getByRole('button', { name: 'Save email' }).click();
  };
  const EMAIL = /\/staff\/guardians\/[^/]+\/email$/;

  // One save goes well: Dani's new address and the green box are on screen, and Lola's code.
  await shownMail();
  await change(at('a'));
  await expect(savedBox).toBeFocused();
  await expect(row('Dani').locator('.ch-shown')).toContainText(at('a'));
  await button('Lola', /^Create an invite code/).click();
  await expect(row('Lola').locator('.ch-box')).toBeVisible();

  // 1. Saved, but the answer got lost, then Close: the old address, the box and the code are gone. "Show" tells the truth.
  await button('Dani', /^Create an invite code/).click();
  await expect(row('Dani').locator('.ch-box')).toBeFocused();
  await loseReply(page, EMAIL, 'PUT');
  await change(at('b'));
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(at('a'));
  await expect(row('Dani').locator('.ch-shown')).toHaveCount(0); // nor the address loaded before that
  await expect(savedBox).toHaveCount(0);
  await expect(row('Dani').locator('.ch-box')).toHaveCount(0);
  await expect(row('Lola').locator('.ch-box')).toBeVisible();
  await expect(row('Dani').getByRole('heading')).toBeFocused(); // the button that opened the dialog is new
  expect([emailOf(), live()]).toEqual([at('b'), '0']);
  await shownMail();
  await expect(row('Dani').locator('.ch-shown')).toContainText(at('b'));
  await page.unroute(EMAIL);

  // 2. Closed while the save runs, for each way to close, and the answer never comes: nothing old stays.
  const ways = [
    () => dialog.getByRole('button', { name: 'Close' }).last().click(),
    () => dialog.getByRole('button', { name: 'Close' }).first().click(),
    () => page.keyboard.press('Escape'),
  ];
  for (const [i, leave] of ways.entries()) {
    const to = at(`c${i}`);
    const before = emailOf();
    await expect(row('Dani').locator('.ch-shown')).toContainText(before);
    await button('Dani', /^Create an invite code/).click();
    await expect(row('Dani').locator('.ch-box')).toBeFocused();
    let letGo = (): void => {};
    const gate = new Promise<void>((resolve) => { letGo = resolve; });
    let done = (): void => {};
    const gone = new Promise<void>((resolve) => { done = resolve; });
    await page.route(EMAIL, async (route) => {
      await route.fetch(); // saved by the server
      await gate;
      await route.abort('connectionreset');
      done();
    });
    await change(to);
    await expect.poll(emailOf).toBe(to);
    await leave();
    await expect(dialog).toHaveCount(0);
    await expect(row('Dani').locator('.ch-box')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(before);
    letGo();
    await gone;
    await expect(button('Dani', /^Show phone and email/)).toBeVisible();
    await expect(savedBox).toHaveCount(0);
    await page.unroute(EMAIL);
    await shownMail();
    await expect(row('Dani').locator('.ch-shown')).toContainText(to);
  }

  // 3. Closed while the save runs, and the server does it only later: what was loaded meanwhile is replaced, and it is said.
  const late = await hold(page, EMAIL, 'PUT');
  await change(at('d'));
  await expect.poll(late.count).toBe(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await shownMail();
  await expect(row('Dani').locator('.ch-shown')).toContainText(at('c2')); // still true now
  await button('Dani', /^Create an invite code/).click();
  await expect(row('Dani').locator('.ch-box')).toBeFocused();
  late.go();
  await expect(savedBox).toBeFocused();
  await expect(row('Dani').locator('.ch-shown')).toContainText(at('d'));
  await expect(row('Dani').locator('.ch-box')).toHaveCount(0);
  await expect(savedBox).toContainText('Create a new one.');
  expect([emailOf(), live()]).toEqual([at('d'), '0']);
  await page.unroute(EMAIL);

  // 4. The same, but staff are in another dialog by then: it stays open with what they typed, and the page is right after it.
  const later = await hold(page, EMAIL, 'PUT');
  await change(at('e'));
  await expect.poll(later.count).toBe(1);
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await shownMail();
  await button('Dani', /^Edit email/).click();
  await dialog.getByLabel('New email').fill(at('f'));
  later.go();
  await expect.poll(emailOf).toBe(at('e'));
  await expect(page.locator('main .ch-shown')).toHaveCount(0);
  await expect(dialog.getByLabel('New email')).toHaveValue(at('f'));
  await expect(dialog.getByLabel('New email')).toBeFocused();
  await expect(dialog).toContainText(`Email on file: ${at('e')}`); // the window asked again
  await page.unroute(EMAIL);
  // Back to the address that was on file when this window opened: it is a change again, so it is sent and saved.
  await dialog.getByLabel('New email').fill(at('d'));
  await dialog.getByRole('button', { name: 'Save email' }).click();
  await expect(savedBox).toBeFocused();
  expect(emailOf()).toBe(at('d'));

  // 5. A save without an answer, then the old address typed in the same window. The window asks for the email on file again.
  const save = dialog.getByRole('button', { name: 'Save email' });
  const field = dialog.getByLabel('New email');
  const first = await loseReply(page, EMAIL, 'PUT');
  await change(at('g'));
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog).toContainText(`Email on file: ${at('g')}`);
  await expect(field).toHaveValue(at('g'));
  await field.fill(at('d'));
  await save.click();
  await expect(savedBox).toBeFocused();
  expect(emailOf()).toBe(at('d'));
  expect(new Set(first.keys).size, 'another address is another attempt').toBe(2);
  await page.unroute(EMAIL);

  // 6. The same while the window can't ask again: it still shows the old address, but only the server says "already".
  const CONTACT = /\/staff\/guardians\/[^/]+\/contact$/;
  await button('Dani', /^Edit email/).click();
  await expect(field).toBeVisible();
  await page.route(CONTACT, (r) => r.abort());
  await loseReply(page, EMAIL, 'PUT');
  await field.fill(at('h'));
  await save.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog).toContainText(`Email on file: ${at('d')}`);
  await field.fill(at('d'));
  await save.click();
  await expect(savedBox).toBeFocused();
  expect(emailOf()).toBe(at('d'));
  await page.unroute(EMAIL);
  await page.unroute(CONTACT);

  // 7. Saved without an answer, another address refused, then the first again: the server says "already", and after
  // Close the page shows nothing old.
  await shownMail();
  await expect(row('Dani').locator('.ch-shown')).toContainText(at('d'));
  await loseReply(page, EMAIL, 'PUT');
  await change(at('i'));
  await expect(dialog).toContainText(`Email on file: ${at('i')}`);
  await page.unroute(EMAIL);
  await page.route(EMAIL, (r) => r.fulfill({ status: 429, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Error', status: 429, code: 'rate_limited' }) }));
  await field.fill(at('j'));
  await save.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.unroute(EMAIL);
  await field.fill(at('i'));
  await save.click();
  await expect(dialog.getByText('This is already the email on file.')).toBeVisible();
  await expect(field).toBeFocused();
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(at('d'));
  await expect(savedBox).toHaveCount(0);
  await shownMail();
  await expect(row('Dani').locator('.ch-shown')).toContainText(at('i'));

  // 8. A colleague changed it while the window was open: "already" again, with the email on file as it is now.
  await button('Dani', /^Edit email/).click();
  await expect(dialog).toContainText(`Email on file: ${at('i')}`);
  sql(`UPDATE lfh.guardian SET contact_email = :'e' WHERE id = :'g';`, { e: at('k'), g: dani });
  await field.fill(at('k'));
  await save.click();
  await expect(dialog.getByText('This is already the email on file.')).toBeVisible();
  await expect(dialog).toContainText(`Email on file: ${at('k')}`);
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(at('i'));
});

test('two contacts with the same first name and no email: each keeps their own new email, and each saved box takes the focus', async ({ page }) => {
  const t = await staff(page);
  const f = await family(['Rey']);
  const mark = randomUUID().slice(0, 8);
  for (const [last, relationship] of [['Halimbawa', 'father'], ['Sample', 'grandparent']] as const) {
    const id = sql(`INSERT INTO lfh.guardian (full_name, mobile_phone, created_by_user_id) VALUES (:'n', '+15550110002', ${coordinator}) RETURNING id;`, { n: `Dani ${last}` });
    sql(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       VALUES (:'g', :'c', '${relationship}', 'confirmed', ${coordinator}, ${coordinator}, now());`,
      { g: id, c: f.kids.Rey! },
    );
  }
  session(t, f, 'Rey', { start: ahead(3, '10:00'), code: 'initial_assessment' });
  await open(page, f, 'Rey');
  const row = (last: string) => card(page, 'Family').locator('.ch-list > li').filter({ hasText: `Dani ${last}` });
  const dialog = page.getByRole('dialog');
  const savedBox = saved(page, 'Dani’s email is saved');
  const change = async (last: string, label: RegExp, to: string): Promise<void> => {
    await row(last).getByRole('button', { name: label }).click();
    await dialog.getByLabel('New email').fill(to);
    await dialog.getByRole('button', { name: 'Save email' }).click();
    await expect(dialog).toHaveCount(0);
  };
  await page.route(CLIENT, (r) => r.abort()); // the page can't reload: it has only what was saved here

  await change('Halimbawa', /^Add an email/, `one.${mark}@example.invalid`);
  await expect(savedBox).toBeFocused();
  await expect(savedBox).toContainText('You can now create an invite code for Dani.');
  await change('Sample', /^Add an email/, `two.${mark}@example.invalid`);
  await expect(savedBox).toBeFocused();
  await expect(savedBox).toContainText('You can now create an invite code for Dani.');

  // The first one still counts as having an email, also for the words of the next change.
  await expect(row('Halimbawa').locator('.bk-noemail')).toHaveCount(0);
  await expect(row('Halimbawa').getByRole('button', { name: /^Create an invite code/ })).toBeVisible();
  await change('Halimbawa', /^Edit email/, `three.${mark}@example.invalid`);
  await expect(savedBox).toBeFocused();
  await expect(savedBox).toContainText('An invite code made before no longer works. Create a new one.');
});

test('the calendar: record an AAC screening from its start, then correct it back to waiting and again to done', async ({ page }, info) => {
  const problems = watchConsole(page);
  const t = await staff(page);
  const f = await family(['Ben']);
  const ben = f.kids.Ben!;
  const x = sql(
    `INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, for_whom, age_group, communication_methods, uses_aac_tool, preferred_mode, home_languages)
     VALUES (:'c', :'g', :'u', 'my_child', 'child', '{pictures}', false, 'either', '{en}') RETURNING id;`,
    { c: ben, g: f.guardianId, u: f.userId },
  );
  const s = session(t, f, 'Ben', { start: ahead(2, '09:00'), code: 'aac_screening' });
  sql(`UPDATE lfh.aac_screening_request SET status = 'scheduled', screening_appointment_id = :'s' WHERE id = :'x';`, { s, x });
  const status = () => sql(`SELECT status FROM lfh.aac_screening_request WHERE id = :'x';`, { x });

  // Before the start: no Record button; Move and Cancel are there.
  const details = page.getByRole('dialog', { name: 'AAC Screening' });
  await page.goto(`/staff/calendar?view=day&date=${manilaDate(2)}`);
  await page.getByRole('button', { name: /Ben/ }).first().click();
  await expect(details.getByRole('link', { name: 'Move' })).toBeVisible();
  await expect(details.getByRole('button', { name: 'Record this session' })).toHaveCount(0);

  // It is running now: from the start time it can be recorded (ADR 0053).
  sql(`UPDATE lfh.appointment SET slot = tstzrange(now() - interval '5 minutes', now() + interval '55 minutes') WHERE id = :'s';`, { s });
  const day = sql(`SELECT ((now() - interval '5 minutes') AT TIME ZONE 'Asia/Manila')::date;`);
  await page.goto(`/staff/calendar?view=day&date=${day}`);
  await page.getByRole('button', { name: /Ben/ }).first().click();
  await expect(details.getByRole('link', { name: 'Open the screening request' })).toHaveAttribute('href', `/staff/aac/request?id=${x}`);
  await expect(details.getByRole('link', { name: 'Open Ben’s page' })).toHaveAttribute('href', `/staff/clients/client?id=${ben}`);
  await shootDialog(page, info, '70-session-details-aac', true);
  await details.getByRole('button', { name: 'Record this session' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record a session' });
  await yes(page).check();
  await expect(dialog).toContainText('Marking it attended completes the screening. AAC Intervention can then be booked for Ben. No result is recorded. NEEDS SLP APPROVAL');
  await shootDialog(page, info, '71-record-aac');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const box = saved(page, 'Saved: Ben attended');
  await expect(box).toBeFocused();
  await expect(box).toContainText('The screening is done. AAC Intervention can now be booked, and you book the first session.');
  expect(status()).toBe('completed');
  await shoot(page, info, '72-calendar-saved-aac');

  // Recorded: no Move, no Cancel, here and on their own pages.
  await page.getByRole('button', { name: /Ben/ }).first().click();
  await expect(details.getByRole('button', { name: 'Change this record' })).toBeVisible();
  await expect(details.getByRole('link', { name: /^(Move|Cancel session)$/ })).toHaveCount(0);
  await shootDialog(page, info, '73-session-details-recorded', true);
  await page.goto(`/staff/cancel?id=${s}`);
  await expect(page.getByText('It is already recorded. If the record is wrong, change the record.')).toBeVisible();

  // The client's page: the AAC card only, then the corrections (CH-54, CH-55).
  await open(page, f, 'Ben');
  await expect(card(page, 'AAC')).toContainText(/Screening done.*AAC Intervention can be booked\. You book the first session\./s);
  await expect(page.getByRole('heading', { name: 'What the family can book' })).toHaveCount(0);
  await shoot(page, info, '74-aac-client');
  const change = page.getByRole('dialog', { name: 'Change this record' });
  await page.getByRole('button', { name: /^Change Ben H\./ }).click();
  await no(page).check();
  await expect(change).toContainText('Ben’s screening request goes back to Waiting in AAC screening, so you can book a new time.');
  await shootDialog(page, info, '75-change-aac');
  await change.getByRole('button', { name: 'Save the change' }).click();
  await expect(saved(page, 'Changed: Ben didn’t attend')).toBeFocused();
  expect(status()).toBe('under_review');
  await expect(card(page, 'AAC')).toContainText('Didn’t go ahead, book again');
  await page.getByRole('button', { name: /^Change Ben H\./ }).click();
  await yes(page).check();
  await expect(change).toContainText('Ben’s screening request moves to Done.');
  await expect(change).not.toContainText('already booked stays');
  await shootDialog(page, info, '76-change-aac-back');
  await change.getByRole('button', { name: 'Save the change' }).click();
  await expect(saved(page, 'Changed: Ben attended')).toBeFocused();
  expect(status()).toBe('completed');
  expect(problems).toEqual([]);
});

test('case 5: a therapist sees their own client without contact details or choices, and no one else’s', async ({ page }, info) => {
  const t = await staff(page, 'therapist');
  const other = await createTherapist('therapist', 'Therapist O. (synthetic)');
  const f = await family(['Kim', 'Sol', 'Ben']);
  const s = session(t, f, 'Kim', { start: hoursAgo(3), code: 'initial_assessment' });
  session(other, f, 'Sol', { start: hoursAgo(3), code: 'initial_assessment' });
  await open(page, f, 'Kim');
  await expect(card(page, 'What the family can book')).toContainText('the clinic office can choose what Kim’s family can book.'); // CH-88
  await page.getByRole('button', { name: /^Record Kim H\./ }).click();
  await yes(page).check();
  await expect(page.getByRole('dialog')).toContainText('The clinic office can then choose what Kim’s family can book.'); // CH-81
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(saved(page, 'Saved: Kim attended')).toBeFocused();
  expect(seatOf(s)).toBe('attended/-');
  await expect(page.getByRole('button', { name: /Choose|Show phone|Edit email|invite code/ })).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(f.email);
  await shoot(page, info, '80-therapist-client');

  // CH-82, CH-83: a correction names the clinic office for what a therapist can't do.
  allow(f.kids.Kim!);
  session(t, f, 'Kim', { start: ahead(5, '09:00'), paid: true });
  await page.getByRole('button', { name: /^Change Kim H\./ }).click();
  await no(page).check();
  const change = page.getByRole('dialog', { name: 'Change this record' });
  await expect(change).toContainText('can’t be booked until one is attended, unless the clinic office makes an exception.');
  await expect(change).toContainText('Cancel it, or ask the clinic office to book it again with an exception.');
  await expect(change).not.toContainText(/you make an exception/);
  await expect(change).toContainText('Sessions with other therapists are not listed here.');
  await shootDialog(page, info, '82-therapist-change-assessment');
  await shootDialog(page, info, '83-therapist-change-assessment-end', true);

  // CH-87: after an AAC screening the clinic office books the first session, here and on the card.
  session(t, f, 'Ben', { start: hoursAgo(6), code: 'aac_screening' });
  await open(page, f, 'Ben');
  await page.getByRole('button', { name: /^Record Ben H\./ }).click();
  await yes(page).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(saved(page, 'Saved: Ben attended')).toContainText('AAC Intervention can now be booked. The clinic office books the first session.');
  await expect(saved(page, 'Saved: Ben attended').getByRole('link', { name: /Book a session/ })).toHaveCount(0);
  await expect(card(page, 'AAC')).toContainText('AAC Intervention can be booked. The clinic office books the first session.');
  await expect(page.locator('main')).not.toContainText(/you book the first session/i);
  await shoot(page, info, '84-therapist-aac-saved');
  await page.goto(`/staff/clients/client?id=${f.kids.Sol}`);
  await expect(page.locator('h1')).toHaveText('Client not found');
});
