import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { type Locator, type Page, type TestInfo, expect, test } from '@playwright/test';
import { createParent, createStaff, ownClientIp, sql } from './account-kit';
import { expectFits, expectNoTrace, expectTargets, heldFamily, hold, linkChild, loseReply, offline, parent, recordChild, request, screen, setDate, surname, tab, yearsAgo } from './children-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';
import { type TherapistAccount, createTherapist, manilaDate, setUsualHours, signInStaff } from './schedule-kit';

// "Add a family" and the corrections on a client's page (design/add-family/spec.md; ADR 0054; SKILL.md §5.34) in the
// browser against the real API and the test database. Synthetic people only (SKILL.md §1.3). Who may do what is held by
// apps/api/test/permissions-families.test.ts and db/tests; these tests hold what the screens do.

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/add-family', import.meta.url));
/** The pages of design/invite-needs-email, numbered as its pictures. */
const INVITE = fileURLToPath(new URL('../../../qa/dev-screens/invite-needs-email', import.meta.url));
const FAMILIES = /\/api\/v1\/staff\/families$/;
const coordinator = "(SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')";
const BORN: [string, string, string] = ['3', 'May', '2021'];
const BORN_YMD = '2021-05-03';

test.beforeEach(async ({ context, page }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(15_000);
  await ownClientIp(context);
});

/** 320 px, 200% zoom (half the width), the project's own size, targets, axe, and the picture. */
async function shoot(page: Page, info: TestInfo, name: string, dir = SHOTS): Promise<void> {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: Math.max(320, Math.round(size.width / 2)), height: Math.round(size.height / 2) });
  await expectFits(page, `${name} at 200% zoom`);
  await page.setViewportSize(size);
  await screen(page, info, name, dir);
}

async function shootDialog(page: Page, info: TestInfo, name: string, dir = SHOTS): Promise<void> {
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toBeVisible();
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth), `${name} fits at 320 px`).toBeLessThanOrEqual(0);
  await page.setViewportSize(size);
  await expectFits(page, name);
  await expectTargets(page, name);
  await expectNoAxeViolations(page);
  await shot(page, info, name, false, dir);
}

async function staff(page: Page, role: 'admin' | 'coordinator' | 'therapist' = 'admin'): Promise<TherapistAccount> {
  const t = await createTherapist(role);
  setUsualHours(t);
  await signInStaff(page, t);
  return t;
}

const mailOf = (who: string) => `${who}.${randomUUID().slice(0, 8)}@example.com`;
/** A Philippine mobile of this run only, as she would type it and as it is stored. */
function mobile(): { typed: string; stored: string } {
  const n = String(1_000_000 + Math.floor(Math.random() * 8_999_999));
  return { typed: `0917-${n.slice(0, 3)}-${n.slice(3)}`, stored: `+63917${n}` };
}

const box = {
  contact: (p: Page) => p.getByLabel('Contact’s full name'),
  email: (p: Page) => p.getByLabel('Email', { exact: true }),
  phone: (p: Page) => p.getByLabel(/^Phone/),
  given: (p: Page) => p.getByLabel('First name', { exact: true }),
  family: (p: Page) => p.getByLabel('Family name', { exact: true }),
};
const book = (page: Page) => page.getByRole('button', { name: 'Save and book a session' });
const only = (page: Page) => page.getByRole('button', { name: 'Save only' });
const status = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text });
const card = (page: Page, heading: string) => page.locator('section.card', { has: page.getByRole('heading', { name: heading, exact: true }) });
const h1 = (page: Page) => page.locator('h1');

interface Typed {
  relationship?: string;
  contact?: string;
  email?: string;
  phone?: string;
  given?: string;
  family?: string;
  born?: [string, string, string];
}
async function fill(page: Page, t: Typed): Promise<void> {
  if (t.relationship) await page.getByRole('radio', { name: t.relationship, exact: true }).check();
  if (t.contact !== undefined) await box.contact(page).fill(t.contact);
  if (t.email !== undefined) await box.email(page).fill(t.email);
  if (t.phone !== undefined) await box.phone(page).fill(t.phone);
  if (t.given !== undefined) await box.given(page).fill(t.given);
  if (t.family !== undefined) await box.family(page).fill(t.family);
  if (t.born) await setDate(page, ...t.born);
}

/** Clients of this family name, and what one row says. */
const countClients = (fam: string): number => Number(sql(`SELECT count(*) FROM lfh.client WHERE family_name = :'f';`, { f: fam }));
const countContacts = (name: string): number => Number(sql(`SELECT count(*) FROM lfh.guardian WHERE full_name = :'n';`, { n: name }));
const familyRow = (fam: string): string =>
  sql(
    `SELECT c.given_name || '|' || c.date_of_birth || '|' || g.full_name || '|' || coalesce(g.contact_email, '-') || '|' || coalesce(g.mobile_phone, '-') || '|' || l.relationship || '|' || l.status
     FROM lfh.client c JOIN lfh.guardian_client_link l ON l.client_id = c.id JOIN lfh.guardian g ON g.id = l.guardian_id WHERE c.family_name = :'f' ORDER BY g.created_at;`,
    { f: fam },
  );

/** Every address the page asked for: nothing typed may be in one (SKILL.md §2.4, §10.8). */
function watchAddresses(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => seen.push(decodeURIComponent(r.url())));
  page.on('framenavigated', (f) => seen.push(decodeURIComponent(f.url())));
  return seen;
}
async function expectNowhere(page: Page, addresses: readonly string[], typed: readonly string[]): Promise<void> {
  await expectNoTrace(page, typed);
  for (const t of typed) expect(addresses.filter((a) => a.toLowerCase().includes(t.toLowerCase())), `"${t}" in an address`).toEqual([]);
  const bodies = await page.evaluate(async () => {
    let text = '';
    for (const n of await caches.keys()) {
      const c = await caches.open(n);
      for (const r of await c.keys()) if (!/\.(png|jpg|jpeg|webp|avif|woff2|ico)$/.test(new URL(r.url).pathname)) text += await (await c.match(r))!.text();
    }
    const dbs = (await indexedDB.databases?.()) ?? [];
    return { text, dbs: dbs.length };
  });
  for (const t of typed) expect(bodies.text.includes(t), `"${t}" in the offline cache`).toBe(false);
  expect(bodies.dbs, 'IndexedDB databases').toBe(0);
}

/** One 60-minute session on the owner login, confirmed unless the service asks for payment. */
function session(t: TherapistAccount, seats: readonly { clientId: string; guardianId: string }[], o: { day: string; time: string; code?: string; paid?: boolean }): string {
  const code = o.code ?? 'initial_assessment';
  const was = sql(`SELECT requires_payment FROM lfh.booking_type WHERE code = :'code';`, { code });
  const pays = (on: string) => sql(`UPDATE lfh.booking_type SET requires_payment = :'on'::boolean WHERE code = :'code';`, { code, on });
  pays(String(o.paid ?? false));
  const room = sql(`INSERT INTO lfh.room (name) VALUES (:'n') RETURNING id;`, { n: `Z room ${randomUUID().slice(0, 8)}` });
  const id = sql(
    `INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
     SELECT b.id, :'t', 'face_to_face', :'room', tstzrange(:'s'::timestamptz, :'s'::timestamptz + interval '60 minutes'), ${coordinator} FROM lfh.booking_type b WHERE b.code = :'code' RETURNING id;`,
    { t: t.therapistId, room, s: `${o.day}T${o.time}:00+08:00`, code },
  );
  for (const s of seats) {
    sql(`INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id) VALUES (:'a', :'c', :'g', ${coordinator});`, { a: id, c: s.clientId, g: s.guardianId });
  }
  pays(was === 't' ? 'true' : 'false');
  if (!o.paid) sql(`UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE appointment_id = :'a';`, { a: id });
  return id;
}

/** A Tuesday to Friday some days ahead, inside the booking window and the working hours. */
function weekday(from: number): string {
  for (let n = from; ; n += 1) {
    const d = manilaDate(n);
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow >= 2 && dow <= 5) return d;
  }
}
const openClient = async (page: Page, id: string, first: string) => {
  await page.goto(`/staff/clients/client?id=${id}`);
  await expect(h1(page)).toContainText(first);
};
const noMail = (guardianId: string) => sql(`UPDATE lfh.guardian SET contact_email = NULL WHERE id = :'g';`, { g: guardianId });

async function walk(page: Page, names: readonly RegExp[]): Promise<void> {
  for (const want of names) expect(await tab(page), `keyboard order, with a visible ring: ${want}`).toMatch(want);
}

test('from a search with no match to the booked session: errors, the email suggestion, saved, booked, payment', async ({ page }, info) => {
  const problems = watchConsole(page);
  const addresses = watchAddresses(page);
  await staff(page);
  const fam = surname();
  const contact = `Ana ${fam}`;
  const tel = mobile();
  const name = `ana.${randomUUID().slice(0, 8)}`;

  // AF-01, AF-02: beside the title, and in the box when nobody matches.
  await page.goto('/staff/clients');
  await expect(page.locator('.phead').getByRole('link', { name: 'Add a family' })).toHaveAttribute('href', '/staff/clients/new?from=clients');
  await page.getByLabel('Search by name').fill(fam);
  await expect(page.getByRole('heading', { name: `No clients match “${fam}”` })).toBeVisible();
  await shoot(page, info, '01-clients-no-match');
  await page.locator('section', { has: page.getByRole('heading', { name: /^No clients match/ }) }).getByRole('link', { name: 'Add a family' }).last().click();
  await page.waitForURL('**/staff/clients/new?from=clients');
  await expect(h1(page)).toHaveText('Add a family');
  await expect(h1(page)).toBeFocused();
  await expect(page).toHaveTitle('Add a family, staff | Love Faith Hope');
  await expect(page.getByRole('link', { name: 'All clients' })).toHaveAttribute('href', '/staff/clients');
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(page.getByText('Before you save: the privacy notice')).toBeVisible();
  const notice = page.locator('section[aria-labelledby="af-privacy-h"]');
  await expect(notice.getByText('The clinic owner decides the words.')).toBeVisible();
  await expect(notice.locator('.flag')).toHaveText(['NEEDS CLINIC APPROVAL', 'OPEN §16.89']);
  await shoot(page, info, '02-add-a-family');
  expect(await page.locator('main input, main select').evaluateAll((all) => all.filter((x) => !/radio|checkbox/.test((x as HTMLInputElement).type) && x.getAttribute('autocomplete') !== 'off').length), 'autocomplete off on every box').toBe(0);

  // Nothing typed: the summary takes focus, each line goes to its box.
  await book(page).click();
  const summary = page.locator('.err-summary');
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('Please check 6 things');
  for (const line of ['Choose who the contact is.', 'Enter the contact’s full name.', 'Enter an email, or tick “This family has no email”.', 'Enter the client’s first name.', 'Enter the client’s family name.', 'Enter the client’s birth date.']) {
    await expect(summary.getByRole('link', { name: line })).toBeVisible();
  }
  await shoot(page, info, '03-errors');
  await summary.getByRole('link', { name: 'Enter the client’s birth date.' }).click();
  await expect(page.getByLabel('Day', { exact: true })).toBeFocused();
  await summary.getByRole('link', { name: 'Choose who the contact is.' }).click();
  await expect(page.getByRole('radio', { name: 'Mother' })).toBeFocused();

  // One box at a time: its own error on leaving it, never while typing.
  await box.email(page).fill('ana at example');
  await expect(page.getByText('Check the email. It should look like name@example.com.')).toHaveCount(0);
  await box.phone(page).fill('0917 12');
  await expect(page.locator('#af-email-err')).toHaveText('Check the email. It should look like name@example.com.');
  await box.given(page).focus();
  await expect(page.locator('#af-phone-err')).toHaveText('Type a full number, like 0917 000 0000, or start with + for another country.');
  await setDate(page, '31', 'April', '2021');
  await box.given(page).focus();
  await expect(page.locator('#af-birth-err')).toHaveText('31 April 2021 isn’t on the calendar. Check the day, month and year.');

  // AF-17, then AF-16 to read back.
  await fill(page, { relationship: 'Mother', contact, email: `${name}@gmial.com`, phone: tel.typed });
  await expect(page.getByText('Did you mean gmail.com?')).toBeVisible();
  await box.given(page).fill('Lia');
  await box.family(page).fill(fam);
  await setDate(page, ...BORN);
  await box.given(page).focus();
  await expect(page.locator('#af-birth-err')).toHaveCount(0);
  await expect(page.getByText(/^\d+ years old today\. Does that sound right\?$/)).toBeVisible();
  await expect(page.locator('#af-rel-err')).toHaveCount(0); // gone with the choice
  await shoot(page, info, '04-email-suggestion');
  await page.getByRole('button', { name: 'Use gmail.com' }).click();
  await expect(box.email(page)).toBeFocused();
  await expect(box.email(page)).toHaveValue(`${name}@gmail.com`);
  await box.email(page).fill(` ${name.toUpperCase()}@Example.com`);
  await box.contact(page).focus();
  await expect(page.locator('.af-read')).toHaveText(`${name}@example.com`);
  await expect(page.getByText('Read it back to the family')).toBeVisible();
  await expect(box.phone(page)).toHaveValue(`0${tel.stored.slice(3, 6)} ${tel.stored.slice(6, 9)} ${tel.stored.slice(9)}`);
  await shoot(page, info, '05-filled');

  // Saving: one button that says so, nothing can be changed, no second press.
  const saving = await hold(page, FAMILIES, 'POST');
  await book(page).click();
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();
  await expect(only(page)).toHaveCount(0);
  await expect(box.given(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Saving…' }).click({ force: true });
  await shoot(page, info, '06-saving');
  expect(saving.count()).toBe(1);
  saving.go();

  // AF-60 on the booking page, the family and the client chosen; the word in the address is gone.
  await page.waitForURL(/\/staff\/book\?client=[0-9a-f-]+&guardian=[0-9a-f-]+$/);
  expect(familyRow(fam)).toBe(`Lia|${BORN_YMD}|${contact}|${name}@example.com|${tel.stored}|mother|confirmed`);
  const saved = status(page, `Ana and Lia are saved`);
  await expect(saved).toContainText('No email was sent. Now choose the service.');
  await expect(saved).toBeFocused();
  await expect(page.locator('#bk-family .bk-picked')).toContainText(contact);
  await expect(page.locator('#bk-client .bk-picked')).toContainText(`Lia ${fam}`);
  await expect(page.getByText('No email on file')).toHaveCount(0);
  await shoot(page, info, '07-booking-family-saved');
  await page.reload();
  await expect(page.locator('#bk-family .bk-picked')).toContainText(contact);
  await expect(saved).toHaveCount(0);

  // AF-100, AF-103, then AF-102 with "Add payment screenshot".
  await expect(page.getByText('Ana gets an email about this booking. The change log records that you booked it.')).toBeVisible();
  await page.getByRole('radio', { name: /^Initial Assessment/ }).check();
  await expect(page.getByText('This booking waits until a payment screenshot is added and you approve it. Ana has no portal account, so ask for the screenshot, then add it yourself.').first()).toBeVisible();
  await page.getByRole('radio', { name: 'Face-to-face', exact: true }).check();
  await page.getByLabel('Day', { exact: true }).fill(weekday(info.project.name === 'phone' ? 5 : 9));
  await page.getByRole('radio', { name: '10:00 AM', exact: true }).check();
  await shoot(page, info, '08-booking-ready');
  const before = addresses.length;
  await page.getByRole('button', { name: 'Book, waiting for payment' }).click();
  const booked = status(page, 'Booked.');
  await expect(booked).toContainText('Status: waiting for payment. An email is on its way to Ana.');
  await expect(page.locator('main')).not.toContainText('later update');
  await expect(page.getByText('has no email on file')).toHaveCount(0);
  await expect(booked.getByRole('link', { name: 'Add payment screenshot' })).toBeVisible();
  await shoot(page, info, '09-booked');
  const seat = sql(`SELECT p.id FROM lfh.appointment_participant p JOIN lfh.client c ON c.id = p.client_id WHERE c.family_name = :'f';`, { f: fam });
  // The seat comes with the answer: nobody opened the client's page, so nothing reads it (and the access log has no visit).
  expect(addresses.slice(before).filter((a) => /\/api\/v1\/staff\/clients\/[0-9a-f-]{36}$/.test(a)), 'reads of the client’s page').toEqual([]);
  await booked.getByRole('link', { name: 'Add payment screenshot' }).click();
  await page.waitForURL(`**/staff/payments/add?seat=${seat}`);
  await expect(page.locator('main')).toContainText('Lia');
  await expectNowhere(page, addresses, [fam, name, tel.stored.slice(3), tel.typed, 'Lia H']);
  expect(problems).toEqual([]);
});

test('no email: what she must do herself, on every page, then an email is added', async ({ page }, info) => {
  const problems = watchConsole(page);
  const t = await staff(page, 'coordinator');
  const fam = surname();
  const contact = `Ben ${fam}`;
  const tel = mobile();

  // AF-04, from the booking page.
  await page.goto('/staff/book');
  await expect(page.locator('main')).toContainText('the session waits until a payment screenshot is added and you approve it. The family can add it in the portal, or you can add it for them.');
  await page.getByLabel('Parent’s or client’s name').fill(fam);
  await expect(page.getByText('No family matches that name.')).toBeVisible();
  await shoot(page, info, '10-booking-no-match');
  await page.getByRole('link', { name: 'Add a family' }).click();
  await page.waitForURL('**/staff/clients/new?from=book');
  await expect(page.getByRole('link', { name: 'Book for a family' }).first()).toHaveAttribute('href', '/staff/book');

  // AF-21: the box goes, the phone is needed; the typed email comes back when unticked.
  await fill(page, { relationship: 'Father', contact, email: 'ben@example.com', given: 'Rio', family: fam, born: BORN });
  const none = page.getByRole('checkbox', { name: 'This family has no email' });
  await none.check();
  await expect(none).toBeFocused();
  await expect(box.email(page)).toHaveCount(0);
  await expect(page.getByText('You’ll need to tell them everything yourself')).toBeVisible();
  await expect(page.getByLabel('Phone', { exact: true })).toBeVisible();
  await none.uncheck();
  await expect(box.email(page)).toHaveValue('ben@example.com');
  await none.check();
  await only(page).click();
  await expect(page.locator('.err-summary')).toContainText('Please check 1 thing');
  await expect(page.locator('.err-summary')).toContainText('Enter a phone number, so you can reach this family.');
  await shoot(page, info, '11-no-email'); // the box was left meanwhile: its own error is still there
  await expect(page.locator('#af-phone-err')).toHaveText('Enter a phone number, so you can reach this family.');
  await box.phone(page).fill(tel.typed);
  await book(page).click();
  await page.waitForURL(/\/staff\/book\?client=/);
  expect(familyRow(fam)).toBe(`Rio|${BORN_YMD}|${contact}|-|${tel.stored}|father|confirmed`);

  // AF-64, AF-101, AF-65 with how to pay, AF-110.
  const warn = page.locator('.bk-noemail');
  await expect(warn).toContainText('No email on file');
  await expect(warn).toContainText('Tell this family about the booking yourself. For an online session, send them the Zoom link yourself, after the booking is confirmed.');
  await expect(page.getByText('No email goes out, because Ben has none on file. The change log records that you booked it.')).toBeVisible();
  await page.getByRole('radio', { name: /^Initial Assessment/ }).check();
  await page.getByRole('radio', { name: 'Face-to-face', exact: true }).check();
  const day = weekday(info.project.name === 'phone' ? 6 : 10);
  await page.getByLabel('Day', { exact: true }).fill(day);
  await page.getByRole('radio', { name: '9:00 AM', exact: true }).check();
  await shoot(page, info, '12-booking-no-email');
  await page.getByRole('button', { name: 'Book, waiting for payment' }).click();
  await expect(status(page, 'Booked.')).not.toContainText('An email');
  await expect(warn).toContainText('Ben has no email on file');
  await expect(warn).toContainText('Tell the family yourself: the day and time, and how to pay.');
  // ADR 0071: one box says why there is no code, and the invite card is not there.
  const why = 'To make an invite code for Ben, add an email first. The code works only with that email.';
  await expect(warn.locator('p')).toHaveText([/^Tell the family yourself:/, `${why} NEEDS CLINIC APPROVAL: wording`]);
  await expect(page.getByRole('region', { name: 'Family without a portal account?' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /invite code/i })).toHaveCount(0);
  await shoot(page, info, '08-booked-no-email', INVITE);

  // AF-105, AF-108 on Move and Cancel.
  const a = sql(`SELECT p.appointment_id FROM lfh.appointment_participant p JOIN lfh.client c ON c.id = p.client_id WHERE c.family_name = :'f';`, { f: fam });
  await page.goto(`/staff/move?id=${a}`);
  await expect(page.getByText('Ben has no email on file. Tell the family the new time yourself.')).toBeVisible();
  await page.getByRole('radio', { name: '11:00 AM', exact: true }).check();
  await shoot(page, info, '14-move-no-email');
  await page.getByRole('button', { name: 'Move the session' }).click();
  await expect(status(page, 'Moved.')).toContainText('Ben has no email on file. Tell the family the new time yourself.');
  await expect(status(page, 'Moved.')).not.toContainText('on its way');
  await shoot(page, info, '15-moved-no-email');

  // AF-66, and "Add an email" from a booking page opens the dialog itself.
  const ids = sql(`SELECT l.client_id || ' ' || l.guardian_id FROM lfh.guardian_client_link l JOIN lfh.client c ON c.id = l.client_id WHERE c.family_name = :'f';`, { f: fam }).split(' ');
  await openClient(page, ids[0]!, 'Rio');
  const family = card(page, 'Family');
  await expect(family).toContainText('Tell this family about bookings yourself. Send the Zoom link yourself, after a booking is confirmed.');
  await expect(family.getByRole('button', { name: /^Edit email/ })).toHaveCount(0);
  await family.getByRole('button', { name: /^Show phone/ }).click();
  await expect(page.locator('.ch-shown')).toBeFocused();
  await expect(family.locator('.bk-noemail p').last()).toHaveText(`${why} NEEDS CLINIC APPROVAL: wording`);
  await expect(family.getByRole('button', { name: /invite code/i })).toHaveCount(0);
  await shoot(page, info, '02-client-no-email', INVITE);
  await page.goto(`/staff/book?client=${ids[0]}&guardian=${ids[1]}`);
  await warn.getByRole('link', { name: 'Add an email' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Ben’s email' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/staff/clients/client\\?id=${ids[0]}$`));
  const mail = mailOf('ben');
  await expect(dialog.locator('#ch-email-hint')).toHaveText(
    'Booking emails for this family go to this address, and an invite code works only with it. Read it back to the family. The change log keeps your name and the time. NEEDS CLINIC APPROVAL: wording',
  );
  await dialog.getByLabel('New email').fill(mail);
  await shootDialog(page, info, '03-add-email', INVITE);
  // The page's own reload fails: the saved email still brings the code button (spec §4).
  const client = new RegExp(`/api/v1/staff/clients/${ids[0]}$`);
  await page.route(client, (r) => r.abort());
  await dialog.getByRole('button', { name: 'Save email' }).click();
  const savedBox = status(page, 'Ben’s email is saved');
  await expect(savedBox).toBeFocused();
  await expect(savedBox).toContainText('You can now create an invite code for Ben. The code works only with this email. NEEDS CLINIC APPROVAL: wording');
  await expect(family.getByRole('button', { name: /^Edit email/ })).toBeVisible();
  await expect(family.getByRole('button', { name: /^Show phone and email/ })).toBeVisible();
  await expect(family.locator('.bk-noemail')).toHaveCount(0);
  await expect(family).toContainText('An invite code works only with the email on file. Check that email with Ben first.');
  await expect(page.locator('main')).not.toContainText(mail); // the address is never shown by itself
  await shoot(page, info, '04-first-email-saved', INVITE);
  await page.keyboard.press('Tab');
  await expect(savedBox.getByRole('button')).toBeFocused();
  await page.keyboard.press('Enter');
  const make = family.getByRole('button', { name: `Create an invite code for ${contact}` });
  await expect(make).toBeFocused();
  await expect(make).toBeInViewport({ ratio: 1 });
  expect(sql(`SELECT count(*) FROM lfh.link_invite WHERE guardian_id = :'g';`, { g: ids[1]! })).toBe('0'); // it made none

  // IE-08: somebody took the email away meanwhile. No code, its own words, and the page shows "No email on file" again.
  await page.unroute(client);
  noMail(ids[1]!);
  await make.press('Enter');
  await expect(family.getByRole('alert')).toHaveText('No code was made, because Ben has no email on file. Add an email, then try again. NEEDS CLINIC APPROVAL: wording');
  await expect(family.locator('.bk-noemail')).toBeVisible();
  await expect(make).toHaveCount(0);
  await expect(savedBox).toHaveCount(0); // it said a code can be made
  await shoot(page, info, '10-no-email-after-all', INVITE);
  await family.getByRole('button', { name: /^Add an email/ }).click();
  await dialog.getByLabel('New email').fill(mail);
  await dialog.getByRole('button', { name: 'Save email' }).click();
  await expect(savedBox).toBeFocused();
  await expect(family.getByRole('alert')).toHaveCount(0);
  // Once the code is made, the box's link has nothing to go to: it leaves, and the focus is on the code (spec §4).
  await expect(savedBox.getByRole('button')).toBeVisible();
  await make.click();
  await expect(family.locator('.ch-box')).toBeFocused();
  await expect(savedBox).toContainText('The code works only with this email.');
  await expect(savedBox.getByRole('button')).toHaveCount(0);
  await openClient(page, ids[0]!, 'Rio');
  await shoot(page, info, '05-client-email-on-file', INVITE);
  await make.click();
  await expect(family.locator('.ch-box')).toBeFocused();
  await expect(family.locator('.ch-box')).toContainText('It works only with the email on file, so tell Ben which email to use.');
  await expect(family).not.toContainText('Check that email with Ben first.');
  await shoot(page, info, '06-client-code-made', INVITE);

  // With an email: AF-106, AF-104, AF-109, AF-107.
  await page.goto(`/staff/move?id=${a}`);
  await expect(page.getByText('Ben gets an email with the new time. Old reminders are cancelled. The status stays as it is.')).toBeVisible();
  await page.getByRole('radio', { name: '2:00 PM', exact: true }).check();
  await page.getByRole('button', { name: 'Move the session' }).click();
  await expect(status(page, 'Moved.')).toContainText('The status stays as it was. An email with the new time is on its way to Ben. Old reminders are cancelled.');
  await shoot(page, info, '17-moved');
  await page.goto(`/staff/cancel?id=${a}`);
  await expect(page.getByText('Ben gets an email about the cancellation. It doesn’t give the reason.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel the session' }).click();
  await expect(status(page, 'Cancelled.')).toContainText('An email about this is on its way to Ben. It doesn’t give the reason. The change log records that you cancelled it, with the reason.');
  await shoot(page, info, '18-cancelled');

  // Two families in one session: both named, or a line for each when only one has an email (§10.1).
  const [x, y] = ['Cara', 'Dino'].map((who) => heldFamily({ given: 'Ivo', family: surname(), born: yearsAgo(8) }, `${who} ${fam}`));
  for (const k of [x!, y!]) {
    sql(
      `INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, marked_by_user_id) SELECT :'c', b.id, 'marked_by_staff', ${coordinator} FROM lfh.booking_type b WHERE b.code = 'initial_assessment';
       INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id)
       SELECT :'c', b.id, 'existing_client', u.id FROM lfh.booking_type b, lfh.app_user u WHERE b.code = 'social_dyad' AND u.email = 'therapist.1@example.invalid';`,
      { c: k.clientId },
    );
  }
  const dyad = session(t, [x!, y!], { day: weekday(info.project.name === 'phone' ? 7 : 11), time: '14:00', code: 'social_dyad' });
  await page.goto(`/staff/cancel?id=${dyad}`);
  await expect(page.locator('main')).toContainText(/(Cara and Dino|Dino and Cara) get an email about the cancellation\. It doesn’t give the reason\./);
  noMail(y!.guardianId);
  await page.reload();
  await expect(page.locator('main')).toContainText('Cara gets an email about the cancellation.');
  await expect(page.getByText('Dino has no email on file. Tell the family yourself.')).toBeVisible();
  await shoot(page, info, '19-cancel-several-families');
  // Exactly the two this test makes itself: the reload that fails, and the code refused for a contact with no email.
  expect(problems).toEqual([expect.stringContaining('net::ERR_FAILED'), expect.stringContaining('status of 409')]);
});

const endLink = (g: string, c: string) =>
  sql(
    `UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_at = now(), revoke_reason = 'entered_in_error', revoked_by_user_id = ${coordinator} WHERE guardian_id = :'g' AND client_id = :'c';`,
    { g, c },
  );
const endedLine = (contact: string, child: string) =>
  `${contact}’s link to ${child} has ended, so ${contact} gets no email about ${child}’s session, and nobody is emailed instead. Decide who needs to know, then tell them yourself.`;

test('several contacts in one session, some links ended: a line for each contact and client, never merged by first name (§10.3)', async ({ page }) => {
  const problems = watchConsole(page);
  const t = await staff(page);
  // Two different contacts, both called Ana.
  const [x, y] = ['Pia', 'Gab'].map((given) => heldFamily({ given, family: surname(), born: yearsAgo(8) }, `Ana ${surname()}`)) as [ReturnType<typeof heldFamily>, ReturnType<typeof heldFamily>];
  for (const k of [x, y]) {
    sql(
      `INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, marked_by_user_id) SELECT :'c', b.id, 'marked_by_staff', ${coordinator} FROM lfh.booking_type b WHERE b.code = 'initial_assessment';
       INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id)
       SELECT :'c', b.id, 'existing_client', u.id FROM lfh.booking_type b, lfh.app_user u WHERE b.code = 'social_dyad' AND u.email = 'therapist.1@example.invalid';`,
      { c: k.clientId },
    );
  }
  const a = session(t, [x, y], { day: weekday(12), time: '15:00', code: 'social_dyad' });
  endLink(y.guardianId, y.clientId);
  const ended = page.locator('main [data-ended]');
  await page.goto(`/staff/cancel?id=${a}`);
  // One Ana is linked and gets the email; the other Ana's link has ended.
  await expect(page.locator('main')).toContainText('Ana gets an email about the cancellation.');
  await expect(ended).toHaveCount(1);
  await expect(ended).toContainText(endedLine('Ana', 'Gab'));
  endLink(x.guardianId, x.clientId);
  await page.reload();
  await expect(ended).toHaveCount(2);
  await expect(ended.filter({ hasText: endedLine('Ana', 'Pia') })).toHaveCount(1);
  await expect(ended.filter({ hasText: endedLine('Ana', 'Gab') })).toHaveCount(1);
  await expect(page.locator('main')).not.toContainText(/gets? an email|no email on file|tell the family/i);
  await page.getByRole('button', { name: 'Cancel the session' }).click();
  await expect(status(page, 'Cancelled.')).toBeVisible();
  await expect(ended).toHaveCount(2);
  await expect(page.locator('main')).not.toContainText(/on its way|no email on file|tell the family/i);
  expect(problems).toEqual([]);
});

test('AF-129: a therapist who no longer sees the contact is told only that, once, on Move and Cancel, before and after', async ({ page }) => {
  const t = await staff(page, 'therapist');
  const unknown = 'You can’t see whether an email reaches this family. Ask the clinic office to tell them.';
  const only = async () => {
    await expect(page.getByText(unknown)).toHaveCount(1);
    await expect(page.locator('main')).not.toContainText(/link to|has ended|no email on file|tell the family|gets an email|on its way/i);
  };
  const f = heldFamily({ given: 'Pia', family: surname(), born: yearsAgo(8) }, `Ana ${surname()}`);
  const a = session(t, [f], { day: weekday(14), time: '09:00' });
  endLink(f.guardianId, f.clientId);
  await page.goto(`/staff/move?id=${a}`);
  await only();
  await page.getByRole('radio', { name: '11:00 AM', exact: true }).check();
  await page.getByRole('button', { name: 'Move the session' }).click();
  await expect(status(page, 'Moved.')).toBeVisible();
  await only();
  await page.goto(`/staff/cancel?id=${a}`);
  await only();
  await page.getByRole('button', { name: 'Cancel the session' }).click();
  await expect(status(page, 'Cancelled.')).toBeVisible();
  await only();
});

test('AF-129 after Cancel: the contact is still seen through another client, but this client no longer is (§10.3)', async ({ page }) => {
  const t = await staff(page, 'therapist');
  const ana = `Ana ${surname()}`;
  const [f, g] = ['Pia', 'Gab'].map((given) => heldFamily({ given, family: surname(), born: yearsAgo(8) }, ana)) as [ReturnType<typeof heldFamily>, ReturnType<typeof heldFamily>];
  // Pia's Ana is also Gab's contact, and Gab stays on the therapist's calendar.
  sql(
    `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
     VALUES (:'g', :'c', 'mother', 'confirmed', ${coordinator}, ${coordinator}, now());`,
    { g: f.guardianId, c: g.clientId },
  );
  const a = session(t, [f], { day: weekday(14), time: '09:00' });
  session(t, [{ clientId: g.clientId, guardianId: f.guardianId }], { day: weekday(14), time: '13:00' });
  endLink(f.guardianId, f.clientId);
  await page.goto(`/staff/cancel?id=${a}`);
  await expect(page.locator('main [data-ended]')).toContainText(endedLine('Ana', 'Pia'));
  await page.getByRole('button', { name: 'Cancel the session' }).click();
  await expect(status(page, 'Cancelled.')).toContainText('You can’t see whether an email reaches this family. Ask the clinic office to tell them.');
  await expect(status(page, 'Cancelled.')).not.toContainText(/on its way|has ended|no email on file|tell the family/i);
});

test('the client is on record already: use it, add the contact to it, or a different child', async ({ page }, info) => {
  const problems = watchConsole(page);
  await staff(page);
  const fam = surname();
  const first = heldFamily({ given: 'Mia', family: fam, born: BORN_YMD }, `Joy ${fam}`);
  const typed = { relationship: 'Father', contact: `Dan ${fam}`, email: mailOf('dan'), given: 'mia', family: fam.toUpperCase(), born: BORN };

  await page.goto('/staff/clients/new?from=clients');
  await fill(page, typed);
  await book(page).click();
  await expect(h1(page)).toHaveText('Mia may already be in your records');
  await expect(h1(page)).toBeFocused();
  await expect(page.getByText('Possible match', { exact: true })).toBeVisible();
  await expect(page.getByText('Nothing is saved yet. Compare, then choose.')).toBeVisible();
  const rows = page.getByRole('table', { name: 'Compare' }).getByRole('row');
  await expect(rows.nth(1)).toContainText(/Client.*Same/);
  await expect(rows.nth(2)).toContainText(/Birth date.*Same.*3 May 2021.*3 May 2021/);
  await expect(rows.nth(3)).toContainText(/Contact.*Different.*Dan .*, father.*Joy .*, mother/);
  await expect(page.getByText('Booking opens next.')).toBeVisible();
  await expect(page.getByText('The site logs each time a possible match is shown.')).toBeVisible();
  expect(countClients(fam)).toBe(1);
  await shoot(page, info, '20-match-client');

  // Back keeps what she typed, with the focus on the button she pressed.
  await page.getByRole('button', { name: 'Back to what you typed' }).click();
  await expect(book(page)).toBeFocused();
  await expect(box.contact(page)).toHaveValue(typed.contact);

  // Use this client: nothing typed is saved; booking opens on the contact on record.
  await book(page).click();
  await page.getByRole('button', { name: 'Use this client' }).click();
  await page.waitForURL(`**/staff/book?client=${first.clientId}&guardian=${first.guardianId}`);
  await expect(status(page, 'You’re using Mia’s record')).toContainText('Nothing you typed was saved.');
  await expect(page.locator('#bk-family .bk-picked')).toContainText(`Joy ${fam}`);
  expect(countContacts(typed.contact)).toBe(0);
  await shoot(page, info, '21-booking-client-used');

  // Add Dan to Mia's family, with "Save only": the client's page, AF-62.
  await page.goto('/staff/clients/new?from=clients');
  await fill(page, typed);
  await only(page).click();
  await expect(page.getByText('The client’s page opens next.')).toBeVisible();
  await page.getByRole('button', { name: 'Add Dan to Mia’s family' }).click();
  await page.waitForURL(new RegExp(`/staff/clients/client\\?id=${first.clientId}$`));
  await expect(status(page, 'Dan is added to Mia’s family')).toContainText('No email was sent.');
  await expect(status(page, 'Dan is added to Mia’s family')).toBeFocused();
  await expect(card(page, 'Family')).toContainText(`Dan ${fam}`);
  expect(countClients(fam)).toBe(1);
  await shoot(page, info, '22-contact-added');

  // Two contacts now: booking asks which one.
  await page.goto('/staff/clients/new?from=book');
  await fill(page, { ...typed, contact: `Eva ${fam}`, email: mailOf('eva') });
  await book(page).click();
  await page.getByRole('button', { name: 'Use this client' }).click();
  await page.waitForURL(`**/staff/book?client=${first.clientId}`);
  await expect(page.getByRole('list', { name: 'Families' }).getByRole('listitem')).toHaveCount(2);
  await shoot(page, info, '23-booking-which-contact');
  await page.getByRole('button', { name: `Choose Dan ${fam}` }).click();
  await expect(page.locator('#bk-client .bk-picked')).toContainText(`Mia ${fam}`);

  // A different child: the words say what it means, then both are on record.
  await page.goto('/staff/clients/new?from=clients');
  await fill(page, { ...typed, contact: `Eva ${fam}`, email: mailOf('eva') });
  await only(page).click();
  await page.getByText('This is a different child', { exact: true }).click();
  await expect(page.getByText('You’ll have two clients with the same name and birth date. The site can’t join them later.')).toBeVisible();
  await shoot(page, info, '24-different-child');
  await page.getByRole('button', { name: 'Save as a new client' }).click();
  await expect(status(page, 'Eva and mia are saved')).toBeFocused();
  await expect(status(page, 'Eva and mia are saved')).toContainText('Book the first session when you’re ready.');
  expect(Number(sql(`SELECT count(*) FROM lfh.client WHERE lower(family_name) = lower(:'f');`, { f: fam }))).toBe(2);

  // Several of the same: the list, Compare, and back to the list.
  await page.goto('/staff/clients/new?from=clients');
  await fill(page, { ...typed, contact: `Fe ${fam}`, email: mailOf('fe') });
  await only(page).click();
  await expect(h1(page)).toHaveText('mia may be in your records more than once');
  await expect(page.locator('.af-rows > li')).toHaveCount(2);
  await shoot(page, info, '25-several-clients');
  await page.getByRole('button', { name: new RegExp(`^Compare with Eva ${fam}’s child$`) }).click();
  await expect(h1(page)).toHaveText('mia may already be in your records');
  await expect(h1(page)).toBeFocused();
  await page.getByRole('button', { name: 'Back to the list' }).click();
  await page.getByText('None of these is the child').click();
  await page.getByRole('button', { name: 'Save as a new client' }).click();
  await expect(status(page, 'Fe and mia are saved')).toBeFocused();
  expect(problems).toEqual([]);
});

test('a parent’s waiting request, and a new match that appears only when saving', async ({ page }, info) => {
  await staff(page);
  const p = await parent('Nena');
  const r = request(p, { given: 'Kai', born: BORN_YMD });
  const typed = { relationship: 'Mother', contact: `Nena ${p.family}`, email: mailOf('nena'), given: 'Kai', family: p.family, born: BORN };

  await page.goto('/staff/clients/new?from=clients');
  await fill(page, typed);
  await book(page).click();
  await expect(h1(page)).toHaveText('Nena already asked to add Kai');
  await expect(page.getByRole('columnheader', { name: 'In the request' })).toBeAttached();
  await expect(page.getByText('Answer it there, then book. What you typed here isn’t kept.')).toBeVisible();
  await shoot(page, info, '26-match-request');

  // Different; but meanwhile someone saved the same email: the new match is shown, nothing is saved.
  const other = heldFamily({ given: 'Tim', family: surname(), born: BORN_YMD }, 'Olga Halimbawa', null);
  sql(`UPDATE lfh.guardian SET contact_email = :'e' WHERE id = :'g';`, { e: typed.email, g: other.guardianId });
  await page.getByText('This is a different child', { exact: true }).click();
  await page.getByRole('button', { name: 'Save as a new client' }).click();
  await expect(h1(page)).toHaveText('Nena may already be in your records');
  await expect(h1(page)).toBeFocused();
  await expect(page.getByRole('table').getByRole('row').filter({ hasText: 'Email' })).toContainText(/Same.*nena\./s);
  expect(countClients(p.family)).toBe(1); // the request's own
  // The way to the other child's page asks first.
  await page.getByRole('link', { name: 'Open Tim’s page' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Leave without saving?' })).toBeVisible();
  await page.getByRole('button', { name: 'Stay on this page' }).click();

  // Back to the form: the child's answer still counts; a changed birth date forgets it.
  await page.getByRole('button', { name: 'Back to what you typed' }).click();
  await book(page).click();
  await expect(h1(page)).toHaveText('Nena may already be in your records');
  await page.getByRole('button', { name: 'Back to what you typed' }).click();
  await page.getByLabel('Year', { exact: true }).fill('2020');
  await page.getByLabel('Year', { exact: true }).fill('2021');
  await box.given(page).fill('Kay');
  await box.given(page).fill('Kai');
  await page.getByLabel('Day', { exact: true }).fill('4');
  await book(page).click();
  await expect(h1(page)).toHaveText('Nena may already be in your records'); // another date: the request no longer matches
  await page.getByRole('button', { name: 'Back to what you typed' }).click();
  await page.getByLabel('Day', { exact: true }).fill('3');
  await book(page).click();
  await expect(h1(page)).toHaveText('Nena may already be in your records');

  // Open the request: it goes to that request without the question.
  await page.goto('/staff/clients/new?from=clients').catch(() => undefined);
  await page.waitForURL('**/staff/clients/new?from=clients');
  await fill(page, typed);
  await book(page).click();
  await page.getByRole('button', { name: 'Open the request' }).click();
  await page.waitForURL(`**/staff/child-links?request=${r.requestId}`);
  await expect(page.locator('main')).toContainText('Kai');
  expect(countClients(p.family)).toBe(1);
});

test('the contact is on record already: no account, the same phone only, and an account with the check', async ({ page }, info) => {
  const problems = watchConsole(page);
  await staff(page);
  const fam = surname();
  const held = heldFamily({ given: 'Noa', family: fam, born: yearsAgo(6) }, `Grace ${fam}`, null);
  const mail = mailOf('grace');
  const tel = mobile();
  sql(`UPDATE lfh.guardian SET contact_email = :'e', mobile_phone = :'p' WHERE id = :'g';`, { e: mail, p: tel.stored, g: held.guardianId });

  // AF-37: add the child to the family on record; the email and phone stay.
  await page.goto('/staff/clients/new?from=clients');
  await fill(page, { relationship: 'Mother', contact: `Grace ${fam}`, email: mail, phone: mobile().typed, given: 'Sam', family: fam, born: BORN });
  await book(page).click();
  await expect(h1(page)).toHaveText('Grace may already be in your records');
  const rows = page.getByRole('table', { name: 'Compare' });
  await expect(rows.getByRole('row').filter({ hasText: 'Email' })).toContainText(/Same/);
  await expect(rows.getByRole('row').filter({ hasText: 'Phone' })).toContainText(/Different/);
  await expect(page.locator('main')).not.toContainText(tel.stored); // never the number on record
  await expect(page.getByText('The email and phone on record stay as they are.')).toBeVisible();
  await page.getByText('This is a different person', { exact: true }).click();
  await expect(page.getByText('Two people can share one email. Booking emails for both will go to it.')).toBeVisible();
  await expect(page.getByText('Grace will be saved as Sam’s mother.')).toBeVisible();
  await shoot(page, info, '30-match-contact');
  await page.getByRole('button', { name: 'Add Sam to Grace’s family' }).click();
  await page.waitForURL(new RegExp(`/staff/book\\?client=[0-9a-f-]+&guardian=${held.guardianId}$`));
  await expect(status(page, 'Grace and Sam are saved')).toBeVisible();
  expect(sql(`SELECT contact_email || mobile_phone FROM lfh.guardian WHERE id = :'g';`, { g: held.guardianId })).toBe(mail + tel.stored);
  expect(countContacts(`Grace ${fam}`)).toBe(1);

  // Same phone only: a second contact with the same phone, in so many words.
  await page.goto('/staff/clients/new?from=clients');
  await fill(page, { relationship: 'Father', contact: `Hugo ${fam}`, email: mailOf('hugo'), phone: tel.typed, given: 'Pam', family: fam, born: BORN });
  await only(page).click();
  await page.getByText('This is a different person', { exact: true }).click();
  await expect(page.getByText('Two people can share one phone number.')).toBeVisible();
  await page.getByRole('button', { name: 'Save as a new contact' }).click();
  await expect(status(page, 'Hugo and Pam are saved')).toBeFocused();

  // An account: the check, never ticked in advance, and the API never asked without it.
  const p = await parent('Rosa');
  let sent = 0;
  page.on('request', (r) => {
    if (FAMILIES.test(r.url())) sent += 1;
  });
  await page.goto('/staff/clients/new?from=clients');
  await fill(page, { relationship: 'Grandparent', contact: `Rosa ${p.family}`, email: p.email.toUpperCase(), given: 'Ida', family: p.family, born: BORN });
  await only(page).click();
  await expect(h1(page)).toHaveText('Rosa has a portal account');
  const tick = page.getByRole('checkbox', { name: `I checked who Rosa ${p.family} is, and that Rosa is Ida’s grandparent.` });
  await expect(tick).not.toBeChecked();
  await expect(page.getByText('Use a number you already have on record, not one given to you now.')).toBeVisible();
  await page.getByRole('button', { name: 'Show Rosa’s number' }).click();
  await expect(page.locator('.cl-phone')).toBeFocused();
  await expect(page.locator('.cl-phone')).toHaveText('+15550119876');
  await page.getByRole('button', { name: 'Add Ida to Rosa’s account' }).click();
  await expect(page.locator('#af-check-err')).toHaveText('Tick the box once you have checked. If you haven’t, don’t add the child yet.');
  await expect(tick).toBeFocused();
  expect(sent).toBe(1);
  expect(countClients(p.family)).toBe(0);
  await page.getByText('This is a different person', { exact: true }).click();
  await expect(page.getByText('This email already belongs to Rosa’s account. The new contact can’t use it to sign up later.')).toBeVisible();
  await expect(page.getByText('Rosa will be saved as Ida’s grandparent.')).toBeVisible();
  await shoot(page, info, '31-match-account-not-ticked');
  await tick.check();
  await page.getByRole('button', { name: 'Add Ida to Rosa’s account' }).click();
  await expect(status(page, 'Rosa and Ida are saved')).toBeFocused();
  expect(familyRow(p.family)).toContain('|grandparent|confirmed');
  expect(problems).toEqual([]);
});

test('an own contact who shares a phone or email with someone on record: only the same name is the same person', async ({ page }, info) => {
  await staff(page);
  const fam = surname();
  const held = heldFamily({ given: 'Kay', family: fam, born: yearsAgo(6) }, `Joy ${fam}`, null);
  const tel = mobile();
  sql(`UPDATE lfh.guardian SET mobile_phone = :'p' WHERE id = :'g';`, { p: tel.stored, g: held.guardianId });
  const p = await parent('Joana');
  const others = () =>
    sql(
      `SELECT string_agg(concat_ws('|', g.id, g.user_id, g.full_name, g.contact_email, g.mobile_phone, g.updated_at, l.id, l.client_id, l.relationship, l.status), ',' ORDER BY g.id, l.id)
       FROM lfh.guardian g LEFT JOIN lfh.guardian_client_link l ON l.guardian_id = g.id WHERE g.id IN (:'a', :'b');`,
      { a: held.guardianId, b: p.guardianId },
    );
  const before = others();
  const born: [string, string, string] = ['2', 'March', '1990'];
  const start = async (t: Typed) => {
    await page.goto('/staff/clients/new?from=clients');
    await page.getByRole('radio', { name: 'No one else. The client is an adult and is the contact.' }).check();
    await fill(page, { born, ...t });
    await only(page).click();
  };
  const nobodyToAdd = async () => {
    await expect(h1(page)).toHaveText('Ben may already be in your records');
    await expect(page.getByRole('button', { name: /^(Add|Save with) / })).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/stay as they are|will be saved as|has a portal account/);
    await page.getByText('This is a different person', { exact: true }).click();
  };

  // Joy's phone, no account: Ben can't be added as Joy. He is saved as himself.
  await start({ email: mailOf('ben'), phone: tel.typed, given: 'Ben', family: fam });
  await nobodyToAdd();
  await shoot(page, info, '56-own-contact-other-name');
  expect(countContacts(`Ben ${fam}`)).toBe(0);
  await page.getByRole('button', { name: 'Save as a new contact' }).click();
  await expect(status(page, 'Ben is saved')).toBeFocused();
  expect(countContacts(`Ben ${fam}`)).toBe(1);

  // Joana's email, with an account: the same.
  const fam2 = surname();
  await start({ email: p.email, given: 'Ben', family: fam2 });
  await nobodyToAdd();
  await page.getByRole('button', { name: 'Save as a new contact' }).click();
  await expect(status(page, 'Ben is saved')).toBeFocused();
  expect(sql(`SELECT (user_id IS NULL)::text FROM lfh.guardian WHERE full_name = :'n';`, { n: `Ben ${fam2}` })).toBe('true');
  expect(others()).toBe(before);

  // With an account and the same name: the tick says what is checked (AF-113).
  sql(`UPDATE lfh.guardian SET contact_email = 'y@example.invalid' WHERE full_name = :'n';`, { n: `Ben ${fam2}` }); // else two people match
  await start({ email: p.email, given: 'Joana', family: p.family });
  await expect(page.getByRole('checkbox', { name: `I checked who Joana ${p.family} is, and that Joana is the client.` })).not.toBeChecked();
  await expect(page.getByText('Joana will be saved as the client’s own contact.')).toBeVisible();
  await expect(page.getByText('Not sure? Don’t save this yet. A mistake shows the client’s name and sessions to the wrong person.')).toBeVisible();
  await expect(page.getByText('Joana will see these sessions in Joana’s account, and can book. No email is sent.')).toBeVisible();
  await shoot(page, info, '58-own-contact-account');
  await page.getByRole('button', { name: 'Save with Joana’s account' }).click();
  await expect(page.locator('#af-check-err')).toHaveText('Tick the box once you have checked. If you haven’t, don’t save this yet.');
  expect(countClients(p.family)).toBe(0);

  // Joy herself starts sessions, with the phone on record: the same person.
  sql(`UPDATE lfh.guardian SET mobile_phone = NULL, contact_email = 'x@example.invalid' WHERE full_name = :'n';`, { n: `Ben ${fam}` });
  await start({ email: mailOf('joy'), phone: tel.typed, given: 'Joy', family: fam });
  await expect(page.getByText('Joy will be saved as the client’s own contact.')).toBeVisible();
  await shoot(page, info, '57-own-contact-same-name');

  // Renamed on another screen a moment ago: the database refuses, the page says so, and she compares again.
  const rename = (n: string) => sql(`UPDATE lfh.guardian SET full_name = :'n' WHERE id = :'g';`, { n: `${n} ${fam}`, g: held.guardianId });
  rename('Joyce');
  await page.getByRole('button', { name: 'Save with Joy’s contact record' }).click();
  await expect(page.locator('.err-summary')).toContainText('The contact on record has a different name from the client. Save again to compare them.');
  rename('Joy');
  await only(page).click();
  await page.getByRole('button', { name: 'Save with Joy’s contact record' }).click();
  await expect(status(page, 'Joy is saved')).toBeFocused();
  expect(countContacts(`Joy ${fam}`)).toBe(1);
});

test('a child on record and a parent with an account: that parent has to ask first', async ({ page, context }, info) => {
  await staff(page);
  const fam = surname();
  const kid = heldFamily({ given: 'Ava', family: fam, born: BORN_YMD }, `Joy ${fam}`);
  const p = await parent('Nora');

  // From the client's page: another parent or guardian (AF-72).
  await openClient(page, kid.clientId, 'Ava');
  await page.getByRole('link', { name: 'Add another parent or guardian' }).click();
  await page.waitForURL(`**/staff/clients/new?client=${kid.clientId}`);
  await expect(h1(page)).toHaveText('Add another parent or guardian');
  await expect(page.locator('main')).toContainText(`Client: Ava ${fam}`);
  await expect(page.getByRole('group', { name: 'Who is this person to Ava?' })).toBeVisible();
  await expect(page.getByText('Booking emails go to the contact you choose when you book.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'This person has no email' })).toBeVisible();
  await expect(page.getByLabel('First name', { exact: true })).toHaveCount(0);
  await shoot(page, info, '40-another-parent');
  await fill(page, { relationship: 'Mother', contact: `Nora ${p.family}`, email: p.email });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(h1(page)).toHaveText('Nora has a portal account');
  await expect(page.locator('main')).toContainText('Ava is already in your records, so Nora has to ask for the link first.');
  await expect(page.locator('main')).toContainText('Ask Nora to add Ava in My children. Then link them in Child links. Nothing is saved yet.');
  await expect(page.getByRole('button', { name: /^Add / })).toHaveCount(0);
  await expect(page.getByText('This is a different person', { exact: true })).toBeVisible();
  await shoot(page, info, '41-account-must-ask');
  await page.getByRole('button', { name: 'Use Ava without adding Nora' }).click();
  await expect(status(page, 'You’re using Ava’s record')).toBeFocused();
  expect(sql(`SELECT count(*) FROM lfh.guardian_client_link WHERE client_id = :'c';`, { c: kid.clientId })).toBe('1');

  // A contact without an account is saved, and she lands on the same page (AF-62).
  await page.goto(`/staff/clients/new?client=${kid.clientId}`);
  await fill(page, { relationship: 'Father', contact: `Leo ${fam}`, email: mailOf('leo') });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(status(page, 'Leo is added to Ava’s family')).toBeFocused();

  // Two parents, one phone: Mom has an account and is linked already; Dad is a new contact without one.
  const tel = mobile();
  const mom = await parent('Mona');
  linkChild(mom.guardianId, kid.clientId);
  sql(`UPDATE lfh.guardian SET mobile_phone = :'p' WHERE id = :'g';`, { p: tel.stored, g: mom.guardianId });
  const ofMom = () =>
    sql(
      `SELECT g.user_id || '|' || g.full_name || '|' || g.mobile_phone || '|' || coalesce(g.contact_email, '-') || '|' ||
              (SELECT string_agg(l.client_id || l.relationship::text || l.status::text, ',' ORDER BY l.id) FROM lfh.guardian_client_link l WHERE l.guardian_id = g.id)
       FROM lfh.guardian g WHERE g.id = :'g';`,
      { g: mom.guardianId },
    );
  const before = ofMom();
  await page.goto(`/staff/clients/new?client=${kid.clientId}`);
  await fill(page, { relationship: 'Father', contact: `Paolo ${fam}`, email: mailOf('paolo'), phone: tel.typed });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(h1(page)).toHaveText('Paolo may already be in your records');
  await expect(page.locator('main')).not.toContainText(/ask for the link|stay as they are|has a portal account/);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Add / })).toHaveCount(0);
  await page.getByText('This is a different person', { exact: true }).click();
  await expect(page.getByText('Two people can share one phone number.')).toBeVisible();
  await shoot(page, info, '48-same-phone-parent-linked');
  // Offline here too: the box above the buttons, nothing sent.
  await offline(context, page, true);
  await expect(page.getByText('You’re offline')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save as a new contact' })).toHaveAttribute('aria-disabled', 'true');
  await shoot(page, info, '54-offline-on-a-match');
  await offline(context, page, false);
  await expect(page.getByText('You’re offline')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save as a new contact' }).click();
  await expect(status(page, 'Paolo is added to Ava’s family')).toBeFocused();
  const dad = (name: string) =>
    sql(
      `SELECT (g.user_id IS NULL)::text || '|' || g.mobile_phone || '|' || l.relationship || '|' || l.status FROM lfh.guardian g JOIN lfh.guardian_client_link l ON l.guardian_id = g.id
       WHERE g.full_name = :'n' AND l.client_id = :'c';`,
      { n: name, c: kid.clientId },
    );
  expect(dad(`Paolo ${fam}`)).toBe(`true|${tel.stored}|father|confirmed`);
  expect(ofMom()).toBe(before);

  // The account holder is not linked to this client: AF-34, and still a way to say it is someone else.
  const tel2 = mobile();
  sql(`UPDATE lfh.guardian SET mobile_phone = :'p' WHERE id = :'g';`, { p: tel2.stored, g: p.guardianId });
  await page.goto(`/staff/clients/new?client=${kid.clientId}`);
  await fill(page, { relationship: 'Other relative', contact: `Quino ${fam}`, email: mailOf('quino'), phone: tel2.typed });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(h1(page)).toHaveText('Nora has a portal account');
  await page.getByText('This is a different person', { exact: true }).click();
  await expect(page.getByText('Two people can share one phone number.')).toBeVisible();
  await page.getByRole('button', { name: 'Save as a new contact' }).click();
  await expect(status(page, 'Quino is added to Ava’s family')).toBeFocused();
  expect(dad(`Quino ${fam}`)).toBe(`true|${tel2.stored}|other_relative|confirmed`);
  expect(sql(`SELECT count(*) FROM lfh.guardian_client_link WHERE guardian_id = :'g';`, { g: p.guardianId })).toBe('0');

  // Unknown, and not hers to see: the same page.
  for (const q of [`client=${randomUUID()}`, 'client=nonsense', `guardian=${kid.guardianId}&from=${randomUUID()}`, `guardian=${randomUUID()}&from=${kid.clientId}`]) {
    await page.goto(`/staff/clients/new?${q}`);
    await expect(h1(page), q).toHaveText(/find|found/i);
  }
});

test('another child of a contact: without an account, and with one after the check', async ({ page }, info) => {
  await staff(page);
  const fam = surname();
  const kid = heldFamily({ given: 'Ula', family: fam, born: BORN_YMD }, `Gina ${fam}`);
  await openClient(page, kid.clientId, 'Ula');
  await page.getByRole('link', { name: 'Add another child for Gina' }).click();
  await page.waitForURL(`**/staff/clients/new?guardian=${kid.guardianId}&from=${kid.clientId}`);
  await expect(h1(page)).toHaveText('Add another child');
  await expect(page.getByRole('link', { name: /^Ula/ })).toHaveAttribute('href', `/staff/clients/client?id=${kid.clientId}`);
  await expect(page.locator('main')).toContainText(`Contact: Gina ${fam}`);
  await expect(page.locator('main')).toContainText('No portal account yet. The email and phone on file are used.');
  await expect(page.getByLabel(/email/i)).toHaveCount(0);
  await expect(page.getByText(/client is an adult/)).toHaveCount(0);
  await shoot(page, info, '42-another-child');
  await fill(page, { relationship: 'Mother', given: 'Vic', family: fam, born: ['7', 'July', '2022'] });
  await book(page).click();
  await page.waitForURL(new RegExp(`/staff/book\\?client=[0-9a-f-]+&guardian=${kid.guardianId}$`));
  await expect(status(page, 'Gina and Vic are saved')).toBeVisible();

  // With an account: the card, cleared whenever the child or the relationship changes.
  const p = await parent('Tess');
  const child = recordChild({ given: 'Wes', family: p.family, born: BORN_YMD });
  linkChild(p.guardianId, child);
  await page.goto(`/staff/clients/new?guardian=${p.guardianId}&from=${child}`);
  await expect(page.locator('main')).toContainText('Has a portal account.');
  await expect(page.getByRole('heading', { name: 'Check the parent' })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveAccessibleName(/this child/);
  await fill(page, { relationship: 'Mother', given: 'Yan', family: p.family, born: BORN });
  await only(page).click();
  await expect(page.locator('.err-summary')).toContainText('Tick the box once you have checked.');
  await expect(page.locator('.err-summary')).toBeFocused();
  await shoot(page, info, '43-another-child-check');
  const tick = page.getByRole('checkbox');
  await expect(tick).toHaveAccessibleName(`I checked who Tess ${p.family} is, and that Tess is Yan’s mother.`);
  await tick.check();
  await page.getByRole('radio', { name: 'Someone else' }).check();
  await expect(tick).not.toBeChecked();
  await expect(tick).toHaveAccessibleName(`I checked who Tess ${p.family} is, and that Tess may act for Yan.`);
  await tick.check();
  await box.given(page).fill('Yani');
  await expect(tick).not.toBeChecked();
  await tick.check();
  await page.getByLabel('Day', { exact: true }).fill('4');
  await expect(tick).not.toBeChecked();
  expect(countClients(p.family)).toBe(1);
  await tick.check();
  await only(page).click();
  await expect(status(page, 'Tess and Yani are saved')).toBeFocused();
  expect(countClients(p.family)).toBe(2);

  // The contact signed up while the form was open: the page asks for the check itself.
  await page.goto(`/staff/clients/new?guardian=${kid.guardianId}&from=${kid.clientId}`);
  await expect(page.getByRole('heading', { name: 'Check the parent' })).toHaveCount(0);
  await fill(page, { relationship: 'Mother', given: 'Zed', family: fam, born: ['9', 'June', '2020'] });
  const account = await createParent();
  sql(`UPDATE lfh.guardian SET user_id = :'u', contact_email = NULL WHERE id = :'g';`, { u: account.id, g: kid.guardianId });
  await only(page).click();
  await expect(page.locator('.err-summary')).toContainText('Tick the box once you have checked.');
  await expect(page.getByRole('heading', { name: 'Check the parent' })).toBeVisible();
  await expect(box.given(page)).toHaveValue('Zed');
});

test('an adult who is their own contact: under 18 is refused, then a correction renames the contact too', async ({ page }, info) => {
  await staff(page);
  const fam = surname();
  await page.goto('/staff/clients/new?from=clients');
  await page.getByRole('radio', { name: 'No one else. The client is an adult and is the contact.' }).check();
  await expect(box.contact(page)).toHaveCount(0);
  await fill(page, { email: mailOf('uri'), given: 'Uri', family: fam, born: BORN });
  await only(page).click();
  await expect(page.locator('.err-summary')).toContainText('This client is under 18. Choose a parent or guardian as the contact.');
  await shoot(page, info, '44-own-contact-under-18');
  expect(countClients(fam)).toBe(0);
  await page.getByLabel('Year', { exact: true }).fill('1990');
  await only(page).click();
  await expect(status(page, 'Uri is saved')).toBeFocused();
  await expect(status(page, 'Uri is saved')).toContainText('No email was sent. Book the first session when you’re ready.');
  const family = card(page, 'Family');
  await expect(family).toContainText('The client.');
  await expect(family.getByRole('link', { name: 'Add a child for Uri' })).toBeVisible();
  await expect(family.getByRole('link', { name: 'Add another contact' })).toBeVisible();
  await shoot(page, info, '45-own-contact');

  await family.getByRole('link', { name: 'Add another contact' }).click();
  await expect(h1(page)).toHaveText('Add another contact');
  await expect(page.getByText('For a son, daughter, husband or wife, choose Other relative.')).toBeVisible();
  await expect(page.getByText(/Uri is also a contact/)).toBeVisible();
  await shoot(page, info, '46-another-contact-adult');
  await page.getByRole('link', { name: /^Uri/ }).click();

  // AF-88 after a name change, AF-89 after a birth date under 18.
  await page.getByRole('button', { name: 'Edit name and birth date' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Uri’s name and birth date' });
  await dialog.getByLabel('First name', { exact: true }).fill('Uriel');
  await dialog.getByLabel('Year', { exact: true }).fill('2021');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const saved = status(page, 'Uriel’s details are saved.');
  await expect(saved).toBeFocused();
  await expect(saved).toContainText('Uriel is also the contact, so that name changed too.'); // ADR 0055 Decision 13
  await expect(page.locator('.ch-alone')).toContainText('Uriel is under 18 and has no parent or guardian on record.');
  await expect(page.locator('.ch-alone').getByRole('link', { name: 'Add another parent or guardian' })).toBeVisible();
  await shoot(page, info, '47-own-contact-corrected');
  await expect(page.getByRole('heading', { name: `Uriel ${fam}`, level: 3 })).toBeVisible();
  expect(sql(`SELECT g.full_name FROM lfh.guardian g JOIN lfh.guardian_client_link l ON l.guardian_id = g.id JOIN lfh.client c ON c.id = l.client_id WHERE c.family_name = :'f';`, { f: fam })).toBe(`Uriel ${fam}`);
});

test('not sure if it was saved: try again sends the same key; refused; offline; leaving', async ({ page, context }, info) => {
  await staff(page);
  const fam = surname();
  await page.goto('/staff/clients/new?from=clients');

  // Nothing typed: no question. One letter: the question, for a link and for the browser's Back.
  await page.getByRole('link', { name: 'All clients' }).click();
  await page.waitForURL('**/staff/clients');
  await page.locator('.phead').getByRole('link', { name: 'Add a family' }).click();
  await page.waitForURL('**/staff/clients/new?from=clients');
  await box.contact(page).fill(`Lea ${fam}`);
  const ask = page.getByRole('alertdialog', { name: 'Leave without saving?' });
  await page.getByRole('link', { name: 'All clients' }).click();
  await expect(ask).toContainText('What you typed isn’t saved anywhere. If you leave, it’s gone.');
  await expect(ask.getByRole('button', { name: 'Stay on this page' })).toBeFocused();
  await shootDialog(page, info, '50-leaving');
  await page.keyboard.press('Escape');
  await expect(ask).toBeHidden();
  await expect(page.getByRole('link', { name: 'All clients' })).toBeFocused();
  await page.goBack();
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Stay on this page' }).click();
  await expect(box.contact(page)).toHaveValue(`Lea ${fam}`);
  await page.goBack();
  await ask.getByRole('button', { name: 'Leave', exact: true }).click();
  await page.waitForURL('**/staff/clients');
  await expectNoTrace(page, [fam]);
  await page.goForward();
  await page.waitForURL('**/staff/clients/new?from=clients');
  await expect(box.contact(page)).toHaveValue(''); // nothing is remembered

  // Offline: the buttons are off, what she typed stays.
  await fill(page, { relationship: 'Mother', contact: `Lea ${fam}`, email: mailOf('lea'), given: 'Gil', family: fam, born: BORN });
  await offline(context, page, true);
  await expect(page.getByText('You’re offline')).toBeVisible();
  await expect(page.getByText('Nothing is saved yet. Keep this open, and save when you’re back online.')).toBeVisible();
  await expect(book(page)).toHaveAttribute('aria-disabled', 'true');
  await book(page).click({ force: true });
  await shoot(page, info, '51-offline');
  await offline(context, page, false);
  await expect(page.getByText('You’re offline')).toHaveCount(0);
  expect(countClients(fam)).toBe(0);

  // AF-58: the API said no.
  await page.route(FAMILIES, (r) => r.fulfill({ status: 409, contentType: 'application/problem+json', json: { type: 'about:blank', title: 'Conflict', status: 409, code: 'conflict' } }));
  await book(page).click();
  const refused = page.getByRole('alert').filter({ hasText: 'It wasn’t saved' });
  await expect(refused).toBeFocused();
  await expect(refused).toContainText('Nothing was changed. Check the details, then try again.');
  await expect(box.contact(page)).toHaveValue(`Lea ${fam}`);
  await shoot(page, info, '52-refused');
  await page.unroute(FAMILIES);

  // AF-56: saved, but the answer was lost. The same key, one family.
  const { keys } = await loseReply(page, FAMILIES, 'POST');
  await book(page).click();
  const unsure = page.getByRole('alert').filter({ hasText: 'We couldn’t tell if it was saved' });
  await expect(unsure).toBeFocused();
  await expect(unsure).toContainText('Check the connection, then try again. It won’t be saved twice.');
  await shoot(page, info, '53-not-sure');
  await unsure.getByRole('button', { name: 'Try again' }).click();
  await page.waitForURL(/\/staff\/book\?client=/);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  expect(countClients(fam)).toBe(1);
  expect(countContacts(`Lea ${fam}`)).toBe(1);
  await page.unroute(FAMILIES);

  // Edited before trying again: a new request, and the family already saved shows up as a match.
  const fam2 = surname();
  await page.goto('/staff/clients/new?from=clients');
  await fill(page, { relationship: 'Mother', contact: `Mae ${fam2}`, email: mailOf('mae'), given: 'Gil', family: fam2, born: BORN });
  const second = await loseReply(page, FAMILIES, 'POST');
  await only(page).click();
  await expect(unsure).toBeFocused();
  await box.phone(page).fill(mobile().typed);
  await only(page).click();
  await expect(h1(page)).toHaveText('Gil may already be in your records');
  expect(second.keys[0]).not.toBe(second.keys[1]);
  expect(countClients(fam2)).toBe(1);
  await page.unroute(FAMILIES);

  // Signed out while typing: the sign-in page, with no question in the way.
  await page.goto('/staff/clients/new?from=clients').catch(() => undefined);
  await fill(page, { relationship: 'Mother', contact: 'Pia Halimbawa', email: mailOf('pia'), given: 'Gil', family: surname(), born: BORN });
  await context.clearCookies();
  await only(page).click();
  await page.waitForURL(/\/sign-in/);
});

test('corrections: the client’s name and birth date, and the sessions that no longer fit', async ({ page }, info) => {
  const problems = watchConsole(page);
  const t = await staff(page);
  const fam = surname();
  const kid = heldFamily({ given: 'Tala', family: fam, born: BORN_YMD }, `Gia ${fam}`);
  const day = weekday(info.project.name === 'phone' ? 8 : 12);
  session(t, [kid], { day, time: '09:00' });
  session(t, [kid], { day: weekday(info.project.name === 'phone' ? 15 : 19), time: '09:00', paid: true });
  await openClient(page, kid.clientId, 'Tala');
  await expect(page.getByText('Age no longer fits')).toHaveCount(0);

  const edit = page.getByRole('button', { name: 'Edit name and birth date' });
  await edit.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit Tala’s name and birth date' });
  await expect(dialog.getByRole('heading')).toBeFocused();
  await expect(dialog.getByLabel('First name', { exact: true })).toHaveValue('Tala');
  await expect(dialog.getByLabel('Day', { exact: true })).toHaveValue('3');
  await expect(dialog.getByText('The change log keeps your name and the time.')).toBeVisible();
  await shootDialog(page, info, '60-edit-client');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();

  // No change: it closes with no box. A wrong date: its own error, and the focus on it.
  await edit.click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('details are saved')).toHaveCount(0);
  await edit.click();
  await dialog.getByLabel('Year', { exact: true }).fill('21');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Type the year with 4 numbers, like 2021.')).toBeVisible();
  await expect(dialog.getByLabel('Year', { exact: true })).toBeFocused();
  await shootDialog(page, info, '61-edit-client-error');

  // Someone else saved first: hers isn't saved, the boxes show the latest, and she can change it again (AF-90).
  sql(`UPDATE lfh.client SET given_name = 'Talia', updated_at = now() WHERE id = :'c';`, { c: kid.clientId });
  await dialog.getByLabel('Year', { exact: true }).fill('2020');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const changed = page.getByRole('alert').filter({ hasText: 'These details just changed' });
  await expect(changed).toBeFocused();
  await expect(changed).toContainText('Yours weren’t saved. The boxes now show the latest.');
  await expect(dialog.getByLabel('First name', { exact: true })).toHaveValue('Talia');
  await expect(dialog.getByLabel('Year', { exact: true })).toHaveValue('2021');
  await shootDialog(page, info, '62-details-changed');

  // A birth date in 2000: the sessions stay booked and are marked (AF-81 to AF-83).
  await dialog.getByLabel('Year', { exact: true }).fill('2000');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const saved = status(page, 'Talia’s details are saved.');
  await expect(saved).toBeFocused();
  await expect(saved).toContainText('2 booked sessions no longer fit Talia’s age. They stay booked until you move or cancel them.');
  const up = card(page, 'Upcoming sessions');
  await expect(up.getByText('Age no longer fits')).toHaveCount(2);
  await expect(up).toContainText('Talia’s age that day is outside the ages set for this service.');
  await expect(up.getByText('It’s still waiting for payment. It can’t be confirmed while the age doesn’t fit, unless you book it again with an exception.')).toHaveCount(1);
  await expect(up.locator('.flag[data-flag="slp"]')).toHaveCount(2); // one for each session, after its last sentence
  await expect(up.locator('p', { hasText: 'It’s still waiting for payment.' }).locator('.flag[data-flag="slp"]')).toBeVisible();
  await expect(up.getByRole('link', { name: /^Move/ })).toHaveCount(2);
  await expect(up.getByRole('link', { name: /^Cancel/ })).toHaveCount(2);
  expect(sql(`SELECT count(*) FROM lfh.appointment_participant WHERE client_id = :'c' AND status <> 'cancelled';`, { c: kid.clientId })).toBe('2');
  await shoot(page, info, '63-age-no-longer-fits');
  await page.reload();
  await expect(up.getByText('Age no longer fits')).toHaveCount(2); // the mark stays
  await expect(saved).toHaveCount(0);

  // Corrected again: the marks go.
  await edit.click();
  await page.getByRole('dialog').getByLabel('Year', { exact: true }).fill('2021');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(saved).toBeFocused();
  await expect(saved).not.toContainText('booked session');
  await expect(up.getByText('Age no longer fits')).toHaveCount(0);

  // Not sure, then try again: the same key.
  await edit.click();
  const { keys } = await loseReply(page, /\/details$/, 'PUT');
  const d = page.getByRole('dialog');
  await d.getByLabel('First name', { exact: true }).fill('Talina');
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(d.getByText('We couldn’t tell if it was saved')).toBeVisible();
  await d.getByRole('button', { name: 'Try again' }).click();
  await expect(status(page, 'Talina’s details are saved.')).toBeFocused();
  expect(new Set(keys).size).toBe(1);
  expect(problems.filter((x) => !/409|ERR_CONNECTION_RESET/.test(x))).toEqual([]);
});

test('corrections: a contact’s name and phone, with and without an email, and an account made meanwhile', async ({ page }, info) => {
  await staff(page);
  const fam = surname();
  const kid = heldFamily({ given: 'Bing', family: fam, born: BORN_YMD }, `Lito ${fam}`);
  const p = await parent('Vera');
  linkChild(p.guardianId, kid.clientId, 'grandparent');
  await openClient(page, kid.clientId, 'Bing');
  const family = card(page, 'Family');
  await expect(family).toContainText('Vera’s name, phone and email can’t be changed here, because Vera has an account.');
  const edit = family.getByRole('button', { name: /^Edit name and phone/ });
  await expect(edit).toHaveCount(1);
  await shoot(page, info, '70-client-family');

  // Read when it opens, not before.
  const loading = await hold(page, /\/contact$/, 'GET');
  await edit.click();
  const dialog = page.getByRole('dialog', { name: 'Edit Lito’s name and phone' });
  await expect(dialog.getByRole('status').filter({ hasText: 'Loading' })).toBeAttached();
  loading.go();
  await expect(dialog.getByLabel(/^Phone/)).toHaveValue('+15550100042');
  await shootDialog(page, info, '71-edit-contact');
  const tel = mobile();
  await dialog.getByLabel('Contact’s full name').fill(`Carlito ${fam}`);
  await dialog.getByLabel(/^Phone/).fill(tel.typed);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(status(page, 'Carlito’s details are saved.')).toBeFocused();
  expect(sql(`SELECT full_name || mobile_phone FROM lfh.guardian WHERE id = :'g';`, { g: kid.guardianId })).toBe(`Carlito ${fam}${tel.stored}`);
  await shoot(page, info, '72-contact-saved');

  // No email on file: the phone can't be emptied (AF-87).
  noMail(kid.guardianId);
  await page.reload();
  await edit.click();
  const again = page.getByRole('dialog', { name: 'Edit Carlito’s name and phone' });
  await again.getByLabel('Phone', { exact: true }).fill('');
  await again.getByRole('button', { name: 'Save' }).click();
  await expect(again.getByText('Carlito has no email on file, so keep a phone number.')).toBeVisible();
  await expect(again.getByLabel('Phone', { exact: true })).toBeFocused();
  await shootDialog(page, info, '73-keep-a-phone');
  await expect(again.getByText('Carlito has no email on file, so keep a phone number.')).toBeVisible(); // still there after the box was left

  // Changed meanwhile, then an account meanwhile.
  sql(`UPDATE lfh.guardian SET full_name = :'n', updated_at = now() WHERE id = :'g';`, { n: `Karl ${fam}`, g: kid.guardianId });
  await again.getByLabel('Phone', { exact: true }).fill(mobile().typed);
  await again.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'These details just changed' })).toBeFocused();
  await expect(again.getByLabel('Contact’s full name')).toHaveValue(`Karl ${fam}`);
  await expect(again.getByLabel('Phone', { exact: true })).toHaveValue(/^0917 /);
  const account = await createParent();
  sql(`UPDATE lfh.guardian SET user_id = :'u' WHERE id = :'g';`, { u: account.id, g: kid.guardianId });
  await again.getByLabel('Contact’s full name').fill(`Karlo ${fam}`);
  await again.getByRole('button', { name: 'Save' }).click();
  const now = page.getByRole('alert').filter({ hasText: 'Carlito now has a portal account' });
  await expect(now).toBeFocused();
  await expect(now).toContainText('Nothing was changed just now.');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Save' })).toHaveCount(0);
  await shootDialog(page, info, '74-account-meanwhile');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await expect(edit).toHaveCount(0);
  expect(sql(`SELECT full_name FROM lfh.guardian WHERE id = :'g';`, { g: kid.guardianId })).toBe(`Karl ${fam}`);
});

test('a therapist has no way in: no buttons, no links, and the page says who can', async ({ page }, info) => {
  const t = await staff(page, 'therapist');
  const fam = surname();
  const kid = heldFamily({ given: 'Nilo', family: fam, born: BORN_YMD }, `Ria ${fam}`);
  noMail(kid.guardianId);
  session(t, [kid], { day: weekday(info.project.name === 'phone' ? 9 : 13), time: '10:00' });
  await page.goto('/staff/clients');
  await expect(page.locator('.ch-cards > li').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a family' })).toHaveCount(0);
  await page.getByLabel('Search by name').fill('zzyzx');
  await expect(page.getByRole('heading', { name: /^No clients match/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a family' })).toHaveCount(0);
  await openClient(page, kid.clientId, 'Nilo');
  await expect(page.locator('main').getByRole('link', { name: /^Add / })).toHaveCount(0);
  await expect(page.locator('main').getByRole('button', { name: /^(Edit|Add|Show)/ })).toHaveCount(0);
  await page.goto('/staff/book');
  await page.getByLabel('Parent’s or client’s name').fill('zzyzx');
  await expect(page.getByText('No family matches that name.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a family' })).toHaveCount(0);
  // A therapist can't add or approve a payment screenshot, so the words name the clinic office (§5.24, §5.25).
  await expect(page.locator('main')).toContainText('the session waits until a payment screenshot is added and the clinic office approves it. The family can add it in the portal, or the office can add it for them.');
  await page.goto(`/staff/book?client=${kid.clientId}`);
  await page.getByRole('radio', { name: /^Initial Assessment/ }).check();
  await expect(page.getByText('This booking waits until a payment screenshot is added and the clinic office approves it. Ria has no portal account, so the office asks for the screenshot and adds it.').first()).toBeVisible();
  await expect(page.locator('main')).not.toContainText('you approve');
  // Booked: the box without the invite line, which only the office can act on, and no invite card (invite-needs-email §2).
  await page.getByRole('radio', { name: 'Face-to-face', exact: true }).check();
  await page.getByLabel('Day', { exact: true }).fill(weekday(info.project.name === 'phone' ? 10 : 14));
  await page.getByRole('radio', { name: '9:00 AM', exact: true }).check();
  await page.getByRole('button', { name: /^Book/ }).last().click();
  await expect(status(page, 'Booked.')).toBeVisible();
  await expect(page.locator('.bk-noemail')).toContainText('Ria has no email on file');
  await expect(page.locator('main')).not.toContainText(/invite code|Add an email|portal account/i);
  await shoot(page, info, '08b-booked-no-email-therapist', INVITE);
  for (const q of ['from=clients', `client=${kid.clientId}`, `guardian=${kid.guardianId}&from=${kid.clientId}`]) {
    await page.goto(`/staff/clients/new?${q}`);
    await expect(h1(page)).toHaveText('You can’t do this');
    await expect(page.getByRole('heading', { name: 'Adding a family is handled by the clinic office' })).toBeVisible();
    await expect(page.locator('main input')).toHaveCount(0);
  }
  await shoot(page, info, '80-therapist');
});

test('the keyboard alone: the order of the page, then saving', async ({ page }) => {
  const admin = await createStaff('admin');
  await signInStaff(page, admin);
  const fam = surname();
  await page.goto('/staff/clients/new?from=clients');
  await expect(h1(page)).toBeFocused();
  await walk(page, [/^Mother$/]);
  await page.keyboard.press('Space');
  await walk(page, [/^Contact’s full name$/]);
  await page.keyboard.type(`Kim ${fam}`);
  await walk(page, [/^Email$/]);
  await page.keyboard.type(mailOf('kim'));
  await walk(page, [/^This family has no email$/, /^Phone \(optional\)$/, /^First name$/]);
  await page.keyboard.type('Lou');
  await walk(page, [/^Family name$/]);
  await page.keyboard.type(fam);
  await walk(page, [/^Day$/]);
  await page.keyboard.type('3');
  await walk(page, [/^Month/]);
  await page.keyboard.press('M');
  await page.keyboard.press('a');
  await page.keyboard.press('y');
  await walk(page, [/^Year$/]);
  await page.keyboard.type('2021');
  await walk(page, [/^Save and book a session$/, /^Save only$/]);
  await page.keyboard.press('Enter');
  await expect(status(page, 'Kim and Lou are saved')).toBeFocused();
  expect(familyRow(fam)).toContain(`Lou|`);
});

test('the calendar’s "Now" label stays on one line', async ({ page }, info) => {
  const t = await createTherapist('admin');
  // A session in the running hour puts that hour on the calendar whenever this runs.
  const kid = heldFamily({ given: 'Moe', family: surname(), born: BORN_YMD }, 'Wendy Halimbawa');
  const hour = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(11, 13);
  session(t, [kid], { day: manilaDate(), time: `${hour}:00` });
  await signInStaff(page, t);
  await page.goto(`/staff/calendar?view=day&date=${manilaDate()}`);
  const now: Locator = page.locator('.now-tag');
  await expect(now).toBeVisible();
  for (const width of [320, page.viewportSize()!.width]) {
    await page.setViewportSize({ width, height: page.viewportSize()!.height });
    const m = await now.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const hour = el.closest('.hr')!.getBoundingClientRect();
      return { lines: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size, inside: el.getBoundingClientRect().right <= hour.right + 0.5 };
    });
    expect(m, `at ${width} px`).toEqual({ lines: 1, inside: true });
  }
  await now.scrollIntoViewIfNeeded();
  await shot(page, info, '90-calendar-now', false, SHOTS);
});
