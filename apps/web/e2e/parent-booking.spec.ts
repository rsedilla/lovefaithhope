import { type Page, type TestInfo, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { PASSWORD, createParent, createStaff, ownClientIp, sql } from './account-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';
import { type TherapistAccount, addTimeOff, createTherapist, setUsualHours, signInStaff } from './schedule-kit';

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

async function checkScreen(page: Page, info: TestInfo, name: string, dir = SHOTS): Promise<void> {
  await noSidewaysScroll(page, name);
  await expectTargets(page);
  await expectNoAxeViolations(page);
  await shot(page, info, name, true, dir);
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

    // Portal home: no upcoming appointments (PB-60), Book a session (spec-option-b §4, empty).
    await expect(page.getByRole('heading', { name: 'No upcoming appointments' })).toBeVisible();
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
    await expect(page.getByText(/We don’t have a free time to show you right now\./)).toBeVisible();
    await expect(page.getByText('NEEDS CLINIC APPROVAL: wording, window value and Taglish line')).toBeVisible();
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
    await expect(taken).toContainText(/\d{1,2}:\d{2} [AP]M is no longer free, so this booking wasn’t saved\. Your other answers are kept\./);
    await expect(page.getByRole('radio', { name: /^Tala / })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Online by Zoom' })).toBeChecked();
    await expect(times(page).first()).toBeVisible();
    await expect(page.locator('.pb-slot input:checked')).toHaveCount(0);
    await checkScreen(page, info, 's1-06-just-taken');

    // Another time, book it: S3 waiting for payment.
    await times(page).first().check();
    await page.getByRole('button', { name: 'Continue with the time you chose' }).click();
    await page.waitForURL('**/portal/book/check');
    // The consent was ticked before "Just taken": it stays ticked (spec §4).
    await expect(page.locator('#pb-consent')).toBeChecked();
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book/done');
    await expect(page).toHaveTitle('Booked | Love Faith Hope');
    const done = page.getByRole('status').filter({ hasText: 'Booked. Now waiting for payment.' });
    await expect(done).toBeFocused();
    await expect(done).toContainText('We emailed you the details.');
    await expect(page.getByText('Send payment proof (to do now)')).toBeAttached();
    await expect(page.getByText('After the clinic confirms, Join on Zoom shows on the Appointments page shortly before the session.')).toBeVisible(); // JZ-50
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

    // S3 for an online session that waits for the clinic (JZ-50), and one confirmed at once (JZ-51). This service
    // needs payment, so the booking's answer is changed on its way to the page.
    for (const [state, text] of [
      ['waiting_for_clinic', /After the clinic confirms, Join on Zoom shows on the Appointments page shortly before the session\./],
      ['confirmed', /^Join on Zoom shows on the Appointments page shortly before the session\./],
    ] as const) {
      await page.goto('/portal/book', { waitUntil: 'networkidle' });
      await page.getByRole('radio', { name: /^Migo / }).check();
      await chooseService(page, paid.name);
      await page.getByRole('radio', { name: 'Online by Zoom' }).check();
      await times(page).first().check();
      await page.getByRole('button', { name: 'Continue with the time you chose' }).click();
      await page.waitForURL('**/portal/book/check');
      await page.route('**/api/v1/portal/appointments', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        const response = await route.fetch();
        const body = (await response.json()) as { seats: object[] };
        await route.fulfill({ response, json: { ...body, seats: body.seats.map((x) => ({ ...x, state })) } });
      });
      await page.getByRole('button', { name: 'Book this time' }).click();
      await page.waitForURL('**/portal/book/done');
      await expect(page.getByText(text)).toBeVisible();
      await checkScreen(page, info, `s3-02-${state}`);
      await page.unroute('**/api/v1/portal/appointments');
    }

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
    await expect(page.getByRole('status').filter({ hasText: 'Salamat po! We’ll email you when your booking is confirmed.' })).toBeFocused();
    await expect(page.locator('.chip-status').filter({ hasText: 'Checking your proof' })).toBeVisible();
    expect(payments(a.seatId)).toBe('portal/submitted');
    expect(seatStatus(a.seatId)).toBe('pending');
    await checkScreen(page, info, 's4-03-proof-sent');

    // The clinic rejects the parent's upload with a reason: the reason's words come back, 2 more (PP-08).
    review(latestPayment(a.seatId), 'rejected', 'amount_mismatch');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Please message us about your payment' })).toBeVisible();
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
    // At the limit only why it wasn't accepted, not what to send (PP-26).
    await expect(page.getByText('The amount on the screenshot doesn’t match the fee for this session.')).toBeVisible();
    await expect(page.getByText('Please message us so we can sort it out.')).toHaveCount(0);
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
    await expect(page.getByRole('status').filter({ hasText: /^Cancelled: / })).toContainText('If you already paid, please message the clinic about your payment.'); // PB-44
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
    const limit = page.getByRole('alert').filter({ hasText: 'This screenshot wasn’t added' });
    await expect(limit).toBeFocused();
    await expect(limit).toContainText('This booking already has 3 screenshots, the most one booking can take. Message us or call, and we’ll help you finish this booking.');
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
    const cancelled = page.getByRole('alert').filter({ hasText: 'This screenshot wasn’t added' });
    await expect(cancelled).toBeFocused();
    await expect(cancelled).toContainText('This session was cancelled. If you already paid or have a question, please message us.');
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
    await expect(page.getByRole('alert').filter({ hasText: 'We couldn’t tell if your screenshot arrived' })).toBeFocused();
    await page.getByLabel('Reference number (optional)').fill('SYN 0000 5678'); // a changed answer
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => keys.length).toBe(2);
    await expect(page.getByRole('alert').filter({ hasText: 'We couldn’t tell if your screenshot arrived' })).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click(); // unchanged answers
    await expect(page.getByRole('status').filter({ hasText: 'Salamat po! We’ll email you when your booking is confirmed.' })).toBeFocused();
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
    await expect(page.getByText(/Changes on the website close 60 days before the session\./)).toBeVisible();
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

// ---- follow-ups to PR #49: every refusal has a true sentence and a way on (spec §9 PB-03 to PB-63; PP-20 to PP-50) ----

const FOLLOW = fileURLToPath(new URL('../../../qa/dev-screens/parent-booking-follow-ups', import.meta.url));
const LEFT = fileURLToPath(new URL('../../../qa/dev-screens/launch-2-leftovers', import.meta.url));

type Reply = { status: number; code?: string; field?: string } | 'lost' | 'real';
/** Answers a POST from a script instead of the API, and keeps the Idempotency-Key of each send. */
async function scripted(page: Page, url: string): Promise<{ next: Reply; keys: string[] }> {
  const script: { next: Reply; keys: string[] } = { next: 'real', keys: [] };
  await page.route(url, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    script.keys.push(route.request().headers()['idempotency-key'] ?? '');
    const r = script.next;
    if (r === 'real') return route.continue();
    if (r === 'lost') return route.abort();
    return route.fulfill({
      status: r.status,
      contentType: 'application/problem+json',
      body: JSON.stringify(r.code ? { status: r.status, code: r.code, ...(r.field ? { errors: [{ field: 'image', code: r.field }] } : {}) } : {}),
    });
  });
  return script;
}

/** Console lines the scripted answers cause by themselves. */
const expectedNoise = (x: string) => /status of (400|403|404|409|413|422|429|500|503)|ERR_FAILED|Failed to fetch/.test(x);

/** The alert with this title: focused, flagged, and holding the sentence. */
async function expectAlert(page: Page, title: string, text: string | RegExp): Promise<void> {
  const box = page.getByRole('alert').filter({ hasText: title });
  await expect(box).toBeFocused();
  await expect(box).toContainText(text);
  await expect(box).toContainText('NEEDS CLINIC APPROVAL');
}

/** While a refusal box has its own main button, the form's Move or Cancel button is the outline one. */
async function expectOneMainButton(page: Page, link: string): Promise<void> {
  await expect(page.locator('main form .btn-primary')).toHaveCount(1);
  await expect(page.locator('main form .btn-primary')).toHaveText(link);
  await expect(page.locator('form button[type=submit]')).toHaveClass('btn btn-ghost');
}

async function continueWithFirstTime(page: Page): Promise<void> {
  await times(page).first().check();
  await page.getByRole('button', { name: 'Continue with the time you chose' }).click();
  await page.waitForURL('**/portal/book/check');
}
/** S1 to S2 with the first free time. */
async function toCheck(page: Page, typeName: string, mode: 'Online by Zoom' | 'Face-to-face in Binondo'): Promise<void> {
  await page.goto('/portal/book', { waitUntil: 'networkidle' });
  await chooseService(page, typeName);
  await page.getByRole('radio', { name: mode }).check();
  await continueWithFirstTime(page);
}

test.describe('Refusals and lost replies (follow-ups to PR #49)', () => {
  const BOOK = '**/api/v1/portal/appointments';

  test('S2: every definite refusal goes back to S1 and says the booking wasn’t saved, never "the connection dropped"', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    await signInParent(page, fam.email);
    const api = await scripted(page, BOOK);

    for (const code of ['first_session_by_clinic', 'payment_needed', 'appointment_full', 'contact_clinic']) {
      await toCheck(page, paid.name, 'Face-to-face in Binondo');
      api.next = { status: 409, code };
      await page.getByRole('button', { name: 'Book this time' }).click();
      await page.waitForURL('**/portal/book');
      await expectAlert(page, 'This can’t be booked here', 'This booking wasn’t saved. Choose again, or message us and we’ll help you book.');
      await expect(page.getByText(/connection dropped/i), code).toHaveCount(0);
    }
    await expect(times(page).first()).toBeVisible();
    await checkScreen(page, info, 's1-07-not-open', FOLLOW);

    // Online closed while the parent was on S2: the service also allows face-to-face.
    await toCheck(page, paid.name, 'Online by Zoom');
    await page.locator('#pb-consent').check();
    api.next = { status: 409, code: 'online_closed' };
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book');
    await expectAlert(page, 'Online booking isn’t open yet', 'This booking wasn’t saved. Choose face-to-face, or message us and we’ll help.');
    await checkScreen(page, info, 's1-08-online-closed', FOLLOW);

    // An online-only service: face-to-face is not offered, so it isn't named.
    await page.route('**/api/v1/portal/clients/*/services', async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { services: Record<string, unknown>[] };
      await route.fulfill({ response: res, json: { ...body, services: body.services.map((x) => ({ ...x, faceToFace: false, lengthFaceToFaceMinutes: null })) } });
    });
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await chooseService(page, paid.name);
    await expect(page.locator('.pb-one-mode')).toContainText('Online by Zoom');
    await continueWithFirstTime(page); // its one mode is set by the page: there is nothing to choose
    await page.locator('#pb-consent').check();
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book');
    await expectAlert(page, 'Online booking isn’t open yet', 'This booking wasn’t saved. Message us and we’ll help.');
    await expect(page.getByRole('alert').filter({ hasText: 'Online booking isn’t open yet' })).not.toContainText('face-to-face');
    await page.unroute('**/api/v1/portal/clients/*/services');

    // "Choose face-to-face" must be possible: with online closed, it is still a chip, and its times load.
    await page.route('**/api/v1/portal/clients/*/services', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...((await res.json()) as object), consent: null } });
    });
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await chooseService(page, paid.name);
    await expect(page.getByText('Online booking isn’t open yet. Choose face-to-face, or message us and we’ll help.')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Online by Zoom' })).toHaveCount(0);
    await checkScreen(page, info, 's1-10-online-closed-choose-face-to-face', FOLLOW);
    await page.getByRole('radio', { name: 'Face-to-face in Binondo' }).check();
    await continueWithFirstTime(page);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S2: consent_required asks to read the text again, with and without the consent box on the page', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    await signInParent(page, fam.email);

    await toCheck(page, paid.name, 'Online by Zoom');
    await page.locator('#pb-consent').check();
    const api = await scripted(page, BOOK);
    api.next = { status: 409, code: 'consent_required' };
    await page.getByRole('button', { name: 'Book this time' }).click();
    await expectAlert(
      page,
      'Please read the consent again',
      'We need your agreement to the current text, so this booking wasn’t saved. Go back to the free times and choose a time, then read it here.',
    );
    await expect(page.getByText('Tick the box to agree to online sessions.')).toHaveCount(0);
    await expect(page.locator('#pb-consent')).not.toBeChecked();
    await checkScreen(page, info, 's2-03-consent-again-ticked', FOLLOW);

    // The tick is not kept on the way back either.
    await page.getByRole('alert').getByRole('link', { name: 'Back to the free times' }).click();
    await page.waitForURL('**/portal/book');
    await continueWithFirstTime(page);
    await expect(page.locator('#pb-consent')).not.toBeChecked();

    // A consent on file that no longer counts: there is no box on this page, and it used to show nothing.
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    await toCheck(page, paid.name, 'Online by Zoom');
    await expect(page.locator('#pb-consent')).toHaveCount(0);
    await expect(page.locator('.pb-sum')).toContainText('We already have the consent for Tala’s online sessions.');
    await checkScreen(page, info, 's2-04-consent-on-file', FOLLOW);
    await page.getByRole('button', { name: 'Book this time' }).click();
    await expectAlert(page, 'Please read the consent again', 'this booking wasn’t saved');
    await expect(page.getByText(/We already have the consent/), 'the box says this consent doesn’t count').toHaveCount(0);
    await checkScreen(page, info, 's2-05-consent-again-no-box', FOLLOW);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S2: the consent tick stays after "Just taken", but not when the text version or the child changed', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    await therapistFor([paid.id]);
    const fam = await family(['Tala', 'Migo']);
    await signInParent(page, fam.email);
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await page.getByRole('radio', { name: /^Tala / }).check();
    await chooseService(page, paid.name);
    await page.getByRole('radio', { name: 'Online by Zoom' }).check();
    await continueWithFirstTime(page);
    await page.locator('#pb-consent').check();
    const api = await scripted(page, BOOK);
    api.next = { status: 409, code: 'slot_taken' };
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book');
    await expectAlert(page, 'Just taken, please choose another time', 'is no longer free, so this booking wasn’t saved. Your other answers are kept.');
    await continueWithFirstTime(page);
    await expect(page.locator('#pb-consent'), 'same child, service and text: still ticked').toBeChecked();
    await checkScreen(page, info, 's2-06-tick-kept-after-just-taken', FOLLOW);

    // The clinic publishes a new text while the parent picks another time: it must be read and ticked again.
    await page.route('**/api/v1/portal/clients/*/services', async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { consent: { version: string; text: string } };
      body.consent = { version: `${body.consent.version}-next`, text: `${body.consent.text} A new synthetic line.` };
      await route.fulfill({ response: res, json: body });
    });
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book');
    await continueWithFirstTime(page);
    await expect(page.getByText(/A new synthetic line\./)).toBeVisible();
    await expect(page.locator('#pb-consent'), 'a new text version is never ticked for the parent').not.toBeChecked();
    await page.unroute('**/api/v1/portal/clients/*/services');

    // Another child, also after "Just taken": the agreement names the child, so the tick never carries over.
    await page.locator('#pb-consent').check();
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book');
    await page.getByRole('radio', { name: /^Migo / }).check();
    await chooseService(page, paid.name);
    await page.getByRole('radio', { name: 'Online by Zoom' }).check();
    await continueWithFirstTime(page);
    await expect(page.getByText('I have read this and I agree to online sessions for Migo.')).toBeVisible();
    await expect(page.locator('#pb-consent')).not.toBeChecked();
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S2: the consent tick is kept only through "Just taken"; any other way back shows the box unticked', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    await signInParent(page, fam.email);
    const api = await scripted(page, BOOK);
    const box = page.locator('#pb-consent');
    const toS1 = () => page.waitForURL('**/portal/book');
    /** The menu's own link (an in-app move, so the page's memory stays), never a link in the page itself. */
    const menu = async (name: string) => {
      if (info.project.name === 'phone') await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.getByRole('navigation', { name: 'Family menu' }).getByRole('link', { name, exact: true }).click();
    };
    /** S1 from the menu, with every answer given again, to S2. */
    const bookAgain = async () => {
      await menu('Book a session');
      await toS1();
      await chooseService(page, paid.name);
      await page.getByRole('radio', { name: 'Online by Zoom' }).check();
      await continueWithFirstTime(page);
    };
    const taken = async () => {
      api.next = { status: 409, code: 'slot_taken' };
      await page.getByRole('button', { name: 'Book this time' }).click();
      await toS1();
    };
    // Proves that the moves below are in-app: a full page load would empty the memory by itself.
    await toCheck(page, paid.name, 'Online by Zoom');
    await page.evaluate(() => Object.assign(window, { samePage: true }));

    await box.check();
    await page.locator('.bk-back').click();
    await toS1();
    await continueWithFirstTime(page);
    await expect.soft(box, '"Back to the free times"').not.toBeChecked();

    await box.check();
    await page.getByRole('link', { name: 'Change day and time' }).click();
    await toS1();
    await continueWithFirstTime(page);
    await expect.soft(box, 'a "Change" link').not.toBeChecked();

    await box.check();
    await menu('Appointments');
    await page.waitForURL('**/portal');
    await bookAgain();
    await expect.soft(box, 'Appointments by the menu, then booking again').not.toBeChecked();

    await box.check();
    await menu('Appointments');
    await page.waitForURL('**/portal');
    await page.goBack();
    await page.waitForURL('**/portal/book/check');
    await expect(page.getByRole('heading', { name: 'Check and book' })).toBeVisible();
    await expect.soft(box, 'the browser’s Back button').not.toBeChecked();

    await box.check();
    api.next = { status: 409, code: 'child_already_booked' };
    await page.getByRole('button', { name: 'Book this time' }).click();
    await toS1();
    await continueWithFirstTime(page);
    await expect.soft(box, 'another refusal than "Just taken"').not.toBeChecked();

    // "Just taken" keeps it, also twice in a row.
    await box.check();
    await taken();
    await continueWithFirstTime(page);
    await expect(box, '"Just taken"').toBeChecked();
    await taken();
    await continueWithFirstTime(page);
    await expect(box, '"Just taken" again').toBeChecked();

    // After "Just taken" and a new time, leaving and coming back doesn't bring it back: with the browser's Back
    // button straight to S2, then by booking again.
    await menu('Appointments');
    await page.waitForURL('**/portal');
    await page.goBack();
    await page.waitForURL('**/portal/book/check');
    await expect(page.getByRole('heading', { name: 'Check and book' })).toBeVisible();
    await expect.soft(box, 'left S2 after "Just taken", then the Back button').not.toBeChecked();
    await box.check();
    await taken();
    await continueWithFirstTime(page);
    await expect(box).toBeChecked();
    await menu('Appointments');
    await page.waitForURL('**/portal');
    await bookAgain();
    await expect.soft(box, 'left S2 after "Just taken"').not.toBeChecked();
    await checkScreen(page, info, 's2-10-unticked-after-leaving', FOLLOW);

    // The same when the parent leaves from S1, before choosing the new time.
    await box.check();
    await taken();
    await menu('Appointments');
    await page.waitForURL('**/portal');
    await bookAgain();
    await expect.soft(box, 'left S1 after "Just taken"').not.toBeChecked();

    expect(await page.evaluate(() => 'samePage' in window), 'every move was in-app').toBe(true);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S2: lost replies say we couldn’t tell, keep the key and book once; too late; child already booked', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    await signInParent(page, fam.email);
    await toCheck(page, paid.name, 'Face-to-face in Binondo');
    const api = await scripted(page, BOOK);

    api.next = { status: 409, code: 'too_late_to_change' };
    await page.getByRole('button', { name: 'Book this time' }).click();
    await expectAlert(page, 'This time can’t be booked any more', 'Go back to the free times and choose another one.');

    api.next = 'lost';
    await page.getByRole('button', { name: 'Book this time' }).click();
    await expectAlert(
      page,
      'We couldn’t tell if your booking went through',
      'The connection dropped or something went wrong on our side. Your answers are still here. Check your signal or Wi-Fi, then try again. We won’t book it twice.',
    );
    await expect(page.getByText(/Still not working\?/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Try booking again' }).click();
    await expect(page.getByText('Still not working? Check your appointments before you change anything, or message us or call the clinic.')).toBeVisible();
    await expect(page.locator('p').filter({ hasText: 'Still not working?' }), 'PB-09').toContainText('NEEDS CLINIC APPROVAL');
    await checkScreen(page, info, 's2-07-lost-reply-twice', FOLLOW);
    api.next = 'real';
    await page.getByRole('button', { name: 'Try booking again' }).click();
    await page.waitForURL('**/portal/book/done');
    expect(api.keys).toHaveLength(4);
    expect(api.keys[2], 'a retry after a lost reply keeps the key').toBe(api.keys[1]);
    expect(api.keys[3]).toBe(api.keys[1]);
    expect(api.keys[1], 'after the definite no, a new key').not.toBe(api.keys[0]);
    expect(sql(`SELECT count(*) FROM lfh.appointment_participant WHERE client_id = :'c';`, { c: fam.kids.Tala! })).toBe('1');

    // The refusal names the child it was about, with the link to the appointments.
    await toCheck(page, paid.name, 'Face-to-face in Binondo');
    api.next = { status: 409, code: 'child_already_booked' };
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book');
    const child = page.getByRole('alert').filter({ hasText: 'Tala already has a session at that time' });
    await expect(child).toBeFocused();
    await expect(child.getByRole('link', { name: 'See my appointments' })).toHaveAttribute('href', '/portal');
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S5: every refusal shows a box with a way on', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(9), '10:00');
    await signInParent(page, fam.email);
    await page.goto(`/portal/appointment/move?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const api = await scripted(page, '**/api/v1/portal/appointments/*/move');
    const press = page.getByRole('button', { name: /^Move to / });
    const see = page.getByRole('alert').getByRole('link', { name: 'See this appointment' });
    await times(page).first().check();

    for (const code of ['consent_required', 'online_closed', 'first_session_by_clinic', 'payment_needed', 'appointment_full', 'appointment_closed', 'contact_clinic']) {
      api.next = { status: 409, code };
      await press.click();
      await expectAlert(page, 'This session can’t be moved here', 'Your change wasn’t saved. Check the appointment, then choose another time, or message us and we’ll help.');
      await expect(see, code).toHaveAttribute('href', `/portal/appointment?id=${s.appointmentId}`);
    }
    await expectOneMainButton(page, 'See this appointment');
    await checkScreen(page, info, 's5-02-refused', FOLLOW);

    // Just taken stays on S5.
    api.next = { status: 409, code: 'slot_taken' };
    await press.click();
    await expectAlert(page, 'Just taken, please choose another time', /[AP]M is no longer free, so your session wasn’t moved there\./);
    await expect(page.locator('form button[type=submit]')).toHaveClass('btn btn-primary');
    await checkScreen(page, info, 's5-03-just-taken', FOLLOW);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S5: "already has a session" and "still saving" link to the appointments, and the button waits a few seconds', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(9), '10:00');
    await signInParent(page, fam.email);
    await page.goto(`/portal/appointment/move?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const api = await scripted(page, '**/api/v1/portal/appointments/*/move');
    const press = page.getByRole('button', { name: /^Move to / });
    await times(page).first().check();
    api.next = { status: 409, code: 'request_in_progress' };
    await press.click();
    const saving = page.getByRole('alert').filter({ hasText: 'We’re still saving this' });
    await expect(saving).toBeFocused();
    await expect(saving).toContainText('Please wait a moment. Then check your appointments before you try again, so it isn’t moved twice.');
    await expect(saving, 'PB-38').toContainText('NEEDS CLINIC APPROVAL');
    await expect(press, 'the button waits').toHaveAttribute('aria-disabled', 'true');
    await press.click({ force: true });
    expect(api.keys.length, 'a press during the pause sends nothing').toBe(1);
    await expect.soft(saving.getByRole('link', { name: 'See my appointments' })).toHaveAttribute('href', '/portal', { timeout: 1000 });
    await checkScreen(page, info, 's5-04-still-saving', FOLLOW);
    await expect(press).not.toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });

    api.next = { status: 409, code: 'child_already_booked' };
    await press.click();
    expect(api.keys[1], '"still saving" keeps the key').toBe(api.keys[0]);
    const child = page.getByRole('alert').filter({ hasText: 'Tala already has a session at that time' });
    await expect(child).toBeFocused();
    await expect(child.getByRole('link', { name: 'See my appointments' })).toHaveAttribute('href', '/portal');
    await checkScreen(page, info, 's5-05-child-already-booked', FOLLOW);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S5: a 422 drops the key; lost replies keep it, and the session moves once', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(9), '10:00');
    await signInParent(page, fam.email);
    const href = `/portal/appointment?id=${s.appointmentId}`;
    await page.goto(`/portal/appointment/move?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const api = await scripted(page, '**/api/v1/portal/appointments/*/move');
    await times(page).first().check();
    api.next = { status: 422, code: 'idempotency_key_reused' };
    await page.getByRole('button', { name: /^Move to / }).click();
    await expectAlert(page, 'We couldn’t tell if this was saved', 'Please check the appointment first.');
    await expect(page.getByRole('alert').getByRole('link', { name: 'See this appointment' })).toHaveAttribute('href', href);
    await expectOneMainButton(page, 'See this appointment');
    await checkScreen(page, info, 's5-06-couldnt-tell-422', FOLLOW);

    api.next = 'lost';
    await page.getByRole('button', { name: /^Move to / }).click();
    await expectAlert(
      page,
      'We couldn’t tell if your session was moved',
      'The connection dropped or something went wrong on our side. Check your signal or Wi-Fi, then try again. We won’t move it twice.',
    );
    expect(api.keys[1], 'after a 422 the next press has a new key').not.toBe(api.keys[0]);
    await page.getByRole('button', { name: 'Try moving again' }).click();
    await expect(page.getByText('Still not working? Check your appointments before you change anything, or message us or call the clinic.')).toBeVisible();
    await checkScreen(page, info, 's5-07-lost-reply-twice', FOLLOW);
    api.next = 'real';
    await page.getByRole('button', { name: 'Try moving again' }).click();
    await page.waitForURL(`**${href}`);
    await expect(page.getByRole('status').filter({ hasText: /^Moved to / })).toBeFocused();
    expect(new Set(api.keys.slice(1)).size, 'lost replies keep one key').toBe(1);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S6: every refusal shows a box with a way on', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(9), '10:00');
    await signInParent(page, fam.email);
    await page.goto(`/portal/appointment/cancel?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const api = await scripted(page, '**/api/v1/portal/appointments/*/cancel');
    const press = page.getByRole('button', { name: 'Cancel this session' });
    for (const code of ['consent_required', 'online_closed', 'payment_needed', 'appointment_full', 'appointment_closed', 'slot_taken', 'child_already_booked']) {
      api.next = { status: 409, code };
      await press.click();
      await expectAlert(page, 'This session can’t be cancelled here', 'It may already be over or cancelled. Check the appointment, or message us and we’ll help.');
      await expect(page.getByRole('alert').getByRole('link', { name: 'See this appointment' }), code).toHaveAttribute('href', `/portal/appointment?id=${s.appointmentId}`);
    }
    await expectOneMainButton(page, 'See this appointment');
    await checkScreen(page, info, 's6-03-refused', FOLLOW);
    expect(seatStatus(s.seatId)).toBe('pending');
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S6: "still saving" links to the appointments and the button waits a few seconds', async ({ page }, info) => {
    test.setTimeout(120_000);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(9), '10:00');
    await signInParent(page, fam.email);
    await page.goto(`/portal/appointment/cancel?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const api = await scripted(page, '**/api/v1/portal/appointments/*/cancel');
    const press = page.getByRole('button', { name: 'Cancel this session' });
    api.next = { status: 409, code: 'request_in_progress' };
    await press.click();
    const saving = page.getByRole('alert').filter({ hasText: 'We’re still saving this' });
    await expect(saving).toBeFocused();
    await expect(saving).toContainText('Please wait a moment. Then check your appointments before you try again.');
    await expect(saving, 'PB-43').toContainText('NEEDS CLINIC APPROVAL');
    await expect(press, 'the button waits').toHaveAttribute('aria-disabled', 'true');
    await expect(saving.getByRole('link', { name: 'See my appointments' })).toHaveAttribute('href', '/portal');
    await checkScreen(page, info, 's6-04-still-saving', FOLLOW);
    await expect(press).not.toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });
    expect(api.keys).toHaveLength(1);
  });

  test('S6: a 422 has its link and drops the key; lost replies keep it; cancelled once; the cancelled session says so', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(9), '10:00');
    await signInParent(page, fam.email);
    await page.goto(`/portal/appointment/cancel?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const api = await scripted(page, '**/api/v1/portal/appointments/*/cancel');
    const press = page.getByRole('button', { name: /^(Cancel this session|Try cancelling again)$/ });

    api.next = { status: 422, code: 'idempotency_key_reused' };
    await press.click();
    await expectAlert(page, 'We couldn’t tell if this was saved', 'Please check the appointment first.');
    await expect.soft(page.getByRole('alert').getByRole('link', { name: 'See this appointment' })).toHaveAttribute('href', `/portal/appointment?id=${s.appointmentId}`);
    await expectOneMainButton(page, 'See this appointment');
    await checkScreen(page, info, 's6-05-couldnt-tell-422', FOLLOW);
    api.next = 'lost';
    await press.click();
    await expectAlert(
      page,
      'We couldn’t tell if your session was cancelled',
      'The connection dropped or something went wrong on our side. Check your signal or Wi-Fi, then try again. It’s safe to try again.',
    );
    expect(api.keys[1], 'after a 422 the next press has a new key').not.toBe(api.keys[0]);
    await checkScreen(page, info, 's6-06-lost-reply', FOLLOW);

    // For real, with the same key: cancelled once, and the line for a seat that needs payment (PB-44).
    api.next = 'real';
    await press.click();
    const done = page.getByRole('status').filter({ hasText: /^Cancelled: / });
    await expect(done).toBeFocused();
    await expect(done).toContainText('We emailed you a note. If you already paid, please message the clinic about your payment.');
    await expect(done).not.toContainText('Nothing else is needed from you.');
    expect(api.keys[2]).toBe(api.keys[1]);
    expect(seatStatus(s.seatId)).toBe('cancelled');
    await checkScreen(page, info, 's6-07-cancelled-needs-payment', FOLLOW);

    // S5 and S6 opened again for the cancelled session say so, not "Too close to the session" (PB-34).
    for (const [path, name] of [
      ['move', 's5-08-cancelled-session'],
      ['cancel', 's6-08-cancelled-session'],
    ] as const) {
      await page.goto(`/portal/appointment/${path}?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
      await expect(page.getByText('This session can’t be changed')).toBeVisible();
      await expect(page.getByText(/^Now: /), 'a cancelled session has no "now"').toHaveCount(0);
      await expect(page.locator('.phead p')).toHaveText(/^\w{3} \d{1,2} \w{3} \d{4}, 10:00 to 11:00 AM\.$/);
      await expect(page.getByText(/It is over or was cancelled\. You can book a new time, or message us and we’ll help\./)).toBeVisible();
      await expect(page.getByText('Too close to the session to change it here')).toHaveCount(0);
      await expect(page.locator('.warn-box').getByRole('link', { name: 'Message us on Messenger' })).toBeVisible();
      await expect(page.locator('.warn-box').getByRole('link', { name: 'Call the clinic' })).toBeVisible();
      await checkScreen(page, info, name, FOLLOW);
    }
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('the parent’s upload: each refusal has its own true sentence, and the booking shows below it', async ({ page }, info) => {
    test.setTimeout(240_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(9), '11:00');
    await signInParent(page, fam.email);
    const api = await scripted(page, '**/api/v1/portal/seats/*/payment-proofs');
    const open = () => page.goto(`/portal/appointment?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const fill = async () => {
      await page.getByRole('button', { name: 'Upload payment proof' }).click();
      await page.locator('#pp-m-gcash').check();
      await page.locator('#pp-file').setInputFiles(PICTURE);
    };
    const send = page.getByRole('button', { name: /^(Send proof|Try again)$/ });
    await open();

    // Nothing filled in: each field says what to do, once (PP-47, PP-48).
    await page.getByRole('button', { name: 'Upload payment proof' }).click();
    await send.click();
    await expect(page.locator('.err-summary')).toBeFocused();
    await expect(page.locator('#pp-file-err')).toContainText('Choose your payment screenshot. Pick it from your photos or files.');
    await checkScreen(page, info, 's4-13-upload-nothing-chosen', FOLLOW);

    await page.locator('#pp-m-gcash').check();
    await page.locator('#pp-file').setInputFiles(PICTURE);

    // The form stays open, with the same key while the answer is unknown.
    // The "no Wi-Fi" icon only where the connection may be the reason.
    const stay: [Reply, string, string, string, string][] = [
      ['lost', 'We couldn’t tell if your screenshot arrived', 'The connection dropped or something went wrong on our side. Your picture and answers are still here. Check your signal or Wi-Fi, then tap Try again. We won’t save it twice.', 's4-14-upload-lost-reply', 'wifioff'],
      [{ status: 503, code: 'try_again' }, 'Please try again in a moment', 'Our system is busy right now. Your picture and answers are still here. Wait a moment, then tap Try again. We won’t save it twice.', 's4-15-upload-busy', 'alert'],
      [{ status: 429, code: 'too_many_uploads' }, 'Too many uploads for now', 'Your picture is still here. Please wait a while, then tap Try again. If you need help now, message us.', 's4-16-upload-too-many', 'alert'],
      [{ status: 409, code: 'request_in_progress' }, 'We’re still saving your screenshot', 'Please wait a moment, then tap Try again. If it arrived, we won’t save it twice.', 's4-17-upload-still-saving', 'clock'],
      [{ status: 400, code: 'validation_failed' }, 'Your screenshot wasn’t sent', 'Something in the form couldn’t be used. Check your answers, then send it again. Or message us and we’ll help.', 's4-18-upload-bad-request', 'alert'],
    ];
    for (const [reply, title, text, name, icon] of stay) {
      api.next = reply;
      await send.click();
      await expectAlert(page, title, text);
      await expect(page.getByRole('alert').filter({ hasText: title }).locator('.ic').first(), name).toHaveClass(`ic ic-${icon}`);
      await checkScreen(page, info, name, FOLLOW);
    }
    expect(new Set(api.keys).size, 'one key through every unsure answer').toBe(1);

    // The booking is read again; the box stays above it with focus.
    const closed: [Reply, string, string | null][] = [
      [{ status: 409, code: 'proof_waiting' }, 'The clinic is already checking a screenshot for this booking. You don’t need to send it again.', 's4-20-refused-already-waiting'],
      [{ status: 409, code: 'already_paid' }, 'This booking is already confirmed, so you don’t need to send a payment screenshot.', null],
      [{ status: 409, code: 'seat_not_open' }, 'This booking can’t take a screenshot now. Message us and we’ll help.', 's4-21-refused-not-open'],
    ];
    for (const [reply, text, name] of closed) {
      await open();
      await fill();
      api.next = reply;
      await send.click();
      await expectAlert(page, 'This screenshot wasn’t added', text);
      if (name) await checkScreen(page, info, name, FOLLOW);
    }
    await open();
    await fill();
    api.next = { status: 422, code: 'idempotency_key_reused' };
    await send.click();
    await expectAlert(
      page,
      'We couldn’t tell if your screenshot was sent',
      'Please check this booking below. If it says the clinic is checking your payment or proof, you don’t need to send it again. If it still says Waiting for payment, send your screenshot again.',
    );
    await expect(page.getByRole('heading', { name: 'Waiting for payment' })).toBeVisible();
    await checkScreen(page, info, 's4-22-upload-couldnt-tell-422', FOLLOW);

    // For real: PP-20 promises only the email that is sent, PP-21 that it is being checked; "(waiting)" on the track.
    await open();
    await fill();
    api.next = 'real';
    await send.click();
    const sent = page.getByRole('status').filter({ hasText: 'Salamat po! We’ll email you when your booking is confirmed.' });
    await expect(sent).toContainText('Salamat po! We’ll email you when your booking is confirmed. You can also check this page.');
    await expect(sent.locator('b')).toHaveText('We received your proof'); // PP-20: no promise to confirm
    await expect(page.getByText(/confirm soon/)).toHaveCount(0);
    await expect(page.getByText('We received your proof and the clinic is checking it. You don’t need to send it again.')).toBeVisible();
    await expect(page.getByText('Clinic confirms (waiting)')).toBeAttached();
    await expect(page.getByText('(to do now)')).toHaveCount(0);
    expect(payments(s.seatId)).toBe('portal/submitted');
    await checkScreen(page, info, 's4-24-proof-sent', FOLLOW);

    // Not accepted for another reason than the amount: "New screenshot needed", with why and what to do.
    review(latestPayment(s.seatId), 'rejected', 'unclear');
    await open();
    await expect(page.getByRole('heading', { name: 'New screenshot needed' })).toBeVisible();
    await expect(page.getByText(/reference number\. Send a clear screenshot that shows the whole success screen\./)).toBeVisible();
    // At the limit only why (PP-26).
    for (let i = 0; i < 2; i += 1) {
      await fill();
      await send.click();
      await expect(sent).toBeVisible();
      review(latestPayment(s.seatId), 'rejected', 'unclear');
      await open();
    }
    await expect(page.getByRole('heading', { name: 'This booking has 3 screenshots' })).toBeVisible();
    await expect(page.getByText(/The screenshot is blurry or cut off, so we can’t read the amount or reference number\./)).toBeVisible();
    await expect(page.getByText(/Send a clear screenshot/)).toHaveCount(0);
    await checkScreen(page, info, 's4-25-limit-why-only', FOLLOW);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S5 and S6 for a session that is over; S1 with no free times; home with no upcoming appointments', async ({ page }, info) => {
    test.setTimeout(120_000);
    const problems = watchConsole(page);
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    await signInParent(page, fam.email);
    await expect(page.getByRole('heading', { name: 'No upcoming appointments' })).toBeVisible();
    await checkScreen(page, info, 'home-03-no-upcoming', FOLLOW);

    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(9), '10:00');
    // The same booking as if its time had passed.
    await page.route(`**/api/v1/portal/appointments/${s.appointmentId}`, async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as Record<string, unknown>;
      await route.fulfill({ response: res, json: { ...body, start: '2026-01-12T10:00:00+08:00', end: '2026-01-12T11:00:00+08:00', canChange: false } });
    });
    for (const path of ['move', 'cancel']) {
      await page.goto(`/portal/appointment/${path}?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
      await expect(page.getByText('This session can’t be changed')).toBeVisible();
      await expect(page.getByText('Too close to the session to change it here')).toHaveCount(0);
    }

    await page.route('**/api/v1/portal/booking/slots**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"slots":[]}' }));
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await chooseService(page, paid.name);
    await page.getByRole('radio', { name: 'Online by Zoom' }).check();
    await expect(page.getByText(/We don’t have a free time to show you right now\. Message us and we’ll help you find one\./)).toBeVisible();
    await expect(page.getByText(/Every time is booked/)).toHaveCount(0);
    await checkScreen(page, info, 's1-09-no-free-times', FOLLOW);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });
});

test.describe('Second round: texts that are true in every state (spec §9, PB-07 to PB-45)', () => {
  /** One family with one seat waiting for payment, nine days ahead or later, and the parent signed in. */
  async function oneSeat(page: Page): Promise<{ typeId: string; seatId: string; appointmentId: string }> {
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    giveConsent(fam.kids.Tala!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids.Tala!, fam.guardianId, weekdayAhead(9), '10:00');
    await signInParent(page, fam.email);
    return { typeId: paid.id, ...s };
  }
  async function openUpload(page: Page, appointmentId: string): Promise<void> {
    await page.goto(`/portal/appointment?id=${appointmentId}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Upload payment proof' }).click();
    await page.locator('#pp-m-gcash').check();
  }
  const TOO_CLOSE = 'Too close to the session to change it here';
  const NOT_HERE = 'This session can’t be changed on the website';

  test('S4, S5, S6: a session the website can’t change, long before the cut-off, is not "too close" (PB-36)', async ({ page }, info) => {
    test.setTimeout(120_000);
    const problems = watchConsole(page);
    const s = await oneSeat(page);
    // The API's own answer for a service that can have more than one client (§5.15), not a scripted one.
    sql(`UPDATE lfh.booking_type SET max_clients = 2 WHERE id = :'t';`, { t: s.typeId });
    for (const [path, name] of [
      ['', 's4-26-not-on-the-website'],
      ['/move', 's5-09-not-on-the-website'],
      ['/cancel', 's6-09-not-on-the-website'],
    ] as const) {
      await page.goto(`/portal/appointment${path}?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
      // A plain fact, so the calm info box, never the peach one (design/parent-booking/leftovers.md item 4).
      const box = page.locator('.info-box').filter({ hasText: NOT_HERE });
      await expect(page.locator('.warn-box').filter({ hasText: NOT_HERE })).toHaveCount(0);
      await expect(box).toContainText('To move or cancel it, message or call the clinic and we’ll help. Paki-message o tawagan po kami.');
      await expect(box).toContainText('NEEDS CLINIC APPROVAL');
      await expect(box.locator('.ic').first()).toHaveClass('ic ic-info');
      await expect(box.getByRole('link', { name: 'Message us on Messenger' })).toBeVisible();
      await expect(box.getByRole('link', { name: 'Call the clinic' })).toBeVisible();
      await expect(page.getByText(TOO_CLOSE)).toHaveCount(0);
      await expect(page.locator('form button[type=submit]')).toHaveCount(0);
      // Nothing on the screen hints at anyone else in the session (§4.4; CLAUDE.md case 2).
      await expect(page.locator('main')).not.toContainText(/shared|group|dyad|famil|other child|client/i);
      await checkScreen(page, info, name, FOLLOW);
    }
    expect(problems, 'console errors').toEqual([]);
  });

  test('S4: the time is read when the booking is loaded again, not when the page was opened (PB-35)', async ({ page }) => {
    test.setTimeout(120_000);
    const s = await oneSeat(page);
    await openUpload(page, s.appointmentId);
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await expect(page.getByRole('link', { name: 'Move this session' })).toBeVisible();
    // The cut-off passes while the page stays open; a refused upload then reads the booking again.
    let until = '';
    await page.route(`**/api/v1/portal/appointments/${s.appointmentId}`, async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { changeUntil: string };
      until = body.changeUntil;
      await route.fulfill({ response: res, json: { ...body, canChange: false } });
    });
    const cutOff = sql(`SELECT extract(epoch FROM lower(a.slot) - b.cancel_window)::bigint FROM lfh.appointment a JOIN lfh.booking_type b ON b.id = a.booking_type_id WHERE a.id = :'a';`, {
      a: s.appointmentId,
    });
    await page.clock.setFixedTime(Number(cutOff) * 1000 + 60_000);
    const api = await scripted(page, '**/api/v1/portal/seats/*/payment-proofs');
    api.next = { status: 409, code: 'seat_not_open' };
    await page.getByRole('button', { name: 'Send proof' }).click();
    await expectAlert(page, 'This screenshot wasn’t added', 'This booking can’t take a screenshot now.');
    await expect(page.getByText(TOO_CLOSE)).toBeVisible();
    await expect(page.getByText(NOT_HERE)).toHaveCount(0);
    expect(new Date(until).getTime()).toBe(Number(cutOff) * 1000);
  });

  test('S2, S5, S6: a 404 has its own box, with the way to the appointments (PB-15, PB-37, PB-45)', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const s = await oneSeat(page);
    const gone: Reply = { status: 404, code: 'not_found' };

    await page.goto(`/portal/appointment/move?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const move = await scripted(page, '**/api/v1/portal/appointments/*/move');
    move.next = gone;
    await times(page).first().check();
    await page.getByRole('button', { name: /^Move to / }).click();
    await expectAlert(
      page,
      'We couldn’t find this appointment',
      'It may have been changed, so we can’t move it here. Check your appointments to see what is booked, or message us and we’ll help.',
    );
    await expect(page.getByRole('alert').getByRole('link', { name: 'See my appointments' })).toHaveAttribute('href', '/portal');
    await expect(page.getByRole('link', { name: 'See this appointment' })).toHaveCount(0);
    await expectOneMainButton(page, 'See my appointments');
    await checkScreen(page, info, 's5-10-not-found', FOLLOW);

    await page.goto(`/portal/appointment/cancel?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const cancel = await scripted(page, '**/api/v1/portal/appointments/*/cancel');
    cancel.next = gone;
    await page.getByRole('button', { name: 'Cancel this session' }).click();
    await expectAlert(
      page,
      'We couldn’t find this appointment',
      'It may have been changed, so we can’t cancel it here. Check your appointments to see what is booked, or message us and we’ll help.',
    );
    await expect(page.getByRole('link', { name: 'See this appointment' })).toHaveCount(0);
    await expectOneMainButton(page, 'See my appointments');
    await checkScreen(page, info, 's6-10-not-found', FOLLOW);

    const name = sql(`SELECT name FROM lfh.booking_type WHERE id = :'t';`, { t: s.typeId });
    await toCheck(page, name, 'Face-to-face in Binondo');
    const book = await scripted(page, '**/api/v1/portal/appointments');
    const press = page.getByRole('button', { name: 'Book this time' });
    // "Still saving" (PB-18) keeps the button: pressing again after a moment is the right thing to do.
    book.next = { status: 409, code: 'request_in_progress' };
    await press.click();
    await expectAlert(page, 'We’re still saving this', 'Then check your appointments before you try again, so it isn’t booked twice.');
    await expect(press).toBeVisible();
    await expect(page.locator('.pb-change')).toHaveCount(3);
    await checkScreen(page, info, 's2-09-still-saving', FOLLOW);
    await expect(press).not.toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });

    // Only a 422 is "We couldn't tell if this was saved" (PB-12). Its box has the page's one main button: "Book this
    // time", its offline line and the three "Change" links are gone (design/parent-booking/leftovers.md item 1).
    const deadEnd = async (title: string) => {
      const box = page.getByRole('alert').filter({ hasText: title });
      await expect(press).toHaveCount(0);
      await expect(page.locator('form button[type=submit]')).toHaveCount(0);
      await expect(page.locator('.pb-change')).toHaveCount(0);
      await expect(page.locator('main form .btn-primary')).toHaveCount(1);
      await expect(page.locator('main form .btn-primary')).toHaveText('See my appointments');
      await expect(box.getByRole('link', { name: 'See my appointments' })).toHaveAttribute('href', '/portal');
      await expect(box.getByRole('link', { name: 'Start again' })).toHaveAttribute('href', '/portal/book');
      // The summary stays, so the parent still sees what they tried to book.
      await expect(page.locator('.pb-sum')).toContainText('Face-to-face in Binondo');
      // Focus is on the box, not on a control that is gone; the keyboard goes on to the box's own two ways.
      await expect(box).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.locator(':focus')).toHaveText('See my appointments');
      await page.keyboard.press('Tab');
      await expect(page.locator(':focus')).toHaveText('Start again');
      const h = await page.locator(':focus').evaluate((el) => el.getBoundingClientRect().height);
      expect(h).toBeGreaterThanOrEqual(44);
    };
    book.next = { status: 422, code: 'idempotency_key_reused' };
    await press.click();
    await expectAlert(page, 'We couldn’t tell if this was saved', 'Please check your appointments first. If the booking isn’t there, start again.');
    await deadEnd('We couldn’t tell if this was saved');
    await checkScreen(page, info, 'pb-01-s2-could-not-tell-no-book-button', LEFT);
    await page.getByRole('link', { name: 'Start again' }).click();
    await page.waitForURL('**/portal/book');

    // PB-15: the same for a booking that can't be found.
    await toCheck(page, name, 'Face-to-face in Binondo');
    book.next = gone;
    await press.click();
    await expectAlert(page, 'We can’t book this here', 'Check your appointments to see what is booked, or message us and we’ll help.');
    await expect(page.getByRole('alert').filter({ hasText: 'We can’t book this here' })).not.toContainText(/wasn’t saved|couldn’t tell/);
    await deadEnd('We can’t book this here');
    await checkScreen(page, info, 's2-08-not-found', FOLLOW);
    await checkScreen(page, info, 'pb-02-s2-not-found-no-book-button', LEFT);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('S1: several services and none chosen says "Choose a service." and focuses the list (PB-17)', async ({ page }, info) => {
    const one = makePaidType();
    const two = makePaidType();
    await therapistFor([one.id, two.id]);
    const fam = await family(['Tala']);
    await signInParent(page, fam.email);
    // Only this test's two services (the others in the list belong to other tests).
    await page.route('**/api/v1/portal/clients/*/services', async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { services: { bookingTypeId: string }[] };
      await route.fulfill({ response: res, json: { ...body, services: body.services.filter((x) => x.bookingTypeId === one.id || x.bookingTypeId === two.id) } });
    });
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await expect(page.getByRole('radio', { name: new RegExp(`^${one.name.replace(/[()]/g, '\\$&')}`) })).toBeVisible();
    await page.getByRole('button', { name: 'Continue with the time you chose' }).click();
    const list = page.getByRole('group', { name: 'Service' });
    await expect(list).toContainText('Choose a service.');
    await expect(list.locator('.err')).toContainText('NEEDS CLINIC APPROVAL');
    await expect(list).toHaveAccessibleDescription(/^Choose a service\./);
    await expect(page.locator('#pb-service')).toBeFocused();
    await checkScreen(page, info, 's1-11-choose-a-service', FOLLOW);
    await chooseService(page, one.name);
    await expect(page.getByText('Choose a service.')).toHaveCount(0);
  });

  test('S1: only face-to-face offered: "Choose face-to-face", never "online or face-to-face" (PB-07, PB-16)', async ({ page }, info) => {
    const paid = makePaidType();
    await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    await signInParent(page, fam.email);
    const press = page.getByRole('button', { name: 'Continue with the time you chose' });
    // Both offered first.
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await chooseService(page, paid.name);
    await expect(page.getByText('Choose online or face-to-face to see the free times.')).toBeVisible();
    await press.click();
    await expect(page.locator('.err')).toHaveText(/^Choose online or face-to-face\./);

    await page.route('**/api/v1/portal/clients/*/services', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...((await res.json()) as object), consent: null } });
    });
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await chooseService(page, paid.name);
    await expect(page.getByText('Choose face-to-face to see the free times.')).toBeVisible();
    await press.click();
    await expect(page.locator('.err')).toHaveText(/^Choose face-to-face\. NEEDS CLINIC APPROVAL/);
    await expect(page.locator('#pb-mode')).toBeFocused();
    await expect(page.locator('main')).not.toContainText('Choose online or');
    await checkScreen(page, info, 's1-12-choose-face-to-face', FOLLOW);
  });

  test('S1: "already has a session" keeps the name of the child it was about when the parent picks the other child', async ({ page }, info) => {
    test.setTimeout(120_000);
    const paid = makePaidType();
    await therapistFor([paid.id]);
    const fam = await family(['Tala', 'Migo']);
    await signInParent(page, fam.email);
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await page.getByRole('radio', { name: /^Tala / }).check();
    await chooseService(page, paid.name);
    await page.getByRole('radio', { name: 'Face-to-face in Binondo' }).check();
    await continueWithFirstTime(page);
    const api = await scripted(page, '**/api/v1/portal/appointments');
    api.next = { status: 409, code: 'child_already_booked' };
    await page.getByRole('button', { name: 'Book this time' }).click();
    await page.waitForURL('**/portal/book');
    await expect(page.getByRole('alert').filter({ hasText: 'Tala already has a session at that time' })).toBeFocused();
    await expect(page.getByRole('radio', { name: /^Tala / })).toBeChecked();
    await page.getByRole('radio', { name: /^Migo / }).check();
    await expect(page.getByRole('alert').filter({ hasText: 'Tala already has a session at that time' })).toBeVisible();
    await expect(page.getByText('Migo already has a session')).toHaveCount(0);
    await checkScreen(page, info, 's1-13-other-child-picked', FOLLOW);
  });

  test('S4 upload: a file the phone can’t read says so (PP-46)', async ({ page }, info) => {
    const problems = watchConsole(page);
    const s = await oneSeat(page);
    await openUpload(page, s.appointmentId);
    await page.evaluate(() => {
      const real = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function () {
        Blob.prototype.arrayBuffer = real;
        return Promise.reject(new DOMException('synthetic', 'NotReadableError'));
      };
    });
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await expect(page.locator('#pp-file-err')).toContainText('The picture couldn’t be read. Choose it again, or choose another screenshot.');
    await checkScreen(page, info, 's4-27-unreadable-file', FOLLOW);
    expect(problems, 'console errors').toEqual([]);
  });

  test('S4 upload: the server finds the picture too big: the summary takes focus and names no size (PP-45)', async ({ page }, info) => {
    const s = await oneSeat(page);
    await openUpload(page, s.appointmentId);
    await page.locator('#pp-file').setInputFiles(PICTURE);
    const api = await scripted(page, '**/api/v1/portal/seats/*/payment-proofs');
    api.next = { status: 400, code: 'validation_failed', field: 'too_large' };
    await page.getByRole('button', { name: 'Send proof' }).click();
    await expect(page.locator('.err-summary')).toBeFocused();
    await expect(page.locator('#pp-file-err')).toContainText('This picture is too big. We couldn’t take it at this size. Use a screenshot instead of a camera photo, or crop the picture first.');
    await expect(page.locator('#pp-file-err')).not.toContainText('limit is 5 MB');
    await checkScreen(page, info, 's4-19-upload-server-too-big', FOLLOW);
  });

  test('S4 upload: a 403 is a refusal, never a lost connection (PP-34)', async ({ page }) => {
    const s = await oneSeat(page);
    await openUpload(page, s.appointmentId);
    await page.locator('#pp-file').setInputFiles(PICTURE);
    const api = await scripted(page, '**/api/v1/portal/seats/*/payment-proofs');
    api.next = { status: 403, code: 'forbidden' };
    await page.getByRole('button', { name: 'Send proof' }).click();
    await expectAlert(page, 'This screenshot wasn’t added', 'This booking can’t take a screenshot now. Message us and we’ll help.');
    await expect(page.getByText(/connection dropped/)).toHaveCount(0);
    expect(payments(s.seatId)).toBe('none');
  });

  test('S4 upload: refused, and the booking is gone when it is read again: the reason stays, and nothing is said about what was saved (PP-36)', async ({ page }, info) => {
    const s = await oneSeat(page);
    await openUpload(page, s.appointmentId);
    await page.locator('#pp-file').setInputFiles(PICTURE);
    const api = await scripted(page, '**/api/v1/portal/seats/*/payment-proofs');
    api.next = { status: 404, code: 'not_found' };
    await page.route(`**/api/v1/portal/appointments/${s.appointmentId}`, (route) =>
      route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{"status":404,"code":"not_found"}' }),
    );
    await page.getByRole('button', { name: 'Send proof' }).click();
    await expect(page.getByRole('heading', { name: 'We couldn’t find this appointment' })).toBeVisible();
    await expectAlert(page, 'We can’t take a screenshot here', 'Check your appointments to see what is booked, or message us and we’ll help.');
    const box = page.getByRole('alert').filter({ hasText: 'We can’t take a screenshot here' });
    await expect(box.locator('.ic').first()).toHaveClass('ic ic-alert');
    await expect(page.getByText(/wasn’t added|wasn’t sent|wasn’t saved/)).toHaveCount(0);
    await checkScreen(page, info, 's4-23-refused-not-found', FOLLOW);
  });
});

test.describe('The six leftovers (design/parent-booking/leftovers.md)', () => {
  const CONTINUE = 'Continue with the time you chose';
  const SERVICES = '**/api/v1/portal/clients/*/services';
  const SLOTS = '**/api/v1/portal/booking/slots*';

  test('item 2: an online-only service while online booking is closed is "How: Online only", not a question', async ({ page }, info) => {
    const problems = watchConsole(page);
    const paid = makePaidType();
    await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    await signInParent(page, fam.email);
    await page.route(SERVICES, async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { services: Record<string, unknown>[] };
      const only = body.services.filter((x) => x.bookingTypeId === paid.id).map((x) => ({ ...x, faceToFace: false, lengthFaceToFaceMinutes: null }));
      await route.fulfill({ response: res, json: { ...body, services: only, consent: null } });
    });
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    const how = page.locator('[data-block="how"]');
    // A label and its value, not an empty group.
    await expect(how.locator('dt')).toHaveText('How');
    await expect(how.locator('dd')).toHaveText('Online only');
    await expect(how.locator('dd .ic')).toHaveClass('ic ic-video');
    await expect(page.getByRole('group', { name: 'Online or face-to-face?' })).toHaveCount(0);
    await expect(page.getByRole('radio', { name: /Online|Face-to-face/ })).toHaveCount(0);
    const box = how.locator('.info-box');
    await expect(box.locator('.ic').first()).toHaveClass('ic ic-info');
    await expect(box.locator('b').first()).toHaveText('Online booking isn’t open yet');
    await expect(box).toContainText(`${paid.name} is an online service, so it can’t be booked here yet. Message us and we’ll help.`);
    await expect(box).toContainText('NEEDS CLINIC APPROVAL');
    await expect(box).toContainText('NEEDS SLP APPROVAL');
    await expect(box.getByRole('link', { name: 'Message us on Messenger' })).toBeVisible();
    await expect(box.getByRole('link', { name: 'Call the clinic' })).toBeVisible();
    // No free times, no Continue (item 3, case b); the AAC line stays; Enter in the form does nothing.
    await expect(page.getByRole('button', { name: CONTINUE })).toHaveCount(0);
    await expect(page.locator('form button[type=submit]')).toHaveCount(0);
    await expect(page.locator('#pb-slots')).toHaveCount(0);
    await expect(page.locator('[data-line="aac"]')).toBeVisible();
    await expect(page.getByText('Choose online or face-to-face.')).toHaveCount(0);
    await box.getByRole('link', { name: 'Message us on Messenger' }).focus();
    await page.keyboard.press('Shift+Tab');
    expect(new URL(page.url()).pathname).toBe('/portal/book');
    await checkScreen(page, info, 'pb-03-s1-online-only-closed', LEFT);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('item 3: "Continue" shows only when a free time can be chosen (cases a, c, d, e), and PB-52 says "on the website"', async ({ page }, info) => {
    const paid = makePaidType();
    await therapistFor([paid.id]);
    const fam = await family(['Tala']);
    await signInParent(page, fam.email);
    const press = page.getByRole('button', { name: CONTINUE });
    const submit = page.locator('form button[type=submit]');

    // Case a: nothing to book for this child.
    await page.route(SERVICES, async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...((await res.json()) as object), services: [] } });
    });
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    const none = page.locator('.info-box').filter({ hasText: 'There is nothing to book for Tala on the website right now.' });
    await expect(none).toContainText('Message us and we’ll help.');
    await expect(none.getByRole('link', { name: 'Message us on Messenger' })).toBeVisible();
    await expect(page.getByText('online right now')).toHaveCount(0);
    await expect(submit).toHaveCount(0);
    await checkScreen(page, info, 'pb-04-s1-nothing-to-book', LEFT);
    await page.unroute(SERVICES);

    // Only this test's service, so the page chooses it and asks for the way.
    await page.route(SERVICES, async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { services: { bookingTypeId: string }[] };
      await route.fulfill({ response: res, json: { ...body, services: body.services.filter((x) => x.bookingTypeId === paid.id) } });
    });

    // Case c: the free times are still loading. Before a way is chosen the button shows, as before.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let mode: 'hold' | 'empty' | 'fail' | 'real' = 'hold';
    await page.route(SLOTS, async (route) => {
      if (mode === 'hold') {
        await gate;
        return route.fallback();
      }
      if (mode === 'empty') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ slots: [] }) });
      if (mode === 'fail') return route.abort('connectionreset');
      return route.fallback();
    });
    await page.goto('/portal/book', { waitUntil: 'domcontentloaded' });
    await chooseService(page, paid.name);
    await expect(press).toBeVisible();
    await page.getByRole('radio', { name: 'Face-to-face in Binondo' }).check();
    await expect(page.locator('#pb-slots')).toContainText('Finding free times…');
    await expect(submit).toHaveCount(0);
    await checkScreen(page, info, 'pb-05-s1-times-loading-no-continue', LEFT);
    release();
    await expect(times(page).first()).toBeVisible();
    await expect(press).toBeVisible();

    // Case d: no free times (PB-50 keeps its own Messenger and Call).
    mode = 'empty';
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await chooseService(page, paid.name);
    await page.getByRole('radio', { name: 'Face-to-face in Binondo' }).check();
    await expect(page.locator('#pb-slots')).toContainText('No free times in');
    await expect(submit).toHaveCount(0);
    await checkScreen(page, info, 'pb-06-s1-no-free-times-no-continue', LEFT);

    // Case e: the free times failed to load: the box's own Try again is the one main button.
    mode = 'fail';
    await page.goto('/portal/book', { waitUntil: 'networkidle' });
    await chooseService(page, paid.name);
    await page.getByRole('radio', { name: 'Face-to-face in Binondo' }).check();
    const failed = page.getByRole('alert').filter({ hasText: 'We couldn’t load the free times' });
    await expect(failed).toBeFocused();
    await expect(submit).toHaveCount(0);
    await expect(page.locator('main form .btn-primary')).toHaveCount(1);
    await expect(page.locator('main form .btn-primary')).toHaveText('Try again');
    await checkScreen(page, info, 'pb-07-s1-times-failed-no-continue', LEFT);
    mode = 'real';
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(times(page).first()).toBeVisible();
    await expect(press).toBeVisible();
    // With times on the page and none chosen, the button still asks for one.
    await press.click();
    await expect(page.locator('.err')).toContainText('Choose a time');
    await continueWithFirstTime(page);
  });
});

test.describe('A parent removes their own waiting payment screenshot (design/parent-booking/withdraw-proof.md; ADR 0057)', () => {
  const WITHDRAW = '**/api/v1/portal/seats/*/payment-proofs/withdraw';
  const REMOVE = (id: string) => `/portal/appointment/remove-proof?id=${id}`;

  test.beforeEach(async ({ page }, info) => {
    test.setTimeout(180_000);
    // The owner asked for phone pictures at 375 px.
    if (info.project.name === 'phone') await page.setViewportSize({ width: 375, height: 812 });
  });

  /** The parent's own upload, written as theirs: the database sets `source` from the uploader's role. */
  function ownProof(seatId: string, userId: string): string {
    return sql(
      `WITH p AS (INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method, reference_no) VALUES (:'s', :'u', 'gcash', 'SYN OWN 11') RETURNING id),
            i AS (INSERT INTO lfh.payment_proof (payment_id, content_type, image) SELECT p.id, 'image/png', decode(:'img', 'base64') FROM p RETURNING payment_id)
       SELECT payment_id FROM i;`,
      { s: seatId, u: userId, img: PICTURE.buffer.toString('base64') },
    );
  }
  const emails = (seatId: string): string => sql(`SELECT count(*) FROM lfh.notification WHERE participant_id = :'s';`, { s: seatId });
  const allEmails = (): string => sql(`SELECT count(*) FROM lfh.notification;`);

  async function paidSeat(page: Page, child = 'Mika') {
    const paid = makePaidType();
    const t = await therapistFor([paid.id]);
    const fam = await family([child]);
    giveConsent(fam.kids[child]!, fam.guardianId, paid.id);
    const s = seatFor(t, paid.id, fam.kids[child]!, fam.guardianId, weekdayAhead(9), '10:00');
    await signInParent(page, fam.email);
    return { ...s, fam, type: paid, therapist: t };
  }
  const heading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Remove your payment screenshot?' });

  test('the link on the appointment, the confirm page, Removing…, then "Your screenshot is removed" and upload again', async ({ page }, info) => {
    const problems = watchConsole(page);
    const s = await paidSeat(page);
    const mine = ownProof(s.seatId, s.fam.userId);
    const before = allEmails();
    const seatBefore = emails(s.seatId);

    // PP-60: only the last line of the payment card changes, and only for the parent's own screenshot.
    await page.goto(`/portal/appointment?id=${s.appointmentId}`, { waitUntil: 'networkidle' });
    const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Payment', exact: true }) });
    await expect(card).toContainText('Sent the wrong picture? Remove this screenshot');
    const link = card.getByRole('link', { name: 'Remove this screenshot' });
    await expect(link).toHaveAttribute('href', REMOVE(s.appointmentId));
    await expect(card).not.toContainText('and we’ll sort it out');
    await checkScreen(page, info, 'rp-01-appointment-remove-link', LEFT);
    await link.click();
    await page.waitForURL(`**${REMOVE(s.appointmentId)}`);

    // The confirm page (PP-61 to PP-68).
    await expect(heading(page)).toBeVisible();
    expect(await page.title()).toBe('Remove payment screenshot | Love Faith Hope');
    await expect(page.locator('.phead p')).toContainText(new RegExp(`^For Mika’s ${s.type.name.replace(/[()]/g, '\\$&')}, \\w{3} \\d{1,2} \\w{3} \\d{4}, 10:00 to 11:00 AM\\.`));
    await expect(page.getByRole('link', { name: 'Back to the appointment' }).first()).toHaveAttribute('href', `/portal/appointment?id=${s.appointmentId}`);
    const what = page.locator('section').filter({ has: page.getByRole('heading', { name: 'What happens' }) });
    await expect(what.getByRole('listitem')).toHaveText([
      'The clinic stops checking this screenshot.',
      'Your booking stays. It goes back to Waiting for payment.',
      'You can upload the right picture straight after.',
    ]);
    const main = page.getByRole('main');
    await expect(main).toContainText('This one still counts.');
    await expect(main).toContainText('A booking can take 3 screenshots. After you remove this one, you can send 2 more.');
    await expect(main).toContainText('The picture is deleted later, under the clinic’s rule for how long payment pictures are kept.');
    await expect(main.locator('.rp-small', { hasText: 'The picture is deleted later' }).locator('.flag')).toHaveText(['NEEDS CLINIC APPROVAL: PP-66', 'OPEN §16.59, clinic owner']);
    // No picture, method or reference number on this page (§5.26), and no reason is asked.
    await expect(main.locator('img, input, textarea, select')).toHaveCount(0);
    await expect(main).not.toContainText(/SYN OWN|GCash|gcash/);
    const nav = info.project.name === 'phone' ? null : page.getByRole('navigation', { name: 'Family menu' });
    if (nav) await expect(nav.getByRole('link', { name: 'Appointments' })).toHaveAttribute('aria-current', 'page');
    const remove = page.getByRole('button', { name: 'Remove screenshot' });
    const keep = page.getByRole('link', { name: 'Keep it' });
    await expect(keep).toHaveAttribute('href', `/portal/appointment?id=${s.appointmentId}`);
    for (const b of [remove, keep]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(52);
    if (info.project.name === 'phone') {
      // Stacked, full width, with room between them for a thumb.
      const [a, b] = [(await remove.boundingBox())!, (await keep.boundingBox())!];
      expect(b.y - (a.y + a.height)).toBeGreaterThanOrEqual(10);
      expect(a.width).toBeGreaterThan(300);
    }
    await checkScreen(page, info, 'rp-02-confirm', LEFT);

    // With the keyboard alone: the two buttons in order, each with a visible ring.
    await heading(page).focus();
    for (const name of ['Remove screenshot', 'Keep it']) {
      for (let i = 0; i < 6 && !(await page.locator(':focus').innerText().catch(() => '')).startsWith(name); i += 1) await page.keyboard.press('Tab');
      await expect(page.locator(':focus')).toHaveText(name);
      await expectVisibleFocus(page);
    }
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator(':focus')).toHaveText('Remove screenshot');

    // PP-69: sent once, said once; the button can't be pressed twice.
    let sends = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(WITHDRAW, async (route) => {
      sends += 1;
      await gate;
      await route.fallback();
    });
    await page.keyboard.press('Enter');
    const busy = page.getByRole('button', { name: 'Removing…' });
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Removing the screenshot.' })).toBeAttached();
    await busy.click({ force: true });
    await checkScreen(page, info, 'rp-03-removing', LEFT);
    release();

    // PP-70: back on the appointment, the banner in focus; the card is the built "Waiting for payment" one.
    await page.waitForURL(`**/portal/appointment?id=${s.appointmentId}`);
    const banner = page.getByRole('status').filter({ hasText: 'Your screenshot is removed' });
    await expect(banner).toBeFocused();
    await expect(banner).toContainText('The clinic won’t check it. Upload the right picture when you’re ready.');
    expect(sends).toBe(1);
    await expect(page.getByRole('heading', { name: 'Waiting for payment' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upload payment proof' })).toBeVisible();
    await expect(page.getByText('You can send 2 more screenshots for this booking.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Remove this screenshot' })).toHaveCount(0);
    expect(payments(s.seatId)).toBe('portal/withdrawn');
    expect(sql(`SELECT status::text FROM lfh.payment WHERE id = :'p';`, { p: mine })).toBe('withdrawn');
    // The booking stays as it was, and nobody is emailed (the owner's decision).
    expect(seatStatus(s.seatId)).toBe('pending');
    expect(allEmails()).toBe(before);
    expect(emails(s.seatId)).toBe(seatBefore);
    // Nothing about the screenshot in the address, the title or the device (§9.9).
    expect(page.url()).toMatch(/\/portal\/appointment\?id=[0-9a-f-]+$/);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/remov|screenshot|proof/i);
    await checkScreen(page, info, 'rp-04-removed', LEFT);
    await page.unroute(WITHDRAW);

    // The banner shows once; and opening the confirm page again finds nothing to press (PP-74).
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('Your screenshot is removed')).toHaveCount(0);
    await page.goto(REMOVE(s.appointmentId), { waitUntil: 'networkidle' });
    const already = page.getByRole('status').filter({ hasText: 'This screenshot was already removed' });
    await expect(already).toBeFocused();
    await expect(already).toContainText('There is nothing more to remove here.');
    await expect(already.getByRole('link', { name: 'Back to the appointment' })).toHaveClass(/btn-primary/);
    await expect(page.getByRole('button', { name: 'Remove screenshot' })).toHaveCount(0);
    await checkScreen(page, info, 'rp-05-already-removed', LEFT);
    expect(problems.filter((x) => !expectedNoise(x)), 'console errors').toEqual([]);
  });

  test('the last screenshot the booking can take: the warning first, then "can’t take another screenshot here"', async ({ page }, info) => {
    const s = await paidSeat(page);
    for (let i = 0; i < 2; i += 1) review(ownProof(s.seatId, s.fam.userId), 'rejected');
    ownProof(s.seatId, s.fam.userId);
    await page.goto(REMOVE(s.appointmentId), { waitUntil: 'networkidle' });
    const warn = page.locator('.warn-box').filter({ hasText: 'This is the last screenshot this booking can take.' });
    await expect(warn).toContainText('If you remove it, you can’t upload another one here. You would need to message or call us to finish the booking.');
    await expect(warn.getByRole('link', { name: 'Message us on Messenger' })).toBeVisible();
    await expect(page.getByText('This one still counts.')).toHaveCount(0);
    await checkScreen(page, info, 'rp-06-confirm-last-one', LEFT);
    await page.getByRole('button', { name: 'Remove screenshot' }).click();
    await page.waitForURL(`**/portal/appointment?id=${s.appointmentId}`);
    const banner = page.getByRole('status').filter({ hasText: 'Your screenshot is removed' });
    await expect(banner).toBeFocused();
    await expect(banner).toContainText('The clinic won’t check it. This booking can’t take another screenshot here, so message or call us to finish it.');
    await expect(page.getByRole('button', { name: 'Upload payment proof' })).toHaveCount(0);
    expect(payments(s.seatId)).toBe('portal/rejected,portal/rejected,portal/withdrawn');
    await checkScreen(page, info, 'rp-07-removed-none-left', LEFT);
  });

  test('no clear answer keeps the key and removes once; still working, too many tries and offline each say so', async ({ page, context }, info) => {
    const s = await paidSeat(page);
    ownProof(s.seatId, s.fam.userId);
    await page.goto(REMOVE(s.appointmentId), { waitUntil: 'networkidle' });
    const api = await scripted(page, WITHDRAW);

    // PP-80: offline, the button doesn't send.
    await context.setOffline(true);
    await expect(page.getByText('You’re offline.')).toBeVisible();
    await expect(page.getByRole('main')).toContainText('You’re offline. You can remove it when you’re back online.');
    const remove = page.getByRole('button', { name: 'Remove screenshot' });
    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    await remove.click({ force: true });
    expect(api.keys).toHaveLength(0);
    await shot(page, info, 'rp-08-offline', true, LEFT);
    await context.setOffline(false);
    await expect(page.getByText('You’re offline.')).toHaveCount(0);

    // PP-78: the first try is still running.
    api.next = { status: 409, code: 'request_in_progress' };
    await remove.click();
    const working = page.getByRole('status').filter({ hasText: 'Still working on it' });
    await expect(working).toBeFocused();
    await expect(working).toContainText('Please wait a moment, then press the button again. It won’t be removed twice.');
    await expect(working.locator('.ic').first()).toHaveClass('ic ic-clock');
    await checkScreen(page, info, 'rp-09-still-working', LEFT);
    await expect(remove).not.toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });

    // PP-79: too many tries.
    api.next = { status: 429, code: 'too_many_requests' };
    await remove.click();
    const wait = page.getByRole('status').filter({ hasText: 'Please wait a few minutes' });
    await expect(wait).toBeFocused();
    await expect(wait).toContainText('Then try again. Nothing was removed.');
    await checkScreen(page, info, 'rp-10-wait-a-few-minutes', LEFT);
    expect(payments(s.seatId)).toBe('portal/submitted');

    // PP-77: the reply is lost after the API removed it; the same key goes again and it is removed once.
    await page.unroute(WITHDRAW);
    const keys: string[] = [];
    let lost = false;
    await page.route(WITHDRAW, async (route) => {
      keys.push(route.request().headers()['idempotency-key'] ?? '');
      if (lost) return route.fallback();
      lost = true;
      await route.fetch();
      await route.abort('connectionreset');
    });
    await remove.click();
    const unsure = page.getByRole('alert').filter({ hasText: 'We couldn’t tell if it was removed' });
    await expect(unsure).toBeFocused();
    await expect(unsure).toContainText('Check your signal or Wi-Fi, then try again. It won’t be removed twice.');
    await expect(unsure.locator('.ic').first()).toHaveClass('ic ic-wifioff');
    const again = page.getByRole('button', { name: 'Try removing again' });
    await expect(again).toBeVisible();
    await expect(page.getByRole('link', { name: 'Keep it' })).toBeVisible();
    await checkScreen(page, info, 'rp-11-could-not-tell', LEFT);
    await again.click();
    // A repeat of the parent's own successful request is a success (PP-70), not "already removed".
    await page.waitForURL(`**/portal/appointment?id=${s.appointmentId}`);
    await expect(page.getByRole('status').filter({ hasText: 'Your screenshot is removed' })).toBeFocused();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(payments(s.seatId)).toBe('portal/withdrawn');
  });

  test('it changed while the page was open, or there is nothing to remove: a box in focus and no button (PP-72 to PP-76)', async ({ page }, info) => {
    const s = await paidSeat(page);
    const mine = ownProof(s.seatId, s.fam.userId);
    const none = async () => {
      await expect(page.getByRole('button', { name: /Remove screenshot|Try removing again/ })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'What happens' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Keep it' })).toHaveCount(0);
      await expect(heading(page)).toBeVisible();
    };

    // PP-72: the clinic approved it while the confirm page was open. The API refuses, the page reads again.
    await page.goto(REMOVE(s.appointmentId), { waitUntil: 'networkidle' });
    await expect(page.getByRole('button', { name: 'Remove screenshot' })).toBeVisible();
    review(mine, 'approved');
    sql(`UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = :'s';`, { s: s.seatId });
    await page.getByRole('button', { name: 'Remove screenshot' }).click();
    const approved = page.getByRole('status').filter({ hasText: 'The clinic already approved it' });
    await expect(approved).toBeFocused();
    await expect(approved).toContainText('Your booking is confirmed, so there is nothing to remove. If the picture was wrong, message us and we’ll sort it out.');
    await expect(approved.getByRole('link', { name: 'Back to the appointment' })).toHaveClass(/btn-primary/);
    await expect(approved.getByRole('link', { name: 'Message us on Messenger' })).toBeVisible();
    await none();
    expect(payments(s.seatId)).toBe('portal/approved');
    expect(seatStatus(s.seatId)).toBe('confirmed');
    await checkScreen(page, info, 'rp-12-already-approved', LEFT);

    // PP-73: not accepted.
    const b = await paidSeat(page, 'Gab');
    review(ownProof(b.seatId, b.fam.userId), 'rejected');
    await page.goto(REMOVE(b.appointmentId), { waitUntil: 'networkidle' });
    const checked = page.getByRole('status').filter({ hasText: 'The clinic already checked it' });
    await expect(checked).toBeFocused();
    await expect(checked).toContainText('It wasn’t accepted, so there is nothing to remove. Open the appointment to see why and to send another.');
    await none();
    await checkScreen(page, info, 'rp-13-already-checked', LEFT);

    // PP-75: a screenshot the clinic added is waiting, also after the parent's own was decided. Nothing of it shows.
    staffProof(b.seatId);
    await page.goto(REMOVE(b.appointmentId), { waitUntil: 'networkidle' });
    const clinic = page.getByRole('status').filter({ hasText: 'This one can’t be removed here' });
    await expect(clinic).toBeFocused();
    await expect(clinic).toContainText('The clinic added this screenshot to your booking from a message or email you sent. If it was the wrong picture, message us and we’ll sort it out.');
    await expect(clinic.getByRole('link', { name: 'Message us on Messenger' })).toHaveClass(/btn-primary/);
    await expect(clinic.getByRole('link', { name: 'Back to the appointment' })).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(/SYN STAFF|bank/i);
    await none();
    await checkScreen(page, info, 'rp-14-clinic-added', LEFT);
    // The appointment page keeps PP-05 for it, with no remove link (ADR 0047).
    await page.goto(`/portal/appointment?id=${b.appointmentId}`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Sent us the wrong picture?')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Remove this screenshot' })).toHaveCount(0);
    // And the API removes nothing of the clinic's, whatever the page does.
    const direct = await page.request.post(`/api/v1/portal/seats/${b.seatId}/payment-proofs/withdraw`, {
      data: {},
      headers: { 'Idempotency-Key': randomUUID(), 'Content-Type': 'application/json', Origin: new URL(page.url()).origin },
    });
    expect(direct.status()).toBe(409);
    expect(payments(b.seatId)).toBe('portal/rejected,staff/submitted');

    // PP-76: no screenshot at all; and a cancelled booking.
    const c = await paidSeat(page, 'Rina');
    await page.goto(REMOVE(c.appointmentId), { waitUntil: 'networkidle' });
    const nothing = page.getByRole('status').filter({ hasText: 'There is no screenshot to remove here' });
    await expect(nothing).toBeFocused();
    await expect(nothing).toContainText('Open the appointment to see where your booking stands.');
    await none();
    await checkScreen(page, info, 'rp-15-nothing-to-remove', LEFT);
    ownProof(c.seatId, c.fam.userId);
    sql(`UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE id = :'s';
         UPDATE lfh.appointment SET status = 'cancelled' WHERE id = :'a' AND status <> 'cancelled';`, { s: c.seatId, a: c.appointmentId });
    await page.goto(REMOVE(c.appointmentId), { waitUntil: 'networkidle' });
    await expect(page.getByRole('status').filter({ hasText: 'There is no screenshot to remove here' })).toBeFocused();
    await none();
  });

  test('cases 1 and 15: another family’s appointment, an unknown one and no ID all look the same, and nothing is removed', async ({ page }, info) => {
    const other = await paidSeat(page, 'Lia');
    ownProof(other.seatId, other.fam.userId);
    // Signed in as a different parent now.
    await page.context().clearCookies();
    const me = await paidSeat(page, 'Mika');
    const texts: string[] = [];
    for (const q of [`?id=${other.appointmentId}`, `?id=${randomUUID()}`, '']) {
      await page.goto(`/portal/appointment/remove-proof${q}`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { name: 'We couldn’t find this appointment' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Remove screenshot' })).toHaveCount(0);
      texts.push(await page.getByRole('main').innerText());
    }
    expect(new Set(texts).size).toBe(1);
    await expect(page.getByRole('main')).not.toContainText('Lia');
    await checkScreen(page, info, 'rp-16-not-found', LEFT);
    // Through the API with the other family's seat ID: the same "not found", and their screenshot still waits.
    const res = await page.request.post(`/api/v1/portal/seats/${other.seatId}/payment-proofs/withdraw`, {
      data: {},
      headers: { 'Idempotency-Key': randomUUID(), 'Content-Type': 'application/json', Origin: new URL(page.url()).origin },
    });
    expect(res.status()).toBe(404);
    expect(payments(other.seatId)).toBe('portal/submitted');
    expect(payments(me.seatId)).toBe('none');
  });

  test('the clinic sees why the booking is back: the "removed by the family" row note and the review page (SU-80 to SU-83)', async ({ page: parentPage, browser }, info) => {
    const s = await paidSeat(parentPage);
    /** The family removes their waiting screenshot, through the API as the page does. */
    const removeOwn = async () => {
      const res = await parentPage.request.post(`/api/v1/portal/seats/${s.seatId}/payment-proofs/withdraw`, {
        data: {},
        headers: { 'Idempotency-Key': randomUUID(), 'Content-Type': 'application/json', Origin: new URL(parentPage.url()).origin },
      });
      expect(res.status()).toBe(200);
    };
    const first = ownProof(s.seatId, s.fam.userId);
    await removeOwn();
    const surname = sql(`SELECT family_name FROM lfh.client WHERE id = :'c';`, { c: s.fam.kids.Mika! });
    const staff = await browser.newContext({ viewport: parentPage.viewportSize() ?? undefined, isMobile: info.project.name === 'phone', hasTouch: info.project.name === 'phone' });
    await ownClientIp(staff);
    const page = await staff.newPage();
    await signInStaff(page, await createStaff('coordinator'));

    // SU-80: back under "No proof yet", with the reason.
    await page.goto('/staff/payments', { waitUntil: 'networkidle' });
    const found = async () => {
      await page.getByLabel('Find a family').fill(surname);
      await expect(page.getByRole('link', { name: new RegExp(`^Add payment screenshot for Mika ${surname}`) })).toBeVisible();
      await expect(page.locator('.pp-note')).toHaveCount(1);
    };
    await found();
    await expect(page.locator('.pp-note')).toHaveText('1 screenshot removed by the family. 2 more allowed.');
    await checkScreen(page, info, 'rp-17-clinic-list-removed-by-the-family', LEFT);

    // SU-82: the review page of the removed screenshot says what happened, with nothing to approve or reject.
    await page.goto(`/staff/payments?proof=${first}`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Removed by the family').first()).toBeVisible();
    await expect(page.getByText('The family removed this screenshot before it was reviewed, so there is nothing to approve or reject here.')).toBeVisible();
    await expect(page.getByText('This proof was already reviewed')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Approve|^Reject/ })).toHaveCount(0);
    await checkScreen(page, info, 'rp-18-clinic-review-removed', LEFT);

    // SU-81: one not accepted and one removed.
    review(ownProof(s.seatId, s.fam.userId), 'rejected');
    await page.goto('/staff/payments', { waitUntil: 'networkidle' });
    await found();
    await expect(page.locator('.pp-note')).toHaveText('1 not accepted, 1 removed by the family. 1 more allowed.');

    // SU-83: the family removes it while the coordinator has the review page open, then Approve is pressed.
    const live = ownProof(s.seatId, s.fam.userId);
    await page.goto(`/staff/payments?proof=${live}`, { waitUntil: 'networkidle' });
    const approve = page.getByRole('button', { name: 'Approve and confirm seat' });
    await expect(approve).toBeVisible();
    await removeOwn();
    await approve.click();
    await expect(page.getByText('This proof isn’t waiting for review any more')).toBeVisible();
    await expect(page.getByRole('main')).toContainText('Someone reviewed it a moment ago, the family removed it, or the booking changed. Nothing was changed by you. Its status is shown below.');
    await checkScreen(page, info, 'rp-19-clinic-review-removed-meanwhile', LEFT);
    // Removing never confirms or cancels the seat, and the refused approval confirmed nothing (case 16).
    expect(seatStatus(s.seatId)).toBe('pending');
    expect(payments(s.seatId)).toBe('portal/withdrawn,portal/rejected,portal/withdrawn');
    await staff.close();
  });
});
