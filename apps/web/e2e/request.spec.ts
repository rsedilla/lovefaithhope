import { type Locator, type Page, expect, test } from '@playwright/test';
import { SAMPLE, expectNoAxeViolations, shot, watchConsole } from './helpers';

// Request form states (PRD FR-09–FR-11, SKILL.md §8.16–8.18, §13.10). The "sent" test goes
// through the real API (memory mailer) on the same origin; "failed" and "busy" replace the API
// answer in the browser, because a real send failure can't be forced from the page.

async function fillStep1(page: Page, service = 'speech'): Promise<void> {
  // The transparent radio covers its label (big tap target), so check the radio itself.
  await page.getByRole('radio', { name: 'My child' }).check();
  await page.getByLabel('Their age').selectOption('3-5');
  await page.getByLabel('Which service are you asking about?').selectOption(service);
  await page.getByRole('radio', { name: 'Either is fine' }).check();
}

async function fillStep2(page: Page): Promise<void> {
  await page.getByLabel('Your name').fill(SAMPLE.name);
  await page.getByLabel('Mobile number').fill(SAMPLE.phone);
  await page.getByLabel('Email').fill(SAMPLE.email);
}

/** All three steps, up to (not including) Send. */
async function fillValid(page: Page, service = 'speech'): Promise<void> {
  await fillStep1(page, service);
  await page.getByRole('button', { name: 'Continue to your details' }).click();
  await fillStep2(page);
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await page.getByLabel(/I agree that Love Faith Hope/).check();
}

test('three steps: progress, focus on each step, errors per step, Back and Change keep answers', async ({ page }, info) => {
  const problems = watchConsole(page);
  await page.goto('/request', { waitUntil: 'networkidle' });
  const bar = page.getByRole('progressbar');
  await expect(bar).toHaveAttribute('aria-valuenow', '1');
  await expect(bar).toHaveAttribute('aria-valuetext', 'Step 1 of 3, Who it’s for');
  await expect(page.locator('.prog-steps li[aria-current="step"]')).toContainText('Who it’s for');
  await expectNoAxeViolations(page);
  await shot(page, info, '29-request-step-1');

  // Continue with nothing chosen: only this step's errors, summary focused, links to the field.
  await page.getByRole('button', { name: 'Continue to your details' }).click();
  const summary = page.locator('.err-summary');
  await expect(summary).toBeFocused();
  await expect(summary.getByRole('heading')).toHaveText('Please check 4 things');
  await expect(summary.getByRole('link', { name: 'Mobile number' })).toHaveCount(0);
  await summary.getByRole('link', { name: 'Their age' }).click();
  await expect(page.getByLabel('Their age')).toBeFocused();
  await expectNoAxeViolations(page);
  await shot(page, info, '30-request-errors');

  await fillStep1(page);
  await page.getByRole('button', { name: 'Continue to your details' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Your details' })).toBeFocused();
  await expect(bar).toHaveAttribute('aria-valuetext', 'Step 2 of 3, Your details');
  await expect(page).toHaveTitle(/^Step 2 of 3: Your details \| Request an assessment/);
  await page.getByLabel('Your name').fill(SAMPLE.name);
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await expect(summary).toBeFocused();
  await expect(page.getByLabel('Mobile number')).toHaveAttribute('aria-invalid', 'true');
  await shot(page, info, '30b-request-step-2-errors');

  // Back keeps step 1's answers.
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Which service are you asking about?')).toHaveValue('speech');
  await page.getByRole('button', { name: 'Continue to your details' }).click();
  await expect(page.getByLabel('Your name')).toHaveValue(SAMPLE.name);
  await fillStep2(page);
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Check and send' })).toBeFocused();
  await expect(page.locator('.review')).toContainText(SAMPLE.email);
  await expect(page.locator('.consent .flag')).toHaveText(['NEEDS CLINIC APPROVAL']); // the privacy line (SKILL.md §1.9)
  await expectNoAxeViolations(page);
  await shot(page, info, '30c-request-step-3-review');

  // Change goes back to the step and puts focus on the field.
  await page.getByRole('button', { name: 'Change who it’s for' }).click();
  await expect(page.locator('#who-child')).toBeFocused();
  expect(problems).toEqual([]);
});

test('message counter: 300 characters, said at 50 and 0 left only', async ({ page }) => {
  await page.goto('/request', { waitUntil: 'networkidle' });
  await fillStep1(page);
  await page.getByRole('button', { name: 'Continue to your details' }).click();
  const msg = page.getByLabel(/Message/);
  await msg.fill('a'.repeat(249));
  await expect(page.locator('#c-msg')).toHaveText('51 characters left');
  const live = page.locator('.field p.sr[aria-live="polite"]');
  await expect(live).toHaveText('');
  await msg.fill('a'.repeat(250));
  await expect(live).toHaveText('50 characters left');
  await msg.fill('a'.repeat(400));
  await expect(msg).toHaveValue('a'.repeat(300));
  await expect(live).toHaveText('0 characters left');
});

test('sending, then sent through the real API (generic, repeats nothing typed)', async ({ page }, info) => {
  const problems = watchConsole(page);
  await page.goto('/request', { waitUntil: 'networkidle' });
  await fillValid(page);
  // Hold the real request briefly so the "Sending" state can be seen, then let it through.
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/v1/assessment-requests', async (route) => {
    await held;
    await route.continue();
  });
  const response = page.waitForResponse('**/api/v1/assessment-requests');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('button', { name: /Sending your request/ })).toBeDisabled();
  await shot(page, info, '31-request-sending', false);
  release();
  const res = await response;
  expect(res.status()).toBe(202);
  expect(res.headers()['cache-control']).toBe('no-store');
  expect(res.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  const sent = page.locator('.status-ok');
  await expect(sent).toBeVisible();
  await expect(sent.getByRole('heading')).toHaveText('Request sent');
  await expect(sent.getByRole('heading')).toBeFocused();
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'All 3 steps done');
  const text = await page.locator('main').innerText();
  expect(text).not.toContain(SAMPLE.name);
  expect(text).not.toContain(SAMPLE.email);
  await expectNoAxeViolations(page);
  await shot(page, info, '32-request-sent');
  expect(problems).toEqual([]);
});

test('failed: phone and Messenger shown, try again goes back to the form', async ({ page }, info) => {
  await page.goto('/request', { waitUntil: 'networkidle' });
  await fillValid(page);
  await page.route('**/api/v1/assessment-requests', (route) =>
    route.fulfill({ status: 503, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Service Unavailable', status: 503, code: 'send_failed' }) }),
  );
  await page.getByRole('button', { name: 'Send request' }).click();
  const fail = page.locator('.status-fail');
  await expect(fail).toBeFocused();
  await expect(fail.getByRole('link', { name: /Call \+63 960 842 3741/ })).toHaveAttribute('href', 'tel:+639608423741');
  await expect(fail.getByRole('link', { name: /Messenger/ })).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, info, '33-request-failed');
  await fail.getByRole('button', { name: 'Try sending again' }).click();
  await expect(page.locator('.review')).toContainText(SAMPLE.name);
});

test('busy (rate limited, 429): asks to call or message instead', async ({ page }, info) => {
  await page.goto('/request', { waitUntil: 'networkidle' });
  await fillValid(page);
  await page.route('**/api/v1/assessment-requests', (route) =>
    route.fulfill({ status: 429, headers: { 'Retry-After': '3600' }, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Too Many Requests', status: 429, code: 'rate_limited' }) }),
  );
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.locator('.status-fail')).toContainText('several requests from this connection');
  await shot(page, info, '34-request-busy');
});

test('a service page link pre-fills the service, and every mode stays open', async ({ page }, info) => {
  const problems = watchConsole(page);
  await page.goto('/services/speech-therapy', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'Request this service' }).click();
  await expect(page).toHaveURL(/\/request\?service=speech$/);
  await expect(page.getByLabel('Which service are you asking about?')).toHaveValue('speech');
  await expect(page.locator('#mode-online')).toBeEnabled();
  await shot(page, info, '35-request-prefilled-speech');
  expect(problems).toEqual([]);
});

test('nothing typed is kept in browser storage (SKILL.md §9.9)', async ({ page }) => {
  await page.goto('/request', { waitUntil: 'networkidle' });
  await fillValid(page);
  const stored = await page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } }));
  expect(stored).not.toContain(SAMPLE.email);
  expect(stored).not.toContain('Halimbawa');
});

// ---------- Fixes after the first Launch 1 website test (qa/2027-01-02-launch-1.md M1, M4, M5, L1, L2, L5; parent F1, F5) ----------

const SEND = '**/api/v1/assessment-requests';
const received = { status: 202, contentType: 'application/json', body: JSON.stringify({ status: 'received' }) };
const problem = (status: number, code: string, more: object = {}) => ({
  status,
  contentType: 'application/problem+json',
  body: JSON.stringify({ type: 'about:blank', title: 'x', status, code, ...more }),
});
const step = (page: Page, n: number) => expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', String(n));
const unknown = (page: Page): Locator => page.locator('.status-fail', { hasText: "We can't tell if your request was sent" });

/** From another page of the site, as most families arrive, so Back from step 1 has somewhere to go. */
async function openFromServices(page: Page): Promise<void> {
  await page.goto('/services', { waitUntil: 'networkidle' });
  await page.goto('/request', { waitUntil: 'networkidle' });
}

test('the Privacy notice opens in a new tab, says so, and the answers stay', async ({ page, context }) => {
  await openFromServices(page);
  await fillValid(page);
  const link = page.locator('.consent').getByRole('link', { name: 'Privacy notice (opens in a new tab)' });
  await expect(link).toHaveAttribute('rel', /noopener/);
  const opened = context.waitForEvent('page');
  await link.click();
  await expect((await opened).locator('h1')).toHaveText('Privacy notice');
  await expect(page.locator('.review')).toContainText(SAMPLE.email);
  await expect(page.locator('#consent')).toBeChecked();
  // No other link inside the form's own steps leaves the page in this tab.
  const leaving = await page.locator('form.form a').evaluateAll((as) => as.filter((a) => (a as HTMLAnchorElement).target !== '_blank').length);
  expect(leaving).toBe(0);
});

test("the browser's Back and Forward move between steps with the answers kept, one press per step", async ({ page }) => {
  const problems = watchConsole(page);
  await openFromServices(page);
  await fillValid(page);
  await step(page, 3);
  await page.goBack();
  await step(page, 2);
  await expect(page.getByRole('heading', { level: 2, name: 'Your details' })).toBeFocused();
  await expect(page.getByLabel('Your name')).toHaveValue(SAMPLE.name);
  await page.goBack();
  await step(page, 1);
  await expect(page.getByRole('radio', { name: 'My child' })).toBeChecked();
  await expect(page.getByLabel('Their age')).toHaveValue('3-5');
  await page.goForward();
  await step(page, 2);
  await page.goForward();
  await step(page, 3);
  await expect(page.locator('.review')).toContainText(SAMPLE.email);
  await expect(page.locator('#consent')).toBeChecked();

  // History holds the step number only: no answer in its state, the address or any storage (SKILL.md §9.9).
  const kept = await page.evaluate(() =>
    JSON.stringify([history.state, location.href, { ...localStorage }, { ...sessionStorage }, document.cookie]),
  );
  expect(await page.evaluate(() => Object.keys(history.state).filter((k) => !/^__(NA|PRIVATE_NEXTJS)/.test(k)))).toEqual(['lfhStep']);
  for (const secret of [SAMPLE.name, SAMPLE.email, '0917', 'speech', '3-5', '"child"', 'either']) expect(kept).not.toContain(secret);
  await expect(page).toHaveURL(/\/request$/);

  await page.goBack();
  await page.goBack();
  await step(page, 1);
  await page.goBack();
  await expect(page).toHaveURL(/\/services$/);
  expect(problems).toEqual([]);
});

test("the form's own Back, Change and error links leave no extra Back presses", async ({ page }) => {
  await openFromServices(page);
  await fillValid(page);
  await page.getByRole('button', { name: 'Change who it’s for' }).click();
  await expect(page.locator('#who-child')).toBeFocused();
  await page.getByRole('button', { name: 'Continue to your details' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Continue to your details' }).click(); // at once: the move back may still be running
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await step(page, 3);

  // The API refuses a field of step 1 and one of step 2: the form opens step 1, and its summary can jump on to step 2.
  await page.route(SEND, (route) =>
    route.fulfill(problem(400, 'validation_failed', { errors: [{ field: 'email', code: 'isEmail' }, { field: 'age', code: 'isIn' }] })),
  );
  await page.getByRole('button', { name: 'Send request' }).click();
  await step(page, 1);
  await expect(page.locator('.err-summary')).toBeFocused();
  await page.locator('.err-summary').getByRole('link', { name: 'Email' }).click();
  await step(page, 2);
  await expect(page.getByLabel('Email')).toBeFocused();
  await expect(page.getByLabel('Email')).toHaveValue(SAMPLE.email);
  await page.goBack();
  await step(page, 1);
  await page.goBack();
  await expect(page).toHaveURL(/\/services$/);
});

test('Back keeps the answers after the skip link was used', async ({ page }) => {
  await openFromServices(page);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); // "Skip to main content" adds a history entry of its own
  await expect(page).toHaveURL(/#main$/);
  await fillValid(page);
  await page.goBack();
  await step(page, 2);
  await expect(page.getByLabel('Your name')).toHaveValue(SAMPLE.name);
  await page.goBack();
  await step(page, 1);
  await expect(page.getByLabel('Which service are you asking about?')).toHaveValue('speech');
});

test('Forward never opens a step whose earlier answers are missing', async ({ page }) => {
  await openFromServices(page);
  await fillValid(page);
  await page.goBack();
  await step(page, 2);
  await page.getByLabel('Your name').fill('');
  await page.goForward();
  await expect(page.getByLabel('Your name')).toBeVisible();
  await step(page, 2);
});

test('a reload on step 3 starts at an empty step 1, and one Back leaves the form', async ({ page }) => {
  await openFromServices(page);
  await fillValid(page);
  await page.reload({ waitUntil: 'networkidle' });
  await step(page, 1);
  await expect(page.getByRole('radio', { name: 'My child' })).not.toBeChecked();
  await expect.poll(() => page.evaluate(() => history.state?.lfhStep)).toBe(1);
  await page.goForward();
  await expect(page.getByRole('button', { name: 'Continue to your details' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => history.state?.lfhStep)).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/services$/);
});

test('after "Request sent", Back leaves the form and never shows the old answers', async ({ page }) => {
  await openFromServices(page);
  await fillValid(page);
  await page.route(SEND, (route) => route.fulfill(received));
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.locator('.status-ok').getByRole('heading')).toBeFocused();
  await expect.poll(() => page.evaluate(() => history.state?.lfhStep)).toBe(1);
  await page.goForward();
  await expect(page.locator('.status-ok')).toBeVisible();
  await expect.poll(() => page.evaluate(() => history.state?.lfhStep)).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/services$/);
  await page.goForward();
  await step(page, 1);
  await expect(page.getByRole('radio', { name: 'My child' })).not.toBeChecked();
  await expect(page.locator('main')).not.toContainText(SAMPLE.name);
});

test('the answer is lost after the API accepted: "We can\'t tell", and trying again sends no second email', async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ 'x-test-client-ip': info.project.name === 'phone' ? '198.51.100.201' : '198.51.100.202' });
  await page.goto('/request', { waitUntil: 'networkidle' });
  await fillValid(page);
  const keys: string[] = [];
  const answers: number[] = [];
  await page.route(SEND, async (route) => {
    keys.push(route.request().headers()['idempotency-key'] ?? '');
    const res = await route.fetch(); // the real API, which accepts the request
    answers.push(res.status());
    if (keys.length === 1) await route.abort('connectionreset');
    else await route.fulfill({ response: res });
  });
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(unknown(page)).toBeFocused();
  await expect(unknown(page)).toContainText('The connection dropped before we got an answer.');
  await expect(unknown(page).locator('.flag')).toHaveText('NEEDS CLINIC APPROVAL');
  await expect(page.locator('main')).not.toContainText("wasn't sent");
  await expect(page.locator('main')).not.toContainText('nothing was saved');
  await expect(unknown(page).getByRole('link', { name: /Call \+63/ })).toBeVisible();
  await expect(unknown(page).getByRole('link', { name: /Messenger/ })).toBeVisible();
  await expectNoAxeViolations(page);

  await unknown(page).getByRole('button', { name: 'Try sending again' }).click();
  await expect(page.locator('.review')).toContainText(SAMPLE.name);
  await expect(page.getByRole('button', { name: 'Send request' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.status-ok')).toBeVisible();
  expect(answers).toEqual([202, 202]);
  expect(keys[1]).toBe(keys[0]); // the API answers a known key without sending again (api test "retries")
});

for (const [name, answer, text] of [
  ['a proxy page', { status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' }, 'We didn’t get a clear answer'],
  ['a sign-in page of a public Wi-Fi', { status: 200, contentType: 'text/html', body: '<h1>Welcome</h1>' }, 'before we got an answer'],
  ['an unexpected error in our API', problem(500, 'internal_error'), 'We didn’t get a clear answer'],
  ['the first try still being handled', problem(409, 'request_in_progress'), 'may still be on its way'],
] as const) {
  test(`unknown result, not "wasn't sent": ${name}`, async ({ page }) => {
    await page.goto('/request', { waitUntil: 'networkidle' });
    await fillValid(page);
    await page.route(SEND, (route) => route.fulfill(answer));
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(unknown(page)).toContainText(text);
    await expect(page.locator('main')).not.toContainText("wasn't sent");
  });
}

test('after an unknown result, a refused retry does not claim that nothing was sent', async ({ page }) => {
  await page.goto('/request', { waitUntil: 'networkidle' });
  await fillValid(page);
  let n = 0;
  await page.route(SEND, (route) => (++n === 1 ? route.abort('connectionreset') : route.fulfill(problem(429, 'rate_limited'))));
  await page.getByRole('button', { name: 'Send request' }).click();
  await unknown(page).getByRole('button', { name: 'Try sending again' }).click();
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(unknown(page)).toContainText('We can’t take another try from this connection right now.');
  await expect(page.locator('main')).not.toContainText('was not sent');
});

for (const [name, refusal, text] of [
  ['rate limited', problem(429, 'rate_limited'), 'We can’t take another try from this connection right now.'],
  ['send failed', problem(503, 'send_failed'), 'We didn’t get a clear answer.'],
  ['refused without a field', problem(400, 'validation_failed'), 'We didn’t get a clear answer.'],
] as const) {
  test(`after an unknown result, changed answers do not settle the first try: ${name}`, async ({ page }) => {
    await page.goto('/request', { waitUntil: 'networkidle' });
    await fillValid(page);
    const keys: string[] = [];
    await page.route(SEND, async (route) => {
      keys.push(route.request().headers()['idempotency-key'] ?? '');
      if (keys.length === 1) await route.abort('connectionreset');
      // The second try has a changed name, which the API refuses: that says nothing about the first try.
      else if (keys.length === 2) await route.fulfill(problem(400, 'validation_failed', { errors: [{ field: 'name', message: 'x' }] }));
      else await route.fulfill(refusal);
    });
    const sendChanged = async (value: string) => {
      await page.locator('#name').fill(value);
      await page.getByRole('button', { name: 'Continue to review' }).click();
      await page.getByRole('button', { name: 'Send request' }).click();
    };
    await page.getByRole('button', { name: 'Send request' }).click();
    await unknown(page).getByRole('button', { name: 'Try sending again' }).click();
    await page.getByRole('button', { name: /Change.*details/ }).click();
    await sendChanged('Ana Halimbawa Uno');
    await step(page, 2);
    await expect(page.locator('#name')).toHaveAttribute('aria-invalid', 'true');
    await sendChanged('Ana Halimbawa Dos');
    await expect(unknown(page)).toContainText(text);
    await expect(page.locator('main')).not.toContainText("wasn't sent");
    await expect(page.locator('main')).not.toContainText('nothing was saved');
    expect(new Set(keys).size).toBe(3); // each changed version is its own request
  });
}

test('no answer in 20 seconds: stops waiting and says it can\'t tell; Back waits while sending', async ({ page }) => {
  await page.clock.install();
  await page.goto('/request', { waitUntil: 'networkidle' });
  await fillValid(page);
  await page.route(SEND, () => {}); // never answered
  const send = page.getByRole('button', { name: 'Send request' });
  await send.focus();
  await page.keyboard.press('Enter');
  const busy = page.getByRole('button', { name: 'Sending your request' });
  await expect(busy).toBeDisabled();
  await expect(busy).toBeFocused(); // keyboard focus isn't dropped to the top of the page
  await page.evaluate(() => history.back());
  await expect.poll(() => page.evaluate(() => history.state?.lfhStep)).toBe(3);
  await expect(busy).toBeVisible();
  await page.clock.runFor(21_000);
  await expect(unknown(page)).toBeFocused();
  await expect(unknown(page)).toContainText('may still be on its way');
});

test('an error goes away when its answer is corrected, and typing never adds one', async ({ page }) => {
  await page.goto('/request', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Continue to your details' }).click();
  const summary = page.locator('.err-summary');
  await expect(summary.getByRole('listitem')).toHaveCount(4);
  await page.getByLabel('Which service are you asking about?').selectOption('speech');
  await expect(page.locator('#e-svc')).toBeHidden();
  await expect(page.locator('#svc')).toHaveAttribute('aria-invalid', 'false');
  await expect(summary.getByRole('link', { name: 'Service' })).toHaveCount(0);
  await expect(summary.getByRole('heading')).toHaveText('Please check 3 things');
  await fillStep1(page);
  await expect(summary).toHaveCount(0);

  await page.getByRole('button', { name: 'Continue to your details' }).click();
  await page.getByLabel('Mobile number').pressSequentially('12');
  await expect(page.locator('.err:visible')).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await expect(summary.getByRole('listitem')).toHaveCount(3);
  await page.getByLabel('Email').fill('ana');
  await expect(page.locator('#e-email')).toBeVisible(); // still wrong
  await page.getByLabel('Email').fill(SAMPLE.email);
  await expect(page.locator('#e-email')).toBeHidden();
  await expect(summary.getByRole('listitem')).toHaveCount(2);
});

test('the form is drawn once: answers given before the script is ready stay, and never reach the address', async ({ page }) => {
  const problems = watchConsole(page);
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/_next/static/**/*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/request', { waitUntil: 'commit' });
  await page.getByRole('radio', { name: 'My child' }).check();
  await page.getByRole('radio', { name: 'Either is fine' }).check();
  await page.getByLabel('Which service are you asking about?').selectOption('speech');
  await page.evaluate(() => document.querySelector('form.form')!.setAttribute('data-first-drawing', ''));
  await page.getByRole('button', { name: 'Continue to your details' }).click(); // too early: nothing may happen
  await expect(page).toHaveURL(/\/request$/);
  release();
  await expect(page.getByLabel('Their age').locator('option')).toHaveCount(5); // the script took over the choice "My child"
  await expect(page.locator('form.form')).toHaveAttribute('data-first-drawing', '');
  await expect(page.getByRole('radio', { name: 'My child' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Either is fine' })).toBeChecked();
  await expect(page.getByLabel('Which service are you asking about?')).toHaveValue('speech');
  await page.getByLabel('Their age').selectOption('3-5');
  await page.getByRole('button', { name: 'Continue to your details' }).click();
  await step(page, 2);
  await expect(page).toHaveURL(/\/request$/);
  expect(problems).toEqual([]);
});

test('?service= pre-selects on a direct visit too, can be changed, and an unknown value is ignored', async ({ page }) => {
  const problems = watchConsole(page);
  const service = page.getByLabel('Which service are you asking about?');
  await page.goto('/request?service=aac');
  await expect(service).toHaveValue('aac');
  await service.selectOption('');
  await expect(service).toHaveValue('');
  await page.goto('/request?service=nonsense', { waitUntil: 'networkidle' });
  await expect(service).toHaveValue('');
  expect(problems).toEqual([]);
});
