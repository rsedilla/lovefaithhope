import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import { type Account, type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, giveConsent, makeFamily, makeTherapist, makeType, notices } from './booking-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import { makeSeats, png } from './payments-kit.js';
import { type CalendarStaff, setUsualLink, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases "Join on Zoom" touches (ADR 0050; SKILL.md §7.4-7.8), through
// HTTP: 1 (another family's session by ID), 2 (the shared Dyad), 3 (own link only, inside the window, confirmed and
// paid), 4 (a pending link), 10 (staff on the parent route), 11 (signed out or revoked) and 14 (no link in a log or
// the outbox). The window's edges to the microsecond are in db/tests/33_case3_join_window_edges.sql.
//
// Every time here is counted from the database's own clock (`now() + ...`), so no test depends on the hour or on
// this machine's clock. Each session gets a therapist of its own, so sessions at the same time never clash.
// Synthetic families and example.invalid links only (§1.3, §12.12).

let server: TestServer;
let owner: pg.Pool;
let free: MadeType;
let paid: MadeType;
let dyad: MadeType;
let byUser: string;
let windowMinutes: number;

/** In every synthetic link of this file: it may turn up in no log, no outbox row and no answer but the link's own. */
const MARK = `join-secret-${randomUUID().slice(0, 8)}`;
let linkNo = 0;
const newLink = (): string => {
  linkNo += 1;
  return `https://example.invalid/j/${MARK}-${linkNo}?pwd=synthetic`;
};

interface Session {
  readonly id: string;
  readonly seats: string[];
  readonly staff: CalendarStaff;
  readonly url: string;
}

/** An instant counted from the database's clock, in clinic time, to the second. */
async function dbTime(offset: string): Promise<string> {
  const r = await owner.query<{ t: string }>(
    `SELECT to_char((date_trunc('second', now()) + $1::interval) AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS') || '+08:00' AS t`,
    [offset],
  );
  return r.rows[0]!.t;
}

async function setSeat(seatId: string, status: 'confirmed' | 'cancelled'): Promise<void> {
  await owner.query(
    `UPDATE lfh.appointment_participant
     SET status = $2::lfh.participant_status, cancelled_at = CASE WHEN $2::text = 'cancelled' THEN now() END WHERE id = $1`,
    [seatId, status],
  );
}

/** An online session of 60 minutes that starts `startsIn` from now, its seats confirmed unless told otherwise. */
async function session(
  families: readonly Family[],
  startsIn: string,
  opts: { type?: MadeType; confirm?: boolean; link?: boolean } = {},
): Promise<Session> {
  const type = opts.type ?? free;
  const staff = await makeTherapist(owner, 'therapist', [type]);
  const url = newLink();
  if (opts.link !== false) {
    await setUsualLink(owner, staff, url);
  }
  const made = await makeSeats(owner, type, staff.therapistId, families, byUser, await dbTime(startsIn));
  if (opts.confirm !== false) {
    for (const seat of made.seats) {
      await setSeat(seat, 'confirmed');
    }
  }
  return { id: made.appointmentId, seats: made.seats, staff, url };
}

/** A paid seat is confirmed only after an approved proof (§5.23): written as the office would. */
async function approveSeat(seatId: string): Promise<void> {
  const p = await owner.query<{ id: string }>(
    `WITH p AS (INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES ($1, $2, 'gcash') RETURNING id),
          i AS (INSERT INTO lfh.payment_proof (payment_id, content_type, image) SELECT p.id, 'image/png', $3 FROM p RETURNING payment_id)
     SELECT payment_id AS id FROM i`,
    [seatId, byUser, png()],
  );
  await owner.query("UPDATE lfh.payment SET status = 'approved', reviewed_by_user_id = $2, reviewed_at = now() WHERE id = $1", [p.rows[0]!.id, byUser]);
  const seat = await owner.query<{ status: string }>('SELECT status::text AS status FROM lfh.appointment_participant WHERE id = $1', [seatId]);
  if (seat.rows[0]!.status !== 'confirmed') {
    await setSeat(seatId, 'confirmed');
  }
}

type SignedInFamily = Family & { browser: Browser };
async function family(types: readonly MadeType[] = [free]): Promise<SignedInFamily> {
  const f = await makeFamily(owner);
  for (const t of types) {
    await giveConsent(owner, f, t);
  }
  return { ...f, browser: await signedIn(server, f.parent!) };
}

const open = (b: Browser, id: string, body: unknown = {}): Promise<Answer> => b.request('POST', `/portal/appointments/${id}/zoom-link/open`, body);
const upcoming = async (b: Browser): Promise<Json[]> => ((await b.get('/portal/appointments')).body as Json).appointments as Json[];

async function joinLog(userId: string, appointmentId: string): Promise<string[]> {
  const r = await owner.query<{ outcome: string }>(
    `SELECT outcome::text AS outcome FROM audit.access_log
     WHERE actor_user_id = $1 AND appointment_id = $2 AND action = 'join_link' ORDER BY id`,
    [userId, appointmentId],
  );
  return r.rows.map((x) => x.outcome);
}

/** Every refusal is the same 404, whatever the reason (§7.5), and holds no link. */
async function assertRefused(b: Browser, id: string, what: string): Promise<void> {
  const r = await open(b, id);
  const missing = await open(b, NIL);
  assert.equal(missing.status, 404);
  assert.equal(r.status, 404, what);
  assert.deepEqual(r.body, missing.body, `${what}: the same answer as for a session that doesn’t exist`);
  assert.equal(r.headers.get('cache-control'), 'no-store', what);
  assert.ok(!JSON.stringify(r.body).includes('example.invalid'), what);
}

/** The session's own link and nothing else. Compared without printing the link when it fails (§7.8). */
async function assertOpens(b: Browser, s: Pick<Session, 'id' | 'url'>, what: string): Promise<void> {
  const r = await open(b, s.id);
  assert.equal(r.status, 200, `${what}: ${String(r.body?.code)}`);
  assert.deepEqual(Object.keys(r.body!), ['url'], what);
  assert.ok(r.body!.url === s.url, `${what}: this session’s own link`);
  assert.equal(r.headers.get('cache-control'), 'no-store', what);
}

async function setWindow(minutes: number): Promise<void> {
  await owner.query('UPDATE lfh.clinic_setting SET join_window_before = make_interval(mins => $1::int)', [minutes]);
}

/** Seconds until the window opens (or the session ends), by the database's clock; waits for it when `wait`. */
async function secondsTo(edge: 'opening' | 'end', id: string, wait = false): Promise<number> {
  const left = async (): Promise<number> => {
    const r = await owner.query<{ left: number }>(
      `SELECT extract(epoch FROM CASE WHEN $2::text = 'end' THEN upper(a.slot) ELSE lower(a.slot) - s.join_window_before END - clock_timestamp())::float8 AS left
       FROM lfh.appointment a, lfh.clinic_setting s WHERE a.id = $1`,
      [id, edge],
    );
    return r.rows[0]!.left;
  };
  if (wait) await owner.query('SELECT pg_sleep($1::float8)', [Math.max(0, await left())]);
  return left();
}

before(async () => {
  server = await startServer();
  owner = ownerPool();
  free = await makeType(owner);
  paid = await makeType(owner, { pay: true });
  dyad = await makeType(owner, { pay: true, maxClients: 2, mode: 'coordinator_only' });
  byUser = (await owner.query<{ id: string }>("SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid'")).rows[0]!.id;
  windowMinutes = (
    await owner.query<{ m: number }>('SELECT (extract(epoch FROM join_window_before) / 60)::int AS m FROM lfh.clinic_setting')
  ).rows[0]!.m;
  assert.ok(windowMinutes > 5, 'the tests below start sessions 5 minutes ahead, inside the window');
});
after(async () => {
  await owner.end();
  await server.close();
});

describe('case 3: the parent’s own link, only inside the window (SKILL.md §7.4, §7.5)', () => {
  it('case 3: inside the window the parent gets the link, no-store, and every call is logged', async () => {
    const f = await family();
    const s = await session([f], `${windowMinutes - 1} minutes`);
    await assertOpens(f.browser, s, 'a minute after the window opened');
    assert.deepEqual(await joinLog(f.parent!.id, s.id), ['allowed']);
    await assertOpens(f.browser, s, 'a second tap: it changes nothing, so it needs no Idempotency-Key');
    assert.deepEqual(await joinLog(f.parent!.id, s.id), ['allowed', 'allowed']);
  });

  it('case 3: while the session runs the link still opens', async () => {
    const f = await family();
    await assertOpens(f.browser, await session([f], '-50 minutes'), '10 minutes before the end');
  });

  it('case 3: before the window the answer is 404, and the refused call leaves its access-log row', async () => {
    const f = await family();
    const s = await session([f], `${windowMinutes + 2} minutes`);
    await assertRefused(f.browser, s.id, 'two minutes before the window');
    assert.deepEqual(await joinLog(f.parent!.id, s.id), ['denied']);
  });

  it('case 3: refused up to the opening, allowed from the opening', async () => {
    const f = await family();
    const s = await session([f], `${windowMinutes} minutes 6 seconds`);
    await assertRefused(f.browser, s.id, 'just before the opening');
    assert.ok((await secondsTo('opening', s.id)) > 0, 'that refusal was before the opening, by the database’s clock');
    await secondsTo('opening', s.id, true);
    await assertOpens(f.browser, s, 'at the opening');
  });

  it('case 3: allowed until the end, refused from the end', async () => {
    const f = await family();
    const s = await session([f], '-59 minutes -54 seconds');
    await assertOpens(f.browser, s, 'just before the end');
    assert.ok((await secondsTo('end', s.id)) > 0, 'that was before the end');
    await secondsTo('end', s.id, true);
    await assertRefused(f.browser, s.id, 'at the end');
    assert.deepEqual(await joinLog(f.parent!.id, s.id), ['allowed', 'denied']);
  });

  for (const attended of [true, false]) it(`case 3: recorded "${attended ? 'attended' : 'didn’t attend'}" while it runs, the family keeps the link and the session on its list until the end; another family never gets it`, async () => {
    const f = await family();
    const stranger = await family();
    const s = await session([f], '-59 minutes -50 seconds');
    const boss = await signedIn(server, await createAccount(owner, 'coordinator', { recoveryCodes: 4 }));
    const path = `/staff/appointments/${s.id}/clients/${f.clientId}/record`;
    const version = ((await boss.get(path)).body as Json).version;
    const saved = await boss.request('PUT', path, { attended, sessionNumber: null, version }, { 'Idempotency-Key': randomUUID() });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const state = attended ? 'attended' : 'no_show';
    assert.equal((saved.body as Json).state, state);
    const mine = (await upcoming(f.browser)).find((a) => a.id === s.id)!;
    assert.deepEqual([mine.status, mine.seats[0].state], ['confirmed', state], 'still on the family’s list');
    await assertOpens(f.browser, s, 'recorded, and still running');
    await assertRefused(stranger.browser, s.id, 'another family');
    assert.ok((await secondsTo('end', s.id)) > 0, 'that was before the end');
    await secondsTo('end', s.id, true);
    await assertRefused(f.browser, s.id, 'recorded, at the end');
    assert.deepEqual(await joinLog(f.parent!.id, s.id), ['allowed', 'denied']);
  });

  it('case 3: no link while the seat waits for the clinic, or for an approved payment proof (§5.23)', async () => {
    const f = await family([free]);
    const waiting = await session([f], '5 minutes', { confirm: false });
    await assertRefused(f.browser, waiting.id, 'the seat waits for the clinic');
    const g = await family([paid]);
    const unpaid = await session([g], '5 minutes', { type: paid, confirm: false });
    assert.equal(((await upcoming(g.browser))[0]!.seats as Json[])[0]!.state, 'waiting_for_payment');
    await assertRefused(g.browser, unpaid.id, 'the seat waits for payment');
    await approveSeat(unpaid.seats[0]!);
    await assertOpens(g.browser, unpaid, 'once the clinic approved the proof');
  });

  it('case 3: no link for a face-to-face session, and the list gives it no join window', async () => {
    const f = await family();
    const s = await session([f], '5 minutes');
    const room = await owner.query<{ id: string }>('INSERT INTO lfh.room (name) VALUES ($1) RETURNING id', [`Room of ${MARK}`]);
    await owner.query("UPDATE lfh.appointment SET mode = 'face_to_face', room_id = $2 WHERE id = $1", [s.id, room.rows[0]!.id]);
    await assertRefused(f.browser, s.id, 'face-to-face');
    assert.deepEqual((await upcoming(f.browser)).map((a) => [a.id, a.mode, a.joinWindowMinutes]), [[s.id, 'face_to_face', null]]);
  });

  it('case 3: no link for a cancelled session, nor for a cancelled seat in one that goes on', async () => {
    const f = await family();
    const s = await session([f], '5 minutes');
    await assertOpens(f.browser, s, 'before it is cancelled');
    await owner.query("UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = $1", [s.id]);
    await assertRefused(f.browser, s.id, 'a cancelled session');

    const a = await family([dyad]);
    const b = await family([dyad]);
    const pair = await session([a, b], '5 minutes', { type: dyad, confirm: false });
    await approveSeat(pair.seats[0]!);
    await approveSeat(pair.seats[1]!);
    await assertOpens(a.browser, pair, 'both seats confirmed');
    await setSeat(pair.seats[0]!, 'cancelled');
    await assertRefused(a.browser, pair.id, 'a cancelled seat');
    await assertOpens(b.browser, pair, 'the other family is not affected');
  });

  it('case 3: a therapist with no link saved: the same 404, logged as refused', async () => {
    const f = await family();
    const s = await session([f], '5 minutes', { link: false });
    await assertRefused(f.browser, s.id, 'no link saved');
    assert.deepEqual(await joinLog(f.parent!.id, s.id), ['denied']);
  });

  it('case 3: the link of this one session comes before the therapist’s usual one (§7.6)', async () => {
    const f = await family();
    const s = await session([f], '5 minutes');
    const own = newLink();
    await owner.query('INSERT INTO lfh.meeting_link (appointment_id, url, updated_by_user_id) VALUES ($1, $2, $3)', [s.id, own, s.staff.id]);
    await assertOpens(f.browser, { id: s.id, url: own }, 'the session’s own link');
    await owner.query('DELETE FROM lfh.meeting_link WHERE appointment_id = $1', [s.id]);
    await assertOpens(f.browser, s, 'back to the usual link');
  });

  it('case 3: the window is the database’s setting: a new value changes the list, the page and the link (§5.11)', async () => {
    const f = await family();
    const s = await session([f], '40 minutes');
    const shown = async (): Promise<unknown[]> => [
      (await upcoming(f.browser))[0]!.joinWindowMinutes,
      ((await f.browser.get(`/portal/appointments/${s.id}`)).body as Json).joinWindowMinutes,
    ];
    try {
      await setWindow(10);
      assert.deepEqual(await shown(), [10, 10]);
      await assertRefused(f.browser, s.id, '40 minutes before, a 10-minute window');
      await setWindow(45);
      assert.deepEqual(await shown(), [45, 45]);
      await assertOpens(f.browser, s, '40 minutes before, a 45-minute window');
    } finally {
      await setWindow(windowMinutes);
    }
    assert.deepEqual(await shown(), [windowMinutes, windowMinutes]);
  });

  it('case 3: no other portal answer holds a link; the route takes no field and answers only to POST', async () => {
    const f = await family();
    const s = await session([f], '5 minutes');
    for (const path of ['/portal/appointments', `/portal/appointments/${s.id}`, '/portal/children', '/portal/me']) {
      const r = await f.browser.get(path);
      assert.equal(r.status, 200, path);
      assert.ok(!JSON.stringify(r.body).includes(MARK), `${path} holds no link`);
    }
    for (const extra of [{ appointmentId: s.id }, { override: true }, { url: 'https://example.invalid/x' }]) {
      assert.equal((await open(f.browser, s.id, extra)).status, 400, JSON.stringify(Object.keys(extra)));
    }
    assert.equal((await open(f.browser, 'abc')).status, 400);
    assert.equal((await f.browser.get(`/portal/appointments/${s.id}/zoom-link/open`)).status, 404, 'never a GET');
  });
});

describe('cases 1, 2 and 4: another family’s session, the shared Dyad, a pending link (SKILL.md §4.4)', () => {
  it('case 1 / case 3: Parent B opening Parent A’s running session by ID looks like not found; the refusal is logged', async () => {
    const a = await family();
    const b = await family();
    const s = await session([a], '5 minutes');
    await assertRefused(b.browser, s.id, 'another family’s session');
    assert.deepEqual(await joinLog(b.parent!.id, s.id), ['denied']);
    assert.deepEqual(await joinLog(b.parent!.id, NIL), ['not_found'], 'the log tells the two apart, the answer does not');
    await assertOpens(a.browser, s, 'Parent A’s own');
  });

  it('case 2 / case 3: in the shared Dyad, the family whose own seat is not paid gets no link, though the session is confirmed (§5.23)', async () => {
    const a = await family([dyad]);
    const b = await family([dyad]);
    const s = await session([a, b], '5 minutes', { type: dyad, confirm: false });
    await approveSeat(s.seats[0]!);
    const status = await owner.query<{ status: string }>('SELECT status::text AS status FROM lfh.appointment WHERE id = $1', [s.id]);
    assert.equal(status.rows[0]!.status, 'confirmed', 'Parent A’s seat confirmed the session');
    await assertOpens(a.browser, s, 'Parent A, paid');
    await assertRefused(b.browser, s.id, 'Parent B, not paid');
    await approveSeat(s.seats[1]!);
    await assertOpens(b.browser, s, 'Parent B once paid: the same link (§7.14)');
    const list = await upcoming(a.browser);
    assert.ok(!JSON.stringify(list).includes(b.firstName), 'case 2: nothing of Parent B’s child in Parent A’s list');
    assert.equal(list[0]!.joinWindowMinutes, windowMinutes);
  });

  it('case 3 / case 16: Parent A’s recorded seat in a running Dyad keeps only Parent A’s link; Parent B, not paid, gets none', async () => {
    const a = await family([dyad]);
    const b = await family([dyad]);
    const s = await session([a, b], '-10 minutes', { type: dyad, confirm: false });
    await approveSeat(s.seats[0]!);
    await owner.query("UPDATE lfh.appointment_participant SET status = 'no_show' WHERE id = $1", [s.seats[0]]);
    await assertOpens(a.browser, s, 'Parent A, recorded');
    await assertRefused(b.browser, s.id, 'Parent B, not paid');
  });

  it('case 3: a confirmed seat in a Dyad that is not complete yet gets no link: the session itself is not confirmed', async () => {
    const a = await family([dyad]);
    const s = await session([a], '5 minutes', { type: dyad, confirm: false });
    await approveSeat(s.seats[0]!);
    const shown = (await upcoming(a.browser))[0]!;
    assert.deepEqual([shown.status, (shown.seats as Json[])[0]!.state], ['pending', 'confirmed']);
    await assertRefused(a.browser, s.id, 'the own seat is confirmed, the session is not');
  });

  it('case 3: the booked contact’s link has ended: they get no Zoom link, and the child’s other linked parent still does (§7.4)', async () => {
    const booked = await family();
    const other = await family();
    await owner.query(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       VALUES ($1, $2, 'father', 'confirmed', $3, $3, now())`,
      [other.guardianId, booked.clientId, byUser],
    );
    const s = await session([booked], '5 minutes');
    await owner.query(
      `UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_at = now(), revoke_reason = 'other', revoked_by_user_id = $3
       WHERE guardian_id = $1 AND client_id = $2`,
      [booked.guardianId, booked.clientId, byUser],
    );
    await assertRefused(booked.browser, s.id, 'the contact whose link ended');
    await assertOpens(other.browser, s, 'the other linked parent');
  });

  it('case 4: a parent with only a pending link to the child gets no link, the same 404', async () => {
    const a = await family();
    const s = await session([a], '5 minutes');
    const other = await family();
    await owner.query(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id)
       VALUES ($1, $2, 'father', 'pending', $3)`,
      [other.guardianId, a.clientId, other.parent!.id],
    );
    await assertRefused(other.browser, s.id, 'a pending link');
    assert.deepEqual(await upcoming(other.browser), [], 'and the session is not in their list');
    await owner.query(
      `UPDATE lfh.guardian_client_link SET status = 'confirmed', confirmed_by_user_id = $3, confirmed_at = now()
       WHERE guardian_id = $1 AND client_id = $2`,
      [other.guardianId, a.clientId, byUser],
    );
    await assertOpens(other.browser, s, 'once the clinic confirms the link');
  });
});

describe('cases 10 and 11: who may call the route (SKILL.md §3.13, §4.3, §3.11)', () => {
  it('case 10: staff are refused on the parent route, also without their second step, although lfh.join_link() would answer them', async () => {
    const f = await family();
    const s = await session([f], '5 minutes');
    const accounts: Account[] = [
      s.staff,
      await createAccount(owner, 'coordinator', { recoveryCodes: 3 }),
      await createAccount(owner, 'admin', { recoveryCodes: 3 }),
    ];
    for (const account of accounts) {
      const r = await open(await signedIn(server, account), s.id);
      assert.equal(r.status, 403, account.role);
      assert.ok(!JSON.stringify(r.body).includes('example.invalid'), account.role);
      const half = new Browser(server);
      assert.equal((await half.signIn(account.email)).status, 200);
      assert.equal((await open(half, s.id)).status, 401, `${account.role} before the second step`);
      assert.deepEqual(await joinLog(account.id, s.id), [], `${account.role}: the database was never asked for the link`);
    }
  });

  it('case 11: signed out, a revoked session and a disabled account get 401 on the next tap', async () => {
    const f = await family();
    const s = await session([f], '5 minutes');
    await assertOpens(f.browser, s, 'signed in');
    assert.equal((await open(new Browser(server), s.id)).status, 401, 'no session');
    const other = await signedIn(server, f.parent!);
    const kept = f.browser.cookie;
    assert.ok((await f.browser.post('/auth/sign-out')).status < 300);
    f.browser.cookie = kept;
    assert.equal((await open(f.browser, s.id)).status, 401, 'the old cookie after sign-out');
    await owner.query("UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1", [f.parent!.id]);
    assert.equal((await open(other, s.id)).status, 401, 'a disabled account');
    assert.deepEqual(await joinLog(f.parent!.id, s.id), ['allowed'], 'only the signed-in tap reached the link');
  });

  it('case 10: a request from another site is refused before it is read (§3.12)', async () => {
    const f = await family();
    const s = await session([f], '5 minutes');
    const r = await fetch(`${server.base}/portal/appointments/${s.id}/zoom-link/open`, {
      method: 'POST',
      headers: { Origin: 'https://elsewhere.example.test', 'Content-Type': 'application/json', Cookie: `__Host-lfh_session=${f.browser.cookie}` },
      body: '{}',
    });
    assert.equal(r.status, 403);
    assert.deepEqual(await joinLog(f.parent!.id, s.id), []);
  });
});

describe('case 14: no Zoom link in a log, the change log or the outbox (SKILL.md §7.8, §7.11, §10.8)', () => {
  it('case 14: after allowed and refused taps, the links are only in lfh.meeting_link', async () => {
    const f = await family();
    const s = await session([f], '5 minutes');
    await assertOpens(f.browser, s, 'allowed');
    await setSeat(s.seats[0]!, 'cancelled');
    await assertRefused(f.browser, s.id, 'refused');
    const queued = Object.values(await notices(owner, s.id)).reduce((a, b) => a + b, 0);
    assert.ok(queued > 0, 'positive control: the outbox has this session’s emails');

    const logs = server.logs.join('\n');
    assert.ok(logs.includes('/zoom-link/open'), 'positive control: the route is in the request log');
    assert.ok(!logs.includes(MARK) && !logs.includes('example.invalid'), 'API log');
    assert.ok(!logs.includes(s.id), 'the log has the route’s pattern, not the session');
    const r = await owner.query<{ place: string; n: number }>(
      `SELECT place, count(*) FILTER (WHERE body LIKE $1)::int AS n FROM (
         SELECT 'audit.change_log' AS place, to_jsonb(t)::text AS body FROM audit.change_log t
         UNION ALL SELECT 'audit.access_log', to_jsonb(t)::text FROM audit.access_log t
         UNION ALL SELECT 'audit.auth_event', to_jsonb(t)::text FROM audit.auth_event t
         UNION ALL SELECT 'lfh.notification', to_jsonb(t)::text FROM lfh.notification t
         UNION ALL SELECT 'lfh.meeting_link', to_jsonb(t)::text FROM lfh.meeting_link t) x GROUP BY place`,
      [`%${MARK}-%`],
    );
    const found = (table: string): number => r.rows.find((x) => x.place === table)?.n ?? 0;
    for (const table of ['audit.change_log', 'audit.access_log', 'audit.auth_event', 'lfh.notification']) {
      assert.equal(found(table), 0, table);
    }
    assert.ok((found('lfh.meeting_link')) > 0, 'positive control: the search finds the links where they belong');
  });
});
