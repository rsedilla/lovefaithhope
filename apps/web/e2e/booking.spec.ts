import { type Page, type TestInfo, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createStaff, ownClientIp, sql } from './account-kit';
import { screen, tab } from './children-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';
import { SHOTS as LEFTOVER_SHOTS, phoneAt375 } from './leftovers-kit';
import { addSession, createTherapist, manilaDate, setUsualHours, signInStaff } from './schedule-kit';

// Launch 2 Increment 3 in the browser: Book for a family (design/staff-dashboard screens 24, 24b-c, 25, 26),
// Move (27) and Cancel (28), end to end against the test database. Synthetic families only (SKILL.md §1.3,
// §12.12). Screenshots go to qa/dev-screens/increment-3 (§15.12).

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/increment-3', import.meta.url));
/** The pages of design/invite-needs-email, numbered as its pictures. */
const INVITE = fileURLToPath(new URL('../../../qa/dev-screens/invite-needs-email', import.meta.url));

test.beforeEach(async ({ context }) => {
  await ownClientIp(context);
});

/** A Tuesday-to-Friday day of its own per project (the seeded cast has sessions on a Monday), inside every sample booking window. */
function dayFor(info: TestInfo): string {
  let offset = info.project.name === 'phone' ? 5 : 9;
  for (;;) {
    const d = manilaDate(offset);
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow >= 2 && dow <= 5) return d;
    offset += 1;
  }
}

function dayLabel(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
}

let familyNo = 0;
/** A family the clinic knows by phone: one parent without a portal account, one child aged 4 y 1 m, linked. */
function addFamily(parentFirst: string, childFirst: string, sameSurname?: string): { guardianId: string; clientId: string; surname: string } {
  familyNo += 1;
  const surname = sameSurname ?? `Halimbawa${'abcdefghij'[familyNo % 10]}${randomUUID().replace(/-/g, '').slice(0, 8).replace(/\d/g, (d) => 'klmnopqrst'[Number(d)]!)}`;
  const out = sql(
    `WITH co AS (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid'),
          g AS (INSERT INTO lfh.guardian (full_name, mobile_phone, created_by_user_id) SELECT :'parent', :'phone', co.id FROM co RETURNING id),
          c AS (INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
                SELECT :'child', :'surname', ((now() AT TIME ZONE 'Asia/Manila')::date - interval '4 years 1 month')::date, co.id FROM co RETURNING id),
          l AS (INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
                SELECT g.id, c.id, 'mother', 'confirmed', co.id, co.id, now() FROM g, c, co RETURNING 1)
     SELECT g.id || ' ' || c.id FROM g, c, l;`,
    { parent: `${parentFirst} ${surname}`, child: childFirst, surname, phone: `+1555011${String(1000 + Math.floor(Math.random() * 9000))}` },
  );
  const [guardianId, clientId] = out.split(' ');
  return { guardianId: guardianId!, clientId: clientId!, surname };
}

async function noSidewaysScroll(page: Page, label: string): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${label}: page scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
}

/** Every visible button, link-button and form control in main is at least 44 × 44 px (SKILL.md §13.4). */
async function expectTargets(page: Page): Promise<void> {
  const small = await page.evaluate(() => {
    const out: string[] = [];
    const root = document.querySelector('main');
    if (!root) return ['no main'];
    for (const el of root.querySelectorAll<HTMLElement>('button, a.btn, a.link-btn, select, summary, input:not([type=checkbox]):not([type=radio]), label.check, .radio label')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.height < 44 || r.width < 44) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, 'targets under 44 x 44 px').toEqual([]);
}

/** The element with keyboard focus shows a visible ring (SKILL.md §13.4). */
async function expectVisibleFocus(page: Page): Promise<void> {
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return 'none';
    const host = el.closest('label.check') ?? (el.matches('.radio input') ? el.nextElementSibling : null) ?? el;
    const s = getComputedStyle(el);
    const hs = getComputedStyle(host);
    return s.outlineStyle !== 'none' ? s.outlineStyle : hs.outlineStyle !== 'none' ? hs.outlineStyle : s.boxShadow;
  });
  expect(ring, 'focus ring').not.toBe('none');
}

/**
 * The secondary line under a choice (a family's details, a service's note, the consent version) is body text:
 * at least 16 px (SKILL.md §13.4; ADR 0024). `kinds` are the selectors that must each have a visible line here.
 */
async function expectSecondaryLines(page: Page, kinds: readonly string[]): Promise<void> {
  for (const kind of kinds) {
    const sizes = await page.evaluate((sel) => {
      const out: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>(`main ${sel}`)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        out.push(`${parseFloat(getComputedStyle(el).fontSize)}|${(el.textContent ?? '').trim().slice(0, 40)}`);
      }
      return out;
    }, kind);
    expect(sizes.length, `${kind}: a secondary line is shown`).toBeGreaterThan(0);
    expect(sizes.filter((x) => Number(x.split('|')[0]) < 16), `${kind}: secondary lines under 16 px`).toEqual([]);
  }
}

/** The "Choose" button of one family in step 1; its name carries the parent's name. */
function chooseButton(page: Page, parentName: string) {
  return page.getByRole('button', { name: `Choose ${parentName}`, exact: true });
}

async function chooseFamily(page: Page, surname: string): Promise<void> {
  await page.getByLabel('Parent’s or client’s name').fill(surname);
  // The list closes once a family is chosen, so each family is a button, not a radio (WCAG 3.2.2).
  await page.getByRole('button', { name: new RegExp(`^Choose .*${surname}$`) }).click();
  await expect(page.locator('#bk-family .bk-picked')).toContainText(surname);
}

test.describe('Book for a family (screens 24-26)', () => {
  test('24, 24c, 26: an exception with a reason, consent read by staff, booked and confirmed, invite code', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist('admin');
    setUsualHours(t);
    const fam = addFamily('Ana', 'Pia');
    sql(`UPDATE lfh.guardian SET contact_email = :'e' WHERE id = :'g';`, { e: `ana.${fam.guardianId}@example.invalid`, g: fam.guardianId }); // ADR 0071
    const day = dayFor(info);
    await signInStaff(page, t);
    // Sign-in lands on My calendar, whose "Book for a family" button is the way in (ADR 0056 Decision 16).
    await page.waitForURL('**/staff/calendar');
    await page.getByRole('main').getByRole('link', { name: 'Book for a family' }).click();
    await page.waitForURL('**/staff/book');
    await expect(page.locator('h1')).toHaveText('Book for a family');
    await expect(page.locator('.s-side a.s-nav[href="/staff/calendar"]')).toHaveAttribute('aria-current', 'page');
    // No therapist step or picker (SKILL.md §4.23).
    await expect(page.getByLabel(/therapist/i)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Service/ })).toHaveCount(0);

    // Step 1 by keyboard: type, Tab to the family's button, Space presses it.
    await page.getByLabel('Parent’s or client’s name').fill(fam.surname);
    const choose = chooseButton(page, `Ana ${fam.surname}`);
    await expect(choose).toBeVisible();
    await expect(page.getByText('No portal account yet').first()).toBeVisible();
    await expect(page.locator('#bk-family input[type="radio"]')).toHaveCount(0);
    await choose.focus();
    await expectVisibleFocus(page);
    await page.keyboard.press('Space');
    await expect(page.locator('#bk-family .bk-picked')).toContainText(`Ana ${fam.surname}, no portal account yet`);
    await expect(page.locator('#bk-client .bk-picked')).toContainText(`Pia ${fam.surname}, 4 y 1 m`);

    // Step 3: the service whose rules are not met says so in words, and opens the exception panel.
    const speech = page.getByRole('radio', { name: /^Speech Therapy/ });
    await expect(speech).toBeVisible();
    await expect(page.locator('#bk-service')).toContainText('Needs an exception');
    await expect(page.getByRole('radio', { name: /^Initial Assessment/ })).toBeVisible();
    await speech.check();
    const over = page.getByRole('group', { name: 'Book anyway as an exception?' });
    await expect(over).toBeVisible();
    await expect(over.locator('.flag[data-flag="clinic"]')).toContainText('reason labels');
    await page.getByRole('radio', { name: 'Online', exact: true }).check();
    const consent = page.getByRole('checkbox', { name: /I read the online-session consent to Ana/ });
    await expect(consent).toBeVisible();
    await expect(page.locator('#bk-consent')).toContainText('version test-v1');
    await expect(page.locator('#bk-consent .flag[data-flag="slp"]')).toContainText('consent wording');
    await page.getByText('Read the consent text').click();
    await expect(page.getByText('Synthetic consent wording for tests only.')).toBeVisible();

    // Step 5: the free times of the chosen day, flagged as sample values.
    await page.getByLabel('Day', { exact: true }).fill(day);
    await expect(page.getByRole('group', { name: `Free times on ${dayLabel(day)}` })).toBeVisible();
    await expect(page.locator('#bk-time .flag[data-flag="slp"]')).toContainText('sample times');
    await page.getByRole('radio', { name: '10:00 AM', exact: true }).check();
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await expectSecondaryLines(page, ['.radio label small', '.check small']);
    await noSidewaysScroll(page, '24');
    await shot(page, info, '24-book-for-a-family-exception', true, SHOTS);

    // Nothing is sent until the reason and the consent are given: each is named next to its field.
    await page.getByRole('button', { name: 'Book and confirm' }).click();
    await expect(page.locator('#bk-exception-err')).toContainText('Choose the reason for the exception.');
    await expect(page.locator('#bk-consent-err')).toContainText('Read the consent to Ana');
    await expectNoAxeViolations(page);
    await shot(page, info, '24c-book-exception-reason-missing', true, SHOTS);
    expect(sql(`SELECT count(*) FROM lfh.appointment WHERE therapist_id = :'t';`, { t: t.therapistId })).toBe('0');

    await over.getByRole('radio', { name: /Existing arrangement/ }).check();
    await consent.check();
    await page.getByRole('button', { name: 'Book and confirm' }).click();
    const done = page.getByRole('status').filter({ hasText: 'Booked.' });
    await expect(done).toContainText(`Booked. Pia’s Speech Therapy, ${dayLabel(day)}, 10:00 AM, online.`);
    await expect(done).toContainText('Status: confirmed.');
    await expect(done).toContainText('Booked as an exception');
    await expect(done).toBeFocused();
    expect(
      sql(
        `SELECT a.status || ' ' || p.status || ' ' || (lower(a.slot) AT TIME ZONE 'Asia/Manila')::text || ' ' ||
                (SELECT count(*) FROM lfh.booking_override o WHERE o.participant_id = p.id AND o.reason = 'existing_arrangement' AND o.approved_by_user_id = :'u') || ' ' ||
                (SELECT tc.method || ' ' || tc.consent_version FROM lfh.telepractice_consent tc WHERE tc.id = p.telepractice_consent_id)
         FROM lfh.appointment a JOIN lfh.appointment_participant p ON p.appointment_id = a.id WHERE a.therapist_id = :'t';`,
        { t: t.therapistId, u: t.id },
      ),
    ).toBe(`confirmed confirmed ${day} 10:00:00 2 recorded_by_staff test-v1`);

    // Screen 26: the invite code is made on request, shown once, and never stored on the device.
    const invite = page.getByRole('region', { name: 'Family without a portal account?' });
    await expect(invite).toBeVisible();
    await expect(invite).toContainText(/The code works only with the email on .+’s? record\. NEEDS CLINIC APPROVAL/);
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await shot(page, info, '09a-booked-with-email', true, INVITE);
    // IE-08: the server finds no email after all.
    await page.route('**/invite', (r) => r.fulfill({ status: 409, contentType: 'application/problem+json', body: JSON.stringify({ status: 409, code: 'invite_needs_email' }) }), { times: 1 });
    await invite.getByRole('button', { name: 'Make an invite code' }).click();
    await expect(invite.getByRole('alert')).toHaveText(/^No code was made, because .+ has no email on file\. Add an email, then try again\. NEEDS CLINIC APPROVAL: wording$/);
    await invite.getByRole('button', { name: 'Make an invite code' }).click();
    const code = invite.getByRole('group', { name: /^Invite code/ });
    await expect(code).toBeVisible();
    expect(((await code.textContent()) ?? '').replace(/\s/g, '')).toMatch(/^[A-Z0-9]{8,16}$/);
    await expect(invite).toContainText('Shown only once');
    await expect(invite).toContainText('“Sign up on our website with this code and the email you gave us. Then you can see your booking in the portal.”');
    await expect(invite.getByRole('alert')).toHaveCount(0);
    // How a code reaches a family is the clinic's to decide (SKILL.md §1.9; ADR 0027 follow-up).
    await expect(invite.locator('.hint .flag[data-flag="clinic"]')).toContainText('how codes are given out');
    expect(sql(`SELECT count(*) FROM lfh.link_invite WHERE guardian_id = :'g';`, { g: fam.guardianId })).toBe('1');
    const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    expect(stored).toBe('[{},{}]');
    await expectNoAxeViolations(page);
    await noSidewaysScroll(page, '26');
    await shot(page, info, '09b-booked-code-made', true, INVITE);

    // From the banner to the calendar: the session is there, with Move and Cancel in its details.
    await page.getByRole('link', { name: 'See it in my calendar' }).click();
    await page.waitForURL(`**/staff/calendar?view=day&date=${day}`);
    await page.locator('.day-grid button.sess').first().click();
    const details = page.getByRole('dialog', { name: 'Speech Therapy' });
    await expect(details.getByRole('link', { name: 'Move', exact: true })).toHaveAttribute('href', /\/staff\/move\?id=/);
    await expect(details.getByRole('link', { name: 'Cancel session' })).toHaveAttribute('href', /\/staff\/cancel\?id=/);
    await shot(page, info, '26c-calendar-session-move-cancel', false, SHOTS);
    expect(problems.filter((p) => !p.includes('status of 409'))).toEqual([]); // the one this test made up
  });

  // SKILL.md §13.1 (WCAG 2.1.1 Keyboard, 3.2.2 On Input, 2.4.3 Focus Order): with several families listed, a
  // keyboard user reaches and chooses any of them, here the third. Moving along the list chooses nothing.
  test('24a: by keyboard only, the third of several families is reached and chosen; arrow keys choose nothing', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist('admin');
    setUsualHours(t);
    const first = addFamily('Alma', 'Uno');
    const { surname } = first;
    addFamily('Bea', 'Dos', surname);
    const third = addFamily('Cora', 'Tres', surname);
    await signInStaff(page, t);
    await page.goto('/staff/book', { waitUntil: 'networkidle' });

    const search = page.getByLabel('Parent’s or client’s name');
    await search.focus();
    await page.keyboard.type(surname);
    const list = page.getByRole('list', { name: 'Families' });
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await expect(list.getByRole('button')).toHaveText([`Choose Alma ${surname}`, `Choose Bea ${surname}`, `Choose Cora ${surname}`]);

    // Tab walks the families one by one. Nothing is chosen on the way, and arrow keys do nothing.
    await page.keyboard.press('Tab');
    await expect(chooseButton(page, `Alma ${surname}`)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await expect(page.locator('#bk-family .bk-picked')).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(chooseButton(page, `Bea ${surname}`)).toBeFocused();
    await expect(page.locator('#bk-family .bk-picked')).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(chooseButton(page, `Cora ${surname}`)).toBeFocused();
    await expectVisibleFocus(page);
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await expectSecondaryLines(page, ['.bk-fam-who small']);
    await noSidewaysScroll(page, '24a');
    await shot(page, info, '24a-book-choose-a-family', true, SHOTS);

    // Enter chooses the third family, and only that one. Focus lands on what was chosen, not on the page top.
    await page.keyboard.press('Enter');
    const picked = page.locator('#bk-family .bk-picked');
    await expect(picked).toContainText(`Cora ${surname}, no portal account yet`);
    await expect(picked).toBeFocused();
    await expectVisibleFocus(page);
    await expect(page.locator('#bk-client .bk-picked')).toContainText(`Tres ${surname}`);
    await expect(list).toHaveCount(0);

    // The services asked for are the third family's own.
    await expect(page.getByRole('radio', { name: /^Initial Assessment/ })).toBeVisible();
    expect(sql(`SELECT count(*) FROM lfh.appointment_participant WHERE client_id IN (:'a', :'c');`, { a: first.clientId, c: third.clientId })).toBe('0');

    // "Change" is the next stop; it reopens the list with the keyboard back in the search box.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Change the family' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(search).toBeFocused();
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await expectNoAxeViolations(page);
    expect(problems).toEqual([]);
  });

  test('25, 26: a time taken a moment ago is refused with nothing saved; a paid service is booked waiting for payment', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist('admin');
    setUsualHours(t);
    const fam = addFamily('Carla', 'Rafa');
    const day = dayFor(info);
    await signInStaff(page, t);
    await page.goto('/staff/book', { waitUntil: 'networkidle' });
    await chooseFamily(page, fam.surname);
    await page.getByRole('radio', { name: /^Initial Assessment/ }).check();
    await expect(page.getByRole('group', { name: 'Book anyway as an exception?' })).toHaveCount(0);
    await expect(page.getByText('This session will wait for payment.')).toBeVisible();
    await page.getByRole('radio', { name: 'Face-to-face', exact: true }).check();
    await expect(page.getByRole('checkbox', { name: /online-session consent/ })).toHaveCount(0);
    await page.getByLabel('Day', { exact: true }).fill(day);
    await page.getByRole('radio', { name: '2:00 PM', exact: true }).check();

    // Someone else takes the time while the form is open; the database refuses the second booking (§6.11).
    addSession(t, { child: 'A1', date: day, time: '14:00', mode: 'online', seat: 'confirmed' });
    await page.getByRole('button', { name: 'Book, waiting for payment' }).click();
    const taken = page.getByRole('alert').filter({ hasText: 'Just taken, please choose another time' });
    await expect(taken).toContainText(`Someone booked ${dayLabel(day)}, 2:00 PM a moment ago. Nothing was saved.`);
    await expect(taken).toBeFocused();
    await expect(taken.locator('.flag')).toContainText('§16.19');
    await expect(page.getByRole('radio', { name: '2:00 PM', exact: true })).toHaveCount(0);
    expect(sql(`SELECT count(*) FROM lfh.appointment_participant WHERE client_id = :'c';`, { c: fam.clientId })).toBe('0');
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, '25');
    await shot(page, info, '25-book-just-taken', true, SHOTS);

    await page.getByRole('radio', { name: '3:00 PM', exact: true }).check();
    await page.getByRole('button', { name: 'Book, waiting for payment' }).click();
    const done = page.getByRole('status').filter({ hasText: 'Booked.' });
    await expect(done).toContainText(`Booked. Rafa’s Initial Assessment, ${dayLabel(day)}, 3:00 PM, face-to-face.`);
    await expect(done).toContainText('Status: waiting for payment.');
    expect(
      sql(
        `SELECT a.status || ' ' || p.status || ' ' || (a.room_id IS NOT NULL)::text || ' ' ||
                (SELECT count(*) FROM lfh.booking_override o WHERE o.participant_id = p.id)
         FROM lfh.appointment a JOIN lfh.appointment_participant p ON p.appointment_id = a.id WHERE p.client_id = :'c';`,
        { c: fam.clientId },
      ),
    ).toBe('pending pending true 0');
    await expectNoAxeViolations(page);
    await shot(page, info, '26b-booked-waiting-for-payment', true, SHOTS);

    // "Book another" starts a clean form.
    await page.getByRole('button', { name: 'Book another' }).click();
    await expect(page.getByLabel('Parent’s or client’s name')).toHaveValue('');
    // The browser itself notes the refused request (409); nothing else may be logged.
    expect(problems.filter((p) => !p.includes('409'))).toEqual([]);
  });

  test('24b: an account that is not on the calendar gets no booking form', async ({ page }, info) => {
    const problems = watchConsole(page);
    const staff = await createStaff('admin');
    await signInStaff(page, staff);
    await page.goto('/staff/book', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'This page is for a therapist’s own schedule' })).toBeVisible();
    await expect(page.getByLabel('Parent’s or client’s name')).toHaveCount(0);
    await expectNoAxeViolations(page);
    await shot(page, info, '24b-book-not-on-the-calendar', true, SHOTS);
    expect(problems).toEqual([]);
  });
});

test.describe('where "Book for a family" starts (ADR 0056 Amendment 2, Decision 16)', () => {
  const button = (page: Page) => page.getByRole('main').getByRole('link', { name: 'Book for a family' });
  const NO_CALENDAR = 'This page is for a therapist’s own schedule';

  test('the office sees the button at the top of My calendar and of Clients, also with no calendar of its own; the menu has no item', async ({ page }, info) => {
    const problems = watchConsole(page);
    await phoneAt375(page, info);
    // An office account that is not a therapist: the button sits above the "no calendar" card.
    await signInStaff(page, await createStaff('coordinator'));
    await page.goto('/staff/calendar', { waitUntil: 'networkidle' });
    const card = page.getByRole('heading', { name: NO_CALENDAR });
    await expect(card).toBeVisible();
    await expect(button(page)).toHaveAttribute('href', '/staff/book');
    expect((await button(page).boundingBox())!.y).toBeLessThan((await card.boundingBox())!.y);
    expect((await button(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('.phead').getByText('NEEDS CLINIC APPROVAL')).toBeVisible();
    await expect(page.locator('a.s-nav', { hasText: 'Book for a family' })).toHaveCount(0);
    await page.locator('h1').focus();
    expect(await tab(page)).toBe('Book for a family');
    await screen(page, info, 'bf-01-my-calendar-office-without-a-calendar', LEFTOVER_SHOTS);

    // Clients: next to "Add a family".
    await page.goto('/staff/clients', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Clients');
    await expect(button(page)).toHaveAttribute('href', '/staff/book');
    await expect(page.getByRole('main').getByRole('link', { name: 'Add a family' }).first()).toBeVisible();
    expect((await button(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.locator('h1').focus();
    expect(await tab(page)).toBe('Book for a family');
    await screen(page, info, 'bf-03-clients', LEFTOVER_SHOTS);
    await button(page).click();
    await page.waitForURL('**/staff/book');
    expect(problems).toEqual([]);
  });

  test('an office account with a calendar sees it above the calendar', async ({ page }, info) => {
    await phoneAt375(page, info);
    await signInStaff(page, await createTherapist('admin'));
    await page.waitForURL('**/staff/calendar');
    await expect(page.getByRole('group', { name: 'Calendar view' })).toBeVisible();
    await expect(button(page)).toHaveAttribute('href', '/staff/book');
    expect((await button(page).boundingBox())!.y).toBeLessThan((await page.locator('.cal-bar').boundingBox())!.y);
    await screen(page, info, 'bf-02-my-calendar', LEFTOVER_SHOTS);
  });

  test('a therapist-only account never sees it, on My calendar or on Clients', async ({ page }) => {
    await signInStaff(page, await createTherapist('therapist'));
    await page.waitForURL('**/staff/calendar');
    await expect(page.getByRole('group', { name: 'Calendar view' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Book for a family' })).toHaveCount(0);
    await page.goto('/staff/clients', { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Clients');
    await expect(page.getByRole('searchbox')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Book for a family' })).toHaveCount(0);
  });
});

test.describe('Move and cancel (screens 27, 28)', () => {
  test('27: a therapist moves an own session to a time outside the working hours', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist('therapist');
    setUsualHours(t);
    const day = dayFor(info);
    const id = addSession(t, { child: 'A1', date: day, time: '09:00', mode: 'online', seat: 'confirmed' });
    await signInStaff(page, t);
    await page.goto(`/staff/calendar?view=day&date=${day}`, { waitUntil: 'networkidle' });
    await page.locator('.day-grid button.sess').first().click();
    await page.getByRole('dialog', { name: 'Speech Therapy' }).getByRole('link', { name: 'Move', exact: true }).click();
    await page.waitForURL(`**/staff/move?id=${id}`);
    await expect(page.locator('h1')).toHaveText('Move Child’s session');
    await expect(page.locator('.phead')).toContainText(`Now: ${dayLabel(day)}, 9:00–10:00 AM, Speech Therapy, online.`);
    await expect(page.locator('.s-side a.s-nav[href="/staff/calendar"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue(day);
    // Its own time is not offered again.
    await expect(page.getByRole('radio', { name: '9:00 AM', exact: true })).toHaveCount(0);
    await expect(page.getByRole('radio', { name: '11:00 AM', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Move the session' }).click();
    await expect(page.locator('#mv-t-err')).toContainText('Choose the new time.');
    const another = page.getByRole('radio', { name: 'Another time' });
    // By keyboard: Shift+Tab from the button goes back into the list of times, with a visible ring.
    await page.getByRole('button', { name: 'Move the session' }).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('input[name="mv-t-slot"]:focus')).toHaveCount(1);
    await expectVisibleFocus(page);
    await another.check();
    await page.getByLabel('Starts at').selectOption('18:00');
    await expect(page.getByText('You can book outside your working hours. Families can’t.')).toBeVisible();
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, '27');
    await shot(page, info, '27-move-a-session', true, SHOTS);

    await page.getByRole('button', { name: 'Move the session' }).click();
    const done = page.getByRole('status').filter({ hasText: 'Moved.' });
    await expect(done).toContainText(`Moved. Child’s session is now ${dayLabel(day)}, 6:00–7:00 PM.`);
    await expect(done).toBeFocused();
    expect(
      sql(`SELECT status || ' ' || (lower(slot) AT TIME ZONE 'Asia/Manila')::time::text || ' ' || revision FROM lfh.appointment WHERE id = :'id';`, { id }),
    ).toBe('confirmed 18:00:00 2');
    await expectNoAxeViolations(page);
    await shot(page, info, '27b-moved', true, SHOTS);
    await done.getByRole('link', { name: 'See it in my calendar' }).click();
    await page.waitForURL(`**/staff/calendar?view=day&date=${day}`);
    await expect(page.locator('.day-grid button.sess')).toHaveCount(1);
    expect(problems).toEqual([]);
  });

  test('28: cancel with a reason; a cancelled or unknown session offers nothing to change', async ({ page }, info) => {
    const problems = watchConsole(page);
    const t = await createTherapist('admin');
    setUsualHours(t);
    const day = dayFor(info);
    const id = addSession(t, { child: 'B1', date: day, time: '10:00', mode: 'online', seat: 'confirmed' });
    await signInStaff(page, t);
    await page.goto(`/staff/cancel?id=${id}`, { waitUntil: 'networkidle' });
    await expect(page.locator('h1')).toHaveText('Cancel Child’s session');
    await expect(page.locator('.phead')).toContainText(`${dayLabel(day)}, 10:00–11:00 AM, Speech Therapy, online.`);
    await expect(page.getByRole('radio', { name: 'The family asked' })).toBeChecked();
    await expect(page.locator('.flag[data-flag="clinic"]').filter({ hasText: 'refund policy' })).toBeVisible();
    await expect(page.locator('.flag[data-flag="open"]')).toContainText('§16.65');
    const reason = page.getByRole('radio', { name: 'I’m not available' });
    await reason.focus();
    await page.keyboard.press('Space');
    await expect(reason).toBeChecked();
    await expectVisibleFocus(page);
    await expectNoAxeViolations(page);
    await expectTargets(page);
    await noSidewaysScroll(page, '28');
    await shot(page, info, '28-cancel-a-session', true, SHOTS);

    // "Keep it" changes nothing.
    await expect(page.getByRole('link', { name: 'Keep it' })).toHaveAttribute('href', `/staff/calendar?view=day&date=${day}`);
    await page.getByRole('button', { name: 'Cancel the session' }).click();
    const done = page.getByRole('status').filter({ hasText: 'Cancelled.' });
    await expect(done).toContainText('The time is free again.');
    await expect(done).toBeFocused();
    expect(
      sql(
        `SELECT a.status || ' ' || a.cancellation_reason || ' ' || (a.cancelled_by_user_id = :'u')::text || ' ' ||
                (SELECT string_agg(p.status::text, ',') FROM lfh.appointment_participant p WHERE p.appointment_id = a.id)
         FROM lfh.appointment a WHERE a.id = :'id';`,
        { id, u: t.id },
      ),
    ).toBe('cancelled therapist_unavailable true cancelled');
    await expectNoAxeViolations(page);
    await shot(page, info, '28b-cancelled', true, SHOTS);

    await page.goto(`/staff/cancel?id=${id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'This session can’t be cancelled' })).toBeVisible();
    await expect(page.getByText('It is already cancelled.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel the session' })).toHaveCount(0);
    await page.goto(`/staff/move?id=${id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'This session can’t be moved' })).toBeVisible();

    // Another therapist's session, or an ID that doesn't exist, looks the same: not found (SKILL.md §4.6).
    const other = await createTherapist('therapist', 'Mara T. (synthetic)');
    const theirs = addSession(other, { child: 'B1', date: day, time: '13:00', mode: 'online', seat: 'confirmed' });
    const t2 = await createTherapist('therapist', 'Nilo T. (synthetic)');
    await page.context().clearCookies();
    await signInStaff(page, t2);
    for (const target of [theirs, randomUUID()]) {
      await page.goto(`/staff/move?id=${target}`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { name: 'We couldn’t find that session' })).toBeVisible();
      await page.goto(`/staff/cancel?id=${target}`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { name: 'We couldn’t find that session' })).toBeVisible();
    }
    await expectNoAxeViolations(page);
    await shot(page, info, '28c-session-not-found', true, SHOTS);
    expect(problems.filter((p) => !p.includes('404'))).toEqual([]);
    expect(sql(`SELECT status FROM lfh.appointment WHERE id = :'id';`, { id: theirs })).toBe('confirmed');
  });
});
