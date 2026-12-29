import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createParent, ownClientIp, sql } from './account-kit';
import {
  type Parent,
  endLink,
  expectFocusOn,
  expectNoTrace,
  fillChild,
  hold,
  linkChild,
  loseReply,
  menu,
  offline,
  parent,
  recordChild,
  request,
  requestRow,
  requestsOf,
  screen,
  setDate,
  signInFamily,
  tab,
  yearsAgo,
  MONTHS,
} from './children-kit';
import { watchConsole } from './helpers';
import { family, session } from './join-kit';

// "My children", the parent's side (design/my-children/spec.md; PRD FR-21; SKILL.md §3.21-3.23; ADR 0051), in the
// browser against the real API and the test database. Case numbers: CLAUDE.md "API permission test suite".

const LIST = '/portal/children';
const CHILDREN_API = /\/api\/v1\/portal\/children(\/|$)/;

test.beforeEach(async ({ context, page }) => {
  page.setDefaultTimeout(15_000); // a missing control fails its own step, not the whole test's time
  await ownClientIp(context);
});

test('a parent adds, edits and withdraws a request; nothing typed stays on the device', async ({ page }, info) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  const f = await family(['Mika', 'Paolo']);
  await session(f, 'Mika', { start: '+9 days' });
  await signInFamily(page, f.email);

  // The menu item, after "Book a session", on phone and laptop.
  const nav = await menu(page, info, 'Family menu');
  await expect(nav.locator('.s-nav-list a')).toHaveText(['Appointments', 'Book a session', 'My children', 'Account']); // Account: ADR 0055
  await nav.getByRole('link', { name: 'My children' }).click();
  await page.waitForURL(`**${LIST}`);
  await expect(page).toHaveTitle('My children | Love Faith Hope');
  await expect(page.locator('h1')).toBeFocused();

  // MC-07, MC-08: a linked child with and without a next session.
  const mika = page.locator('.mc-card', { hasText: 'Mika H.' });
  const paolo = page.locator('.mc-card', { hasText: 'Paolo H.' });
  await expect(mika).toContainText(/Next session\s*\w{3} \d+ \w{3} \d{4}, .* [AP]M/);
  await expect(mika).toContainText('Speech Therapy, online');
  await expect(mika.getByRole('link', { name: 'See this appointment' })).toHaveAttribute('href', /^\/portal\/appointment\?id=/);
  await expect(paolo).toContainText('None booked.');
  await expect(paolo.getByRole('link', { name: 'See this appointment' })).toHaveCount(0);
  await screen(page, info, '01-parent-list');

  // MC-09: details load on the tap; focus stays on the button.
  const details = mika.getByRole('button', { name: 'Mika’s details' });
  await expect(details).toHaveAttribute('aria-expanded', 'false');
  await details.click();
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  await expect(mika).toContainText(/Full name\s*Mika Halimbawa/);
  await expect(mika).toContainText(/You are the child’s…\s*Mother/);
  await expect(details).toBeFocused();
  await screen(page, info, '02-parent-details-open');
  await details.click();
  await expect(mika.getByText('Full name')).toHaveCount(0);

  // Add: an empty form. Errors in the summary, focus on it, each link goes to its box.
  await page.getByRole('link', { name: 'Add a child' }).click();
  await page.waitForURL(`**${LIST}/add`);
  await expect(page).toHaveTitle('Add a child | Love Faith Hope');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Send to the clinic' })).toBeVisible();
  await expect(page.locator('input:not([type=radio]), select').first()).toHaveAttribute('autocomplete', 'off');
  const why = page.locator('.info-box', { hasText: 'Why we ask for the birth date' });
  await expect(why.locator('.flag')).toHaveText(['NEEDS CLINIC APPROVAL: wording, privacy wording']);
  await screen(page, info, '03-parent-add-empty');
  await page.getByRole('button', { name: 'Send to the clinic' }).click();
  const summary = page.locator('.err-summary');
  await expect(summary).toBeFocused();
  await expect(summary).toHaveAttribute('role', 'alert');
  await expect(summary).toContainText('Please check 4 things');
  await screen(page, info, '04-parent-add-errors');
  for (const [link, box] of [
    ['Type the child’s given name.', 'Child’s given name'],
    ['Type the child’s family name.', 'Child’s family name'],
    ['Enter the child’s birth date.', 'Day'],
  ] as const) {
    await summary.getByRole('link', { name: link }).click();
    const field = page.getByLabel(box, { exact: true });
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAccessibleDescription(new RegExp(link.replace('.', '\\.')));
  }
  await summary.getByRole('link', { name: 'Choose how you are related to the child.' }).click();
  await expect(page.getByRole('radio', { name: 'Mother' })).toBeFocused();

  // One wrong date at a time: only the wrong box is marked (MC-45 to MC-49).
  await fillChild(page, { given: 'Maria Lia', family: 'Halimbawa', nickname: 'Lia', relationship: 'Mother' });
  const [y, m, d] = yearsAgo(0, 1).split('-') as [string, string, string];
  const [ay, am, ad] = yearsAgo(18).split('-') as [string, string, string];
  for (const [shotName, date, text, box] of [
    [null, ['14', 'February', ''], 'Add the year of the birth date.', 'Year'],
    [null, ['', '', '2024'], 'Add the day and the month of the birth date.', 'Day'],
    [null, ['14', 'February', '24'], 'Type the year with 4 numbers, like 2021.', 'Year'],
    ['05-parent-add-date-not-real', ['30', 'February', '2024'], '30 February 2024 isn’t on the calendar. Check the day, month and year.', 'Day'],
    ['06-parent-add-date-after-today', [String(Number(d)), MONTHS[Number(m) - 1]!, y], 'This date is after today. Check the year.', 'Year'],
    ['07-parent-add-adult', [String(Number(ad)), MONTHS[Number(am) - 1]!, ay], 'This form is for children under 18. To add an adult, message us and we’ll help.', 'Year'],
  ] as const) {
    await setDate(page, date[0], date[1], date[2]);
    await page.getByRole('button', { name: 'Send to the clinic' }).click();
    await expect(summary).toBeFocused();
    await expect(summary).toContainText('Please check 1 thing');
    await expect(page.locator('#mc-birth-err')).toContainText(text);
    await summary.getByRole('link', { name: text }).click();
    await expect(page.getByLabel(box, { exact: true })).toBeFocused();
    const marked = await page.locator('.mc-dob [aria-invalid]').evaluateAll((els) => els.map((e) => e.id));
    expect(marked, text).toEqual(text.startsWith('Add the day') ? ['mc-day', 'mc-month'] : [`mc-${box.toLowerCase()}`]);
    if (shotName) await screen(page, info, shotName);
  }
  expect(requestsOf(f as unknown as Parent), 'nothing was sent').toBe(2);

  // Send: the button keeps focus, ignores a second press, and the list opens with MC-52.
  await setDate(page, '14', 'February', '2024');
  const held = await hold(page, CHILDREN_API, 'POST');
  const send = page.getByRole('button', { name: 'Send to the clinic' });
  await send.click();
  const sending = page.getByRole('button', { name: 'Sending…' });
  await expect(sending).toBeFocused();
  await expect(sending).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('status').filter({ hasText: 'Sending to the clinic.' })).toBeAttached();
  await screen(page, info, '08-parent-add-sending');
  await sending.click({ force: true });
  await page.keyboard.press('Enter');
  expect(held.count(), 'one request').toBe(1);
  held.go();
  await page.waitForURL(`**${LIST}`);
  const banner = page.locator('.mc-result [role=status]');
  await expect(banner).toBeFocused();
  await expect(banner).toContainText('Sent to the clinic');
  await expect(banner).toContainText('The clinic will check the details you sent for Lia. You can book once the clinic confirms, and we’ll email you then.');
  const lia = page.locator('.mc-card', { hasText: 'Lia H.' });
  await expect(lia).toContainText('Waiting for clinic');
  await expect(lia).toContainText(/Sent \w{3} \d+ \w{3} \d{4}\. The clinic checks each request\. You can book for Lia once the clinic confirms/);
  await expect(lia.getByRole('link', { name: 'Book for Lia' })).toHaveCount(0);
  await expectNoTrace(page, ['Lia', 'Mika', 'Halimbawa']);
  await screen(page, info, '09-parent-just-sent');

  // A reload drops the message; the order is linked, then waiting (spec §2).
  await page.reload();
  await expect(page.locator('h1')).toBeFocused();
  await expect(banner).toHaveCount(0);
  await expect(page.locator('.mc-card h2')).toHaveText(['Mika H.', 'Paolo H.', 'Lia H.']);

  // MC-53: the same child again, capitals and spaces aside.
  await page.goto(`${LIST}/add`);
  await fillChild(page, { given: 'maria  LIA', family: 'halimbawa', relationship: 'Father' });
  await page.getByRole('button', { name: 'Send to the clinic' }).click();
  await expectFocusOn(page, 'maria LIA is already on your list');
  await expect(page.getByLabel('Child’s given name')).toHaveValue('maria  LIA');
  await screen(page, info, '10-parent-already-on-list');
  await page.getByRole('link', { name: 'See my children' }).click();

  // Edit (MC-29, MC-30, MC-59).
  await lia.getByRole('link', { name: 'Edit Lia’s details' }).click();
  await page.waitForURL(`**${LIST}/edit?id=*`);
  await expect(page).toHaveTitle('Edit a child’s details | Love Faith Hope');
  await expect(page.locator('h1')).toHaveText('Edit Lia’s details');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.getByLabel('Child’s given name')).toHaveValue('Maria Lia');
  await expect(page.getByRole('combobox', { name: 'Month' })).toHaveValue('2');
  await expect(page.getByText('You are the child’s: Mother. To change this, withdraw the request and send a new one.')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await screen(page, info, '11-parent-edit');
  await page.getByLabel('Child’s given name').fill('');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(summary).toContainText('Please check 1 thing');
  await page.getByLabel('Child’s given name').fill('Maria Elia');
  await page.getByLabel('Nickname (optional)').fill('Elia');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForURL(`**${LIST}`);
  await expect(banner).toBeFocused();
  await expect(banner).toContainText('Changes saved');
  const elia = page.locator('.mc-card', { hasText: 'Elia H.' });
  await expect(elia).toContainText('Waiting for clinic');
  await screen(page, info, '12-parent-changes-saved');

  // Withdraw (MC-70, MC-72): first "Keep the request", then withdraw.
  await elia.getByRole('link', { name: 'Withdraw request' }).click();
  await page.waitForURL(`**${LIST}/withdraw?id=*`);
  await expect(page).toHaveTitle('Withdraw a request | Love Faith Hope');
  await expect(page.locator('h1')).toHaveText('Withdraw the request for Elia?');
  await expect(page.locator('h1')).toBeFocused();
  await screen(page, info, '13-parent-withdraw');
  await page.getByRole('link', { name: 'Keep the request' }).click();
  await elia.getByRole('link', { name: 'Withdraw request' }).click();
  await page.getByRole('button', { name: 'Withdraw request' }).click();
  await page.waitForURL(`**${LIST}`);
  await expect(banner).toBeFocused();
  await expect(banner).toContainText('Request withdrawn');
  await expect(banner).not.toContainText('Elia');
  await expect(elia).toHaveCount(0);
  await screen(page, info, '14-parent-withdrawn');
  await expectNoTrace(page, ['Elia', 'Halimbawa']);
  // The refused duplicate is a 409 the browser itself writes to the console; nothing else may be there.
  expect(problems.filter((p) => !p.includes('409'))).toEqual([]);
});

test('keyboard: the Add form in order, with a visible focus, sent without a mouse', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'A keyboard walk');
  const p = await parent();
  await signInFamily(page, p.email);
  await page.goto(`${LIST}/add`);
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.getByLabel('Child’s given name')).toBeVisible();
  const walk: string[] = [];
  const typed: Record<string, string> = { 'Child’s given name': 'Noah', 'Child’s family name': p.family, Day: '3', 'Month': 'May', Year: '2021' };
  for (let i = 0; i < 9; i += 1) {
    const name = await tab(page);
    walk.push(name.startsWith('Month') ? 'Month' : name);
    const text = typed[name.startsWith('Month') ? 'Month' : name];
    if (text) await page.keyboard.type(text);
    if (name === 'Mother') await page.keyboard.press('ArrowDown');
  }
  expect(walk).toEqual([
    'Child’s given name',
    'Child’s family name',
    'Nickname (optional)',
    'Day',
    'Month',
    'Year',
    'Read our privacy notice (opens in a new tab)',
    'Mother',
    'Send to the clinic',
  ]);
  await expect(page.getByRole('radio', { name: 'Father' })).toBeChecked();
  await page.keyboard.press('Enter');
  await page.waitForURL(`**${LIST}`);
  await expect(page.locator('.mc-card')).toContainText('Noah');
});

test('every other state of the list: loading, could not load, not linked, none, ended, not approved, details gone', async ({ page }, info) => {
  test.setTimeout(150_000);
  // MC-05: an account with no family record. No "Add a child" on the list or on the Add page, and nothing behind it.
  const fresh = await createParent();
  await signInFamily(page, fresh.email);
  await page.goto(LIST);
  await expect(page.getByRole('heading', { name: 'Your account isn’t linked yet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Type my invite code' })).toHaveAttribute('href', '/portal');
  await expect(page.getByRole('link', { name: 'Add a child' })).toHaveCount(0);
  await screen(page, info, '15-parent-not-linked');
  await page.goto(`${LIST}/add`);
  await expect(page.getByRole('heading', { name: 'Your account isn’t linked yet' })).toBeVisible();
  await expect(page.getByLabel('Child’s given name')).toHaveCount(0);

  // The account was linked when the form opened, and isn't any more when it is sent.
  await page.context().clearCookies();
  const p = await parent();
  await signInFamily(page, p.email);
  await page.goto(LIST);
  await expect(page.getByRole('heading', { name: 'No children on your list' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a child' })).toHaveCount(1);
  await screen(page, info, '16-parent-no-children');

  // MC-03 and MC-04, then "Try again".
  const held = await hold(page, CHILDREN_API, 'GET');
  await page.goto(LIST);
  await expect(page.getByRole('status').filter({ hasText: 'Loading your children.' })).toBeAttached();
  await screen(page, info, '17-parent-loading');
  held.go();
  await expect(page.getByRole('heading', { name: 'No children on your list' })).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
  await page.route(CHILDREN_API, (r) => r.abort());
  await page.goto(LIST);
  await expectFocusOn(page, 'We couldn’t load your children');
  await screen(page, info, '18-parent-could-not-load');
  await page.unrouteAll({ behavior: 'wait' });
  const nilo = recordChild({ given: 'Nilo', family: p.family, born: yearsAgo(5) });
  const link = linkChild(p.guardianId, nilo);
  const tess = recordChild({ given: 'Tess', family: p.family, born: yearsAgo(7) });
  linkChild(p.guardianId, tess);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.mc-card h2')).toHaveText(['Nilo H.', 'Tess H.']);

  // MC-15, then MC-13 when the link ended between the list and the tap.
  await page.route(/\/api\/v1\/portal\/children\/.+/, (r) => r.abort());
  const button = page.getByRole('button', { name: 'Nilo’s details' });
  await button.click();
  await expect(page.getByText('We couldn’t load the details.')).toBeVisible();
  await screen(page, info, '19-parent-details-could-not-load');
  await page.unrouteAll({ behavior: 'wait' });
  endLink(link);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expectFocusOn(page, 'We couldn’t find that');
  await expect(page.locator('.mc-card', { hasText: 'Nilo H.' })).not.toContainText('Full name');
  await screen(page, info, '20-parent-details-gone');

  // MC-14: one box, no name, above the cards; also with two ended links.
  linkChild(p.guardianId, recordChild({ given: 'Rosa', family: p.family, born: yearsAgo(3) }));
  endLink(sql(`SELECT l.id FROM lfh.guardian_client_link l JOIN lfh.client c ON c.id = l.client_id WHERE l.guardian_id = :'g' AND c.given_name = 'Rosa';`, { g: p.guardianId }));
  await page.getByRole('button', { name: 'See my children' }).click();
  const ended = page.locator('[data-box=link-ended]');
  await expect(ended).toHaveCount(1);
  await expect(ended).toContainText('A child is no longer linked to your account');
  await expect(ended.locator('.flag').first()).toHaveText('NEEDS CLINIC APPROVAL: wording; what is shown, and for how long');
  await expect(page.locator('main')).not.toContainText(/Nilo|Rosa/);
  expect((await ended.boundingBox())!.y).toBeLessThan((await page.locator('.mc-card').first().boundingBox())!.y);
  await screen(page, info, '21-parent-link-ended');

  // MC-12: not approved, after the linked and waiting ones, with no reason and no date.
  const tala = request(p, { given: 'Tala', born: yearsAgo(4) });
  request(p, { given: 'Aya', born: yearsAgo(2) });
  sql(`UPDATE lfh.guardian_client_link SET status = 'refused', refuse_reason = 'entered_in_error', closed_at = now(), closed_by_user_id = :'c' WHERE id = :'r';`, {
    r: tala.requestId,
    c: sql(`SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid';`),
  });
  await page.reload();
  await expect(page.locator('.mc-card h2')).toHaveText(['Tess H.', 'Aya H.', 'Tala']);
  const card = page.locator('.mc-card', { hasText: 'Tala' });
  await expect(card).toContainText('Not approved');
  await expect(card).toContainText('The clinic didn’t approve your request to add Tala. If you have a question, message or call us.');
  await expect(card).not.toContainText(/mistake|202\d/);
  await expect(card.getByRole('link', { name: 'Call the clinic' })).toHaveAttribute('href', /^tel:/);
  await screen(page, info, '22-parent-not-approved');
});

test('sending: an unclear reply keeps the key, a change makes a new one; offline; the daily limit; a clear no', async ({ page, context }, info) => {
  test.setTimeout(150_000);
  const p = await parent();
  await signInFamily(page, p.email);
  await page.goto(`${LIST}/add`);
  await fillChild(page, { given: 'Maria Lia', family: p.family, nickname: 'Lia', relationship: 'Mother' });

  // Offline with the form open (MC-55): said once, nothing lost, the button waits.
  await offline(context, page, true);
  await expect(page.getByText('You’re offline. What you typed is still here. Send it when you’re back online.')).toBeVisible();
  const send = page.getByRole('button', { name: 'Send to the clinic' });
  await expect(send).toHaveAttribute('aria-disabled', 'true');
  await send.click({ force: true });
  await expect(page.locator('.alert-box')).toHaveCount(0);
  await screen(page, info, '23-parent-add-offline');
  await offline(context, page, false);
  await expect(send).not.toHaveAttribute('aria-disabled', 'true');

  // MC-56: the request is saved and its reply is lost. The same key is sent again: one request, not two.
  const lost = await loseReply(page, CHILDREN_API, 'POST');
  await send.click();
  await expectFocusOn(page, 'We couldn’t tell if this was sent');
  await expect(page.getByText('We won’t add Lia twice.')).toBeVisible();
  await expect(page.getByLabel('Child’s given name')).toHaveValue('Maria Lia');
  await screen(page, info, '24-parent-add-not-sure');
  expect(requestsOf(p), 'it was saved').toBe(1);
  await page.getByRole('button', { name: 'Try sending again' }).click();
  await page.waitForURL(`**${LIST}`);
  await expect(page.locator('.mc-result')).toContainText('Sent to the clinic');
  expect(requestsOf(p), 'one request').toBe(1);
  expect(lost.keys).toHaveLength(2);
  expect(new Set(lost.keys).size, 'the same key').toBe(1);
  await page.unrouteAll({ behavior: 'wait' });

  // A changed answer is a new attempt: a new key.
  await page.goto(`${LIST}/add`);
  await fillChild(page, { given: 'Noel', family: p.family, relationship: 'Someone else' });
  const keys: string[] = [];
  let broken = 2;
  await page.route(CHILDREN_API, async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    keys.push(r.request().headers()['idempotency-key']!);
    broken -= 1;
    return broken >= 0 ? r.abort() : r.fallback();
  });
  await send.click();
  await expectFocusOn(page, 'We couldn’t tell if this was sent');
  await page.getByRole('button', { name: 'Try sending again' }).click();
  await expect.poll(() => keys.length).toBe(2);
  await expectFocusOn(page, 'We couldn’t tell if this was sent');
  await page.getByLabel('Child’s given name').fill('Noelle');
  await page.getByRole('button', { name: 'Try sending again' }).click();
  await page.waitForURL(`**${LIST}`);
  expect(keys).toHaveLength(3);
  expect(keys[0]).toBe(keys[1]);
  expect(keys[2]).not.toBe(keys[0]);
  await page.unrouteAll({ behavior: 'wait' });

  // MC-54: over the daily limit. The time comes from Retry-After; withdrawn requests count.
  for (let i = 0; i < 8; i += 1) {
    const r = request(p, { given: `Extra${'abcdefgh'[i]}`, born: '2022-01-01' });
    sql(`UPDATE lfh.guardian_client_link SET status = 'withdrawn', closed_at = now(), closed_by_user_id = requested_by_user_id WHERE id = :'r';`, { r: r.requestId });
  }
  await page.goto(`${LIST}/add`);
  await fillChild(page, { given: 'Pia', family: p.family, relationship: 'Father' });
  await send.click();
  await expectFocusOn(page, 'Please wait before you send another');
  await expect(page.getByText(/You can send this one after \d{1,2}:\d{2} [AP]M tomorrow\. What you typed is still here\./)).toBeVisible();
  await expect(page.getByLabel('Child’s given name')).toHaveValue('Pia');
  await screen(page, info, '25-parent-daily-limit');
  expect(requestsOf(p)).toBe(10);

  // MC-58: the API says no and the form has no better words.
  await page.route(CHILDREN_API, (r) =>
    r.request().method() === 'POST'
      ? r.fulfill({ status: 400, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Bad Request', status: 400, code: 'bad_request' }) })
      : r.fallback(),
  );
  await send.click();
  await expectFocusOn(page, 'This wasn’t sent');
  await screen(page, info, '26-parent-not-sent');
});

test('editing and withdrawing: the clinic was faster, an unclear reply, offline', async ({ page, context }, info) => {
  test.setTimeout(150_000);
  const p = await parent();
  const lia = request(p, { given: 'Maria Lia', nickname: 'Lia', born: '2024-02-14' });
  await signInFamily(page, p.email);

  // MC-57: the change is saved and the reply is lost; the same key again.
  await page.goto(`${LIST}/edit?id=${lia.clientId}`);
  await page.getByLabel('Child’s given name').fill('Maria Elia');
  const lost = await loseReply(page, CHILDREN_API, 'PUT', 503);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expectFocusOn(page, 'We couldn’t tell if your changes were saved');
  await screen(page, info, '27-parent-edit-not-sure');
  await page.getByRole('button', { name: 'Try saving again' }).click();
  await page.waitForURL(`**${LIST}`);
  expect(new Set(lost.keys).size).toBe(1);
  await page.unrouteAll({ behavior: 'wait' });

  // MC-60 and MC-73: the clinic answered while the page was open. Nothing is saved.
  const refuse = () =>
    sql(`UPDATE lfh.guardian_client_link SET status = 'refused', refuse_reason = 'other', closed_at = now(), closed_by_user_id = (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid') WHERE id = :'r';`, { r: lia.requestId });
  const reopen = () => sql(`UPDATE lfh.guardian_client_link SET status = 'pending', refuse_reason = NULL, closed_at = NULL, closed_by_user_id = NULL WHERE id = :'r';`, { r: lia.requestId });
  await page.goto(`${LIST}/edit?id=${lia.clientId}`);
  await page.getByLabel('Child’s given name').fill('Too Late');
  refuse();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expectFocusOn(page, 'The clinic has already checked this request');
  await expect(page.getByText('So your changes weren’t saved.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Save|Try/ })).toHaveCount(0);
  await screen(page, info, '28-parent-edit-already-checked');
  expect(sql(`SELECT given_name FROM lfh.client WHERE id = :'c';`, { c: lia.clientId })).toBe('Maria Elia');

  reopen();
  await page.goto(`${LIST}/withdraw?id=${lia.clientId}`);
  await expect(page.locator('h1')).toHaveText('Withdraw the request for Lia?');
  refuse();
  await page.getByRole('button', { name: 'Withdraw request' }).click();
  await expectFocusOn(page, 'The clinic has already checked this request');
  await expect(page.getByText('So it can’t be withdrawn here.')).toBeVisible();
  await screen(page, info, '29-parent-withdraw-already-checked');

  // MC-75 and MC-74.
  reopen();
  await page.goto(`${LIST}/withdraw?id=${lia.clientId}`);
  const withdraw = page.getByRole('button', { name: 'Withdraw request' });
  await expect(withdraw).toBeVisible();
  await offline(context, page, true);
  await expect(page.getByText('You’re offline. You can withdraw this when you’re back online.')).toBeVisible();
  await expect(withdraw).toHaveAttribute('aria-disabled', 'true');
  await screen(page, info, '30-parent-withdraw-offline');
  await offline(context, page, false);
  const again = await loseReply(page, CHILDREN_API, 'POST');
  await withdraw.click();
  await expectFocusOn(page, 'We couldn’t tell if the request was withdrawn');
  await screen(page, info, '31-parent-withdraw-not-sure');
  await page.getByRole('button', { name: 'Try withdrawing again' }).click();
  await page.waitForURL(`**${LIST}`);
  await expect(page.locator('.mc-result')).toContainText('Request withdrawn');
  expect(new Set(again.keys).size).toBe(1);
  expect(requestRow(lia.requestId)).toBe('withdrawn/-/0');
});

test('case 1: another family’s child looks the same as an ID that never existed, on every page', async ({ page }, info) => {
  const a = await parent('Ana');
  const b = await parent('Bea');
  const waiting = request(a, { given: 'Iko', born: '2023-05-03' });
  const linked = recordChild({ given: 'Mika', family: a.family, born: '2021-05-03' });
  linkChild(a.guardianId, linked);
  const own = recordChild({ given: 'Ben', family: b.family, born: '2021-05-03' });
  linkChild(b.guardianId, own);
  await signInFamily(page, b.email);

  for (const step of ['edit', 'withdraw']) {
    const looks: string[] = [];
    // A's waiting child, A's linked child, B's own linked child (nothing to edit), a made-up ID, no ID at all.
    for (const id of [waiting.clientId, linked, own, randomUUID(), 'not-an-id', '']) {
      await page.goto(`${LIST}/${step}?id=${id}`);
      await expectFocusOn(page, 'We couldn’t find that');
      await expect(page.getByText('It may have changed. See your list for the latest.')).toBeVisible();
      looks.push(await page.locator('main').innerHTML());
    }
    expect(new Set(looks).size, `${step}: one look for every case`).toBe(1);
    if (step === 'edit') await screen(page, info, '32-parent-not-found');
  }

  // The details, asked for the way the page asks: the same answer for A's child and a made-up one.
  const answers = await page.evaluate(
    (ids) =>
      Promise.all(
        ids.map(async (id) => {
          const r = await fetch(`/api/v1/portal/children/${id}`);
          return `${r.status} ${r.headers.get('cache-control')} ${await r.text()}`;
        }),
      ),
    [waiting.clientId, linked, randomUUID()],
  );
  expect(new Set(answers).size).toBe(1);
  expect(answers[0]).toMatch(/^404 no-store/);
});

test('"Book for {child}" chooses a linked child; any other ID opens the page as normal, with no hint', async ({ page }, info) => {
  const a = await parent('Ana');
  const other = recordChild({ given: 'Iko', family: a.family, born: '2023-05-03' });
  linkChild(a.guardianId, other);
  const f = await family(['Mika', 'Paolo']);
  const lia = request(f as unknown as Parent, { given: 'Lia', family: 'Halimbawa', born: '2024-02-14' });
  await signInFamily(page, f.email);
  await page.goto(LIST);
  await page.getByRole('link', { name: 'Book for Paolo' }).click();
  await page.waitForURL('**/portal/book?child=*');
  await expect(page.getByRole('radio', { name: 'Paolo H.' })).toBeChecked();
  await expect(page.getByRole('link', { name: 'Add another child' })).toHaveAttribute('href', `${LIST}/add`);
  await screen(page, info, '33-parent-book-for-a-child');

  const looks: string[] = [];
  for (const query of ['', `?child=${other}`, `?child=${lia.clientId}`, `?child=${randomUUID()}`, '?child=x']) {
    await page.goto(`/portal/book${query}`);
    await expect(page.getByRole('radio', { name: 'Mika H.' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Paolo H.' })).not.toBeChecked();
    looks.push(await page.locator('main').innerHTML());
  }
  expect(new Set(looks).size, 'one look for every ID').toBe(1);

  // No child to book for: the way to the list.
  await page.context().clearCookies();
  const p = await parent();
  await signInFamily(page, p.email);
  await page.goto('/portal/book');
  await page.getByRole('link', { name: 'See my children' }).click();
  await page.waitForURL(`**${LIST}`);
});

test('the service worker keeps nothing of these pages; offline they open as the plain offline page (§9.6-9.10)', async ({ page, context }) => {
  const f = await family(['Mika']);
  const lia = request(f as unknown as Parent, { given: 'Lia', family: 'Halimbawa', born: '2024-02-14' });
  await signInFamily(page, f.email);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const pages = [LIST, `${LIST}/add`, `${LIST}/edit?id=${lia.clientId}`, `${LIST}/withdraw?id=${lia.clientId}`];
  for (const p of pages) {
    await page.goto(p);
    await expect(page.locator('main')).toContainText(p.includes('id=') ? 'Lia' : p.endsWith('add') ? 'Add a child' : 'Mika H.');
  }
  await expectNoTrace(page, ['Mika', 'Lia', 'Halimbawa']);
  await offline(context, page, true);
  for (const p of [...pages, '/staff/child-links']) {
    await page.goto(p);
    await expect(page.locator('h1')).toHaveText("You're offline");
    await expect(page.locator('body')).not.toContainText(/Mika|Lia|Halimbawa/);
  }
  await context.setOffline(false);
});
