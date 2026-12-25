import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import { type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, deliver, giveConsent, makeFamily, makeTherapist, makeType, notices, send } from './booking-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import { asUser } from './payments-kit.js';
import { type CalendarStaff, at, manilaDate, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases the clinic's Booking requests touch (ADR 0056; SKILL.md §5.35,
// §5.18, §5.23, §8.25, §10.5, §11.5), through HTTP: 3 (nothing to a person whose link ended), 9 and 16 (a seat that
// needs payment is never confirmed here, whatever is sent), 10 (office only), 12 (one confirmation per recipient on a
// retry), 14 (no names in the logs), plus the version check, two answers at the same moment, a confirm racing a
// parent's move, and what happens to a booking nobody answered before its time (recorded, or cancelled). The rules the
// database holds are tested against it directly in db/tests/45_booking_requests_withdraw.sql. Synthetic only (§1.3).

let server: TestServer;
let owner: pg.Pool;
let plain: MadeType; // booked by parents, no payment: starts waiting for the clinic (§5.16)
let paid: MadeType; // needs payment: never a booking request (§5.23)
let boss: CalendarStaff; // admin with the calendar: the clinic owner of Launch 2 (§4.23)
let office: Browser;
let coordinator: Browser;
let one: CalendarStaff;
let therapist: Browser;

interface Parent extends Family {
  readonly b: Browser;
}
async function parent(): Promise<Parent> {
  const f = await makeFamily(owner);
  for (const t of [plain, paid]) await giveConsent(owner, f, t);
  return { ...f, b: await signedIn(server, f.parent!) };
}

const codeOf = (a: Answer): string => `${a.status} ${String(a.body?.code ?? 'ok')}`;
const PATH = '/staff/booking-requests';

// This file's therapist is the only one who delivers its services, and every session is online (no room), so its
// hours clash with no other file's: days 3 to 25 ahead, 08:00 to 16:00, inside the test types' booking window.
let slotNo = 0;
function nextStart(): string {
  const n = slotNo;
  slotNo += 1;
  return at(manilaDate(3 + Math.floor(n / 9)), `${String(8 + (n % 9)).padStart(2, '0')}:00`);
}

/** The parent books in the portal, as a family does: the seat waits for the clinic. */
async function booked(p: Parent, type: MadeType = plain, start = nextStart()): Promise<{ id: string; start: string }> {
  const r = await send(p.b, '/portal/appointments', { clientId: p.clientId, bookingTypeId: type.id, mode: 'online', start });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { id: (r.body as Json).id as string, start };
}

/** A booking written as the parent's own, at any time (also one whose time has passed, which the API can't book). */
async function waitingAt(f: Family, start: string, type: MadeType = plain): Promise<string> {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const by = f.parent?.id ?? boss.id;
    const id = (
      await c.query<{ id: string }>(
        `INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, status, created_by_user_id)
         VALUES ($1, $2, 'online', tstzrange($3::timestamptz, $3::timestamptz + interval '60 minutes'), 'pending', $4) RETURNING id`,
        [type.id, boss.therapistId, start, by],
      )
    ).rows[0]!.id;
    await c.query('SELECT lfh.lock_booking_clients($1::uuid[])', [[f.clientId]]);
    await c.query(
      `INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
       SELECT $1, $2, $3, $4, tc.id, 'pending' FROM lfh.telepractice_consent tc WHERE tc.client_id = $2 AND tc.booking_type_id = $5`,
      [id, f.clientId, f.guardianId, by, type.id],
    );
    await c.query('COMMIT');
    return id;
  } catch (error) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

let pastHour = 0;
/** A start some hours ago, each on its own two hours. `ended` false: began 20 minutes ago and still runs. */
function pastStart(ended = true): string {
  if (!ended) return new Date(Date.now() - 20 * 60_000).toISOString();
  pastHour += 2;
  return new Date(Date.now() - (pastHour + 1) * 3600_000).toISOString();
}

const list = async (b: Browser = office): Promise<Json[]> => {
  const r = await b.get(PATH);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return (r.body as Json).requests as Json[];
};
const rowOf = async (id: string, b: Browser = office): Promise<Json | undefined> => (await list(b)).find((x) => x.appointmentId === id);
const waiting = async (b: Browser = office): Promise<number> => ((await b.get(`${PATH}/count`)).body as Json).waiting as number;
const confirm = (b: Browser, id: string, version: string, key?: string | null, extra: Json = {}) =>
  send(b, `${PATH}/${id}/confirm`, { version, ...extra }, key);
const decline = (b: Browser, id: string, version: string, key?: string | null) => send(b, `${PATH}/${id}/decline`, { version }, key);

const stateOf = async (id: string): Promise<Json> =>
  (
    await owner.query<Json>(
      `SELECT a.status::text AS appointment, a.revision, a.cancellation_reason::text AS reason, p.status::text AS seat, p.id AS seat_id
       FROM lfh.appointment a JOIN lfh.appointment_participant p ON p.appointment_id = a.id WHERE a.id = $1`,
      [id],
    )
  ).rows[0]!;
/** Email rows of one kind in the outbox for the session, whatever their status. */
const emails = async (id: string, kind: string): Promise<number> =>
  (
    await owner.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM lfh.notification WHERE appointment_id = $1 AND kind::text = $2 AND channel = 'email'",
      [id, kind],
    )
  ).rows[0]!.n;

before(async () => {
  server = await startServer();
  owner = ownerPool();
  plain = await makeType(owner);
  paid = await makeType(owner, { pay: true });
  await owner.query('UPDATE lfh.booking_type SET program_length = NULL WHERE id = ANY($1::uuid[])', [[plain.id, paid.id]]);
  boss = await makeTherapist(owner, 'admin', [plain, paid]);
  office = await signedIn(server, boss);
  coordinator = await signedIn(server, await createAccount(owner, 'coordinator', { recoveryCodes: 6 }));
  one = await makeTherapist(owner, 'therapist', []);
  therapist = await signedIn(server, one);
});
after(async () => {
  await owner.end();
  await server.close();
});

describe('the list, the count and one booking (§5.35)', () => {
  it('lists a parent’s waiting booking with short names only, soonest first; the count follows; the look is logged', async () => {
    const p = await parent();
    const before = await waiting();
    const later = await booked(p, plain, at(manilaDate(20), '15:00'));
    const sooner = await booked(await parent(), plain, at(manilaDate(19), '15:00'));
    assert.equal(await waiting(), before + 2);
    assert.equal(await waiting(coordinator), before + 2);

    const mark = (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.access_log')).rows[0]!.id;
    const rows = await list();
    const mine = rows.filter((x) => [later.id, sooner.id].includes(x.appointmentId));
    assert.deepEqual(mine.map((x) => x.appointmentId), [sooner.id, later.id], 'soonest start first');
    assert.deepEqual(rows.map((x) => x.start), [...rows.map((x) => x.start)].sort(), 'the whole list is in time order');
    const row = mine[1]!;
    const seat = await stateOf(later.id);
    assert.deepEqual(row, {
      appointmentId: later.id,
      seatId: seat.seat_id,
      clientId: p.clientId,
      version: '1',
      start: later.start,
      end: at(manilaDate(20), '16:00'),
      service: plain.name,
      mode: 'online',
      child: { firstName: p.firstName, initial: 'V' },
      parent: { firstName: 'Zephyrine', initial: 'G' },
      bookedAt: row.bookedAt,
      sessionEnded: false,
      willEmail: true,
      contactLinked: true,
      contactCanBook: true,
    });
    // Short names only (spec §7): no family name in full, no email address, no phone.
    const text = JSON.stringify(rows);
    for (const secret of [p.familyName, p.guardianName, p.parent!.email, '+15550100777']) assert.ok(!text.includes(secret), secret);

    const logged = await owner.query<{ action: string; outcome: string }>(
      "SELECT action::text AS action, outcome::text AS outcome FROM audit.access_log WHERE id > $1::bigint AND actor_user_id = $2 AND resource = 'appointment'",
      [mark, boss.id],
    );
    assert.deepEqual(logged.rows, [{ action: 'list', outcome: 'allowed' }], '§10.5: one row for the look');

    const oneRow = await office.get(`${PATH}/${later.id}`);
    assert.equal(oneRow.status, 200);
    assert.deepEqual(oneRow.body, row);
    assert.equal(oneRow.headers.get('cache-control'), 'no-store');
  });

  it('answer (c): a booking the staff make for a no-payment service starts confirmed, so it is never listed', async () => {
    const p = await parent();
    const r = await send(office, '/staff/therapists/me/appointments', {
      clientId: p.clientId,
      guardianId: p.guardianId,
      bookingTypeId: plain.id,
      mode: 'online',
      consentRecorded: true,
      start: nextStart(),
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id = (r.body as Json).id as string;
    assert.deepEqual([(await stateOf(id)).appointment, (await stateOf(id)).seat], ['confirmed', 'confirmed']);
    assert.equal(await rowOf(id), undefined);
    assert.equal(codeOf(await office.get(`${PATH}/${id}`)), '404 not_found');
  });

  it('cases 9, 16: a seat that needs payment is never listed, read, confirmed or declined here, whatever is sent', async () => {
    const p = await parent();
    const before = await waiting();
    const b = await booked(p, paid);
    assert.equal(await waiting(), before, 'not counted');
    assert.equal(await rowOf(b.id), undefined, 'not listed');
    const missing = await office.get(`${PATH}/${NIL}`);
    const one = await office.get(`${PATH}/${b.id}`);
    assert.deepEqual([one.status, one.body], [404, missing.body], 'reads as not found');

    assert.equal(codeOf(await confirm(office, b.id, '1')), '409 payment_needed');
    assert.equal(codeOf(await confirm(coordinator, b.id, '1')), '409 payment_needed');
    // No field can ask for an exception: the body takes only `version` (§5.18, §11.6).
    for (const extra of [
      { overrideRules: ['payment'] },
      { override_rules: ['age'], rule_override_reason: 'clinical_judgement' },
      { ruleOverrideReason: 'clinical_judgement' },
      { status: 'confirmed' },
      { paymentRequired: false },
      { force: true },
    ]) {
      assert.equal(codeOf(await confirm(office, b.id, '1', undefined, extra)), '400 validation_failed', JSON.stringify(extra));
    }
    assert.equal(codeOf(await decline(office, b.id, '1')), '404 not_found', 'declined nowhere but where it is answered');
    assert.deepEqual([(await stateOf(b.id)).appointment, (await stateOf(b.id)).seat], ['pending', 'pending']);
    assert.equal(await emails(b.id, 'booking_confirmed'), 0);

    // Directly against the database, as the office on the app login: the gate refuses the write itself (LF031).
    const seat = (await stateOf(b.id)).seat_id as string;
    await assert.rejects(
      asUser(boss, "UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = $1", [seat]),
      (e: { code?: string }) => e.code === 'LF031',
    );
  });

  it('case 10: a therapist and a parent get 403 on every route; signed out gets 401', async () => {
    const p = await parent();
    const b = await booked(p);
    const anon = new Browser(server);
    const calls = (who: Browser): Promise<Answer>[] => [
      who.get(PATH),
      who.get(`${PATH}/count`),
      who.get(`${PATH}/${b.id}`),
      confirm(who, b.id, '1'),
      decline(who, b.id, '1'),
    ];
    for (const who of [therapist, p.b]) {
      for (const r of await Promise.all(calls(who))) assert.equal(codeOf(r), '403 forbidden');
    }
    for (const r of await Promise.all(calls(anon))) assert.equal(r.status, 401);
    assert.deepEqual([(await stateOf(b.id)).appointment, (await stateOf(b.id)).seat], ['pending', 'pending']);

    // The database says the same without the API: a therapist and a parent can't confirm a seat.
    const seat = (await stateOf(b.id)).seat_id as string;
    for (const who of [one, p.parent!]) {
      const done = await asUser(who, "UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = $1", [seat]).then(
        (r) => r.rowCount,
        (e: { code?: string }) => e.code,
      );
      assert.ok(done === 0 || done === 'LF018' || done === '42501', `${who.role}: ${String(done)}`);
    }
    assert.equal((await stateOf(b.id)).seat, 'pending');
  });

  it('the body and the key are checked: a version is needed, an Idempotency-Key is needed', async () => {
    const b = await booked(await parent());
    assert.equal(codeOf(await send(office, `${PATH}/${b.id}/confirm`, {})), '400 validation_failed');
    assert.equal(codeOf(await send(office, `${PATH}/${b.id}/confirm`, { version: 1 })), '400 validation_failed');
    assert.equal(codeOf(await send(office, `${PATH}/${b.id}/decline`, { version: '1; DROP' })), '400 validation_failed');
    assert.equal(codeOf(await confirm(office, b.id, '1', null)), '400 idempotency_key_required');
    assert.equal(codeOf(await decline(office, b.id, '1', null)), '400 idempotency_key_required');
    assert.equal(codeOf(await confirm(office, 'not-an-id', '1')), '400 validation_failed');
    assert.equal(codeOf(await confirm(office, NIL, '1')), '404 not_found');
    assert.equal(codeOf(await decline(office, NIL, '1')), '404 not_found');
    assert.equal((await stateOf(b.id)).seat, 'pending');
  });
});

describe('confirming (§5.35)', () => {
  it('case 12: confirms once; a retry with the same key answers the same and queues one confirmation per recipient', async () => {
    const p = await parent();
    const b = await booked(p);
    const before = await waiting();
    const key = randomUUID();
    const done = await confirm(office, b.id, '1', key);
    assert.deepEqual([done.status, done.body], [200, { emailQueued: true }]);
    assert.equal(done.headers.get('idempotent-replayed'), null);
    assert.deepEqual([(await stateOf(b.id)).appointment, (await stateOf(b.id)).seat], ['confirmed', 'confirmed']);
    assert.equal(await emails(b.id, 'booking_confirmed'), 1);
    assert.equal(await waiting(), before - 1);
    assert.equal(await rowOf(b.id), undefined, 'it left the list');

    const replay = await confirm(office, b.id, '1', key);
    assert.deepEqual([replay.status, replay.body, replay.headers.get('idempotent-replayed')], [200, { emailQueued: true }, 'true']);
    assert.equal(await emails(b.id, 'booking_confirmed'), 1, 'case 12: still one');
    // The same key for another request is refused.
    assert.equal(codeOf(await confirm(office, b.id, '2', key)), '422 idempotency_key_reused');
    // A new answer to a booking that is confirmed.
    assert.equal(codeOf(await confirm(coordinator, b.id, '1')), '409 already_confirmed');
    assert.equal(codeOf(await decline(coordinator, b.id, '1')), '409 already_confirmed');
    assert.equal(codeOf(await office.get(`${PATH}/${b.id}`)), '404 not_found', 'no longer a booking request');
    assert.equal(await emails(b.id, 'booking_confirmed'), 1);
    assert.equal(await emails(b.id, 'appointment_cancelled'), 0);
  });

  it('the family moved it after the list loaded: 409 booking_changed, nothing confirmed; the new version confirms', async () => {
    const p = await parent();
    const b = await booked(p);
    const seen = (await rowOf(b.id))!;
    const to = nextStart();
    assert.equal((await send(p.b, `/portal/appointments/${b.id}/move`, { start: to })).status, 200);

    assert.equal(codeOf(await confirm(office, b.id, seen.version as string)), '409 booking_changed');
    assert.equal(codeOf(await decline(office, b.id, seen.version as string)), '409 booking_changed');
    assert.deepEqual([(await stateOf(b.id)).appointment, (await stateOf(b.id)).seat], ['pending', 'pending'], 'nothing was changed');
    assert.equal(await emails(b.id, 'booking_confirmed'), 0);

    const now = (await office.get(`${PATH}/${b.id}`)).body as Json;
    assert.deepEqual([now.start, now.version], [to, '2'], 'the page reads the booking as it now is');
    assert.deepEqual((await confirm(office, b.id, now.version as string)).body, { emailQueued: true });
    assert.equal((await stateOf(b.id)).seat, 'confirmed');
  });

  it('the family cancelled it meanwhile: 409 appointment_closed for both answers', async () => {
    const p = await parent();
    const b = await booked(p);
    assert.equal((await send(p.b, `/portal/appointments/${b.id}/cancel`, {})).status, 200);
    assert.equal(codeOf(await confirm(office, b.id, '1')), '409 appointment_closed');
    assert.equal(codeOf(await decline(office, b.id, '1')), '409 appointment_closed');
    assert.equal((await stateOf(b.id)).reason, 'parent_request', 'still the family’s own cancellation');
    assert.equal(await emails(b.id, 'booking_confirmed'), 0);
  });

  it('two confirms at the same moment: exactly one confirms, the other hears it is already confirmed; one email', async () => {
    for (let round = 0; round < 4; round += 1) {
      const b = await booked(await parent());
      const [x, y] = await Promise.all([confirm(office, b.id, '1'), confirm(coordinator, b.id, '1')]);
      assert.deepEqual([codeOf(x), codeOf(y)].sort(), ['200 ok', '409 already_confirmed'], `round ${round}`);
      assert.equal(await emails(b.id, 'booking_confirmed'), 1, `round ${round}`);
    }
  });

  it('case 12: the same key sent twice at the same moment confirms once and queues one email', async () => {
    const b = await booked(await parent());
    const key = randomUUID();
    const both = await Promise.all([confirm(office, b.id, '1', key), confirm(office, b.id, '1', key)]);
    for (const r of both) assert.ok(['200 ok', '409 request_in_progress'].includes(codeOf(r)), codeOf(r));
    assert.ok(both.some((r) => r.status === 200 && r.headers.get('idempotent-replayed') === null), 'one of them did it');
    assert.equal(await emails(b.id, 'booking_confirmed'), 1);
    assert.equal((await stateOf(b.id)).seat, 'confirmed');
  });

  it('a confirm and a decline at the same moment: exactly one of them happens', async () => {
    for (let round = 0; round < 3; round += 1) {
      const b = await booked(await parent());
      const [c, d] = await Promise.all([confirm(office, b.id, '1'), decline(coordinator, b.id, '1')]);
      const s = await stateOf(b.id);
      if (c.status === 200) {
        assert.equal(codeOf(d), '409 already_confirmed', `round ${round}`);
        assert.deepEqual([s.appointment, s.seat], ['confirmed', 'confirmed']);
        assert.deepEqual([await emails(b.id, 'booking_confirmed'), await emails(b.id, 'appointment_cancelled')], [1, 0]);
      } else {
        assert.deepEqual([codeOf(c), codeOf(d)], ['409 appointment_closed', '200 ok'], `round ${round}`);
        assert.deepEqual([s.appointment, s.seat, s.reason], ['cancelled', 'cancelled', 'clinic_declined']);
        assert.deepEqual([await emails(b.id, 'booking_confirmed'), await emails(b.id, 'appointment_cancelled')], [0, 1]);
      }
    }
  });

  it('a confirm racing the parent’s move, sent at the same moment: never a confirmation for a time the clinic didn’t see', async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < 6; round += 1) {
      const p = await parent();
      const b = await booked(p);
      const to = nextStart();
      const [c, m] = await Promise.all([confirm(office, b.id, '1'), send(p.b, `/portal/appointments/${b.id}/move`, { start: to })]);
      const s = await stateOf(b.id);
      assert.equal(m.status, 200, `round ${round}: the move is the family's to make either way: ${JSON.stringify(m.body)}`);
      assert.equal(s.revision, 2);
      if (c.status === 200) {
        // The confirm held the session first: it confirmed version 1, then the family moved a confirmed booking.
        assert.equal(s.seat, 'confirmed', `round ${round}`);
        assert.equal(await emails(b.id, 'booking_confirmed'), 1);
      } else {
        // The move held it first: the confirm waited, read the session again and refused.
        assert.equal(codeOf(c), '409 booking_changed', `round ${round}`);
        assert.equal(s.seat, 'pending', `round ${round}`);
        assert.equal(await emails(b.id, 'booking_confirmed'), 0);
        assert.equal(((await office.get(`${PATH}/${b.id}`)).body as Json).start, to);
      }
      outcomes.push(codeOf(c));
    }
    assert.equal(outcomes.length, 6);
  });
});

describe('declining (§5.35)', () => {
  it('cancels as clinic_declined, frees the time, queues the cancellation once (case 12), and can’t be asked twice', async () => {
    const p = await parent();
    const b = await booked(p);
    const before = await waiting();
    const key = randomUUID();
    const done = await decline(coordinator, b.id, '1', key);
    assert.deepEqual([done.status, done.body], [200, { emailQueued: true, linkEnded: false }]);
    const s = await stateOf(b.id);
    assert.deepEqual([s.appointment, s.seat, s.reason], ['cancelled', 'cancelled', 'clinic_declined']);
    assert.equal(await emails(b.id, 'appointment_cancelled'), 1);
    assert.equal(await emails(b.id, 'booking_confirmed'), 0);
    assert.equal(await waiting(), before - 1);

    const replay = await decline(coordinator, b.id, '1', key);
    assert.deepEqual([replay.status, replay.body, replay.headers.get('idempotent-replayed')], [200, { emailQueued: true, linkEnded: false }, 'true']);
    assert.equal(await emails(b.id, 'appointment_cancelled'), 1, 'case 12: still one');
    assert.equal(codeOf(await decline(office, b.id, '1')), '409 appointment_closed');
    assert.equal(codeOf(await confirm(office, b.id, '1')), '409 appointment_closed');
    assert.equal(codeOf(await office.get(`${PATH}/${b.id}`)), '404 not_found');

    // The time is free again: the same family books the same hour.
    const again = await send(p.b, '/portal/appointments', { clientId: p.clientId, bookingTypeId: plain.id, mode: 'online', start: b.start });
    assert.equal(again.status, 201, JSON.stringify(again.body));
  });

  it('the calendar’s Cancel never takes clinic_declined as a reason (ADR 0056): the list of three stays', async () => {
    const b = await booked(await parent());
    assert.equal(codeOf(await send(office, `/staff/appointments/${b.id}/cancel`, { reason: 'clinic_declined' })), '400 validation_failed');
    assert.equal((await stateOf(b.id)).appointment, 'pending');
  });
});

describe('a booking nobody answered before its time (§5.35, §5.33)', () => {
  it('declining a session that has started still emails the family: the list says so and so does the answer', async () => {
    const p = await parent();
    const id = await waitingAt(p, pastStart(false));
    const row = (await rowOf(id))!;
    assert.equal(row.willEmail, true);
    assert.deepEqual((await decline(office, id, row.version as string)).body, { emailQueued: true, linkEnded: false });
    assert.equal(await emails(id, 'appointment_cancelled'), 1);
  });

  it('until the end time it can still be confirmed', async () => {
    const p = await parent();
    const id = await waitingAt(p, pastStart(false));
    const row = (await rowOf(id))!;
    assert.equal(row.sessionEnded, false);
    // The worker sends nothing but a cancellation once a session has started (outbox.worker.ts), so no email is promised.
    assert.deepEqual((await confirm(office, id, row.version as string)).body, { emailQueued: false });
    assert.equal((await stateOf(id)).seat, 'confirmed');
  });

  it('after the end time: listed as ended; confirm and decline answer 409 session_over and change nothing', async () => {
    const p = await parent();
    const id = await waitingAt(p, pastStart());
    const row = (await rowOf(id))!;
    assert.equal(row.sessionEnded, true);
    assert.equal(((await office.get(`${PATH}/${id}`)).body as Json).sessionEnded, true);
    assert.equal(codeOf(await confirm(office, id, row.version as string)), '409 session_over');
    assert.equal(codeOf(await decline(office, id, row.version as string)), '409 session_over');
    assert.deepEqual([(await stateOf(id)).appointment, (await stateOf(id)).seat], ['pending', 'pending']);
    assert.deepEqual(await notices(owner, id), { booking_received: 1 }, 'nothing new in the outbox');
  });

  it('answer (a): recording it in Session history confirms the session with no confirmation email', async () => {
    const p = await parent();
    const id = await waitingAt(p, pastStart());
    const before = await waiting();
    const path = `/staff/appointments/${id}/clients/${p.clientId}/record`;
    const sheet = await office.get(path);
    assert.equal(sheet.status, 200, JSON.stringify(sheet.body));
    const saved = await office.request('PUT', path, { attended: true, sessionNumber: null, version: (sheet.body as Json).version }, { 'Idempotency-Key': randomUUID() });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const s = await stateOf(id);
    assert.deepEqual([s.appointment, s.seat], ['confirmed', 'attended']);
    assert.equal(await emails(id, 'booking_confirmed'), 0, 'no confirmation email');
    assert.equal(await emails(id, 'appointment_cancelled'), 0);
    const live = await owner.query("SELECT 1 FROM lfh.notification WHERE appointment_id = $1 AND status = 'pending' AND kind::text <> 'booking_received'", [id]);
    assert.equal(live.rowCount, 0, 'nothing waits to be sent because of the record');
    assert.equal(await waiting(), before - 1, 'it left the list');
    assert.equal(codeOf(await confirm(office, id, '1')), '409 already_confirmed');
  });

  for (const attended of [true, false]) {
    it(`BQ-74: a contact whose link has ended doesn’t stop the record (${attended ? 'attended' : 'didn’t attend'}), and nobody is emailed`, async () => {
      const p = await parent();
      const id = await waitingAt(p, pastStart());
      await endLink(p);
      const mark = await queuedFor(p);
      assert.deepEqual([(await rowOf(id))!.sessionEnded, (await rowOf(id))!.contactLinked], [true, false]);
      // "Record it" opens the client's Session history: the session is listed there.
      const history = await office.get(`/staff/session-history?clientId=${p.clientId}`);
      assert.equal(history.status, 200, JSON.stringify(history.body));
      assert.ok(JSON.stringify(history.body).includes(id), 'the session is there to record');
      const path = `/staff/appointments/${id}/clients/${p.clientId}/record`;
      const sheet = await office.get(path);
      assert.equal(sheet.status, 200, JSON.stringify(sheet.body));
      const saved = await office.request('PUT', path, { attended, sessionNumber: null, version: (sheet.body as Json).version }, { 'Idempotency-Key': randomUUID() });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      const s = await stateOf(id);
      assert.deepEqual([s.appointment, s.seat], ['confirmed', attended ? 'attended' : 'no_show']);
      assert.equal(await rowOf(id), undefined, 'it left the list');
      assert.equal(await queuedFor(p), mark, 'nothing was queued for them');
    });
  }

  it('answer (b): the calendar’s Cancel takes an ended, never-confirmed session, and the family gets the cancellation email', async () => {
    const p = await parent();
    const id = await waitingAt(p, pastStart());
    const before = await waiting();
    const r = await send(office, `/staff/appointments/${id}/cancel`, { reason: 'other' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const s = await stateOf(id);
    assert.deepEqual([s.appointment, s.seat, s.reason], ['cancelled', 'cancelled', 'other']);
    assert.equal(await emails(id, 'appointment_cancelled'), 1);
    assert.equal(await waiting(), before - 1);
  });
});

/** The clinic ends the contact's link to the client, on the client's page (ADR 0055). */
async function endLink(f: Pick<Family, 'guardianId' | 'clientId'>): Promise<void> {
  const link = (await owner.query<{ id: string }>('SELECT id FROM lfh.guardian_client_link WHERE guardian_id = $1 AND client_id = $2', [f.guardianId, f.clientId]))
    .rows[0]!.id;
  assert.equal((await send(office, `/staff/links/${link}/end`, { reason: 'entered_in_error' })).status, 200);
}

/** Every outbox row for the contact, of any kind and channel. */
const queuedFor = async (f: Pick<Family, 'guardianId'>): Promise<number> =>
  (await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM lfh.notification WHERE recipient_guardian_id = $1', [f.guardianId])).rows[0]!.n;

/** What one session answer says of each seat's contact: an email reaches them, their link has ended. */
const factsOf = (r: Answer): [unknown, unknown][] => {
  assert.ok(r.status < 300, JSON.stringify(r.body));
  return ((r.body as Json).seats as Json[]).map((s) => [s.guardianHasEmail, s.guardianLinkEnded]);
};

describe('who is emailed (§8.25; answer (d))', () => {
  it('case 3: a person whose link ended gets nothing; the list says so before the answer, and the answer says so after', async () => {
    const p = await parent();
    const b = await booked(p);
    assert.equal((await rowOf(b.id))!.willEmail, true);
    await endLink(p);
    const row = (await rowOf(b.id))!;
    assert.equal(row.willEmail, false, 'known before the answer is sent');
    // The page shows no Confirm for it and doesn't say they can book again: both facts come with the row, and with one booking.
    assert.deepEqual([row.contactLinked, row.contactCanBook], [false, false], 'an account alone is not enough once the link has ended');
    assert.deepEqual((await office.get(`${PATH}/${b.id}`)).body, row);
    const mark = await queuedFor(p);

    // The database confirms no seat for a contact whose link ended (LF022, never set aside): said in words, nothing changed.
    assert.equal(codeOf(await confirm(office, b.id, row.version as string)), '409 link_ended');
    assert.deepEqual([(await stateOf(b.id)).appointment, (await stateOf(b.id)).seat], ['pending', 'pending']);
    assert.equal(await queuedFor(p), mark);
    await assert.rejects(
      asUser(boss, "UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = $1", [(await stateOf(b.id)).seat_id]),
      (e: { code?: string }) => e.code === 'LF022',
    );

    // Declining still works, and nothing goes to them.
    const r = await decline(office, b.id, row.version as string);
    assert.deepEqual([r.status, r.body], [200, { emailQueued: false, linkEnded: true }]);
    assert.equal((await stateOf(b.id)).reason, 'clinic_declined');
    assert.equal(await queuedFor(p), mark, 'no email or push of any kind was queued for them');
    assert.equal(await emails(b.id, 'appointment_cancelled'), 0);
  });

  it('case 3: the link ends while a confirm waits its turn: the database refuses, and the answer is still link_ended', async () => {
    const p = await parent();
    const b = await booked(p);
    const mark = await queuedFor(p);
    const seat = (await stateOf(b.id)).seat_id;
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      const holder = (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      // Only the seat is held: the confirm takes the session, reads the link as live, then waits to write the seat.
      await c.query('SELECT 1 FROM lfh.appointment_participant WHERE id = $1 FOR UPDATE', [seat]);
      const sent = confirm(office, b.id, '1');
      let waits = 0;
      for (let i = 0; i < 200 && waits === 0; i += 1) {
        await new Promise((r) => setTimeout(r, 25));
        waits = (await owner.query<{ n: number }>('SELECT count(DISTINCT l.pid)::int AS n FROM pg_locks l WHERE NOT l.granted AND $1 = ANY(pg_blocking_pids(l.pid))', [holder])).rows[0]!.n;
      }
      assert.equal(waits, 1, 'the confirm passed its own check and waits for the seat');
      await owner.query(
        "UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = $3, revoked_at = now(), revoke_reason = 'other' WHERE guardian_id = $1 AND client_id = $2",
        [p.guardianId, p.clientId, boss.id],
      );
      await c.query('COMMIT');
      assert.equal(codeOf(await sent), '409 link_ended');
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      c.release();
    }
    const s = await stateOf(b.id);
    assert.deepEqual([s.appointment, s.seat], ['pending', 'pending'], 'nothing changed');
    assert.equal(await emails(b.id, 'booking_confirmed'), 0);
    assert.equal(await queuedFor(p), mark, 'nothing of any kind was queued for them (§8.25)');
  });

  it('a contact with no email address: confirming reports that nobody was emailed', async () => {
    const f = await makeFamily(owner, { account: false });
    await giveConsent(owner, f, plain);
    const id = await waitingAt(f, at(manilaDate(27), '10:00'));
    const row = (await rowOf(id))!;
    assert.equal(row.willEmail, false);
    // Linked, so it can be confirmed; no account, so nobody can "book another time in the portal".
    assert.deepEqual([row.contactLinked, row.contactCanBook], [true, false]);
    assert.deepEqual((await office.get(`${PATH}/${id}`)).body, row);
    assert.deepEqual((await confirm(office, id, row.version as string)).body, { emailQueued: false });
    assert.equal((await stateOf(id)).seat, 'confirmed');
  });

  it('a contact with no email address: willEmail false, and the answer reports that nobody was emailed', async () => {
    const f = await makeFamily(owner, { account: false });
    await giveConsent(owner, f, plain);
    const id = await waitingAt(f, at(manilaDate(27), '09:00'));
    const row = (await rowOf(id))!;
    assert.equal(row.willEmail, false);
    assert.deepEqual((await decline(office, id, row.version as string)).body, { emailQueued: false, linkEnded: false });
    assert.equal((await stateOf(id)).reason, 'clinic_declined');
  });

  it('contactCanBook: linked with an account in use is true; an account that was switched off is false, still linked', async () => {
    const p = await parent();
    const b = await booked(p);
    const first = (await rowOf(b.id))!;
    assert.deepEqual([first.contactLinked, first.contactCanBook, first.willEmail], [true, true, true]);
    await owner.query("UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1", [p.parent!.id]);
    const off = (await rowOf(b.id))!;
    assert.deepEqual([off.contactLinked, off.contactCanBook], [true, false]);
    assert.ok(!JSON.stringify(off).includes('@'), 'yes or no only, never the account');
  });

  it('case 3: the calendar’s session, Move and Cancel say no email reaches a contact whose link ended, and none is queued', async () => {
    const p = await parent();
    const start = nextStart();
    const made = await send(office, '/staff/therapists/me/appointments', {
      clientId: p.clientId, guardianId: p.guardianId, bookingTypeId: plain.id, mode: 'online', consentRecorded: true, start,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = (made.body as Json).id as string;
    assert.deepEqual(factsOf(made), [[true, false]]);
    assert.deepEqual(factsOf(await office.get(`/staff/appointments/${id}`)), [[true, false]], 'positive control: linked, with an address');
    await endLink(p);
    const mark = await queuedFor(p);
    // What the Move and Cancel pages read before the answer, and what each answer says afterwards.
    assert.deepEqual(factsOf(await office.get(`/staff/appointments/${id}`)), [[false, true]], 'before the move or the cancel');
    assert.deepEqual(factsOf(await send(office, `/staff/appointments/${id}/move`, { start: nextStart() })), [[false, true]], 'the moved answer');
    assert.equal(await emails(id, 'appointment_rescheduled'), 0);
    assert.deepEqual(factsOf(await send(office, `/staff/appointments/${id}/cancel`, { reason: 'other' })), [[false, true]], 'the cancelled answer');
    assert.equal(await emails(id, 'appointment_cancelled'), 0);
    assert.equal(await queuedFor(p), mark, 'nothing of any kind was queued for them after the link ended (§8.25)');
  });

  it('case 3: the link ends after the page loaded: the cancelled and the declined answers say so, also of the seat they cancelled', async () => {
    const p = await parent();
    const cancelled = await booked(p);
    const declined = await booked(p);
    assert.deepEqual(factsOf(await office.get(`/staff/appointments/${cancelled.id}`)), [[true, false]], 'what the Cancel page loaded');
    assert.equal((await rowOf(declined.id))!.contactLinked, true, 'what the "Can’t confirm" page loaded');
    await endLink(p);
    const mark = await queuedFor(p);
    const key = randomUUID();
    const gone = await send(office, `/staff/appointments/${cancelled.id}/cancel`, { reason: 'other' }, key);
    assert.deepEqual(((gone.body as Json).seats as Json[]).map((s) => s.state), ['cancelled']);
    assert.deepEqual(factsOf(gone), [[false, true]]);
    assert.deepEqual(factsOf(await send(office, `/staff/appointments/${cancelled.id}/cancel`, { reason: 'other' }, key)), [[false, true]], 'a retry says the same');
    const no = randomUUID();
    assert.deepEqual((await decline(office, declined.id, '1', no)).body, { emailQueued: false, linkEnded: true });
    assert.deepEqual((await decline(office, declined.id, '1', no)).body, { emailQueued: false, linkEnded: true }, 'a retry says the same');
    assert.equal(await queuedFor(p), mark, 'nothing was queued for them');
  });

  it('no address is not an ended link: Move, Cancel and Decline tell the two apart, and ended comes with no address too', async () => {
    const contact = async (): Promise<Family> => {
      const f = await makeFamily(owner, { account: false });
      await giveConsent(owner, f, plain);
      return f;
    };
    for (const ended of [false, true]) {
      const f = await contact();
      const id = await waitingAt(f, nextStart());
      const other = await waitingAt(f, nextStart());
      if (ended) await endLink(f);
      assert.deepEqual(factsOf(await office.get(`/staff/appointments/${id}`)), [[false, ended]]);
      assert.deepEqual(factsOf(await send(office, `/staff/appointments/${id}/move`, { start: nextStart() })), [[false, ended]], 'moved');
      assert.deepEqual(factsOf(await send(office, `/staff/appointments/${id}/cancel`, { reason: 'other' })), [[false, ended]], 'cancelled');
      assert.deepEqual((await decline(office, other, '1')).body, { emailQueued: false, linkEnded: ended }, 'declined');
    }
  });

  it('one contact, two clients in one session, one link ended: each seat has its own answer (design §10.3)', async () => {
    const f = await parent();
    const pair = await makeType(owner, { maxClients: 2 });
    await owner.query('UPDATE lfh.booking_type SET distinct_families_required = false WHERE id = $1', [pair.id]);
    await deliver(owner, boss.therapistId, [pair]);
    const second = await makeFamily(owner, { account: false });
    await owner.query(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       VALUES ($1, $2, 'mother', 'confirmed', $3, $3, now())`,
      [f.guardianId, second.clientId, boss.id],
    );
    const other = { ...f, clientId: second.clientId };
    for (const x of [f, other]) await giveConsent(owner, x, pair);
    const id = await waitingAt(f, nextStart(), pair);
    await owner.query(
      `INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
       SELECT $1, $2, $3, $4, tc.id, 'pending' FROM lfh.telepractice_consent tc WHERE tc.client_id = $2 AND tc.booking_type_id = $5`,
      [id, second.clientId, f.guardianId, f.parent!.id, pair.id],
    );
    assert.deepEqual(factsOf(await office.get(`/staff/appointments/${id}`)), [[true, false], [true, false]]);
    await endLink(other);
    assert.deepEqual(factsOf(await office.get(`/staff/appointments/${id}`)), [[true, false], [false, true]]);
    assert.deepEqual(factsOf(await send(office, `/staff/appointments/${id}/cancel`, { reason: 'other' })), [[true, false], [false, true]]);
    const sent = await owner.query<{ client_id: string }>(
      `SELECT p.client_id FROM lfh.notification n JOIN lfh.appointment_participant p ON p.id = n.participant_id
       WHERE n.appointment_id = $1 AND n.kind = 'appointment_cancelled' AND n.channel = 'email'`,
      [id],
    );
    assert.deepEqual(sent.rows.map((r) => r.client_id), [f.clientId], 'the outbox agrees: one email, about the linked client only');
  });

  it('what the list said beforehand matches what the outbox holds afterwards', async () => {
    const p = await parent();
    const b = await booked(p);
    const row = (await rowOf(b.id))!;
    const r = await confirm(office, b.id, row.version as string);
    assert.equal((r.body as Json).emailQueued, row.willEmail);
    assert.equal((await emails(b.id, 'booking_confirmed')) === 1, row.willEmail);
  });
});

describe('logs (case 14)', () => {
  it('case 14: no name, email or phone of the family in the API log; the answers are logged by outcome only', async () => {
    const p = await parent();
    const b = await booked(p);
    await list();
    await office.get(`${PATH}/${b.id}`);
    await confirm(office, b.id, '9');
    await confirm(office, b.id, '1');
    const logs = server.logs.join('\n');
    assert.ok(logs.includes('/staff/booking-requests'), 'positive control: the route is in the request log');
    assert.ok(logs.includes('booking_requests.confirm'), 'positive control: the answer is logged');
    for (const secret of [p.firstName, p.familyName, p.guardianName, 'Zephyrine', p.parent!.email, '+15550100777']) {
      assert.ok(!logs.includes(secret), secret);
    }
    const rows = await owner.query<{ n: string }>(
      "SELECT count(*) AS n FROM audit.access_log x WHERE to_jsonb(x)::text LIKE '%' || $1 || '%' OR to_jsonb(x)::text LIKE '%' || $2 || '%'",
      [p.firstName, p.guardianName],
    );
    assert.equal(Number(rows.rows[0]!.n), 0);
  });
});
