import { fileURLToPath } from 'node:url';
import { type Browser, type Page, expect, test } from '@playwright/test';
import { createParent, ownClientIp, sql } from './account-kit';
import { type Parent, expectFocusOn, expectNoTrace, hold, loseReply, menu, offline, request, screen, signInFamily, tab, yearsAgo } from './children-kit';
import { shot, watchConsole } from './helpers';
import { type Family, family } from './join-kit';
import { createTherapist, manilaDate, setUsualHours, signInStaff } from './schedule-kit';

// AAC screening requests, option A (design/aac-requests/spec.md; PRD FR-29, J9; ADR 0052), in the browser against
// the real API and the test database: the parent's request, card and withdraw, the public page's way in, and the
// clinic's list, request, close and booking. Synthetic people only (SKILL.md §1.3). Case numbers: CLAUDE.md "API
// permission test suite" (the API tests in apps/api/test/permissions-aac.test.ts hold every case).

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/aac-requests', import.meta.url));
const DETAILS_SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/account-details-and-links', import.meta.url));
const LIST = '/portal/children';
const FORM = '/portal/aac/request';
const STAFF = '/staff/aac';
const SEND_API = /\/api\/v1\/portal\/aac-requests$/;
const coordinator = "(SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')";

test.beforeEach(async ({ context, page }) => {
  page.setDefaultTimeout(15_000);
  await ownClientIp(context);
});

const shoot = (page: Page, info: Parameters<typeof screen>[1], name: string) => screen(page, info, name, SHOTS);
const card = (page: Page, name: string) => page.locator('.mc-card', { hasText: `${name} H` });

/** A waiting request, as a parent's Send makes it (the row is written on the owner login, as the other kits do). */
function sent(f: Family, child: string, o: { note?: string; mode?: 'online' | 'face_to_face' | 'either'; daysAgo?: number } = {}): string {
  return sql(
    `INSERT INTO lfh.aac_screening_request (client_id, guardian_id, submitted_by_user_id, for_whom, age_group, communication_methods, uses_aac_tool,
                                            aac_tool_name, preferred_mode, home_languages, note, created_at)
     VALUES (:'c', :'g', :'u', 'my_child', 'child', '{pointing,pictures}', true, 'Synthetic picture board', :'m', '{fil,en}', nullif(:'n', ''),
             now() - make_interval(days => :'ago'::int))
     RETURNING id;`,
    { c: f.kids[child]!, g: f.guardianId, u: f.userId, m: o.mode ?? 'either', n: o.note ?? '', ago: String(o.daysAgo ?? 0) },
  );
}

function statusOf(requestId: string): string {
  return sql(`SELECT status || '/' || coalesce(close_reason::text, '-') FROM lfh.aac_screening_request WHERE id = :'r';`, { r: requestId });
}

function requestsOf(f: Family): number {
  return Number(sql(`SELECT count(*) FROM lfh.aac_screening_request WHERE guardian_id = :'g';`, { g: f.guardianId }));
}

/** Leaves no open request from an earlier test, so the clinic's lists start with this test's rows only. */
function closeOthers(): void {
  sql(`UPDATE lfh.aac_screening_request SET status = 'withdrawn' WHERE status IN ('submitted', 'under_review');`);
}

async function walk(page: Page, names: readonly (string | RegExp)[]): Promise<void> {
  for (const want of names) {
    let got = '';
    for (let i = 0; i < 12; i += 1) {
      got = await tab(page);
      if (typeof want === 'string' ? got.endsWith(want) || got === want : want.test(got)) break;
    }
    expect(got, `keyboard reaches "${String(want)}" with a visible ring`).not.toMatch(/^NO RING/);
    expect(typeof want === 'string' ? got.endsWith(want) : want.test(got), `keyboard reaches "${String(want)}"`).toBe(true);
  }
}

test('a parent asks from a child’s card, sees it waiting, looks at what was sent and withdraws it', async ({ page, context }, info) => {
  test.setTimeout(300_000);
  const problems = watchConsole(page);
  const f = await family(['Lia', 'Bo']);
  await signInFamily(page, f.email);
  await page.goto(LIST);
  await expect(page.locator('h1')).toBeFocused();

  // AR-01: the Ask link on every card that may get a request.
  const lia = card(page, 'Lia');
  const ask = lia.getByRole('link', { name: 'Ask for an AAC screening for Lia' });
  await expect(ask).toHaveAttribute('href', `${FORM}?child=${f.kids.Lia}`);
  await expect(lia.getByRole('link', { name: 'What is AAC?' })).toHaveAttribute('href', '/learn/what-is-aac');
  await expect(lia.getByRole('link', { name: 'Book for Lia' })).toBeVisible();
  await shoot(page, info, '01-card-ask');

  // The form: title and line, the safety box open before anything loads, the fixed child.
  const loading = await hold(page, /\/api\/v1\/portal\/aac-requests\/form$/, 'GET');
  await ask.click();
  await page.waitForURL(`**${FORM}?child=*`);
  await expect(page.getByRole('note', { name: 'Safety information' })).toContainText('call 911 or go to the nearest emergency room now');
  await expect(page.getByRole('status').filter({ hasText: 'Loading the form.' })).toBeAttached();
  await shoot(page, info, '02-form-loading');
  loading.go();
  await expect(page).toHaveTitle('AAC screening request | Love Faith Hope');
  await expect(page.locator('h1')).toHaveText('AAC screening for Lia');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.getByRole('link', { name: 'My children' }).first()).toHaveAttribute('href', LIST);
  await expect(page.locator('.aac-for')).toContainText('Screening for Lia H.');
  await expect(page.locator('.aac-contact')).toContainText(/We’ll contact you.*\+15550119876/s);
  await expect(page.getByRole('textbox').first()).toHaveAttribute('autocomplete', 'off');
  await shoot(page, info, '03-form-empty');

  // AR-30 to AR-35: errors on Send only, in order, the summary takes focus, each link goes to its question.
  const send = page.getByRole('button', { name: 'Send to the clinic' });
  await send.click();
  const summary = page.locator('.err-summary');
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('Please check 4 things');
  await expect(summary.locator('li')).toHaveText([
    'Tick at least one way Lia communicates.',
    'Choose yes or no.',
    'Choose online, face-to-face or either.',
    'Tick at least one language.',
  ]);
  await shoot(page, info, '04-form-errors');
  for (const [link, first] of [
    ['Tick at least one way Lia communicates.', 'Speaking'],
    ['Choose yes or no.', 'Yes'],
    ['Choose online, face-to-face or either.', 'Online'],
    ['Tick at least one language.', 'Filipino (Tagalog)'],
  ] as const) {
    await summary.getByRole('link', { name: link }).click();
    await expect(page.getByLabel(first, { exact: true })).toBeFocused();
    await expect(page.getByRole('group').filter({ has: page.getByLabel(first, { exact: true }) })).toHaveAttribute('aria-invalid', 'true');
  }
  expect(requestsOf(f), 'nothing was sent').toBe(0);

  // Fill it in. "Which one?" shows after Yes and hides after No. The counter counts.
  await page.getByLabel('Pointing', { exact: true }).check();
  await page.getByLabel('Pictures', { exact: true }).check();
  await page.getByLabel('Yes', { exact: true }).check();
  const which = page.getByLabel('Which one? (optional)');
  await which.fill('Synthetic picture board');
  await page.getByLabel('No', { exact: true }).check();
  await expect(which).toHaveCount(0);
  await page.getByLabel('Yes', { exact: true }).check();
  await page.getByLabel('Which one? (optional)').fill('Synthetic picture board');
  await page.getByLabel(/^Either is fine/).check();
  await page.getByLabel('Filipino (Tagalog)', { exact: true }).check();
  await page.getByLabel('English', { exact: true }).check();
  await page.getByLabel('Anything else you’d like us to know? (optional)').fill('Synthetic: mornings are best.');
  await expect(page.getByText('29 of 500 characters')).toBeVisible();
  await expect(summary).toHaveCount(1); // checked on Send only, never while typing
  await shoot(page, info, '05-form-filled');

  // Keyboard: every control in order, each with a visible ring (§13.4).
  await page.locator('h1').focus();
  await walk(page, ['Speaking', 'Sounds', 'Yes', 'Which one? (optional)', 'Either is fine', 'Filipino (Tagalog)', /Anything else/, 'Change my contact details', 'Send to the clinic']);

  // Offline: AR-45, nothing sent; back online it sends.
  await offline(context, page, true);
  await expect(page.locator('.pb-offline')).toContainText('You’re offline. What you typed is still here.');
  await shoot(page, info, '06-form-offline');
  await offline(context, page, false);

  // AR-43: the reply is lost; "Try sending again" uses the same key, and only one request exists.
  const lost = await loseReply(page, SEND_API, 'POST');
  await send.click();
  await expectFocusOn(page, 'We couldn’t tell if this was sent.');
  await shoot(page, info, '07-form-unsure');
  const held = await hold(page, SEND_API, 'POST');
  await page.getByRole('button', { name: 'Try sending again' }).click();
  const sending = page.getByRole('button', { name: 'Sending…' });
  await expect(sending).toBeFocused();
  await expect(sending).toHaveAttribute('aria-disabled', 'true');
  await shoot(page, info, '08-form-sending');
  held.go();

  // AR-41 on My children; AR-50, AR-51 on the card.
  await page.waitForURL(`**${LIST}`);
  expect(lost.keys.length).toBe(2);
  expect(lost.keys[1], 'the retry carries the same Idempotency-Key').toBe(lost.keys[0]);
  expect(requestsOf(f), 'case 12: one request').toBe(1);
  const result = page.locator('.mc-result');
  await expect(result).toContainText('Sent to the clinic.');
  await expect(result).toContainText('The clinic will read your request for Lia');
  const section = card(page, 'Lia').locator('.aac-sec');
  await expect(section.getByRole('heading', { name: 'AAC screening' })).toBeVisible();
  await expect(section).toContainText('Waiting for clinic');
  const track = section.getByRole('list', { name: 'Where this request is' });
  await expect(track.locator('li')).toHaveCount(3);
  await expect(track.locator('[aria-current="step"]')).toContainText('The clinic reads it and contacts you (this step now)');
  await expect(card(page, 'Lia').getByRole('link', { name: 'Book for Lia' })).toBeVisible();
  await expect(card(page, 'Bo').getByRole('link', { name: 'Ask for an AAC screening for Bo' })).toBeVisible();
  await shoot(page, info, '09-card-waiting');

  // AR-60 to AR-63.
  const see = section.getByRole('button', { name: 'See what you sent' });
  await see.click();
  await expect(see).toHaveAttribute('aria-expanded', 'true');
  await expect(see).toBeFocused();
  await expect(section).toContainText(/Communicates by\s*Pointing, pictures/);
  await expect(section).toContainText(/Board, app or device\s*Yes: Synthetic picture board/);
  await expect(section).toContainText(/Languages at home\s*Filipino \(Tagalog\), English/);
  await expect(section).toContainText('To change something, message us.');
  await shoot(page, info, '10-card-what-you-sent');
  await expectNoTrace(page, ['Lia', 'Synthetic picture board', 'mornings']);

  // Withdraw (AR-70 to AR-72): the confirm page, Keep, then Withdraw.
  await section.getByRole('link', { name: 'Withdraw request' }).click();
  await page.waitForURL('**/portal/aac/withdraw?id=*');
  await expect(page).toHaveTitle('Withdraw request | Love Faith Hope');
  await expect(page.locator('h1')).toHaveText('Withdraw the AAC screening request for Lia?');
  await expect(page.locator('h1')).toBeFocused();
  await shoot(page, info, '11-withdraw-confirm');
  await page.getByRole('button', { name: 'Withdraw request' }).click();
  await page.waitForURL(`**${LIST}`);
  await expect(page.locator('.mc-result')).toContainText('Request withdrawn.');
  await expect(card(page, 'Lia').getByRole('link', { name: 'Ask for an AAC screening for Lia' })).toBeVisible();
  await shoot(page, info, '12-withdrawn');
  expect(sql(`SELECT status FROM lfh.aac_screening_request WHERE guardian_id = :'g';`, { g: f.guardianId })).toBe('withdrawn');
  // The one reply the test cut off (AR-43) is the only failed load.
  expect(problems.filter((p) => !/ERR_CONNECTION_RESET/.test(p))).toEqual([]);
});

test('the chooser, a child who already has a request, an adult, AR-42 and AR-83', async ({ page }, info) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  const f = await family(['Lia', 'Bo']);
  sent(f, 'Bo');
  await signInFamily(page, f.email);

  // AR-02 on the Book page.
  await page.goto('/portal/book');
  await page.getByRole('radio', { name: /^Lia/ }).check();
  const line = page.locator('[data-line="aac"]');
  await expect(line.getByRole('link', { name: 'AAC, what it means' })).toHaveAttribute('href', '/learn/what-is-aac');
  await line.getByRole('link', { name: 'Send an AAC screening request' }).click();
  await page.waitForURL(`**${FORM}?from=book`);
  await expect(page.locator('h1')).toHaveText('AAC screening');
  // Back goes to Book a session, not to My children (AR-10).
  await page.getByRole('main').getByRole('link', { name: 'Book a session' }).first().click();
  await page.waitForURL('**/portal/book');
  await expect(page.locator('h1')).toHaveText('Book a session');
  await page.goto(`${FORM}?from=book`);
  await expect(page.locator('h1')).toHaveText('AAC screening');
  await expect(page.getByRole('group', { name: 'Who is the screening for?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send to the clinic' })).toHaveCount(0);
  await shoot(page, info, '13-chooser');

  // AR-13: Bo already has one.
  await page.getByLabel('Bo H.').check();
  await expect(page.getByRole('status').filter({ hasText: 'Bo already has an AAC screening request' })).toBeVisible();
  await expect(page.getByLabel('Bo H.')).toBeFocused();
  await shoot(page, info, '14-chooser-blocked');

  // AR-14: an adult.
  await page.getByLabel('Me, or another adult').check();
  await expect(page.getByText('For an adult, please message or call us.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Or use our request form' })).toHaveAttribute('href', '/request?service=aac');
  await shoot(page, info, '15-chooser-adult');

  // Lia: the rest shows; meanwhile Lia gets a request on another device: AR-42.
  await page.getByLabel('Lia H.').check();
  await page.getByLabel('Speaking', { exact: true }).check();
  await page.getByLabel('No', { exact: true }).check();
  await page.getByLabel('Online', { exact: true }).check();
  await page.getByLabel('English', { exact: true }).check();
  sent(f, 'Lia');
  await page.getByRole('button', { name: 'Send to the clinic' }).click();
  await expectFocusOn(page, 'Lia already has an AAC screening request.');
  await shoot(page, info, '16-already-requested');

  // AR-83: another family's child, or a request that isn't there: the same words.
  const other = await family(['Ivo']);
  await page.goto(`${FORM}?child=${other.kids.Ivo}`);
  await expect(page.getByText('We couldn’t find that.')).toBeVisible();
  await shoot(page, info, '17-not-found');
  await page.goto('/portal/aac/withdraw?id=00000000-0000-4000-8000-000000000000');
  await expect(page.getByText('We couldn’t find that.')).toBeVisible();
  expect(problems.filter((p) => !/40[49]/.test(p))).toEqual([]);
});

test('the public AAC page: with no session the button goes on to the public form, and Back returns', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/learn/what-is-aac');
  const button = page.getByRole('link', { name: 'Ask for an AAC screening' });
  await expect(button).toHaveAttribute('href', `${FORM}?from=aac-page`);
  await button.click();
  await page.waitForURL('**/request?service=aac');
  await page.goBack();
  await page.waitForURL('**/learn/what-is-aac');
  expect(problems.filter((p) => !/401/.test(p))).toEqual([]);
});

/** A second, signed-in browser for the parent, beside the clinic's. */
async function parentPage(browser: Browser, f: Family, like: Page): Promise<Page> {
  const context = await browser.newContext({ baseURL: 'http://localhost:8080', viewport: like.viewportSize() });
  await ownClientIp(context);
  const page = await context.newPage();
  await signInFamily(page, f.email);
  return page;
}

/** The next weekday at least `from` days ahead (the usual hours are Monday to Friday). */
function weekday(from: number): string {
  for (let d = from; ; d += 1) {
    const day = manilaDate(d);
    const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (dow >= 1 && dow <= 5) return day;
  }
}

test('the clinic: list, mark as contacted, close with a reason, book, and a parent who withdrew meanwhile', async ({ page, browser }, info) => {
  test.setTimeout(360_000);
  const problems = watchConsole(page);
  closeOthers();
  const f1 = await family(['Mika']);
  const f2 = await family(['Nilo']);
  const f3 = await family(['Rio']);
  const mika = sent(f1, 'Mika', { daysAgo: 3, mode: 'face_to_face', note: 'Synthetic note: mornings.' });
  const nilo = sent(f2, 'Nilo', { daysAgo: 2 });
  const rio = sent(f3, 'Rio', { daysAgo: 1 });
  const office = await createTherapist('admin', 'Clinic O. (synthetic)');
  setUsualHours(office);
  await signInStaff(page, office);

  // AR-101: the menu item with its count.
  const nav = await menu(page, info, 'Staff menu');
  const item = nav.getByRole('link', { name: /^AAC screening/ });
  await expect(item).toHaveText(/AAC screening\s*3 waiting/);
  await item.click();
  await page.waitForURL(`**${STAFF}`);
  await expect(page).toHaveTitle('AAC screening requests, staff | Love Faith Hope');
  await expect(page.locator('h1')).toBeFocused();
  const rows = page.locator('.aac-rows > li');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Mika H.');
  await expect(rows.nth(0)).toContainText('Prefers face-to-face');
  await expect(rows.nth(0)).toContainText('New');
  await expect(rows.nth(0).getByRole('link', { name: 'Open the request for Mika H.' })).toBeVisible();
  await expect(page.locator('.phead')).toContainText('Oldest first.');
  await shoot(page, info, '20-clinic-list');
  await expectNoTrace(page, ['Mika', 'Nilo', 'Rio']);

  // Screen 16: the answers, the logged phone, Mark as contacted.
  await rows.nth(0).getByRole('link', { name: 'Open the request for Mika H.' }).click();
  await page.waitForURL(`**${STAFF}/request?id=${mika}`);
  await expect(page).toHaveTitle('AAC screening request, staff | Love Faith Hope');
  await expect(page.locator('h1')).toHaveText('AAC screening for Mika H.');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.getByText('Opening this request is recorded.')).toBeVisible();
  await expect(page.locator('main')).toContainText(/Anything else\s*Synthetic note: mornings\./);
  await expect(page.getByRole('note', { name: 'If the note describes a sudden change' })).toBeVisible();
  await page.getByRole('button', { name: 'Show phone number' }).click();
  await expect(page.locator(':focus')).toHaveText('+15550119876');
  await shoot(page, info, '21-clinic-request');
  await page.getByRole('button', { name: 'Mark as contacted' }).click();
  await expect(page.locator('.phead')).toContainText('Contacted');
  await expect(page.getByText('Marked as contacted.')).toBeAttached();
  expect(statusOf(mika)).toBe('under_review/-');

  // Screen 17: book it, face-to-face as the family asked.
  await page.getByRole('link', { name: 'Book the screening' }).click();
  await page.waitForURL(`**${STAFF}/book?id=${mika}`);
  await expect(page).toHaveTitle('Book a screening, staff | Love Faith Hope');
  await expect(page.locator('h1')).toHaveText('Book Mika’s AAC screening');
  await expect(page.getByLabel('Face-to-face')).toBeChecked();
  await page.getByRole('button', { name: 'Book and email the family' }).click();
  await expect(page.locator('.err-summary')).toBeFocused();
  await expect(page.locator('.err-summary')).toContainText('Choose a day and time.');

  // The questions sit inside the card, not on its edge.
  for (const name of ['Online or face-to-face?', 'Day and time']) {
    const inset = await page.locator('.aac-book legend', { hasText: name }).evaluate((el) => {
      const l = el.getBoundingClientRect();
      const c = el.closest('.card')!.getBoundingClientRect();
      return { left: l.left - c.left, top: l.top - c.top };
    });
    expect(inset.left, `"${name}" is inside the card`).toBeGreaterThanOrEqual(16);
    expect(inset.top, `"${name}" is below the card's top edge`).toBeGreaterThanOrEqual(16);
  }

  // Each error goes when its own field is answered, and focus stays on that field.
  const summary = page.locator('.err-summary');
  await page.getByLabel('Online', { exact: true }).check();
  await page.getByRole('button', { name: 'Book and email the family' }).click();
  await expect(summary.locator('li')).toHaveCount(2);
  await expect(summary).toBeFocused();
  await shoot(page, info, '22a-clinic-book-errors');
  const consent = page.getByRole('checkbox', { name: /^I read the online-session consent to Ana/ });
  await consent.check();
  await expect(summary.locator('li')).toHaveText(['Choose a day and time.']);
  await expect(page.locator('#aac-bk-consent-err')).toHaveCount(0);
  await expect(consent).toBeFocused();
  await page.getByLabel('Face-to-face', { exact: true }).check();
  const day = weekday(9);
  await page.getByLabel('Day', { exact: true }).fill(day);
  const firstTime = page.getByRole('radio', { name: '9:00 AM', exact: true });
  await firstTime.check();
  await expect(summary).toHaveCount(0);
  await expect(page.locator('#aac-bk-err')).toHaveCount(0);
  await expect(firstTime).toBeFocused();
  await expect(page.locator('.aac-check')).toContainText(/When\s*\w{3} \d+ \w{3} \d{4}, \d+:\d\d [AP]M/);
  await shoot(page, info, '22-clinic-book');
  await page.getByRole('button', { name: 'Book and email the family' }).click();
  await page.waitForURL(`**${STAFF}`);
  await expect(page.getByRole('status').filter({ hasText: 'Screening booked for Mika H.' })).toBeVisible();
  await shoot(page, info, '23-clinic-booked');
  expect(statusOf(mika)).toBe('scheduled/-');
  await page.getByRole('link', { name: 'Booked' }).click();
  await expect(page.locator(`[data-request="${mika}"]`)).toContainText(/Screening \w{3} \d+ \w{3}, .*face-to-face/);
  await expect(page.locator('.phead')).not.toContainText('Oldest first.'); // soonest first
  await shoot(page, info, '24-clinic-booked-tab');

  // AR-170: the session panel of the screening shows what the family told us, with no contact details.
  await page.goto(`/staff/calendar?view=day&date=${day}`);
  await page.getByRole('button', { name: /AAC Screening/ }).first().click();
  const dialog = page.getByRole('dialog');
  const from = dialog.locator('.aac-from');
  await expect(from).toContainText('From the screening request');
  await expect(from).toContainText(/Communicates by\s*Pointing, pictures/);
  await expect(from).not.toContainText('+15550119876');
  await shot(page, info, '24b-therapist-session-panel', false, SHOTS);
  await page.keyboard.press('Escape');
  // The clinic renames the service: the panel still shows the answers, because it goes by the service's code.
  await page.route(/\/therapists\/[^/]+\/calendar\?/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('AAC Screening', 'Renamed service') });
  });
  await page.reload();
  await page.getByRole('button', { name: /Renamed service/ }).first().click();
  await expect(page.getByRole('dialog').locator('.aac-from')).toContainText('From the screening request');
  await page.unroute(/\/therapists\/[^/]+\/calendar\?/);
  await page.keyboard.press('Escape');

  // The parent sees it on the card (AR-53, the screening is the next session).
  const parent = await parentPage(browser, f1, page);
  await parent.goto(LIST);
  const sec = card(parent, 'Mika').locator('.aac-sec');
  await expect(sec).toContainText('Screening booked');
  await expect(sec).toContainText('It’s Mika’s next session, shown above.');
  await expect(card(parent, 'Mika').locator('.mc-next')).toContainText('AAC Screening, face-to-face');
  await screen(parent, info, '25-parent-card-booked', SHOTS);
  await parent.context().close();

  // Nilo's family said "either": nothing is preselected (AR-141), and choosing a mode clears its own error only.
  await page.goto(`${STAFF}/book?id=${nilo}`);
  await page.getByRole('button', { name: 'Book and email the family' }).click();
  await expect(summary.locator('li')).toHaveText(['Choose online or face-to-face.', 'Choose a day and time.']);
  await page.getByLabel('Face-to-face', { exact: true }).check();
  await expect(summary.locator('li')).toHaveText(['Choose a day and time.']);
  await expect(page.getByLabel('Face-to-face', { exact: true })).toBeFocused();

  // Close Nilo's, with a reason (AR-126, AR-127, AR-161).
  await page.goto(`${STAFF}/request?id=${nilo}`);
  await page.getByRole('button', { name: 'Close request' }).click();
  await expect(page.getByText('Choose a reason.')).toBeVisible();
  await expect(page.getByLabel('The family asked us to close it')).toBeFocused();
  await page.getByLabel('We couldn’t reach the family').check();
  await shoot(page, info, '26-clinic-close');
  await page.getByRole('button', { name: 'Close request' }).click();
  await page.waitForURL(`**${STAFF}`);
  await expect(page.getByRole('status').filter({ hasText: 'Request closed.' })).toContainText('Reason kept: We couldn’t reach the family.');
  expect(statusOf(nilo)).toBe('declined/not_reached');
  await page.getByRole('link', { name: 'Past' }).click();
  await expect(page.locator(`[data-request="${nilo}"]`)).toContainText('Reason: We couldn’t reach the family');
  await expect(page.locator('.phead')).not.toContainText('Oldest first.'); // newest first
  await shoot(page, info, '27-clinic-past');

  // The parent sees "Closed" and never the reason (AR-57, §5.31).
  const p2 = await parentPage(browser, f2, page);
  await p2.goto(LIST);
  const closed = card(p2, 'Nilo').locator('.aac-sec');
  await expect(closed).toContainText('This request is closed.');
  await expect(p2.locator('main')).not.toContainText(/reach the family|not_reached/);
  await screen(p2, info, '28-parent-card-closed', SHOTS);
  await p2.context().close();

  // AR-162: Rio's parent withdrew while the clinic had the page open.
  await page.goto(`${STAFF}/request?id=${rio}`);
  await expect(page.locator('h1')).toHaveText('AAC screening for Rio H.');
  sql(`UPDATE lfh.aac_screening_request SET status = 'withdrawn' WHERE id = :'r';`, { r: rio });
  await page.getByLabel('Other', { exact: true }).check();
  await page.getByRole('button', { name: 'Close request' }).click();
  await expectFocusOn(page, 'withdrew this request.');
  await shoot(page, info, '29-clinic-withdrawn-meanwhile');
  expect(statusOf(rio)).toBe('withdrawn/-');

  // AR-111: nothing waiting.
  await page.goto(STAFF);
  await expect(page.getByText('No requests waiting.')).toBeVisible();
  await shoot(page, info, '30-clinic-nothing-waiting');
  expect(problems.filter((p) => !/409/.test(p))).toEqual([]);
});

test('a therapist account has no AAC menu item and the page refuses it (§4.2)', async ({ page }, info) => {
  const therapist = await createTherapist('therapist', 'Therapist K. (synthetic)');
  await signInStaff(page, therapist);
  const nav = await menu(page, info, 'Staff menu');
  await expect(nav.getByRole('link', { name: /^AAC screening/ })).toHaveCount(0);
  await page.goto(STAFF);
  await expect(page.getByRole('heading', { name: 'You can’t do this' })).toBeVisible();
  await shoot(page, info, '31-therapist-refused');
});

test('a parent with no child yet sees only "Me, or another adult" and the way to add one (AR-15)', async ({ page }, info) => {
  const p = await createParent();
  sql(`INSERT INTO lfh.guardian (user_id, full_name, mobile_phone, created_by_user_id) VALUES (:'u', 'Ana Halimbawa', NULL, ${coordinator});`, { u: p.id });
  await signInFamily(page, p.email);
  await page.goto(FORM);
  await expect(page.getByText('To ask for a child, add the child on My children first.')).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(1);
  await shoot(page, info, '18-chooser-no-child');
});

/** The person's birthday moves so they are 18 today at the clinic. */
function turns18(f: Family, child: string): void {
  sql(`UPDATE lfh.client SET date_of_birth = :'d'::date WHERE id = :'c';`, { d: yearsAgo(18), c: f.kids[child]! });
}

test('18 or over (§5.32): no Ask link, the adult line in the chooser even with a request, AR-83 from a link, and a waiting request goes on', async ({ page }, info) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  const f = await family(['Lia', 'Bo']);
  const bo = sent(f, 'Bo'); // sent before the birthday
  turns18(f, 'Lia');
  turns18(f, 'Bo');
  await signInFamily(page, f.email);
  await page.goto(LIST);
  await expect(card(page, 'Lia').getByRole('link', { name: 'Book for Lia' })).toBeVisible();
  await expect(card(page, 'Lia').getByRole('link', { name: /Ask for an AAC screening/ })).toHaveCount(0);
  const section = card(page, 'Bo').locator('.aac-sec');
  await expect(section).toContainText('Waiting for clinic');
  await section.getByRole('button', { name: 'See what you sent' }).click();
  await expect(section).toContainText('To change something, message us.');
  await expect(section).not.toContainText('send a new one');
  await shoot(page, info, '32-card-turned-18');

  // The chooser: AR-14 for both, never AR-13's "already has a request" for Bo.
  await page.goto(`${FORM}?from=book`);
  for (const who of ['Bo H.', 'Lia H.']) {
    await page.getByLabel(who).check();
    await expect(page.getByText('For an adult, please message or call us.')).toBeVisible();
    await expect(page.getByText('already has an AAC screening request')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send to the clinic' })).toHaveCount(0);
    await expect(page.getByLabel(who)).toBeFocused();
  }
  await shoot(page, info, '33-chooser-18-or-over');

  // A link with the person's ID: AR-83, the same as a child who isn't there.
  await page.goto(`${FORM}?child=${f.kids.Lia}`);
  await expect(page.getByText('We couldn’t find that.')).toBeVisible();
  await expect(page.locator('h1')).toHaveText('AAC screening');
  await shoot(page, info, '34-form-18-or-over');

  // Withdraw still works, without "You can ask again later." (AR-70), and no Ask link comes back.
  await page.goto(`/portal/aac/withdraw?id=${bo}`);
  await expect(page.locator('h1')).toHaveText('Withdraw the AAC screening request for Bo?');
  await expect(page.getByText('The clinic won’t look at it any more.')).toBeVisible();
  await expect(page.getByText('You can ask again later.')).toHaveCount(0);
  await shoot(page, info, '35-withdraw-turned-18');
  await page.getByRole('button', { name: 'Withdraw request' }).click();
  await page.waitForURL(`**${LIST}`);
  await expect(page.getByRole('link', { name: /Ask for an AAC screening/ })).toHaveCount(0);
  expect(statusOf(bo)).toBe('withdrawn/-');
  expect(problems).toEqual([]);
});

const NOT_LINKED = 'Child not linked yet. Check the child link first.';
const CANT_SEE = 'The parent can’t see this request now, so it can’t be booked from here. Please close it.';

test('the clinic: a child still to be linked (AR-106, AR-125), a parent who no longer sees the child (AR-107), and a service switched off (AR-155)', async ({ page }, info) => {
  test.setTimeout(360_000);
  const problems = watchConsole(page);
  closeOthers();
  const linked = await family(['Ivy']);
  const ivy = sent(linked, 'Ivy', { daysAgo: 3 });
  const fb = await family([]);
  const tala = request({ ...fb, family: 'Halimbawa' } as Parent, { given: 'Tala', born: yearsAgo(6) });
  const waits = sent({ ...fb, kids: { Tala: tala.clientId } }, 'Tala', { daysAgo: 2 });
  const fc = await family(['Uno']);
  const gone = sent(fc, 'Uno', { daysAgo: 1 });
  // Since migration 0040 an ended link withdraws the person's waiting requests (ADR 0055 Decision 14), so case C is now
  // only a request left waiting by a link that ended before that migration. That older state is made here by ending the
  // link with the 0040 trigger switched off for this one statement (test data only, on the owner login).
  sql(
    `BEGIN;
     ALTER TABLE lfh.guardian_client_link DISABLE TRIGGER link_end_effects;
     UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = ${coordinator}, revoked_at = now(), revoke_reason = 'other' WHERE client_id = :'c';
     ALTER TABLE lfh.guardian_client_link ENABLE TRIGGER link_end_effects;
     COMMIT;`,
    { c: fc.kids.Uno! },
  );
  expect(sql(`SELECT status FROM lfh.aac_screening_request WHERE id = :'r';`, { r: gone })).toBe('submitted');
  const office = await createTherapist('admin', 'Clinic P. (synthetic)');
  setUsualHours(office);
  await signInStaff(page, office);

  // The list: exactly one case per row (spec 9.1).
  await page.goto(STAFF);
  const rowOf = (id: string) => page.locator(`[data-request="${id}"]`);
  await expect(rowOf(ivy)).not.toContainText(/not linked yet|can’t see this request/);
  await expect(rowOf(waits)).toContainText(NOT_LINKED);
  await expect(rowOf(waits)).not.toContainText('can’t see this request');
  await expect(rowOf(gone)).toContainText(CANT_SEE);
  await expect(rowOf(gone)).not.toContainText(NOT_LINKED);
  await shoot(page, info, '36-clinic-list-link-cases');

  // Case B: AR-125, no Book button, the email line stays.
  const main = page.getByRole('main');
  await page.goto(`${STAFF}/request?id=${waits}`);
  await expect(main).toContainText('Tala isn’t linked yet. Confirm the child link first, then book.');
  await expect(page.getByRole('link', { name: 'Open the child link' })).toHaveAttribute('href', `/staff/child-links?request=${tala.requestId}`);
  await expect(page.getByRole('link', { name: 'Book the screening' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mark as contacted' })).toBeVisible();
  await expect(main).toContainText('We email Ana to sign in for an update.');
  await shoot(page, info, '37-clinic-request-not-linked');
  // AR-154, case B, on the booking page.
  await page.goto(`${STAFF}/book?id=${waits}`);
  await expect(page.locator('h1')).toHaveText('Book Tala’s AAC screening');
  await expect(page.locator('h1')).toBeFocused();
  await expect(main).toContainText('Tala isn’t linked yet. Confirm the child link first, then book.');
  await expect(page.getByRole('button', { name: 'Book and email the family' })).toHaveCount(0);
  await expect(page.getByText('already has an answer')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Tala H.’s request' })).toHaveAttribute('href', `${STAFF}/request?id=${waits}`);
  await shoot(page, info, '38-clinic-book-not-linked');

  // Case C: AR-107 and AR-126a; no button that can't work, and no line says the family gets an email.
  await page.goto(`${STAFF}/request?id=${gone}`);
  await expect(main).toContainText(CANT_SEE);
  await expect(main).toContainText('If the parent is now linked to another record for this child, book the screening for that record.');
  await expect(page.getByRole('link', { name: /Book the screening|Open the child link/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mark as contacted' })).toBeVisible();
  await expect(main).toContainText('Ana can’t see this request, so we don’t email them. The reason stays with the clinic.');
  await expect(main).not.toContainText('We email');
  await shoot(page, info, '39-clinic-request-parent-cant-see');
  await page.goto(`${STAFF}/book?id=${gone}`);
  await expect(main).toContainText(CANT_SEE);
  await expect(page.getByRole('link', { name: 'Open the child link' })).toHaveCount(0);
  await shoot(page, info, '40-clinic-book-parent-cant-see');

  // AR-161a after closing case C; AR-161 after closing case B.
  for (const [id, want, not, name] of [
    [gone, 'Reason kept: Other. Ana can’t see this request, so we don’t email them.', 'We’ll email', '41-clinic-closed-no-email'],
    [waits, 'We’ll email Ana to sign in for an update. The email doesn’t name Tala or give the reason.', 'don’t email them', '42-clinic-closed-email'],
  ] as const) {
    await page.goto(`${STAFF}/request?id=${id}`);
    await page.getByLabel('Other', { exact: true }).check();
    await page.getByRole('button', { name: 'Close request' }).click();
    await page.waitForURL(`**${STAFF}`);
    const result = page.getByRole('status').filter({ hasText: 'Request closed.' });
    await expect(result).toContainText(want);
    await expect(result).not.toContainText(not);
    expect(Number(sql(`SELECT count(*) FROM lfh.notification WHERE screening_request_id = :'r' AND kind = 'screening_update' AND channel = 'email';`, { r: id }))).toBe(id === gone ? 0 : 1);
    await shoot(page, info, name);
  }

  // AR-155: linked, but the clinic switched the service off.
  sql("UPDATE lfh.booking_type SET is_active = false WHERE code = 'aac_screening';");
  try {
    await page.goto(`${STAFF}/book?id=${ivy}`);
    await expect(main).toContainText('The AAC Screening service is switched off, so this can’t be booked now.');
    await expect(page.getByText('already has an answer')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Ivy H.’s request' })).toBeVisible();
    await shoot(page, info, '43-clinic-book-service-off');
  } finally {
    sql("UPDATE lfh.booking_type SET is_active = true WHERE code = 'aac_screening';");
  }

  // The link ends while the booking page is open: nothing is booked. Since migration 0040 the end withdraws the waiting
  // request at once (ADR 0055 Decision 14), so the press finds it withdrawn rather than case C, and the words say the
  // link ended: the parent did not withdraw it (Guardian run 1, finding 6). AR-162 above is the parent's own withdrawal.
  await page.goto(`${STAFF}/book?id=${ivy}`);
  await page.getByLabel('Face-to-face', { exact: true }).check();
  await page.getByLabel('Day', { exact: true }).fill(weekday(16));
  await page.getByRole('radio', { name: '9:00 AM', exact: true }).check();
  sql(`UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = ${coordinator}, revoked_at = now(), revoke_reason = 'other' WHERE client_id = :'c';`, {
    c: linked.kids.Ivy!,
  });
  await page.getByRole('button', { name: 'Book and email the family' }).click();
  await expectFocusOn(page, /Withdrawn when .+’s link ended\./);
  await expect(main).not.toContainText('withdrew this request');
  await expect(main).toContainText('Nothing was booked or closed');
  await screen(page, info, 'b-staff-16-aac-withdrawn-link-ended', DETAILS_SHOTS);
  expect(statusOf(ivy)).toBe('withdrawn/-');
  expect(problems.filter((p) => !/409/.test(p))).toEqual([]);
});

/** Books the request's screening face-to-face, as the clinic's Book does. Returns the seat and the appointment. */
async function bookedScreening(f: Family, child: string, requestId: string, date: string): Promise<{ seatId: string; appointmentId: string }> {
  const t = await createTherapist('therapist', 'Therapist L. (synthetic)');
  const out = sql(
    `WITH r AS (INSERT INTO lfh.room (name) VALUES ('Z room ' || gen_random_uuid()) RETURNING id)
     INSERT INTO lfh.booking_type_room (booking_type_id, room_id) SELECT b.id, r.id FROM r, lfh.booking_type b WHERE b.code = 'aac_screening' RETURNING room_id;`,
  );
  const ids = sql(
    `WITH a AS (INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
                SELECT b.id, :'t', 'face_to_face', :'room', tstzrange(:'s'::timestamptz, :'s'::timestamptz + interval '60 minutes'), ${coordinator}
                FROM lfh.booking_type b WHERE b.code = 'aac_screening' RETURNING id),
          p AS (INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id)
                SELECT a.id, :'c', :'g', ${coordinator} FROM a RETURNING id, appointment_id)
     SELECT id || ' ' || appointment_id FROM p;`,
    { t: t.therapistId, room: out.split('\n').pop()!, s: `${date}T10:00:00+08:00`, c: f.kids[child]!, g: f.guardianId },
  );
  const [seatId, appointmentId] = ids.split(' ');
  sql(`UPDATE lfh.aac_screening_request SET status = 'scheduled', screening_appointment_id = :'a' WHERE id = :'r';`, { a: appointmentId!, r: requestId });
  return { seatId: seatId!, appointmentId: appointmentId! };
}

/** A 1 x 1 synthetic PNG. */
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** A payment screenshot on the seat, then the clinic's answer. The database sets its source from the uploader's role. */
function proof(seatId: string, by: string, answer?: 'approved' | 'unclear' | 'amount_mismatch'): void {
  const id = sql(
    `WITH p AS (INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method, reference_no) VALUES (:'s', :'u', 'bank_transfer', 'SYNAAC4471') RETURNING id),
          i AS (INSERT INTO lfh.payment_proof (payment_id, content_type, image) SELECT p.id, 'image/png', decode(:'img', 'base64') FROM p RETURNING payment_id)
     SELECT payment_id FROM i;`,
    { s: seatId, u: by, img: PIXEL },
  );
  if (!answer) return;
  sql(
    `UPDATE lfh.payment SET status = CASE WHEN :'a' = 'approved' THEN 'approved' ELSE 'rejected' END::lfh.payment_status,
            reject_reason = CASE WHEN :'a' <> 'approved' THEN nullif(:'a', 'approved')::lfh.payment_reject_reason END, reviewed_by_user_id = ${coordinator}, reviewed_at = now()
     WHERE id = :'p';`,
    { p: id, a: answer },
  );
  if (answer === 'approved') sql(`UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = :'s' AND status <> 'confirmed';`, { s: seatId });
}

test('a screening that needs payment: the card follows the proof and never asks to pay twice (AR-55 to AR-55e)', async ({ page }, info) => {
  test.setTimeout(360_000);
  const problems = watchConsole(page);
  const staff = sql(`SELECT ${coordinator};`);
  const ASK = 'please pay by GCash or bank transfer';
  // For each child: what is on the seat, then the chip, the text, the upload button, and whether the card asks to pay.
  const states: { kid: string; make: (seat: string, own: string) => void; chip: string; text: string; button: boolean; ask: boolean; shot: string }[] = [
    { kid: 'Abby', make: () => {}, chip: 'Waiting for payment', text: 'To confirm this screening, please pay by GCash or bank transfer, then upload a screenshot of your payment.', button: true, ask: true, shot: '44-pay-none' },
    { kid: 'Bea', make: (s, own) => proof(s, own), chip: 'Checking your proof', text: 'We received your proof and the clinic is checking it. You don’t need to send it again.', button: false, ask: false, shot: '45-pay-checking-own' },
    { kid: 'Cai', make: (s) => proof(s, staff), chip: 'Checking your payment', text: 'You sent it to us by Messenger or email, and we added it to Cai’s booking.', button: false, ask: false, shot: '46-pay-checking-clinic' },
    { kid: 'Dan', make: (s, own) => proof(s, own, 'approved'), chip: 'Screening booked', text: 'Payment approved. Your booking is confirmed.', button: false, ask: false, shot: '47-pay-approved-own' },
    { kid: 'Eli', make: (s) => proof(s, staff, 'approved'), chip: 'Screening booked', text: 'The clinic checked your payment. Your booking is confirmed.', button: false, ask: false, shot: '48-pay-approved-clinic' },
    { kid: 'Fay', make: (s, own) => proof(s, own, 'unclear'), chip: 'Waiting for payment', text: 'New screenshot needed', button: true, ask: false, shot: '49-pay-not-accepted' },
    { kid: 'Gio', make: (s, own) => proof(s, own, 'amount_mismatch'), chip: 'Waiting for payment', text: 'Please message us about your payment', button: false, ask: false, shot: '50-pay-amount' },
    { kid: 'Hal', make: (s) => proof(s, staff, 'unclear'), chip: 'Waiting for payment', text: 'To confirm this screening, please pay by GCash or bank transfer', button: true, ask: true, shot: '51-pay-clinic-not-accepted' },
    { kid: 'Ika', make: (s, own) => ['unclear', 'unclear', 'unclear'].forEach((a) => proof(s, own, a as 'unclear')), chip: 'Waiting for payment', text: 'This booking has 3 screenshots. That’s the most we can take for one booking, so the upload button is gone.', button: false, ask: false, shot: '52-pay-limit' },
  ];
  const f = await family(states.map((s) => s.kid));
  const date = weekday(20);
  const appointmentOf: Record<string, string> = {};
  sql("UPDATE lfh.booking_type SET requires_payment = true WHERE code = 'aac_screening';");
  try {
    for (const s of states) {
      const b = await bookedScreening(f, s.kid, sent(f, s.kid), date);
      appointmentOf[s.kid] = b.appointmentId;
      s.make(b.seatId, f.userId);
    }
    await signInFamily(page, f.email);
    await page.goto(LIST);
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: size.width, height: 8000 }); // the sticky header stays off the card pictures
    for (const s of states) {
      const c = card(page, s.kid);
      const sec = c.locator('.aac-sec');
      await expect(sec.locator('.chip-status'), s.kid).toHaveText(s.chip);
      await expect(sec, s.kid).toContainText(s.text);
      const button = sec.getByRole('link', { name: 'Upload payment proof' });
      await expect(button, s.kid).toHaveCount(s.button ? 1 : 0);
      if (s.button) await expect(button).toHaveAttribute('href', `/portal/appointment?id=${appointmentOf[s.kid]}`);
      if (!s.ask) await expect(sec, s.kid).not.toContainText(ASK);
      await expect(sec.getByRole('link', { name: 'Message us on Messenger' }), s.kid).toHaveCount(s.kid === 'Ika' ? 1 : 0);
      await expect(sec, `${s.kid}: never the method or the reference number`).not.toContainText(/SYNAAC4471|unclear|mismatch/);
      await c.screenshot({ path: `${SHOTS}/${s.shot}-${info.project.name}.png`, animations: 'disabled' });
    }
    await page.setViewportSize(size);
    await screen(page, info, '53-pay-all-states', SHOTS);

    // The button opens the appointment page with the upload form.
    await card(page, 'Abby').getByRole('link', { name: 'Upload payment proof' }).click();
    await page.waitForURL(`**/portal/appointment?id=${appointmentOf.Abby}`);
    await expect(page.locator('#upload')).toBeVisible();

    // Parent B, with a screening of their own that waits for payment, sees nothing of Parent A's proofs (case 15).
    const g = await family(['Jo']);
    await bookedScreening(g, 'Jo', sent(g, 'Jo'), date);
    const pb = await parentPage(page.context().browser()!, g, page);
    await pb.goto(LIST);
    await expect(card(pb, 'Jo').locator('.aac-sec .chip-status')).toHaveText('Waiting for payment');
    await expect(pb.getByRole('main')).not.toContainText(/Checking your|screenshots|approved/);
    await pb.context().close();
  } finally {
    sql("UPDATE lfh.booking_type SET requires_payment = false WHERE code = 'aac_screening';");
  }
  expect(problems).toEqual([]);
});
