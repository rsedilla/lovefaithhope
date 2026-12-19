import { type Locator, type Page, type Route, type TestInfo, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PASSWORD, createParent, sql } from './account-kit';
import { expectNoAxeViolations, shot } from './helpers';
import { createTherapist, setUsualLink } from './schedule-kit';

// Synthetic families, sessions and checks for e2e/join.spec.ts (SKILL.md §1.3, §12.12). Every link is an
// example.invalid address with a secret of this run in it, so the tests can prove it is nowhere on the device.

export const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/join-session', import.meta.url));
export const SECRET = `synthetic-${randomUUID().slice(0, 8)}`;
export const LINK = `https://example.invalid/j/${SECRET}?pwd=synthetic`;

const coordinator = "(SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid')";
const letters = (n: number) => String(n).replace(/\d/g, (d) => 'klmnopqrst'[Number(d)]!);

export interface Family {
  readonly email: string;
  readonly userId: string;
  readonly guardianId: string;
  readonly kids: Readonly<Record<string, string>>;
}

/** A parent account linked to its children, confirmed by the office. */
export async function family(children: string[]): Promise<Family> {
  const parent = await createParent();
  const surname = `Halimbawa${letters(Math.floor(Math.random() * 1e8))}`;
  const guardianId = sql(
    `INSERT INTO lfh.guardian (user_id, full_name, mobile_phone, created_by_user_id) VALUES (:'u', :'n', '+15550119876', ${coordinator}) RETURNING id;`,
    { u: parent.id, n: `Ana ${surname}` },
  );
  const kids: Record<string, string> = {};
  for (const first of children) {
    kids[first] = sql(
      `WITH c AS (INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
                  VALUES (:'child', :'surname', ((now() AT TIME ZONE 'Asia/Manila')::date - interval '4 years 1 month')::date, ${coordinator}) RETURNING id),
            l AS (INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
                  SELECT :'g', c.id, 'mother', 'confirmed', ${coordinator}, ${coordinator}, now() FROM c RETURNING client_id)
       SELECT client_id FROM l;`,
      { child: first, surname, g: guardianId },
    );
  }
  return { email: parent.email, userId: parent.id, guardianId, kids };
}

/** Initial Assessment waits for a payment proof; Speech Therapy needs none, but a child who is ready for it. */
const typeCode = (paid: boolean) => (paid ? 'initial_assessment' : 'speech_therapy');

export interface SessionOptions {
  /** An instant ("2027-01-18T15:00:00+08:00") or an offset from the database's now ("+5 minutes"). */
  readonly start: string;
  readonly mode?: 'online' | 'face_to_face';
  readonly seat?: 'pending' | 'confirmed';
  readonly paid?: boolean;
  readonly url?: string;
}

/** One 60-minute session with a therapist of its own, so sessions at the same time never clash. Returns its ID. */
export async function session(f: Family, child: string, o: SessionOptions): Promise<string> {
  const t = await createTherapist('therapist', 'Therapist J. (synthetic)');
  setUsualLink(t, o.url ?? LINK);
  const type = sql(`SELECT id FROM lfh.booking_type WHERE code = :'code';`, { code: typeCode(o.paid ?? false) });
  if (!o.paid) {
    sql(
      `INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, marked_by_user_id)
       SELECT :'c', b.id, 'marked_by_staff', ${coordinator} FROM lfh.booking_type b
       WHERE b.code = 'initial_assessment' AND NOT EXISTS (SELECT 1 FROM lfh.client_step_done d WHERE d.client_id = :'c');
       INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id)
       SELECT :'c', :'type', 'after_initial_assessment', u.id FROM lfh.app_user u
       WHERE u.email = 'therapist.1@example.invalid' AND NOT EXISTS (SELECT 1 FROM lfh.client_eligibility e WHERE e.client_id = :'c');`,
      { c: f.kids[child]!, type },
    );
  }
  const online = (o.mode ?? 'online') === 'online';
  // Last by name: other tests use the first room of the clinic.
  const room = online ? '' : sql(`INSERT INTO lfh.room (name) VALUES (:'n') RETURNING id;`, { n: `Z room ${randomUUID().slice(0, 8)}` });
  const start = o.start.startsWith('+') || o.start.startsWith('-') ? `now() + :'start'::interval` : `:'start'::timestamptz`;
  const id = sql(
    `WITH tc AS (INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
                 SELECT :'c', :'type', :'g', s.current_consent_version, 'recorded_by_staff', ${coordinator} FROM lfh.clinic_setting s
                 WHERE NOT EXISTS (SELECT 1 FROM lfh.telepractice_consent x WHERE x.client_id = :'c' AND x.booking_type_id = :'type' AND x.withdrawn_at IS NULL)
                 RETURNING id)
     SELECT count(*) FROM tc;
     WITH a AS (INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
                VALUES (:'type', :'t'::uuid, :'mode'::lfh.session_mode, nullif(:'room', '')::uuid, tstzrange(${start}, ${start} + interval '60 minutes'), ${coordinator}) RETURNING id),
          p AS (INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                SELECT a.id, :'c', :'g', ${coordinator},
                       CASE WHEN :'mode' = 'online' THEN (SELECT x.id FROM lfh.telepractice_consent x WHERE x.client_id = :'c' AND x.booking_type_id = :'type' AND x.withdrawn_at IS NULL LIMIT 1) END
                FROM a RETURNING appointment_id)
     SELECT appointment_id FROM p;`,
    { type, t: t.therapistId, mode: o.mode ?? 'online', room, start: o.start, c: f.kids[child]!, g: f.guardianId },
  )
    .split('\n')
    .pop()!;
  if ((o.seat ?? 'confirmed') === 'confirmed') setSeat(id, 'confirmed');
  return id;
}

export function setSeat(appointmentId: string, status: 'confirmed' | 'cancelled' | 'attended' | 'no_show'): void {
  sql(
    `UPDATE lfh.appointment_participant SET status = :'s'::lfh.participant_status, cancelled_at = CASE WHEN :'s' = 'cancelled' THEN now() END
     WHERE appointment_id = :'a';`,
    { a: appointmentId, s: status },
  );
}

/** Every Join tap that reached the database, as the access log has it (§7.5). */
export function joinLog(userId: string): string {
  return sql(`SELECT coalesce(string_agg(outcome::text, ',' ORDER BY id), '') FROM audit.access_log WHERE actor_user_id = :'u' AND action = 'join_link';`, { u: userId });
}

/**
 * A day for the tests that set the browser's clock: 10 days ahead in clinic time, so the API lists the session and
 * nothing depends on the hour the tests run at. `at('14:45')` is an instant on it; `at('09:00', -1)` the day before.
 */
const DAY_MS = 86_400_000;
const dayText = (offset: number) => new Date(Date.now() + 8 * 3_600_000 + (10 + offset) * DAY_MS).toISOString().slice(0, 10);
export const at = (clock: string, offset = 0): string => `${dayText(offset)}T${clock.length === 5 ? `${clock}:00` : clock}+08:00`;
/** "Thu 21 Jan" of that day. */
export const dayName = (offset = 0): string => {
  const d = new Date(`${dayText(offset)}T00:00:00Z`);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(d);
  return `${part({ weekday: 'short' })} ${d.getUTCDate()} ${part({ month: 'short' }).slice(0, 3)}`;
};

/** Sets the browser's clock before the page loads; from there it runs as usual, and `jump` moves it on. */
export async function clockAt(page: Page, instant: string): Promise<void> {
  await page.clock.install({ time: new Date(instant) });
}
export async function jump(page: Page, instant: string): Promise<void> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.fastForward(Math.max(0, new Date(instant).getTime() - now) + 50);
}

export async function signInParent(page: Page, email: string): Promise<void> {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/portal');
  await expect(page.getByRole('heading', { name: 'Your appointments' })).toBeVisible();
}

export type Where = 'first page' | 'appointment page';
export async function openPage(page: Page, where: Where, id: string): Promise<void> {
  await page.goto(where === 'first page' ? '/portal' : `/portal/appointment?id=${id}`, { waitUntil: 'networkidle' });
  await expect(page.locator(where === 'first page' ? '.pb-list' : '.pb-grid')).toBeVisible();
}

/** The Join zone of a session: on the first page inside its card. */
export const zone = (page: Page, id?: string): Locator => (id ? page.locator(`[data-session="${id}"] .jz`) : page.locator('.jz'));
export const card = (page: Page, id: string): Locator => page.locator(`[data-session="${id}"]`);

/**
 * What the Join route answers. `real` = the API itself. `hold` waits until `release()`. The route is the parent's
 * only: /portal/appointments/{id}/zoom-link/open.
 */
export interface Scripted {
  mode: 'real' | 'link' | 'hold' | 'abort' | number;
  calls: number;
  release: () => void;
}
export async function scriptJoin(page: Page): Promise<Scripted> {
  const s: Scripted = { mode: 'real', calls: 0, release: () => undefined };
  const link = (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Cache-Control': 'no-store' }, body: JSON.stringify({ url: LINK }) });
  await page.route('**/api/v1/portal/appointments/*/zoom-link/open', async (route) => {
    s.calls += 1;
    if (s.mode === 'real') return route.continue();
    if (s.mode === 'link') return link(route);
    if (s.mode === 'abort') return route.abort('connectionfailed');
    if (s.mode === 'hold') {
      await new Promise<void>((r) => (s.release = r));
      return link(route).catch(() => undefined); // the page may have given up meanwhile
    }
    return route.fulfill({
      status: s.mode,
      contentType: 'application/problem+json',
      body: JSON.stringify({ type: 'about:blank', title: 'Synthetic', status: s.mode, code: s.mode === 404 ? 'not_found' : 'internal_error' }),
    });
  });
  return s;
}

/** Browsers block a tab in their own ways; null is the usual one. */
export async function blockTabs(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.open = () => null;
  });
}

export async function setVisible(page: Page, state: 'visible' | 'hidden'): Promise<void> {
  await page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

/** Collects what the polite live region says from now on. */
export async function listen(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const el = document.querySelector('[data-join-live]')!;
    const said: string[] = [];
    (window as unknown as { said: string[] }).said = said;
    new MutationObserver(() => {
      const t = el.textContent ?? '';
      if (t && said[said.length - 1] !== t) said.push(t);
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { said: string[] }).said);
}

/** The solid buttons of the page, by the words on them that can be seen (spec §7: one per page). */
export async function expectSolid(page: Page, names: string[]): Promise<void> {
  await expect
    .poll(() =>
      page.locator('main .btn-primary:visible').evaluateAll((els) => els
          .filter((e) => e.getAttribute('aria-disabled') !== 'true')
          .map((e) => {
            const seen = e.cloneNode(true) as HTMLElement;
            for (const hidden of seen.querySelectorAll('.sr')) hidden.remove();
            return (seen.textContent ?? '').trim();
          })),
    )
    .toEqual(names);
}

/** 320 px wide, 44 px targets, visible focus on the focused part, axe; then the screenshot (SKILL.md §13.4, §15.12). */
export async function checkScreen(page: Page, info: TestInfo, name: string): Promise<void> {
  const size = page.viewportSize()!;
  const sideways = async (label: string) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, `${name} ${label}: scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
  };
  const targets = async (label: string) => {
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main button, main a.btn, main a.link-btn, main a.pb-inline')]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && (r.height < 44 || r.width < 44))
        .map(({ el, r }) => `${(el.textContent ?? '').slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`),
    );
    expect(small, `${name} ${label}: targets under 44 x 44 px`).toEqual([]);
  };
  await sideways('as is');
  await targets('as is');
  if (info.project.name === 'phone') {
    await page.setViewportSize({ width: 320, height: 700 });
    await sideways('at 320 px');
    await targets('at 320 px');
    await page.setViewportSize(size);
  }
  await expectNoAxeViolations(page);
  expect((await page.locator('body').innerText()).includes(SECRET), 'no link in the screenshot').toBe(false);
  await shot(page, info, name, true, SHOTS);
}

/** The focused element has a visible outline. */
export async function expectRing(page: Page): Promise<void> {
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).not.toBe('none');
}

/** The link is nowhere the page can keep it: the DOM, its addresses, storage, caches (§7.8, §9.9). */
export async function expectNoLinkKept(page: Page): Promise<void> {
  const found = await page.evaluate(async (secret) => {
    const out: string[] = [];
    const look = (where: string, text: string | null | undefined) => {
      if (text?.includes(secret)) out.push(where);
    };
    look('DOM', document.documentElement.outerHTML);
    look('address', window.location.href);
    look('history state', JSON.stringify(window.history.state));
    look('localStorage', JSON.stringify({ ...window.localStorage }));
    look('sessionStorage', JSON.stringify({ ...window.sessionStorage }));
    look('cookies', document.cookie);
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const request of await cache.keys()) {
        look(`cache ${key}: address`, request.url);
        if (/\/api\/|\/portal/.test(new URL(request.url).pathname)) out.push(`cache ${key}: ${new URL(request.url).pathname}`);
        look(`cache ${key}: body`, await (await cache.match(request))?.clone().text());
      }
    }
    if (indexedDB.databases) for (const db of await indexedDB.databases()) if (db.name && !/serwist|workbox/i.test(db.name)) out.push(`IndexedDB ${db.name}`);
    return out;
  }, SECRET);
  expect(found).toEqual([]);
}
