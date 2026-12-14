import { type Page, type TestInfo, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { PASSWORD, createParent, ownClientIp, sql } from './account-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';
import { type TherapistAccount, addTimeOff, createTherapist, setUsualHours } from './schedule-kit';

// The parent booking screens in the browser (design/parent-booking/spec.md S1-S6; build step (c) of ADR 0046),
// and the parent's payment states on the appointment page (design/payment-proof option A;
// design/staff-proof-upload/spec.md PP-01 to PP-08b; ADR 0047), end to end against the test database:
// S1 with every state, S2 with consent and face-to-face, a real "just taken" (the therapist's time goes before
// the parent presses Book), S3, S4 with the upload, the PP-08 count that includes a staff upload, the reject
// reason of a portal upload, the staff-added "checking" state, the limit, confirmed, past the cut-off, S5 and S6.
// Synthetic families, a synthetic therapist and a synthetic picture only (SKILL.md §1.3, §12.12). Screenshots go
// to qa/dev-screens/parent-booking (§15.12).

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/parent-booking', import.meta.url));

test.beforeEach(async ({ context }) => {
  await ownClientIp(context);
});

// ---- a synthetic "success screen" picture (grey bars, no text) ----

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

function receiptPng(): Buffer {
  const w = 200;
  const h = 360;
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y += 1) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x += 1) {
      const bar = y % 50 > 32 && y % 50 < 40 && x > 24 && x < 176 && y > 60;
      row.set(y < 36 ? [0x26, 0x3a, 0x4f] : bar ? [0xb8, 0xc4, 0xc9] : [0xee, 0xf1, 0xf2], 1 + x * 3);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const PICTURE = { name: 'synthetic-receipt.png', mimeType: 'image/png', buffer: receiptPng() };

// ---- synthetic data, written on the owner login as an admin tool would ----

const letters = (n: number) => String(n).replace(/\d/g, (d) => 'klmnopqrst'[Number(d)]!);
let typeNo = 0;
/** A paid single-client service the parent books (parent_self_book, requires_payment), made before the therapist who delivers it. */
function makePaidType(opts: { cancelWindow?: string } = {}): { id: string; name: string } {
  typeNo += 1;
  const name = `Practice Session ${letters(typeNo)}${letters(Math.floor(Math.random() * 1e6))} (synthetic)`;
  const id = sql(
    `INSERT INTO lfh.booking_type (code, name, online_allowed, face_to_face_allowed, duration_online_min, duration_face_to_face_min, min_clients,
       max_clients, distinct_families_required, booking_mode, requires_eligibility, min_lead_time, max_advance, cancel_window,
       requires_payment, slot_step_min, rules_approved_by_user_id, rules_approved_at)
     SELECT :'code', :'name', true, true, 60, 60, 1, 1, false, 'parent_self_book', false, interval '24 hours', interval '28 days',
            :'cw'::interval, true, 60, a.id, now()
     FROM lfh.app_user a WHERE a.email = 'admin.1@example.invalid' RETURNING id;`,
    { code: `pb_${randomUUID().slice(0, 8)}_${typeNo}`, name, cw: opts.cancelWindow ?? '24 hours' },
  );
  return { id, name };
}

/** A therapist who delivers only the given types (so the free times are this test's own). */
async function therapistFor(typeIds: string[]): Promise<TherapistAccount> {
  const t = await createTherapist('therapist', 'Therapist P. (synthetic)');
  sql(`UPDATE lfh.therapist_booking_type SET is_active = (booking_type_id = ANY (string_to_array(:'types', ',')::uuid[])) WHERE therapist_id = :'t';`, {
    t: t.therapistId,
    types: typeIds.join(','),
  });
  setUsualHours(t);
  return t;
}

let familyNo = 0;
/** A parent account linked to a family with the given children (confirmed links). */
async function family(children: string[]): Promise<{ email: string; userId: string; guardianId: string; kids: Record<string, string> }> {
  familyNo += 1;
  const parent = await createParent();
  const surname = `Halimbawa${letters(familyNo)}${letters(Math.floor(Math.random() * 1e6))}`;
  const guardianId = sql(
    `INSERT INTO lfh.guardian (user_id, full_name, mobile_phone, created_by_user_id)
     SELECT :'u', :'n', '+15550119876', a.id FROM lfh.app_user a WHERE a.email = 'coordinator@example.invalid' RETURNING id;`,
    { u: parent.id, n: `Ana ${surname}` },
  );
  const kids: Record<string, string> = {};
  for (const first of children) {
    kids[first] = sql(
      `WITH co AS (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid'),
            c AS (INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
                  SELECT :'child', :'surname', ((now() AT TIME ZONE 'Asia/Manila')::date - interval '4 years 1 month')::date, co.id FROM co RETURNING id),
            l AS (INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
                  SELECT :'g', c.id, 'mother', 'confirmed', co.id, co.id, now() FROM c, co RETURNING client_id)
       SELECT client_id FROM l;`,
      { child: first, surname, g: guardianId },
    );
  }
  return { email: parent.email, userId: parent.id, guardianId, kids };
}

function giveConsent(clientId: string, guardianId: string, typeId: string): void {
  sql(
    `INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
     SELECT :'c', :'t', :'g', s.current_consent_version, 'recorded_by_staff', a.id
     FROM lfh.clinic_setting s, lfh.app_user a WHERE a.email = 'coordinator@example.invalid';`,
    { c: clientId, t: typeId, g: guardianId },
  );
}

/** A seat written as the coordinator would book it (waits for payment), at the first free hour of a day `days` ahead. */
function seatFor(t: TherapistAccount, typeId: string, clientId: string, guardianId: string, date: string, time: string): { seatId: string; appointmentId: string } {
  const out = sql(
    `WITH co AS (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid'),
          tc AS (SELECT id FROM lfh.telepractice_consent WHERE client_id = :'c' AND booking_type_id = :'type' AND withdrawn_at IS NULL LIMIT 1),
          a AS (INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
                SELECT :'type', :'t'::uuid, 'online', tstzrange(:'start'::timestamptz, :'start'::timestamptz + interval '60 minutes'), co.id FROM co RETURNING id),
          p AS (INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                SELECT a.id, :'c', :'g', co.id, tc.id FROM a, co, tc RETURNING id)
     SELECT p.id || ' ' || a.id FROM p, a;`,
    { type: typeId, t: t.therapistId, c: clientId, g: guardianId, start: `${date}T${time}:00+08:00` },
  );
  const [seatId, appointmentId] = out.split(' ');
  return { seatId: seatId!, appointmentId: appointmentId! };
}

function coordinatorId(): string {
  return sql(`SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid';`);
}

/** A screenshot staff added from a message (source = staff, set by the database from the uploader's role). */
function staffProof(seatId: string): string {
  return sql(
    `WITH p AS (INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method, reference_no) VALUES (:'s', :'u', 'bank_transfer', 'SYN STAFF 77') RETURNING id),
          i AS (INSERT INTO lfh.payment_proof (payment_id, content_type, image) SELECT p.id, 'image/png', decode(:'img', 'base64') FROM p RETURNING payment_id)
     SELECT payment_id FROM i;`,
    { s: seatId, u: coordinatorId(), img: PICTURE.buffer.toString('base64') },
  );
}

function latestPayment(seatId: string): string {
  return sql(`SELECT id FROM lfh.payment WHERE participant_id = :'s' ORDER BY created_at DESC, id DESC LIMIT 1;`, { s: seatId });
}

function review(paymentId: string, to: 'rejected' | 'approved', reason = 'amount_mismatch'): void {
  sql(
    `UPDATE lfh.payment SET status = :'to'::lfh.payment_status, reject_reason = CASE WHEN :'to' = 'rejected' THEN :'r'::lfh.payment_reject_reason END,
            reviewed_by_user_id = :'u', reviewed_at = now() WHERE id = :'p';`,
    { p: paymentId, to, r: reason, u: coordinatorId() },
  );
}

function payments(seatId: string): string {
  return sql(
    `SELECT coalesce(string_agg(source::text || '/' || status::text, ',' ORDER BY created_at, id), 'none') FROM lfh.payment WHERE participant_id = :'s';`,
    { s: seatId },
  );
}

function seatStatus(seatId: string): string {
  return sql(`SELECT status::text FROM lfh.appointment_participant WHERE id = :'s';`, { s: seatId });
}

function ownSeat(appointmentId: string): string {
  return sql(`SELECT id FROM lfh.appointment_participant WHERE appointment_id = :'a';`, { a: appointmentId });
}

/** YYYY-MM-DD in clinic time, the first weekday at least `days` ahead. */
function weekdayAhead(days: number): string {
  for (let d = days; ; d += 1) {
    const ymd = new Date(Date.now() + 8 * 3_600_000 + d * 86_400_000).toISOString().slice(0, 10);
    const dow = new Date(`${ymd}T00:00:00Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return ymd;
  }
}

// ---- shared checks ----

async function noSidewaysScroll(page: Page, label: string): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${label}: page scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
}

/** Every visible button, link-button, time, chip and form control in main is at least 44 × 44 px (SKILL.md §13.4). */
async function expectTargets(page: Page): Promise<void> {
  const small = await page.evaluate(() => {
    const out: string[] = [];
    const root = document.querySelector('main');
    if (!root) return ['no main'];
    for (const el of root.querySelectorAll<HTMLElement>(
      'button, a.btn, a.link-btn, a.pb-inline, a.pb-change, .pb-slot label, .pb-chip label, .radio label, input:not([type=checkbox]):not([type=radio]):not([type=file]), .pp-drop, label.btn',
    )) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      if (el.closest('.flag')) continue;
      if (r.height < 44 || r.width < 44) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, 'targets under 44 x 44 px').toEqual([]);
}

/** The focused element, or the label that shows its focus (time, chip, radio), has a visible ring. */
async function expectVisibleFocus(page: Page): Promise<void> {
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return 'none';
    const host = el.matches('.pb-slot input, .pb-chip input, .radio input') ? el.nextElementSibling! : el;
    const s = getComputedStyle(el);
    const hs = getComputedStyle(host);
    return hs.outlineStyle !== 'none' ? hs.outlineStyle : s.outlineStyle !== 'none' ? s.outlineStyle : s.boxShadow;
  });
  expect(ring, 'focus ring').not.toBe('none');
}

async function checkScreen(page: Page, info: TestInfo, name: string): Promise<void> {
  await noSidewaysScroll(page, name);
  await expectTargets(page);
  await expectNoAxeViolations(page);
  await shot(page, info, name, true, SHOTS);
}

async function signInParent(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/portal');
}

/** The time buttons on S1/S5. */
const times = (page: Page) => page.locator('.pb-slot input');

/** S1's service: a radio when the child can book more than one service, else the one service in words. */
async function chooseService(page: Page, name: string): Promise<void> {
  const radio = page.getByRole('radio', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) });
  await expect(radio.or(page.getByText(`${name}, 1 hour.`))).toBeVisible();
  if ((await radio.count()) > 0) await radio.check();
}

test.describe('Parent booking S1-S3 (design/parent-booking)', () => {
  test('S1 states, S2 with consent, a real "just taken", S3 waiting for payment; S2 face-to-face', async ({ page }, info) => {
    test.setTimeout(240_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala', 'Migo']);
    giveConsent(fam.kids.Migo!, fam.guardianId, paid.id); // Tala has none: S2 asks for it
    await signInParent(page, fam.email);

    // Portal home: no appointments yet, Book a session (spec-option-b §4, empty).
    await expect(page.getByRole('heading', { name: 'No appointments yet' })).toBeVisible();
    await checkScreen(page, info, 'home-01-no-appointments');

    // S1, two children: nothing chosen yet.
    await page.locator('main').getByRole('link', { name: 'Book a session' }).first().click();
    await page.waitForURL('**/portal/book');
    await expect(page).toHaveTitle('Book a session | Love Faith Hope');
    await expect(page.getByRole('radio', { name: /^Tala / })).not.toBeChecked();
    await expect(page.getByText('Choose who the session is for to see what you can book.')).toBeVisible();
    await checkScreen(page, info, 's1-01-no-child-chosen');

    // Continue with nothing chosen: the first missing group's error, focus on its legend.
    await page.getByRole('button', { name: 'Continue with the time you chose' }).click();
    await expect(page.getByText('Choose who the session is for.')).toBeVisible();
    await expect(page.locator('#pb-child')).toBeFocused();

    // Choose by keyboard: the child chips are one radio group.
    await page.getByRole('radio', { name: /^Tala / }).focus();
    await page.keyboard.press('Space');
    await expectVisibleFocus(page);
    await expect(page.getByRole('radio', { name: /^Tala / })).toBeChecked();
    await chooseService(page, paid.name);
    await page.getByRole('radio', { name: 'Online by Zoom' }).check();
    await expect(times(page).first()).toBeVisible();
    await expect(page.getByText('Each session is 1 hour. Times are Philippine time.')).toBeVisible();
    await expect(page.getByText('You can book from 24 hours ahead, up to 28 days ahead.')).toBeVisible();
    await checkScreen(page, info, 's1-02-times-loaded');

    // Loading, no times and a load error, by holding or answering the free-times request in the browser.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/api/v1/portal/booking/slots**', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByRole('radio', { name: 'Face-to-face in Binondo' }).check();
    await expect(page.locator('.pb-skel')).toBeVisible();
    await shot(page, info, 's1-03-loading', true, SHOTS);
    release();
    await expect(times(page).first()).toBeVisible();
    await page.unroute('**/api/v1/portal/booking/slots**');

    await page.route('**/api/v1/portal/booking/slots**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"slots":[]}' }));
    await page.getByRole('radio', { name: 'Online by Zoom' }).check();
    await expect(page.getByText('No free times in the next 28 days')).toBeVisible();
    await expect(page.getByText('NEEDS CLINIC APPROVAL: window value and Taglish line')).toBeVisible();
    await checkScreen(page, info, 's1-04-no-times');
    await page.unroute('**/api/v1/portal/booking/slots**');

    await page.route('**/api/v1/portal/booking/slots**', (route) => route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' }));
    await page.getByRole('radio', { name: 'Face-to-face in Binondo' }).check();
    const loadErr = page.getByRole('alert').filter({ hasText: 'We couldn’t load the free times' });
    await expect(loadErr).toBeFocused();
    await checkScreen(page, info, 's1-05-times-error');
    await page.unroute('**/api/v1/portal/booking/slots**');
    await loadErr.getByRole('button', { name: 'Try again' }).click();
    await expect(times(page).first()).toBeVisible();

    // Online, the first free time, Continue.
    await page.getByRole('radio', { name: 'Online by Zoom' }).check();
    await expect(times(page).first()).toBeVisible();
    await times(page).first().focus();
    await page.keyboard.press('Space');
    await expectVisibleFocus(page);
    const chosenId = (await page.locator('.pb-slot input:checked').getAttribute('id'))!;
    await page.getByRole('button', { name: 'Continue with the time you chose' }).click();
    await page.waitForURL('**/portal/book/check');

    // S2 online without consent on file: the text, the box, and the "tick the box" error with focus.
    await expect(page).toHaveTitle('Check and book | Love Faith Hope');
    await expect(page.getByRole('heading', { name: 'Consent for online sessions' })).toBeVisible();
    await expect(page.getByText('NEEDS SLP APPROVAL: consent text (booking rules §6, Q23)')).toBeVisible();
    await expect(page.getByText(/NEEDS CLINIC APPROVAL: fee amount/)).toBeVisible();
    await page.getByRole('button', { name: 'Book this time' }).click();
    await expect(page.locator('#pb-consent')).toBeFocused();
    await expect(page.getByText('Tick the box to agree to online sessions.')).toBeVisible();
    await checkScreen(page, info, 's2-01-online-consent');
    await page.locator('#pb-consent').check();

    // Just taken, for real: the therapist's hour goes (time off) before the parent presses Book.
    // The chosen time, from its radio's ID (pb-slots-YYYYMMDDHHMM, clinic time).
    // Nothing of the answers is kept on the device (SKILL.md §9.9): only memory.
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    const digits = chosenId.replace(/^pb-slots-/, '');
    const firstStart = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}T${digits.slice(8, 10)}:${digits.slice(10, 12)}:00`;
    addTimeOff(t, `${firstStart}+08:00`, `${firstStart.slice(0, 11)}23:00:00+08:00`, 'other');
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book');
    const taken = page.getByRole('alert').filter({ hasText: 'Just taken, please choose another time' });
    await expect(taken).toBeVisible();
    await expect(taken).toContainText('Nothing was booked for you, and your other answers are kept.');
    await expect(page.getByRole('radio', { name: /^Tala / })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Online by Zoom' })).toBeChecked();
    await expect(times(page).first()).toBeVisible();
    await expect(page.locator('.pb-slot input:checked')).toHaveCount(0);
    await checkScreen(page, info, 's1-06-just-taken');

    // Another time, book it: S3 waiting for payment.
    await times(page).first().check();
    await page.getByRole('button', { name: 'Continue with the time you chose' }).click();
    await page.waitForURL('**/portal/book/check');
    await page.locator('#pb-consent').check();
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book/done');
    await expect(page).toHaveTitle('Booked | Love Faith Hope');
    const done = page.getByRole('status').filter({ hasText: 'Booked. Now waiting for payment.' });
    await expect(done).toBeFocused();
    await expect(done).toContainText('We emailed you the details.');
    await expect(page.getByText('Send payment proof (to do now)')).toBeAttached();
    await expect(page.locator('main')).not.toContainText(/zoom\.us|https:\/\/[^ ]*meet/i);
    await checkScreen(page, info, 's3-01-waiting-for-payment');
    const bookedId = sql(
      `SELECT p.appointment_id FROM lfh.appointment_participant p WHERE p.client_id = :'c' AND p.status <> 'cancelled' ORDER BY p.created_at DESC LIMIT 1;`,
      { c: fam.kids.Tala! },
    );
    expect(seatStatus(ownSeat(bookedId))).toBe('pending');

    // S2 face-to-face for the other child: no consent block, the clinic address on S3's side is not needed here.
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await page.getByRole('radio', { name: /^Migo / }).check();
    await chooseService(page, paid.name);
    await page.getByRole('radio', { name: 'Face-to-face in Binondo' }).check();
    await times(page).first().check();
    await page.getByRole('button', { name: 'Continue with the time you chose' }).click();
    await page.waitForURL('**/portal/book/check');
    await expect(page.getByRole('heading', { name: 'Consent for online sessions' })).toHaveCount(0);
    await expect(page.locator('.pb-sum')).toContainText('Face-to-face in Binondo');
    await checkScreen(page, info, 's2-02-face-to-face');

    expect(problems.filter((p) => !p.includes('status of 409') && !p.includes('status of 503')), 'console errors').toEqual([]);
  });
});

test.describe('Parent appointment S4-S6 and the payment states (PP-01 to PP-08b)', () => {
  test('S4 upload, reject reason, staff-added checking, PP-08 count with a staff upload, the limit; S5 move; S6 cancel', async ({ page }, info) => {
    test.setTimeout(240_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    const tala = fam.kids.Tala!;
    giveConsent(tala, fam.guardianId, paid.id);
    const a = seatFor(t, paid.id, tala, fam.guardianId, weekdayAhead(5), '10:00');
    const b = seatFor(t, paid.id, tala, fam.guardianId, weekdayAhead(9), '14:00');
    await signInParent(page, fam.email);

    // Home: the upcoming list links to S4.
    await expect(page.getByRole('heading', { name: 'Your appointments' })).toBeVisible();
    await expect(page.locator('.pb-list li')).toHaveCount(2);
    await checkScreen(page, info, 'home-02-upcoming');
    await page.locator('.pb-list li').first().getByRole('link', { name: 'See this appointment' }).click();
    await page.waitForURL(`**/portal/appointment?id=${a.appointmentId}`);

    // S4, can change, waiting for payment, no screenshot yet.
    await expect(page).toHaveTitle('Appointment | Love Faith Hope');
    await expect(page.getByRole('heading', { name: 'Waiting for payment' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Move this session' })).toBeVisible();
    await expect(page.getByText(/You can move or cancel here until .* \(24 hours before\)/)).toBeVisible();
    await expect(page.getByText(/more screenshot/)).toHaveCount(0);
    await checkScreen(page, info, 's4-01-can-change-waiting-for-payment');

    // The upload form (option A): method, picture, reference; nothing is sent until Send proof.
    await page.getByRole('button', { name: 'Upload payment proof' }).click();
    await expect(page.locator('#pp-m-gcash')).toBeFocused();
    await page.getByRole('button', { name: 'Send proof' }).click();
    await expect(page.locator('.err-summary')).toBeFocused();
    await page.locator('#pp-m-gcash').check();
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await expect(page.getByText(/^PNG picture, \d+ KB$/)).toBeVisible();
    await expect(page.locator('main')).not.toContainText('synthetic-receipt');
    await page.getByLabel('Reference number (optional)').fill('SYN 0000 1234');
    await checkScreen(page, info, 's4-02-upload-form-filled');
    await page.getByRole('button', { name: 'Send proof' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'We received your proof, we’ll confirm soon.' })).toBeFocused();
    await expect(page.locator('.chip-status').filter({ hasText: 'Checking your proof' })).toBeVisible();
    expect(payments(a.seatId)).toBe('portal/submitted');
    expect(seatStatus(a.seatId)).toBe('pending');
    await checkScreen(page, info, 's4-03-proof-sent');

    // The clinic rejects the parent's upload with a reason: the reason's words come back, 2 more (PP-08).
    review(latestPayment(a.seatId), 'rejected', 'amount_mismatch');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'New screenshot needed' })).toBeVisible();
    await expect(page.getByText('Why the clinic couldn’t accept it')).toBeVisible();
    await expect(page.getByText('You can send 2 more screenshots for this booking.')).toBeVisible();
    await checkScreen(page, info, 's4-04-rejected-with-reason');

    // A screenshot staff added from Messenger (PP-01 to PP-05): checking, no upload form, no image or method.
    staffProof(a.seatId);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.chip-status').filter({ hasText: 'Checking your payment' })).toBeVisible();
    await expect(page.getByText('The clinic received your payment screenshot and is checking it.')).toBeVisible();
    await expect(page.getByText('Payment received (done)')).toBeAttached();
    await expect(page.getByRole('button', { name: 'Upload payment proof' })).toHaveCount(0);
    await expect(page.locator('main img')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/SYN STAFF|Bank transfer|Coordinator/);
    await checkScreen(page, info, 's4-05-staff-added-checking');

    // Staff reject their own upload (PP-07): back to waiting for payment, no reason, and the count includes it (PP-08).
    review(latestPayment(a.seatId), 'rejected', 'unclear');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Waiting for payment' })).toBeVisible();
    await expect(page.getByText('Why the clinic couldn’t accept it')).toHaveCount(0);
    await expect(page.getByText('You can send 1 more screenshot for this booking.')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/you sent|you have sent|you used/i);
    await checkScreen(page, info, 's4-06-staff-rejected-count');

    // The third screenshot, from the parent, rejected with a reason: the limit (PP-08b) with the latest reason.
    await page.getByRole('button', { name: 'Upload payment proof' }).click();
    await page.locator('#pp-m-bank').check();
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await page.getByRole('button', { name: 'Send proof' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'We received your proof' })).toBeVisible();
    review(latestPayment(a.seatId), 'rejected', 'amount_mismatch');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'This booking has 3 screenshots' })).toBeVisible();
    await expect(page.getByText('Latest reason from the clinic')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upload payment proof' })).toHaveCount(0);
    expect(payments(a.seatId)).toBe('portal/rejected,staff/rejected,portal/rejected');
    await checkScreen(page, info, 's4-07-limit-three-screenshots');

    // Confirmed after staff approve a staff-added screenshot (PP-06).
    const p = staffProof(b.seatId);
    review(p, 'approved');
    sql(`UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = :'s';`, { s: b.seatId });
    await page.goto(`/portal/appointment?id=${b.appointmentId}`, { waitUntil: 'networkidle' });
    await expect(page.getByText('The clinic checked your payment. Your booking is confirmed.')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/zoom\.us/i);
    await checkScreen(page, info, 's4-08-confirmed');

    // S5: move the confirmed one; it stays confirmed; S4 says where it went.
    await page.getByRole('link', { name: 'Move this session' }).click();
    await page.waitForURL(`**/portal/appointment/move?id=${b.appointmentId}`);
    await expect(page).toHaveTitle('Move a session | Love Faith Hope');
    await expect(times(page).first()).toBeVisible();
    await expect(page.getByText(/The booking keeps its status: it stays confirmed\./)).toBeVisible();
    await page.getByRole('button', { name: 'Move to the time you choose' }).click();
    await expect(page.getByText('Choose a time.')).toBeVisible();
    await times(page).nth(1).check();
    await checkScreen(page, info, 's5-01-move-time-chosen');
    await page.getByRole('button', { name: /^Move to / }).click();
    await page.waitForURL(`**/portal/appointment?id=${b.appointmentId}`);
    await expect(page.getByRole('status').filter({ hasText: /^Moved to / })).toBeFocused();
    expect(seatStatus(b.seatId)).toBe('confirmed');
    await checkScreen(page, info, 's4-09-moved');

    // S6: cancel it; the cancelled state.
    await page.getByRole('link', { name: 'Cancel this session' }).click();
    await page.waitForURL(`**/portal/appointment/cancel?id=${b.appointmentId}`);
    await expect(page).toHaveTitle('Cancel a session | Love Faith Hope');
    await expect(page.getByText('Already paid?')).toBeVisible();
    await checkScreen(page, info, 's6-01-cancel');
    await page.getByRole('button', { name: 'Cancel this session' }).click();
    await expect(page.getByRole('heading', { name: 'Session cancelled' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /^Cancelled: / })).toBeFocused();
    await expect(page).toHaveTitle('Session cancelled | Love Faith Hope');
    expect(seatStatus(b.seatId)).toBe('cancelled');
    await checkScreen(page, info, 's6-02-cancelled');

    // Another family's appointment by ID looks like "not found" (case 1).
    const other = await family(['Lia']);
    giveConsent(other.kids.Lia!, other.guardianId, paid.id);
    const theirs = seatFor(t, paid.id, other.kids.Lia!, other.guardianId, weekdayAhead(12), '10:00');
    await page.goto(`/portal/appointment?id=${theirs.appointmentId}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'We couldn’t find this appointment' })).toBeVisible();
    await expect(page.locator('main')).not.toContainText('Lia');

    expect(problems.filter((x) => !x.includes('status of 404')), 'console errors').toEqual([]);
  });

  test('a refused upload says nothing was saved and shows the seat as it is: proof_limit and session_cancelled reached in a race (M1)', async ({ page }, info) => {
    test.setTimeout(120_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const full = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(5), '10:00');
    const gone = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(8), '10:00');
    for (let i = 0; i < 2; i += 1) review(staffProof(full.seatId), 'rejected', 'unclear');
    await signInParent(page, fam.email);

    // proof_limit: the page offers 1 more; the clinic adds and rejects a third before the parent presses Send.
    await page.goto(`/portal/appointment?id=${full.appointmentId}`, { waitUntil: 'networkidle' });
    await expect(page.getByText('You can send 1 more screenshot for this booking.')).toBeVisible();
    await page.getByRole('button', { name: 'Upload payment proof' }).click();
    await page.locator('#pp-m-gcash').check();
    await page.locator('#pp-file').setInputFiles(PICTURE);
    review(staffProof(full.seatId), 'rejected', 'unclear');
    await page.getByRole('button', { name: 'Send proof' }).click();
    const limit = page.getByRole('alert').filter({ hasText: 'Your screenshot wasn’t sent' });
    await expect(limit).toBeFocused();
    await expect(limit).toContainText('This booking already has 3 screenshots, the most one booking can take. Nothing was added.');
    await expect(page.getByRole('heading', { name: 'This booking has 3 screenshots' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upload payment proof' })).toHaveCount(0);
    await expect(page.getByText('We received your proof')).toHaveCount(0);
    expect(payments(full.seatId)).toBe('staff/rejected,staff/rejected,staff/rejected');
    await checkScreen(page, info, 's4-11-refused-proof-limit');

    // session_cancelled: the clinic cancels the session while the form is open.
    await page.goto(`/portal/appointment?id=${gone.appointmentId}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Upload payment proof' }).click();
    await page.locator('#pp-m-bank').check();
    await page.locator('#pp-file').setInputFiles(PICTURE);
    sql(`UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE id = :'s';`, { s: gone.seatId });
    sql(`UPDATE lfh.appointment SET status = 'cancelled' WHERE id = :'a' AND status <> 'cancelled';`, { a: gone.appointmentId });
    await page.getByRole('button', { name: 'Send proof' }).click();
    const cancelled = page.getByRole('alert').filter({ hasText: 'Your screenshot wasn’t sent' });
    await expect(cancelled).toBeFocused();
    await expect(cancelled).toContainText('This session was cancelled, so the screenshot wasn’t added. Nothing was saved.');
    await expect(page.locator('.chip-status').filter({ hasText: 'Cancelled' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upload payment proof' })).toHaveCount(0);
    await expect(page.getByText('We received your proof')).toHaveCount(0);
    expect(payments(gone.seatId)).toBe('none');
    await checkScreen(page, info, 's4-12-refused-session-cancelled');
    expect(problems.filter((x) => !x.includes('status of 409')), 'console errors').toEqual([]);
  });

  test('Idempotency-Key on the upload: a new key when an answer changes, the same key on a retry (M2; SKILL.md §11.5)', async ({ page }) => {
    test.setTimeout(120_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(5), '11:00');
    await signInParent(page, fam.email);
    await page.goto(`/portal/appointment?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Upload payment proof' }).click();
    await page.locator('#pp-m-gcash').check();
    await page.locator('#pp-file').setInputFiles(PICTURE);

    // The first two sends lose their connection; the third goes through.
    const keys: string[] = [];
    await page.route('**/api/v1/portal/seats/*/payment-proofs', async (route) => {
      keys.push(route.request().headers()['idempotency-key'] ?? '');
      if (keys.length <= 2) await route.abort();
      else await route.continue();
    });
    await page.getByRole('button', { name: 'Send proof' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'The connection dropped while sending' })).toBeFocused();
    await page.getByLabel('Reference number (optional)').fill('SYN 0000 5678'); // a changed answer
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => keys.length).toBe(2);
    await expect(page.getByRole('alert').filter({ hasText: 'The connection dropped while sending' })).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click(); // unchanged answers
    await expect(page.getByRole('status').filter({ hasText: 'We received your proof, we’ll confirm soon.' })).toBeFocused();
    expect(keys).toHaveLength(3);
    expect(keys[1], 'a changed reference number is a new attempt').not.toBe(keys[0]);
    expect(keys[2], 'a retry with unchanged answers keeps the key').toBe(keys[1]);
    expect(payments(s.seatId)).toBe('portal/submitted');
    expect(problems.filter((x) => !x.includes('ERR_FAILED') && !x.includes('Failed to fetch')), 'console errors').toEqual([]);
  });

  test('S4, S5 and S6 past the cut-off: too close to change it here', async ({ page }, info) => {
    test.setTimeout(120_000);
    const problems = watchConsole(page);
    const late = makePaidType({ cancelWindow: '60 days' });
    const t = await therapistFor([late.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, late.id);
    const s = seatFor(t, late.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(6), '10:00');
    await signInParent(page, fam.email);

    await page.goto(`/portal/appointment?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Too close to the session to change it here')).toBeVisible();
    await expect(page.getByText(/less than 60 days before the session/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Move this session' })).toHaveCount(0);
    await checkScreen(page, info, 's4-10-past-cut-off');

    await page.goto(`/portal/appointment/move?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Too close to the session to change it here')).toBeVisible();
    await expect(page.locator('.pb-slot')).toHaveCount(0);
    await page.goto(`/portal/appointment/cancel?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Too close to the session to change it here')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel this session' })).toHaveCount(0);
    expect(seatStatus(s.seatId)).toBe('pending');
    expect(problems, 'console errors').toEqual([]);
  });
});
