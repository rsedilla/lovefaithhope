import { type Page, expect, test } from '@playwright/test';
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
