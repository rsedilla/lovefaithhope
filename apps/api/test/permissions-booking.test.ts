import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import type pg from 'pg';
import { CONTROLLERS } from '../src/app.js';
import { routeRules } from '../src/common/access.js';
import { type Account, type Answer, Browser, createAccount } from './auth-kit.js';
import {
  type Family,
  type Json,
  type MadeType,
  NIL,
  appointmentRow,
  giveConsent,
  grantEligibility,
  makeFamily,
  makeTherapist,
  makeType,
  FIRST_SHARE,
  nextStart,
  notices,
  seatRows,
  send,
  startSlotsAt,
} from './booking-kit.js';
import * as SQL from '../src/booking/booking.sql.js';
import { type TestServer, loginPool, ownerPool, startServer } from './helpers.js';
import { type CalendarStaff, at, manilaDate, setUsualLink, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases Increment 3 touches, through HTTP: 1, 2, 4 (a parent reaches
// only the own child and seat), 3 (no booking answer holds a link), 5 (a therapist reaches only the own calendar
// and caseload, and adding a seat never widens it), 6 and 7 (concurrent requests), 9 (what a parent can never
// write), 10 and 11 (every new route is guarded), 12 (Idempotency-Key) and 14 (logs). Each test names its case.
// The cast is made for this file (booking-kit.ts): Parent A (child A1), Parent B (child B1), Parent C (pending
// link), Therapist 1, Therapist 2, Coordinator, Admin. Synthetic data and example.invalid links only (§1.3).

let server: TestServer;
let owner: pg.Pool;
let plain: MadeType;
let paid: MadeType;
let solo: MadeType; // delivered by Therapist 1 only
let pair: MadeType; // the shared Dyad's type
let t1: CalendarStaff;
let t2: CalendarStaff;
let admin: CalendarStaff;
let coordinator: Account;
let famA: Family;
let famB: Family;
let famC: Family;
let b1: Browser;
let b2: Browser;
let boss: Browser;
let desk: Browser;
let parentA: Browser;
let parentB: Browser;
let parentC: Browser;
let dyadId: string;

const T1_USUAL = 'https://example.invalid/j/t1-booking-7701?pwd=synthetic-secret-booking';

const staffBody = (f: Family, type: MadeType, extra: Json = {}): Json => ({
  clientId: f.clientId,
  guardianId: f.guardianId,
  bookingTypeId: type.id,
  mode: 'face_to_face',
  start: nextStart(),
  ...extra,
});
const portalBody = (f: Family, type: MadeType, extra: Json = {}): Json => ({
  clientId: f.clientId,
  bookingTypeId: type.id,
  mode: 'face_to_face',
  start: nextStart(),
  ...extra,
});
const bookFor = (b: Browser, who: string, body: Json, key?: string | null) => send(b, `/staff/therapists/${who}/appointments`, body, key);

function assertLooksNotFound(answer: Answer, missing: Answer, what: string): void {
  assert.equal(answer.status, 404, `${what}: ${JSON.stringify(answer.body)}`);
  const pick = (a: Answer) => ({ code: a.body?.code, title: a.body?.title, detail: a.body?.detail, type: a.body?.type });
  assert.deepEqual(pick(answer), pick(missing), what);
}

async function accessRows(userId: string, outcome: string, column: 'appointment_id' | 'client_id', id: string): Promise<number> {
  const sql =
    column === 'appointment_id'
      ? 'SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND outcome = $2::audit.access_outcome AND appointment_id = $3'
      : 'SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND outcome = $2::audit.access_outcome AND client_id = $3';
  return (await owner.query(sql, [userId, outcome, id])).rowCount ?? 0;
}

before(async () => {
  startSlotsAt(FIRST_SHARE);
  server = await startServer();
  owner = ownerPool();
  plain = await makeType(owner);
  paid = await makeType(owner, { pay: true });
  solo = await makeType(owner);
  pair = await makeType(owner, { maxClients: 2, mode: 'coordinator_only' });
  t1 = await makeTherapist(owner, 'therapist', [plain, solo, pair, paid]);
  t2 = await makeTherapist(owner, 'therapist', [plain]);
  admin = await makeTherapist(owner, 'admin', [plain]);
  coordinator = await createAccount(owner, 'coordinator', { recoveryCodes: 12 });
  await setUsualLink(owner, t1, T1_USUAL);
  famA = await makeFamily(owner);
  famB = await makeFamily(owner);
  famC = await makeFamily(owner, { link: 'pending' });
  await grantEligibility(owner, famA, plain, t1.id); // A1 is on Therapist 1's caseload, B1 on nobody's
  for (const t of [plain, solo, paid, pair]) {
    await giveConsent(owner, famA, t);
    await giveConsent(owner, famB, t);
  }
  // The shared Dyad with Therapist 1, far ahead, written as the seed writes its own.
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const a = await c.query<{ id: string }>(
      `INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
       VALUES ($1, $2, 'online', tstzrange($3::timestamptz, $3::timestamptz + interval '60 minutes'), $4) RETURNING id`,
      [pair.id, t1.therapistId, at(manilaDate(27), '11:00'), coordinator.id],
    );
    dyadId = a.rows[0]!.id;
    await c.query('SELECT lfh.lock_booking_clients($1::uuid[])', [[famA.clientId, famB.clientId]]);
    await c.query(
      `INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
       SELECT $1, f.client_id, f.guardian_id, $2, tc.id
       FROM unnest($3::uuid[], $4::uuid[]) AS f(client_id, guardian_id)
       JOIN lfh.telepractice_consent tc ON tc.client_id = f.client_id AND tc.booking_type_id = $5`,
      [dyadId, coordinator.id, [famA.clientId, famB.clientId], [famA.guardianId, famB.guardianId], pair.id],
    );
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
  b1 = await signedIn(server, t1);
  b2 = await signedIn(server, t2);
  boss = await signedIn(server, admin);
  desk = await signedIn(server, coordinator);
  parentA = await signedIn(server, famA.parent!);
  parentB = await signedIn(server, famB.parent!);
  parentC = await signedIn(server, famC.parent!);
});
after(async () => {
  await owner.end();
  await server.close();
});

describe('case 1: Parent A reaches only their own child and appointments (SKILL.md §1.1, §4.4, §4.6)', () => {
  it('case 1: Parent B’s child in the URL, the query or the body looks like a child that doesn’t exist, and is logged', async () => {
    const day = manilaDate(6);
    const slots = (client: string) => `/portal/booking/slots?clientId=${client}&bookingTypeId=${plain.id}&mode=online&from=${day}&to=${day}`;
    assertLooksNotFound(await parentA.get(`/portal/clients/${famB.clientId}/services`), await parentA.get(`/portal/clients/${NIL}/services`), 'services');
    assertLooksNotFound(await parentA.get(slots(famB.clientId)), await parentA.get(slots(NIL)), 'slots');
    const before = await accessRows(famA.parent!.id, 'denied', 'client_id', famB.clientId);
    const tried = await send(parentA, '/portal/appointments', portalBody(famB, plain));
    const missing = await send(parentA, '/portal/appointments', { ...portalBody(famB, plain), clientId: NIL });
    assertLooksNotFound(tried, missing, 'book');
    assert.equal(await accessRows(famA.parent!.id, 'denied', 'client_id', famB.clientId), before + 1, 'the refusal is logged (§10.5)');
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment WHERE created_by_user_id = $1', [famA.parent!.id])).rowCount, 0);
    assert.ok(!JSON.stringify([tried.body]).includes(famB.firstName));
  });

  it('case 1: Parent A cannot move or cancel Parent B’s appointment by its ID; nothing changes', async () => {
    const made = await send(parentB, '/portal/appointments', portalBody(famB, plain));
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = (made.body as Json).id as string;
    const move = await send(parentA, `/portal/appointments/${id}/move`, { start: nextStart() });
    assertLooksNotFound(move, await send(parentA, `/portal/appointments/${NIL}/move`, { start: nextStart() }), 'move');
    const cancel = await send(parentA, `/portal/appointments/${id}/cancel`, {});
    assertLooksNotFound(cancel, await send(parentA, `/portal/appointments/${NIL}/cancel`, {}), 'cancel');
    const row = (await appointmentRow(owner, id))!;
    assert.equal(row.status, 'pending');
    assert.equal(row.revision, 1);
    assert.equal(await accessRows(famA.parent!.id, 'denied', 'appointment_id', id), 2);
  });
});

describe('case 2: in the shared Dyad a parent sees and changes only their own seat (SKILL.md §4.6, §5.15)', () => {
  it('case 2: staff see each family’s own seat ID; Parent A never sees Parent B’s', async () => {
    const r = await desk.get(`/staff/appointments/${dyadId}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const want = (await seatRows(owner, dyadId)).map((s) => [s.id, s.client_id, s.guardian_id]);
    assert.equal(want.length, 2);
    assert.deepEqual((r.body as Json).seats.map((s: Json) => [s.seatId, s.clientId, s.guardianId]), want);
    const own = await parentA.get(`/portal/appointments/${dyadId}`);
    assert.equal(own.status, 200);
    for (const [seatId] of want.filter(([, client]) => client !== famA.clientId)) assert.ok(!JSON.stringify(own.body).includes(seatId!), 'Parent B’s seat');
  });

  it('case 2 and 9: Parent A cannot move or cancel the Dyad, and the answer names no one from the other family', async () => {
    for (const [path, body] of [
      [`/portal/appointments/${dyadId}/move`, { start: nextStart() }],
      [`/portal/appointments/${dyadId}/cancel`, {}],
    ] as const) {
      const r = await send(parentA, path, body);
      assert.equal(r.status, 409, `${path}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body?.code, 'contact_clinic');
      const text = JSON.stringify(r.body);
      assert.ok(!text.includes(famB.firstName) && !text.includes(famB.clientId) && !text.includes(famB.guardianName));
    }
    const row = (await appointmentRow(owner, dyadId))!;
    assert.equal(row.revision, 1);
    assert.deepEqual((await seatRows(owner, dyadId)).map((s) => s.status), ['pending', 'pending']);
  });
});

describe('case 1, 2 and 5: the booking statements name their own scope (SKILL.md §1.1, §4.2, §4.4)', () => {
  // Row-level security refuses these reads and writes as well, so through HTTP a missing scope in the statement
  // would not show (cases 1, 2 and 5 above and below prove the answer). This keeps the first of the two checks
  // in the statement itself, so access never rests on row-level security alone.
  const count = (sql: string, part: string): number => sql.split(part).length - 1;

  it('case 1 and 2: a parent’s read, move and cancel ask lfh.can_see_appointment(); the seats ask lfh.can_see_client()', () => {
    for (const [name, sql] of [
      ['PORTAL_APPOINTMENT', SQL.PORTAL_APPOINTMENT],
      ['PORTAL_MOVE', SQL.PORTAL_MOVE],
      ['PORTAL_CANCEL', SQL.PORTAL_CANCEL],
      ['PORTAL_SLOT_FREE', SQL.PORTAL_SLOT_FREE],
    ] as const) {
      assert.match(sql, /WHERE a\.id = \$1::uuid AND lfh\.can_see_appointment\(a\.id\)/, name);
    }
    assert.match(SQL.PORTAL_APPOINTMENT, /WHERE p\.appointment_id = a\.id AND lfh\.can_see_client\(p\.client_id\)/, 'only the family’s own seat');
    for (const [name, sql] of [
      ['PORTAL_SERVICES', SQL.PORTAL_SERVICES],
      ['PORTAL_BOOKABLE', SQL.PORTAL_BOOKABLE],
      ['CONSENT_INSERT', SQL.CONSENT_INSERT],
    ] as const) {
      assert.equal(count(sql, 'lfh.can_see_client($1::uuid)'), 1, name);
    }
    assert.equal(count(SQL.CONSENT_IN_FORCE, 'lfh.can_see_client(tc.client_id)'), 1, 'CONSENT_IN_FORCE');
  });

  it('case 5: the family list, the family pair and the services of a client ask lfh.can_see_client()', () => {
    assert.equal(count(SQL.FAMILIES, 'lfh.can_see_client(c.id)'), 2, 'both sub-queries of FAMILIES');
    assert.equal(count(SQL.FAMILY_PAIR, 'lfh.can_see_client(c.id)'), 1, 'FAMILY_PAIR');
    assert.equal(count(SQL.STAFF_SERVICES, 'lfh.can_see_client($2::uuid)'), 1, 'STAFF_SERVICES');
    for (const [name, sql] of [
      ['STAFF_APPOINTMENT', SQL.STAFF_APPOINTMENT],
      ['STAFF_MOVE', SQL.STAFF_MOVE],
      ['STAFF_CANCEL', SQL.STAFF_CANCEL],
    ] as const) {
      assert.match(sql, /WHERE a\.id = \$1::uuid AND \(lfh\.is_office\(\) OR a\.therapist_id = lfh\.actor_therapist_id\(\)\)/, name);
    }
    assert.match(SQL.INVITE_EXPIRY, /AND lfh\.is_office\(\)/);
  });

  it('case 1, 2 and 5: lfh_app may run both helpers, and they answer false for no actor and for an unknown ID', async () => {
    const app = loginPool('lfh_app');
    try {
      const granted = await app.query<{ a: boolean; c: boolean }>(
        `SELECT has_function_privilege('lfh.can_see_appointment(uuid)', 'EXECUTE') AS a,
                has_function_privilege('lfh.can_see_client(uuid)', 'EXECUTE') AS c`,
      );
      assert.deepEqual(granted.rows[0], { a: true, c: true });
      const none = await app.query<{ a: boolean; c: boolean }>('SELECT lfh.can_see_appointment($1::uuid) AS a, lfh.can_see_client($2::uuid) AS c', [
        dyadId,
        famA.clientId,
      ]);
      assert.deepEqual(none.rows[0], { a: false, c: false }, 'no actor: nothing');
      // As Parent A, directly on the app login: the own child and the shared Dyad, never Parent B’s child or session.
      const made = await send(parentB, '/portal/appointments', portalBody(famB, plain));
      assert.equal(made.status, 201, JSON.stringify(made.body));
      const c = await app.connect();
      try {
        await c.query('BEGIN');
        await c.query("SELECT set_config('app.user_id', $1, true), set_config('app.role', 'parent', true), set_config('app.request_id', 'test', true)", [
          famA.parent!.id,
        ]);
        const seen = await c.query<{ own: boolean; other: boolean; dyad: boolean; theirs: boolean; missing: boolean }>(
          `SELECT lfh.can_see_client($1::uuid) AS own, lfh.can_see_client($2::uuid) AS other, lfh.can_see_appointment($3::uuid) AS dyad,
                  lfh.can_see_appointment($4::uuid) AS theirs, lfh.can_see_appointment($5::uuid) AS missing`,
          [famA.clientId, famB.clientId, dyadId, (made.body as Json).id, NIL],
        );
        assert.deepEqual(seen.rows[0], { own: true, other: false, dyad: true, theirs: false, missing: false });
        // The statement itself, in the Dyad: one seat, Parent A’s own (case 2).
        const dyad = await c.query<{ seats: Json[] }>(SQL.PORTAL_APPOINTMENT, [dyadId]);
        assert.deepEqual(dyad.rows[0]!.seats.map((x) => x.clientId), [famA.clientId]);
        assert.equal((await c.query(SQL.PORTAL_APPOINTMENT, [(made.body as Json).id])).rowCount, 0);
        assert.equal((await c.query(SQL.PORTAL_CANCEL, [(made.body as Json).id])).rowCount, 0);
        assert.equal((await c.query(SQL.PORTAL_MOVE, [(made.body as Json).id, at(manilaDate(9), '10:00')])).rowCount, 0);
      } finally {
        await c.query('ROLLBACK').catch(() => undefined);
        c.release();
      }
      assert.equal((await appointmentRow(owner, (made.body as Json).id))!.status, 'pending');
    } finally {
      await app.end();
    }
  });
});

describe('case 3: no booking answer holds a meeting link (SKILL.md §7.4, §7.8)', () => {
  it('case 3: booking, reading, moving and cancelling an online session answer without any link, for staff and parent', async () => {
    const answers: Answer[] = [];
    const made = await send(parentA, '/portal/appointments', portalBody(famA, solo, { mode: 'online' }));
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = (made.body as Json).id as string;
    answers.push(made, await b1.get(`/staff/appointments/${id}`));
    answers.push(await send(b1, `/staff/appointments/${id}/move`, { start: nextStart() }));
    answers.push(await send(parentA, `/portal/appointments/${id}/move`, { start: nextStart() }));
    answers.push(await send(parentA, `/portal/appointments/${id}/cancel`, {}));
    const staffMade = await bookFor(b1, 'me', staffBody(famA, plain, { mode: 'online' }));
    assert.equal(staffMade.status, 201, JSON.stringify(staffMade.body));
    answers.push(staffMade, await send(b1, `/staff/appointments/${(staffMade.body as Json).id}/cancel`, { reason: 'other' }));
    for (const a of answers) {
      assert.ok(a.status < 300, JSON.stringify(a.body));
      const text = JSON.stringify(a.body);
      assert.ok(!text.includes('example.invalid') && !/https?:/.test(text) && !text.includes('synthetic-secret'), text);
      assert.equal(a.headers.get('cache-control'), 'no-store');
    }
  });
});

describe('case 4: a parent with only a pending link books nothing for that child (SKILL.md §3.20)', () => {
  it('case 4: services, slots and booking all look like "not found"', async () => {
    const day = manilaDate(6);
    assertLooksNotFound(await parentC.get(`/portal/clients/${famC.clientId}/services`), await parentC.get(`/portal/clients/${NIL}/services`), 'services');
    const slots = await parentC.get(`/portal/booking/slots?clientId=${famC.clientId}&bookingTypeId=${plain.id}&mode=online&from=${day}&to=${day}`);
    assert.equal(slots.status, 404);
    const tried = await send(parentC, '/portal/appointments', portalBody(famC, plain));
    assert.equal(tried.status, 404);
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [famC.clientId])).rowCount, 0);
  });
});

describe('case 5: Therapist 2 reaches only their own calendar and caseload (SKILL.md §4.2, §4.4)', () => {
  let t1Session: string;

  before(async () => {
    const r = await bookFor(b1, 'me', staffBody(famA, plain));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    t1Session = (r.body as Json).id as string;
  });

  it('case 5: Therapist 2 cannot read, move or cancel Therapist 1’s session; each try is logged as denied', async () => {
    const read = await b2.get(`/staff/appointments/${t1Session}`);
    assertLooksNotFound(read, await b2.get(`/staff/appointments/${NIL}`), 'read');
    const move = await send(b2, `/staff/appointments/${t1Session}/move`, { start: nextStart() });
    assertLooksNotFound(move, await send(b2, `/staff/appointments/${NIL}/move`, { start: nextStart() }), 'move');
    const cancel = await send(b2, `/staff/appointments/${t1Session}/cancel`, { reason: 'other' });
    assertLooksNotFound(cancel, await send(b2, `/staff/appointments/${NIL}/cancel`, { reason: 'other' }), 'cancel');
    assert.equal(await accessRows(t2.id, 'denied', 'appointment_id', t1Session), 3);
    const row = (await appointmentRow(owner, t1Session))!;
    assert.equal(row.status, 'confirmed');
    assert.equal(row.revision, 1);
    assert.ok(!JSON.stringify([read.body, move.body, cancel.body]).includes(famA.firstName));
    // The key of a refused request is not kept.
    assert.equal((await owner.query('SELECT 1 FROM lfh.idempotency_key WHERE user_id = $1', [t2.id])).rowCount, 0);
  });

  it('case 5: Therapist 2 cannot book into Therapist 1’s calendar, nor read its free times or a client through it', async () => {
    const day = manilaDate(6);
    await grantEligibility(owner, famB, plain, t2.id); // B1 is on Therapist 2's caseload from here on
    const tried = await bookFor(b2, t1.therapistId, staffBody(famB, plain));
    assertLooksNotFound(tried, await bookFor(b2, NIL, staffBody(famB, plain)), 'book');
    const slots = (who: string) => `/staff/therapists/${who}/free-slots?bookingTypeId=${plain.id}&mode=online&from=${day}&to=${day}`;
    assertLooksNotFound(await b2.get(slots(t1.therapistId)), await b2.get(slots(NIL)), 'slots');
    const services = (who: string) => `/staff/therapists/${who}/clients/${famB.clientId}/services?guardianId=${famB.guardianId}`;
    assertLooksNotFound(await b2.get(services(t1.therapistId)), await b2.get(services(NIL)), 'services');
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment WHERE therapist_id = $1 AND created_by_user_id = $2', [t1.therapistId, t2.id])).rowCount, 0);
  });

  it('case 5: a session names its own therapist, so the office moves it by that calendar; Therapist 2 gets neither', async () => {
    const made = await bookFor(b1, 'me', staffBody(famA, plain));
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = (made.body as Json).id as string;
    const seen = await desk.get(`/staff/appointments/${id}`);
    assert.equal((seen.body as Json).therapistId, t1.therapistId);
    const day = manilaDate(6);
    const slots = (who: string) => `/staff/therapists/${who}/free-slots?bookingTypeId=${plain.id}&mode=online&from=${day}&to=${day}`;
    assert.equal((await desk.get(slots('me'))).status, 404, 'the coordinator has no calendar of their own');
    assert.equal((await desk.get(slots(t1.therapistId))).status, 200);
    assertLooksNotFound(await b2.get(`/staff/appointments/${id}`), await b2.get(`/staff/appointments/${NIL}`), 'the session');
  });

  it('case 5: Therapist 2 cannot make a client visible by adding a seat for a client not on their caseload', async () => {
    const stranger = await makeFamily(owner); // on nobody's caseload
    const missing = await bookFor(b2, 'me', { ...staffBody(stranger, plain), clientId: NIL });
    const tried = await bookFor(b2, 'me', staffBody(stranger, plain));
    assertLooksNotFound(tried, missing, 'a seat for a client not on the caseload');
    assert.ok(!JSON.stringify(tried.body).includes(stranger.firstName));
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [stranger.clientId])).rowCount, 0);
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment WHERE therapist_id = $1 AND created_by_user_id = $2', [t2.therapistId, t2.id])).rowCount, 0, 'no empty session is left behind');
    assert.equal(await accessRows(t2.id, 'denied', 'client_id', stranger.clientId), 1);
    // The client is as invisible as before: not in the list, no services, and still no booking.
    const list = (await b2.post('/staff/booking/families/search', { q: stranger.firstName })).body as Json;
    assert.deepEqual(list.families, []);
    assert.equal((await b2.get(`/staff/therapists/me/clients/${stranger.clientId}/services?guardianId=${stranger.guardianId}`)).status, 404);
    assert.equal((await bookFor(b2, 'me', staffBody(stranger, plain))).status, 404);
    // Therapist 1's client A1 is not on Therapist 2's caseload either.
    assert.equal((await bookFor(b2, 'me', staffBody(famA, plain))).status, 404);
    assert.deepEqual(((await b2.post('/staff/booking/families/search', { q: famA.firstName })).body as Json).families, []);
  });

  it('case 5: a therapist books a client who is on their own caseload, in their own calendar', async () => {
    const list = (await b2.post('/staff/booking/families/search', { q: famB.firstName })).body as Json;
    assert.deepEqual(list.families.map((f: Json) => f.guardianId), [famB.guardianId]);
    const r = await bookFor(b2, 'me', staffBody(famB, plain));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await appointmentRow(owner, (r.body as Json).id))!.therapist_id, t2.therapistId);
  });
});

describe('case 6: two bookings for the same therapist and time, at the same moment (SKILL.md §6.1, §6.11)', () => {
  it('case 6: two staff accounts, sent concurrently: exactly one 201 and one 409 slot_taken, one session saved', async () => {
    for (let round = 0; round < 4; round += 1) {
      const [x, y] = [await makeFamily(owner), await makeFamily(owner)];
      const start = nextStart();
      const answers = await Promise.all([
        bookFor(boss, t1.therapistId, staffBody(x, plain, { start })),
        bookFor(desk, t1.therapistId, staffBody(y, plain, { start })),
      ]);
      assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409], JSON.stringify(answers.map((a) => a.body)));
      const lost = answers.find((a) => a.status === 409)!;
      assert.equal(lost.body?.code, 'slot_taken');
      assert.ok(!JSON.stringify(lost.body).includes(x.firstName) && !JSON.stringify(lost.body).includes(y.firstName));
      const saved = await owner.query("SELECT 1 FROM lfh.appointment WHERE therapist_id = $1 AND lower(slot) = $2 AND status <> 'cancelled'", [
        t1.therapistId,
        start,
      ]);
      assert.equal(saved.rowCount, 1);
      const seats = await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = ANY($1::uuid[])', [[x.clientId, y.clientId]]);
      assert.equal(seats.rowCount, 1, 'the loser left no seat');
    }
  });

  it('case 6: two parents pick the same time, sent concurrently: one books, the other gets 409 slot_taken', async () => {
    for (let round = 0; round < 3; round += 1) {
      const start = nextStart();
      const answers = await Promise.all([
        send(parentA, '/portal/appointments', portalBody(famA, solo, { start })),
        send(parentB, '/portal/appointments', portalBody(famB, solo, { start })),
      ]);
      assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409], JSON.stringify(answers.map((a) => a.body)));
      assert.equal(answers.find((a) => a.status === 409)!.body?.code, 'slot_taken');
      const saved = await owner.query("SELECT 1 FROM lfh.appointment WHERE therapist_id = $1 AND lower(slot) = $2 AND status <> 'cancelled'", [
        t1.therapistId,
        start,
      ]);
      assert.equal(saved.rowCount, 1);
    }
  });
});

describe('case 7: the same child in two overlapping appointments (SKILL.md §6.3)', () => {
  it('case 7: two therapists’ calendars, the same child and time, sent concurrently: one 201, one 409 child_already_booked', async () => {
    for (let round = 0; round < 4; round += 1) {
      const f = await makeFamily(owner);
      await giveConsent(owner, f, plain);
      const start = nextStart();
      const answers = await Promise.all([
        bookFor(boss, t1.therapistId, staffBody(f, plain, { start, mode: 'online' })),
        bookFor(desk, t2.therapistId, staffBody(f, plain, { start: start.replace(':00:00+', ':30:00+'), mode: 'online' })),
      ]);
      assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409], JSON.stringify(answers.map((a) => a.body)));
      assert.equal(answers.find((a) => a.status === 409)!.body?.code, 'child_already_booked');
      const seats = await owner.query("SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1 AND status <> 'cancelled'", [f.clientId]);
      assert.equal(seats.rowCount, 1);
      const sessions = await owner.query(
        "SELECT 1 FROM lfh.appointment a WHERE a.created_by_user_id = ANY($1::uuid[]) AND a.slot && tstzrange($2::timestamptz, $2::timestamptz + interval '90 minutes') AND a.status <> 'cancelled'",
        [[admin.id, coordinator.id], start],
      );
      assert.equal(sessions.rowCount, 1, 'the loser left no empty session');
    }
  });

  it('case 7: a parent and the office book the same child at the same moment: only one seat', async () => {
    const start = nextStart();
    const answers = await Promise.all([
      send(parentA, '/portal/appointments', portalBody(famA, solo, { start, mode: 'online' })),
      bookFor(desk, t2.therapistId, staffBody(famA, plain, { start, mode: 'online' })),
    ]);
    assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409], JSON.stringify(answers.map((a) => a.body)));
    assert.equal(answers.find((a) => a.status === 409)!.body?.code, 'child_already_booked');
  });
});

describe('case 9: what a parent can never write (SKILL.md §5.15, §5.17, §11.6)', () => {
  it('case 9: a parent’s booking cannot name a therapist, a room, a status, an override or who booked: each is a 400', async () => {
    const forbidden: Json[] = [
      { therapistId: t2.therapistId },
      { therapist_id: t2.therapistId },
      { roomId: NIL },
      { room_id: NIL },
      { status: 'confirmed' },
      { override_rules: ['prerequisite'] },
      { overrideRules: ['prerequisite'] },
      { rule_override_reason: 'clinic_decision' },
      { exception: { reason: 'clinic_decision' } },
      { created_by_user_id: admin.id },
      { booked_by_user_id: admin.id },
      { bookedByUserId: admin.id },
      { guardianId: famB.guardianId },
      { consentRecorded: true },
      { end: at(manilaDate(9), '18:00') },
    ];
    for (const extra of forbidden) {
      const r = await send(parentA, '/portal/appointments', { ...portalBody(famA, plain), ...extra });
      assert.equal(r.status, 400, JSON.stringify(extra));
      assert.equal(r.body?.code, 'validation_failed');
    }
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment WHERE created_by_user_id = $1 AND booking_type_id = $2', [famA.parent!.id, plain.id])).rowCount, 0);
  });

  it('case 9: what the parent’s booking saved: the parent as creator and booker, pending, no override, the database’s room and length', async () => {
    const r = await send(parentA, '/portal/appointments', portalBody(famA, plain));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id = (r.body as Json).id as string;
    const row = (await appointmentRow(owner, id))!;
    assert.equal(row.created_by_user_id, famA.parent!.id);
    assert.equal(row.status, 'pending');
    assert.equal(row.override_rules, '{}');
    assert.equal(row.minutes, 60);
    const seat = (await seatRows(owner, id))[0]!;
    assert.equal(seat.booked_by_user_id, famA.parent!.id);
    assert.equal(seat.guardian_id, famA.guardianId);
    assert.equal(seat.status, 'pending');
    assert.equal(seat.override_rules, '{}');
    assert.equal(seat.rule_override_reason, null);

    // After booking: only the time, or a cancel. A move or cancel body with anything else is a 400.
    for (const extra of [{ mode: 'online' }, { therapistId: t2.therapistId }, { roomId: NIL }, { status: 'confirmed' }, { override_rules: ['duration'] }]) {
      const m = await send(parentA, `/portal/appointments/${id}/move`, { start: nextStart(), ...extra });
      assert.equal(m.status, 400, JSON.stringify(extra));
    }
    for (const extra of [{ status: 'completed' }, { reason: 'other' }, { cancellation_reason: 'clinic_declined' }, { cancelled_by_user_id: admin.id }]) {
      const c = await send(parentA, `/portal/appointments/${id}/cancel`, extra);
      assert.equal(c.status, 400, JSON.stringify(extra));
    }
    // The cancel body is a DTO with no field (PortalCancelDto, §11.6): a reason of any kind, or a list, is a 400 too.
    for (const extra of [{ reason: 'parent_request' }, { reason: null }, { reason: '' }, [], [{}]]) {
      const c = await send(parentA, `/portal/appointments/${id}/cancel`, extra);
      assert.equal(c.status, 400, JSON.stringify(extra));
      assert.equal(c.body?.code, 'validation_failed', JSON.stringify(extra));
    }
    const still = (await appointmentRow(owner, id))!;
    assert.equal(still.status, 'pending');
    assert.equal(still.revision, 1);
    assert.equal(still.therapist_id, row.therapist_id);
    assert.equal(still.mode, 'face_to_face');
    assert.equal(still.room_id, row.room_id);
    // The move changes the time only; the cancel records the parent's own request.
    assert.equal((await send(parentA, `/portal/appointments/${id}/move`, { start: nextStart() })).status, 200);
    const moved = (await appointmentRow(owner, id))!;
    assert.equal(moved.therapist_id, row.therapist_id);
    assert.equal(moved.room_id, row.room_id);
    assert.equal(moved.mode, 'face_to_face');
    assert.equal(moved.status, 'pending');
    assert.equal((await send(parentA, `/portal/appointments/${id}/cancel`, {})).status, 200);
    assert.equal((await appointmentRow(owner, id))!.cancellation_reason, 'parent_request');
  });

  it('case 9: a parent’s booking of a service that needs payment stays pending whatever the clinic setting says (§5.23)', async () => {
    await owner.query('UPDATE lfh.clinic_setting SET parent_bookings_start_pending = false');
    try {
      const r = await send(parentA, '/portal/appointments', portalBody(famA, paid));
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal((await seatRows(owner, (r.body as Json).id))[0]!.status, 'pending');
      assert.equal((await appointmentRow(owner, (r.body as Json).id))!.status, 'pending');
    } finally {
      await owner.query('UPDATE lfh.clinic_setting SET parent_bookings_start_pending = true');
    }
  });
});

// The /portal/children routes: permissions-children.test.ts.
describe('case 10 and 11: every booking route is guarded (SKILL.md §3.13, §4.3)', () => {
  const STAFF = [
    'POST /staff/booking/families/search',
    'GET /staff/therapists/:therapistId/clients/:clientId/services',
    'GET /staff/therapists/:therapistId/free-slots',
    'POST /staff/therapists/:therapistId/appointments',
    'GET /staff/appointments/:appointmentId',
    'POST /staff/appointments/:appointmentId/move',
    'POST /staff/appointments/:appointmentId/cancel',
  ];
  const PORTAL = [
    'GET /portal/appointments',
    'GET /portal/appointments/:appointmentId',
    'GET /portal/appointments/:appointmentId/free-slots',
    'GET /portal/clients/:clientId/services',
    'GET /portal/booking/slots',
    'POST /portal/appointments',
    'POST /portal/appointments/:appointmentId/move',
    'POST /portal/appointments/:appointmentId/cancel',
    'POST /portal/appointments/:appointmentId/zoom-link/open',
  ];

  it('case 10: the staff booking routes are staff routes, the invite is office only, the portal routes are parent only', () => {
    const rules = routeRules(CONTROLLERS).map((r) => ({ ...r, name: `${RequestMethod[r.method]} ${r.path}` }));
    const rolesOf = (name: string) => {
      const rule = rules.find((r) => r.name === name);
      assert.ok(rule, name);
      assert.equal(rule.isPublic, false, name);
      assert.equal(rule.stages, null, name);
      return [...(rule.roles ?? [])].sort();
    };
    for (const name of STAFF) {
      assert.deepEqual(rolesOf(name), ['admin', 'coordinator', 'therapist'], name);
    }
    assert.deepEqual(rolesOf('POST /staff/guardians/:guardianId/invite'), ['admin', 'coordinator']);
    for (const name of PORTAL) {
      assert.deepEqual(rolesOf(name), ['parent'], name);
    }
    const booking = rules.filter((r) => r.route.startsWith('StaffBookingController.') || r.route.startsWith('PortalBookingController.'));
    assert.equal(booking.length, STAFF.length + 1 + PORTAL.length, 'every booking route is listed in this test');
  });

  it('case 10 and 11: a parent on staff routes, staff on portal routes, a step-1 staff session and no session are all refused, with real IDs', async () => {
    const made = await bookFor(boss, 'me', staffBody(famB, plain));
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = (made.body as Json).id as string;
    const day = manilaDate(6);
    const staffCalls: [string, string, unknown?][] = [
      ['POST', '/staff/booking/families/search', { q: famB.firstName }],
      ['GET', `/staff/therapists/${admin.therapistId}/clients/${famB.clientId}/services?guardianId=${famB.guardianId}`],
      ['GET', `/staff/therapists/${admin.therapistId}/free-slots?bookingTypeId=${plain.id}&mode=online&from=${day}&to=${day}`],
      ['POST', `/staff/therapists/${admin.therapistId}/appointments`, staffBody(famB, plain)],
      ['GET', `/staff/appointments/${id}`],
      ['POST', `/staff/appointments/${id}/move`, { start: nextStart() }],
      ['POST', `/staff/appointments/${id}/cancel`, { reason: 'other' }],
      ['POST', `/staff/guardians/${famB.guardianId}/invite`],
    ];
    const portalCalls: [string, string, unknown?][] = [
      ['GET', '/portal/children'],
      ['GET', '/portal/appointments'],
      ['GET', `/portal/appointments/${id}`],
      ['GET', `/portal/appointments/${id}/free-slots?from=${day}&to=${day}`],
      ['GET', `/portal/clients/${famB.clientId}/services`],
      ['GET', `/portal/booking/slots?clientId=${famB.clientId}&bookingTypeId=${plain.id}&mode=online&from=${day}&to=${day}`],
      ['POST', '/portal/appointments', portalBody(famB, plain)],
      ['POST', `/portal/appointments/${id}/move`, { start: nextStart() }],
      ['POST', `/portal/appointments/${id}/cancel`, {}],
      ['POST', `/portal/appointments/${id}/zoom-link/open`, {}],
    ];
    const stepOne = new Browser(server);
    await stepOne.signIn(admin.email);
    const signedOut = await signedIn(server, famB.parent!);
    assert.equal((await signedOut.post('/auth/sign-out')).status < 300, true);
    const key = () => ({ 'Idempotency-Key': randomUUID() });
    for (const [method, path, body] of staffCalls) {
      const asParent = await parentB.request(method, path, body, key());
      assert.equal(asParent.status, 403, `${method} ${path}`);
      assert.ok(!JSON.stringify(asParent.body).includes(famB.firstName));
    }
    for (const [method, path, body] of portalCalls) {
      for (const staff of [boss, desk, b1]) {
        assert.equal((await staff.request(method, path, body, key())).status, 403, `${method} ${path}`);
      }
    }
    for (const [method, path, body] of [...staffCalls, ...portalCalls]) {
      const half = await stepOne.request(method, path, body, key());
      assert.equal(half.status, 401, `${method} ${path}`);
      assert.equal(half.body?.code, 'second_factor_required');
      assert.equal((await new Browser(server).request(method, path, body, key())).status, 401, `${method} ${path}`);
      assert.equal((await signedOut.request(method, path, body, key())).status, 401, `signed out: ${method} ${path}`);
    }
    const row = (await appointmentRow(owner, id))!;
    assert.equal(row.status, 'confirmed');
    assert.equal(row.revision, 1);
    assert.equal((await owner.query('SELECT 1 FROM lfh.link_invite WHERE guardian_id = $1', [famB.guardianId])).rowCount, 0);
  });

  it('case 11: a revoked staff session is refused on the next booking request', async () => {
    const extra = await makeTherapist(owner, 'admin', [plain]);
    const session = await signedIn(server, extra);
    assert.equal((await session.post('/staff/booking/families/search', {})).status, 200);
    await owner.query('DELETE FROM lfh.user_session WHERE user_id = $1', [extra.id]);
    assert.equal((await session.post('/staff/booking/families/search', {})).status, 401);
    assert.equal((await bookFor(session, 'me', staffBody(famB, plain))).status, 401);
  });
});

describe('case 12: a retried booking with the same Idempotency-Key (SKILL.md §11.5, §8.3)', () => {
  it('case 12: staff booking sent three times with one key: one session, one confirmation, the same answer', async () => {
    const f = await makeFamily(owner);
    const key = randomUUID();
    const body = staffBody(f, plain);
    const first = await bookFor(boss, 'me', body, key);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.headers.get('idempotent-replayed'), null);
    const again = await bookFor(boss, 'me', body, key);
    const third = await bookFor(boss, 'me', body, key);
    for (const r of [again, third]) {
      assert.equal(r.status, 201);
      assert.equal(r.headers.get('idempotent-replayed'), 'true');
      assert.deepEqual(r.body, first.body);
    }
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [f.clientId])).rowCount, 1);
    const queued = await owner.query<{ kind: string; recipient: string; n: string }>(
      `SELECT kind::text AS kind, coalesce(recipient_guardian_id, recipient_user_id)::text AS recipient, count(*)::text AS n
       FROM lfh.notification WHERE appointment_id = $1 AND kind = 'booking_confirmed' GROUP BY 1, 2`,
      [(first.body as Json).id],
    );
    assert.deepEqual(queued.rows.map((q) => q.n), ['1'], 'one confirmation per recipient');
  });

  it('case 12: the same key sent at the same moment: one session, both answers the same', async () => {
    const f = await makeFamily(owner);
    const key = randomUUID();
    const body = staffBody(f, plain);
    const answers = await Promise.all([bookFor(boss, 'me', body, key), bookFor(boss, 'me', body, key), bookFor(boss, 'me', body, key)]);
    assert.deepEqual(answers.map((a) => a.status), [201, 201, 201], JSON.stringify(answers.map((a) => a.body)));
    assert.equal(new Set(answers.map((a) => (a.body as Json).id)).size, 1);
    assert.equal(answers.filter((a) => a.headers.get('idempotent-replayed') === 'true').length, 2);
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [f.clientId])).rowCount, 1);
    assert.equal((await notices(owner, (answers[0]!.body as Json).id)).booking_confirmed, 1);
  });

  it('case 12: a parent’s retried booking, move and cancel each happen once', async () => {
    const key = randomUUID();
    const body = portalBody(famB, plain);
    const first = await send(parentB, '/portal/appointments', body, key);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const id = (first.body as Json).id as string;
    const before = await notices(owner, id);
    const again = await send(parentB, '/portal/appointments', body, key);
    assert.equal(again.status, 201);
    assert.deepEqual(again.body, first.body);
    assert.deepEqual(await notices(owner, id), before, 'no second notice to the family or the clinic');
    assert.equal(before.booking_received, 1);
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment WHERE created_by_user_id = $1 AND lower(slot) = $2', [famB.parent!.id, body.start])).rowCount, 1);
    // Another parent cannot ride on the key: keys are per user.
    const other = await send(parentA, '/portal/appointments', portalBody(famA, plain), key);
    assert.equal(other.status, 201, JSON.stringify(other.body));
    assert.notEqual((other.body as Json).id, id);

    const moveKey = randomUUID();
    const to = nextStart();
    assert.equal((await send(parentB, `/portal/appointments/${id}/move`, { start: to }, moveKey)).status, 200);
    const replay = await send(parentB, `/portal/appointments/${id}/move`, { start: to }, moveKey);
    assert.equal(replay.status, 200);
    assert.equal(replay.headers.get('idempotent-replayed'), 'true');
    assert.equal((await appointmentRow(owner, id))!.revision, 2);
    assert.equal((await notices(owner, id)).appointment_rescheduled, 1);
    assert.equal((await send(parentB, `/portal/appointments/${id}/move`, { start: nextStart() }, moveKey)).status, 422);

    const cancelKey = randomUUID();
    assert.equal((await send(parentB, `/portal/appointments/${id}/cancel`, {}, cancelKey)).status, 200);
    const cancelAgain = await send(parentB, `/portal/appointments/${id}/cancel`, {}, cancelKey);
    assert.equal(cancelAgain.status, 200, 'the retry answers like the first, not "already cancelled"');
    assert.equal((cancelAgain.body as Json).status, 'cancelled');
    assert.equal((await notices(owner, id)).appointment_cancelled, 1);
  });
});

describe('case 14: booking leaves no personal data, code or link in the logs (SKILL.md §10.8, §7.8)', () => {
  it('case 14: API logs hold no name, email or invite code; the outbox payload and change log of a booking hold no link', async () => {
    const f = await makeFamily(owner, { account: false });
    const email = `case14.${f.guardianId}@example.invalid`;
    await owner.query('UPDATE lfh.guardian SET contact_email = $1 WHERE id = $2', [email, f.guardianId]);
    const logFrom = server.logs.length;
    const changeFrom = (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.change_log')).rows[0]!.id;
    await giveConsent(owner, f, plain);
    assert.equal((await boss.post('/staff/booking/families/search', { q: f.firstName })).status, 200);
    assert.equal((await boss.get(`/staff/therapists/me/clients/${f.clientId}/services?guardianId=${f.guardianId}`)).status, 200);
    const made = await bookFor(desk, t1.therapistId, staffBody(f, plain, { mode: 'online' }));
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = (made.body as Json).id as string;
    const invite = await boss.post(`/staff/guardians/${f.guardianId}/invite`);
    assert.equal(invite.status, 201);
    assert.equal((await send(desk, `/staff/appointments/${id}/move`, { start: nextStart() })).status, 200);
    assert.equal((await bookFor(desk, t1.therapistId, staffBody(f, plain, { start: (made.body as Json).start }))).status, 201);
    assert.equal((await send(desk, `/staff/appointments/${id}/cancel`, { reason: 'parent_request' })).status, 200);
    assert.equal((await send(parentA, '/portal/appointments', portalBody(famA, plain))).status, 201);
    assert.equal((await send(parentA, '/portal/appointments', portalBody(famB, plain))).status, 404);

    const logs = server.logs.slice(logFrom).join('\n');
    assert.ok(logs.includes('/api/v1/staff/therapists/:therapistId/appointments'), 'the requests were logged');
    for (const secret of [
      f.firstName,
      f.familyName,
      f.guardianName,
      email,
      famA.firstName,
      famA.guardianName,
      famA.parent!.email,
      (invite.body as Json).code as string,
      T1_USUAL,
      'synthetic-secret',
      'Idempotency',
    ]) {
      assert.ok(!logs.includes(secret), `logs hold ${secret.slice(0, 6)}…`);
    }
    const payloads = await owner.query<{ payload: string | null }>('SELECT payload::text AS payload FROM lfh.notification WHERE appointment_id = $1', [id]);
    assert.ok((payloads.rowCount ?? 0) >= 1);
    for (const p of payloads.rows) {
      assert.ok(!(p.payload ?? '').includes('http'), 'no link in an outbox payload');
    }
    const changes = await owner.query<{ row: string }>(
      "SELECT coalesce(new_row, old_row)::text AS row FROM audit.change_log WHERE id > $1::bigint AND table_name IN ('appointment', 'appointment_participant', 'telepractice_consent', 'booking_override')",
      [changeFrom],
    );
    assert.ok((changes.rowCount ?? 0) >= 3);
    for (const c of changes.rows) {
      assert.ok(!c.row.includes('example.invalid') && !c.row.includes(f.firstName) && !c.row.includes(f.guardianName));
    }
  });
});

describe('case 16: a seat that needs payment is never confirmed by an override (SKILL.md §5.18, §5.23)', () => {
  it('case 16: a staff booking with an exception leaves the paid seat and its session pending, logs no override and sends no confirmation', async () => {
    for (const [who, browser] of [
      ['admin', boss],
      ['coordinator', desk],
    ] as const) {
      const f = await makeFamily(owner);
      const r = await bookFor(browser, t1.therapistId, staffBody(f, paid, { exception: { reason: 'clinic_decision' } }));
      assert.equal(r.status, 201, `${who}: ${JSON.stringify(r.body)}`);
      const b = r.body as Json;
      assert.equal(b.status, 'pending', who);
      assert.equal(b.seats[0].state, 'waiting_for_payment', who);
      assert.deepEqual(b.exceptions, [], `${who}: no rule was set aside`);
      const seat = (await seatRows(owner, b.id))[0]!;
      assert.equal(seat.status, 'pending', who);
      assert.equal(seat.payment_required, true, who);
      assert.equal(seat.override_rules, '{}', who);
      assert.equal(seat.rule_override_reason, null, who);
      assert.equal((await appointmentRow(owner, b.id))!.status, 'pending', who);
      assert.equal((await owner.query('SELECT 1 FROM lfh.booking_override WHERE participant_id = $1', [seat.id])).rowCount, 0, who);
      assert.equal((await notices(owner, b.id)).booking_confirmed, undefined, `${who}: no confirmation before payment`);
    }
  });

  it('case 16: no field of the staff booking body confirms it: a status or an override sent with it is a 400 and nothing is saved', async () => {
    const f = await makeFamily(owner);
    const start = at(manilaDate(9), '10:00'); // refused before any time is looked at
    for (const extra of [{ status: 'confirmed' }, { override_rules: ['payment'] }, { overrideRules: ['payment'], ruleOverrideReason: 'clinic_decision' }, { paymentRequired: false }]) {
      const r = await bookFor(boss, t1.therapistId, { clientId: f.clientId, guardianId: f.guardianId, bookingTypeId: paid.id, mode: 'face_to_face', start, exception: { reason: 'clinic_decision' }, ...extra });
      assert.equal(r.status, 400, JSON.stringify(extra));
    }
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [f.clientId])).rowCount, 0);
  });
});
