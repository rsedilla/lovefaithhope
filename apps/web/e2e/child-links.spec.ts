import { randomUUID } from 'node:crypto';
import { type Browser, type Page, expect, test } from '@playwright/test';
import { createStaff, ownClientIp, sql } from './account-kit';
import {
  type Parent,
  emptyLists,
  endLink,
  expectFocusOn,
  expectNoTrace,
  heldFamily,
  hold,
  linkChild,
  loseReply,
  menu,
  parent,
  request,
  requestRow,
  screen,
  signInFamily,
  surname,
  tab,
  yearsAgo,
} from './children-kit';
import { watchConsole } from './helpers';
import { signInStaff } from './schedule-kit';

// The clinic's child link requests, screens 21 to 23 (design/staff-dashboard/child-links-spec.md; PRD FR-35; SKILL.md
// §3.22, §3.23, §4.23; ADR 0051), in the browser against the real API, and what the parent sees after each answer.

const PAGE = '/staff/child-links';
const LINKS_API = /\/api\/v1\/staff\/child-links(\?|\/|$)/;

test.beforeEach(async ({ context, page }) => {
  page.setDefaultTimeout(15_000); // a missing control fails its own step, not the whole test's time
  await ownClientIp(context);
});

/** A second, signed-in browser for the parent, beside the clinic's. */
async function parentPage(browser: Browser, p: Parent, like: Page): Promise<Page> {
  const context = await browser.newContext({ baseURL: 'http://localhost:8080', viewport: like.viewportSize() });
  await ownClientIp(context);
  const page = await context.newPage();
  await signInFamily(page, p.email);
  return page;
}

const row = (page: Page, requestId: string) => page.locator(`[data-request="${requestId}"]`);
const openRequest = (page: Page, requestId: string) => page.goto(`${PAGE}?request=${requestId}`);

test('the whole path: list, compare, check, link; confirm; not approved; what the parent sees after each', async ({ page, browser }, info) => {
  test.setTimeout(300_000);
  const problems = watchConsole(page);
  emptyLists();
  const p = await parent('Nena');
  const fam = surname();
  const held = heldFamily({ given: 'Iko', family: fam, nickname: 'Koko', born: '2023-05-03' }, `Rosa ${fam}`);
  const iko = request(p, { given: 'Iko', family: fam.toUpperCase(), born: '2023-05-03' }, { relationship: 'grandparent', daysAgo: 80 });
  const bianca = request(p, { given: 'Bianca', born: '2021-08-14' }, { relationship: 'father', daysAgo: 2 });
  const migo = request(p, { given: 'Migo', born: '2022-02-09' }, { relationship: 'other_relative', daysAgo: 1 });
  const staff = await createStaff('coordinator');
  await signInStaff(page, staff);

  // The menu item and its count, then screen 21: oldest first, the match marked, CL-14 from day 75.
  const nav = await menu(page, info, 'Staff menu');
  const item = nav.getByRole('link', { name: /^Child links/ });
  await expect(item).toHaveText(/Child links\s*3 waiting/);
  await item.click();
  await page.waitForURL(`**${PAGE}`);
  await expect(page).toHaveTitle('Child link requests, staff | Love Faith Hope');
  await expect(page.locator('h1')).toHaveText('Child link requests');
  await expect(page.locator('h1')).toBeFocused();
  const rows = page.locator('.cl-rows > li');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Nena H., grandparent');
  await expect(rows.nth(0)).toContainText('Iko H., born 3 May 2023');
  await expect(rows.nth(0)).toContainText('Possible match');
  await expect(rows.nth(0)).toContainText(/Answer by \w{3} \d+ \w{3} \d{4}\. After that the request is deleted\./);
  await expect(rows.nth(1)).not.toContainText(/Possible match|Answer by/);
  await screen(page, info, '40-clinic-21-waiting');
  await expectNoTrace(page, ['Iko', 'Nena', fam]);

  // Screen 23.
  await page.getByRole('link', { name: 'Check Nena’s request for Iko' }).click();
  await expect(page.locator('h1')).toHaveText('Nena H. asks to link Iko H.');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page).toHaveTitle('Child link requests, staff | Love Faith Hope');
  await expect(page.locator('main')).toContainText('Iko may already be in your records');
  await expect(page.locator('main')).toContainText('Nena hasn’t been told that you have a record.');
  const table = page.getByRole('table', { name: '1. Compare' });
  await expect(table.getByRole('columnheader')).toHaveText(['Detail', 'Nena sent', 'Your record']);
  await expect(table.getByRole('row', { name: /^Full name/ })).toContainText('Same');
  await expect(table.getByRole('row', { name: /^Nickname/ })).toContainText(/Different\s*None\s*Koko/);
  await expect(table.getByRole('row', { name: /^Birth date/ })).toContainText(/Same\s*3 May 2023\s*3 May 2023/);
  await expect(table.getByRole('row', { name: /^Family/ })).toContainText(`Nena ${p.family}, grandparentRosa ${fam}, mother`);
  await expect(page.locator('main')).toContainText(`${p.email}, email checked`);
  await expect(page.locator('main')).toContainText(/Nena’s earlier links to Iko\s*None/);
  await expect(page.locator('main')).toContainText(/Sessions in your record\s*0 done\./);
  const tick = page.getByRole('checkbox', { name: `I checked who Nena ${p.family} is, and that Nena is Iko’s grandparent.` });
  await expect(tick).not.toBeChecked();
  await screen(page, info, '41-clinic-23-possible-match');

  // CL-46: the number on the record, shown on the press and logged.
  await page.getByRole('button', { name: 'Show Rosa’s number' }).click();
  await expectFocusOn(page, `Rosa ${fam}: +15550100042`);
  await screen(page, info, '42-clinic-23-number-shown');

  // CL-62: no tick, no link.
  const link = page.getByRole('button', { name: 'Link Iko to Nena’s account' });
  await link.click();
  await expect(tick).toBeFocused();
  await expect(tick).toHaveAccessibleDescription('Tick the box once you have checked. If you haven’t, leave the request waiting.');
  await screen(page, info, '43-clinic-23-box-not-ticked');
  expect(requestRow(iko.requestId)).toBe('pending/-/0');

  await tick.check();
  await expect(tick).not.toHaveAttribute('aria-invalid', 'true');
  const slow = await hold(page, LINKS_API, 'POST');
  await link.click();
  const linking = page.getByRole('button', { name: 'Linking…' });
  await expect(linking).toBeFocused();
  await expect(linking).toHaveAttribute('aria-disabled', 'true');
  await screen(page, info, '44-clinic-23-linking');
  await linking.click({ force: true });
  expect(slow.count()).toBe(1);
  slow.go();
  const result = page.locator('.mc-result [role=status]');
  await expect(result).toBeFocused();
  await expect(result).toContainText('Iko is linked to Nena’s account');
  await expect(result).toContainText('Nena can now see Iko’s sessions and book. We’ll email Nena. Nena’s own entry for Iko is closed.');
  await expect(row(page, iko.requestId)).toHaveCount(0);
  if (info.project.name === 'laptop') await expect(page.locator('.s-side').getByRole('link', { name: /^Child links/ })).toHaveText(/2 waiting/);
  await screen(page, info, '45-clinic-21-just-linked');
  await page.unrouteAll({ behavior: 'wait' });
  expect(requestRow(iko.requestId)).toBe('duplicate/-/1');

  // The parent: an ordinary linked card with the record's name; the waiting one is gone, and nothing says why.
  const family = await parentPage(browser, p, page);
  await family.goto('/portal/children');
  await expect(family.locator('.mc-card h2')).toHaveText(['Koko H.', 'Bianca H.', 'Migo H.']);
  await expect(family.locator(`[data-child="${held.clientId}"]`)).toContainText('Linked');
  await expect(family.locator('main')).not.toContainText(/Not approved|duplicate|record/);

  // Screen 22: no match, confirm.
  await page.getByRole('link', { name: 'Check Nena’s request for Bianca' }).click();
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.getByRole('heading', { name: 'What Nena sent' })).toBeVisible();
  await expect(page.locator('main')).toContainText('No record has this name and birth date. Opening this request is recorded.');
  await expect(page.locator('main')).toContainText(/Nena is the child’s…\s*Father/);
  await screen(page, info, '46-clinic-22-no-match');
  await page.getByRole('button', { name: 'Confirm Bianca' }).click();
  await expect(result).toBeFocused();
  await expect(result).toContainText('Bianca is linked to Nena’s account');
  await expect(result).not.toContainText('entry');
  await screen(page, info, '47-clinic-21-just-confirmed');
  await family.reload();
  await expect(family.locator('.mc-card', { hasText: 'Bianca H.' })).toContainText('Linked');

  // Not approved: a reason is needed (CL-30), then CL-13 and the second tab.
  await page.getByRole('link', { name: 'Check Nena’s request for Migo' }).click();
  await page.getByRole('button', { name: 'Don’t approve' }).click();
  await expect(page.getByRole('radio', { name: 'Entered by mistake' })).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Entered by mistake' })).toHaveAccessibleDescription('Choose a reason.');
  await screen(page, info, '48-clinic-22-no-reason');
  await page.getByRole('radio', { name: 'The family asked us to' }).check();
  await page.getByRole('button', { name: 'Don’t approve' }).click();
  await expect(result).toBeFocused();
  await expect(result).toContainText('Not approved');
  await expect(result).toContainText('We’ll email Nena to sign in for an update. The email doesn’t name Migo or say what you decided.');
  await expect(page.getByText('No requests waiting')).toBeVisible();
  await screen(page, info, '49-clinic-21-just-not-approved');
  await page.getByRole('link', { name: 'Not approved' }).click();
  await expect(page.getByRole('link', { name: 'Not approved' })).toHaveAttribute('aria-current', 'page');
  await expect(result).toHaveCount(0);
  await expect(row(page, migo.requestId)).toContainText(/Nena H., other relative\s*Migo H., born 9 February 2022\s*Answered \w{3} .* Reason: The family asked us to/);
  await expect(row(page, migo.requestId).getByRole('link')).toHaveCount(0);
  await screen(page, info, '50-clinic-21-not-approved');

  await family.reload();
  const card = family.locator('.mc-card', { hasText: 'Migo' });
  await expect(card).toContainText('Not approved');
  await expect(family.locator('main')).not.toContainText('asked us');
  await expectNoTrace(page, ['Migo', 'Bianca', 'Nena', fam]);
  await family.context().close();
  expect(bianca.requestId && problems).toEqual([]);
});

test('find the record under another spelling, and link it', async ({ page }, info) => {
  const p = await parent('Joel');
  const fam = surname();
  const held = heldFamily({ given: 'Bianka', family: fam, born: '2021-08-14' }, `Dado ${fam}`, null);
  const r = request(p, { given: 'Bianca', family: fam, born: '2021-08-14' }, { relationship: 'other' });
  await signInStaff(page, await createStaff('admin'));
  await openRequest(page, r.requestId);
  const search = page.getByLabel('Name in your records');

  // CL-26, also for a name too short to look for.
  const find = page.getByRole('button', { name: 'Find the record' });
  await find.click();
  await expect(page.getByText('No record has that name. Try the family name only.')).toBeVisible();
  await search.fill('Zzyzx Nobody');
  await find.click();
  await expect(page.getByText('No record has that name. Try the family name only.')).toBeVisible();
  await screen(page, info, '51-clinic-22-no-record-found');

  await page.route(/\/records\?/, (route) => route.abort());
  await search.fill(fam);
  await find.click();
  await expectFocusOn(page, 'The list didn’t load');
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(`Bianka ${fam}, born 14 August 2021`)).toBeVisible();
  await expect(page.locator('.cl-found li'), 'never the parent’s own entry').toHaveCount(1);
  await screen(page, info, '52-clinic-22-record-found');
  expect(page.url(), 'the searched name is not in the address').not.toContain(fam);

  // Screen 23 for that record. "Someone else" has its own sentence; a record without a number says so.
  await page.getByRole('link', { name: `Compare Bianka ${fam}` }).click();
  await expect(page.getByRole('row', { name: /^Full name/ })).toContainText('Different');
  await page.getByRole('button', { name: 'Show Dado’s number' }).click();
  await expectFocusOn(page, `Dado ${fam}: None`);
  const tick = page.getByRole('checkbox', { name: `I checked who Joel ${p.family} is, and that Joel may act for Bianca.` });
  await screen(page, info, '53-clinic-23-someone-else');

  // Back to the request in the browser, then in again: the box is never ticked in advance.
  await tick.check();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'What Joel sent' })).toBeVisible();
  await page.goForward();
  await expect(tick).not.toBeChecked();
  await tick.check();
  await page.getByRole('button', { name: 'Link Bianca to Joel’s account' }).click();
  await expect(page.locator('.mc-result')).toContainText('Bianca is linked to Joel’s account');
  expect(sql(`SELECT relationship::text || '/' || (identity_checked_at IS NOT NULL) FROM lfh.guardian_client_link WHERE client_id = :'c' AND guardian_id = :'g';`, { c: held.clientId, g: p.guardianId })).toBe('other/true');
});

test('a different child, one record after the other, then confirmed as new', async ({ page }, info) => {
  const p = await parent('Nena');
  const fam = surname();
  heldFamily({ given: 'Iko', family: fam, born: '2023-05-03' }, `Rosa ${fam}`);
  heldFamily({ given: 'iko', family: fam, born: '2023-05-03' }, `Dado ${fam}`);
  const r = request(p, { given: 'Iko', family: fam, born: '2023-05-03' });
  await signInStaff(page, await createStaff('coordinator'));
  await openRequest(page, r.requestId);

  // CL-42: nothing is compared until a record is chosen; choosing moves no focus.
  await expect(page.locator('main')).toContainText('Iko may already be in your records, more than once');
  await expect(page.getByText('Choose a record to see it next to what Nena sent.')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await screen(page, info, '54-clinic-23-two-records');
  const rosa = page.getByRole('radio', { name: new RegExp(`Parent: Rosa ${fam}`) });
  await rosa.check();
  await expect(rosa).toBeChecked();
  await expect(page.getByRole('table')).toContainText(`Rosa ${fam}, mother`);

  // CL-53: that one is another child; the other record still needs its look.
  const others = page.locator('summary', { hasText: 'Don’t link: other answers' });
  await expect(page.getByRole('button', { name: 'Check as a new child' })).toBeHidden();
  await others.click();
  await screen(page, info, '55-clinic-23-other-answers');
  await page.getByRole('button', { name: 'Check as a new child' }).click();
  await expectFocusOn(page, 'Iko may already be in your records');
  await expect(page.getByRole('table')).toContainText(`Dado ${fam}, mother`);
  await expect(page.getByRole('radio', { name: /Parent:/ })).toHaveCount(0);
  await others.click();
  await page.getByRole('button', { name: 'Check as a new child' }).click();

  // CL-23 on screen 22.
  await expect(page.getByText('You said this is a different child from the one in your records. Opening this request is recorded.')).toBeVisible();
  await expect(page.locator('h1')).toBeFocused();
  await screen(page, info, '56-clinic-22-different-child');
  await page.getByRole('button', { name: 'Confirm Iko' }).click();
  await expect(page.locator('.mc-result')).toContainText('Iko is linked to Nena’s account');
  expect(requestRow(r.requestId)).toBe('confirmed/-/1');
});

test('an earlier link that was ended, and a parent already linked to the record', async ({ page }, info) => {
  const p = await parent('Nena');
  const fam = surname();
  const held = heldFamily({ given: 'Iko', family: fam, born: '2023-05-03' }, `Rosa ${fam}`);
  endLink(linkChild(p.guardianId, held.clientId, 'grandparent'), 'custody_change');
  const r = request(p, { given: 'Iko', family: fam, born: '2023-05-03' }, { relationship: 'grandparent' });
  await signInStaff(page, await createStaff('coordinator'));
  await openRequest(page, r.requestId);
  await expect(page.locator('main')).toContainText('Nena’s link to Iko was ended before');
  await expect(page.locator('main')).toContainText(/\w{3} \d+ \w{3} \d{4}\. Reason: Custody change\./);
  await expect(page.locator('main')).toContainText(/Nena’s earlier links to Iko\s*Ended \w{3}/);
  await expect(page.locator('main')).toContainText('Don’t link again unless you are sure this has changed.');
  await screen(page, info, '57-clinic-23-earlier-link-ended');

  // Linked meanwhile (another request, another tab): refused, and said so.
  linkChild(p.guardianId, held.clientId, 'grandparent');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Link Iko to Nena’s account' }).click();
  await expectFocusOn(page, 'This parent is already linked to that child.');
  await screen(page, info, '58-clinic-23-already-linked');
  expect(requestRow(r.requestId)).toBe('pending/-/1');
});

test('the parent changes or withdraws while the clinic looks; an answer to old details is never applied', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const p = await parent('Nena');
  const fam = surname();
  heldFamily({ given: 'Iko', family: fam, born: '2023-05-03' }, `Rosa ${fam}`);
  const iko = request(p, { given: 'Iko', family: fam, born: '2023-05-03' });
  const ana = request(p, { given: 'Ana', family: fam, born: '2022-05-03' });
  const family = await parentPage(browser, p, page);
  const edit = async (clientId: string, change: (f: Page) => Promise<void>) => {
    await family.goto(`/portal/children/edit?id=${clientId}`);
    await change(family);
    await family.getByRole('button', { name: 'Save changes' }).click();
    await expect(family.locator('.mc-result')).toContainText('Changes saved');
  };
  await signInStaff(page, await createStaff('coordinator'));

  // CL-66 on screen 23: the new details, an alert, and the tick is gone.
  await openRequest(page, iko.requestId);
  await page.getByRole('checkbox').check();
  await edit(iko.clientId, (f) => f.getByLabel('Nickname (optional)').fill('Koko'));
  await page.getByRole('button', { name: 'Link Iko to Nena’s account' }).click();
  await expectFocusOn(page, 'Nena changed the details');
  await expect(page.getByText('We’re showing the new ones. Compare them again, then tick the check again.')).toBeVisible();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await expect(page.getByRole('row', { name: /^Nickname/ })).toContainText('Koko');
  expect(requestRow(iko.requestId)).toBe('pending/-/0');
  await screen(page, info, '59-clinic-23-parent-changed-details');

  // ... and on screen 22. Not approving is for one version too.
  await openRequest(page, ana.requestId);
  await page.getByRole('radio', { name: 'Other', exact: true }).check();
  await edit(ana.clientId, (f) => f.getByLabel('Child’s given name').fill('Anna'));
  await page.getByRole('button', { name: 'Don’t approve' }).click();
  await expectFocusOn(page, 'Nena changed the details');
  await expect(page.getByText('We’re showing the new ones. Check them again.')).toBeVisible();
  await expect(page.locator('h1')).toContainText('Anna');
  await expect(page.getByRole('radio', { name: 'Other', exact: true })).not.toBeChecked();
  await screen(page, info, '60-clinic-22-parent-changed-details');

  // CL-69: a match exists by the time the office confirms.
  heldFamily({ given: 'Anna', family: fam, born: '2022-05-03' }, `Dado ${fam}`);
  await page.getByRole('button', { name: 'Confirm Anna' }).click();
  await expectFocusOn(page, 'Anna may already be in your records');
  await expect(page.getByRole('table')).toContainText(`Dado ${fam}, mother`);
  expect(requestRow(ana.requestId)).toBe('pending/-/0');
  await screen(page, info, '61-clinic-23-match-found-on-confirm');

  // CL-67.
  await family.goto(`/portal/children/withdraw?id=${ana.clientId}`);
  await family.getByRole('button', { name: 'Withdraw request' }).click();
  await expect(family.locator('.mc-result')).toContainText('Request withdrawn');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Link Anna to Nena’s account' }).click();
  await expectFocusOn(page, 'Nena withdrew this request');
  await expect(page.locator('h1')).toHaveText('Child link request');
  await expect(page.getByText('Nothing was linked, and there is nothing left to answer.')).toBeVisible();
  await screen(page, info, '62-clinic-23-parent-withdrew');

  // CL-68: answered in another tab.
  await openRequest(page, iko.requestId);
  await page.getByRole('checkbox').check();
  sql(`UPDATE lfh.guardian_client_link SET status = 'refused', refuse_reason = 'other', closed_at = now(), closed_by_user_id = (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid') WHERE id = :'r';`, { r: iko.requestId });
  await page.getByRole('button', { name: 'Link Iko to Nena’s account' }).click();
  await expectFocusOn(page, 'This request already has an answer');
  await screen(page, info, '63-clinic-23-already-answered');
  await page.locator('main .alert-box').getByRole('button', { name: 'All link requests' }).click();
  await expect(page.locator('h1')).toHaveText('Child link requests');
  expect(requestRow(iko.requestId)).toBe('refused/other/0');
  await family.context().close();
});

test('unclear replies: the same key again, one link; loading, could not load, nothing there', async ({ page }, info) => {
  test.setTimeout(180_000);
  const p = await parent('Nena');
  const fam = surname();
  heldFamily({ given: 'Iko', family: fam, born: '2023-05-03' }, `Rosa ${fam}`);
  const iko = request(p, { given: 'Iko', family: fam, born: '2023-05-03' });
  const bianca = request(p, { given: 'Bianca', born: '2021-08-14' });
  const migo = request(p, { given: 'Migo', born: '2022-02-09' });
  await signInStaff(page, await createStaff('coordinator'));

  // CL-64 after a link that was saved: the box stays ticked, and the retry answers "done" once.
  await openRequest(page, iko.requestId);
  await page.getByRole('checkbox').check();
  let lost = await loseReply(page, LINKS_API, 'POST');
  await page.getByRole('button', { name: 'Link Iko to Nena’s account' }).click();
  await expectFocusOn(page, 'We couldn’t tell if Iko was linked');
  await expect(page.getByText('Nena won’t be linked twice.')).toBeVisible();
  await expect(page.getByRole('checkbox')).toBeChecked();
  await screen(page, info, '64-clinic-23-not-sure');
  await page.getByRole('button', { name: 'Try linking again' }).click();
  await expect(page.locator('.mc-result')).toContainText('Iko is linked to Nena’s account');
  expect(lost.keys).toHaveLength(2);
  expect(new Set(lost.keys).size).toBe(1);
  expect(requestRow(iko.requestId)).toBe('duplicate/-/1');
  await page.unrouteAll({ behavior: 'wait' });

  // The same for Confirm on screen 22.
  await openRequest(page, bianca.requestId);
  lost = await loseReply(page, LINKS_API, 'POST');
  await page.getByRole('button', { name: 'Confirm Bianca' }).click();
  await expectFocusOn(page, 'We couldn’t tell if Bianca was linked');
  await screen(page, info, '65-clinic-22-not-sure');
  await page.getByRole('button', { name: 'Try linking again' }).click();
  await expect(page.locator('.mc-result')).toContainText('Bianca is linked to Nena’s account');
  expect(new Set(lost.keys).size).toBe(1);
  await page.unrouteAll({ behavior: 'wait' });

  // CL-65.
  await openRequest(page, migo.requestId);
  await page.getByRole('radio', { name: 'Entered by mistake' }).check();
  lost = await loseReply(page, LINKS_API, 'POST', 503);
  await page.getByRole('button', { name: 'Don’t approve' }).click();
  await expectFocusOn(page, 'We couldn’t tell if your answer was saved');
  await screen(page, info, '66-clinic-22-answer-not-sure');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.mc-result')).toContainText('Not approved');
  expect(new Set(lost.keys).size).toBe(1);
  expect(requestRow(migo.requestId)).toBe('refused/entered_in_error/2');
  await page.unrouteAll({ behavior: 'wait' });

  // CL-60, CL-61, and an ID that isn't there.
  const last = request(p, { given: 'Pia', born: '2022-02-09' });
  const held = await hold(page, LINKS_API, 'GET');
  await openRequest(page, last.requestId);
  await expect(page.getByRole('status').filter({ hasText: 'Loading the request.' })).toBeAttached();
  await screen(page, info, '67-clinic-request-loading');
  held.go();
  await expect(page.locator('h1')).toContainText('Pia');
  await page.unrouteAll({ behavior: 'wait' });
  await page.route(new RegExp(`child-links/${last.requestId}`), (r) => r.abort());
  await openRequest(page, last.requestId);
  await expectFocusOn(page, 'The request didn’t load');
  await screen(page, info, '68-clinic-request-could-not-load');
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('h1')).toContainText('Pia');
  await openRequest(page, randomUUID());
  await expectFocusOn(page, 'The request didn’t load');
  await page.goto(`${PAGE}?request=${last.requestId}&record=${randomUUID()}`);
  await expectFocusOn(page, 'That record isn’t in your files');

  // Screen 21: CL-05, CL-07, CL-06, CL-10.
  emptyLists();
  const list = await hold(page, /child-links\?list=/, 'GET');
  await page.goto(PAGE);
  await expect(page.getByRole('status').filter({ hasText: 'Loading the requests.' })).toBeAttached();
  await screen(page, info, '69-clinic-21-loading');
  list.go();
  await expect(page.getByText('No requests waiting')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Back to my calendar' })).toHaveAttribute('href', '/staff/calendar');
  await screen(page, info, '70-clinic-21-nothing-waiting');
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('link', { name: 'Not approved' }).click();
  await expect(page.getByText('No requests here.')).toBeVisible();
  await expect(page.getByText('The parent sees “Not approved” for 30 days, never the reason.')).toBeVisible();
  await screen(page, info, '71-clinic-21-nothing-not-approved');
  // CL-08: the period is the clinic's setting (clinic_setting.link_refused_shown), not a number in the code.
  sql(`UPDATE lfh.clinic_setting SET link_refused_shown = interval '12 days';`);
  try {
    await page.reload();
    await expect(page.getByText('The parent sees “Not approved” for 12 days, never the reason.')).toBeVisible();
  } finally {
    sql(`UPDATE lfh.clinic_setting SET link_refused_shown = interval '30 days';`);
  }
  await page.route(/child-links\?list=/, (r) => r.abort());
  await page.goto(PAGE);
  await expectFocusOn(page, 'The list didn’t load');
  await screen(page, info, '72-clinic-21-could-not-load');
});

test('case 5: a therapist has no menu item, no page and no answer from the API', async ({ page }, info) => {
  const p = await parent('Nena');
  const r = request(p, { given: 'Iko', born: yearsAgo(3) });
  await signInStaff(page, await createStaff('therapist'));
  const asked: string[] = [];
  page.on('request', (q) => {
    if (q.url().includes('/child-links')) asked.push(q.url());
  });
  await page.goto('/staff/calendar');
  const nav = await menu(page, info, 'Staff menu');
  await expect(nav.getByRole('link', { name: 'Payment proofs' })).toBeVisible();
  await expect(nav.getByRole('link', { name: /Child links/ })).toHaveCount(0);
  for (const url of [PAGE, `${PAGE}?list=not_approved`, `${PAGE}?request=${r.requestId}`]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'You can’t do this' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/Iko|Nena/);
  }
  await screen(page, info, '73-clinic-therapist-no-page');
  expect(asked.filter((u) => u.includes('/api/')), 'the page asked the API for nothing').toEqual([]);
  const answers = await page.evaluate(
    (id) => Promise.all(['', '/count', `/${id}`].map(async (s) => (await fetch(`/api/v1/staff/child-links${s}${s === '' ? '?list=waiting' : ''}`)).status)),
    r.requestId,
  );
  expect(answers).toEqual([403, 403, 403]);
});

test('keyboard: the link in order, from the back link to the answer, with a visible focus', async ({ page }, info) => {
  test.skip(info.project.name !== 'laptop', 'A keyboard walk');
  const p = await parent('Nena');
  const fam = surname();
  heldFamily({ given: 'Iko', family: fam, born: '2023-05-03' }, `Rosa ${fam}`);
  const r = request(p, { given: 'Iko', family: fam, born: '2023-05-03' });
  await signInStaff(page, await createStaff('coordinator'));
  await openRequest(page, r.requestId);
  await expect(page.locator('h1')).toBeFocused();
  const walk: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    const name = await tab(page);
    walk.push(name);
    if (name.startsWith('I checked')) await page.keyboard.press('Space');
  }
  expect(walk).toEqual([
    'Show Rosa’s number',
    `I checked who Nena ${p.family} is, and that Nena is Iko’s mother.`,
    'Link Iko to Nena’s account',
    'Don’t link: other answers',
  ]);
  await page.keyboard.press('Enter');
  const inside: string[] = [];
  for (let i = 0; i < 3; i += 1) inside.push(await tab(page));
  expect(inside).toEqual(['Check as a new child', 'Entered by mistake', 'Don’t approve']);
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Link Iko to Nena’s account' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.mc-result [role=status]')).toBeFocused();
  expect(requestRow(r.requestId)).toBe('duplicate/-/1');
});
