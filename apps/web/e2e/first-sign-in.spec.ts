import { type Page, expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  NEW_PASSWORD,
  PASSWORD,
  createStaff,
  createStaffWithoutApp,
  createUnclaimedStaff,
  latestCode,
  ownClientIp,
  sql,
  totpForKey,
  totpNow,
} from './account-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';

// Launch 2 Increment 1 part 4 in the browser: the first staff sign-in (design/first-staff-sign-in A-02 to A-08) and
// Sign-in settings (A-10 to A-12), SKILL.md §3.13, ADR 0044, ADR 0045. Synthetic accounts only (§1.3).
// Screenshots go to qa/dev-screens/part-4 (§15.12).

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/part-4', import.meta.url));

/** The browser logs the answers the tests ask for on purpose (a wrong code or password, set up elsewhere). */
const EXPECTED = /^error: Failed to load resource: the server responded with a status of (400 \(Bad Request\)|409 \(Conflict\))$/;
const unexpected = (problems: string[]): string[] => problems.filter((p) => !EXPECTED.test(p));

test.beforeEach(async ({ context }) => {
  await ownClientIp(context);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
});

async function expectStep(page: Page, n: number, name: string): Promise<void> {
  const bar = page.getByRole('progressbar', { name: 'Sign-in set-up' });
  await expect(bar).toHaveAttribute('aria-valuenow', String(n));
  await expect(bar).toHaveAttribute('aria-valuetext', `Step ${n} of 4: ${name}`);
  await expect(page).toHaveTitle(`Step ${n} of 4: ${name} | Love Faith Hope`);
}

async function expectHeadingFocused(page: Page, text: string): Promise<void> {
  await expect(page.locator('h1')).toHaveText(text);
  await expect(page.locator('h1')).toBeFocused();
}

/** Every button and link in the card is at least 44 px tall (SKILL.md §13.4). */
async function expectTargets(page: Page, scope: string): Promise<void> {
  for (const el of await page.locator(scope).locator('button:visible, a.btn:visible, .tick:visible').all()) {
    const box = await el.boundingBox();
    expect(box?.height ?? 0, `tap target ${await el.textContent()}`).toBeGreaterThanOrEqual(44);
  }
}

async function signInPassword(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function setupKeyOnPage(page: Page): Promise<string> {
  const key = page.locator('#setup-key');
  await expect(key).toHaveText(/^[A-Z2-7]{4}( [A-Z2-7]{1,4})+$/);
  return (await key.textContent())!.replace(/\s/g, '');
}

test('first staff sign-in: first password, authenticator app, recovery codes, done (A-02 to A-08)', async ({ page }, info) => {
  const problems = watchConsole(page);
  const staff = createUnclaimedStaff('therapist');

  // A-02
  await page.goto('/forgot-password?first=1', { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toHaveText('Set your password');
  await expect(page.getByText('Type the email the clinic set up for you.')).toBeVisible();
  await expectStep(page, 1, 'Password');
  await expectNoAxeViolations(page);
  await shot(page, info, 'a02-set-your-password', true, SHOTS);
  await page.getByLabel('Email').fill(staff.email);
  await page.getByRole('button', { name: 'Send code' }).click();

  // A-03
  await expectHeadingFocused(page, 'Choose your password');
  await expectStep(page, 1, 'Password');
  await expect(page.getByText('never chose a password')).toHaveCount(0); // for parents only
  await expect(page.getByRole('link', { name: 'Finish your account' })).toHaveCount(0);
  await expect(page.getByText('No email after a few minutes? Contact the project owner.')).toContainText('NEEDS CLINIC APPROVAL');
  await expect(page.getByText('Saving the new password signs you out')).toHaveCount(0);
  await expectNoAxeViolations(page);
  await shot(page, info, 'a03-choose-your-password', true, SHOTS);
  await page.getByLabel('Code from the email').fill(latestCode(staff.id, 'set_password_code'));
  await page.getByLabel('New password').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Save password' }).click();

  // A-04
  await page.waitForURL('**/sign-in?done=set');
  await expect(page.getByRole('status').filter({ hasText: 'Your password is set. Sign in to continue.' })).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await shot(page, info, 'a04-sign-in-done-set', true, SHOTS);
  await page.getByLabel('Email').fill(staff.email);
  await page.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // A-05: straight from A-04, so no "Welcome back".
  await page.waitForURL('**/sign-in/code?step=app');
  await expect(page.locator('h1')).toHaveText('Set up your authenticator app');
  await expectStep(page, 2, 'Authenticator app');
  await expect(page.getByText('Welcome back')).toHaveCount(0);
  const key = await setupKeyOnPage(page);
  expect(key).toHaveLength(32);
  const qr = page.locator('details.qrd');
  const wide = info.project.name === 'laptop';
  if (wide) await expect(qr).toHaveAttribute('open', '');
  else await expect(qr).not.toHaveAttribute('open');
  await page.getByRole('button', { name: 'Copy setup key' }).click();
  await expect(page.getByText('Setup key copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(key);
  await expect(page.getByText('Google Authenticator and Microsoft Authenticator both work.')).toBeAttached();
  await expectTargets(page, '.auth-card');
  await expectNoAxeViolations(page);
  await shot(page, info, 'a05-setup-key', true, SHOTS);
  if (!wide) {
    await qr.locator('summary').click();
    await expect(page.getByRole('img', { name: 'QR code to scan with your authenticator app' })).toBeVisible();
    await expectNoAxeViolations(page);
    await shot(page, info, 'a05b-qr-open', true, SHOTS);
  }
  // Nothing from the flow is kept in the browser (spec §1, SKILL.md §3.7).
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(page.url()).not.toContain(key);

  // A-06
  await page.getByRole('button', { name: 'Next: type the code' }).click();
  await page.waitForURL('**/sign-in/code?step=confirm');
  await expectHeadingFocused(page, 'Type the 6-digit code from the app');
  const right = await totpForKey(key);
  await page.getByLabel('Code from your authenticator app').fill(right === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await expect(page.getByText('A wrong code here doesn’t lock you out.')).toBeVisible();
  await expect(page.getByLabel('Code from your authenticator app')).toHaveAttribute('aria-invalid', 'true');
  await expectNoAxeViolations(page);
  await shot(page, info, 'a06-wrong-code', true, SHOTS);
  await page.getByLabel('Code from your authenticator app').fill(await totpForKey(key));
  await page.getByRole('button', { name: 'Confirm code' }).click();

  // A-07
  await page.waitForURL('**/sign-in/code?step=codes');
  await expectHeadingFocused(page, 'Save your recovery codes');
  await expectStep(page, 3, 'Recovery codes');
  const codes = page.getByRole('list', { name: 'Your 10 recovery codes' }).getByRole('listitem');
  await expect(codes).toHaveCount(10);
  const shown = await codes.allTextContents();
  for (const c of shown) expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  await expect(page.getByText('Keep them somewhere that isn’t only this phone')).toContainText('OWNER + CLINIC QUESTION');
  await expectTargets(page, '.auth-card');
  await expectNoAxeViolations(page);
  await shot(page, info, 'a07-recovery-codes', true, SHOTS);

  // Continue before the tick: it explains and moves focus to the box.
  const cont = page.getByRole('button', { name: 'Continue' });
  await expect(cont).toHaveAttribute('aria-disabled', 'true');
  // aria-disabled, not disabled: it stays reachable and explains (Playwright won't click it, a keyboard can).
  await cont.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Tick the box once your codes are saved.')).toBeVisible();
  await expect(page.getByLabel('I saved my recovery codes')).toBeFocused();
  await shot(page, info, 'a07b-not-ticked', true, SHOTS);

  // The file is made in the browser, with W33.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download as a file' }).click()]);
  expect(download.suggestedFilename()).toBe('love-faith-hope-recovery-codes.txt');
  const text = readFileSync((await download.path())!, 'utf8');
  for (const c of shown) expect(text).toContain(c);
  expect(text).toMatch(/^Love Faith Hope Speech Therapy\nMade on \w+ \d{1,2}, \d{4}\.\nEach code works once\.\n/);
  expect(text).not.toContain(staff.email);

  // The leave dialog (W32) on a way out inside the site; Stay keeps the codes.
  await page.getByRole('link', { name: 'Love Faith Hope' }).first().click();
  const dlg = page.getByRole('alertdialog', { name: 'Leave without saving these codes?' });
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('Your authenticator app is already on.');
  await expect(dlg.getByRole('button', { name: 'Stay and save them' })).toBeFocused();
  await shot(page, info, 'a07c-leave-dialog', false, SHOTS);
  await dlg.getByRole('button', { name: 'Stay and save them' }).click();
  await expect(dlg).toBeHidden();
  await expect(codes).toHaveCount(10);

  await page.getByLabel('I saved my recovery codes').check();
  await cont.click();

  // A-08
  await page.waitForURL('**/sign-in/code?step=done');
  await expectHeadingFocused(page, 'Your sign-in is ready');
  await expectStep(page, 4, 'Done');
  await expect(page.locator('.auth-foot')).toContainText('NEEDS CLINIC APPROVAL');
  await expectNoAxeViolations(page);
  await shot(page, info, 'a08-done', true, SHOTS);
  await page.getByRole('link', { name: 'Open my calendar' }).click();
  await page.waitForURL('**/staff/calendar');
  await expect(page.locator('h1')).toHaveText('My calendar');

  // The database holds 10 hashed codes. The first set replaces nothing, so no notice is queued (ADR 0045: the
  // notice is for a replaced set).
  expect(sql(`SELECT count(*) FROM lfh.mfa_recovery_code WHERE user_id = :'id' AND used_at IS NULL;`, { id: staff.id })).toBe('10');
  expect(sql(`SELECT count(*) FROM lfh.notification WHERE recipient_user_id = :'id' AND kind = 'recovery_codes_notice';`, { id: staff.id })).toBe('0');
  expect(unexpected(problems)).toEqual([]);
});

test('A-05 "Welcome back", A-06 asks for the password after 5 minutes, A-06c set up elsewhere', async ({ page }, info) => {
  const problems = watchConsole(page);
  const staff = await createStaffWithoutApp('coordinator');
  await signInPassword(page, staff.email);
  await page.waitForURL('**/sign-in/code**');
  await expect(page.getByRole('status').filter({ hasText: 'Welcome back' })).toBeVisible();
  await shot(page, info, 'a05c-welcome-back', true, SHOTS);
  const key = await setupKeyOnPage(page);

  // The session is now older than 5 minutes: the API asks for the password once more (ADR 0044 Q3).
  sql(`UPDATE lfh.user_session SET created_at = now() - interval '6 minutes' WHERE user_id = :'id';`, { id: staff.id });
  await page.getByRole('button', { name: 'Next: type the code' }).click();
  await page.getByLabel('Code from your authenticator app').fill(await totpForKey(key));
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await expect(page.getByLabel('Your password')).toBeFocused();
  await expect(page.getByText('You signed in more than 5 minutes ago')).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, 'a06b-password-asked', true, SHOTS);

  // Meanwhile the set-up finishes somewhere else (the owner login stands in for the other tab).
  sql(`INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at) VALUES (:'id', '\\x00', now());`, { id: staff.id });
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Confirm code' }).click();
  const box = page.getByRole('alert').filter({ hasText: 'An authenticator app is already set up for this account.' });
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
  await expect(box).toContainText('NEEDS CLINIC APPROVAL');
  await expect(page.getByRole('link', { name: 'Type the 6-digit code' })).toHaveAttribute('href', '/sign-in/code');
  await expectNoAxeViolations(page);
  await shot(page, info, 'a06c-set-up-elsewhere', true, SHOTS);
  expect(unexpected(problems)).toEqual([]);
});

test('Sign-in settings: codes left, new set with the password, shown once, old codes gone (A-10 to A-12)', async ({ page }, info) => {
  const problems = watchConsole(page);
  const staff = await createStaff('therapist');
  await signInPassword(page, staff.email);
  await page.getByLabel('Code', { exact: true }).fill(await totpNow(staff));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL('**/staff/calendar');

  // A-10 through the "Signed in as" block.
  if (info.project.name === 'phone') await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'Sign-in settings' }).first().click();
  await page.waitForURL('**/staff/account');
  await expect(page.locator('h1')).toHaveText('Sign-in settings');
  await expect(page.getByText(`Signed in as ${staff.email}.`)).toBeVisible();
  await expect(page.getByText(/3 of \d+ recovery codes left\./)).toBeVisible();
  await expect(page.getByText('Running low. Make a new set soon.')).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, 'a10-sign-in-settings', true, SHOTS);

  // A-11
  await page.getByRole('link', { name: 'Make new recovery codes' }).click();
  await page.waitForURL('**/staff/account/recovery-codes');
  await expect(page.locator('h1')).toHaveText('Make new recovery codes');
  await expect(page.getByText('Your current codes stop working straight away.')).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, 'a11-make-new-codes', true, SHOTS);
  await page.getByRole('button', { name: 'Make new recovery codes' }).click();
  await expect(page.getByText('Type your password.')).toBeVisible();
  await page.getByLabel('Your password').fill('synthetic wrong password for the test');
  await page.getByRole('button', { name: 'Make new recovery codes' }).click();
  await expect(page.getByText('That password doesn’t match. Your recovery codes have not changed.')).toBeVisible();
  await expect(page.getByLabel('Your password')).toBeFocused();
  await expectNoAxeViolations(page);
  await shot(page, info, 'a11b-wrong-password', true, SHOTS);
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Make new recovery codes' }).click();

  // A-12
  await expectHeadingFocused(page, 'Save your new recovery codes');
  await expect(page.getByRole('status').filter({ hasText: 'New codes made.' })).toBeVisible();
  const codes = page.getByRole('list', { name: 'Your 10 recovery codes' }).getByRole('listitem');
  await expect(codes).toHaveCount(10);
  await expectNoAxeViolations(page);
  await shot(page, info, 'a12-new-codes', true, SHOTS);

  // The leave dialog (W31) on the menu link back to settings.
  if (info.project.name === 'phone') await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'Sign-in settings' }).first().click();
  const dlg = page.getByRole('alertdialog', { name: 'Leave without saving these codes?' });
  await expect(dlg).toContainText('your old codes have stopped working');
  await shot(page, info, 'a12b-leave-dialog', false, SHOTS);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  if (info.project.name === 'phone') await page.keyboard.press('Escape');

  await page.getByLabel('I saved my recovery codes').check();
  await page.getByRole('button', { name: 'Back to Sign-in settings' }).click();
  await page.waitForURL('**/staff/account');
  await expect(page.getByRole('status').filter({ hasText: 'New recovery codes saved.' })).toBeVisible();
  await expect(page.getByText(/^10 of 10 recovery codes left\.$/)).toBeVisible();
  await shot(page, info, 'a10b-codes-saved', true, SHOTS);

  // The old codes are gone and the notice is queued (ADR 0045).
  expect(sql(`SELECT count(*) FROM lfh.mfa_recovery_code WHERE user_id = :'id';`, { id: staff.id })).toBe('10');
  expect(sql(`SELECT count(*) FROM lfh.notification WHERE recipient_user_id = :'id' AND kind = 'recovery_codes_notice';`, { id: staff.id })).toBe('1');
  expect(unexpected(problems)).toEqual([]);
});

/** Sends the next finish call with its sealed copy altered, so the API answers 400 setup_expired (Q4 ruling). */
async function alterNextSealedKey(page: Page): Promise<void> {
  await page.route(
    '**/api/v1/auth/authenticator/finish',
    async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as { sealedKey: string };
      const last = body.sealedKey.slice(-1);
      body.sealedKey = `${body.sealedKey.slice(0, -1)}${last === 'A' ? 'B' : 'A'}`;
      await route.continue({ postData: JSON.stringify(body) });
    },
    { times: 1 },
  );
}

test('A-05 "setup key replaced" after setup_expired: old key dropped, new key, W38 box focused (a-e7)', async ({ page }, info) => {
  const problems = watchConsole(page);
  const staff = await createStaffWithoutApp('therapist');
  await signInPassword(page, staff.email);
  await page.waitForURL('**/sign-in/code**');
  const oldKey = await setupKeyOnPage(page);

  await alterNextSealedKey(page);
  await page.getByRole('button', { name: 'Next: type the code' }).click();
  await page.getByLabel('Code from your authenticator app').fill(await totpForKey(oldKey));
  await page.getByRole('button', { name: 'Confirm code' }).click();

  await page.waitForURL('**/sign-in/code?step=app');
  const box = page.getByRole('status').filter({ hasText: 'Here is a new setup key.' });
  await expect(box).toBeVisible();
  await expect(box).toBeFocused();
  await expect(box).toContainText('The earlier key stopped working.');
  await expect(box).toContainText('If “Love Faith Hope” is already in your authenticator app, delete it first.');
  await expect(box.getByText(/NEEDS|QUESTION/)).toHaveCount(0);
  await expect(page.getByText('Welcome back')).toHaveCount(0);
  const newKey = await setupKeyOnPage(page);
  expect(newKey).not.toBe(oldKey);
  await expectNoAxeViolations(page);
  await shot(page, info, 'a-e7-setup-key-replaced', true, SHOTS);

  // The typed code is not kept, and the new key finishes the set-up.
  await page.getByRole('button', { name: 'Next: type the code' }).click();
  await expect(page.getByLabel('Code from your authenticator app')).toHaveValue('');
  await page.getByLabel('Code from your authenticator app').fill(await totpForKey(newKey));
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await page.waitForURL('**/sign-in/code?step=codes');
  expect(unexpected(problems)).toEqual([]);
});

test('setup_expired and the new key fails to load: the "key could not be loaded" state, the expired copy never resent', async ({ page }, info) => {
  const staff = await createStaffWithoutApp('admin');
  await signInPassword(page, staff.email);
  await page.waitForURL('**/sign-in/code**');
  const oldKey = await setupKeyOnPage(page);

  await alterNextSealedKey(page);
  await page.route('**/api/v1/auth/authenticator/start', (route) => route.fulfill({ status: 500, body: '' }), { times: 1 });
  await page.getByRole('button', { name: 'Next: type the code' }).click();
  await page.getByLabel('Code from your authenticator app').fill(await totpForKey(oldKey));
  await page.getByRole('button', { name: 'Confirm code' }).click();

  await page.waitForURL('**/sign-in/code?step=app');
  await expect(page.getByText('Something went wrong on our side.')).toBeVisible();
  await expect(page.getByText('Here is a new setup key.')).toHaveCount(0);
  // The old key and its sealed copy are gone: nothing to copy, and no way on to the code screen.
  await expect(page.locator('#setup-key')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Copy setup key' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Next: type the code' })).toBeDisabled();
  await shot(page, info, 'a-e7b-new-key-not-loaded', true, SHOTS);

  // Try again loads a new key and the set-up goes on.
  await page.getByRole('button', { name: 'Try again' }).click();
  const newKey = await setupKeyOnPage(page);
  expect(newKey).not.toBe(oldKey);
});
