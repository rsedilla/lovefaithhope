import { type Page, type TestInfo, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { ownClientIp, sql } from './account-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';
import { type TherapistAccount, createTherapist, manilaDate, setUsualHours, signInStaff } from './schedule-kit';

// The staff payment screenshot upload in the browser (design/staff-proof-upload/spec.md, Option B with Option
// A's button; ADR 0046 Decision 3, ADR 0047), end to end against the test database: the No proof yet list, the
// add form with its checks, errors and success, the session panel's button, and "Added by" on the review data.
// Synthetic families and a synthetic picture only (SKILL.md §1.3, §12.12). Screenshots go to
// qa/dev-screens/staff-proof-upload (§15.12).

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/staff-proof-upload', import.meta.url));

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
/** A family the clinic knows by phone, with an online seat that needs payment in the therapist's calendar. */
function seatFor(t: TherapistAccount, typeId: string, parentFirst: string, childFirst: string, date: string, time: string) {
  familyNo += 1;
  const surname = `Halimbawa${letters(familyNo)}${letters(Math.floor(Math.random() * 1e6))}`;
  const out = sql(
    `WITH co AS (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid'),
          g AS (INSERT INTO lfh.guardian (full_name, mobile_phone, created_by_user_id) SELECT :'parent', '+15550119876', co.id FROM co RETURNING id),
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
    { parent: `${parentFirst} ${surname}`, child: childFirst, surname, type: typeId, t: t.therapistId, start: `${date}T${time}:00+08:00` },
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
    const kim = await createTherapist('coordinator', 'Kim C. (synthetic)');
    setUsualHours(kim);
    const day = dayFor(info);
    const fam = seatFor(kim, typeId, 'Ana', 'Mika', day, '10:00');
    const other = seatFor(kim, typeId, 'Joy', 'Lia', day, '14:00');
    await signInStaff(page, kim);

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
    await expect(page).toHaveTitle(/Screenshot added to Mika’s seat/);
    await expect(page.getByText('Mika’s seat is still waiting for payment. Nothing is confirmed yet, and Ana hasn’t been emailed.')).toBeVisible();
    await expect(page.locator('.pp-done img')).toHaveCount(0);
    expect(paymentOf(fam.seatId)).toBe('staff/submitted/true');
    expect(seatStatus(fam.seatId)).toBe('pending');
    await checkScreen(page, info, 'b-05-added-waiting-review');

    // b-err-waiting: the same seat again says a screenshot already waits (SU-59).
    await page.goto(`/staff/payments/add?seat=${fam.seatId}&from=list`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'A screenshot is already waiting for review' })).toBeFocused();
    await expect(page.getByText(/added by staff, /)).toBeVisible();
    await checkScreen(page, info, 'b-10-error-proof-already-waiting');

    // s-review: To review shows who added it and the check-the-bank note (SU-70, SU-71).
    await page.getByRole('link', { name: 'Review the waiting one' }).click();
    await page.waitForURL('**/staff/payments?tab=review');
    await expect(page.getByRole('tab', { name: /To review/ })).toHaveAttribute('aria-selected', 'true');
    const card = page.locator('.pp-review li').filter({ hasText: fam.child });
    await expect(card).toContainText('You, from a message or email,');
    await expect(card).toContainText('You added this screenshot yourself.');
    await checkScreen(page, info, 's-01-review-shows-staff-added');

    // The connection drops while sending (SU-56): the picture and answers stay; a retry with the same key adds one.
    await page.goto(`/staff/payments/add?seat=${other.seatId}&from=list`, { waitUntil: 'networkidle' });
    await page.locator('#pp-file').setInputFiles(PICTURE);
    await page.getByRole('radio', { name: 'Bank transfer' }).check();
    await page.route('**/api/v1/staff/seats/*/payment-proofs', (route) => route.abort());
    await page.getByRole('button', { name: 'Add to Lia’s seat' }).click();
    await expect(page.getByRole('heading', { name: 'The screenshot wasn’t added' })).toBeFocused();
    await expect(page.getByText(/The picture and your answers are still here/)).toBeVisible();
    await expect(page.getByText(/^PNG picture/)).toBeVisible();
    await shot(page, info, 'b-11-error-connection', true, SHOTS);
    await page.unroute('**/api/v1/staff/seats/*/payment-proofs');
    await page.getByRole('button', { name: 'Add to Lia’s seat' }).click();
    await expect(page.getByRole('heading', { name: 'Screenshot added to Lia’s seat' })).toBeFocused();
    expect(paymentOf(other.seatId)).toBe('staff/submitted/true');

    expect(problems.filter((p) => !p.includes('net::ERR_FAILED') && !p.includes('Failed to fetch')), 'console').toEqual([]);
  });

  test('a-panel: the session panel offers the add button to the office, opening the form for that seat', async ({ page }, info) => {
    const problems = watchConsole(page);
    const typeId = makePaidType();
    const kim = await createTherapist('admin', 'Kim A. (synthetic)');
    setUsualHours(kim);
    const day = dayFor(info);
    const fam = seatFor(kim, typeId, 'Rina', 'Paolo', day, '09:00');
    await signInStaff(page, kim);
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
