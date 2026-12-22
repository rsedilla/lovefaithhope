import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import type pg from 'pg';
import { CONTROLLERS } from '../src/app.js';
import { routeRules } from '../src/common/access.js';
import { type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, deliver, giveConsent, makeFamily, makeTherapist, makeType, send } from './booking-kit.js';
import { png } from './payments-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import { type CalendarStaff, at, manilaDate, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases Clients and Session history touch (ADR 0053; SKILL.md §4, §5.33,
// §11.5; design/clients-history/spec.md §9), through HTTP: 1, 2, 5, 8, 9, 10, 11, 12, 14 and 16, plus recording and
// correcting, two saves at the same moment, what a family can book, and the contact email. The rules the database holds
// are tested against it directly in db/tests/38_session_records.sql and 39_records_concurrent.sh. Synthetic only (§1.3).

let server: TestServer;
let owner: pg.Pool;
let first: MadeType; // like the Initial Assessment: no program length, others need it first
let program: MadeType; // 24 sessions, no first step: for the records themselves
let opened: MadeType; // like Speech Therapy: opened by the clinic after the first step
let second: MadeType; // like Parent Coaching: opened by the clinic
let paid: MadeType;
let shared: MadeType;
let aacType: MadeType;
let boss: CalendarStaff; // admin with a calendar: the clinic owner of Launch 2 (§4.23)
let office: Browser;
let coordinator: Browser;
let one: CalendarStaff;
let therapist1: Browser;
let therapist2: Browser;

interface Parent extends Family {
  readonly b: Browser;
}
async function parent(opts: { link?: 'confirmed' | 'pending'; ageYears?: number } = {}): Promise<Parent> {
  const f = await makeFamily(owner, opts);
  for (const t of [first, program, opened, second, paid, shared, aacType]) await giveConsent(owner, f, t);
  return { ...f, b: await signedIn(server, f.parent!) };
}

const key = (k: string = randomUUID()) => ({ 'Idempotency-Key': k });
const codeOf = (a: Answer): string => `${a.status} ${String(a.body?.code ?? 'ok')}`;
const put = (b: Browser, path: string, body: unknown, k?: string) => b.request('PUT', path, body, key(k));

let hour = 0;
/** One online session, an hour long, that began some hours ago (each on its own hour), or at `start`. */
async function session(
  families: readonly Family[],
  type: MadeType,
  opts: { staff?: CalendarStaff; start?: string; seat?: 'pending' | 'confirmed' } = {},
): Promise<string> {
  hour += 2;
  const start = opts.start ?? new Date(Date.now() - hour * 3600_000).toISOString();
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const id = (
      await c.query<{ id: string }>(
        `INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, slot, created_by_user_id)
         VALUES ($1, $2, 'online', tstzrange($3::timestamptz, $3::timestamptz + interval '60 minutes'), $4) RETURNING id`,
        [type.id, (opts.staff ?? boss).therapistId, start, boss.id],
      )
    ).rows[0]!.id;
    await c.query('SELECT lfh.lock_booking_clients($1::uuid[])', [families.map((f) => f.clientId)]);
    for (const f of families) {
      await c.query(
        `INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id, status)
         SELECT $1, $2, $3, $4, tc.id, $6::lfh.participant_status FROM lfh.telepractice_consent tc
         WHERE tc.client_id = $2 AND tc.booking_type_id = $5`,
        [id, f.clientId, f.guardianId, boss.id, type.id, opts.seat ?? 'confirmed'],
      );
    }
    await c.query('COMMIT');
    return id;
  } catch (error) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

const recordPath = (appointmentId: string, f: Family) => `/staff/appointments/${appointmentId}/clients/${f.clientId}/record`;
const read = (b: Browser, appointmentId: string, f: Family) => b.get(recordPath(appointmentId, f));
/** Reads the record, then saves it at the version read, as the page does. */
async function save(b: Browser, appointmentId: string, f: Family, attended: boolean, sessionNumber: number | null = null): Promise<Answer> {
  const r = await read(b, appointmentId, f);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return put(b, recordPath(appointmentId, f), { attended, sessionNumber, version: (r.body as Json).version });
}
const seatOf = async (appointmentId: string, f: Family): Promise<Json> =>
  (
    await owner.query<Json>(
      `SELECT p.status::text AS status, p.session_number, p.recorded_by_user_id, a.status::text AS appointment, a.revision
       FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id WHERE a.id = $1 AND p.client_id = $2`,
      [appointmentId, f.clientId],
    )
  ).rows[0]!;
const profile = async (f: Family, b: Browser = office): Promise<Json> => {
  const r = await b.get(`/staff/clients/${f.clientId}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body as Json;
};
/** Only this file's services: the seed has its own. */
const ours = (services: Json[]): Json[] => services.filter((s) => [opened.id, second.id].includes(s.bookingTypeId));
const search = (b: Browser, q: string, over: Json = {}) => b.post('/staff/clients/search', { list: 'active', q, ...over });

before(async () => {
  server = await startServer();
  owner = ownerPool();
  first = await makeType(owner);
  await owner.query('UPDATE lfh.booking_type SET program_length = NULL WHERE id = $1', [first.id]);
  program = await makeType(owner);
  opened = await makeType(owner, { prerequisiteId: first.id, needsEligibility: true });
  second = await makeType(owner, { prerequisiteId: first.id, needsEligibility: true });
  paid = await makeType(owner, { pay: true });
  shared = await makeType(owner, { maxClients: 2 });
  const t = await owner.query<{ id: string; name: string }>("SELECT id, name FROM lfh.booking_type WHERE code = 'aac_screening'");
  aacType = { id: t.rows[0]!.id, code: 'aac_screening', name: t.rows[0]!.name };
  const all = [first, program, opened, second, paid, shared, aacType];
  boss = await makeTherapist(owner, 'admin', all);
  office = await signedIn(server, boss);
  coordinator = await signedIn(server, await createAccount(owner, 'coordinator', { recoveryCodes: 4 }));
  one = await makeTherapist(owner, 'therapist', all);
  therapist1 = await signedIn(server, one);
  const two = await makeTherapist(owner, 'therapist', all);
  await deliver(owner, two.therapistId, [first]);
  therapist2 = await signedIn(server, two);
});
after(async () => {
  await owner.end();
  await server.close();
});

describe('recording and correcting a session (§5.33)', () => {
  it('records: the sheet, the saved record, who and when; the first step opens the choice; no email', async () => {
    const p = await parent();
    const s = await session([p], first);
    const sheet = (await read(office, s, p)).body as Json;
    assert.deepEqual(
      [sheet.state, sheet.canRecord, sheet.canChange, sheet.program, sheet.recordedBy, sheet.effects.stepDone, sheet.effects.services],
      ['confirmed', true, true, null, null, false, [opened.name, second.name].sort()],
    );
    assert.ok(!('seatId' in sheet), 'no seat ID outside the payment step');
    const r = await save(office, s, p, true);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const b = r.body as Json;
    assert.deepEqual([b.state, b.canRecord, b.canChange, b.recordedBy, typeof b.recordedAt], ['attended', false, false, boss.displayName, 'string']);
    assert.equal(b.effects.stepDone, true);
    assert.equal((await seatOf(s, p)).recorded_by_user_id, boss.id);
    const mails = await owner.query("SELECT kind::text FROM lfh.notification WHERE appointment_id = $1 AND status IN ('pending', 'sending')", [s]);
    assert.deepEqual(mails.rows, [], 'no email waits');
    const me = await profile(p);
    assert.deepEqual(
      ours(me.services).map((x) => [x.name, x.open, x.stepDone]),
      [opened, second].map((x) => [x.name, false, true]).sort(),
    );
  });

  it('session numbers: suggested from the last recorded, a used number is told, a service without a program takes none', async () => {
    const p = await parent();
    const [a, b, c] = [await session([p], program), await session([p], program), await session([p], first)];
    assert.deepEqual(((await read(office, a, p)).body as Json).program, { length: 24, lastRecorded: null, suggested: 1, used: [] });
    assert.equal((await save(office, a, p, true, 7)).status, 200);
    const sheet = (await read(office, b, p)).body as Json;
    assert.deepEqual([sheet.program.lastRecorded, sheet.program.suggested, sheet.program.used[0].number], [7, 8, 7]);
    assert.equal((await save(office, b, p, false, 7)).status, 200, 'the same number twice is allowed (CH-39)');
    assert.equal((await save(office, b, p, false, 30)).status, 200, 'and one past the length (CH-40)');
    const no = await save(office, c, p, true, 1);
    assert.deepEqual([codeOf(no), no.body?.errors], ['400 validation_failed', [{ field: 'sessionNumber', code: 'noProgram' }]]);
    for (const sessionNumber of [0, -1, 1.5, '3', 1000]) {
      assert.equal(codeOf(await put(office, recordPath(c, p), { attended: true, sessionNumber, version: '1.0' })), '400 validation_failed', String(sessionNumber));
    }
    const last = (await profile(p)).last;
    assert.deepEqual([last.sessionNumber, last.programLength, last.service], [7, 24, program.name]);
  });

  it('too early is 409 session_not_started; nothing different is 409 nothing_changed', async () => {
    const p = await parent();
    const s = await session([p], program, { start: at(manilaDate(30), '07:00') });
    assert.equal(((await read(office, s, p)).body as Json).canRecord, false);
    assert.equal(codeOf(await save(office, s, p, true, 1)), '409 session_not_started');
    assert.equal((await seatOf(s, p)).status, 'confirmed');
    const t = await session([p], program);
    await save(office, t, p, true, 1);
    assert.equal(codeOf(await save(office, t, p, true, 1)), '409 nothing_changed');
  });

  it('case 16: an unpaid session can’t be recorded; the office gets the seat for the screenshot, a therapist doesn’t', async () => {
    const p = await parent();
    const s = await session([p], paid, { seat: 'pending', staff: one });
    for (const b of [office, therapist1]) {
      assert.equal(codeOf(await save(b, s, p, true, 1)), '409 payment_needed');
    }
    assert.equal((await seatOf(s, p)).status, 'pending');
    const row = (h: Json) => h.toRecord.find((x: Json) => x.appointmentId === s);
    const mine = row((await office.get('/staff/session-history')).body as Json);
    assert.deepEqual([mine.state, mine.canRecord, typeof mine.seatId, mine.proofWaiting], ['waiting_for_payment', false, 'string', false]);
    await owner.query(
      `WITH y AS (INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES ($1, $2, 'bank_transfer') RETURNING id)
       INSERT INTO lfh.payment_proof (payment_id, content_type, image) SELECT id, 'image/png', $3 FROM y`,
      [mine.seatId, p.parent!.id, png()],
    );
    assert.equal(row((await office.get('/staff/session-history')).body as Json).proofWaiting, true);
    const theirs = row((await therapist1.get('/staff/session-history')).body as Json);
    assert.deepEqual(['seatId' in theirs, 'proofWaiting' in theirs], [false, false], '§5.26: a therapist hears nothing about a proof');
  });

  it('a session the clinic never confirmed is recorded and confirmed, with no email left to send', async () => {
    const p = await parent();
    const s = await session([p], first, { seat: 'pending' });
    assert.equal((await save(office, s, p, false)).status, 200);
    const row = await seatOf(s, p);
    assert.deepEqual([row.status, row.appointment], ['no_show', 'confirmed']);
    const left = await owner.query("SELECT 1 FROM lfh.notification WHERE appointment_id = $1 AND status IN ('pending', 'sending')", [s]);
    assert.equal(left.rowCount, 0);
  });

  it('a recorded session can’t be moved or cancelled by the office or the family', async () => {
    const p = await parent();
    const s = await session([p], first);
    await save(office, s, p, true);
    assert.equal(((await office.get(`/staff/appointments/${s}`)).body as Json).canChange, false);
    assert.equal(codeOf(await send(office, `/staff/appointments/${s}/move`, { start: at(manilaDate(31), '07:00') })), '409 session_recorded');
    assert.equal(codeOf(await send(office, `/staff/appointments/${s}/cancel`, { reason: 'other' })), '409 session_recorded');
    assert.equal((await send(p.b, `/portal/appointments/${s}/cancel`)).status, 409);
    const row = await seatOf(s, p);
    assert.deepEqual([row.status, row.appointment, row.revision], ['attended', 'confirmed', 1]);
  });

  it('a correction undoes the step; booked sessions stay and are named; the family can’t book until it is done again', async () => {
    const p = await parent();
    const s = await session([p], first);
    await save(office, s, p, true);
    const saved = await put(office, `/staff/clients/${p.clientId}/services`, { bookingTypeIds: [opened.id] });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const portal = async () => ((await p.b.get(`/portal/clients/${p.clientId}/services`)).body as Json).services.map((x: Json) => x.name);
    assert.ok((await portal()).includes(opened.name), 'open to the family now');
    const later = await session([p], opened, { start: at(manilaDate(32), '07:00'), seat: 'pending' });
    const sheet = (await read(office, s, p)).body as Json;
    assert.deepEqual(sheet.effects.booked.map((x: Json) => [x.service, x.state]), [[opened.name, 'waiting_for_clinic']]);
    const r = await save(office, s, p, false);
    assert.equal((r.body as Json).effects.stepDone, false);
    assert.equal((await seatOf(later, p)).status, 'pending', 'the booked session stays');
    assert.ok(!(await portal()).includes(opened.name), 'and the family can’t book it now');
    const me = await profile(p);
    assert.deepEqual(ours(me.services).map((x) => x.stepDone), [false, false]);
    await save(office, s, p, true);
    assert.ok((await portal()).includes(opened.name), 'done again: the opened service works again');
  });
});

describe('the AAC request follows the record (§5.33; design/aac-requests/spec.md §11 item 9)', () => {
  it('done, back to waiting, and done again; the parent’s card and the office list stay true', async () => {
    const p = await parent();
    const sent = await send(p.b, '/portal/aac-requests', {
      clientId: p.clientId, communicationMethods: ['speech'], usesAacTool: false, preferredMode: 'either', homeLanguages: ['en'],
    });
    const x = (sent.body as Json).requestId as string;
    const booked = await send(office, `/staff/aac-requests/${x}/book`, { version: 1, mode: 'online', start: at(manilaDate(33), '07:00') });
    assert.equal(booked.status, 201, JSON.stringify(booked.body));
    const s = ((booked.body as Json).screening as Json).appointmentId as string;
    hour += 2;
    await owner.query("UPDATE lfh.appointment SET slot = tstzrange(now() - make_interval(hours => $2), now() - make_interval(hours => $2) + interval '1 hour') WHERE id = $1", [s, hour]);
    const card = async (): Promise<Json> => ((await p.b.get('/portal/children')).body as Json).children.find((c: Json) => c.clientId === p.clientId)!;
    const sheet = (await read(office, s, p)).body as Json;
    assert.deepEqual([sheet.effects.requestIfAttended, sheet.effects.requestIfMissed], [true, null]);
    await save(office, s, p, true);
    assert.deepEqual([(await card()).aac.state, (await card()).mayAskAac], ['done', false]);
    assert.deepEqual((await profile(p)).aac, { screeningDone: true, requestId: x, chip: 'done' });
    assert.equal(((await read(office, s, p)).body as Json).effects.requestIfMissed, 'waiting');
    await save(office, s, p, false);
    const back = (await card()).aac as Json;
    assert.deepEqual([back.state, back.requestId, typeof back.didNotGoAhead], ['waiting', x, 'string'], 'AR-52');
    assert.deepEqual((await profile(p)).aac, { screeningDone: false, requestId: x, chip: 'again' });
    assert.equal((await profile(p)).services, null, 'a client on the AAC path only has no other card');
    const newer = async () => ((await read(office, s, p)).body as Json).effects.newScreeningBooked as boolean;
    assert.equal(await newer(), false, 'nothing newer is booked yet');
    const { rows } = await owner.query('SELECT version FROM lfh.aac_screening_request WHERE id = $1', [x]);
    const again = await send(office, `/staff/aac-requests/${x}/book`, { version: rows[0].version, mode: 'online', start: at(manilaDate(44), '07:00') });
    assert.equal(again.status, 201, JSON.stringify(again.body));
    assert.equal(await newer(), true, 'CH-55: the newer screening stays booked');
    await save(office, s, p, true);
    assert.equal((await card()).aac.state, 'done', 'AR-56');
    const kept = await owner.query('SELECT status FROM lfh.appointment WHERE id = $1', [((again.body as Json).screening as Json).appointmentId]);
    assert.equal(kept.rows[0].status, 'confirmed');
  });
});

describe('two saves at once, stale pages and retries (§11.5, case 12)', () => {
  it('two people record the same session at the same moment: one wins, the other hears it is recorded', async () => {
    const p = await parent();
    const s = await session([p], program);
    const version = ((await read(office, s, p)).body as Json).version as string;
    const both = await Promise.all([
      put(office, recordPath(s, p), { attended: true, sessionNumber: 3, version }),
      put(coordinator, recordPath(s, p), { attended: false, sessionNumber: 4, version }),
    ]);
    assert.deepEqual(both.map(codeOf).sort(), ['200 ok', '409 already_recorded']);
    const won = both.find((r) => r.status === 200)!.body as Json;
    const row = await seatOf(s, p);
    assert.deepEqual([row.status, row.session_number], [won.state, won.sessionNumber], 'the winner’s record, whole');
  });

  it('a stale page: corrected since, moved since, cancelled since', async () => {
    const p = await parent();
    const s = await session([p], program);
    const old = ((await read(office, s, p)).body as Json).version as string;
    await save(office, s, p, true, 1);
    const now = ((await read(office, s, p)).body as Json).version as string;
    await save(office, s, p, false, 1);
    for (const version of [old, now]) {
      assert.equal(codeOf(await put(office, recordPath(s, p), { attended: true, sessionNumber: 2, version })), '409 already_recorded');
    }
    const m = await session([p], program, { start: at(manilaDate(41), '07:00') });
    const before = ((await read(office, m, p)).body as Json).version as string;
    assert.equal((await send(office, `/staff/appointments/${m}/move`, { start: at(manilaDate(34), '09:00') })).status, 200);
    assert.equal(codeOf(await put(office, recordPath(m, p), { attended: true, sessionNumber: 2, version: before })), '409 session_changed');
    const c = await session([p], program);
    const v = ((await read(office, c, p)).body as Json).version as string;
    assert.equal((await send(office, `/staff/appointments/${c}/cancel`, { reason: 'other' })).status, 200);
    assert.equal(codeOf(await put(office, recordPath(c, p), { attended: true, sessionNumber: 2, version: v })), '409 session_changed');
    assert.equal(codeOf(await read(office, c, p)), '409 session_changed');
  });

  it('case 12: the same key saves once and answers the same; another body with it is 422; no key is 400', async () => {
    const p = await parent();
    const s = await session([p], program);
    const body = { attended: true, sessionNumber: 1, version: ((await read(office, s, p)).body as Json).version };
    const k = randomUUID();
    const [a, b] = [await put(office, recordPath(s, p), body, k), await put(office, recordPath(s, p), body, k)];
    assert.deepEqual([a.status, b.status, b.body], [200, 200, a.body]);
    assert.equal(b.headers.get('idempotency-replayed') ?? 'true', 'true');
    assert.equal(codeOf(await put(office, recordPath(s, p), { ...body, attended: false }, k)), '422 idempotency_key_reused');
    assert.equal(codeOf(await office.request('PUT', recordPath(s, p), body)), '400 idempotency_key_required');
    const changes = await owner.query(
      "SELECT 1 FROM audit.change_log WHERE table_name = 'appointment_participant' AND operation = 'UPDATE' AND new_row ->> 'client_id' = $1 AND new_row ->> 'status' = 'attended'",
      [p.clientId],
    );
    assert.equal(changes.rowCount, 1);
  });
});

describe('every look is logged, also a refused one (§10.5)', () => {
  /** Outcomes the access log gained for this account and resource while `work` ran. */
  const looks = async (who: string, resource: string, work: () => Promise<unknown>): Promise<string[]> => {
    const last = (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.access_log')).rows[0]!.id;
    await work();
    const r = await owner.query<{ outcome: string }>(
      'SELECT outcome::text AS outcome FROM audit.access_log WHERE id > $1 AND actor_user_id = $2 AND resource = $3::audit.access_resource ORDER BY id',
      [last, who, resource],
    );
    return r.rows.map((x) => x.outcome);
  };
  const refused = (b: Browser, path: string, body: unknown, want: string) => async () => assert.equal(codeOf(await put(b, path, body)), want);

  it('a refused record keeps its row: a number on a service without numbers, too early, unpaid; nothing is written', async () => {
    const p = await parent();
    const numbers = await session([p], first);
    const early = await session([p], program, { start: at(manilaDate(45), '07:00') });
    const unpaid = await session([p], paid, { seat: 'pending' });
    for (const [s, sessionNumber, want, status] of [
      [numbers, 1, '400 validation_failed', 'confirmed'],
      [early, null, '409 session_not_started', 'confirmed'],
      [unpaid, null, '409 payment_needed', 'pending'],
    ] as const) {
      const version = ((await read(office, s, p)).body as Json).version;
      const k = randomUUID();
      const body = { attended: true, sessionNumber, version };
      assert.deepEqual(await looks(boss.id, 'appointment', async () => assert.equal(codeOf(await put(office, recordPath(s, p), body, k)), want)), ['allowed'], want);
      assert.equal((await seatOf(s, p)).status, status);
      assert.equal(codeOf(await put(office, recordPath(s, p), body, k)), want, 'the key is free again: the same answer, not "still running"');
    }
  });

  it('a refused service choice keeps its row and writes nothing, also when another choice in it was fine', async () => {
    const p = await parent();
    const path = `/staff/clients/${p.clientId}/services`;
    const open = async () => (await owner.query('SELECT booking_type_id FROM lfh.client_eligibility WHERE client_id = $1 AND revoked_at IS NULL', [p.clientId])).rows;
    assert.deepEqual(await looks(boss.id, 'eligibility', refused(office, path, { bookingTypeIds: [opened.id] }, '409 step_not_done')), ['allowed']);
    await save(office, await session([p], first), p, true);
    const other = await makeType(owner, { prerequisiteId: program.id, needsEligibility: true });
    assert.equal((await put(office, path, { bookingTypeIds: [second.id] })).status, 200);
    const before = await open();
    for (const [extra, want] of [[other.id, '409 step_not_done'], [NIL, '400 validation_failed']] as const) {
      assert.deepEqual(await looks(boss.id, 'eligibility', refused(office, path, { bookingTypeIds: [opened.id, extra] }, want)), ['allowed'], want);
      assert.deepEqual(await open(), before, 'neither the fine one opened nor the other one ended');
    }
  });

  it('a repeated save shows the record again, so it is logged again', async () => {
    const p = await parent();
    const s = await session([p], program);
    const body = { attended: true, sessionNumber: 1, version: ((await read(office, s, p)).body as Json).version };
    const k = randomUUID();
    const once = async () => assert.equal((await put(office, recordPath(s, p), body, k)).status, 200);
    assert.deepEqual(await looks(boss.id, 'appointment', once), ['allowed']);
    assert.deepEqual(await looks(boss.id, 'appointment', once), ['allowed'], 'the replay');
  });

  it('case 5: a record that isn’t there is "not_found" for the office and "denied" for a therapist; the answer is the same', async () => {
    const p = await parent();
    const s = await session([p], program);
    const body = { attended: true, sessionNumber: 1, version: '1.0' };
    const other = await owner.query<{ user_id: string }>('SELECT user_id FROM lfh.therapist WHERE id = $1', [one.therapistId]);
    for (const [b, who, id, outcome] of [
      [office, boss.id, NIL, 'not_found'],
      [therapist1, other.rows[0]!.user_id, s, 'denied'],
      [therapist1, other.rows[0]!.user_id, NIL, 'denied'],
    ] as const) {
      assert.deepEqual(await looks(who, 'appointment', async () => assert.equal(codeOf(await read(b, id, p)), '404 not_found')), [outcome]);
      assert.deepEqual(await looks(who, 'appointment', refused(b, recordPath(id, p), body, '404 not_found')), [outcome]);
    }
  });
});

describe('what the family can book (§5.33)', () => {
  it('opens and ends services; the rows stay; before the first step it is 409; an unknown service is 400', async () => {
    const p = await parent();
    const path = `/staff/clients/${p.clientId}/services`;
    assert.equal(codeOf(await put(office, path, { bookingTypeIds: [opened.id] })), '409 step_not_done');
    await save(office, await session([p], first), p, true);
    const r = await put(coordinator, path, { bookingTypeIds: [opened.id, second.id] });
    assert.deepEqual(ours((r.body as Json).services).map((s) => s.open), [true, true]);
    assert.equal((await put(office, path, { bookingTypeIds: [second.id] })).status, 200);
    assert.equal((await put(office, path, { bookingTypeIds: [second.id] })).status, 200, 'nothing different is fine');
    const rows = await owner.query(
      'SELECT basis::text, revoked_at IS NOT NULL AS ended FROM lfh.client_eligibility WHERE client_id = $1 ORDER BY revoked_at IS NULL',
      [p.clientId],
    );
    assert.deepEqual(rows.rows, [{ basis: 'after_initial_assessment', ended: true }, { basis: 'after_initial_assessment', ended: false }], '§4.20: kept');
    const family = async () => ours(((await p.b.get(`/portal/clients/${p.clientId}/services`)).body as Json).services).map((s) => s.name);
    assert.deepEqual(await family(), [second.name], 'the family sees the one still open, not the ended one');
    assert.equal((await put(office, path, { bookingTypeIds: [] })).status, 200);
    assert.deepEqual(await family(), []);
    for (const bookingTypeIds of [[first.id], [NIL]]) {
      assert.equal(codeOf(await put(office, path, { bookingTypeIds })), '400 validation_failed');
    }
    assert.equal(codeOf(await put(office, `/staff/clients/${NIL}/services`, { bookingTypeIds: [] })), '404 not_found');
  });
});

describe('the contact details of a family without an account (ADR 0025)', () => {
  it('shows and changes the email; a parent with an account is 409; every look is logged; the address is in no log', async () => {
    const f = await makeFamily(owner, { account: false });
    const mark = `wyvern${randomUUID().slice(0, 6)}`;
    const path = `/staff/guardians/${f.guardianId}`;
    const { version, ...onFile } = (await office.get(`${path}/contact`)).body as Json;
    assert.deepEqual(onFile, { name: f.guardianName, phone: '+15550100777', email: null, hasAccount: false, phoneChangedAt: null, ownContact: false });
    assert.match(version, /^\d+$/);
    await owner.query("INSERT INTO lfh.email_delivery_issue (email, issue, first_seen_at, last_seen_at) VALUES ($1, 'hard_bounce', now(), now())", [`${mark}.a@example.com`]);
    assert.equal((await put(office, `${path}/email`, { email: `  ${mark.toUpperCase()}.A@example.com ` })).status, 200);
    assert.equal(((await office.get(`${path}/contact`)).body as Json).email, `${mark}.a@example.com`, 'trimmed, small letters');
    const same = await put(office, `${path}/email`, { email: `${mark}.a@example.com` });
    assert.deepEqual([same.status, same.body?.errors], [400, [{ field: 'email', code: 'same' }]]);
    assert.equal((await put(office, `${path}/email`, { email: 'rey.f@example' })).status, 400);
    assert.equal((await put(office, `${path}/email`, { email: `${mark}.b@example.com` })).status, 200);
    const flags = await owner.query('SELECT 1 FROM lfh.email_delivery_issue WHERE email LIKE $1', [`${mark}%`]);
    assert.equal(flags.rowCount, 0, 'the undelivered flag of the old address is gone');
    const p = await parent();
    const { version: theirVersion, ...theirs } = (await office.get(`/staff/guardians/${p.guardianId}/contact`)).body as Json;
    assert.deepEqual(theirs, { name: p.guardianName, phone: '+15550100777', email: null, hasAccount: true, phoneChangedAt: null, ownContact: false });
    assert.match(theirVersion, /^\d+$/);
    assert.equal(codeOf(await put(office, `/staff/guardians/${p.guardianId}/email`, { email: `${mark}.c@example.com` })), '409 has_account');
    assert.equal(codeOf(await put(office, `/staff/guardians/${NIL}/email`, { email: `${mark}.c@example.com` })), '404 not_found');
    const looks = await owner.query("SELECT 1 FROM audit.access_log WHERE resource = 'guardian_contact' AND guardian_id = $1", [f.guardianId]);
    assert.ok(looks.rowCount! >= 5, 'each look and each change');
    assert.ok(!server.logs.join('\n').toLowerCase().includes(mark), 'case 14: not in the API log');
    const kept = await owner.query('SELECT 1 FROM audit.change_log c WHERE to_jsonb(c)::text ILIKE $1', [`%${mark}%`]);
    assert.equal(kept.rowCount, 0, 'case 14: not in the change log');
  });
});

describe('the list, the client page and the history', () => {
  it('finds a client by their own or a parent’s name, in pages of 8; a child not confirmed yet isn’t listed', async () => {
    const families: Parent[] = [];
    const tag = `Zz${randomUUID().slice(0, 6)}`;
    for (let i = 0; i < 9; i += 1) {
      const f = await makeFamily(owner);
      await owner.query('UPDATE lfh.client SET preferred_name = $2 WHERE id = $1', [f.clientId, `${tag}${i}`]);
      families.push({ ...f, b: office });
    }
    const page1 = (await search(office, tag.toLowerCase())).body as Json;
    assert.deepEqual([page1.total, page1.clients.map((c: Json) => c.firstName)], [9, families.slice(0, 8).map((_, i) => `${tag}${i}`)]);
    const page2 = (await search(office, tag, { skip: 8 })).body as Json;
    assert.deepEqual([page2.total, page2.clients.map((c: Json) => c.clientId)], [9, [families[8]!.clientId]]);
    const byParent = (await search(office, families[3]!.guardianName)).body as Json;
    assert.deepEqual(byParent.clients.map((c: Json) => [c.clientId, c.people]), [[families[3]!.clientId, [{ name: families[3]!.guardianName, relationship: 'mother' }]]]);
    assert.deepEqual((await search(office, 'nobody by this name')).body, { total: 0, clients: [] });
    assert.equal(((await search(office, tag, { list: 'inactive' })).body as Json).total, 0);
    const p = await parent();
    const asked = await send(p.b, '/portal/children', { givenName: 'Waiting', familyName: `${tag}kid`, dateOfBirth: '2021-05-03', relationship: 'mother' });
    if (asked.status === 201) {
      assert.equal(((await search(office, `${tag}kid`)).body as Json).total, 0, 'it is in Child links, not here');
      assert.equal((await office.get(`/staff/clients/${(asked.body as Json).clientId}`)).status, 404);
    } else {
      assert.fail(`positive control: ${JSON.stringify(asked.body)}`);
    }
  });

  it('a client page shows sessions and family without a phone or a contact email', async () => {
    const p = await parent();
    const past = await session([p], program);
    const unrecorded = await session([p], program);
    const next = await session([p], program, { start: at(manilaDate(35), '07:00') });
    await save(office, past, p, true, 2);
    const me = await profile(p);
    assert.deepEqual(me.upcoming.map((s: Json) => s.appointmentId), [next]);
    assert.deepEqual(me.past.map((s: Json) => [s.appointmentId, s.canRecord]), [[unrecorded, true], [past, false]], 'the one to record first');
    assert.equal(me.pastTotal, 2);
    const { version, linkId, linkedAt, ...member } = me.family[0];
    assert.equal(me.family.length, 1);
    assert.deepEqual(member, { guardianId: p.guardianId, name: p.guardianName, relationship: 'mother', hasAccount: true, accountEmail: p.parent!.email, hasEmail: true });
    assert.match(linkId, /^[0-9a-f-]{36}$/, 'the office opens the link’s own page (ADR 0055)');
    assert.match(linkedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(me.endedLinks, [], 'no ended links');
    assert.match(version, /^\d+$/);
    assert.ok(!JSON.stringify(me).includes('+15550100777'), 'the phone is a logged read of its own');
    const logged = await owner.query("SELECT 1 FROM audit.access_log WHERE action = 'view' AND resource = 'client' AND client_id = $1", [p.clientId]);
    assert.equal(logged.rowCount, 1, 'CH-25: one row each time');
  });

  it('the history goes month by month, to record first, cancelled ones left out; one client’s is their own', async () => {
    const [p, q] = [await parent(), await parent()];
    const old = await session([p], program, { start: '2026-03-10T02:00:00Z' });
    const older = await session([p], program, { start: '2026-01-31T16:30:00Z' }); // 1 February, 00:30 in Manila
    const open = await session([p], program, { start: '2026-03-12T02:00:00Z' });
    const gone = await session([p], program, { start: '2026-03-13T02:00:00Z' });
    await send(office, `/staff/appointments/${gone}/cancel`, { reason: 'other' });
    await save(office, old, p, true, 1);
    await save(office, older, p, false, 1);
    const get = async (query: string): Promise<Json> => (await office.get(`/staff/session-history?clientId=${p.clientId}${query}`)).body as Json;
    const h = await get('');
    assert.deepEqual([h.client.clientId, h.pastTotal, h.month, h.olderMonth], [p.clientId, 3, '2026-03', '2026-02']);
    assert.deepEqual([h.toRecord.map((s: Json) => s.appointmentId), h.sessions.map((s: Json) => s.appointmentId)], [[open], [old]]);
    const feb = await get('&month=2026-02');
    assert.deepEqual([feb.toRecord, feb.sessions.map((s: Json) => s.appointmentId), feb.olderMonth], [[], [older], null]);
    const none = (await office.get(`/staff/session-history?clientId=${q.clientId}`)).body as Json;
    assert.deepEqual([none.pastTotal, none.month, none.sessions, none.toRecord], [0, null, [], []]);
    assert.equal((await office.get('/staff/session-history?month=2026-13')).status, 400);
    assert.equal((await office.get(`/staff/session-history?clientId=${NIL}`)).status, 404);
  });

  it('the booking page can ask for one client’s families, the one with an account first', async () => {
    const p = await parent();
    const other = await makeFamily(owner, { account: false });
    await owner.query(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       VALUES ($1, $2, 'father', 'confirmed', $3, $3, now())`,
      [other.guardianId, p.clientId, boss.id],
    );
    const r = (await office.post('/staff/booking/families/search', { clientId: p.clientId })).body as Json;
    assert.deepEqual(r.families.map((f: Json) => f.guardianId), [p.guardianId, other.guardianId]);
    assert.deepEqual((await therapist2.post('/staff/booking/families/search', { clientId: p.clientId })).body, { families: [] }, 'case 5');
  });
});

describe('who may do what (cases 1, 2, 5, 8 to 11)', () => {
  const ALL_STAFF = [
    'POST /staff/clients/search',
    'GET /staff/clients/:clientId',
    'GET /staff/session-history',
    'GET /staff/appointments/:appointmentId/clients/:clientId/record',
    'PUT /staff/appointments/:appointmentId/clients/:clientId/record',
  ];
  const OFFICE = ['PUT /staff/clients/:clientId/services', 'GET /staff/guardians/:guardianId/contact', 'PUT /staff/guardians/:guardianId/email'];

  it('case 10: every route is staff only, contact and services office only, and this list is complete', () => {
    const rules = routeRules(CONTROLLERS)
      .filter((r) => r.route.startsWith('StaffClientsController.'))
      .map((r) => [`${RequestMethod[r.method]} ${r.path}`, r.isPublic, r.stages, [...(r.roles ?? [])].sort().join()] as const);
    assert.deepEqual(rules.map((r) => r[0]).sort(), [...ALL_STAFF, ...OFFICE].sort());
    for (const [name, isPublic, stages, roles] of rules) {
      assert.deepEqual([isPublic, stages, roles], [false, null, OFFICE.includes(name) ? 'admin,coordinator' : 'admin,coordinator,therapist'], name);
    }
  });

  it('cases 1, 10 and 11: a parent, also of this very child, a step-1 staff session, a signed-out one and no session reach nothing', async () => {
    const p = await parent();
    const s = await session([p], program);
    const version = ((await read(office, s, p)).body as Json).version;
    const bodies: Record<string, unknown> = {
      'POST /staff/clients/search': { list: 'active', q: p.firstName },
      'PUT /staff/clients/:clientId/services': { bookingTypeIds: [] },
      'PUT /staff/guardians/:guardianId/email': { email: 'taken.over@example.com' },
      'PUT /staff/appointments/:appointmentId/clients/:clientId/record': { attended: true, sessionNumber: 1, version },
    };
    const call = (b: Browser, name: string) => {
      const [method, path] = name.split(' ') as [string, string];
      return b.request(method, path.replace(':clientId', p.clientId).replace(':appointmentId', s).replace(':guardianId', p.guardianId), bodies[name] ?? {}, method === 'GET' ? {} : key());
    };
    const stepOne = new Browser(server);
    await stepOne.signIn(boss.email);
    const out = await signedIn(server, p.parent!);
    const cookie = out.cookie;
    await out.post('/auth/sign-out');
    out.cookie = cookie;
    const revoked = await signedIn(server, boss);
    await owner.query('DELETE FROM lfh.user_session WHERE user_id = $1 AND created_at = (SELECT max(created_at) FROM lfh.user_session WHERE user_id = $1)', [boss.id]);
    for (const name of [...ALL_STAFF, ...OFFICE]) {
      const asParent = await call(p.b, name);
      assert.equal(asParent.status, 403, `cases 1 and 10: parent ${name}`);
      assert.ok(!JSON.stringify(asParent.body).includes(p.firstName));
      assert.ok([401, 403].includes((await call(stepOne, name)).status), `case 10: step 1 only ${name}`);
      for (const b of [new Browser(server), out, revoked]) {
        assert.equal((await call(b, name)).status, 401, `case 11: ${name}`);
      }
      if (OFFICE.includes(name)) assert.equal((await call(therapist1, name)).status, 403, `case 5: therapist ${name}`);
    }
    assert.equal((await seatOf(s, p)).status, 'confirmed', 'and nothing was recorded');
  });

  it('case 5: Therapist 2 gets "not found" for Therapist 1’s client, history and record, the same as for nothing at all', async () => {
    const p = await parent();
    const s = await session([p], program, { staff: one });
    const version = ((await read(therapist1, s, p)).body as Json).version as string;
    const asked = [
      await therapist2.get(`/staff/clients/${p.clientId}`),
      await therapist2.get(`/staff/session-history?clientId=${p.clientId}`),
      await read(therapist2, s, p),
      await put(therapist2, recordPath(s, p), { attended: true, sessionNumber: 1, version }),
    ];
    const unknown = { ...p, clientId: NIL };
    const nothing = [
      await therapist2.get(`/staff/clients/${NIL}`),
      await therapist2.get(`/staff/session-history?clientId=${NIL}`),
      await read(therapist2, NIL, unknown),
      await put(therapist2, recordPath(NIL, unknown), { attended: true, sessionNumber: 1, version }),
    ];
    assert.deepEqual(asked.map((r) => [r.status, r.body]), nothing.map((r) => [r.status, r.body]));
    assert.ok(asked.every((r) => r.status === 404));
    assert.deepEqual((await search(therapist2, p.firstName)).body, { total: 0, clients: [] });
    const seen = (await therapist2.get('/staff/session-history')).body as Json;
    assert.ok(![...seen.toRecord, ...seen.sessions].some((x: Json) => x.clientId === p.clientId));
    assert.equal((await seatOf(s, p)).status, 'confirmed');
    const denied = await owner.query("SELECT 1 FROM audit.access_log WHERE outcome = 'denied' AND appointment_id = $1", [s]);
    assert.equal(denied.rowCount, 2, '§10.5: the refused looks are logged');
    // Therapist 1 reaches all of it, and not the family's emails.
    assert.equal(((await search(therapist1, p.firstName)).body as Json).total, 1);
    const mine = await profile(p, therapist1);
    assert.deepEqual([mine.office, mine.family[0].accountEmail], [false, null]);
    assert.equal((await save(therapist1, s, p, true, 1)).status, 200);
  });

  it('case 5: Therapist 1 doesn’t see the client’s sessions with another therapist', async () => {
    const p = await parent();
    const own = await session([p], program, { staff: one });
    const theirs = await session([p], program);
    await save(office, theirs, p, true, 9);
    const mine = await profile(p, therapist1);
    assert.deepEqual([mine.past.map((s: Json) => s.appointmentId), mine.pastTotal, mine.last], [[own], 1, null]);
    assert.equal(codeOf(await read(therapist1, theirs, p)), '404 not_found');
    assert.deepEqual(((await read(therapist1, own, p)).body as Json).program.used, []);
  });

  it('case 2: a session with two children is recorded one child at a time, and each parent still sees only their own', async () => {
    const [a, b] = [await parent(), await parent()];
    const s = await session([a, b], shared);
    const r = await save(office, s, a, true, 1);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(!JSON.stringify(r.body).includes(b.firstName));
    assert.deepEqual([(await seatOf(s, a)).status, (await seatOf(s, b)).status], ['attended', 'confirmed']);
    assert.equal(((await read(office, s, b)).body as Json).canChange, false, 'the whole session stays where it is');
    const mine = JSON.stringify((await a.b.get(`/portal/appointments/${s}`)).body);
    assert.ok(mine.includes(a.firstName) && !mine.includes(b.firstName) && !mine.includes(b.clientId));
  });

  it('§4.22: the parent is never told who recorded a session or when', async () => {
    const p = await parent();
    const s = await session([p], program);
    await save(office, s, p, false, 3);
    const seen = JSON.stringify((await p.b.get(`/portal/appointments/${s}`)).body);
    assert.ok(seen.includes('no_show'), 'positive control');
    assert.ok(!seen.includes('recorded') && !seen.includes(boss.displayName) && !seen.includes('sessionNumber'));
  });

  it('cases 8 and 9: a body can’t set who recorded, when, a role, an exception or another status', async () => {
    const p = await parent();
    const s = await session([p], program);
    const good = { attended: true, sessionNumber: 1, version: ((await read(office, s, p)).body as Json).version };
    for (const extra of [
      { recordedByUserId: one.id }, { recordedAt: '2020-01-01T00:00:00Z' }, { status: 'cancelled' }, { overrideRules: ['prerequisite'] },
      { ruleOverrideReason: 'other' }, { role: 'admin' }, { clientId: NIL }, { attended: 'yes' }, { version: 'x' },
    ]) {
      assert.equal(codeOf(await put(office, recordPath(s, p), { ...good, ...extra })), '400 validation_failed', JSON.stringify(extra));
    }
    assert.equal((await put(office, `/staff/clients/${p.clientId}/services`, { bookingTypeIds: [], grantedByUserId: one.id })).status, 400);
    assert.equal((await seatOf(s, p)).status, 'confirmed');
  });

  it('case 14: the search words and every name stay out of the API log, the access log and the change log', async () => {
    const p = await parent();
    const words = `Marrakesh${randomUUID().slice(0, 6)}`;
    await search(office, words);
    const s = await session([p], program);
    await save(office, s, p, true, 1);
    await office.get(`/staff/session-history?clientId=${p.clientId}`);
    const logs = server.logs.join('\n');
    assert.ok(logs.includes('/staff/clients/search'), 'positive control: the route is in the request log');
    for (const secret of [words, words.toLowerCase(), p.firstName, p.familyName, p.guardianName, p.parent!.email]) {
      assert.ok(!logs.includes(secret), secret);
    }
    const rows = await owner.query<{ n: string }>(
      `SELECT count(*) AS n FROM (SELECT to_jsonb(x)::text AS t FROM audit.access_log x UNION ALL SELECT to_jsonb(c)::text FROM audit.change_log c) z
       WHERE z.t ILIKE '%' || $1 || '%' OR z.t LIKE '%' || $2 || '%'`,
      [words, p.firstName],
    );
    assert.equal(Number(rows.rows[0]!.n), 0);
  });
});
