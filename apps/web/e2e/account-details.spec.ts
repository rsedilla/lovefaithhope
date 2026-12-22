import { fileURLToPath } from 'node:url';
import { type Page, type TestInfo, expect, test } from '@playwright/test';
import { PASSWORD, latestCode, ownClientIp, sql } from './account-kit';
import { endLink, expectFits, expectTargets, hold, linkChild, loseReply, parent, recordChild, screen, signInFamily, surname, tab, yearsAgo } from './children-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';
import { type TherapistAccount, createTherapist, manilaDate, setUsualHours, signInStaff } from './schedule-kit';

// A parent's own name, phone and email, and a contact link's own page, its relationship fix and its end
// (design/account-details-and-links, option B; ADR 0055; SKILL.md §3.17, §3.24, §8.25) in the browser against the real
// API and the test database. Synthetic people only (§1.3). Who may do what is held by
// apps/api/test/permissions-account-details.test.ts and db/tests/42, 43; these tests hold what the screens do.

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/account-details-and-links', import.meta.url));
const ACCOUNT_API = /\/api\/v1\/portal\/account$/;
const PHONE_API = /\/api\/v1\/portal\/account\/phone$/;
const LINK_API = /\/api\/v1\/staff\/links\/[0-9a-f-]+$/;
const END_API = /\/api\/v1\/staff\/links\/[0-9a-f-]+\/end$/;
const coordinator = "(SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')";

test.beforeEach(async ({ context, page }, info) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(15_000);
  await ownClientIp(context);
  // The brief's phone size (375 x 812); the laptop stays at the project's 1366 x 900.
  if (info.project.name === 'phone') await page.setViewportSize({ width: 375, height: 812 });
});

const shoot = (page: Page, info: TestInfo, name: string): Promise<void> => screen(page, info, name, SHOTS);
const h1 = (page: Page) => page.locator('h1');
const status = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text });
const alertBox = (page: Page, text: string | RegExp) => page.getByRole('alert').filter({ hasText: text });

function mobile(): { typed: string; stored: string } {
  const n = String(1_000_000 + Math.floor(Math.random() * 8_999_999));
  return { typed: `0917 ${n.slice(0, 3)} ${n.slice(3)}`, stored: `+63917${n}` };
}

const notices = (userId: string): number =>
  Number(sql(`SELECT count(*) FROM lfh.notification WHERE kind = 'details_changed_notice' AND recipient_user_id = :'u';`, { u: userId }));

/** A session booked with this contact for this client, face-to-face, so no Zoom consent is needed. */
function bookWith(t: TherapistAccount, clientId: string, guardianId: string, days: number, time: string): string {
  sql(
    `INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id)
     SELECT :'c', b.id, 'existing_client', u.id FROM lfh.booking_type b, lfh.app_user u
     WHERE b.code = 'speech_therapy' AND u.email = 'therapist.1@example.invalid'
       AND NOT EXISTS (SELECT 1 FROM lfh.client_eligibility e WHERE e.client_id = :'c' AND e.booking_type_id = b.id);`,
    { c: clientId },
  );
  sql(
    `INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, marked_by_user_id)
     SELECT :'c', b.id, 'marked_by_staff', ${coordinator} FROM lfh.booking_type b
     WHERE b.code = 'initial_assessment' AND NOT EXISTS (SELECT 1 FROM lfh.client_step_done d WHERE d.client_id = :'c' AND d.booking_type_id = b.id);`,
    { c: clientId },
  );
  const room = sql(`INSERT INTO lfh.room (name) VALUES (:'n') RETURNING id;`, { n: `Z room ${clientId.slice(-8)}` });
  const id = sql(
    `WITH a AS (INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
                SELECT b.id, :'t'::uuid, 'face_to_face', :'room'::uuid,
                       tstzrange(:'start'::timestamptz, :'start'::timestamptz + interval '60 minutes'), ${coordinator}
                FROM lfh.booking_type b WHERE b.code = 'speech_therapy' RETURNING id),
          p AS (INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
                SELECT a.id, :'c', :'g', ${coordinator} FROM a RETURNING id)
     SELECT a.id FROM a, p;`,
    { t: t.therapistId, start: `${manilaDate(days)}T${time}:00+08:00`, c: clientId, g: guardianId, room },
  );
  sql(`UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE appointment_id = :'id';`, { id });
  return id;
}

/** A contact without an account, linked to the client. */
function heldContact(clientId: string, name: string, relationship = 'father'): { guardianId: string; linkId: string } {
  const guardianId = sql(`INSERT INTO lfh.guardian (full_name, mobile_phone, created_by_user_id) VALUES (:'n', '+15550100043', ${coordinator}) RETURNING id;`, { n: name });
  return { guardianId, linkId: linkChild(guardianId, clientId, relationship) };
}

async function staff(page: Page, role: 'admin' | 'coordinator' | 'therapist' = 'admin'): Promise<TherapistAccount> {
  const t = await createTherapist(role);
  setUsualHours(t);
  await signInStaff(page, t);
  return t;
}

// ---- the parent ----

test('Account: name, phone and email, each with its own Change; the name changes on its own page', async ({ page }, info) => {
  const problems = watchConsole(page);
  const p = await parent('Ana');
  await signInFamily(page, p.email);

  const held = await hold(page, ACCOUNT_API, 'GET');
  await page.goto('/portal/account');
  await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toBeAttached();
  await shoot(page, info, 'b-parent-10-loading');
  held.go();
  await page.unroute(ACCOUNT_API);
  await expect(page.getByRole('heading', { name: 'Your details' })).toBeVisible();
  await expect(page.locator('dl')).toContainText(`Ana ${p.family}`);
  await expect(page.locator('dl')).toContainText('+15550119876');
  await expect(page.locator('.flag', { hasText: 'OPEN §16.90' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change your name' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change your phone number' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change your email' })).toBeVisible();
  await shoot(page, info, 'b-parent-01-account');

  // Keyboard: each Change is reached with Tab and shows the ring.
  await h1(page).focus();
  const reached: string[] = [];
  for (let i = 0; i < 3; i += 1) reached.push(await tab(page));
  expect(reached.filter((r) => r.startsWith('NO RING')), 'every stop shows focus').toEqual([]);
  expect(reached.some((r) => r.includes('Change your name'))).toBe(true);

  await page.getByRole('link', { name: 'Change your name' }).click();
  await expect(h1(page)).toHaveText('Change your name');
  await expect(h1(page)).toBeFocused();
  await shoot(page, info, 'b-parent-02-change-name');

  await page.getByLabel('Full name').fill('   ');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(alertBox(page, 'Please check 1 thing')).toBeFocused();
  await expect(page.getByLabel('Full name')).toHaveAttribute('aria-invalid', 'true');
  await shoot(page, info, 'b-parent-02b-name-missing');

  await page.getByRole('link', { name: 'Type your full name' }).click();
  await expect(page.getByLabel('Full name')).toBeFocused();
  await page.getByLabel('Full name').fill(`Ana Maria ${p.family}`);
  await page.getByRole('button', { name: 'Save name' }).click();
  await page.waitForURL('**/portal/account');
  await expect(status(page, 'Your name is saved')).toBeFocused();
  await expect(page.locator('dl')).toContainText(`Ana Maria ${p.family}`);
  await shoot(page, info, 'b-parent-03-name-saved');
  expect(sql(`SELECT g.full_name || '|' || u.display_name FROM lfh.guardian g JOIN lfh.app_user u ON u.id = g.user_id WHERE g.id = :'g';`, { g: p.guardianId })).toBe(
    `Ana Maria ${p.family}|Ana Maria ${p.family}`,
  );
  expect(notices(p.userId), 'one notice email (Decision 4)').toBe(1);
  expect(problems).toEqual([]);
});

test('the phone: the password asked again, errors, saving, not sure it saved, saved once', async ({ page }, info) => {
  const problems = watchConsole(page);
  const p = await parent('Ana');
  await signInFamily(page, p.email);
  await page.goto('/portal/account/phone');
  await expect(page.getByLabel('Your password')).toHaveAttribute('autocomplete', 'current-password');
  await expect(page.getByLabel('New phone number')).toHaveAttribute('autocomplete', 'tel');
  await expect(page.getByRole('link', { name: 'Forgot your password?' })).toBeVisible();
  await shoot(page, info, 'b-parent-04-change-phone');

  await page.getByLabel('New phone number').fill('0917 00');
  await page.getByRole('button', { name: 'Save phone number' }).click();
  await expect(alertBox(page, 'Please check 2 things')).toBeFocused();
  await shoot(page, info, 'b-parent-05a-phone-errors');

  // A wrong password: refused by the API, counted (§3.18), the box is emptied.
  const n = mobile();
  await page.getByLabel('New phone number').fill(n.typed);
  await page.getByLabel('Your password').fill('synthetic wrong password 0000');
  await page.getByRole('button', { name: 'Save phone number' }).click();
  await expect(page.getByText('That password isn’t right. Type it again, or reset it.').first()).toBeVisible();
  await expect(page.getByLabel('Your password')).toHaveValue('');
  await shoot(page, info, 'b-parent-05b-wrong-password');
  expect(sql(`SELECT count(*) FROM audit.auth_event WHERE user_id = :'u' AND kind = 'recheck_failed';`, { u: p.userId })).toBe('1');

  // Show / Hide works with a password manager's or a pasted value (§3.3).
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(page.getByLabel('Your password')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();

  const held = await hold(page, PHONE_API, 'PUT');
  await page.getByRole('button', { name: 'Save phone number' }).click();
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();
  await shoot(page, info, 'b-parent-08-saving');
  held.go();
  await page.unroute(PHONE_API);
  await page.waitForURL('**/portal/account');
  await expect(status(page, 'Your phone number is saved')).toBeFocused();
  await expect(page.locator('dl')).toContainText(n.typed);
  await shoot(page, info, 'b-parent-09-phone-saved');
  expect(sql(`SELECT mobile_phone || '|' || (phone_changed_by_parent_at IS NOT NULL) FROM lfh.guardian WHERE id = :'g';`, { g: p.guardianId })).toBe(`${n.stored}|true`);

  // The reply is lost: "we couldn't tell"; Try again sends the same key, and the number changes once.
  await page.goto('/portal/account/phone');
  const m = mobile();
  const lost = await loseReply(page, PHONE_API, 'PUT');
  await page.getByLabel('New phone number').fill(m.typed);
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Save phone number' }).click();
  await expect(alertBox(page, 'We couldn’t tell if it was saved')).toBeFocused();
  await expect(alertBox(page, 'It won’t be changed twice')).toBeVisible();
  await shoot(page, info, 'b-parent-07-not-sure-saved');
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.waitForURL('**/portal/account');
  expect(lost.keys.length).toBe(2);
  expect(lost.keys[0]).toBe(lost.keys[1]);
  expect(notices(p.userId), 'two changes, two notices; the retry added none (case 12)').toBe(2);
  expect(problems.filter((x) => !/Failed to load resource|ERR_CONNECTION_RESET|net::/.test(x))).toEqual([]);
});

test('too many wrong passwords: the time it reopens, and nothing changes', async ({ page }, info) => {
  const p = await parent('Ana');
  await signInFamily(page, p.email);
  for (let i = 0; i < 4; i += 1) sql(`INSERT INTO audit.auth_event (user_id, kind, actor_user_id) VALUES (:'u', 'recheck_failed', :'u');`, { u: p.userId });
  await page.goto('/portal/account/phone');
  await page.getByLabel('New phone number').fill(mobile().typed);
  await page.getByLabel('Your password').fill('synthetic wrong password 0000');
  await page.getByRole('button', { name: 'Save phone number' }).click();
  await expect(alertBox(page, 'Too many wrong passwords')).toBeFocused();
  await expect(alertBox(page, /You can try again at \d{1,2}:\d{2}/)).toBeVisible();
  await expect(page.getByLabel('New phone number')).toBeDisabled();
  await shoot(page, info, 'b-parent-06-too-many-tries');
  expect(sql(`SELECT mobile_phone FROM lfh.guardian WHERE id = :'g';`, { g: p.guardianId })).toBe('+15550119876');
});

test('the email: the password, a code to the new address, then changed', async ({ page }, info) => {
  const p = await parent('Ana');
  await signInFamily(page, p.email);
  await page.goto('/portal/account/email');
  await expect(page.getByLabel('New email')).toHaveAttribute('autocomplete', 'email');
  await shoot(page, info, 'b-parent-12-change-email');
  const next = `ana.new.${Date.now()}@example.test`;
  await page.getByLabel('New email').fill(next);
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Send the code' }).click();
  await expect(page.getByLabel('Code from the email')).toBeFocused();
  await shoot(page, info, 'b-parent-13-email-code');
  await page.getByLabel('Code from the email').fill(latestCode(p.userId, 'change_email_code'));
  await page.getByRole('button', { name: 'Change my email' }).click();
  await page.waitForURL('**/portal/account');
  await expect(status(page, 'Your email is changed')).toBeFocused();
  await expect(page.locator('dl')).toContainText(next);
  await shoot(page, info, 'b-parent-14-email-saved');
});

test('an adult who is their own contact: no name change here; ask the clinic (Decision 13)', async ({ page }, info) => {
  const p = await parent('Nilo');
  const clientId = recordChild({ given: 'Nilo', family: p.family, born: yearsAgo(30) });
  linkChild(p.guardianId, clientId, 'self');
  await signInFamily(page, p.email);
  await page.goto('/portal/account');
  await expect(page.getByText('Your name is also the client’s name')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change your name' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Change your phone number' })).toBeVisible();
  await shoot(page, info, 'b-parent-15-own-contact');
});

test('Parent B after the clinic ended his link: the child is gone from My children, and her page answers not found', async ({ page }, info) => {
  const b = await parent('Ben');
  const lia = recordChild({ given: 'Lia', family: surname(), born: yearsAgo(5) });
  const migo = recordChild({ given: 'Migo', family: b.family, born: yearsAgo(6) });
  const link = linkChild(b.guardianId, lia, 'father');
  linkChild(b.guardianId, migo, 'father');
  await signInFamily(page, b.email);
  await page.goto('/portal/children');
  await expect(page.getByRole('heading', { name: /Lia/ })).toBeVisible();
  endLink(link, 'entered_in_error');
  await page.reload();
  await expect(page.getByRole('heading', { name: /Migo/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Lia/ })).toHaveCount(0);
  await shoot(page, info, 'b-parent-11-parent-b-after-link-ended');
});

// ---- the clinic ----

test('the link page, the relationship fixed with a fresh check, and the parent-changed phone', async ({ page }, info) => {
  const problems = watchConsole(page);
  const t = await staff(page, 'admin');
  const a = await parent('Ana');
  const lia = recordChild({ given: 'Lia', family: a.family, born: yearsAgo(5) });
  const link = linkChild(a.guardianId, lia, 'grandparent');
  bookWith(t, lia, a.guardianId, info.project.name === 'phone' ? 20 : 40, '09:00');

  await page.goto(`/staff/clients/client?id=${lia}`);
  await expect(page.getByRole('link', { name: `Manage link for Ana ${a.family}` })).toBeVisible();
  await shoot(page, info, 'b-staff-01-client-page');

  const held = await hold(page, LINK_API, 'GET');
  await page.getByRole('link', { name: `Manage link for Ana ${a.family}` }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading the link' })).toBeAttached();
  await shoot(page, info, 'b-staff-13-loading');
  held.go();
  await page.unroute(LINK_API);
  await expect(h1(page)).toHaveText(`Ana ${a.family}’s link to Lia`);
  await expect(page.locator('dl')).toContainText('Grandparent');
  await expect(page.locator('dl')).toContainText('None recorded.');
  await expect(page.getByRole('link', { name: 'Correct the relationship' })).toBeVisible();
  await expect(page.locator('.flag', { hasText: 'OPEN §16.90' })).toBeVisible();
  expect(sql(`SELECT count(*) FROM audit.access_log WHERE resource = 'guardian_link' AND guardian_id = :'g';`, { g: a.guardianId })).not.toBe('0');
  await shoot(page, info, 'b-staff-02-link-page');

  await page.getByRole('link', { name: 'Correct the relationship' }).click();
  await expect(h1(page)).toHaveText('Correct Ana’s relationship to Lia');
  await shoot(page, info, 'b-staff-03-correct-relationship');
  await page.getByRole('radio', { name: 'Mother', exact: true }).check();
  await page.getByRole('button', { name: 'Save relationship' }).click();
  await expect(alertBox(page, 'Please check 1 thing')).toBeFocused();
  await expect(page.getByLabel(/I checked that/)).toHaveAttribute('aria-invalid', 'true');
  await shoot(page, info, 'b-staff-04-correct-check-not-ticked');
  await page.getByLabel(/I checked that/).check();
  await page.getByRole('button', { name: 'Save relationship' }).click();
  await page.waitForURL(/\/staff\/clients\/link\?id=/);
  await expect(status(page, 'Saved. Ana is now recorded as Lia’s mother.')).toBeFocused();
  await expect(status(page, '“Grandparent”')).toBeVisible();
  await expect(page.locator('dl')).toContainText(/Ticked by .*, \d{1,2} \w{3} \d{4}/);
  await shoot(page, info, 'b-staff-05-relationship-saved');
  expect(sql(`SELECT relationship || '|' || (identity_checked_at IS NOT NULL) FROM lfh.guardian_client_link WHERE id = :'l';`, { l: link })).toBe('mother|true');

  // Ana changed her own phone: the date by the number, and the K3 box (Decision 5).
  sql(`UPDATE lfh.guardian SET mobile_phone = '+639170000303', phone_changed_by_parent_at = now() - interval '2 days' WHERE id = :'g';`, { g: a.guardianId });
  await page.reload();
  await expect(page.getByText(/^Changed by the parent on \d{1,2} \w{3} \d{4}$/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Show Ana’s number' }).click();
  await expect(page.locator('dl')).toContainText('0917 000 0303');
  await shoot(page, info, 'b-staff-11-parent-changed-phone');
  await page.goto(`/staff/clients/link/relationship?id=${link}`);
  await expect(page.locator('section', { hasText: 'Check Ana again' }).getByText(/Changed by the parent on/).first()).toBeVisible();
  await shoot(page, info, 'b-staff-11b-check-box-phone-changed');
  expect(problems).toEqual([]);
});

test('ending a link: what happens, a reason, the end; the client page shows it Ended and flags the session', async ({ page }, info) => {
  const problems = watchConsole(page);
  const t = await staff(page, 'coordinator');
  const a = await parent('Ana');
  const fam = a.family;
  const lia = recordChild({ given: 'Lia', family: fam, born: yearsAgo(5) });
  linkChild(a.guardianId, lia, 'mother');
  const ben = heldContact(lia, `Ben ${surname()}`);
  bookWith(t, lia, ben.guardianId, info.project.name === 'phone' ? 21 : 41, '10:00');

  await page.goto(`/staff/clients/link/end?id=${ben.linkId}`);
  await expect(h1(page)).toHaveText(/^End Ben .*’s link to Lia\?$/);
  await expect(page.getByRole('heading', { name: 'What happens' })).toBeVisible();
  await expect(page.getByText('It stays booked.', { exact: false })).toBeVisible();
  await expect(page.getByText('NEEDS COUNSEL REVIEW: K4')).toBeVisible();
  await shoot(page, info, 'b-staff-06-end-confirm');

  await page.getByRole('button', { name: 'End the link' }).click();
  await expect(alertBox(page, 'Please check 1 thing')).toBeFocused();
  await shoot(page, info, 'b-staff-07-end-no-reason');

  // Keyboard: the reasons are reached with Tab and arrows, with a visible ring.
  await page.getByRole('link', { name: 'Choose why the link is ending' }).click();
  await expect(page.getByRole('radio', { name: /Added by mistake/ })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('radio', { name: /Added by mistake/ })).toBeChecked();

  const held = await hold(page, END_API, 'POST');
  await page.getByRole('button', { name: 'End the link' }).click();
  await expect(page.getByRole('button', { name: 'Ending the link…' })).toBeVisible();
  await shoot(page, info, 'b-staff-06b-end-saving');
  held.go();
  await page.unroute(END_API);
  await page.waitForURL(/\/staff\/clients\/client\?id=/);
  await expect(page).not.toHaveURL(/ended=/);
  await expect(status(page, /’s link to Lia has ended/)).toBeFocused();
  await expect(status(page, 'One session booked with Ben needs your choice, below.')).toBeVisible();
  await expect(page.getByText('Contact’s link ended').first()).toBeVisible();
  await page.getByText(/^Ended links \(1\)$/).click();
  await expect(page.getByText(/Was: Father\. Linked .* Ended .* Reason: Added by mistake\./)).toBeVisible();
  await shoot(page, info, 'b-staff-09-ended-client-page');
  expect(sql(`SELECT status || '|' || revoke_reason FROM lfh.guardian_client_link WHERE id = :'l';`, { l: ben.linkId })).toBe('revoked|entered_in_error');
  expect(sql(`SELECT count(*) FROM lfh.appointment_participant WHERE guardian_id = :'g' AND status = 'confirmed';`, { g: ben.guardianId }), 'the session stays booked').toBe('1');

  // The last contact may go too; the page says what that means (Decision 8).
  const anaLink = sql(`SELECT id FROM lfh.guardian_client_link WHERE guardian_id = :'g' AND client_id = :'c';`, { g: a.guardianId, c: lia });
  await page.goto(`/staff/clients/link/end?id=${anaLink}`);
  await expect(page.getByText('Lia has no contact now. You can’t book for Lia until you add one.')).toBeVisible();
  await shoot(page, info, 'b-staff-14-end-last-link');
  await page.getByRole('radio', { name: /The person asked/ }).check();
  await page.getByRole('button', { name: 'End the link' }).click();
  await page.waitForURL(/\/staff\/clients\/client\?id=/);
  await expect(page.locator('section', { hasText: 'Family' }).getByText('Lia has no contact now.')).toBeVisible();
  await shoot(page, info, 'b-staff-15-no-contact-left');
  expect(problems).toEqual([]);
});

test('already ended in another tab: nothing changes, and the page says so', async ({ page }, info) => {
  await staff(page, 'admin');
  const lia = recordChild({ given: 'Lia', family: surname(), born: yearsAgo(5) });
  const ben = heldContact(lia, `Ben ${surname()}`);
  heldContact(lia, `Ana ${surname()}`, 'mother');
  await page.goto(`/staff/clients/link/end?id=${ben.linkId}`);
  await expect(page.getByRole('heading', { name: 'What happens' })).toBeVisible();
  endLink(ben.linkId, 'guardian_request');
  await page.getByRole('radio', { name: /Added by mistake/ }).check();
  await page.getByRole('button', { name: 'End the link' }).click();
  await expect(alertBox(page, 'This link has already ended')).toBeFocused();
  await expect(page.getByRole('button', { name: 'End the link' })).toHaveCount(0);
  await shoot(page, info, 'b-staff-08-end-already-ended');
  expect(sql(`SELECT revoke_reason FROM lfh.guardian_client_link WHERE id = :'l';`, { l: ben.linkId }), 'the first reason stays').toBe('guardian_request');
});

test('an adult who is their own contact: no relationship to correct, end only (Decision 12)', async ({ page }, info) => {
  await staff(page, 'admin');
  const fam = surname();
  const nilo = recordChild({ given: 'Nilo', family: fam, born: yearsAgo(30) });
  const self = heldContact(nilo, `Nilo ${fam}`, 'self');
  await page.goto(`/staff/clients/link?id=${self.linkId}`);
  await expect(page.locator('dl')).toContainText('The client.');
  await expect(page.getByRole('link', { name: 'Correct the relationship' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'End this link' })).toBeVisible();
  await shoot(page, info, 'b-staff-10-own-contact-adult');
});

test('an adult who is their own contact, no account: the phone here; the name only with the client’s (Decision 13)', async ({ page }, info) => {
  const problems = watchConsole(page);
  await staff(page, 'admin');
  const fam = surname();
  const dado = recordChild({ given: 'Dado', family: fam, born: yearsAgo(30) });
  const self = heldContact(dado, `Dado ${fam}`, 'self');
  await page.goto(`/staff/clients/client?id=${dado}`);
  await page.getByRole('button', { name: /^Edit name and phone/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Dado’s name and phone' });
  await expect(dialog).toContainText(`Contact’s full name: Dado ${fam}`);
  await expect(dialog).toContainText('Correct the name on the client’s details; it changes both.');
  await expect(dialog.getByLabel('Contact’s full name')).toHaveCount(0);
  await expect(dialog.getByLabel(/^Phone/)).toHaveValue('+15550100043');
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.locator('dialog[open]').evaluate((d) => d.scrollWidth - d.clientWidth), 'fits at 320 px').toBeLessThanOrEqual(0);
  await page.setViewportSize(size);
  await expectTargets(page, 'own contact dialog');
  await expectNoAxeViolations(page);
  await shot(page, info, 'b-staff-17-own-contact-name-and-phone', false, SHOTS);
  const tel = mobile();
  await dialog.getByLabel(/^Phone/).fill(tel.typed);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  expect(sql(`SELECT full_name || '|' || mobile_phone FROM lfh.guardian WHERE id = :'g';`, { g: self.guardianId })).toBe(`Dado ${fam}|${tel.stored}`);
  expect(problems).toEqual([]);
});

test('a therapist: “You can’t do this”, and the API answers nothing', async ({ page }, info) => {
  await staff(page, 'therapist');
  const lia = recordChild({ given: 'Lia', family: surname(), born: yearsAgo(5) });
  const ben = heldContact(lia, `Ben ${surname()}`);
  const asked: string[] = [];
  page.on('request', (r) => {
    if (/\/api\/v1\/staff\/links\//.test(r.url())) asked.push(r.url());
  });
  for (const path of ['/staff/clients/link', '/staff/clients/link/relationship', '/staff/clients/link/end']) {
    await page.goto(`${path}?id=${ben.linkId}`);
    await expect(h1(page)).toHaveText('You can’t do this');
    await expect(h1(page)).toBeFocused();
  }
  expect(asked).toEqual([]);
  await shoot(page, info, 'b-staff-12-therapist-not-allowed');
  await expectFits(page, 'therapist');
  await expectTargets(page, 'therapist');
  await expectNoAxeViolations(page);
});
