import { type Page, type TestInfo, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { createParent, createStaff, ownClientIp, sql } from './account-kit';
import { tab } from './children-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';
import { phoneAt375 } from './leftovers-kit';
import { type TherapistAccount, createTherapist, manilaDate, setUsualHours, signInStaff } from './schedule-kit';

// The staff payment screenshot upload in the browser (design/staff-proof-upload/spec.md, Option B with Option
// A's button; ADR 0046 Decision 3, ADR 0047), end to end against the test database: the No proof yet list, the
// add form with its checks, errors and success, the session panel's button, and the review step (open a proof,
// see the picture, reject with a reason, approve and confirm, a refused approval; SKILL.md §5.25, §5.26).
// Synthetic families and a synthetic picture only (SKILL.md §1.3, §12.12). Screenshots go to
// qa/dev-screens/staff-proof-upload (§15.12).

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/staff-proof-upload', import.meta.url));
const LEFT = fileURLToPath(new URL('../../../qa/dev-screens/launch-2-leftovers', import.meta.url));

test.beforeEach(async ({ context }) => {
  await ownClientIp(context);
});

// ---- a synthetic "success screen" picture: a tall PNG with a few grey bars, no text ----

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

function receiptPng(): Buffer {
  const w = 240;
  const h = 420;
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y += 1) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x += 1) {
      const bar = (y > 60 && y < 90 && x > 90 && x < 150) || (y % 60 > 40 && y % 60 < 48 && x > 30 && x < 210 && y > 140);
      const head = y < 40;
      const v = head ? [0x26, 0x3a, 0x4f] : bar ? [0xb8, 0xc4, 0xc9] : [0xee, 0xf1, 0xf2];
      row.set(v, 1 + x * 3);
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
    chunk('tEXt', Buffer.from('Comment\0synthetic-device-note', 'latin1')),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const PICTURE = { name: 'synthetic-receipt.png', mimeType: 'image/png', buffer: receiptPng() };
const PDF = { name: 'synthetic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n% synthetic\n') };

// ---- synthetic data ----

let typeNo = 0;
/** A paid copy of Speech Therapy (requires_payment), so its seats wait for payment. Made before the therapist, who delivers every type. */
function makePaidType(): string {
  typeNo += 1;
  return sql(
    `INSERT INTO lfh.booking_type (code, name, online_allowed, face_to_face_allowed, duration_online_min, duration_face_to_face_min, min_clients,
       max_clients, distinct_families_required, booking_mode, requires_eligibility, min_lead_time, max_advance, cancel_window,
       requires_payment, slot_step_min, rules_approved_by_user_id, rules_approved_at)
     SELECT :'code', :'name', online_allowed, face_to_face_allowed, duration_online_min, duration_face_to_face_min, min_clients, max_clients,
            distinct_families_required, booking_mode, false, min_lead_time, max_advance, cancel_window, true, slot_step_min,
            rules_approved_by_user_id, rules_approved_at
     FROM lfh.booking_type WHERE code = 'speech_therapy' RETURNING id;`,
    { code: `pay_${randomUUID().slice(0, 8)}_${typeNo}`, name: 'Paid sessions (synthetic)' },
  );
}

const letters = (n: number) => String(n).replace(/\d/g, (d) => 'klmnopqrst'[Number(d)]!);
let familyNo = 0;
/**
 * A family without an account, with an online seat that needs payment in the therapist's calendar. The contact has an
 * email address unless `email` is false.
 */
function seatFor(t: TherapistAccount, typeId: string, parentFirst: string, childFirst: string, date: string, time: string, o: { email?: boolean } = {}) {
  familyNo += 1;
  const surname = `Halimbawa${letters(familyNo)}${letters(Math.floor(Math.random() * 1e6))}`;
  const out = sql(
    `WITH co AS (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid'),
          g AS (INSERT INTO lfh.guardian (full_name, mobile_phone, contact_email, created_by_user_id)
                SELECT :'parent', '+15550119876', nullif(:'email', ''), co.id FROM co RETURNING id),
          c AS (INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
                SELECT :'child', :'surname', ((now() AT TIME ZONE 'Asia/Manila')::date - interval '4 years 1 month')::date, co.id FROM co RETURNING id),
          l AS (INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
                SELECT g.id, c.id, 'mother', 'confirmed', co.id, co.id, now() FROM g, c, co RETURNING 1),
          tc AS (INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
                 SELECT c.id, :'type', g.id, s.current_consent_version, 'recorded_by_staff', co.id FROM c, g, co, lfh.clinic_setting s, l RETURNING id, client_id, guardian_id),
          a AS (INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
                SELECT :'type', :'t'::uuid, 'online', tstzrange(:'start'::timestamptz, :'start'::timestamptz + interval '60 minutes'), co.id FROM co RETURNING id),
          p AS (INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                SELECT a.id, tc.client_id, tc.guardian_id, co.id, tc.id FROM a, tc, co RETURNING id)
     SELECT p.id || ' ' || a.id FROM p, a;`,
    { email: o.email === false ? '' : `${surname.toLowerCase()}@example.invalid`, parent: `${parentFirst} ${surname}`, child: childFirst, surname, type: typeId, t: t.therapistId, start: `${date}T${time}:00+08:00` },
  );
  const [seatId, appointmentId] = out.split(' ');
  return { seatId: seatId!, appointmentId: appointmentId!, surname, child: `${childFirst} ${surname}`, parent: `${parentFirst} ${surname}` };
}

function paymentOf(seatId: string): string {
  return sql(
    `SELECT coalesce(string_agg(source::text || '/' || status::text || '/' || (uploaded_by_user_id IS NOT NULL)::text, ','), 'none')
     FROM lfh.payment WHERE participant_id = :'s';`,
    { s: seatId },
  );
}

/** A waiting proof written on the owner login; the database sets `source` from the uploader's role. */
function proofFor(seatId: string, uploaderId: string, method: 'gcash' | 'bank_transfer', ref: string): string {
  return sql(
    `WITH p AS (INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method, reference_no)
                VALUES (:'s', :'u', :'m', nullif(:'r', '')) RETURNING id),
          i AS (INSERT INTO lfh.payment_proof (payment_id, content_type, image) SELECT p.id, 'image/png', decode(:'img', 'base64') FROM p RETURNING payment_id)
     SELECT payment_id FROM i;`,
    { s: seatId, u: uploaderId, m: method, r: ref, img: PICTURE.buffer.toString('base64') },
  );
}

/** Gives the seat's guardian a portal account; from then on the clinic writes to the account's address (guardian_email_or_acct). */
function linkAccount(seatId: string, userId: string): void {
  sql(`UPDATE lfh.guardian SET user_id = :'u', contact_email = NULL WHERE id = (SELECT guardian_id FROM lfh.appointment_participant WHERE id = :'s');`, { s: seatId, u: userId });
}

function proofState(paymentId: string): string {
  return sql(`SELECT status::text || '/' || coalesce(reject_reason::text, '-') FROM lfh.payment WHERE id = :'p';`, { p: paymentId });
}

function imageViews(paymentId: string): number {
  return Number(sql(`SELECT count(*) FROM audit.access_log WHERE payment_id = :'p' AND resource = 'payment_proof' AND outcome = 'allowed';`, { p: paymentId }));
}

function confirmations(seatId: string): number {
  return Number(
    sql(`SELECT count(*) FROM lfh.notification WHERE participant_id = :'s' AND channel = 'email' AND kind IN ('booking_confirmed', 'seat_confirmed');`, {
      s: seatId,
    }),
  );
}

function seatStatus(seatId: string): string {
  return sql(`SELECT status::text FROM lfh.appointment_participant WHERE id = :'s';`, { s: seatId });
}

/** A weekday of its own per project, inside the sample booking window. */
function dayFor(info: TestInfo): string {
  let offset = info.project.name === 'phone' ? 6 : 10;
  for (;;) {
    const d = manilaDate(offset);
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return d;
    offset += 1;
  }
}

// ---- checks shared with the booking screens ----

async function noSidewaysScroll(page: Page, label: string): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${label}: page scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
}

/** Every visible button, link-button, tab, picker and form control in main is at least 44 × 44 px (SKILL.md §13.4). */
async function expectTargets(page: Page): Promise<void> {
  const small = await page.evaluate(() => {
    const out: string[] = [];
    const root = document.querySelector('main');
    if (!root) return ['no main'];
    for (const el of root.querySelectorAll<HTMLElement>('button, a.btn, a.link-btn, [role=tab], input:not([type=checkbox]):not([type=radio]):not([type=file]), .radio label, .pp-drop, label.btn')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.height < 44 || r.width < 44) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, 'targets under 44 x 44 px').toEqual([]);
}

/** The focused element, or the box that shows its focus (radio label, picker), has a visible ring. */
async function expectVisibleFocus(page: Page): Promise<void> {
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return 'none';
    const host = el.matches('.radio input') ? el.nextElementSibling : el.matches('.pp-file') ? (el.parentElement?.querySelector('.pp-drop, .pp-again') ?? el) : el;
    const s = getComputedStyle(el);
    const hs = getComputedStyle(host as Element);
    return s.outlineStyle !== 'none' ? s.outlineStyle : hs.outlineStyle !== 'none' ? hs.outlineStyle : s.boxShadow;
  });
  expect(ring, 'focus ring').not.toBe('none');
}

async function checkScreen(page: Page, info: TestInfo, name: string): Promise<void> {
  await noSidewaysScroll(page, name);
  await expectTargets(page);
  await expectNoAxeViolations(page);
  await shot(page, info, name, true, SHOTS);
}

test.describe('Payment proofs: add a family’s screenshot (ADR 0047)', () => {
  test('b-list to b-added: list, search, form checks, keyboard, add; the seat stays waiting; then waiting and review', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const typeId = makePaidType();
    const office = await createTherapist('coordinator', 'Coordinator Test C. (synthetic)');
    setUsualHours(office);
    const day = dayFor(info);
    const fam = seatFor(office, typeId, 'Ana', 'Mika', day, '10:00');
    const other = seatFor(office, typeId, 'Joy', 'Lia', day, '14:00');
    await signInStaff(page, office);

    // The menu item opens the list on the No proof yet tab (SU-01).
    if (info.project.name === 'phone') {
      await page.getByRole('button', { name: 'Menu' }).click();
      await page.locator('#staff-drawer').getByRole('link', { name: /Payment proofs/ }).click();
    } else {
      await page.locator('.s-side').getByRole('link', { name: /Payment proofs/ }).click();
    }
    await page.waitForURL('**/staff/payments');
    await expect(page.locator('h1')).toHaveText('Payment proofs');
    await expect(page.getByRole('tab', { name: /No proof yet/ })).toHaveAttribute('aria-selected', 'true');
    await page.getByLabel('Find a family').fill(fam.surname);
    const addBtn = page.getByRole('link', { name: new RegExp(`^Add payment screenshot for ${fam.child}, `) });
    await expect(addBtn).toBeVisible();
    await expect(page.getByText('No portal account').first()).toBeVisible();
    await expect(page.getByText('OPEN §16.58')).toBeVisible();
    await page.getByLabel('Find a family').fill(`${fam.surname.slice(0, 12)}`);
    await expect(addBtn).toBeVisible();
    await checkScreen(page, info, 'b-01-no-proof-yet-list');

    // Tabs by keyboard: arrow keys move between them (APG tabs).
    await page.getByRole('tab', { name: /No proof yet/ }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: /To review/ })).toBeFocused();
    await expect(page.getByRole('tab', { name: /To review/ })).toHaveAttribute('aria-selected', 'true');
    await expectVisibleFocus(page);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: /No proof yet/ })).toHaveAttribute('aria-selected', 'true');

    // b-add: the form for this one seat.
    await page.getByLabel('Find a family').fill(fam.surname);
    await addBtn.click();
    await page.waitForURL(`**/staff/payments/add?seat=${fam.seatId}&from=list`);
    await expect(page.locator('h1')).toHaveText('Add payment screenshot');
    await expect(page.locator('.pp-seat')).toContainText(fam.child);
    await expect(page.locator('.pp-seat')).toContainText(`Parent: ${fam.parent}`);
    await expect(page.getByText('NEEDS CLINIC APPROVAL: §16.79')).toBeVisible();
    await checkScreen(page, info, 'b-02-add-empty');

    // Nothing chosen: the summary takes focus and links to each field (SU-50, SU-53, SU-54).
    await page.getByRole('button', { name: 'Add to Mika’s seat' }).click();
    const summary = page.locator('.err-summary');
    await expect(summary).toBeFocused();
    await expect(summary).toContainText('Choose how the family paid');
    await expect(summary).toContainText('Choose the screenshot');

    // A PDF is refused in the browser (SU-51); nothing is sent.
    await page.locator('#pp-file').setInputFiles(PDF);
    await expect(page.getByText('This file is a PDF. Choose a PNG, JPG or WebP picture.')).toBeVisible();
    await page.getByRole('button', { name: 'Add to Mika’s seat' }).click();
    await expect(summary).toContainText('The file is a PDF: choose a picture');
    await shot(page, info, 'b-06-error-wrong-file-type', true, SHOTS);
    expect(paymentOf(fam.seatId)).toBe('none');

    // b-filled: picture, method by keyboard, reference. No file name shows anywhere.
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await expect(page.getByText(/^PNG picture, \d+ KB$/)).toBeVisible();
    await expect(page.getByText('It is from Ana’s family (the name or number on it).')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('synthetic-receipt');
    await page.locator('#pp-m-gcash').focus();
    await page.keyboard.press('Space');
    await expectVisibleFocus(page);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#pp-m-bank')).toBeChecked();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#pp-m-gcash')).toBeChecked();
    await page.getByLabel('Reference number (optional)').fill('SYN 0000 2901');
    await page.locator('#pp-file').focus();
    await expectVisibleFocus(page);
    await expect(page.locator('.err-summary')).toHaveCount(0);
    await checkScreen(page, info, 'b-03-add-picture-chosen');

    // b-added: focus on the heading; the seat is still waiting; nothing confirmed or emailed.
    await page.getByRole('button', { name: 'Add to Mika’s seat' }).click();
    const done = page.getByRole('heading', { name: 'Screenshot added to Mika’s seat' });
    await expect(done).toBeFocused();
    // The tab title names nobody (browser history keeps it); the heading names the child.
    await expect(page).toHaveTitle('Screenshot added, staff | Love Faith Hope');
    await expect(page.getByText('Mika’s seat is still waiting for payment. Nothing is confirmed yet, and Ana hasn’t been emailed.')).toBeVisible();
    await expect(page.locator('.pp-done img')).toHaveCount(0);
    expect(paymentOf(fam.seatId)).toBe('staff/submitted/true');
    expect(seatStatus(fam.seatId)).toBe('pending');
    await checkScreen(page, info, 'b-05-added-waiting-review');

    // b-err-waiting: the same seat again says a screenshot already waits (SU-59).
    await page.goto(`/staff/payments/add?seat=${fam.seatId}&from=list`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'A screenshot is already waiting for review' })).toBeFocused();
    await expect(page.getByText(/added by staff, /)).toBeVisible();
    await expect(page.getByText(/You can add another only if you reject it\./)).toBeVisible();
    await checkScreen(page, info, 'b-10-error-proof-already-waiting');

    // s-review: "Review the waiting one" opens that proof, which says who added it and the check-the-bank note
    // (SU-70, SU-71); To review lists it the same way.
    await page.getByRole('link', { name: 'Review the waiting one' }).click();
    await page.waitForURL('**/staff/payments?proof=*');
    await expect(page.locator('h1')).toHaveText('Mika’s payment proof');
    await expect(page).toHaveTitle('Payment proof, staff | Love Faith Hope');
    await expect(page.locator('.pp-facts')).toContainText('You, from a message or email,');
    await expect(page.locator('.pp-lead')).toContainText('You added this screenshot yourself.');
    await expect(page.locator('.pp-lead')).toContainText('find the payment in the clinic’s GCash or bank history');
    await checkScreen(page, info, 's-01-review-shows-staff-added');
    await page.getByRole('button', { name: 'All proofs' }).click();
    await expect(page.getByRole('tab', { name: /To review/ })).toHaveAttribute('aria-selected', 'true');
    const card = page.locator('.pp-review li').filter({ hasText: fam.child });
    await expect(card).toContainText('You, from a message or email,');
    await expect(card).toContainText('You added this screenshot yourself.');
    await expect(page.getByText(/come in a later update/)).toHaveCount(0);

    // The connection drops while sending (SU-56): the picture and answers stay. A changed answer (the reference
    // number) is a new attempt with a new Idempotency-Key; a retry with unchanged answers keeps the key, and
    // exactly one screenshot is added (§11.5; Guardian run 2, P-1).
    await page.goto(`/staff/payments/add?seat=${other.seatId}&from=list`, { waitUntil: 'networkidle' });
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await page.getByRole('radio', { name: 'Bank transfer' }).check();
    const keys: string[] = [];
    await page.route('**/api/v1/staff/seats/*/payment-proofs', async (route) => {
      keys.push(route.request().headers()['idempotency-key'] ?? '');
      if (keys.length <= 2) await route.abort();
      else await route.continue();
    });
    await page.getByRole('button', { name: 'Add to Lia’s seat' }).click();
    await expect(page.getByRole('heading', { name: 'We couldn’t tell if the screenshot was added' })).toBeFocused();
    await expect(page.getByText(/The picture and your answers are still here/)).toBeVisible();
    await expect(page.getByText(/^PNG picture/)).toBeVisible();
    await shot(page, info, 'b-11-error-connection', true, SHOTS);
    await page.getByLabel('Reference number (optional)').fill('SYN 0000 3300'); // a changed answer
    await page.getByRole('button', { name: 'Add to Lia’s seat' }).click();
    await expect.poll(() => keys.length).toBe(2);
    await expect(page.getByRole('heading', { name: 'We couldn’t tell if the screenshot was added' })).toBeFocused();
    await page.getByRole('button', { name: 'Add to Lia’s seat' }).click(); // unchanged answers
    await expect(page.getByRole('heading', { name: 'Screenshot added to Lia’s seat' })).toBeFocused();
    await page.unroute('**/api/v1/staff/seats/*/payment-proofs');
    expect(keys).toHaveLength(3);
    expect(keys[1], 'a changed reference number is a new attempt').not.toBe(keys[0]);
    expect(keys[2], 'a retry with unchanged answers keeps the key').toBe(keys[1]);
    expect(paymentOf(other.seatId)).toBe('staff/submitted/true');

    // A busy server (503) has its own words and a flag; nothing is added and the key is kept for the retry.
    const third = seatFor(office, typeId, 'Rosa', 'Nina', day, '15:00');
    await page.goto(`/staff/payments/add?seat=${third.seatId}&from=list`, { waitUntil: 'networkidle' });
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await page.getByRole('radio', { name: 'GCash' }).check();
    const busyKeys: string[] = [];
    await page.route('**/api/v1/staff/seats/*/payment-proofs', async (route) => {
      busyKeys.push(route.request().headers()['idempotency-key'] ?? '');
      if (busyKeys.length === 1) await route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{"code":"try_again","status":503}' });
      else await route.continue();
    });
    await page.getByRole('button', { name: 'Add to Nina’s seat' }).click();
    await expect(page.getByRole('heading', { name: 'Please try again in a moment' })).toBeFocused();
    await expect(page.getByText(/The system is busy right now/)).toBeVisible();
    await expect(page.getByText('NEEDS CLINIC APPROVAL: upload error wording (SU-65)')).toBeVisible();
    await page.getByRole('button', { name: 'Add to Nina’s seat' }).click();
    await expect(page.getByRole('heading', { name: 'Screenshot added to Nina’s seat' })).toBeFocused();
    await page.unroute('**/api/v1/staff/seats/*/payment-proofs');
    expect(busyKeys[1], 'a retry after 503 keeps the key').toBe(busyKeys[0]);
    expect(paymentOf(third.seatId)).toBe('staff/submitted/true');

    expect(problems.filter((p) => !p.includes('net::ERR_FAILED') && !p.includes('Failed to fetch') && !p.includes('status of 503')), 'console').toEqual([]);
  });

  test('an unsure 422: the seat read again decides; a failed re-read says so; a cancelled seat shows its closed state (§13.10)', async ({ page }, info) => {
    const problems = watchConsole(page);
    const typeId = makePaidType();
    const office = await createTherapist('coordinator', 'Coordinator Test U. (synthetic)');
    setUsualHours(office);
    const day = dayFor(info);
    const a = seatFor(office, typeId, 'Ana', 'Mika', day, '09:00');
    const b = seatFor(office, typeId, 'Joy', 'Lia', day, '11:00');
    await signInStaff(page, office);
    const unsure = '{"code":"idempotency_key_reused","status":422}';

    // The re-read fails: the form can't say whether it was added.
    await page.goto(`/staff/payments/add?seat=${a.seatId}&from=list`, { waitUntil: 'networkidle' });
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await page.getByRole('radio', { name: 'GCash' }).check();
    await page.route('**/api/v1/staff/seats/*/payment-proofs', (route) => route.fulfill({ status: 422, contentType: 'application/problem+json', body: unsure }));
    await page.route('**/api/v1/staff/seats/*/payment', (route) => route.abort());
    await page.getByRole('button', { name: 'Add to Mika’s seat' }).click();
    await expect(page.getByRole('heading', { name: 'We couldn’t tell if the screenshot was added' })).toBeFocused();
    await expect(page.getByText(/Look in To review first\. If the screenshot isn’t there, open the seat from No proof yet and add it again\./)).toBeVisible();
    await expect(page.getByText(/no screenshot is waiting on it/)).toHaveCount(0);
    await expect(page.getByText('NEEDS CLINIC APPROVAL: upload error wording (SU-67)')).toBeVisible();
    await page.unroute('**/api/v1/staff/seats/*/payment');
    expect(paymentOf(a.seatId)).toBe('none');

    // The seat was cancelled meanwhile: the re-read shows it, so the form shows the cancelled state.
    await page.goto(`/staff/payments/add?seat=${b.seatId}&from=list`, { waitUntil: 'networkidle' });
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await page.getByRole('radio', { name: 'GCash' }).check();
    sql(`UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE id = :'s';`, { s: b.seatId });
    sql(`UPDATE lfh.appointment SET status = 'cancelled' WHERE id = :'a' AND status <> 'cancelled';`, { a: b.appointmentId });
    await page.getByRole('button', { name: 'Add to Lia’s seat' }).click();
    await expect(page.getByRole('heading', { name: 'This session was cancelled' })).toBeFocused();
    await expect(page.locator('.pp-alert')).toContainText(/Lia’s .+ session was cancelled, so this seat can’t take a screenshot now\./); // SU-58
    await expect(page.locator('.pp-alert')).toContainText('NEEDS CLINIC APPROVAL: wording (SU-58)');
    await expect(page.getByText(/wasn’t added|Nothing was/)).toHaveCount(0);
    await expect(page.getByText(/no screenshot is waiting on it/)).toHaveCount(0);
    await page.unroute('**/api/v1/staff/seats/*/payment-proofs');
    expect(paymentOf(b.seatId)).toBe('none');
    expect(problems.filter((p) => !p.includes('status of 422') && !p.includes('net::ERR_FAILED') && !p.includes('Failed to fetch')), 'console').toEqual([]);
  });

  test('a-panel: the session panel offers the add button to the office, opening the form for that seat', async ({ page }, info) => {
    const problems = watchConsole(page);
    const typeId = makePaidType();
    const office = await createTherapist('admin', 'Admin Test A. (synthetic)');
    setUsualHours(office);
    const day = dayFor(info);
    const fam = seatFor(office, typeId, 'Rina', 'Paolo', day, '09:00');
    await signInStaff(page, office);
    await page.goto(`/staff/calendar?view=day&date=${day}`, { waitUntil: 'networkidle' });
    await page.locator('button.sess').filter({ hasText: 'Paolo' }).first().click();
    const add = page.getByRole('link', { name: /^Add payment screenshot for Paolo, / });
    await expect(add).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, 'a-01-session-panel-add-button', false, SHOTS);
    await add.click();
    await page.waitForURL(`**/staff/payments/add?seat=${fam.seatId}&from=session`);
    await expect(page.getByRole('link', { name: 'Back to the session' })).toHaveAttribute('href', `/staff/calendar?view=day&date=${day}`);
    await expect(page.locator('.pp-seat')).toContainText(fam.child);
    expect(problems, 'console').toEqual([]);
  });

  test('a therapist gets “You can’t do this” and no list; the calendar panel shows no add button', async ({ page }, info) => {
    const problems = watchConsole(page);
    const typeId = makePaidType();
    const t = await createTherapist('therapist', 'Liza T. (synthetic)');
    setUsualHours(t);
    const day = dayFor(info);
    seatFor(t, typeId, 'Ben', 'Nico', day, '11:00');
    await signInStaff(page, t);
    await page.goto('/staff/payments', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'You can’t do this' })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    await page.goto(`/staff/calendar?view=day&date=${day}`, { waitUntil: 'networkidle' });
    await page.locator('button.sess').filter({ hasText: 'Nico' }).first().click();
    await expect(page.getByText(/gets no Join button/)).toBeVisible();
    await expect(page.getByRole('link', { name: /Add payment screenshot/ })).toHaveCount(0);
    expect(problems, 'console').toEqual([]);
  });
});

test.describe('Payment proofs: review, approve and reject (SKILL.md §5.25, §5.26; ADR 0047 Decisions 4, 5)', () => {
  test('review-*: To review, the viewer, full size, reject with a reason, approve and confirm, a refused approval', async ({ page }, info) => {
    test.setTimeout(180_000);
    const problems = watchConsole(page);
    const typeId = makePaidType();
    const office = await createTherapist('coordinator', 'Coordinator Test R. (synthetic)');
    setUsualHours(office);
    const day = dayFor(info);
    const mika = seatFor(office, typeId, 'Ana', 'Mika', day, '08:00');
    const sofia = seatFor(office, typeId, 'Carla', 'Sofia', day, '12:00');
    const paolo = seatFor(office, typeId, 'Dani', 'Paolo', day, '16:00');
    const parent = await createParent();
    linkAccount(mika.seatId, parent.id);
    const pMika = proofFor(mika.seatId, parent.id, 'gcash', 'SYN 0000 7701');
    const pSofia = proofFor(sofia.seatId, office.id, 'bank_transfer', '');
    const pPaolo = proofFor(paolo.seatId, office.id, 'gcash', '');
    await signInStaff(page, office);

    // review-01: To review, each proof with its Review button; no "later update" line any more.
    await page.goto('/staff/payments?tab=review', { waitUntil: 'networkidle' });
    const mikaCard = page.locator('.pp-review li').filter({ hasText: mika.child });
    await expect(mikaCard).toContainText(`${mika.parent}, in the portal,`);
    await expect(page.getByText(/come in a later update/)).toHaveCount(0);
    await checkScreen(page, info, 'review-01-to-review-list');

    // review-02: the viewer. The picture comes from /api/v1 only, and each view is in the access log.
    await mikaCard.getByRole('link', { name: 'Review Mika’s proof' }).click();
    await page.waitForURL(`**/staff/payments?proof=${pMika}`);
    await expect(page.locator('h1')).toHaveText('Mika’s payment proof');
    const img = page.locator('img.pp-img');
    await expect(img).toHaveAttribute('src', `/api/v1/staff/payments/${pMika}/image`);
    await expect(img).toHaveAttribute('alt', `Payment screenshot sent by ${mika.parent}`);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(240);
    await expect(page.locator('.pp-facts')).toContainText('SYN 0000 7701');
    await expect(page.locator('.pp-facts')).toContainText(`${mika.parent}, in the portal,`);
    await expect(page.locator('.pp-lead')).toHaveCount(0);
    await expect(page.getByText('Opening this proof is recorded in the access log.')).toBeVisible();
    await expect(page.getByText('Approving confirms Mika’s seat and emails Ana.')).toBeVisible();
    await expect(page.getByText('Screenshot 1 of 1 for this seat')).toBeVisible();
    expect(imageViews(pMika)).toBeGreaterThanOrEqual(1);
    await checkScreen(page, info, 'review-02-proof-viewer');

    // Full size by keyboard: a dialog; Esc closes it and focus returns to the button.
    const fullBtn = page.getByRole('button', { name: 'Full size' });
    await fullBtn.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(fullBtn).toBeFocused();
    await expectVisibleFocus(page);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Payment screenshot, full size' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(fullBtn).toBeFocused();

    // review-03: reject needs a reason from the list; the parent's text shows before sending.
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    await page.waitForURL('**step=reject');
    await expect(page.locator('h1')).toHaveText('Reject Mika’s proof');
    await expect(page.getByText('NEEDS CLINIC APPROVAL: reason list')).toBeVisible();
    await page.getByRole('button', { name: 'Reject and tell the family' }).click();
    await expect(page.getByText('Choose why you can’t accept it.')).toBeVisible();
    expect(proofState(pMika)).toBe('submitted/-');
    await page.getByRole('radio', { name: 'Screenshot is unclear or cut off' }).check();
    await expect(page.locator('.pp-preview-msg')).toContainText('Ana will see');
    await expect(page.locator('.pp-preview-msg')).toContainText('The screenshot is blurry or cut off');
    await page.locator('#pr-unclear').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#pr-amount_mismatch')).toBeChecked();
    await expect(page.locator('.pp-preview-msg')).toContainText('doesn’t match the fee for this session');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('#pr-unclear')).toBeChecked();
    await expectVisibleFocus(page);
    await checkScreen(page, info, 'review-03-reject-reason');
    await page.getByRole('button', { name: 'Reject and tell the family' }).click();

    // review-04: back on the list with the result; the seat still waits; no email.
    const rejected = page.getByRole('heading', { name: 'Not accepted. Mika’s seat is still waiting for payment.' });
    await expect(rejected).toBeFocused();
    await expect(page.locator('.pp-result')).toContainText('No email went to Ana. The reason is kept with the screenshot. This seat can take 2 more screenshots.');
    expect(proofState(pMika)).toBe('rejected/unclear');
    expect(seatStatus(mika.seatId)).toBe('pending');
    expect(confirmations(mika.seatId)).toBe(0);
    await expect(page.getByRole('link', { name: /^Next: / })).toBeVisible();
    await checkScreen(page, info, 'review-04-after-reject');

    // "Next" opens the soonest other waiting proof (it may be another test's, so only its shape is checked).
    await page.getByRole('link', { name: /^Next: / }).click();
    await page.waitForURL('**/staff/payments?proof=*');
    await expect(page.locator('h1')).toHaveText(/’s payment proof$/);

    // review-05: approve a proof staff added: Added by you, the bank-history note; approving confirms the seat.
    await page.goto(`/staff/payments?proof=${pSofia}`, { waitUntil: 'networkidle' });
    await expect(page.locator('.pp-lead')).toContainText('You added this screenshot yourself.');
    await expect(page.locator('img.pp-img')).toHaveAttribute('alt', 'Payment screenshot added by staff from a message or email');
    await page.getByRole('button', { name: 'Approve and confirm seat' }).click();
    const approved = page.getByRole('heading', { name: 'Approved. Sofia’s seat is confirmed.' });
    await expect(approved).toBeFocused();
    await expect(page.locator('.pp-result')).toContainText('An email is on its way to Carla.');
    await expect(page.locator('.pp-result')).not.toContainText('Join button', { useInnerText: true });
    expect(proofState(pSofia)).toBe('approved/-');
    expect(seatStatus(sofia.seatId)).toBe('confirmed');
    expect(confirmations(sofia.seatId)).toBe(1);
    expect(seatStatus(mika.seatId)).toBe('pending');
    await checkScreen(page, info, 'review-05-after-approve');

    // review-06: a refused approval keeps nothing (§16.63): the consent was withdrawn meanwhile.
    sql(`UPDATE lfh.telepractice_consent SET withdrawn_at = now() WHERE client_id = (SELECT client_id FROM lfh.appointment_participant WHERE id = :'s');`, {
      s: paolo.seatId,
    });
    await page.goto(`/staff/payments?proof=${pPaolo}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Approve and confirm seat' }).click();
    await expect(page.getByRole('heading', { name: 'Not approved: the seat couldn’t be confirmed' })).toBeFocused();
    await expect(page.locator('.pp-alert')).toContainText('Nothing was changed. The proof is still waiting and no email was sent.');
    await expect(page.locator('.pp-alert')).toContainText('Paolo needs the online-session consent first.');
    expect(proofState(pPaolo)).toBe('submitted/-');
    expect(seatStatus(paolo.seatId)).toBe('pending');
    expect(confirmations(paolo.seatId)).toBe(0);
    await checkScreen(page, info, 'review-06-approve-refused');

    // review-07: rejecting a proof staff added sends the family nothing; the screen says to tell them directly.
    await page.getByRole('button', { name: 'Back to the proof' }).click();
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(page.locator('.pp-preview-msg')).toHaveCount(0);
    await expect(page.getByText('No message goes to Dani.')).toBeVisible();
    // SU-72/SU-73: "no message" is said once, in the info box; the hint only says who sees the reason.
    await expect(page.locator('#pr-hint')).toContainText('Only the clinic sees this reason.');
    await expect(page.getByText(/no message/i)).toHaveCount(1);
    await page.getByRole('radio', { name: 'Payment not found in our account' }).check();
    await expect(page.locator('.pp-preview-msg')).toHaveCount(0);
    await checkScreen(page, info, 'review-07-reject-staff-added');
    await page.getByRole('button', { name: 'Reject screenshot' }).click();
    await expect(page.getByRole('heading', { name: 'Not accepted. Paolo’s seat is still waiting for payment.' })).toBeFocused();
    await expect(page.locator('.pp-result')).toContainText('No message went to Dani. Tell them yourself by Messenger or phone.');
    expect(proofState(pPaolo)).toBe('rejected/not_found');

    // A decided proof opened again shows where it stands, with no buttons.
    await page.goto(`/staff/payments?proof=${pSofia}`, { waitUntil: 'networkidle' });
    await expect(page.locator('.pp-facts')).toContainText(/Approved /);
    await expect(page.getByRole('button', { name: 'Approve and confirm seat' })).toHaveCount(0);

    // The one 409 is the refused approval above (review-06), which the browser logs as a failed request.
    expect(problems.filter((p) => !p.includes('status of 409')), 'console').toEqual([]);
    expect(problems.filter((p) => p.includes('status of 409')).length, 'only the refused approval').toBeLessThanOrEqual(1);
  });

  test('review-08: loading and an unknown proof; a therapist gets “You can’t do this”', async ({ page }, info) => {
    const problems = watchConsole(page);
    const office = await createTherapist('admin', 'Admin Test L. (synthetic)');
    await signInStaff(page, office);
    await page.route('**/api/v1/staff/payments/*', async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.goto(`/staff/payments?proof=${randomUUID()}`);
    await expect(page.getByText('Loading the payment proof…')).toBeVisible();
    await shot(page, info, 'review-08-loading', false, SHOTS);
    await expect(page.getByRole('heading', { name: 'We couldn’t find that proof' })).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, 'review-09-not-found', false, SHOTS);
    await page.unroute('**/api/v1/staff/payments/*');
    await page.getByRole('button', { name: 'Open To review' }).click();
    await expect(page.getByRole('tab', { name: /To review/ })).toHaveAttribute('aria-selected', 'true');

    const t = await createTherapist('therapist', 'Liza R. (synthetic)');
    await page.context().clearCookies();
    await signInStaff(page, t);
    await page.goto(`/staff/payments?proof=${randomUUID()}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'You can’t do this' })).toBeVisible();
    expect(problems.filter((p) => !p.includes('404')), 'console').toEqual([]);
  });
});

// ---- follow-ups to PR #49: the staff upload's refusals (spec SU-52b to SU-69b) ----

const FOLLOW = fileURLToPath(new URL('../../../qa/dev-screens/parent-booking-follow-ups', import.meta.url));

test('staff upload: every refusal has its own true sentence, its flag and the focus', async ({ page }, info) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  const typeId = makePaidType();
  const office = await createTherapist('coordinator', 'Coordinator Test F. (synthetic)');
  setUsualHours(office);
  const a = seatFor(office, typeId, 'Ana', 'Mika', dayFor(info), '10:00');
  await signInStaff(page, office);
  const check = async (name: string) => {
    await noSidewaysScroll(page, name);
    await expectTargets(page);
    await expectNoAxeViolations(page);
    await shot(page, info, name, true, FOLLOW);
  };
  type Reply = { status: number; code: string; field?: string } | 'lost';
  const script: { next: Reply; keys: string[] } = { next: 'lost', keys: [] };
  await page.route('**/api/v1/staff/seats/*/payment-proofs', (route) => {
    script.keys.push(route.request().headers()['idempotency-key'] ?? '');
    const r = script.next;
    if (r === 'lost') return route.abort();
    return route.fulfill({
      status: r.status,
      contentType: 'application/problem+json',
      body: JSON.stringify({ status: r.status, code: r.code, ...(r.field ? { errors: [{ field: 'image', code: r.field }] } : {}) }),
    });
  });
  const open = () => page.goto(`/staff/payments/add?seat=${a.seatId}&from=list`, { waitUntil: 'networkidle' });
  const fill = async () => {
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await page.getByRole('radio', { name: 'GCash' }).check();
  };
  const add = page.getByRole('button', { name: 'Add to Mika’s seat' });
  const box = page.locator('.pp-alert');

  await open();
  await fill();
  const stay: [Reply, string, string, string, string | null][] = [
    ['lost', 'We couldn’t tell if the screenshot was added', 'The connection dropped or something went wrong on our side. The picture and your answers are still here. Check the signal or Wi-Fi, then press Add again. It won’t be added twice.', 'SU-56', 'staff-01-lost-reply'],
    [{ status: 503, code: 'try_again' }, 'Please try again in a moment', 'The system is busy right now. The picture and your answers are still here. Wait a moment, then press Add again. It won’t be added twice.', 'SU-65', 'staff-02-busy'],
    [{ status: 429, code: 'too_many_uploads' }, 'Too many uploads for now', 'The picture and your answers are still here. Wait a while, then press Add again.', 'SU-62', 'staff-03-too-many-uploads'],
    [{ status: 409, code: 'request_in_progress' }, 'The screenshot is still being saved', 'Wait a moment, then press Add again. If it arrived, it won’t be added twice.', 'SU-64', null],
    [{ status: 400, code: 'validation_failed' }, 'The screenshot wasn’t added', 'Something in the form couldn’t be used. Check the answers, then press Add again.', 'SU-66', null],
    [{ status: 404, code: 'not_found' }, 'We couldn’t find that booking', 'Look in To review first. If the screenshot isn’t there, open the booking from No proof yet and add it again.', 'SU-69', 'staff-04-not-found'],
  ];
  for (const [reply, title, text, id, name] of stay) {
    script.next = reply;
    await add.click();
    await expect(page.getByRole('heading', { name: title }), id).toBeFocused();
    await expect(box).toContainText(text);
    await expect(box).toContainText(`NEEDS CLINIC APPROVAL: upload error wording (${id})`);
    // wifioff for a dropped connection, clock for "still being saved", alert for the rest (design/parent-booking/leftovers.md item 5).
    await expect(box.locator('.ic').first(), id).toHaveClass(`ic ic-${reply === 'lost' ? 'wifioff' : id === 'SU-64' ? 'clock' : 'alert'}`);
    if (id === 'SU-64') await page.screenshot({ path: `${LEFT}/pb-08-staff-still-being-saved-clock-${info.project.name}.png`, animations: 'disabled' });
    if (name) await check(name);
  }
  await expect(box, 'after a 404 an earlier try may have been saved (SU-69)').not.toContainText(/Nothing was|wasn’t added/);
  expect(new Set(script.keys.slice(0, 5)).size, 'one key while the answer is unknown').toBe(1);
  expect(script.keys[5], 'a new key after a definite no').not.toBe(script.keys[4]);

  // A 422 and the seat, read again, is open with nothing waiting: never "nothing was added" (SU-68).
  script.next = { status: 422, code: 'idempotency_key_reused' };
  await add.click();
  await expect(page.getByRole('heading', { name: 'We couldn’t tell if the screenshot was added' })).toBeFocused();
  await expect(box).toContainText('We checked this seat again and no screenshot is waiting on it. Choose the picture again, check the answers, then press Add.');
  await expect(box).toContainText('NEEDS CLINIC APPROVAL: upload error wording (SU-68)');
  await check('staff-10-checked-again-none-waiting');

  // A 422 whose seat can't be read again (SU-67).
  await fill();
  script.next = { status: 422, code: 'idempotency_key_reused' };
  await page.route('**/api/v1/staff/seats/*/payment', (route) => route.abort());
  await add.click();
  await expect(page.getByRole('heading', { name: 'We couldn’t tell if the screenshot was added' })).toBeFocused();
  await expect(box).toContainText('Look in To review first. If the screenshot isn’t there, open the seat from No proof yet and add it again.');
  await check('staff-06-couldnt-tell-422');
  await page.unroute('**/api/v1/staff/seats/*/payment');

  // The seat can't take one (SU-61): never "the connection dropped".
  await fill();
  script.next = { status: 409, code: 'seat_not_open' };
  await add.click();
  await expect(page.getByRole('heading', { name: 'This seat can’t take a screenshot now' })).toBeFocused();
  await expect(box).toContainText('It isn’t waiting for a payment screenshot. Open the session to see why.');
  await expect(box).toContainText('NEEDS CLINIC APPROVAL: wording (SU-61)');
  await check('staff-07-seat-not-open');
  expect(paymentOf(a.seatId)).toBe('none');

  // One already waits (SU-59); and a seat that isn't there, on opening (SU-69).
  const first = proofFor(a.seatId, office.id, 'gcash', '');
  await open();
  await expect(page.getByRole('heading', { name: 'A screenshot is already waiting for review' })).toBeFocused();
  await expect(box).toContainText('Review that one first. You can add another only if you reject it.');
  await expect(box).toContainText('NEEDS CLINIC APPROVAL: wording (SU-59)');
  await check('staff-09-already-waiting');

  // After an unsure 422 the seat may hold the very screenshot just sent: three rejected (SU-60), then one
  // approved (SU-57). Both describe the seat only. The first two are refused before the form is opened.
  const decide = (paymentId: string, to: 'rejected' | 'approved') =>
    sql(
      `UPDATE lfh.payment SET status = :'to'::lfh.payment_status, reject_reason = CASE WHEN :'to' = 'rejected' THEN 'unclear'::lfh.payment_reject_reason END,
              reviewed_by_user_id = :'u', reviewed_at = now() WHERE id = :'p';`,
      { p: paymentId, to, u: office.id },
    );
  decide(first, 'rejected');
  decide(proofFor(a.seatId, office.id, 'gcash', ''), 'rejected');
  await open();
  await fill();
  decide(proofFor(a.seatId, office.id, 'gcash', ''), 'rejected');
  script.next = { status: 422, code: 'idempotency_key_reused' };
  await add.click();
  await expect(page.getByRole('heading', { name: 'This seat already has 3 screenshots' })).toBeFocused();
  await expect(box).toContainText('That is the most one seat can take, whoever sent them, so no more can be added here. Message or call Ana directly to sort out the payment.');
  await expect(box).toContainText('NEEDS CLINIC APPROVAL: wording (SU-60)');
  await expect(box).not.toContainText('Nothing was added');
  await check('staff-11-limit-after-422');

  const b = seatFor(office, typeId, 'Joy', 'Lia', dayFor(info), '13:00');
  await page.goto(`/staff/payments/add?seat=${b.seatId}&from=list`, { waitUntil: 'networkidle' });
  await fill();
  decide(proofFor(b.seatId, office.id, 'gcash', ''), 'approved');
  await page.getByRole('button', { name: 'Add to Lia’s seat' }).click();
  await expect(page.getByRole('heading', { name: 'Lia’s seat is already paid' })).toBeFocused();
  await expect(box).toContainText(/A screenshot for this seat was approved on .+\. It doesn’t need another one\./);
  await expect(box).toContainText('NEEDS CLINIC APPROVAL: wording (SU-57)');
  await expect(box).not.toContainText(/Nothing was added|is confirmed/);
  await check('staff-12-already-paid-after-422');
  await page.goto(`/staff/payments/add?seat=${randomUUID()}&from=list`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'We couldn’t find that booking' })).toBeVisible();
  await expect(page.getByText('NEEDS CLINIC APPROVAL: wording (SU-69)')).toBeVisible();

  const noise = /status of (400|403|404|409|422|429|503)|ERR_FAILED|Failed to fetch/;
  expect(problems.filter((p) => !noise.test(p)), 'console').toEqual([]);
});

test.describe('staff upload: what the server or the device refuses, one test each', () => {
  async function formFor(page: Page, info: TestInfo): Promise<{ seatId: string; check: (name: string) => Promise<void> }> {
    const typeId = makePaidType();
    const office = await createTherapist('coordinator', 'Coordinator Test G. (synthetic)');
    setUsualHours(office);
    const a = seatFor(office, typeId, 'Ana', 'Mika', dayFor(info), '10:00');
    await signInStaff(page, office);
    await page.goto(`/staff/payments/add?seat=${a.seatId}&from=list`, { waitUntil: 'networkidle' });
    return {
      seatId: a.seatId,
      check: async (name) => {
        await noSidewaysScroll(page, name);
        await expectTargets(page);
        await expectNoAxeViolations(page);
        await shot(page, info, name, true, FOLLOW);
      },
    };
  }
  async function refusedWith(page: Page, status: number, body: object): Promise<void> {
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await page.getByRole('radio', { name: 'GCash' }).check();
    await page.route('**/api/v1/staff/seats/*/payment-proofs', (route) =>
      route.fulfill({ status, contentType: 'application/problem+json', body: JSON.stringify({ status, ...body }) }),
    );
    await page.getByRole('button', { name: 'Add to Mika’s seat' }).click();
  }

  test('the server finds the picture too big: the summary takes focus (SU-52b)', async ({ page }, info) => {
    const { seatId, check } = await formFor(page, info);
    await refusedWith(page, 400, { code: 'validation_failed', errors: [{ field: 'image', code: 'too_large' }] });
    await expect(page.locator('.err-summary')).toBeFocused();
    await expect(page.locator('.err-summary')).toContainText('The picture is too big');
    await expect(page.locator('#pp-file-err')).toContainText('The system couldn’t take the picture at this size. Crop it, or ask the family for a screenshot instead of a camera photo.');
    await expect(page.locator('#pp-file-err')).toContainText('NEEDS CLINIC APPROVAL: wording (SU-52b)');
    await check('staff-05-server-too-big');
    expect(paymentOf(seatId)).toBe('none');
  });

  test('403: "You can’t do this", and the seat is no longer shown (SU-63)', async ({ page }, info) => {
    const { seatId, check } = await formFor(page, info);
    await refusedWith(page, 403, { code: 'forbidden' });
    await expect(page.getByRole('heading', { name: 'You can’t do this' })).toBeFocused();
    await expect(page.locator('.pp-seat')).toHaveCount(0);
    await check('staff-08-not-allowed');
    expect(paymentOf(seatId)).toBe('none');
  });

  test('a file the device can’t read says so (SU-54b)', async ({ page }, info) => {
    const problems = watchConsole(page);
    const { check } = await formFor(page, info);
    await page.evaluate(() => {
      const real = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function () {
        Blob.prototype.arrayBuffer = real;
        return Promise.reject(new DOMException('synthetic', 'NotReadableError'));
      };
    });
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await expect(page.locator('#pp-file-err')).toContainText('This picture couldn’t be read. Choose it again.');
    await expect(page.locator('#pp-file-err')).toContainText('NEEDS CLINIC APPROVAL: wording (SU-54b)');
    await check('staff-13-unreadable-file');
    expect(problems, 'console').toEqual([]);
  });
});

// ---- will the family be emailed? (design/staff-proof-upload/spec.md §5, SU-85 to SU-99; SKILL.md §5.18, §8.2, §8.25) ----

const EMAIL_SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/launch-2-leftovers/payment-email', import.meta.url));

/** The clinic ends the contact's link to the child (ADR 0055), as the client's page does. */
function endLinkOf(seatId: string): void {
  sql(
    `UPDATE lfh.guardian_client_link l SET status = 'revoked', revoked_at = now(), revoke_reason = 'custody_change',
            revoked_by_user_id = (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')
     FROM lfh.appointment_participant p WHERE p.id = :'s' AND l.guardian_id = p.guardian_id AND l.client_id = p.client_id;`,
    { s: seatId },
  );
}

/** Every outbox row for the seat's contact, of any kind and channel. */
function queuedFor(seatId: string): string {
  return sql(`SELECT count(*) FROM lfh.notification WHERE recipient_guardian_id = (SELECT guardian_id FROM lfh.appointment_participant WHERE id = :'s');`, { s: seatId });
}

test.describe('Payment proofs: will the family be emailed? (SKILL.md §5.18, §8.2, §8.25)', () => {
  const NO_EMAIL = 'No email goes out for this one. Please tell the family yourself.';
  const TODO = 'Cancel the session in your calendar. If it should still happen, book it again with a contact who is linked to Mika.';
  const REVIEW_ENDED = `Ana’s link to Mika has ended, so this screenshot can’t be approved. ${TODO}`;
  const IF_MADE = 'the clinic decides what happens with it. The website does nothing about it by itself.';
  /** Never true of a contact whose link has ended: an email, a message, or to message them. */
  const NOT_FOR_ENDED = /emails Ana|We emailed|on its way|Message or call|message or call|tell the family|hasn’t been emailed|couldn’t find that proof/;
  const approve = (page: Page) => page.getByRole('button', { name: 'Approve and confirm seat' });
  /** Fit and targets at 320 px too. This file's own target check: the picker's label is the target, not its hidden input. */
  const shoot = async (page: Page, info: TestInfo, name: string, wholePage = true) => {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 800 });
    await noSidewaysScroll(page, `${name} at 320 px`);
    await expectTargets(page);
    await page.setViewportSize(size);
    await noSidewaysScroll(page, name);
    await expectTargets(page);
    await expectNoAxeViolations(page);
    if (!wholePage) await page.evaluate(() => window.scrollTo(0, 0)); // a result above a long list: the window is enough
    await shot(page, info, name, wholePage, EMAIL_SHOTS);
  };

  test.beforeEach(async ({ page }, info) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    await phoneAt375(page, info);
  });

  async function office(page: Page): Promise<{ t: TherapistAccount; typeId: string }> {
    const typeId = makePaidType();
    const t = await createTherapist('admin', 'Admin Test E. (synthetic)');
    setUsualHours(t);
    await signInStaff(page, t);
    return { t, typeId };
  }
  const openProof = (page: Page, id: string) => page.goto(`/staff/payments?proof=${id}`, { waitUntil: 'networkidle' });

  test('approving: an email is on its way, or none goes out and the page says so before and after (SU-87, SU-88)', async ({ page }, info) => {
    const problems = watchConsole(page);
    const { t, typeId } = await office(page);
    const day = dayFor(info);
    const none = seatFor(t, typeId, 'Ana', 'Mika', day, '09:00', { email: false });
    const some = seatFor(t, typeId, 'Ana', 'Mika', day, '11:00');
    const parent = await createParent();
    linkAccount(some.seatId, parent.id);
    const pNone = proofFor(none.seatId, t.id, 'gcash', '');
    const pSome = proofFor(some.seatId, parent.id, 'gcash', '');

    await openProof(page, pNone);
    await expect(page.getByText(`Approving confirms Mika’s seat. ${NO_EMAIL}`)).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText('emails Ana');
    await expect(page.locator('.pp-ended')).toHaveCount(0);
    await shoot(page, info, '01-review-no-email');
    await approve(page).click();
    await expect(page.getByRole('heading', { name: 'Approved. Mika’s seat is confirmed.' })).toBeFocused();
    await expect(page.locator('.pp-result')).toContainText(NO_EMAIL);
    await expect(page.locator('.pp-result')).not.toContainText(/emailed|on its way|could be queued|Join button/);
    expect([proofState(pNone), seatStatus(none.seatId)]).toEqual(['approved/-', 'confirmed']);
    await shoot(page, info, '04-approved-no-email', false);

    await openProof(page, pSome);
    await expect(page.getByText('Approving confirms Mika’s seat and emails Ana.')).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText('No email goes out');
    await approve(page).click();
    await expect(page.getByRole('heading', { name: 'Approved. Mika’s seat is confirmed.' })).toBeFocused();
    await expect(page.locator('.pp-result')).toContainText(/An email is on its way to Ana\. The Join button shows in the portal \d+ minutes before the session\./);
    await expect(page.locator('.pp-result')).not.toContainText('We emailed');
    expect(confirmations(some.seatId)).toBe(1);
    await shoot(page, info, '03-approved-emailed', false);
    expect(problems, 'console').toEqual([]);
  });

  test('a session that has started: it can be approved, and no email is promised', async ({ page }) => {
    const { t, typeId } = await office(page);
    const seat = seatFor(t, typeId, 'Ana', 'Mika', manilaDate(1), '10:00');
    sql(`UPDATE lfh.appointment SET slot = tstzrange(now() - interval '20 minutes', now() + interval '40 minutes') WHERE id = :'a';`, { a: seat.appointmentId });
    const proof = proofFor(seat.seatId, t.id, 'gcash', '');
    await openProof(page, proof);
    await expect(page.getByText(`Approving confirms Mika’s seat. ${NO_EMAIL}`)).toBeVisible();
    await approve(page).click();
    await expect(page.locator('.pp-result')).toContainText(NO_EMAIL);
    await expect(page.locator('.pp-result')).not.toContainText('on its way');
    expect(seatStatus(seat.seatId)).toBe('confirmed');
  });

  test('the link has ended: no Approve, the reason and what to do; Reject by keyboard tells nobody (SU-85, SU-86, SU-90 to SU-92)', async ({ page }, info) => {
    const problems = watchConsole(page);
    const { t, typeId } = await office(page);
    const day = dayFor(info);
    const a = seatFor(t, typeId, 'Ana', 'Mika', day, '09:00');
    const proof = proofFor(a.seatId, t.id, 'gcash', 'SYN 0000 9901');
    endLinkOf(a.seatId);
    const before = queuedFor(a.seatId);
    await openProof(page, proof);
    const box = page.locator('.pp-ended');
    await expect(box.getByRole('heading', { name: 'This seat can’t be confirmed' })).toBeVisible();
    await expect(box).toContainText(REVIEW_ENDED);
    await expect(box).toContainText(`If this payment was made, ${IF_MADE}`);
    await expect(box, 'not an alert').not.toHaveAttribute('role', 'alert');
    await expect(approve(page)).toHaveCount(0);
    await expect(page.getByText('Check before you approve')).toHaveCount(0);
    await expect(page.locator('.pp-lead')).toHaveCount(0);
    await expect(page.getByText('You can still reject it if something is wrong with the screenshot itself.')).toBeVisible();
    await expect(page.getByText('Opening this proof is recorded in the access log.')).toBeVisible();
    await expect(page.locator('img.pp-img')).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(NOT_FOR_ENDED);
    const link = box.getByRole('link', { name: 'Open Mika’s session' });
    await expect(link).toHaveAttribute('href', `/staff/calendar?view=day&date=${day}`);
    await shoot(page, info, '02-review-link-ended');

    // The keyboard: Rotate, the session link, Reject; each with a visible ring.
    await page.getByRole('button', { name: 'Rotate' }).focus();
    expect([await tab(page), await tab(page)]).toEqual(['Open Mika’s session', 'Reject']);
    await page.keyboard.press('Enter');
    await expect(page.locator('h1')).toHaveText('Reject Mika’s proof');
    await expect(page.locator('#pr-hint')).toContainText('Only the clinic sees this reason.');
    await expect(page.locator('#pr-hint')).not.toContainText('gets no email');
    await page.getByRole('radio', { name: 'Not a payment screenshot' }).check();
    await expect(page.locator('.pp-preview-msg')).toHaveCount(0);
    await expect(page.locator('.info-box')).toContainText('Ana isn’t told about this, because Ana’s link to Mika has ended. Decide who needs to know, then tell them yourself.');
    await expect(page.locator('.pp-acts .pp-small')).toHaveText('Mika’s seat stays waiting for payment.');
    await expect(page.getByRole('button', { name: 'Reject and tell the family' })).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(NOT_FOR_ENDED);
    await shoot(page, info, '09-reject-step-link-ended');
    await page.getByRole('button', { name: 'Reject screenshot' }).click();
    await expect(page.getByRole('heading', { name: 'Not accepted. Mika’s seat is still waiting for payment.' })).toBeFocused();
    const result = page.locator('.pp-result');
    await expect(result).toContainText('No message went to anyone. Decide who needs to know, then tell them yourself.');
    await expect(result).not.toContainText(/more screenshot|Messenger|Ana/);
    expect([proofState(proof), seatStatus(a.seatId), queuedFor(a.seatId)]).toEqual(['rejected/not_a_payment', 'pending', before]);
    await shoot(page, info, '08-rejected-link-ended', false);
    expect(problems, 'console').toEqual([]);
  });

  test('the link ends while the page is open: Approve is refused with the real reason and the proof still waits (SU-89); Reject answers for an ended link', async ({ page }, info) => {
    const problems = watchConsole(page);
    const { t, typeId } = await office(page);
    const day = dayFor(info);
    const a = seatFor(t, typeId, 'Ana', 'Mika', day, '09:00');
    const b = seatFor(t, typeId, 'Ana', 'Mika', day, '11:00');
    const parent = await createParent();
    linkAccount(b.seatId, parent.id);
    const pa = proofFor(a.seatId, t.id, 'gcash', '');
    const pb = proofFor(b.seatId, parent.id, 'gcash', '');
    await openProof(page, pa);
    await expect(page.getByText('Approving confirms Mika’s seat and emails Ana.')).toBeVisible();
    endLinkOf(a.seatId);
    const before = queuedFor(a.seatId);
    await approve(page).click();
    const box = page.locator('.pp-alert');
    await expect(page.getByRole('heading', { name: 'Not approved: the seat couldn’t be confirmed' })).toBeFocused();
    await expect(box).toContainText('Nothing was changed. The proof is still waiting and no email was sent.');
    await expect(box).toContainText('Why: Ana’s link to Mika has ended.');
    await expect(box.locator('.ic').first()).toHaveClass('ic ic-alert');
    await expect(page.locator('.pp-ended')).toContainText(REVIEW_ENDED);
    await expect(approve(page)).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(NOT_FOR_ENDED);
    expect([proofState(pa), seatStatus(a.seatId), queuedFor(a.seatId)]).toEqual(['submitted/-', 'pending', before]);
    await shoot(page, info, '05-approve-refused-link-just-ended');
    expect([await tab(page), await tab(page)]).toEqual(['Open Mika’s session', 'Back to the proof']);
    await page.keyboard.press('Enter');
    await expect(box).toHaveCount(0);
    await expect(page.locator('h1')).toHaveText('Mika’s payment proof');
    await page.getByRole('button', { name: 'All proofs' }).click();
    await expect(page.locator('.pp-review li').filter({ hasText: a.child }), 'still in To review').toBeVisible();

    // A screenshot the parent sent: the reject step was opened before the link ended; the answer decides the words.
    await openProof(page, pb);
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    await page.getByRole('radio', { name: 'Not a payment screenshot' }).check();
    endLinkOf(b.seatId);
    await page.getByRole('button', { name: 'Reject and tell the family' }).click();
    await expect(page.locator('.pp-result')).toContainText('No message went to anyone. Decide who needs to know, then tell them yourself.');
    expect(problems.filter((p) => !p.includes('status of 409')), 'console').toEqual([]);
  });

  test('a cancelled session comes first: neither the ended-link box nor a promise of an email', async ({ page }, info) => {
    const { t, typeId } = await office(page);
    for (const [time, ends] of [['09:00', false], ['11:00', true]] as const) {
      const a = seatFor(t, typeId, 'Ana', 'Mika', dayFor(info), time);
      const proof = proofFor(a.seatId, t.id, 'gcash', '');
      sql(`UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = :'a';`, { a: a.appointmentId });
      if (ends) endLinkOf(a.seatId);
      await openProof(page, proof);
      await expect(page.getByText('The session was cancelled, so this proof can’t confirm a seat. You can still reject it.')).toBeVisible();
      await expect(page.locator('.pp-ended')).toHaveCount(0);
      await expect(page.getByRole('main')).not.toContainText(/Approving confirms|emails Ana|No email goes out/);
      await expect(approve(page)).toBeDisabled();
    }
  });

  test('adding for an ended link: the box above the form, picture errors, after adding, and 3 already (SU-93 to SU-99)', async ({ page }, info) => {
    const problems = watchConsole(page);
    const { t, typeId } = await office(page);
    const day = dayFor(info);
    const a = seatFor(t, typeId, 'Ana', 'Mika', day, '09:00');
    endLinkOf(a.seatId);
    const before = queuedFor(a.seatId);
    const open = (from = 'list') => page.goto(`/staff/payments/add?seat=${a.seatId}&from=${from}`, { waitUntil: 'networkidle' });
    await open();
    const box = page.locator('.pp-ended');
    await expect(box).toContainText('This seat can’t be confirmed');
    await expect(box).toContainText('Ana’s link to Mika has ended, so a screenshot for this seat can’t be approved. You can still add one to keep it on record.');
    await expect(box).toContainText(TODO);
    await expect(box).toContainText(`If a payment was made, ${IF_MADE}`);
    await expect(box).not.toBeFocused();
    const above = (await box.boundingBox())!;
    expect(above.y, 'above the seat card').toBeLessThan((await page.locator('.pp-seat').boundingBox())!.y);
    await expect(page.locator('#pp-note')).toContainText('Adding doesn’t confirm the seat. The screenshot waits in To review, but it can’t be approved.');
    await expect(page.getByText(/Ana isn’t emailed when you add it\./)).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(NOT_FOR_ENDED);
    await shoot(page, info, '06-adding-link-ended');
    await page.getByRole('link', { name: 'No proof yet' }).focus();
    expect([await tab(page), await tab(page)]).toEqual(['Open Mika’s session', 'GCash']);

    // SU-99: nobody is asked for another picture. The box stays above the error summary.
    await page.locator('#pp-file').setInputFiles(PDF);
    await expect(page.locator('#pp-file-err')).toContainText('This file is a PDF. Choose a PNG, JPG or WebP picture.');
    await expect(page.locator('#pp-file-err')).not.toContainText('ask');
    await page.getByRole('button', { name: 'Add to Mika’s seat' }).click();
    await expect(page.locator('.err-summary')).toBeFocused();
    expect((await box.boundingBox())!.y).toBeLessThan((await page.locator('.err-summary').boundingBox())!.y);

    await page.locator('#pp-file').setInputFiles(PICTURE);
    await page.getByRole('radio', { name: 'GCash' }).check();
    await page.getByRole('button', { name: 'Add to Mika’s seat' }).click();
    await expect(page.getByRole('heading', { name: 'Screenshot added to Mika’s seat' })).toBeFocused();
    await expect(page.locator('.pp-done')).toContainText('Mika’s seat is still waiting for payment. Nothing is confirmed yet, and no email was sent.');
    await expect(box).toContainText('so a screenshot for this seat can’t be approved.');
    await expect(box).not.toContainText('You can still add one');
    await expect(page.getByRole('heading', { name: 'Next' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Review now' })).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(NOT_FOR_ENDED);
    await shoot(page, info, '07-added-link-ended');
    expect([await tab(page), await tab(page)]).toEqual(['Open Mika’s session', 'Back to No proof yet']);
    expect([paymentOf(a.seatId), queuedFor(a.seatId)]).toEqual(['staff/submitted/true', before]);

    // SU-98: 3 already; the closed box alone.
    sql(`UPDATE lfh.payment SET status = 'rejected', reject_reason = 'unclear', reviewed_by_user_id = :'u', reviewed_at = now() WHERE participant_id = :'s';`, { s: a.seatId, u: t.id });
    for (let i = 0; i < 2; i += 1) {
      const p = proofFor(a.seatId, t.id, 'gcash', '');
      sql(`UPDATE lfh.payment SET status = 'rejected', reject_reason = 'unclear', reviewed_by_user_id = :'u', reviewed_at = now() WHERE id = :'p';`, { p, u: t.id });
    }
    await open('session');
    await expect(page.getByRole('heading', { name: 'This seat already has 3 screenshots' })).toBeFocused();
    const closed = page.locator('.pp-alert');
    await expect(closed).toContainText('so no more can be added here. Ana’s link to Mika has ended, so this seat can’t be confirmed.');
    await expect(closed).toContainText(TODO);
    await expect(closed.getByRole('link')).toHaveText(['Open Mika’s session', 'Back to the session']);
    await expect(box).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(NOT_FOR_ENDED);
    await shoot(page, info, '10-three-already-link-ended');
    expect(problems, 'console').toEqual([]);
  });

  test('adding for a contact with no email; and a link that ends while the form is open', async ({ page }, info) => {
    const { t, typeId } = await office(page);
    const day = dayFor(info);
    const none = seatFor(t, typeId, 'Ana', 'Mika', day, '09:00', { email: false });
    const ends = seatFor(t, typeId, 'Ana', 'Mika', day, '11:00');
    const add = async (seatId: string, note: string) => {
      await page.goto(`/staff/payments/add?seat=${seatId}&from=list`, { waitUntil: 'networkidle' });
      await expect(page.locator('#pp-note')).toContainText(note);
      await expect(page.locator('.pp-ended')).toHaveCount(0);
      await page.locator('#pp-file').setInputFiles(PICTURE);
      await page.getByRole('radio', { name: 'GCash' }).check();
    };
    const send = async () => {
      await page.getByRole('button', { name: 'Add to Mika’s seat' }).click();
      await expect(page.getByRole('heading', { name: 'Screenshot added to Mika’s seat' })).toBeFocused();
    };
    await add(none.seatId, 'only that confirms Mika’s seat. No email goes out when you approve it, so please tell the family yourself then.');
    await send();
    await expect(page.locator('.pp-done')).toContainText('Nothing is confirmed yet, and no email was sent.');
    await expect(page.locator('.pp-next')).toContainText('Approving it confirms Mika’s seat. No email goes out, so please tell the family yourself then.');
    await expect(page.getByRole('main')).not.toContainText(/emails Ana|hasn’t been emailed/);

    await add(ends.seatId, 'only that confirms Mika’s seat and emails Ana.');
    endLinkOf(ends.seatId);
    await send();
    await expect(page.locator('.pp-ended')).toContainText('Ana’s link to Mika has ended');
    await expect(page.getByRole('main')).not.toContainText(NOT_FOR_ENDED);
  });
});

test.describe('Small known problems: what staff read after a decision, for an ended link, and on the Move page', () => {
  const FIXES = fileURLToPath(new URL('../../../qa/dev-screens/small-fixes', import.meta.url));
  const look = async (page: Page, info: TestInfo, name: string, wholePage = true) => {
    await noSidewaysScroll(page, name);
    await expectTargets(page);
    await expectNoAxeViolations(page);
    if (!wholePage) await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, info, name, wholePage, FIXES);
  };
  async function office(page: Page): Promise<{ t: TherapistAccount; typeId: string }> {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    const typeId = makePaidType();
    const t = await createTherapist('admin', 'Admin Test F. (synthetic)');
    setUsualHours(t);
    await signInStaff(page, t);
    return { t, typeId };
  }

  test('approving a session that has started never mentions the Join button, also for a family with an account', async ({ page }, info) => {
    const { t, typeId } = await office(page);
    const seat = seatFor(t, typeId, 'Ana', 'Mika', manilaDate(2), '10:00');
    linkAccount(seat.seatId, (await createParent()).id);
    sql(`UPDATE lfh.appointment SET slot = tstzrange(now() - interval '20 minutes', now() + interval '40 minutes') WHERE id = :'a';`, { a: seat.appointmentId });
    const proof = proofFor(seat.seatId, t.id, 'gcash', '');
    await page.goto(`/staff/payments?proof=${proof}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Approve and confirm seat' }).click();
    await expect(page.getByRole('heading', { name: 'Approved. Mika’s seat is confirmed.' })).toBeFocused();
    await expect(page.locator('.pp-result')).toContainText('No email goes out for this one. Please tell the family yourself.');
    await expect(page.locator('.pp-result')).not.toContainText('Join button');
    await look(page, info, '1-approved-already-started', false);
  });

  test('rejecting for a cancelled session: no seat waits for payment and nobody is said to see the reason (SU-100, SU-101)', async ({ page }, info) => {
    const { t, typeId } = await office(page);
    const seat = seatFor(t, typeId, 'Ana', 'Mika', dayFor(info), '09:00');
    const parent = await createParent();
    linkAccount(seat.seatId, parent.id);
    const proof = proofFor(seat.seatId, parent.id, 'gcash', '');
    sql(`UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = :'a';`, { a: seat.appointmentId });
    await page.goto(`/staff/payments?proof=${proof}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    const main = page.getByRole('main');
    await page.getByLabel('Screenshot is unclear or cut off').check();
    await expect(main).toContainText('Only the clinic sees this reason.');
    await expect(main).toContainText('Mika’s booking was cancelled, so there is no seat to confirm.');
    await expect(main).not.toContainText(/Ana will see|waiting for payment|more screenshot|last screenshot|tell the family/);
    await look(page, info, '2a-reject-cancelled-session');
    await page.getByRole('button', { name: 'Reject screenshot' }).click();
    await expect(page.getByRole('heading', { name: 'Not accepted. Mika’s booking was cancelled.' })).toBeFocused();
    await expect(page.locator('.pp-result')).not.toContainText(/waiting for payment|more screenshot/);
    expect(proofState(proof)).toBe('rejected/unclear');
    await look(page, info, '2b-rejected-cancelled-session', false);
  });

  test('an ended link: no “Before approving” in To review; the session panel and its Zoom link promise no Join button (SU-102, SU-103)', async ({ page }, info) => {
    const { t, typeId } = await office(page);
    const day = dayFor(info);
    const gone = seatFor(t, typeId, 'Ana', 'Mika', day, '09:00');
    const live = seatFor(t, typeId, 'Carla', 'Sofia', day, '11:00');
    for (const s of [gone, live]) proofFor(s.seatId, t.id, 'gcash', '');
    endLinkOf(gone.seatId);
    await page.goto('/staff/payments?tab=review', { waitUntil: 'networkidle' });
    const card = (surname: string) => page.locator('.pp-review > li').filter({ hasText: surname });
    await expect(card(live.surname)).toContainText('Before approving');
    await expect(card(gone.surname)).toContainText('Added by');
    await expect(card(gone.surname)).not.toContainText('Before approving');
    await card(gone.surname).scrollIntoViewIfNeeded();
    await look(page, info, '3-to-review-link-ended');

    await page.goto(`/staff/calendar?view=day&date=${day}`, { waitUntil: 'networkidle' });
    await page.locator('button.sess').filter({ hasText: 'Mika' }).first().click();
    const panel = page.getByRole('dialog');
    await expect(panel).toContainText('The contact’s link to Mika has ended, so this seat can’t be confirmed, even with a payment. Cancel the session.');
    await expect(panel).not.toContainText('Join button');
    await expect(panel.getByRole('link', { name: /Add payment screenshot/ })).toBeVisible();
    await look(page, info, '4a-session-link-ended', false);
    await panel.getByRole('button', { name: 'Use a different link for this session' }).click();
    await expect(page.getByRole('dialog')).toContainText('A contact who is no longer linked to the client can’t join from the portal. Another parent who is linked and has an account can, once the session is confirmed.');
    await expect(page.getByRole('dialog')).not.toContainText('Join button');
    await look(page, info, '4b-zoom-link-link-ended', false);

    await page.goto(`/staff/calendar?view=day&date=${day}`, { waitUntil: 'networkidle' });
    await page.locator('button.sess').filter({ hasText: 'Sofia' }).first().click();
    await expect(page.getByRole('dialog')).toContainText('Sofia’s family gets no Join button until the clinic approves their payment.');
  });

  test('Move shows the free times of the session’s therapist, for an account with no calendar and for another therapist’s hours', async ({ page }, info) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    const typeId = makePaidType();
    const t = await createTherapist('therapist', 'Liza T. (synthetic)');
    setUsualHours(t);
    const day = dayFor(info);
    const seat = seatFor(t, typeId, 'Ana', 'Mika', day, '09:00');
    const idle = await createTherapist('admin', 'Admin Test G. (synthetic)'); // on the calendar, with no hours
    for (const who of [await createStaff('coordinator'), idle]) {
      await page.context().clearCookies();
      await signInStaff(page, who);
      const asked = page.waitForRequest((r) => r.url().includes('/free-slots'));
      await page.goto(`/staff/move?id=${seat.appointmentId}`, { waitUntil: 'networkidle' });
      expect((await asked).url()).toContain(`/therapists/${t.therapistId}/free-slots`);
      await expect(page.getByText('The free times didn’t load')).toHaveCount(0);
      const time = page.locator('.bk-slots .radio').filter({ hasNotText: 'Another time' }).last();
      await expect(time).toBeVisible();
    }
    await look(page, info, '5-move-free-times');
    await page.locator('.bk-slots .radio').filter({ hasNotText: 'Another time' }).last().click();
    await page.getByRole('button', { name: 'Move the session' }).click();
    await expect(page.getByText(/^Moved\./)).toBeVisible();
    expect(sql(`SELECT revision::text FROM lfh.appointment WHERE id = :'a';`, { a: seat.appointmentId })).toBe('2');

    // A day off for that therapist: said without "your hours".
    await page.goto(`/staff/move?id=${seat.appointmentId}`, { waitUntil: 'networkidle' });
    sql(`DELETE FROM lfh.therapist_weekly_hours WHERE therapist_id = :'t';`, { t: t.therapistId });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('No free times on this day. Choose another day, or another time below.')).toBeVisible();
  });
});
