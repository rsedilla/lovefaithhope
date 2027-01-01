import { type Locator, type Page, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  NEW_PASSWORD,
  PASSWORD,
  createInvite,
  createParent,
  createStaff,
  latestCode,
  ownClientIp,
  totpNow,
  userIdByEmail,
  syntheticEmail,
} from './account-kit';
import { expectNoAxeViolations, shot, watchConsole } from './helpers';

// Launch 2 Increment 1 in the browser: staff sign-in screens 01-03 and the staff shell (design/staff-dashboard),
// parent sign-up with an invite, password reset, and sign-out clearing the device (SKILL.md §3, §9.11, FR-41).
// Synthetic accounts only. Screenshots go to qa/dev-screens/option-b/auth (§15.12).

const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/option-b/auth', import.meta.url));
/** The pages of design/sign-up-password-last, numbered as its pictures. */
const LAST = fileURLToPath(new URL('../../../qa/dev-screens/sign-up-password-last', import.meta.url));

test.beforeEach(async ({ context }) => {
  await ownClientIp(context);
});

/** The emailed-code screens (07, 10, 12): no placeholder, the help lines, and the flagged safety line. */
async function expectCodeScreenHelp(page: Page): Promise<void> {
  await expect(page.getByLabel('Code from the email')).not.toHaveAttribute('placeholder', /.*/);
  await expect(page.getByText('Check your Spam or Promotions folder')).toBeVisible();
  const safety = page.locator('.code-tips p', { hasText: 'Clinic staff will never ask for it.' });
  await expect(safety).toBeVisible();
  await expect(safety.getByText('NEEDS CLINIC APPROVAL')).toBeVisible();
}

/** Call and Messenger links, each at least 44 px tall (SKILL.md §13.4), with the approval flag. */
async function expectClinicContact(page: Page, scope: string): Promise<void> {
  const box = page.locator(scope).locator('.clinic-contact');
  await expect(box.getByRole('link', { name: /Call \+63 960 842 3741/ })).toHaveAttribute('href', 'tel:+639608423741');
  await expect(box.getByRole('link', { name: 'Message us on Messenger' })).toHaveAttribute('href', /^https:\/\/m\.me\//);
  await expect(box.getByText('NEEDS CLINIC APPROVAL')).toBeVisible();
  for (const link of await box.getByRole('link').all()) {
    const size = await link.boundingBox();
    expect(size?.height ?? 0, 'tap target').toBeGreaterThanOrEqual(44);
  }
}

async function signInPassword(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** The element with keyboard focus shows a visible ring (SKILL.md §13.4). */
async function expectVisibleFocus(page: Page): Promise<void> {
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return 'none';
    const s = getComputedStyle(el);
    return s.boxShadow !== 'none' ? s.boxShadow : s.outlineStyle !== 'none' ? s.outlineStyle : 'none';
  });
  expect(ring, 'focus ring').not.toBe('none');
}

test('01 sign-in: autocomplete set, paste allowed, keyboard only with visible focus', async ({ page }, info) => {
  const problems = watchConsole(page);
  const staff = await createStaff();
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toHaveText('Sign in');
  await expect(page.getByLabel('Email')).toHaveAttribute('autocomplete', 'username');
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('autocomplete', 'current-password');
  // No public nav, footer or phone bar on sign-in: only the logo and Home (spec-option-b §3.3).
  await expect(page.locator('header.topbar, footer, .actionbar')).toHaveCount(0);
  await expect(page.locator('header.auth-top').getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, '01-sign-in', true, SHOTS);

  // Paste is never blocked (§3.3).
  const pasteBlocked = await page.getByLabel('Password', { exact: true }).evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'pasted');
    const ev = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  expect(pasteBlocked).toBe(false);

  // Keyboard only: skip link order is logo, Home, email, password, Show, Sign in.
  await page.locator('body').focus();
  await page.keyboard.press('Tab'); // skip link
  await page.keyboard.press('Tab'); // logo
  await page.keyboard.press('Tab'); // Home
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Email')).toBeFocused();
  await expectVisibleFocus(page);
  await page.keyboard.type(staff.email);
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /Show/ })).toBeFocused();
  await expectVisibleFocus(page);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeFocused();
  await expectVisibleFocus(page);
  await page.keyboard.press('Enter');
  await page.waitForURL('**/sign-in/code');
  expect(problems, 'console errors').toEqual([]);
});

test('01 sign-in: a wrong password says so, without saying whether the email exists', async ({ page }, info) => {
  const problems = watchConsole(page);
  // Unknown email and wrong password for a real account get the very same answer, and no field is singled out
  // (SKILL.md §3.15, spec-option-b §3.3).
  const staff = await createStaff();
  const texts: string[] = [];
  for (const email of [syntheticEmail('nobody'), staff.email]) {
    await signInPassword(page, email, 'synthetic wrong password 0000');
    const alert = page.locator('.alert-box[role="alert"]');
    await expect(alert).toContainText('That email and password don’t match. Check them, or reset your password.');
    await expect(alert).toBeFocused();
    await expect(alert).not.toContainText(/no account|not registered|wrong password|password is|email is/i);
    await expect(page.getByLabel('Email')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Password', { exact: true })).not.toHaveAttribute('aria-invalid', 'true');
    texts.push(await alert.innerText());
  }
  expect(texts[0]).toBe(texts[1]);
  await shot(page, info, '01c-sign-in-error', true, SHOTS);
  await expectNoAxeViolations(page);
  expect(problems.filter((p) => !p.includes('401')), 'console errors').toEqual([]);
});

// The staff menu in its final order (design/staff-dashboard/booking-requests/options.md §2; ADR 0056 Decision 5).
const MENU = ['My calendar', 'Booking requests', 'AAC screening', 'Payment proofs', 'Child links', 'Emails not sent', 'Clients', 'Session history', 'Availability', 'Sign-in settings', 'Sign out'];

/** The menu's item names in order, without their "n waiting" counts. */
async function menuNames(menu: Locator): Promise<string[]> {
  return menu.locator('.s-nav').evaluateAll((els) =>
    els.map((el) => {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.cnt').forEach((c) => c.remove());
      return (copy.textContent ?? '').trim();
    }),
  );
}

test('02 second step, then My calendar in the staff shell, with no Today in the menu (ADR 0056); sign-out clears the device', async ({ page }, info) => {
  const problems = watchConsole(page);
  const staff = await createStaff();
  await signInPassword(page, staff.email);
  await page.waitForURL('**/sign-in/code');
  await expect(page.locator('h1')).toHaveText('Enter your 6-digit code');
  await expect(page.getByText('Step 2 of 2')).toBeVisible();
  await expect(page.getByLabel('Code', { exact: true })).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(page.getByText('NEEDS CLINIC APPROVAL')).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, '02-second-step', true, SHOTS);

  // A wrong code gets the clock hint, tied to the field.
  const good = await totpNow(staff);
  await page.getByLabel('Code', { exact: true }).fill(good === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Check that your phone sets its time automatically')).toBeVisible();
  await expect(page.getByLabel('Code', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expectNoAxeViolations(page);
  await shot(page, info, '02b-second-step-wrong-code', true, SHOTS);

  await page.getByLabel('Code', { exact: true }).fill(await totpNow(staff));
  await page.getByRole('button', { name: 'Continue' }).click();
  // Staff sign-in lands on My calendar: there is no Today screen any more (ADR 0056 Decisions 1 and 4).
  await page.waitForURL('**/staff/calendar');
  await expect(page.locator('h1')).toHaveText('My calendar');
  await expect(page.getByText(staff.displayName).first()).toBeAttached();
  await expect(page.locator('.s-top a').first()).toHaveAttribute('href', '/staff/calendar');
  await expectNoAxeViolations(page);
  await shot(page, info, '04-staff-home-my-calendar', true, SHOTS);

  if (info.project.name === 'phone') {
    // Phone: the Menu button opens the drawer; focus goes in; Escape closes it and returns focus.
    const menu = page.getByRole('button', { name: 'Menu' });
    await menu.click();
    const drawer = page.locator('#staff-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toBeFocused();
    await expect(drawer.getByRole('link', { name: 'Today', exact: true })).toHaveCount(0);
    await expect(drawer.getByRole('link', { name: 'My calendar', exact: true })).toHaveAttribute('aria-current', 'page');
    // The final order (design/staff-dashboard/booking-requests/options.md §2). An office account sees every item.
    const names = await menuNames(drawer);
    expect(names).toEqual(MENU);
    await expectNoAxeViolations(page);
    await shot(page, info, '05-staff-drawer', false, SHOTS);
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(menu).toBeFocused();
  } else {
    const side = page.getByRole('navigation', { name: 'Staff menu' });
    await expect(side.getByRole('link', { name: 'Today', exact: true })).toHaveCount(0);
    await expect(side.getByRole('link', { name: 'My calendar', exact: true })).toHaveAttribute('aria-current', 'page');
    const names = await menuNames(side);
    expect(names).toEqual(MENU);
    // Booking requests can carry a count in its name ("4 waiting") when other tests left bookings waiting: the start is checked.
    for (const item of ['My calendar', 'Booking requests', 'Payment proofs', 'Emails not sent', 'Clients', 'Session history', 'Availability']) {
      await expect(side.getByRole('link', { name: new RegExp(`^${item}( \\d+ waiting)?$`) })).toBeVisible();
    }
    // Items without a screen yet open the one "coming in a later update" page, inside the shell.
    // (Payment proofs has its own screen since ADR 0047, Child links since ADR 0051 and AAC screening since ADR 0052.
    // The names of the last two carry a count while something waits, "AAC screening 1 waiting", so they aren't exact.)
    await expect(side.getByRole('link', { name: 'Payment proofs', exact: true })).toHaveAttribute('href', '/staff/payments');
    await expect(side.getByRole('link', { name: /^Child links/ })).toHaveAttribute('href', '/staff/child-links');
    const aac = side.getByRole('link', { name: /^AAC screening/ });
    await expect(aac).toBeVisible();
    await expect(aac).toHaveAttribute('href', '/staff/aac');
    // Clients and Session history have their own screens since ADR 0053.
    await expect(side.getByRole('link', { name: 'Clients', exact: true })).toHaveAttribute('href', '/staff/clients');
    await expect(side.getByRole('link', { name: 'Session history', exact: true })).toHaveAttribute('href', '/staff/history');
    // Booking requests has its own screen since ADR 0056; "Emails not sent" is the one item still waiting for its page.
    await expect(side.getByRole('link', { name: /^Booking requests/ })).toHaveAttribute('href', '/staff/booking-requests');
    await side.getByRole('link', { name: 'Emails not sent', exact: true }).click();
    await page.waitForURL('**/staff/soon?page=emails');
    await expect(page.locator('h1')).toHaveText('Emails not sent');
    await expect(side.getByRole('link', { name: 'Emails not sent', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('main').getByRole('link', { name: 'Back to my calendar' })).toHaveAttribute('href', '/staff/calendar');
    await expectNoAxeViolations(page);
    await shot(page, info, '04b-staff-coming-soon', true, SHOTS);
    await side.getByRole('link', { name: 'My calendar', exact: true }).click();
    await page.waitForURL('**/staff/calendar');
  }

  // Sign-out (FR-41): the session ends on the server, storage and private caches are cleared, home page.
  await page.evaluate(async () => {
    localStorage.setItem('lfh-draft', 'synthetic private draft');
    localStorage.setItem('lfh-ui-text-size', 'large');
    sessionStorage.setItem('lfh-step', 'synthetic');
    const c = await caches.open('lfh-private-test');
    await c.put('/staff/synthetic', new Response('synthetic'));
  });
  if (info.project.name === 'phone') {
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.locator('#staff-drawer').getByRole('button', { name: 'Sign out' }).click();
  } else {
    await page.getByRole('navigation', { name: 'Staff menu' }).getByRole('button', { name: 'Sign out' }).click();
  }
  await page.waitForURL((url) => url.pathname === '/');
  const left = await page.evaluate(async () => ({
    draft: localStorage.getItem('lfh-draft'),
    ui: localStorage.getItem('lfh-ui-text-size'),
    step: sessionStorage.getItem('lfh-step'),
    caches: await caches.keys(),
  }));
  expect(left.draft).toBeNull();
  expect(left.step).toBeNull();
  expect(left.ui).toBe('large');
  expect(left.caches).not.toContain('lfh-private-test');

  const session = await page.request.get('/api/v1/auth/session');
  expect(session.status()).toBe(401);
  await page.goto('/staff');
  await page.waitForURL('**/sign-in');
  expect(problems.filter((p) => !p.includes('status of 401') && !p.includes('status of 400')), 'console errors').toEqual([]);
});

test('02 recovery code instead of the authenticator code', async ({ page }) => {
  const staff = await createStaff('coordinator');
  await signInPassword(page, staff.email);
  await page.waitForURL('**/sign-in/code');
  await page.getByRole('button', { name: 'Use a recovery code instead' }).click();
  await expect(page.locator('h1')).toHaveText('Enter a recovery code');
  await page.getByLabel('Recovery code').fill(staff.recoveryCodes[0]!.toLowerCase());
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL('**/staff/calendar');
});

test('03 cool-down after 5 wrong codes: paused, says when, recovery codes wait too', async ({ page }, info) => {
  const staff = await createStaff('therapist');
  await signInPassword(page, staff.email);
  await page.waitForURL('**/sign-in/code');
  const good = await totpNow(staff);
  const bad = good === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i += 1) {
    await page.getByLabel('Code', { exact: true }).fill(bad);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Check that your phone sets its time automatically')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
  }
  await page.getByLabel('Code', { exact: true }).fill(bad);
  await page.getByRole('button', { name: 'Continue' }).click();
  const alert = page.locator('.alert-box[role="alert"]');
  await expect(alert).toContainText('Sign-in is paused for 15 minutes');
  await expect(alert).toContainText(/Try again at \d{1,2}:\d{2}/);
  await expect(alert).toContainText('Recovery codes also wait until then.');
  await expect(alert).toBeFocused();
  await expect(page.getByLabel('Code', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Continue' })).toHaveAttribute('aria-disabled', 'true');
  await expectNoAxeViolations(page);
  await shot(page, info, '03-cool-down', true, SHOTS);
});

const FINISH = '/sign-up/confirm';
const REFUSED = 'That invite code and email didn’t work together. Check both, and use the email you gave the clinic. Still not working? Ask the clinic for help.';
const invitee = (label: string): string => `${label}.${randomUUID().slice(0, 8)}@example.invalid`;
const codeBox = (page: Page) => page.getByLabel('Code from the email');
const nameBox = (page: Page) => page.getByLabel('Your name');
const passwordBox = (page: Page) => page.getByLabel('Password', { exact: true });
const createButton = (page: Page) => page.getByRole('button', { name: 'Create account' });

/** Every link, button and box of an account screen is at least 44 px high (SKILL.md §13.4). */
async function expectAuthTargets(page: Page): Promise<void> {
  const small = await page.locator('.auth a:visible, .auth button:visible, .auth input:visible').evaluateAll((els) =>
    els.filter((e) => e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5).map((e) => e.outerHTML.slice(0, 120)),
  );
  expect(small, 'targets under 44 px').toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'sideways scroll').toBeLessThanOrEqual(0);
}

/** Page 1 to page 2, as a parent does it. */
async function startSignUp(page: Page, email: string): Promise<string> {
  const invite = await createInvite(email);
  await page.goto('/sign-up', { waitUntil: 'networkidle' });
  await page.getByLabel('Invite code').fill(invite);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.locator('h1')).toHaveText('Check your email');
  return invite;
}

test('parent sign-up: invite code and email, then the emailed code with the name and password, linked portal (ADR 0072)', async ({ page }, info) => {
  const problems = watchConsole(page);
  const email = invitee('ana');
  const invite = await createInvite(email);
  const bodies: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/auth/')) bodies.push(`${new URL(r.url()).pathname.split('/auth/')[1]} ${Object.keys((r.postDataJSON() ?? {}) as object).sort().join(',')}`);
  });
  await page.clock.install(); // real time flows; lets the test skip the resend wait
  await page.goto('/sign-up', { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toHaveText('Create a parent account');
  await expect(page.locator('.auth input')).toHaveCount(2); // no name, no password
  await expect(page.getByLabel('Invite code')).toHaveAttribute('autocomplete', 'off');
  await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('autocomplete', 'email');
  await expect(page.locator('#email-hint')).toContainText('Use the email you gave the clinic. The invite code works only with that email. NEEDS CLINIC APPROVAL');
  await expectClinicContact(page, '.auth-foot');
  await expect(page.getByRole('link', { name: 'Already started? Finish your account' })).toHaveAttribute('href', FINISH);
  await expectNoAxeViolations(page);
  await expectAuthTargets(page);
  await shot(page, info, '03-page-1', true, LAST);

  // A code that doesn't go with the email: one box for every reason, no field marked, nothing typed is lost.
  await page.getByLabel('Invite code').fill('ZZZZZ-99999');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  const alert = page.locator('.alert-box[role="alert"]');
  await expect(alert).toHaveText(`${REFUSED} NEEDS CLINIC APPROVAL`);
  await expect(alert).toBeFocused();
  await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
  await expect(page.getByLabel('Invite code')).toHaveValue('ZZZZZ-99999');
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
  expect(userIdByEmail(email)).toBe('');
  await expectNoAxeViolations(page);
  await shot(page, info, '04-page-1-refused', true, LAST);
  await page.getByLabel('Invite code').fill(invite);
  await page.getByLabel('Email', { exact: true }).fill(invitee('other'));
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(alert).toHaveText(`${REFUSED} NEEDS CLINIC APPROVAL`);

  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.locator('h1')).toHaveText('Check your email');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.locator('.sub')).toHaveText(`Look for a 6-digit code in ${email}. It works for 15 minutes. Type it here, then your name and a password.`);
  await expectCodeScreenHelp(page);
  await expect(codeBox(page)).toHaveAttribute('maxlength', '12');
  await expect(codeBox(page)).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(page.locator('#code-hint')).toHaveText('6 numbers. This is not your invite code.');
  await expect(passwordBox(page)).toHaveAttribute('autocomplete', 'new-password');
  // The order of the form; the hidden email sits just before the password, so a manager pairs the two.
  expect(await page.locator('form input, form button').evaluateAll((els) => els.map((e) => e.getAttribute('name') ?? e.textContent?.trim()))).toEqual([
    'code', 'Send a new code', 'displayName', 'username', 'password', 'Show password', 'Create account', 'Back to the invite code',
  ]);
  await expect(page.locator('input[name="username"]')).toHaveValue(email);
  await expectClinicContact(page, '.auth-foot');
  // Right after the first send, "Send a new code" waits, and says so.
  const resend = page.locator('.resend button');
  await expect(resend).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText(/You can ask for a new code in [01]:\d{2}\./)).toBeVisible();
  await expectNoAxeViolations(page);
  await expectAuthTargets(page);
  await shot(page, info, '05-page-2', true, LAST);

  // Mistakes: focus goes to the first, in the order of the form.
  await createButton(page).click();
  await expect(codeBox(page)).toBeFocused();
  await expect(page.locator('#displayName-err')).toHaveText('Type your name.');
  await codeBox(page).fill('123 456');
  await expect(codeBox(page)).toHaveValue('123456'); // spaces are dropped
  await nameBox(page).fill('Ana Halimbawa');
  await passwordBox(page).fill('too short');
  await createButton(page).click();
  await expect(page.locator('#password-err')).toHaveText('Your password has 9 characters. Add 6 more, or try a short sentence.');
  await expect(passwordBox(page)).toBeFocused();

  // A wrong code: the error is tied to the box, and the name and password stay.
  const userId = userIdByEmail(email);
  const first = latestCode(userId, 'verify_email_code');
  await codeBox(page).fill(first === '000000' ? '111111' : '000000');
  await passwordBox(page).fill(PASSWORD);
  await createButton(page).click();
  await expect(page.locator('#code-err')).toHaveText('That code didn’t work, or it has expired. Check the email, or ask for a new code.');
  await expect(codeBox(page)).toBeFocused();
  await expect(codeBox(page)).toHaveAttribute('aria-describedby', 'code-hint code-err');
  await expect(nameBox(page)).toHaveValue('Ana Halimbawa');
  await expect(passwordBox(page)).toHaveValue(PASSWORD);
  await expectNoAxeViolations(page);
  await shot(page, info, '06-page-2-code-refused', true, LAST);

  // "Back to the invite code" keeps both answers, and the address follows.
  await expect(page).toHaveURL(new RegExp(`${FINISH}$`));
  await page.getByRole('button', { name: 'Back to the invite code' }).click();
  await expect(page.locator('h1')).toHaveText('Create a parent account');
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.getByLabel('Invite code')).toBeFocused();
  await expect(page.getByLabel('Invite code')).toHaveValue(invite);
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
  await page.getByRole('button', { name: 'Email me a code' }).click(); // a new code: the account waits already
  await expect(page.locator('h1')).toHaveText('Check your email');
  const second = latestCode(userId, 'verify_email_code');
  expect(second).not.toBe(first);

  // After the wait, two fast presses send one request; "Create account" meanwhile does nothing.
  await nameBox(page).fill('Ana Halimbawa');
  await passwordBox(page).fill(PASSWORD);
  await codeBox(page).fill(second);
  await resend.focus();
  await page.keyboard.press('Enter'); // still waiting: nothing is sent
  await page.clock.fastForward('01:01');
  await expect(resend).not.toHaveAttribute('aria-disabled', 'true');
  const before = bodies.length;
  let letGo = (): void => {};
  const gate = new Promise<void>((resolve) => { letGo = resolve; });
  await page.route('**/auth/verify-email/resend', async (r) => { await gate; await r.continue(); });
  await resend.evaluate((b: HTMLElement) => { b.click(); b.click(); });
  await expect(resend).toHaveText('Sending…');
  await expect(resend).toHaveAttribute('aria-disabled', 'true');
  await resend.click({ force: true });
  await expect(resend).toBeFocused();
  await createButton(page).click();
  await shot(page, info, '07-page-2-sending', true, LAST);
  letGo();
  await expect(page.locator('.alert-box.ok[role="status"]')).toHaveText('If the email can get a code, a new one is on its way. Older codes stop working.');
  expect(bodies.slice(before)).toEqual(['verify-email/resend email']);
  await expect(codeBox(page)).toHaveValue('');
  await expect(codeBox(page)).toBeFocused();
  await expect(nameBox(page)).toHaveValue('Ana Halimbawa');
  await expect(passwordBox(page)).toHaveValue(PASSWORD);
  await expect(resend).toHaveAttribute('aria-disabled', 'true'); // the wait again
  await expectNoAxeViolations(page);
  await shot(page, info, '08-page-2-new-code', true, LAST);

  const third = latestCode(userId, 'verify_email_code');
  await codeBox(page).fill(`${third.slice(0, 3)} ${third.slice(3)}`);
  await createButton(page).click();
  await page.waitForURL('**/portal');
  expect(bodies.filter((b) => b.startsWith('sign-up'))).toEqual(Array(4).fill('sign-up email,inviteCode'));
  expect(new Set(bodies.filter((b) => b.startsWith('verify-email ')))).toEqual(new Set(['verify-email code,displayName,email,password']));
  // Linked at sign-up: the home lists the family's appointments (none yet) and offers booking (build step (c)).
  await expect(page.getByRole('heading', { name: 'No upcoming appointments' })).toBeVisible();
  await expect(page.locator('main').getByRole('link', { name: 'Book a session' }).first()).toBeVisible();
  await expect(page.getByText('later update')).toHaveCount(0);
  await expect(page.locator('.portal-card')).toHaveCount(0);
  await expect(page.locator('.portal-foot').getByRole('button', { name: 'Sign out on all devices' })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, '08-portal-linked', true, SHOTS);

  await page.locator('main').getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/');
  expect(problems.filter((p) => !p.includes('status of 400')), 'console errors').toEqual([]);
});

test('forgot password: code by email, new password, sign in with it', async ({ page }, info) => {
  const problems = watchConsole(page);
  const parent = await createParent();
  await page.clock.install(); // real time flows; lets the test skip the resend wait
  await page.goto('/forgot-password', { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toHaveText('Reset your password');
  await expectNoAxeViolations(page);
  await shot(page, info, '09-forgot-password', true, SHOTS);
  await page.getByLabel('Email').fill(parent.email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.locator('h1')).toHaveText('Set a new password');
  await expectCodeScreenHelp(page);
  await expect(page.getByText('signs you out on your other phones and computers')).toBeVisible();
  const resend = page.getByRole('button', { name: 'Send a new code' });
  await expect(resend).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('If you started an account but never chose a password, finish that first.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Finish your account' })).toHaveAttribute('href', FINISH);
  await expect(codeBox(page)).toHaveAttribute('maxlength', '12');
  await expectNoAxeViolations(page);
  await expectAuthTargets(page);
  await shot(page, info, '13-reset', true, LAST);

  // "Send a new code" sends one to the same email (it no longer just goes back a step).
  const first = latestCode(parent.id, 'reset_password_code');
  await page.clock.fastForward('01:01');
  const sends: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/auth/forgot-password')) sends.push(r.url()); });
  await page.locator('.resend button').evaluate((b: HTMLElement) => { b.click(); b.click(); }); // two fast presses, one request
  await expect(codeBox(page)).toBeFocused();
  expect(sends).toHaveLength(1);
  await expect(page.getByText(`If ${parent.email} has an account, a new code is on its way.`)).toBeVisible();
  await expect(page.locator('h1')).toHaveText('Set a new password');
  await expect.poll(() => latestCode(parent.id, 'reset_password_code')).not.toBe(first);
  await expectNoAxeViolations(page);
  await shot(page, info, '10b-reset-code-resent', true, SHOTS);

  // "Wrong email? Change it" goes back to the email step, email kept.
  await page.getByRole('button', { name: 'Wrong email? Change it' }).click();
  await expect(page.locator('h1')).toHaveText('Reset your password');
  await expect(page.getByLabel('Email')).toHaveValue(parent.email);
  await expect(page.getByLabel('Email')).toBeFocused();
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.locator('h1')).toHaveText('Set a new password');

  await page.getByLabel('Code from the email').fill(latestCode(parent.id, 'reset_password_code'));
  await page.getByLabel('New password').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Save new password' }).click();
  await page.waitForURL('**/sign-in?done=reset');
  await expect(page.getByText('Your password is changed.')).toBeVisible();
  await page.getByLabel('Email').fill(parent.email);
  await page.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/portal');
  await expect(page.getByLabel('Invite code from the clinic')).toBeVisible();
  // The state is named with an icon and a word, explained, and there is a way out without a code.
  await expect(page.locator('.status-line')).toHaveText('Not linked yet');
  await expect(page.locator('.status-line .ic')).toBeAttached();
  await expect(page.getByText('links your account to your family’s record')).toBeVisible();
  await expectClinicContact(page, '.portal-card');
  await expect(page.locator('.portal-card').getByRole('button', { name: 'Sign out on all devices' })).toHaveCount(0);
  await expect(page.locator('.portal-foot').getByRole('button', { name: 'Sign out on all devices' })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, '11-portal-not-linked', true, SHOTS);

  // The invite limit (SKILL.md §3.21) has its own words by the field, not the sign-in pause box.
  const field = page.getByLabel('Invite code from the clinic');
  const err = page.locator('#inviteCode-err');
  for (let i = 0; i < 8; i += 1) {
    if ((await err.count()) > 0 && (await err.innerText()).includes('Too many wrong invite codes')) break;
    await field.fill('ZZZZZZZZZZ');
    await page.getByRole('button', { name: 'Link my account' }).click();
    await expect(err).toBeVisible();
    await expect(page.getByRole('button', { name: 'Link my account' })).toBeEnabled();
  }
  await expect(err).toContainText('Too many wrong invite codes. Please call or message the clinic.');
  await expect(page.getByText('Sign-in is paused')).toHaveCount(0);
  await expectNoAxeViolations(page);
  await shot(page, info, '11b-portal-invite-locked', true, SHOTS);
  expect(problems.filter((p) => !p.includes('status of 400') && !p.includes('status of 429')), 'console errors').toEqual([]);
});

test('a reload on page 2 opens "Finish your account"; a refused sign-in leads there too; it ends at "Not linked yet"', async ({ page }, info) => {
  const problems = watchConsole(page);
  const email = invitee('ben');
  const invite = await startSignUp(page, email);
  const userId = userIdByEmail(email);
  const firstCode = latestCode(userId, 'verify_email_code');
  await nameBox(page).fill('Ben Halimbawa');
  await passwordBox(page).fill(PASSWORD);

  // The phone drops the tab while the parent reads the email. What was typed is gone, in storage and address too.
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain(email);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page).toHaveURL(new RegExp(`${FINISH}$`));
  await expect(page.locator('h1')).toHaveText('Finish your account');
  await expect(page).toHaveTitle(/^Finish your account/);
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('autocomplete', 'username');
  await expect(page.getByText('Keep your invite code near. We ask for it after this, to link your account to your family’s record.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start again with your invite code' })).toHaveAttribute('href', '/sign-up');
  await expect(page.locator('.resend button')).not.toHaveAttribute('aria-disabled', 'true'); // no wait at first
  await expectCodeScreenHelp(page);
  await expectNoAxeViolations(page);
  await expectAuthTargets(page);
  await shot(page, info, '09-finish', true, LAST);
  await page.locator('.resend button').click();
  await expect(page.locator('#email-err')).toHaveText('Type your email, then ask for a new code.');
  await expect(page.getByLabel('Email', { exact: true })).toBeFocused();

  // Sign-in never says that an account is unfinished: the same words for everyone, with a way back.
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await page.waitForURL('**/sign-in');
  await expect(page.getByRole('link', { name: 'Already started? Finish your account' })).toHaveAttribute('href', FINISH);
  await expectNoAxeViolations(page);
  await expectAuthTargets(page);
  await shot(page, info, '11-sign-in', true, LAST);
  const alert = page.locator('.alert-box[role="alert"]');
  const said: string[] = [];
  for (const who of [(await createParent()).email, invitee('nobody'), email]) {
    await page.getByLabel('Email', { exact: true }).fill(who);
    await passwordBox(page).fill('synthetic other password 31');
    await Promise.all([page.waitForResponse('**/auth/sign-in'), page.getByRole('button', { name: 'Sign in' }).click()]);
    await expect(alert).toBeFocused();
    said.push(await alert.innerText());
  }
  expect(new Set(said).size).toBe(1);
  await expect(alert).toHaveText(
    'That email and password don’t match. Check them, or reset your password. Started an account but never chose a password? Finish your account',
  );
  await expectNoAxeViolations(page);
  await shot(page, info, '12-sign-in-refused', true, LAST);
  await alert.getByRole('link', { name: 'Finish your account' }).click();
  await page.waitForURL(`**${FINISH}`); // exactly: the email never goes in the address
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);

  await nameBox(page).fill('Ben Halimbawa');
  await passwordBox(page).fill(PASSWORD);
  await page.locator('.resend button').click();
  await expect(page.locator('.alert-box.ok[role="status"]')).toHaveText(`If ${email} can get a code, a new one is on its way. Older codes stop working.`);
  await expect(page.locator('.resend button')).toHaveAttribute('aria-disabled', 'true');
  await expect(codeBox(page)).toBeFocused();
  await expect.poll(() => latestCode(userId, 'verify_email_code')).not.toBe(firstCode);
  await expectNoAxeViolations(page);
  await shot(page, info, '10-finish-new-code', true, LAST);
  await codeBox(page).fill(latestCode(userId, 'verify_email_code'));
  await createButton(page).click();
  await page.waitForURL('**/portal');
  await expect(page.getByText('links your account to your family’s record')).toBeVisible(); // "Not linked yet"
  await page.getByLabel('Invite code from the clinic').fill(invite);
  await page.getByRole('button', { name: 'Link my account' }).click();
  await expect(page.getByText('Your account is linked to your family’s record.')).toBeVisible();
  expect(problems.filter((p) => !p.includes('status of 400') && !p.includes('status of 401')), 'console errors').toEqual([]);
});

test('the Back and Forward buttons around page 2, and a sign-in that fails after saving', async ({ page }) => {
  const problems = watchConsole(page);
  const email = invitee('cara');
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'New here? Create an account' }).click();
  await page.waitForURL('**/sign-up');
  const invite = await createInvite(email);
  await page.getByLabel('Invite code').fill(invite);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.locator('h1')).toHaveText('Check your email');
  await expect(page).toHaveURL(new RegExp(`${FINISH}$`));

  // Back leaves sign-up, as it does from page 1. Forward opens the page that takes the code she has.
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Sign in');
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`${FINISH}$`));
  await expect(page.locator('h1')).toHaveText('Finish your account');
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email); // the same visit: still in memory
  // And from page 2 by a link, then Back.
  await page.getByRole('link', { name: 'Reset your password' }).click();
  await expect(page.locator('h1')).toHaveText('Reset your password');
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Finish your account');

  await codeBox(page).fill(latestCode(userIdByEmail(email), 'verify_email_code'));
  await nameBox(page).fill('Cara Halimbawa');
  await passwordBox(page).fill(PASSWORD);
  await page.route('**/auth/sign-in', (r) => r.abort());
  await createButton(page).click();
  await page.waitForURL('**/sign-in?done=verified');
  await expect(page.locator('.alert-box.ok')).toHaveText('Your account is ready. Sign in to continue.');
  await page.unroute('**/auth/sign-in');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await passwordBox(page).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/portal');
  expect(problems.filter((p) => !p.includes('ERR_FAILED')), 'console errors').toEqual([]);
});

test('"Finish your account" answers the same for an email with no account (§3.15)', async ({ page }) => {
  await page.goto(FINISH, { waitUntil: 'networkidle' });
  const nobody = invitee('nobody');
  await page.getByLabel('Email', { exact: true }).fill(nobody);
  await page.locator('.resend button').click();
  await expect(page.getByText(`If ${nobody} can get a code, a new one is on its way.`)).toBeVisible();
  await codeBox(page).fill('123456');
  await nameBox(page).fill('Nobody Halimbawa');
  await passwordBox(page).fill(PASSWORD);
  await createButton(page).click();
  await expect(page.locator('#code-err')).toContainText('That code didn’t work, or it has expired.');
});

test('private pages send a signed-out visitor to sign-in, and are never in the service worker cache', async ({ page }) => {
  for (const path of ['/staff', '/portal']) {
    await page.goto(path);
    await page.waitForURL('**/sign-in');
  }
  await page.goto('/', { waitUntil: 'networkidle' });
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
    }
    return urls;
  });
  for (const p of cached) {
    expect(p).not.toMatch(/^\/(sign-in|sign-up|forgot-password|staff|portal|api)(\/|\.|$)/);
  }
});
