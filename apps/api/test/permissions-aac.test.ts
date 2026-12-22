import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import type pg from 'pg';
import { CONTROLLERS } from '../src/app.js';
import { routeRules } from '../src/common/access.js';
import type { OutgoingMail } from '../src/mail/mailer.js';
import { OutboxWorker, SENT_KINDS } from '../src/notifications/outbox.worker.js';
import { type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, deliver, makeFamily, makeTherapist, makeType, send } from './booking-kit.js';
import { png } from './payments-kit.js';
import { fromDatabase } from '../src/booking/booking.service.js';
import type { ProblemException } from '../src/common/problem.js';
import { ORIGIN, type TestServer, loginPool, ownerPool, startServer } from './helpers.js';
import { type CalendarStaff, at, manilaDate, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases AAC screening requests touch (ADR 0052; SKILL.md §4, §5.21, §5.31,
// §5.32; design/aac-requests/spec.md), through HTTP: 1, 4, 5, 6, 7, 9, 10, 11, 12 and 14, plus one open request per
// child, the steps a request takes, stale and simultaneous answers, and the emails (§6.5 E67a, §6.8). The rules the
// database holds are tested against it directly in db/tests/36_aac_screening_requests.sql and
// 37_aac_requests_concurrent.sh. Synthetic families only (§1.3).

let server: TestServer;
let owner: pg.Pool;
let workerPool: pg.Pool;
let plain: MadeType;
let aacType: MadeType;
let boss: CalendarStaff; // admin with a calendar: the clinic owner of Launch 2 (§4.23)
let office: Browser;
let coordinator: Browser;
let therapist: Browser;
let therapistAccount: CalendarStaff;
let otherTherapist: Browser;

/** In every note and tool name this file sends: it may turn up in no log, no outbox row and no change-log row. */
const MARK = `Wyvernote${randomUUID().slice(0, 6)}`;

interface Parent extends Family {
  readonly b: Browser;
}
async function parent(opts: { link?: 'confirmed' | 'pending'; ageYears?: number } = {}): Promise<Parent> {
  const f = await makeFamily(owner, opts);
  return { ...f, b: await signedIn(server, f.parent!) };
}

const key = (k: string = randomUUID()) => ({ 'Idempotency-Key': k });
const codeOf = (a: Answer): string => `${a.status} ${String(a.body?.code ?? 'ok')}`;

function form(clientId: string, over: Json = {}): Json {
  return {
    clientId,
    communicationMethods: ['pointing', 'pictures'],
    usesAacTool: true,
    aacToolName: `Board ${MARK}`,
    preferredMode: 'either',
    homeLanguages: ['fil', 'en'],
    note: `Good days are Tuesdays ${MARK}`,
    ...over,
  };
}
const create = (p: Parent, over: Json = {}, k?: string): Promise<Answer> => send(p.b, '/portal/aac-requests', form(p.clientId, over), k);

async function sent(p: Parent): Promise<string> {
  const r = await create(p);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return (r.body as Json).requestId as string;
}

const card = async (p: Parent, clientId: string = p.clientId): Promise<Json> => {
  const r = await p.b.get('/portal/children');
  assert.equal(r.status, 200);
  return ((r.body as Json).children as Json[]).find((c) => c.clientId === clientId)!;
};

async function statusOf(requestId: string): Promise<string> {
  return (await owner.query<{ s: string }>('SELECT status::text AS s FROM lfh.aac_screening_request WHERE id = $1', [requestId])).rows[0]!.s;
}

/** Each booking of this file on its own hour of boss's calendar (online: no room is shared with other files). */
let hourNo = 0;
function nextHour(): string {
  const n = hourNo;
  hourNo += 1;
  return at(manilaDate(44 + Math.floor(n / 9)), `${String(8 + (n % 9)).padStart(2, '0')}:00`);
}
/** A session's time passes, so it can be recorded (§5.33): each one on its own hour in the past. */
let endedNo = 0;
async function ended(appointmentId: string): Promise<void> {
  endedNo += 1;
  await owner.query(
    "UPDATE lfh.appointment SET slot = tstzrange(now() - make_interval(hours => $2), now() - make_interval(hours => $2) + interval '1 hour') WHERE id = $1",
    [appointmentId, 24 + endedNo * 2],
  );
}
const book = (b: Browser, requestId: string, over: Json = {}, k?: string) =>
  send(b, `/staff/aac-requests/${requestId}/book`, { version: 1, mode: 'online', consentRecorded: true, start: nextHour(), ...over }, k);
const close = (b: Browser, requestId: string, over: Json = {}) => send(b, `/staff/aac-requests/${requestId}/close`, { version: 1, reason: 'not_reached', ...over });
const contacted = (b: Browser, requestId: string, over: Json = {}) => send(b, `/staff/aac-requests/${requestId}/contacted`, { version: 1, ...over });

before(async () => {
  server = await startServer();
  owner = ownerPool();
  workerPool = loginPool('lfh_worker');
  plain = await makeType(owner);
  const t = await owner.query<{ id: string; name: string }>("SELECT id, name FROM lfh.booking_type WHERE code = 'aac_screening'");
  aacType = { id: t.rows[0]!.id, code: 'aac_screening', name: t.rows[0]!.name };
  boss = await makeTherapist(owner, 'admin', [plain, aacType]);
  office = await signedIn(server, boss);
  coordinator = await signedIn(server, await createAccount(owner, 'coordinator', { recoveryCodes: 4 }));
  therapistAccount = await makeTherapist(owner, 'therapist', [plain]);
  await deliver(owner, therapistAccount.therapistId, [aacType]);
  therapist = await signedIn(server, therapistAccount);
  otherTherapist = await signedIn(server, await makeTherapist(owner, 'therapist', [plain, aacType]));
});
after(async () => {
  await workerPool.end();
  await owner.end();
  await server.close();
});

describe('the parent: form, send, card, see what you sent (spec §2 to §4)', () => {
  it('the form lists the parent’s children with "may ask" and the account’s contact details; never a "self" link', async () => {
    const p = await parent();
    await owner.query(
      `WITH c AS (INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
                  VALUES ('Selfie', 'Adult', date '1980-01-01', $2) RETURNING id)
       INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       SELECT $1, c.id, 'self', 'confirmed', $2, $2, now() FROM c`,
      [p.guardianId, boss.id],
    );
    const r = await p.b.get('/portal/aac-requests/form');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const body = r.body as Json;
    assert.deepEqual(body.children, [{ clientId: p.clientId, firstName: p.firstName, initial: p.familyName.slice(0, 1), link: 'confirmed', mayAsk: true, adult: false }]);
    assert.deepEqual(body.contact, { name: p.guardianName, email: p.parent!.email, phone: '+15550100777' });
  });

  it('sends a request; the database works out who it is for; the card shows "waiting"; a second one is 409 already_requested', async () => {
    const p = await parent({ ageYears: 14 });
    const before = await card(p);
    assert.deepEqual([before.aac, before.mayAskAac], [null, true]);
    const r = await create(p, { note: `  ${MARK} spaces  ` });
    assert.equal(r.status, 201);
    const requestId = (r.body as Json).requestId as string;
    assert.deepEqual(r.body, { requestId, clientId: p.clientId });
    const row = (await owner.query('SELECT for_whom::text, age_group::text, status::text, version, note, guardian_id, submitted_by_user_id FROM lfh.aac_screening_request WHERE id = $1', [requestId])).rows[0];
    assert.deepEqual(row, { for_whom: 'my_child', age_group: 'teen', status: 'submitted', version: 1, note: `${MARK} spaces`, guardian_id: p.guardianId, submitted_by_user_id: p.parent!.id });
    const c = await card(p);
    assert.equal(c.mayAskAac, false);
    assert.deepEqual({ ...c.aac, sentAt: typeof c.aac.sentAt }, { state: 'waiting', requestId, mine: true, sentAt: 'string', didNotGoAhead: null, screening: null, adult: false });
    assert.equal(codeOf(await create(p)), '409 already_requested');
    const f = (await p.b.get('/portal/aac-requests/form')).body as Json;
    assert.equal((f.children as Json[])[0]!.mayAsk, false, 'AR-13');
    const mine = await p.b.get(`/portal/aac-requests/${requestId}`);
    assert.deepEqual({ ...(mine.body as Json), sentAt: typeof (mine.body as Json).sentAt }, {
      requestId, sentAt: 'string', communicationMethods: ['pointing', 'pictures'], usesAacTool: true, aacToolName: `Board ${MARK}`,
      preferredMode: 'either', homeLanguages: ['fil', 'en'], note: `${MARK} spaces`,
    });
  });

  it('Decision 3: a person of 18 or over never gets a request, whatever the relationship; an open one goes on (§5.32)', async () => {
    const p = await parent();
    const born = async (clientId: string, days: number) =>
      owner.query(
        "UPDATE lfh.client SET date_of_birth = ((now() AT TIME ZONE 'Asia/Manila')::date - interval '18 years')::date + $2::int WHERE id = $1",
        [clientId, days],
      );
    const child = async () => ((await p.b.get('/portal/aac-requests/form')).body as Json).children[0] as Json;
    await born(p.clientId, 0); // 18 today at the clinic
    assert.deepEqual([(await child()).mayAsk, (await child()).adult], [false, true], 'AR-14, not AR-13');
    assert.deepEqual([(await card(p)).aac, (await card(p)).mayAskAac], [null, false], 'no "Ask" link');
    assert.equal(codeOf(await create(p)), '409 request_not_possible');
    assert.equal((await owner.query('SELECT 1 FROM lfh.aac_screening_request WHERE client_id = $1', [p.clientId])).rowCount, 0, 'nothing was saved');
    await born(p.clientId, 1); // 18 tomorrow
    assert.deepEqual([(await child()).mayAsk, (await child()).adult], [true, false]);
    const requestId = await sent(p);
    await born(p.clientId, 0); // the birthday comes while the request waits
    const c = await card(p);
    assert.deepEqual([c.aac.state, c.aac.adult, c.mayAskAac], ['waiting', true, false]);
    assert.deepEqual([(await child()).mayAsk, (await child()).adult], [false, true], 'AR-14 even with a request');
    assert.equal((await contacted(office, requestId)).status, 200, 'the clinic can still answer it');
    assert.equal((await send(p.b, `/portal/aac-requests/${requestId}/withdraw`)).status, 200);
    assert.equal(codeOf(await create(p)), '409 request_not_possible');
  });

  it('checks every field again (spec §3.2), and "Which one" only with a board, app or device', async () => {
    const p = await parent();
    const bad: Array<[Json, string]> = [
      [{ communicationMethods: [] }, 'communicationMethods'],
      [{ communicationMethods: ['speech', 'telepathy'] }, 'communicationMethods'],
      [{ communicationMethods: ['speech', 'speech'] }, 'communicationMethods'],
      [{ usesAacTool: 'yes' }, 'usesAacTool'],
      [{ aacToolName: 'x'.repeat(101) }, 'aacToolName'],
      [{ preferredMode: 'phone' }, 'preferredMode'],
      [{ homeLanguages: [] }, 'homeLanguages'],
      [{ homeLanguages: ['fil', 'xx'] }, 'homeLanguages'],
      [{ note: 'x'.repeat(501) }, 'note'],
      [{ note: 'bell\u0007' }, 'note'],
      [{ clientId: 'not-an-id' }, 'clientId'],
      [{ usesAacTool: false, aacToolName: 'A board' }, 'aacToolName'],
    ];
    for (const [over, field] of bad) {
      const r = await create(p, over);
      assert.equal(codeOf(r), '400 validation_failed', JSON.stringify(over));
      assert.ok(((r.body as Json).errors as Json[]).some((e) => e.field === field), `${field}: ${JSON.stringify(r.body)}`);
    }
    assert.equal(codeOf(await create(p, { homeLanguages: ['fil', 'en', 'nan', 'ceb', 'bik', 'other'], note: 'line one\nline two', aacToolName: '' })), '201 ok', 'all six languages (spec §11 item 3)');
    assert.equal((await owner.query("SELECT 1 FROM lfh.aac_screening_request WHERE client_id = $1 AND aac_tool_name IS NULL", [p.clientId])).rowCount, 1, 'empty = none');
  });

  it('case 4: a parent with only a pending link may ask, and sees only the request and what they sent', async () => {
    const p = await parent();
    const add = await send(p.b, '/portal/children', { givenName: `${MARK}Pending`, familyName: 'Okonkwo', dateOfBirth: '2020-02-02', relationship: 'father' });
    const clientId = (add.body as Json).clientId as string;
    const made = await create(p, { clientId });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const requestId = (made.body as Json).requestId as string;
    assert.equal((await card(p, clientId)).aac.state, 'waiting');
    assert.equal((await p.b.get(`/portal/aac-requests/${requestId}`)).status, 200);
    assert.equal((await p.b.get('/portal/appointments')).status, 200);
    assert.deepEqual(((await p.b.get('/portal/appointments')).body as Json).appointments, []);
    assert.equal(codeOf(await book(office, requestId)), '409 child_not_linked', 'Decision 14: not bookable before the link');
    const detail = (await office.get(`/staff/aac-requests/${requestId}`)).body as Json;
    assert.deepEqual([detail.childLinked, detail.booking, typeof detail.linkRequestId], [false, null, 'string'], 'AR-125');
  });

  it('the child’s other parent sees the state on the card, but not the answers, and can’t withdraw (sent by one account)', async () => {
    const p = await parent();
    const requestId = await sent(p);
    const other = await parent();
    await owner.query(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       VALUES ($1, $2, 'father', 'confirmed', $3, $3, now())`,
      [other.guardianId, p.clientId, boss.id],
    );
    const c = await card(other, p.clientId);
    assert.deepEqual([c.aac.state, c.aac.mine, c.mayAskAac], ['waiting', false, false]);
    assert.equal(codeOf(await other.b.get(`/portal/aac-requests/${requestId}`)), '404 not_found');
    assert.equal(codeOf(await send(other.b, `/portal/aac-requests/${requestId}/withdraw`)), '404 not_found');
    assert.equal(codeOf(await create({ ...other, clientId: p.clientId })), '409 already_requested', 'O7: one open request per child');
    assert.equal(await statusOf(requestId), 'submitted');
  });
});

describe('case 1: another family’s IDs look exactly like IDs that don’t exist', () => {
  it('send, read and withdraw with Parent B’s child or request answer the same 404 as an unknown one', async () => {
    const [a, b] = [await parent(), await parent()];
    const bRequest = await sent(b);
    const answers: string[] = [];
    for (const [clientId, requestId] of [[b.clientId, bRequest], [randomUUID(), randomUUID()]] as const) {
      const made = await send(a.b, '/portal/aac-requests', form(clientId));
      const read = await a.b.get(`/portal/aac-requests/${requestId}`);
      const gone = await send(a.b, `/portal/aac-requests/${requestId}/withdraw`);
      answers.push(JSON.stringify([made.status, made.body, read.status, read.body, gone.status, gone.body]));
    }
    assert.equal(answers[0], answers[1]);
    assert.ok(answers[0]!.includes('"not_found"'));
    assert.equal(await statusOf(bRequest), 'submitted');
    assert.equal((await owner.query('SELECT 1 FROM lfh.aac_screening_request WHERE client_id = $1', [b.clientId])).rowCount, 1);
    assert.equal(((await card(a)).aac), null, 'nothing of B on A’s card');
  });
});

describe('withdraw (O8, spec §5)', () => {
  it('only while waiting; a retry answers the same; afterwards "Ask" is back at once; no email', async () => {
    const p = await parent();
    const requestId = await sent(p);
    const k = randomUUID();
    assert.deepEqual((await send(p.b, `/portal/aac-requests/${requestId}/withdraw`, {}, k)).body, { requestId });
    assert.equal((await send(p.b, `/portal/aac-requests/${requestId}/withdraw`, {}, k)).status, 200, 'the same withdrawal again');
    assert.equal(codeOf(await send(p.b, `/portal/aac-requests/${requestId}/withdraw`)), '404 not_found', 'AR-76');
    assert.equal(await statusOf(requestId), 'withdrawn');
    const c = await card(p);
    assert.deepEqual([c.aac, c.mayAskAac], [null, true], 'AR-59');
    assert.equal(codeOf(await office.get(`/staff/aac-requests/${requestId}`)), '409 request_withdrawn', 'AR-162');
    assert.equal(codeOf(await close(office, requestId)), '409 request_withdrawn');
    assert.equal(codeOf(await book(office, requestId)), '409 request_withdrawn');
    const mails = await owner.query("SELECT 1 FROM lfh.notification WHERE screening_request_id = $1 AND kind = 'screening_update'", [requestId]);
    assert.equal(mails.rowCount, 0);
  });

  it('once booked or closed: 409 already_answered (AR-73)', async () => {
    const [p, q] = [await parent(), await parent()];
    const [x, y] = [await sent(p), await sent(q)];
    assert.equal((await book(office, x)).status, 201);
    assert.equal((await close(office, y)).status, 200);
    assert.equal(codeOf(await send(p.b, `/portal/aac-requests/${x}/withdraw`)), '409 already_answered');
    assert.equal(codeOf(await send(q.b, `/portal/aac-requests/${y}/withdraw`)), '409 already_answered', 'AR-73: closed meanwhile');
    assert.equal(codeOf(await q.b.get(`/portal/aac-requests/${y}`)), '404 not_found', 'but its answers are out of the parent’s view');
  });

  it('ADR 0055 Decision 14: a request withdrawn because the clinic ended the link answers request_withdrawn_link_ended, not "the parent withdrew"', async () => {
    const p = await parent();
    const requestId = await sent(p);
    const link = await owner.query<{ id: string }>(
      "SELECT l.id FROM lfh.guardian_client_link l WHERE l.client_id = $1 AND l.status = 'confirmed'",
      [p.clientId],
    );
    assert.equal(link.rowCount, 1);
    assert.equal((await send(office, `/staff/links/${link.rows[0]!.id}/end`, { reason: 'entered_in_error' })).status, 200);
    assert.equal(await statusOf(requestId), 'withdrawn', 'the end withdrew it');
    assert.equal(codeOf(await close(office, requestId)), '409 request_withdrawn_link_ended');
    assert.equal(codeOf(await contacted(office, requestId)), '409 request_withdrawn_link_ended');
    assert.equal(codeOf(await book(office, requestId)), '409 request_withdrawn_link_ended');
    assert.equal(codeOf(await office.get(`/staff/aac-requests/${requestId}`)), '409 request_withdrawn', 'reading it: unchanged');
    // The parent's own withdrawal, then the link ends: still the parent's withdrawal (the change log keeps who did it).
    const q = await parent();
    const own = await sent(q);
    assert.equal((await send(q.b, `/portal/aac-requests/${own}/withdraw`)).status, 200);
    const qLink = (await owner.query<{ id: string }>("SELECT id FROM lfh.guardian_client_link WHERE client_id = $1 AND status = 'confirmed'", [q.clientId])).rows[0]!.id;
    assert.equal((await send(office, `/staff/links/${qLink}/end`, { reason: 'entered_in_error' })).status, 200);
    assert.equal(codeOf(await close(office, own)), '409 request_withdrawn');
  });

  it('Decision 13: withdrawing a waiting child request withdraws that child’s open screening request', async () => {
    const p = await parent();
    const add = await send(p.b, '/portal/children', { givenName: `${MARK}Kid`, familyName: 'Okonkwo', dateOfBirth: '2021-05-03', relationship: 'mother' });
    const clientId = (add.body as Json).clientId as string;
    const requestId = (await create(p, { clientId }).then((r) => r.body as Json)).requestId as string;
    assert.equal((await send(p.b, `/portal/children/${clientId}/withdraw`)).status, 200);
    assert.equal(await statusOf(requestId), 'withdrawn');
  });
});

describe('the clinic: list, one request, contacted, close, book (spec §9)', () => {
  it('lists waiting oldest first with the chip, counts them, shows one with answers, version and booking needs; logs the look', async () => {
    const [p, q] = [await parent(), await parent({ ageYears: 15 })];
    const [x, y] = [await sent(p), await sent(q)];
    const l = await office.get('/staff/aac-requests?list=waiting');
    assert.equal(l.status, 200);
    const rows = ((l.body as Json).requests as Json[]).filter((r) => r.requestId === x || r.requestId === y);
    assert.deepEqual(rows.map((r) => [r.requestId, r.chip, r.ageGroup, r.childLinked, r.parentSees, r.relationship]), [
      [x, 'new', 'child', true, true, 'mother'],
      [y, 'new', 'teen', true, true, 'mother'],
    ]);
    const count = ((await office.get('/staff/aac-requests/count')).body as Json).waiting as number;
    assert.equal(count, (l.body as Json).waiting);
    assert.ok(count >= 2);
    const d = (await coordinator.get(`/staff/aac-requests/${x}`)).body as Json;
    assert.deepEqual([d.version, d.status, d.email, d.linkRequestId], [1, 'submitted', p.parent!.email, null]);
    assert.deepEqual(d.answers.homeLanguages, ['fil', 'en']);
    assert.deepEqual(
      [d.booking.bookingTypeId, d.booking.needsPayment, d.booking.consentOnFile, d.booking.consent.version],
      [aacType.id, false, false, 'test-v1'],
    );
    const logged = await owner.query("SELECT 1 FROM audit.access_log WHERE resource = 'screening' AND client_id = $1 AND action = 'view' AND outcome = 'allowed'", [p.clientId]);
    assert.equal(logged.rowCount, 1, '§10.5: opening a request is recorded');
  });

  it('mark as contacted: no email, twice is once, a stale version is answered; Contacted chip', async () => {
    const p = await parent();
    const x = await sent(p);
    assert.deepEqual((await contacted(office, x)).body, { requestId: x });
    assert.equal((await contacted(office, x)).status, 200);
    assert.equal(await statusOf(x), 'under_review');
    const row = ((await office.get('/staff/aac-requests?list=waiting')).body as Json).requests.find((r: Json) => r.requestId === x);
    assert.equal(row.chip, 'contacted');
    assert.equal(codeOf(await contacted(office, x, { version: 7 })), '409 request_answered');
    assert.equal((await owner.query("SELECT 1 FROM lfh.notification WHERE screening_request_id = $1 AND kind = 'screening_update'", [x])).rowCount, 0);
  });

  it('close with a reason: Past for the clinic with the reason; for the family "Closed" with no reason and no date; one nameless email', async () => {
    const p = await parent();
    const x = await sent(p);
    assert.equal(codeOf(await close(office, x, { reason: 'because' })), '400 validation_failed', 'no free text (ADR 0023)');
    assert.equal(codeOf(await close(office, x, { version: 2 })), '409 request_answered');
    assert.deepEqual((await close(office, x, { reason: 'family_asked' })).body, { requestId: x });
    assert.equal(codeOf(await close(office, x)), '409 request_answered', 'AR-163');
    const past = ((await office.get('/staff/aac-requests?list=past')).body as Json).requests.find((r: Json) => r.requestId === x);
    assert.deepEqual([past.chip, past.closeReason, typeof past.closedAt], ['closed', 'family_asked', 'string']);
    const c = await card(p);
    assert.deepEqual(c.aac, { state: 'closed', requestId: null, mine: false, sentAt: null, didNotGoAhead: null, screening: null, adult: false });
    assert.equal(c.mayAskAac, false, 'O10');
    assert.equal(codeOf(await p.b.get(`/portal/aac-requests/${x}`)), '404 not_found');
    const everything = JSON.stringify([(await p.b.get('/portal/children')).body, (await p.b.get('/portal/aac-requests/form')).body]);
    assert.ok(!everything.includes('family_asked') && !everything.includes(x), '§5.31: no reason, no ID of the closed request');
    assert.equal(codeOf(await create(p)), '409 request_not_possible');
  });

  it('books the screening and the request in one step: Booked for the clinic, the card shows it; a stale version, a busy time and a busy child are refused', async () => {
    const p = await parent();
    const x = await sent(p);
    assert.equal(codeOf(await book(office, x, { version: 2 })), '409 request_answered');
    assert.equal(codeOf(await book(office, x, { consentRecorded: undefined })), '409 consent_required');
    const start = nextHour();
    const r = await book(office, x, { start });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const s = (r.body as Json).screening as Json;
    assert.deepEqual([s.start, s.mode, s.state], [start, 'online', 'confirmed']);
    assert.equal(await statusOf(x), 'scheduled');
    const q = (await owner.query('SELECT handled_by_user_id, version FROM lfh.aac_screening_request WHERE id = $1', [x])).rows[0];
    assert.deepEqual(q, { handled_by_user_id: boss.id, version: 2 });
    const seat = (await owner.query('SELECT booked_by_user_id, status::text FROM lfh.appointment_participant WHERE appointment_id = $1', [s.appointmentId])).rows[0];
    assert.deepEqual(seat, { booked_by_user_id: boss.id, status: 'confirmed' });
    const c = await card(p);
    assert.deepEqual([c.aac.state, c.aac.screening.appointmentId, c.nextSession.appointmentId], ['booked', s.appointmentId, s.appointmentId]);
    const booked = ((await office.get('/staff/aac-requests?list=booked')).body as Json).requests.find((row: Json) => row.requestId === x);
    assert.equal(booked.chip, 'booked');
    assert.equal(codeOf(await close(office, x)), '409 request_answered', 'AR-128: cancel first');
    // Another family at the same time on the same calendar; then this child at a time it already has a session.
    const other = await parent();
    const y = await sent(other);
    assert.equal(codeOf(await book(office, y, { start })), '409 slot_taken');
    assert.equal(await statusOf(y), 'submitted', 'nothing was booked: the request waits');
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [other.clientId])).rowCount, 0);
  });

  it('case 7: the same child can’t be booked at a time it already has a session (AR-151)', async () => {
    const p = await parent();
    const x = await sent(p);
    const start = nextHour();
    const first = await send(office, '/staff/therapists/me/appointments', {
      clientId: p.clientId, guardianId: p.guardianId, bookingTypeId: plain.id, mode: 'online', consentRecorded: true, start,
    });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(codeOf(await book(office, x, { start, therapistId: therapistAccount.therapistId })), '409 child_already_booked');
    assert.equal(await statusOf(x), 'submitted');
  });

  it('case 7: booking a child’s screening and another session of that child at the same moment, on two calendars: exactly one succeeds', async () => {
    for (let round = 0; round < 3; round += 1) {
      const p = await parent();
      const x = await sent(p);
      const start = nextHour();
      const answers = await Promise.all([
        book(office, x, { start, therapistId: therapistAccount.therapistId }),
        send(coordinator, `/staff/therapists/${boss.therapistId}/appointments`, {
          clientId: p.clientId, guardianId: p.guardianId, bookingTypeId: plain.id, mode: 'online', consentRecorded: true, start,
        }),
      ]);
      assert.deepEqual(answers.map(codeOf).sort(), ['201 ok', '409 child_already_booked'], `round ${round}`);
      const seats = await owner.query("SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1 AND status IN ('pending', 'confirmed')", [p.clientId]);
      assert.equal(seats.rowCount, 1);
      assert.equal(await statusOf(x), answers[0]!.status === 201 ? 'scheduled' : 'submitted', 'the request moves only with its booking');
    }
  });

  it('LF044 (the link ended while the screening was being booked) is 409 child_not_linked, not a 500', () => {
    const e = fromDatabase(Object.assign(new Error('link'), { code: 'LF044' }), 'coordinator') as ProblemException;
    assert.deepEqual([e.getStatus?.(), e.code], [409, 'child_not_linked']);
  });

  it('the calendar names the service by its code, so the session panel doesn’t depend on an editable name (AR-170)', async () => {
    const p = await parent();
    const start = nextHour();
    const r = await book(office, await sent(p), { start });
    const id = ((r.body as Json).screening as Json).appointmentId as string;
    const day = start.slice(0, 10);
    const cal = await office.get(`/staff/therapists/me/calendar?view=day&date=${day}`);
    assert.equal(cal.status, 200, JSON.stringify(cal.body));
    assert.equal(((cal.body as Json).appointments as Json[]).find((a) => a.id === id)!.serviceCode, 'aac_screening');
  });

  it('case 6: two bookings of the same time on one calendar, sent at the same moment: exactly one 201, the other 409 slot_taken', async () => {
    const [p, q] = [await parent(), await parent()];
    const [x, y] = [await sent(p), await sent(q)];
    const start = nextHour();
    const answers = await Promise.all([book(office, x, { start }), book(coordinator, y, { start, therapistId: boss.therapistId })]);
    assert.deepEqual(answers.map(codeOf).sort(), ['201 ok', '409 slot_taken']);
    assert.deepEqual([await statusOf(x), await statusOf(y)].sort(), ['scheduled', 'submitted']);
  });

  it('booking and closing the same request at the same moment: exactly one wins (AR-163)', async () => {
    const p = await parent();
    const x = await sent(p);
    const answers = await Promise.all([book(office, x), close(coordinator, x)]);
    const codes = answers.map(codeOf);
    assert.ok(
      JSON.stringify(codes) === JSON.stringify(['201 ok', '409 request_answered']) || JSON.stringify(codes) === JSON.stringify(['409 request_answered', '200 ok']),
      codes.join(),
    );
    const appointments = await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [p.clientId]);
    assert.equal(appointments.rowCount, (await statusOf(x)) === 'scheduled' ? 1 : 0, 'both or neither');
  });
});

describe('a screening that doesn’t go ahead, and a done one (O9, spec §11 item 1, §5.21)', () => {
  const mails: OutgoingMail[] = [];
  const worker = (): OutboxWorker =>
    new OutboxWorker(workerPool, { send: async (mail) => { mails.push(mail); } }, { replyTo: 'clinic.inbox@example.invalid', publicOrigin: ORIGIN });
  beforeEach(async () => {
    mails.length = 0;
    await owner.query(
      "UPDATE lfh.notification SET status = 'cancelled', payload = NULL, locked_at = NULL WHERE kind = ANY($1::lfh.notification_kind[]) AND status IN ('pending', 'sending')",
      [SENT_KINDS],
    );
  });

  it('the parent cancels: the request waits again with "didn’t go ahead"; the page says so (AR-80); the email has E67a', async () => {
    const p = await parent();
    const x = await sent(p);
    const appointmentId = (((await book(office, x)).body as Json).screening as Json).appointmentId as string;
    assert.equal(((await p.b.get(`/portal/appointments/${appointmentId}`)).body as Json).fromAacRequest, true);
    await worker().runOnce();
    mails.length = 0;
    const r = await send(p.b, `/portal/appointments/${appointmentId}/cancel`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((r.body as Json).fromAacRequest, true, 'AR-81');
    assert.equal(await statusOf(x), 'under_review');
    const c = await card(p);
    assert.deepEqual([c.aac.state, typeof c.aac.didNotGoAhead, c.aac.requestId], ['waiting', 'string', x]);
    const row = ((await office.get('/staff/aac-requests?list=waiting')).body as Json).requests.find((q: Json) => q.requestId === x);
    assert.deepEqual([row.chip, typeof row.previousScreening], ['again', 'string']);
    await worker().runOnce();
    const m = mails.find((x2) => x2.subject.startsWith('Your session was cancelled'));
    assert.ok(m, 'the cancellation email went');
    assert.ok(m.text.includes('The clinic will call or message you to agree a new time for the screening. If you no longer need it, you can withdraw the request in your portal. [NEEDS CLINIC APPROVAL]'));
    assert.ok(m.text.includes(`Open in portal: ${ORIGIN}/portal/children`));
    assert.ok(!m.text.includes('To book another time'), 'E67a in place of E67');
    // Booked again, then missed: back to waiting too.
    const again = (((await book(office, x, { version: 3 })).body as Json).screening as Json).appointmentId as string;
    await ended(again);
    await owner.query("UPDATE lfh.appointment_participant SET status = 'no_show' WHERE appointment_id = $1", [again]);
    assert.equal(await statusOf(x), 'under_review');
  });

  it('a cancelled session that wasn’t an AAC screening keeps E67', async () => {
    const p = await parent();
    const first = await send(office, '/staff/therapists/me/appointments', {
      clientId: p.clientId, guardianId: p.guardianId, bookingTypeId: plain.id, mode: 'online', consentRecorded: true, start: nextHour(),
    });
    const id = (first.body as Json).id as string;
    await send(p.b, `/portal/appointments/${id}/cancel`);
    await worker().runOnce();
    const m = mails.find((x) => x.subject.startsWith('Your session was cancelled'))!;
    assert.ok(m.text.includes('To book another time, open the portal or message us.'));
    assert.ok(!m.text.includes('screening'));
  });

  it('a closed request: the §6.8 email word for word, no name, no reason; none when the parent no longer sees the child', async () => {
    const p = await parent();
    const x = await sent(p);
    await close(office, x, { reason: 'duplicate' });
    await worker().runOnce();
    assert.equal(mails.length, 1);
    const m = mails[0]!;
    assert.deepEqual([m.to, m.subject], [p.parent!.email, 'There is an update in your portal - Love Faith Hope']);
    assert.ok(m.text.includes('There is an update on a request you sent us. Please sign in to see it. [NEEDS CLINIC APPROVAL]'));
    assert.ok(m.text.includes(`Open my portal: ${ORIGIN}/portal/children`));
    const all = [m.subject, m.text, m.html].join('\n').replaceAll('/portal/children', '');
    for (const secret of [MARK, p.firstName, 'duplicate', 'screening', 'AAC', x, p.clientId]) {
      assert.ok(!all.includes(secret), secret);
    }
    mails.length = 0;
    const gone = await parent();
    const y = await sent(gone);
    await owner.query(
      "UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = $2, revoked_at = now(), revoke_reason = 'other' WHERE client_id = $1",
      [gone.clientId, boss.id],
    );
    // Since ADR 0055 Decision 14 an ended link withdraws the person's waiting requests for that client (§5.32), so the
    // request can't be closed any more, and nothing is emailed (AR-E1, §8.25).
    assert.equal(await statusOf(y), 'withdrawn', 'ADR 0055 Decision 14');
    assert.notEqual((await close(office, y)).status, 200);
    await worker().runOnce();
    assert.deepEqual(mails, [], 'AR-E1: none when the parent can’t see the child');
  });

  it('attended completes the request: "Screening done" on the card, no result; asking again here isn’t possible (AR-56)', async () => {
    const p = await parent();
    const x = await sent(p);
    const appointmentId = (((await book(office, x, { start: at(manilaDate(1), '06:00') })).body as Json).screening as Json).appointmentId as string;
    await ended(appointmentId);
    await owner.query("UPDATE lfh.appointment_participant SET status = 'attended' WHERE appointment_id = $1", [appointmentId]);
    assert.equal(await statusOf(x), 'completed');
    const c = await card(p);
    assert.deepEqual([c.aac.state, c.mayAskAac], ['done', false]);
    assert.equal(codeOf(await create(p)), '409 request_not_possible');
    const past = ((await office.get('/staff/aac-requests?list=past')).body as Json).requests.find((r: Json) => r.requestId === x);
    assert.equal(past.chip, 'done');
  });
});

describe('a screening that needs payment: the card’s payment state (AR-55 to AR-55e, §5.24 to §5.27)', () => {
  before(() => owner.query("UPDATE lfh.booking_type SET requires_payment = true WHERE code = 'aac_screening'"));
  after(() => owner.query("UPDATE lfh.booking_type SET requires_payment = false WHERE code = 'aac_screening'"));

  const REF = 'SYNREF7781';
  /** A screenshot on the seat; the database sets the source from the uploader's role. */
  async function proof(seatId: string, uploaderId: string): Promise<string> {
    const r = await owner.query<{ id: string }>(
      `WITH p AS (INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method, reference_no) VALUES ($1, $2, 'bank_transfer', $4) RETURNING id),
            i AS (INSERT INTO lfh.payment_proof (payment_id, content_type, image) SELECT p.id, 'image/png', $3 FROM p RETURNING payment_id)
       SELECT payment_id AS id FROM i`,
      [seatId, uploaderId, png(), REF],
    );
    return r.rows[0]!.id;
  }
  const review = (id: string, status: 'approved' | 'rejected', reason: string | null = null) =>
    owner.query(
      'UPDATE lfh.payment SET status = $2::lfh.payment_status, reject_reason = $3::lfh.payment_reject_reason, reviewed_by_user_id = $4, reviewed_at = now() WHERE id = $1',
      [id, status, reason, boss.id],
    );
  async function booked(): Promise<{ p: Parent; seatId: string }> {
    const p = await parent();
    const r = await book(office, await sent(p));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const s = (r.body as Json).screening as Json;
    assert.equal(s.state, 'waiting_for_payment');
    const seat = await owner.query<{ id: string }>('SELECT id FROM lfh.appointment_participant WHERE appointment_id = $1', [s.appointmentId]);
    return { p, seatId: seat.rows[0]!.id };
  }
  const shown = async (p: Parent, clientId?: string) => (await card(p, clientId)).aac.screening as Json;

  it('none, checking (sent by the family), not accepted, amount_mismatch, the limit of 3: only what the card needs', async () => {
    const { p, seatId } = await booked();
    const first = await shown(p);
    assert.deepEqual([first.state, first.payment], ['waiting_for_payment', { needed: true, proofs: 0, moreAllowed: 3, latest: null, amountMismatch: false }]);
    const one = await proof(seatId, p.parent!.id);
    assert.deepEqual((await shown(p)).payment, { needed: true, proofs: 1, moreAllowed: 2, latest: { from: 'portal', status: 'submitted' }, amountMismatch: false });
    await review(one, 'rejected', 'unclear');
    assert.deepEqual((await shown(p)).payment, { needed: true, proofs: 1, moreAllowed: 2, latest: { from: 'portal', status: 'rejected' }, amountMismatch: false });
    await review(await proof(seatId, p.parent!.id), 'rejected', 'amount_mismatch');
    assert.deepEqual((await shown(p)).payment, { needed: true, proofs: 2, moreAllowed: 1, latest: { from: 'portal', status: 'rejected' }, amountMismatch: true });
    await review(await proof(seatId, p.parent!.id), 'rejected', 'not_found');
    assert.deepEqual((await shown(p)).payment, { needed: true, proofs: 3, moreAllowed: 0, latest: { from: 'portal', status: 'rejected' }, amountMismatch: false });
    // Cases 14 and 15, §5.26, §5.27: never the image, the method, the reference number, another reason or an uploader.
    const all = JSON.stringify((await p.b.get('/portal/children')).body);
    for (const secret of [REF, 'bank_transfer', 'image/png', 'unclear', 'not_found', one, seatId]) {
      assert.ok(!all.includes(secret), secret);
    }
  });

  it('a screenshot the clinic added: checking, its refusal tells no reason, approved confirms the screening', async () => {
    const { p, seatId } = await booked();
    const one = await proof(seatId, boss.id);
    assert.deepEqual((await shown(p)).payment.latest, { from: 'staff', status: 'submitted' });
    await review(one, 'rejected', 'amount_mismatch');
    assert.deepEqual((await shown(p)).payment, { needed: true, proofs: 1, moreAllowed: 2, latest: { from: 'staff', status: 'rejected' }, amountMismatch: false }, 'ADR 0047: no reason of a staff upload');
    await review(await proof(seatId, boss.id), 'approved');
    await owner.query("UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE id = $1 AND status <> 'confirmed'", [seatId]);
    const s = await shown(p);
    assert.deepEqual([s.state, s.payment.latest], ['confirmed', { from: 'staff', status: 'approved' }]);
  });

  it('case 15: Parent B sees nothing of Parent A’s proof here, not even that there is one; the child’s other parent neither', async () => {
    const { p, seatId } = await booked();
    const b = await booked();
    await proof(seatId, p.parent!.id);
    assert.deepEqual((await shown(b.p)).payment, { needed: true, proofs: 0, moreAllowed: 3, latest: null, amountMismatch: false });
    assert.ok(!JSON.stringify((await b.p.b.get('/portal/children')).body).includes(p.clientId));
    const other = await parent();
    await owner.query(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       VALUES ($1, $2, 'father', 'confirmed', $3, $3, now())`,
      [other.guardianId, p.clientId, boss.id],
    );
    const s = await shown(other, p.clientId);
    assert.deepEqual([s.state, s.payment], ['waiting_for_payment', null], 'the seat is Parent A’s');
  });
});

describe('cases 5, 9, 10 and 11: who may call what', () => {
  const PORTAL = ['GET /portal/aac-requests/form', 'POST /portal/aac-requests', 'GET /portal/aac-requests/:requestId', 'POST /portal/aac-requests/:requestId/withdraw'];
  const OFFICE = [
    'GET /staff/aac-requests',
    'GET /staff/aac-requests/count',
    'GET /staff/aac-requests/:requestId',
    'POST /staff/aac-requests/:requestId/contacted',
    'POST /staff/aac-requests/:requestId/close',
    'POST /staff/aac-requests/:requestId/book',
  ];
  const STAFF = ['GET /staff/appointments/:appointmentId/aac-request'];

  it('case 10: the portal routes are parent only, the clinic routes office only, the screening answers staff only; the list is complete', () => {
    const rules = routeRules(CONTROLLERS)
      .filter((r) => /^(PortalAacController|StaffAacController|StaffAacAppointmentController)\./.test(r.route))
      .map((r) => [`${RequestMethod[r.method]} ${r.path}`, r.isPublic, r.stages, [...(r.roles ?? [])].sort().join()] as const);
    assert.deepEqual(rules.map((r) => r[0]).sort(), [...PORTAL, ...OFFICE, ...STAFF].sort());
    for (const [name, isPublic, stages, roles] of rules) {
      const want = PORTAL.includes(name) ? 'parent' : OFFICE.includes(name) ? 'admin,coordinator' : 'admin,coordinator,therapist';
      assert.deepEqual([isPublic, stages, roles], [false, null, want], name);
    }
  });

  it('cases 5, 10 and 11: a therapist, a parent, a step-1 staff session and no session reach no clinic route; staff reach no portal route', async () => {
    const p = await parent();
    const x = await sent(p);
    const fill = (path: string) => path.replace(':requestId', x).replace(':appointmentId', NIL);
    const bodies: Record<string, unknown> = {
      'POST /portal/aac-requests': form(p.clientId),
      'POST /staff/aac-requests/:requestId/contacted': { version: 1 },
      'POST /staff/aac-requests/:requestId/close': { version: 1, reason: 'other' },
      'POST /staff/aac-requests/:requestId/book': { version: 1, mode: 'online', consentRecorded: true, start: nextHour() },
    };
    const call = (b: Browser, name: string) => {
      const [method, path] = name.split(' ') as [string, string];
      const query = name === 'GET /staff/aac-requests' ? '?list=waiting' : '';
      return b.request(method, fill(path) + query, bodies[name] ?? {}, method === 'GET' ? {} : key());
    };
    const stepOne = new Browser(server);
    await stepOne.signIn(boss.email);
    const revoked = await signedIn(server, p.parent!);
    await owner.query('DELETE FROM lfh.user_session WHERE user_id = $1 AND created_at = (SELECT max(created_at) FROM lfh.user_session WHERE user_id = $1)', [p.parent!.id]);
    const signedOut = await signedIn(server, p.parent!);
    const cookie = signedOut.cookie;
    await signedOut.post('/auth/sign-out');
    signedOut.cookie = cookie;
    for (const name of OFFICE) {
      assert.equal((await call(therapist, name)).status, 403, `case 5: therapist ${name}`);
      assert.equal((await call(p.b, name)).status, 403, `case 10: parent ${name}`);
      assert.ok([401, 403].includes((await call(stepOne, name)).status), `case 10: step 1 only ${name}`);
      assert.equal((await call(new Browser(server), name)).status, 401, `case 11: no session ${name}`);
    }
    for (const name of STAFF) {
      assert.equal((await call(p.b, name)).status, 403, `case 10: parent ${name}`);
      assert.equal((await call(new Browser(server), name)).status, 401, `case 11: no session ${name}`);
    }
    for (const name of PORTAL) {
      for (const staff of [office, coordinator, therapist]) {
        assert.equal((await call(staff, name)).status, 403, `case 10: staff ${name}`);
      }
      assert.equal((await call(revoked, name)).status, 401, `case 11: revoked ${name}`);
      assert.equal((await call(signedOut, name)).status, 401, `case 11: signed out ${name}`);
    }
    assert.equal(await statusOf(x), 'submitted', 'and nothing was answered');
  });

  it('case 5: a therapist reads the answers only of their own screening (AR-170), never another’s', async () => {
    const p = await parent();
    const x = await sent(p);
    const r = await book(office, x, { therapistId: therapistAccount.therapistId });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const appointmentId = ((r.body as Json).screening as Json).appointmentId as string;
    const own = await therapist.get(`/staff/appointments/${appointmentId}/aac-request`);
    assert.deepEqual(own.body, {
      requestId: null, communicationMethods: ['pointing', 'pictures'], usesAacTool: true, aacToolName: `Board ${MARK}`, homeLanguages: ['fil', 'en'], note: `Good days are Tuesdays ${MARK}`,
    });
    assert.ok(!JSON.stringify(own.body).includes('@'), 'no contact details');
    const notOwn = await otherTherapist.get(`/staff/appointments/${appointmentId}/aac-request`);
    const unknown = await otherTherapist.get(`/staff/appointments/${randomUUID()}/aac-request`);
    assert.deepEqual([notOwn.status, notOwn.body], [unknown.status, unknown.body]);
    assert.equal(notOwn.status, 404);
    const asOffice = await office.get(`/staff/appointments/${appointmentId}/aac-request`);
    assert.deepEqual([asOffice.status, typeof (asOffice.body as Json).requestId], [200, 'string'], 'the office gets the link to the request; a therapist doesn’t');
    const logged = await owner.query("SELECT outcome::text FROM audit.access_log WHERE resource = 'screening' AND appointment_id = $1 ORDER BY occurred_at", [appointmentId]);
    assert.deepEqual(logged.rows.map((l) => l.outcome), ['allowed', 'not_found', 'allowed']);
  });

  it('case 9: a parent can’t set who it is for, the age group, a status, an appointment, a reason, a handler, a version or another family', async () => {
    const p = await parent();
    const extras: Json[] = [
      { status: 'scheduled' }, { forWhom: 'myself' }, { ageGroup: 'adult' }, { guardianId: NIL }, { submittedByUserId: boss.id },
      { screeningAppointmentId: NIL }, { closeReason: 'other' }, { handledByUserId: boss.id }, { version: 3 }, { role: 'admin' },
    ];
    for (const extra of extras) {
      assert.equal(codeOf(await create(p, extra)), '400 validation_failed', JSON.stringify(extra));
    }
    const x = await sent(p);
    for (const extra of extras) {
      assert.equal(codeOf(await send(p.b, `/portal/aac-requests/${x}/withdraw`, extra)), '400 validation_failed', JSON.stringify(extra));
    }
    assert.equal(codeOf(await send(office, `/staff/aac-requests/${x}/book`, { version: 1, mode: 'online', start: nextHour(), clientId: NIL })), '400 validation_failed');
    assert.equal(codeOf(await send(office, `/staff/aac-requests/${x}/close`, { version: 1, reason: 'other', note: 'free text' })), '400 validation_failed');
    assert.equal(await statusOf(x), 'submitted');
  });
});

describe('case 12: Idempotency-Key on every write (§11.5)', () => {
  it('case 12: a retried send makes one request; another body with the key is 422; no key is 400', async () => {
    const p = await parent();
    const k = randomUUID();
    const [x, y] = await Promise.all([create(p, {}, k), create(p, {}, k)]);
    const z = await create(p, {}, k);
    assert.deepEqual([x.status, y.status, z.status], [201, 201, 201]);
    assert.deepEqual(x.body, z.body);
    assert.equal(z.headers.get('idempotent-replayed'), 'true');
    assert.equal((await owner.query('SELECT 1 FROM lfh.aac_screening_request WHERE client_id = $1', [p.clientId])).rowCount, 1);
    assert.equal(codeOf(await create(p, { note: 'other' }, k)), '422 idempotency_key_reused');
    assert.equal(codeOf(await send(p.b, '/portal/aac-requests', form(p.clientId), null)), '400 idempotency_key_required');
    const id = (x.body as Json).requestId as string;
    for (const path of [`/portal/aac-requests/${id}/withdraw`]) {
      assert.equal(codeOf(await send(p.b, path, {}, null)), '400 idempotency_key_required');
    }
    const bodies: Record<string, Json> = {
      contacted: { version: 1 },
      close: { version: 1, reason: 'other' },
      book: { version: 1, mode: 'online', consentRecorded: true, start: nextHour() },
    };
    for (const [path, body] of Object.entries(bodies)) {
      assert.equal(codeOf(await send(office, `/staff/aac-requests/${id}/${path}`, body, null)), '400 idempotency_key_required', path);
    }
  });

  it('case 12: a retried booking makes one appointment and queues one confirmation for the family', async () => {
    const p = await parent();
    const x = await sent(p);
    const k = randomUUID();
    const body = { version: 1, mode: 'online', consentRecorded: true, start: nextHour() };
    const answers: Answer[] = await Promise.all([send(office, `/staff/aac-requests/${x}/book`, body, k), send(office, `/staff/aac-requests/${x}/book`, body, k)]);
    answers.push(await send(office, `/staff/aac-requests/${x}/book`, body, k));
    assert.deepEqual(answers.map(codeOf), ['201 ok', '201 ok', '201 ok']);
    assert.deepEqual(answers[0]!.body, answers[2]!.body);
    const n = await owner.query<{ seats: number; mails: number }>(
      `SELECT count(DISTINCT p.id)::int AS seats, count(n.id) FILTER (WHERE n.kind = 'booking_confirmed' AND n.channel = 'email')::int AS mails
       FROM lfh.appointment_participant p LEFT JOIN lfh.notification n ON n.participant_id = p.id WHERE p.client_id = $1`,
      [p.clientId],
    );
    assert.deepEqual(n.rows[0], { seats: 1, mails: 1 });
  });
});

describe('case 14: no log, outbox row, change-log row or access-log row holds what the family wrote', () => {
  it('case 14: the note and the tool name are in no log, no outbox payload, no change-log row', async () => {
    const logs = server.logs.join('\n');
    assert.ok(logs.includes('/portal/aac-requests'), 'positive control: the routes are in the request log');
    assert.ok(!logs.includes(MARK) && !logs.includes('example.invalid') && !logs.includes('+15550100777'));
    const rows = await owner.query<{ t: string }>(
      `SELECT to_jsonb(n)::text AS t FROM lfh.notification n WHERE n.screening_request_id IS NOT NULL
       UNION ALL SELECT to_jsonb(c)::text FROM audit.change_log c WHERE c.table_name = 'aac_screening_request'
       UNION ALL SELECT to_jsonb(x)::text FROM audit.access_log x`);
    assert.ok(rows.rows.length > 30);
    assert.ok(rows.rows.every((r) => !r.t.includes(MARK)), 'no answer of the family is logged');
    const payloads = await owner.query('SELECT 1 FROM lfh.notification WHERE screening_request_id IS NOT NULL AND payload IS NOT NULL');
    assert.equal(payloads.rowCount, 0);
    const changes = await owner.query<{ t: string }>("SELECT to_jsonb(c)::text AS t FROM audit.change_log c WHERE c.table_name = 'aac_screening_request' AND c.new_row ? 'close_reason' LIMIT 1");
    assert.ok(changes.rows.length === 1, 'positive control: the request’s steps are change-logged');
  });
});
