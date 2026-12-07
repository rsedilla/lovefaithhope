import { type Page, expect, test } from '@playwright/test';
import { SAMPLE, expectNoAxeViolations, shot, watchConsole } from './helpers';

// Request form states (PRD FR-09–FR-11, SKILL.md §8.16–8.18, §13.10). The "sent" test goes
// through the real API (memory mailer) on the same origin; "failed" and "busy" replace the API
// answer in the browser, because a real send failure can't be forced from the page.

async function fillValid(page: Page, service = 'speech'): Promise<void> {
  // The transparent radio covers its label (big tap target), so check the radio itself.
  await page.getByRole('radio', { name: 'My child' }).check();
  await page.getByLabel('Their age').selectOption('3-5');
  await page.getByLabel('Which service are you asking about?').selectOption(service);
  await page.getByRole('radio', { name: 'Either is fine' }).check();
  await page.getByLabel('Your name').fill(SAMPLE.name);
  await page.getByLabel('Mobile number').fill(SAMPLE.phone);
  await page.getByLabel('Email').fill(SAMPLE.email);
  await page.getByLabel(/I agree that Love Faith Hope/).check();
}

test('errors: summary gets focus, links to fields, fields marked invalid', async ({ page }, info) => {
  const problems = watchConsole(page);
  await page.goto('/request', { waitUntil: 'networkidle' });
  await page.getByLabel('Your name').fill(SAMPLE.name);
  await page.getByRole('button', { name: 'Send request' }).click();
  const summary = page.locator('.err-summary');
  await expect(summary).toBeFocused();
  await expect(summary.getByRole('heading')).toHaveText(/Please check \d+ things/);
  await expect(page.getByLabel('Mobile number')).toHaveAttribute('aria-invalid', 'true');
  await summary.getByRole('link', { name: 'Mobile number' }).click();
  await expect(page.getByLabel('Mobile number')).toBeFocused();
  await expectNoAxeViolations(page);
  await shot(page, info, '30-request-errors');
  expect(problems).toEqual([]);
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
  await expect(sent).toBeFocused();
  await expect(sent.getByRole('heading')).toHaveText('Request sent');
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
  await expect(page.getByLabel('Your name')).toHaveValue(SAMPLE.name);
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

test('Play Group link pre-fills the service and turns off Online', async ({ page }, info) => {
  const problems = watchConsole(page);
  await page.goto('/services/play-group', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'Request this service' }).click();
  await expect(page).toHaveURL(/\/request\?service=playgroup$/);
  await expect(page.getByLabel('Which service are you asking about?')).toHaveValue('playgroup');
  await expect(page.locator('#mode-online')).toBeDisabled();
  await expect(page.getByText('Play Group is face-to-face only.')).toBeVisible();
  await shot(page, info, '35-request-prefilled-play-group');
  expect(problems).toEqual([]);
});

test('nothing typed is kept in browser storage (SKILL.md §9.9)', async ({ page }) => {
  await page.goto('/request', { waitUntil: 'networkidle' });
  await fillValid(page);
  const stored = await page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } }));
  expect(stored).not.toContain(SAMPLE.email);
  expect(stored).not.toContain('Halimbawa');
});
