import { type BrowserContext, type Page, type Route, type TestInfo, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PASSWORD, createParent, sql } from './account-kit';
import { expectNoAxeViolations, shot } from './helpers';

// Synthetic families, requests and checks for e2e/children.spec.ts and e2e/child-links.spec.ts (SKILL.md §1.3,
// §12.12). Rows are written on the owner login, as the other kits do; the screens go through the real API.

export const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/my-children', import.meta.url));
const coordinator = "(SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')";
const letters = (n: number) => String(n).replace(/\d/g, (d) => 'klmnopqrst'[Number(d)]!);
/** A family name of this run only, so a search or a match never meets another test's child. */
export const surname = (): string => `Hali${letters(100_000 + Math.floor(Math.random() * 900_000))}`;

export interface Parent {
  readonly email: string;
  readonly userId: string;
  readonly guardianId: string;
  readonly family: string;
}

/** A parent with an account linked to a family record, and no children yet. */
export async function parent(first = 'Ana'): Promise<Parent> {
  const p = await createParent();
  const family = surname();
  const guardianId = sql(
    `INSERT INTO lfh.guardian (user_id, full_name, mobile_phone, created_by_user_id) VALUES (:'u', :'n', '+15550119876', ${coordinator}) RETURNING id;`,
    { u: p.id, n: `${first} ${family}` },
  );
  return { email: p.email, userId: p.id, guardianId, family };
}

export interface Child {
  readonly given: string;
  readonly family: string;
  readonly born: string;
  readonly nickname?: string;
}

/** A child in the clinic's records, added by the office. */
export function recordChild(c: Child): string {
  return sql(
    `INSERT INTO lfh.client (given_name, family_name, preferred_name, date_of_birth, created_by_user_id)
     VALUES (:'g', :'f', nullif(:'p', ''), :'d', ${coordinator}) RETURNING id;`,
    { g: c.given, f: c.family, p: c.nickname ?? '', d: c.born },
  );
}

/** A link the office confirmed. */
export function linkChild(guardianId: string, clientId: string, relationship = 'mother'): string {
  return sql(
    `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
     VALUES (:'g', :'c', :'r', 'confirmed', ${coordinator}, ${coordinator}, now()) RETURNING id;`,
    { g: guardianId, c: clientId, r: relationship },
  );
}

/** The office ends a link. */
export function endLink(linkId: string, reason: 'custody_change' | 'guardian_request' | 'entered_in_error' | 'other' = 'custody_change'): void {
  sql(
    `UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = ${coordinator}, revoked_at = now(), revoke_reason = :'r' WHERE id = :'l';`,
    { l: linkId, r: reason },
  );
}

/** A family of the clinic without an account: a parent with a number on the record, linked to one child. */
export function heldFamily(c: Child, parentName: string, phone: string | null = '+15550100042'): { clientId: string; guardianId: string } {
  const clientId = recordChild(c);
  const guardianId = sql(
    `INSERT INTO lfh.guardian (full_name, mobile_phone, contact_email, created_by_user_id) VALUES (:'n', nullif(:'p', ''), :'e', ${coordinator}) RETURNING id;`,
    { n: parentName, p: phone ?? '', e: `held.${randomUUID().slice(0, 8)}@example.test` },
  );
  linkChild(guardianId, clientId);
  return { clientId, guardianId };
}

/** A waiting request, as the parent's "Send to the clinic" makes it. `daysAgo` moves the day it was sent. */
export function request(p: Parent, c: Omit<Child, 'family'> & { family?: string }, o: { relationship?: string; daysAgo?: number } = {}): { requestId: string; clientId: string } {
  const out = sql(
    `WITH c AS (INSERT INTO lfh.client (given_name, family_name, preferred_name, date_of_birth, created_by_user_id)
                VALUES (:'g', :'f', nullif(:'n', ''), :'d', :'u') RETURNING id),
          l AS (INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, requested_by_user_id, created_at)
                SELECT :'p', c.id, :'r', :'u', now() - make_interval(days => :'ago'::int) FROM c RETURNING id, client_id)
     SELECT id || ' ' || client_id FROM l;`,
    { g: c.given, f: c.family ?? p.family, n: c.nickname ?? '', d: c.born, u: p.userId, p: p.guardianId, r: o.relationship ?? 'mother', ago: String(o.daysAgo ?? 0) },
  );
  const [requestId, clientId] = out.split(' ');
  return { requestId: requestId!, clientId: clientId! };
}

/** Closes every waiting and not-approved request of earlier tests, so the list starts empty. */
export function emptyLists(): void {
  sql(
    `UPDATE lfh.guardian_client_link SET status = 'withdrawn', refuse_reason = NULL, closed_at = now(), closed_by_user_id = requested_by_user_id
     WHERE status IN ('pending', 'refused');`,
  );
}

/** status/reason of a request, and how many links the parent has. */
export function requestRow(requestId: string): string {
  return sql(
    `SELECT l.status || '/' || coalesce(l.refuse_reason::text, '-') || '/' || (SELECT count(*) FROM lfh.guardian_client_link x WHERE x.guardian_id = l.guardian_id AND x.status = 'confirmed')
     FROM lfh.guardian_client_link l WHERE l.id = :'r';`,
    { r: requestId },
  );
}

export function requestsOf(p: Parent): number {
  return Number(sql(`SELECT count(*) FROM lfh.guardian_client_link WHERE guardian_id = :'g';`, { g: p.guardianId }));
}

/** YYYY-MM-DD, `years` ago at the clinic, moved by `days`. */
export function yearsAgo(years: number, days = 0): string {
  return sql(`SELECT ((now() AT TIME ZONE 'Asia/Manila')::date - make_interval(years => :'y'::int) + make_interval(days => :'d'::int))::date::text;`, {
    y: String(years),
    d: String(days),
  });
}

/** Signs in and waits for the first page, whatever it shows (an account that isn't linked has no appointments box). */
export async function signInFamily(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/portal');
  await expect(page.locator('h1')).toContainText('Hello');
}

// ---- the form ----

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export async function setDate(page: Page, day: string, month: string, year: string): Promise<void> {
  await page.getByLabel('Day', { exact: true }).fill(day);
  await page.getByRole('combobox', { name: 'Month' }).selectOption(month ? { label: month } : '');
  await page.getByLabel('Year', { exact: true }).fill(year);
}

export async function fillChild(page: Page, c: { given: string; family: string; nickname?: string; born?: [string, string, string]; relationship?: string }): Promise<void> {
  await page.getByLabel('Child’s given name').fill(c.given);
  await page.getByLabel('Child’s family name').fill(c.family);
  await page.getByLabel('Nickname (optional)').fill(c.nickname ?? '');
  const [d, m, y] = c.born ?? ['14', 'February', '2024'];
  await setDate(page, d, m, y);
  if (c.relationship) await page.getByRole('radio', { name: c.relationship }).check();
}

// ---- checks ----

/** Every visible control in main is at least 44 x 44 px, links in a sentence too (SKILL.md §13.4; spec §5). */
export async function expectTargets(page: Page, name: string): Promise<void> {
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('main a, main button, main summary, main input:not([type=radio]):not([type=checkbox]), main select, main .radio label, main .aac-tile label, main .cl-why label, main .cl-tick')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, `${name}: targets under 44 px`).toEqual([]);
}

export async function expectFits(page: Page, name: string): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${name}: scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
}

/** Nothing personal in the address, the tab title, storage or the browser's caches (SKILL.md §1.6, §9.6-9.9). */
export async function expectNoTrace(page: Page, names: readonly string[]): Promise<void> {
  const seen = await page.evaluate(async () => {
    const cached: string[] = [];
    for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) cached.push(new URL(r.url).pathname);
    return {
      text: JSON.stringify([window.location.href, document.title, { ...localStorage }, { ...sessionStorage }, document.cookie, window.history.state]),
      cached: cached.filter((u) => /^\/(api|portal|staff)/.test(u)),
    };
  });
  for (const n of names) expect(seen.text, 'address, title, storage or cookie').not.toContain(n);
  expect(seen.cached, 'private entries in Cache Storage').toEqual([]);
}

/** One screen: fits at 320 px and at the project's size, targets, axe, and a picture for the owner. */
export async function screen(page: Page, info: TestInfo, name: string, dir = SHOTS): Promise<void> {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  await expectFits(page, `${name} at 320 px`);
  await expectTargets(page, `${name} at 320 px`);
  await page.setViewportSize(size);
  await expectFits(page, name);
  await expectTargets(page, name);
  await expectNoAxeViolations(page);
  await shot(page, info, name, true, dir);
}

/** The box or heading with this text has focus, and shows it when reached with the keyboard. */
export async function expectFocusOn(page: Page, text: string | RegExp): Promise<void> {
  await expect(page.locator(':focus')).toContainText(text);
}

/** Presses Tab once and checks that the focused control shows a ring; returns its name. */
export async function tab(page: Page): Promise<string> {
  await page.keyboard.press('Tab');
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const shown = el.matches('.radio input, .aac-tile input') ? el.nextElementSibling! : el;
    const s = getComputedStyle(shown);
    const ring = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
    const label = el.getAttribute('aria-label') ?? (el as HTMLInputElement).labels?.[0]?.textContent ?? el.textContent ?? '';
    return `${ring ? '' : 'NO RING '}${label.trim().replace(/\s+/g, ' ')}`;
  });
}

/** The menu item, opened the way the size allows: the drawer on a phone, the side menu on a laptop. */
export async function menu(page: Page, info: TestInfo, name: 'Family menu' | 'Staff menu') {
  if (info.project.name === 'phone') await page.getByRole('button', { name: 'Menu' }).click();
  return page.getByRole('navigation', { name });
}

/**
 * Lets a write reach the API and loses the reply, once: the "we couldn't tell" case after a saved answer. `status`
 * answers with that error instead of a dropped connection.
 */
export async function loseReply(page: Page, url: RegExp, method: string, status?: number): Promise<{ keys: string[] }> {
  const keys: string[] = [];
  let lost = false;
  await page.route(url, async (route: Route) => {
    const r = route.request();
    if (r.method() !== method) return route.fallback();
    keys.push(r.headers()['idempotency-key'] ?? 'none');
    if (lost) return route.fallback();
    lost = true;
    await route.fetch();
    if (status) await route.fulfill({ status, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Error', status, code: 'try_again' }) });
    else await route.abort('connectionreset');
  });
  return { keys };
}

/** Holds the answer of a request until `go` is called, to see the loading or sending state. */
export async function hold(page: Page, url: RegExp, method: string): Promise<{ go: () => void; count: () => number }> {
  let go: () => void = () => undefined;
  let n = 0;
  const gate = new Promise<void>((resolve) => {
    go = resolve;
  });
  await page.route(url, async (route: Route) => {
    if (route.request().method() !== method) return route.fallback();
    n += 1;
    await gate;
    await route.fallback();
  });
  return { go: () => go(), count: () => n };
}

export async function offline(context: BrowserContext, page: Page, on: boolean): Promise<void> {
  await context.setOffline(on);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(!on);
}
