import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import type pg from 'pg';
import { CONTROLLERS } from '../src/app.js';
import { routeRules } from '../src/common/access.js';
import { isUnder18, manilaToday } from '../src/children/children.dto.js';
import type { OutgoingMail } from '../src/mail/mailer.js';
import { LINK_EMAIL_KINDS } from '../src/notifications/link-emails.js';
import { OutboxWorker, SENT_KINDS } from '../src/notifications/outbox.worker.js';
import { type Account, type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, giveConsent, makeFamily, makeTherapist, makeType, send } from './booking-kit.js';
import { ORIGIN, type TestServer, loginPool, ownerPool, startServer } from './helpers.js';
import { makeSeats } from './payments-kit.js';
import { type CalendarStaff, at, manilaDate, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases "My children" and the clinic's child link requests touch (ADR 0051;
// SKILL.md §3.22, §3.23, §4.23), through HTTP: 1, 3, 4, 5, 8, 9, 10, 11, 12 and 14, plus the same answer with and without
// a match (ADR 0023), stale and simultaneous answers, and the two emails. The rules the database holds are tested
// against it directly in db/tests/34_child_link_requests.sql and 35_link_answers_concurrent.sh.
// Synthetic families only (§1.3).

let server: TestServer;
let owner: pg.Pool;
let workerPool: pg.Pool;
let plain: MadeType;
let boss: CalendarStaff;
let office: Browser;
let coordinator: Browser;
let therapist: Browser;
let therapistAccount: CalendarStaff;

/** In every child's name this file sends: it may turn up in no log, no outbox row and no change-log row. */
const MARK = `Xylia${randomUUID().slice(0, 6)}`;
let childNo = 0;
interface Child {
  givenName: string;
  familyName: string;
  nickname?: string | null;
  dateOfBirth: string;
  relationship?: string;
}
function child(over: Partial<Child> = {}): Child {
  childNo += 1;
  return { givenName: `${MARK}${childNo}`, familyName: 'Okonkwo', dateOfBirth: '2021-05-03', relationship: 'mother', ...over };
}

interface Parent extends Family {
  readonly parent: Account;
  readonly b: Browser;
}
async function parent(): Promise<Parent> {
  const f = await makeFamily(owner);
  return { ...f, parent: f.parent!, b: await signedIn(server, f.parent!) };
}

const key = (k: string = randomUUID()) => ({ 'Idempotency-Key': k });
const add = (p: Parent, c: Child, k?: string): Promise<Answer> => send(p.b, '/portal/children', c, k);
const edit = (b: Browser, id: string, c: Child, k?: string): Promise<Answer> => {
  return b.request('PUT', `/portal/children/${id}`, { ...c, relationship: undefined }, key(k));
};
/** One online session for a family, confirmed consent included. */
async function seatFor(f: Family, start: string): Promise<string> {
  await giveConsent(owner, f, plain);
  return (await makeSeats(owner, plain, boss.therapistId, [f], boss.id, start)).appointmentId;
}

const list = async (p: Parent): Promise<Json> => (await p.b.get('/portal/children')).body as Json;
const codeOf = (a: Answer): string => `${a.status} ${String(a.body?.code ?? 'ok')}`;

/** Adds a child and returns the child's ID and the request's ID. */
async function ask(p: Parent, c: Child = child()): Promise<{ clientId: string; requestId: string; child: Child }> {
  const r = await add(p, c);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const clientId = (r.body as Json).clientId as string;
  const q = await owner.query<{ id: string }>('SELECT id FROM lfh.guardian_client_link WHERE client_id = $1', [clientId]);
  return { clientId, requestId: q.rows[0]!.id, child: c };
}

const link = (b: Browser, requestId: string, clientId: string, over: Json = {}) =>
  send(b, `/staff/child-links/${requestId}/link`, { version: 1, clientId, identityChecked: true, ...over });
const confirm = (b: Browser, requestId: string, over: Json = {}) => send(b, `/staff/child-links/${requestId}/confirm`, { version: 1, ...over });
const refuse = (b: Browser, requestId: string, over: Json = {}) => send(b, `/staff/child-links/${requestId}/refuse`, { version: 1, reason: 'other', ...over });

async function statusOf(requestId: string): Promise<string> {
  return (await owner.query<{ s: string }>('SELECT status::text AS s FROM lfh.guardian_client_link WHERE id = $1', [requestId])).rows[0]!.s;
}

/** A child the clinic holds, with one guardian without an account, named like `c`. */
async function heldLike(c: Child): Promise<Family> {
  const f = await makeFamily(owner, { account: false });
  await owner.query('UPDATE lfh.client SET given_name = $2, family_name = $3, date_of_birth = $4 WHERE id = $1', [
    f.clientId, c.givenName.toUpperCase(), c.familyName, c.dateOfBirth,
  ]);
  return f;
}

before(async () => {
  server = await startServer();
  owner = ownerPool();
  workerPool = loginPool('lfh_worker');
  plain = await makeType(owner);
  boss = await makeTherapist(owner, 'admin', [plain]);
  office = await signedIn(server, boss);
  coordinator = await signedIn(server, await createAccount(owner, 'coordinator', { recoveryCodes: 4 }));
  therapistAccount = await makeTherapist(owner, 'therapist', [plain]);
  therapist = await signedIn(server, therapistAccount);
});
after(async () => {
  await workerPool.end();
  await owner.end();
  await server.close();
});

describe('My children: list, add, edit, withdraw (design/my-children/spec.md)', () => {
  it('shows linked children with their next session, then waiting ones, and the details on request', async () => {
    const p = await parent();
    const appointmentId = await seatFor(p, at(manilaDate(33), '17:00'));
    const a = await ask(p, child({ nickname: '  Zed  ' }));
    const r = await p.b.get('/portal/children');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const body = r.body as Json;
    assert.equal(body.accountLinked, true);
    assert.equal(body.linkEnded, false);
    assert.deepEqual(body.notApproved, []);
    const [linked, waiting] = body.children as Json[];
    assert.equal(linked!.clientId, p.clientId);
    assert.equal(linked!.sentAt, null);
    const next = linked!.nextSession as Json;
    assert.deepEqual([next.appointmentId, next.start, next.service, next.mode], [appointmentId, at(manilaDate(33), '17:00'), plain.name, 'online']);
    assert.deepEqual(
      { ...waiting, sentAt: typeof waiting!.sentAt },
      { clientId: a.clientId, firstName: 'Zed', initial: 'O', link: 'pending', sentAt: 'string', nextSession: null, aac: null, mayAskAac: true },
    );
    const d = await p.b.get(`/portal/children/${a.clientId}`);
    assert.deepEqual(d.body, {
      clientId: a.clientId, givenName: a.child.givenName, familyName: 'Okonkwo', nickname: 'Zed', dateOfBirth: '2021-05-03', relationship: 'mother', link: 'pending',
    });
  });

  it('an account with no family record yet: nothing to list, and it may not add (that would break its invite code)', async () => {
    const account = await createAccount(owner, 'parent');
    const b = await signedIn(server, account);
    assert.deepEqual((await b.get('/portal/children')).body, { accountLinked: false, children: [], notApproved: [], linkEnded: false });
    assert.equal(codeOf(await send(b, '/portal/children', child())), '409 account_not_linked');
    assert.equal(codeOf(await edit(b, NIL, child())), '404 not_found');
  });

  it('checks every field again, and says which one and why (§3 field rules)', async () => {
    const p = await parent();
    const tomorrow = manilaDate(1);
    const today = manilaToday();
    const eighteen = `${Number(today.slice(0, 4)) - 18}${today.slice(4) === '-02-29' ? '-02-28' : today.slice(4)}`;
    const cases: [Partial<Child> & Json, string][] = [
      [{ givenName: '   ' }, 'givenName:minLength'],
      [{ givenName: 'a'.repeat(81) }, 'givenName:maxLength'],
      [{ givenName: 'A\u0000b' }, 'givenName:plainText'],
      [{ familyName: '' }, 'familyName:minLength'],
      [{ familyName: 5 as unknown as string }, 'familyName:maxLength'],
      [{ nickname: 'b'.repeat(81) }, 'nickname:maxLength'],
      [{ dateOfBirth: '2021-02-30' }, 'dateOfBirth:realDate'],
      [{ dateOfBirth: '03/05/2021' }, 'dateOfBirth:realDate'],
      [{ dateOfBirth: '1899-12-31' }, 'dateOfBirth:notTooEarly'],
      [{ dateOfBirth: tomorrow }, 'dateOfBirth:notAfterToday'],
      [{ dateOfBirth: eighteen }, 'dateOfBirth:under18'],
      [{ dateOfBirth: '1950-01-01' }, 'dateOfBirth:under18'],
      [{ relationship: undefined }, 'relationship:isIn'],
      [{ relationship: 'self' }, 'relationship:isIn'],
    ];
    for (const [over, want] of cases) {
      const r = await add(p, child(over));
      assert.equal(r.status, 400, JSON.stringify(over));
      assert.deepEqual(((r.body as Json).errors as Json[]).map((e) => `${e.field}:${e.code}`), [want]);
    }
    const two = await add(p, child({ givenName: '', dateOfBirth: tomorrow }));
    assert.equal(((two.body as Json).errors as Json[]).length, 2, 'every wrong field comes back at once');
    assert.equal((await add(p, child({ givenName: "  Ma. Lia-Ñ'o  ", nickname: '', dateOfBirth: today }))).status, 201, 'any letters, hyphens and apostrophes; born today');
    assert.equal(isUnder18('2008-02-29', '2026-02-28'), true);
    assert.equal(isUnder18('2008-02-29', '2026-03-01'), false);
    assert.equal(isUnder18('2008-12-18', '2026-12-17'), true);
    assert.equal(isUnder18('2008-12-17', '2026-12-17'), false);
  });

  it('"already on your list" looks at this parent’s own linked and waiting children only (MC-53)', async () => {
    const p = await parent();
    const a = await ask(p);
    const same = { ...a.child, givenName: `  ${a.child.givenName.toUpperCase()} ` };
    assert.equal(codeOf(await add(p, same)), '409 already_on_list');
    const other = await ask(p);
    assert.equal(codeOf(await edit(p.b, other.clientId, a.child)), '409 already_on_list');
    assert.equal((await edit(p.b, a.clientId, a.child)).status, 200, 'saving the same details of the same child is fine');
    assert.equal((await add(await parent(), a.child)).status, 201, 'another family’s request says nothing');
  });

  it('ADR 0051 Decision 5: over the limit answers 429 with Retry-After; withdrawn ones count, edits don’t', async () => {
    await owner.query('UPDATE lfh.clinic_setting SET link_requests_per_day = 3');
    try {
      const p = await parent();
      const first = await ask(p);
      assert.equal((await send(p.b, `/portal/children/${first.clientId}/withdraw`)).status, 200);
      const second = await ask(p);
      for (let i = 0; i < 3; i += 1) {
        assert.equal((await edit(p.b, second.clientId, child())).status, 200);
      }
      await ask(p);
      const r = await add(p, child());
      assert.equal(codeOf(r), '429 too_many_requests');
      const wait = Number(r.headers.get('retry-after'));
      assert.ok(wait > 86_000 && wait <= 86_400, String(wait));
      const atOnce = await parent();
      await ask(atOnce);
      await ask(atOnce);
      const two = await Promise.all([add(atOnce, child()), add(atOnce, child())]);
      assert.deepEqual(two.map(codeOf).sort(), ['201 ok', '429 too_many_requests'], 'two at the same moment, room for one');
    } finally {
      await owner.query('UPDATE lfh.clinic_setting SET link_requests_per_day = 10');
    }
  });

  it('edit and withdraw work only while the request waits', async () => {
    const p = await parent();
    const a = await ask(p);
    const changed = child({ nickname: 'Nick', dateOfBirth: '2020-01-02' });
    assert.deepEqual((await edit(p.b, a.clientId, changed)).body, { clientId: a.clientId });
    const d = (await p.b.get(`/portal/children/${a.clientId}`)).body as Json;
    assert.deepEqual([d.givenName, d.nickname, d.dateOfBirth, d.relationship], [changed.givenName, 'Nick', '2020-01-02', 'mother']);
    assert.equal((await send(p.b, `/portal/children/${a.clientId}/withdraw`)).status, 200);
    assert.ok(!JSON.stringify(await list(p)).includes(a.clientId), 'off the list, and not "Not approved"');
    assert.equal(codeOf(await edit(p.b, a.clientId, changed)), '404 not_found');
    assert.equal(codeOf(await send(p.b, `/portal/children/${a.clientId}/withdraw`)), '404 not_found');

    const b = await ask(p);
    assert.equal((await confirm(office, b.requestId)).status, 200);
    assert.equal(codeOf(await edit(p.b, b.clientId, changed)), '409 already_answered');
    assert.equal(codeOf(await send(p.b, `/portal/children/${b.clientId}/withdraw`)), '409 already_answered');
  });
});

describe('ADR 0023, SKILL.md §3.22: nobody learns that the clinic holds a record', () => {
  it('adding a child answers the same, with or without a matching record', async () => {
    const [p1, p2] = [await parent(), await parent()];
    const known = child();
    await heldLike(known);
    const withMatch = await add(p1, known);
    const without = await add(p2, child());
    assert.equal(withMatch.status, 201);
    assert.equal(withMatch.status, without.status);
    const shape = (a: Answer) => JSON.stringify(a.body).replace(/[0-9a-f-]{36}/, 'ID');
    assert.equal(shape(withMatch), '{"clientId":"ID"}');
    assert.equal(shape(withMatch), shape(without));
    const headers = (a: Answer) => [...a.headers.keys()].sort().join();
    assert.equal(headers(withMatch), headers(without));
    // And the list afterwards: the same fields, the same state.
    const fields = async (p: Parent) => ((await list(p)).children as Json[]).map((c) => `${Object.keys(c).sort().join()}:${c.link}`);
    assert.deepEqual(await fields(p1), await fields(p2));
  });

  it('the matches, the reason and the check reach no parent route', async () => {
    const p = await parent();
    const a = await ask(p);
    const held = await heldLike(a.child);
    assert.equal((await refuse(office, a.requestId, { reason: 'guardian_request' })).status, 200);
    const answers = [await p.b.get('/portal/children'), await p.b.get(`/portal/children/${a.clientId}`), await send(p.b, `/portal/children/${a.clientId}/withdraw`)];
    for (const r of answers) {
      const text = JSON.stringify(r.body);
      for (const secret of [held.clientId, held.guardianName, 'match', 'guardian_request', 'reason', 'answeredAt', 'identity', 'duplicate', boss.id, boss.displayName]) {
        assert.ok(!text.includes(secret), `${secret} in ${text}`);
      }
    }
  });
});

describe('cases 1, 3 and 4: what a parent sees after each answer (ADR 0051 Decision 8)', () => {
  /** Everything a parent could try for a child by ID, as "status code" strings, and the two lists. */
  async function tries(b: Browser, clientId: string): Promise<string[]> {
    return [
      codeOf(await b.get(`/portal/children/${clientId}`)),
      codeOf(await b.get(`/portal/clients/${clientId}/services`)),
      codeOf(await b.get(`/portal/booking/slots?clientId=${clientId}&bookingTypeId=${plain.id}&mode=online&from=${manilaDate(3)}&to=${manilaDate(4)}`)),
    ];
  }
  const NOTHING = ['404 not_found', '404 not_found', '404 not_found'];

  it('case 1: another family’s child, edit and withdrawal look exactly like an ID that doesn’t exist', async () => {
    const [a, b] = [await parent(), await parent()];
    const mine = await ask(a);
    for (const id of [mine.clientId, a.clientId, NIL]) {
      assert.deepEqual(await tries(b.b, id), NOTHING, id);
    }
    const answers = [];
    for (const id of [mine.clientId, a.clientId, NIL]) {
      answers.push(JSON.stringify([(await edit(b.b, id, child())).body, (await send(b.b, `/portal/children/${id}/withdraw`)).body]));
    }
    assert.equal(new Set(answers).size, 1, 'one answer for all three');
    assert.equal(await statusOf(mine.requestId), 'pending');
    const log = await owner.query<{ outcome: string }>(
      "SELECT outcome::text AS outcome FROM audit.access_log WHERE actor_user_id = $1 AND client_id = $2 AND resource = 'client'", [b.parent.id, mine.clientId]);
    assert.ok(log.rows.length >= 3 && log.rows.every((r) => r.outcome === 'denied'), '§10.5: each refused look is logged');
  });

  it('case 4: a waiting request shows only what the parent sent, and can’t be booked', async () => {
    const p = await parent();
    const a = await ask(p);
    assert.equal((await p.b.get(`/portal/children/${a.clientId}`)).status, 200);
    assert.deepEqual((await tries(p.b, a.clientId)).slice(1), NOTHING.slice(1));
  });

  it('case 4: after a refusal: "Not approved" with the name only, no details, for the time the clinic set', async () => {
    const p = await parent();
    const a = await ask(p);
    assert.equal((await refuse(office, a.requestId)).status, 200);
    assert.deepEqual(await tries(p.b, a.clientId), NOTHING);
    assert.equal(codeOf(await edit(p.b, a.clientId, child())), '409 already_answered');
    const l = await list(p);
    assert.deepEqual(l.notApproved, [{ requestId: a.requestId, firstName: a.child.givenName }]);
    assert.ok(!(l.children as Json[]).some((c) => c.clientId === a.clientId));
    await owner.query('ALTER TABLE lfh.guardian_client_link DISABLE TRIGGER USER');
    await owner.query("UPDATE lfh.guardian_client_link SET closed_at = now() - interval '31 days' WHERE id = $1", [a.requestId]);
    await owner.query('ALTER TABLE lfh.guardian_client_link ENABLE TRIGGER USER');
    assert.deepEqual((await list(p)).notApproved, []);
  });

  it('case 4: after a withdrawal the parent sees nothing of the child', async () => {
    const p = await parent();
    const a = await ask(p);
    assert.equal((await send(p.b, `/portal/children/${a.clientId}/withdraw`)).status, 200);
    assert.deepEqual(await tries(p.b, a.clientId), NOTHING);
    assert.deepEqual((await list(p)).notApproved, []);
  });

  it('case 4: after a direct link: the clinic’s child as an ordinary linked one, nothing of the closed request', async () => {
    const p = await parent();
    const a = await ask(p);
    const held = await heldLike(a.child);
    assert.equal((await link(office, a.requestId, held.clientId)).status, 200);
    assert.deepEqual(await tries(p.b, a.clientId), NOTHING);
    const l = await list(p);
    assert.deepEqual((l.children as Json[]).map((c) => [c.clientId, c.link]).sort(), [[p.clientId, 'confirmed'], [held.clientId, 'confirmed']].sort());
    assert.deepEqual(l.notApproved, []);
    assert.equal(((await p.b.get(`/portal/children/${held.clientId}`)).body as Json).relationship, 'mother');
  });

  it('cases 1 and 3: after the clinic ends a link, nothing of the child, its sessions or its Zoom link; the list says so without a name', async () => {
    const p = await parent();
    const a = await ask(p);
    assert.equal((await confirm(office, a.requestId)).status, 200);
    const family: Family = { ...p, clientId: a.clientId };
    const appointmentId = await seatFor(family, at(manilaDate(34), '17:00'));
    assert.equal((await p.b.get(`/portal/appointments/${appointmentId}`)).status, 200, 'positive control');
    await owner.query(
      "UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = $2, revoked_at = now(), revoke_reason = 'custody_change' WHERE id = $1", [a.requestId, boss.id]);
    assert.deepEqual(await tries(p.b, a.clientId), NOTHING);
    assert.equal(codeOf(await edit(p.b, a.clientId, child())), '404 not_found');
    assert.equal(codeOf(await p.b.get(`/portal/appointments/${appointmentId}`)), '404 not_found');
    assert.equal(codeOf(await p.b.post(`/portal/appointments/${appointmentId}/zoom-link/open`)), '404 not_found');
    const l = await list(p);
    assert.equal(l.linkEnded, true);
    assert.ok(!JSON.stringify(l).includes(a.child.givenName) && !JSON.stringify(l).includes(a.clientId), 'never which child');
  });
});

describe('the clinic’s answers (design/staff-dashboard/child-links-spec.md)', () => {
  it('lists waiting requests oldest first with a possible match, counts them, and shows one with its version', async () => {
    const p = await parent();
    const first = await ask(p);
    const held = await heldLike(first.child);
    const second = await ask(p);
    const r = (await office.get('/staff/child-links?list=waiting')).body as Json;
    const mine = (r.requests as Json[]).filter((x) => [first.requestId, second.requestId].includes(x.requestId as string));
    assert.deepEqual(mine.map((x) => [x.requestId, x.possibleMatch]), [[first.requestId, true], [second.requestId, false]]);
    assert.equal(mine[0]!.parentName, p.guardianName);
    assert.equal(Date.parse(mine[0]!.answerBy as string) - Date.parse(mine[0]!.sentAt as string), 90 * 86_400_000);
    assert.deepEqual((await office.get('/staff/child-links/count')).body, { waiting: r.waiting });

    await seatFor(held, at(manilaDate(35), '17:00'));
    const d = (await office.get(`/staff/child-links/${first.requestId}`)).body as Json;
    assert.deepEqual([d.version, d.accountEmail, d.emailChecked], [1, p.parent.email, true]);
    const [m] = d.matches as Json[];
    assert.deepEqual(
      [m!.clientId, m!.parents, m!.sessionsDone, m!.nextSession, m!.earlierLinks, m!.alreadyLinked],
      [held.clientId, [{ guardianId: held.guardianId, name: held.guardianName, relationship: 'mother' }], 0, at(manilaDate(35), '17:00'), [], false],
    );
    const log = await owner.query<{ r: string }>(
      "SELECT resource::text || ':' || action::text AS r FROM audit.access_log WHERE actor_user_id = $1 AND client_id = ANY($2) ORDER BY 1", [boss.id, [first.clientId, held.clientId]]);
    assert.deepEqual(log.rows.map((x) => x.r), ['client:view', 'guardian_link:view'], '§10.5: the request and the record looked at');
  });

  it('finds a record under another spelling, compares it, and shows an earlier link of this parent that was ended', async () => {
    const p = await parent();
    const a = await ask(p);
    const held = await heldLike(child({ givenName: `${MARK}Spelt` }));
    const waitingElsewhere = await ask(await parent(), child({ givenName: `${MARK}Spelt2` }));
    const r = await office.get(`/staff/child-links/${a.requestId}/records?name=${encodeURIComponent(`  ${MARK}spelt`)}`);
    assert.deepEqual(((r.body as Json).records as Json[]).map((x) => x.clientId), [held.clientId], 'only children the clinic holds');
    await owner.query(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at, revoked_by_user_id, revoked_at, revoke_reason)
       VALUES ($1, $2, 'mother', 'revoked', $3, $3, now() - interval '9 days', $3, now() - interval '1 day', 'custody_change')`, [p.guardianId, held.clientId, boss.id]);
    const c = (await office.get(`/staff/child-links/${a.requestId}/records/${held.clientId}`)).body as Json;
    assert.deepEqual((c.earlierLinks as Json[]).map((x) => x.reason), ['custody_change']);
    assert.equal(codeOf(await office.get(`/staff/child-links/${a.requestId}/records/${waitingElsewhere.clientId}`)), '404 record_not_found');
    assert.equal(codeOf(await office.get(`/staff/child-links/${a.requestId}/records/${NIL}`)), '404 record_not_found');
    assert.deepEqual((await office.get(`/staff/guardians/${held.guardianId}/phone`)).body, { phone: '+15550100777', phoneChangedAt: null });
    assert.equal(codeOf(await office.get(`/staff/guardians/${NIL}/phone`)), '404 not_found');
    assert.equal(codeOf(await office.get(`/staff/child-links/${NIL}`)), '404 not_found');
  });

  it('each answer: done, changed, withdrawn, already answered, match found, check required', async () => {
    const p = await parent();
    const a = await ask(p);
    const held = await heldLike(a.child);
    assert.equal(codeOf(await confirm(coordinator, a.requestId)), '409 match_found');
    assert.equal(codeOf(await link(coordinator, a.requestId, held.clientId, { identityChecked: false })), '409 check_required');
    assert.equal(codeOf(await link(coordinator, a.requestId, held.clientId, { identityChecked: undefined })), '400 validation_failed');
    assert.equal(codeOf(await link(coordinator, a.requestId, NIL)), '404 record_not_found');
    assert.equal(codeOf(await confirm(coordinator, a.requestId, { version: undefined })), '400 validation_failed');
    assert.equal(codeOf(await refuse(coordinator, a.requestId, { reason: 'custody_change' })), '400 validation_failed');
    assert.equal((await edit(p.b, a.clientId, a.child)).status, 200, 'saved without a change');
    const renamed = child();
    assert.equal((await edit(p.b, a.clientId, renamed)).status, 200);
    for (const r of [await confirm(coordinator, a.requestId), await refuse(coordinator, a.requestId), await link(coordinator, a.requestId, held.clientId)]) {
      assert.equal(codeOf(r), '409 request_changed');
    }
    const now = (await coordinator.get(`/staff/child-links/${a.requestId}`)).body as Json;
    assert.deepEqual([now.version, now.givenName, now.possibleMatch], [2, renamed.givenName, false], 'the match check ran again on the new details');
    assert.equal((await confirm(coordinator, a.requestId, { version: 2 })).status, 200);
    for (const r of [await confirm(coordinator, a.requestId, { version: 2 }), await refuse(coordinator, a.requestId, { version: 2 }), await coordinator.get(`/staff/child-links/${a.requestId}`)]) {
      assert.equal(codeOf(r), '409 request_answered');
    }
    const w = await ask(p);
    await send(p.b, `/portal/children/${w.clientId}/withdraw`);
    for (const r of [await confirm(office, w.requestId), await refuse(office, w.requestId), await office.get(`/staff/child-links/${w.requestId}`)]) {
      assert.equal(codeOf(r), '409 request_withdrawn');
    }
    const twin = await ask(p, child());
    const other = await heldLike(twin.child);
    assert.equal((await confirm(office, twin.requestId, { differentFrom: [other.clientId] })).status, 200, 'CL-53: a different child');
  });

  it('not approved: the reason and date show to the clinic only; withdrawn and duplicate requests aren’t listed', async () => {
    const p = await parent();
    const [refused, gone, dup] = [await ask(p), await ask(p), await ask(p)];
    const held = await heldLike(dup.child);
    await refuse(office, refused.requestId, { reason: 'entered_in_error' });
    await send(p.b, `/portal/children/${gone.clientId}/withdraw`);
    await link(office, dup.requestId, held.clientId);
    const r = (await office.get('/staff/child-links?list=not_approved')).body as Json;
    const mine = (r.requests as Json[]).filter((x) => x.parentName === p.guardianName);
    assert.deepEqual(mine.map((x) => [x.requestId, x.reason, typeof x.answeredAt, x.answerBy]), [[refused.requestId, 'entered_in_error', 'string', null]]);
  });

  it('CL-08: the "Not approved" period comes from the clinic’s setting, not from the code (§3.23, §5.11)', async () => {
    const before = (await owner.query<{ v: string }>('SELECT link_refused_shown::text AS v FROM lfh.clinic_setting')).rows[0]!.v;
    try {
      for (const [setting, days] of [['12 days', 12], ['36 hours', 2], ['30 days', 30]] as const) {
        await owner.query('UPDATE lfh.clinic_setting SET link_refused_shown = $1::interval', [setting]);
        for (const list of ['waiting', 'not_approved']) {
          const r = (await office.get(`/staff/child-links?list=${list}`)).body as Json;
          assert.equal(r.refusedShownDays, days, `${setting}, ${list}`);
        }
      }
    } finally {
      await owner.query('UPDATE lfh.clinic_setting SET link_refused_shown = $1::interval', [before]);
    }
  });

  it('two answers sent at the same moment, and an answer and a withdrawal: exactly one wins (really concurrent)', async () => {
    const p = await parent();
    for (let i = 0; i < 4; i += 1) {
      const a = await ask(p);
      const both = await Promise.all([confirm(office, a.requestId), refuse(coordinator, a.requestId)]);
      assert.deepEqual(both.map(codeOf).sort(), ['200 ok', '409 request_answered'], `round ${i}`);
      const status = await statusOf(a.requestId);
      assert.equal(status, both[0].status === 200 ? 'confirmed' : 'refused');
    }
    for (let i = 0; i < 4; i += 1) {
      const a = await ask(p);
      const [answer, withdrawal] = await Promise.all([refuse(office, a.requestId), send(p.b, `/portal/children/${a.clientId}/withdraw`)]);
      const won = answer.status === 200;
      assert.equal(codeOf(answer), won ? '200 ok' : '409 request_withdrawn');
      assert.equal(codeOf(withdrawal), won ? '409 already_answered' : '200 ok');
      assert.equal(await statusOf(a.requestId), won ? 'refused' : 'withdrawn');
    }
    const q = await parent(); // 10 requests a day per account
    for (let i = 0; i < 4; i += 1) {
      const a = await ask(q);
      const renamed = child();
      const [answer, saved] = await Promise.all([confirm(office, a.requestId), edit(q.b, a.clientId, renamed)]);
      const won = answer.status === 200;
      assert.equal(codeOf(answer), won ? '200 ok' : '409 request_changed', 'an edit that came first makes the answer stale');
      assert.equal(codeOf(saved), won ? '409 already_answered' : '200 ok');
      const name = (await owner.query<{ n: string }>('SELECT given_name AS n FROM lfh.client WHERE id = $1', [a.clientId])).rows[0]!.n;
      assert.equal(name, won ? a.child.givenName : renamed.givenName, 'nothing unseen reaches the clinic’s record');
    }
  });
});

describe('cases 5, 8, 9, 10 and 11: who may call what', () => {
  const PORTAL = ['GET /portal/children', 'GET /portal/children/:clientId', 'POST /portal/children', 'PUT /portal/children/:clientId', 'POST /portal/children/:clientId/withdraw'];
  const OFFICE = [
    'GET /staff/child-links',
    'GET /staff/child-links/count',
    'GET /staff/child-links/:requestId',
    'GET /staff/child-links/:requestId/records',
    'GET /staff/child-links/:requestId/records/:clientId',
    'POST /staff/child-links/:requestId/confirm',
    'POST /staff/child-links/:requestId/link',
    'POST /staff/child-links/:requestId/refuse',
    'GET /staff/guardians/:guardianId/phone',
  ];

  it('case 10: the portal routes are parent only and the clinic routes office only, and this list is complete', () => {
    const rules = routeRules(CONTROLLERS)
      .filter((r) => r.route.startsWith('PortalChildrenController.') || r.route.startsWith('StaffChildLinksController.'))
      .map((r) => [`${RequestMethod[r.method]} ${r.path}`, r.isPublic, r.stages, [...(r.roles ?? [])].sort().join()] as const);
    assert.deepEqual(
      rules.map((r) => r[0]).sort(),
      [...PORTAL, ...OFFICE].sort(),
    );
    for (const [name, isPublic, stages, roles] of rules) {
      assert.deepEqual([isPublic, stages, roles], [false, null, PORTAL.includes(name) ? 'parent' : 'admin,coordinator'], name);
    }
  });

  it('cases 5, 10 and 11: a therapist, a parent, a step-1 staff session and no session reach no clinic link route; staff reach no portal route', async () => {
    const p = await parent();
    const a = await ask(p);
    const fill = (path: string) => path.replace(':requestId', a.requestId).replace(':clientId', path.startsWith('/portal') ? a.clientId : p.clientId).replace(':guardianId', p.guardianId);
    const bodies: Record<string, unknown> = {
      'POST /portal/children': child(),
      'PUT /portal/children/:clientId': { ...child(), relationship: undefined },
      'POST /staff/child-links/:requestId/confirm': { version: 1 },
      'POST /staff/child-links/:requestId/link': { version: 1, clientId: p.clientId, identityChecked: true },
      'POST /staff/child-links/:requestId/refuse': { version: 1, reason: 'other' },
    };
    const call = (b: Browser, name: string) => {
      const [method, path] = name.split(' ') as [string, string];
      const query = name.endsWith('/records') ? '?name=ab' : name === 'GET /staff/child-links' ? '?list=waiting' : '';
      return b.request(method, fill(path) + query, bodies[name] ?? {}, method === 'GET' ? {} : key());
    };
    const stepOne = new Browser(server);
    await stepOne.signIn(boss.email);
    const revoked = await signedIn(server, p.parent);
    await owner.query('DELETE FROM lfh.user_session WHERE user_id = $1 AND created_at = (SELECT max(created_at) FROM lfh.user_session WHERE user_id = $1)', [p.parent.id]);
    const signedOut = await signedIn(server, p.parent);
    const cookie = signedOut.cookie;
    await signedOut.post('/auth/sign-out');
    signedOut.cookie = cookie;
    for (const name of OFFICE) {
      assert.equal((await call(therapist, name)).status, 403, `case 5: therapist ${name}`);
      assert.equal((await call(p.b, name)).status, 403, `case 10: parent ${name}`);
      assert.ok([401, 403].includes((await call(stepOne, name)).status), `case 10: step 1 only ${name}`);
      assert.equal((await call(new Browser(server), name)).status, 401, `case 11: no session ${name}`);
    }
    for (const name of PORTAL) {
      for (const staff of [office, coordinator, therapist]) {
        assert.equal((await call(staff, name)).status, 403, `case 10: staff ${name}`);
      }
      assert.equal((await call(revoked, name)).status, 401, `case 11: revoked ${name}`);
      assert.equal((await call(signedOut, name)).status, 401, `case 11: signed out ${name}`);
    }
    assert.equal(await statusOf(a.requestId), 'pending', 'and nothing was answered');
  });

  it('case 5: a therapist can’t find a waiting or linked child through booking either', async () => {
    const p = await parent();
    const a = await ask(p);
    const r = await therapist.post('/staff/booking/families/search', { q: a.child.givenName });
    assert.deepEqual(r.body, { families: [] });
    await confirm(office, a.requestId);
    assert.deepEqual((await therapist.post('/staff/booking/families/search', { q: a.child.givenName })).body, { families: [] });
  });

  it('cases 8 and 9: a parent can’t set a status, a requester, a version, the check or a role through any body', async () => {
    const p = await parent();
    const a = await ask(p);
    const extras: Json[] = [
      { status: 'confirmed' }, { link: 'confirmed' }, { requestedByUserId: boss.id }, { createdByUserId: boss.id }, { guardianId: NIL },
      { version: 9 }, { identityChecked: true }, { confirmedByUserId: p.parent.id }, { role: 'admin' }, { clientId: NIL },
    ];
    for (const extra of extras) {
      assert.equal(codeOf(await send(p.b, '/portal/children', { ...child(), ...extra })), '400 validation_failed', JSON.stringify(extra));
      assert.equal(codeOf(await send(p.b, `/portal/children/${a.clientId}/withdraw`, extra)), '400 validation_failed', JSON.stringify(extra));
      const body = { ...child(), relationship: undefined, ...extra };
      assert.equal(codeOf(await p.b.request('PUT', `/portal/children/${a.clientId}`, body, key())), '400 validation_failed', JSON.stringify(extra));
    }
    assert.equal(codeOf(await p.b.request('PUT', `/portal/children/${a.clientId}`, child(), key())), '400 validation_failed', 'the relationship can’t be edited (MC-30)');
    const row = (
      await owner.query('SELECT l.status::text, l.requested_by_user_id, l.request_version, l.confirmed_by_user_id, l.identity_checked_at, c.created_by_user_id FROM lfh.guardian_client_link l JOIN lfh.client c ON c.id = l.client_id WHERE l.id = $1', [a.requestId])
    ).rows[0];
    assert.deepEqual(row, { status: 'pending', requested_by_user_id: p.parent.id, request_version: 1, confirmed_by_user_id: null, identity_checked_at: null, created_by_user_id: p.parent.id });
  });
});

describe('case 12: Idempotency-Key on every write (§11.5)', () => {
  it('case 12: a retried add makes one request; another body with the key is 422; no key is 400', async () => {
    const p = await parent();
    const c = child();
    const k = randomUUID();
    const [x, y] = await Promise.all([add(p, c, k), add(p, c, k)]);
    const z = await add(p, c, k);
    assert.deepEqual([x.status, y.status, z.status], [201, 201, 201]);
    assert.deepEqual(x.body, y.body);
    assert.deepEqual(x.body, z.body);
    assert.equal(z.headers.get('idempotent-replayed'), 'true');
    assert.equal((await owner.query('SELECT 1 FROM lfh.client WHERE given_name = $1', [c.givenName])).rowCount, 1);
    assert.equal(codeOf(await add(p, child(), k)), '422 idempotency_key_reused');
    assert.equal(codeOf(await send(p.b, '/portal/children', c, null)), '400 idempotency_key_required');
    const id = (x.body as Json).clientId as string;
    assert.equal(codeOf(await p.b.request('PUT', `/portal/children/${id}`, { ...c, relationship: undefined }, {})), '400 idempotency_key_required');
    assert.equal(codeOf(await send(p.b, `/portal/children/${id}/withdraw`, {}, null)), '400 idempotency_key_required');
    const w = randomUUID();
    assert.equal((await send(p.b, `/portal/children/${id}/withdraw`, {}, w)).status, 200);
    assert.equal((await send(p.b, `/portal/children/${id}/withdraw`, {}, w)).status, 200, 'the same withdrawal again answers the same');
  });

  it('case 12: a retried direct link makes one link and queues one email; a refused answer keeps its key free', async () => {
    const p = await parent();
    const a = await ask(p);
    const held = await heldLike(a.child);
    const k = randomUUID();
    const path = `/staff/child-links/${a.requestId}/link`;
    assert.equal(codeOf(await send(office, path, { version: 2, clientId: held.clientId, identityChecked: true }, k)), '409 request_changed');
    const body = { version: 1, clientId: held.clientId, identityChecked: true };
    const answers = await Promise.all([send(office, path, body, k), send(office, path, body, k)]);
    answers.push(await send(office, path, body, k));
    assert.deepEqual(answers.map(codeOf), ['200 ok', '200 ok', '200 ok']);
    const n = await owner.query<{ links: number; mails: number; checked: string }>(
      `SELECT count(DISTINCT l.id)::int AS links, count(n.id) FILTER (WHERE n.kind = 'link_confirmed' AND n.channel = 'email')::int AS mails,
              min(l.identity_checked_by_user_id::text) AS checked
       FROM lfh.guardian_client_link l LEFT JOIN lfh.notification n ON n.link_id = l.id
       WHERE l.client_id = $1 AND l.guardian_id = $2`, [held.clientId, p.guardianId]);
    assert.deepEqual(n.rows[0], { links: 1, mails: 1, checked: boss.id });
    assert.equal(await statusOf(a.requestId), 'duplicate');
  });
});

describe('the two emails, and case 14 (design/booking-emails/spec.md §6.7, §6.8)', () => {
  const sent: OutgoingMail[] = [];
  const worker = (): OutboxWorker =>
    new OutboxWorker(
      workerPool,
      { send: async (mail) => { sent.push(mail); } },
      { replyTo: 'clinic.inbox@example.invalid', publicOrigin: ORIGIN },
    );
  beforeEach(async () => {
    sent.length = 0;
    await owner.query(
      "UPDATE lfh.notification SET status = 'cancelled', payload = NULL, locked_at = NULL WHERE kind = ANY($1::lfh.notification_kind[]) AND status IN ('pending', 'sending')",
      [SENT_KINDS],
    );
  });

  it('a confirmed new child and a direct link get the same "linked" email, word for word', async () => {
    const [p, q] = [await parent(), await parent()];
    const a = await ask(p);
    await confirm(office, a.requestId);
    const b = await ask(q);
    const held = await heldLike(b.child);
    await link(office, b.requestId, held.clientId);
    await worker().runOnce();
    assert.deepEqual(sent.map((m) => m.to).sort(), [p.parent.email, q.parent.email].sort());
    const plainText = (m: OutgoingMail) => JSON.stringify([m.subject, m.text, m.html]).replaceAll(p.guardianName, 'NAME').replaceAll(q.guardianName, 'NAME');
    assert.equal(plainText(sent[0]!), plainText(sent[1]!));
    const m = sent[0]!;
    assert.equal(m.subject, 'Your request is confirmed - Love Faith Hope');
    for (const words of [
      "The clinic confirmed your request to add a child. You can now see the child's sessions and book in your portal. [NEEDS CLINIC APPROVAL]",
      `Open My children: ${ORIGIN}/portal/children [NEEDS CLINIC APPROVAL]`,
      "If you didn't send it, please reply and tell us. [NEEDS CLINIC APPROVAL]",
    ]) {
      assert.ok(m.text.includes(words), words);
    }
    assert.ok(m.html.includes('Please sign in to see it.'));
    assert.ok(!m.text.includes('a session was booked'), 'E84 in place of E17');
  });

  it('a request not approved: "there is an update", no name, no answer, no reason', async () => {
    const p = await parent();
    const a = await ask(p);
    await refuse(office, a.requestId, { reason: 'guardian_request' });
    await worker().runOnce();
    assert.equal(sent.length, 1);
    const m = sent[0]!;
    assert.deepEqual([m.to, m.subject], [p.parent.email, 'There is an update in your portal - Love Faith Hope']);
    assert.ok(m.text.includes('There is an update on a request you sent us. Please sign in to see it.'));
    const all = [m.subject, m.text, m.html].join('\n');
    for (const secret of [MARK, 'approved', 'refus', 'declin', 'child', a.clientId, a.requestId, 'guardian_request']) {
      assert.ok(!all.replaceAll('/portal/children', '').toLowerCase().includes(secret.toLowerCase()), secret);
    }
  });

  it('nothing is sent for a withdrawal, a duplicate close, a family the clinic linked itself, a link that ended or an account switched off', async () => {
    const p = await parent(); // makeFamily: linked by staff, no request
    const gone = await ask(p);
    await send(p.b, `/portal/children/${gone.clientId}/withdraw`);
    const ended = await ask(p);
    await confirm(office, ended.requestId);
    await owner.query("UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = $2, revoked_at = now(), revoke_reason = 'other' WHERE id = $1", [ended.requestId, boss.id]);
    const off = await parent();
    const o = await ask(off);
    await refuse(office, o.requestId);
    await owner.query("UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1", [off.parent.id]);
    await worker().runOnce();
    assert.deepEqual(sent, []);
    const dup = await ask(p);
    const held = await heldLike(dup.child);
    await link(office, dup.requestId, held.clientId);
    await worker().runOnce();
    assert.equal(sent.length, 1, 'one email for the link, none for the close');
  });

  it('a temporary mail error is tried again; a staging address off the list is never sent', async () => {
    const p = await parent();
    const a = await ask(p);
    await refuse(office, a.requestId);
    const broken = new OutboxWorker(workerPool, { send: async () => { throw new Error('no connection'); } }, { replyTo: 'clinic.inbox@example.invalid', publicOrigin: ORIGIN });
    assert.equal((await broken.runOnce()).retries, 1);
    await owner.query('UPDATE lfh.notification SET next_attempt_at = now() WHERE link_id = $1', [a.requestId]);
    const staging = new OutboxWorker(workerPool, { send: async (m) => { sent.push(m); } }, { replyTo: 'clinic.inbox@example.invalid', publicOrigin: ORIGIN, allowlist: ['someone.else@example.invalid'] });
    assert.equal((await staging.runOnce()).cancelled, 1);
    assert.deepEqual(sent, []);
  });

  it('case 14: no log, outbox row, change-log row or access-log row holds a child’s name, a birth date or a reason in words', async () => {
    const logs = server.logs.join('\n');
    assert.ok(logs.includes('/portal/children'), 'positive control: the routes are in the request log');
    assert.ok(!logs.includes(MARK) && !logs.includes('Okonkwo') && !logs.includes('2021-05-03') && !logs.includes('example.invalid'));
    const rows = await owner.query<{ t: string }>(
      `SELECT to_jsonb(n)::text AS t FROM lfh.notification n WHERE n.kind = ANY($1::lfh.notification_kind[]) OR n.link_id IS NOT NULL
       UNION ALL SELECT to_jsonb(c)::text FROM audit.change_log c WHERE c.table_name IN ('client', 'guardian_client_link')
       UNION ALL SELECT to_jsonb(x)::text FROM audit.access_log x`, [LINK_EMAIL_KINDS]);
    assert.ok(rows.rows.length > 50);
    assert.ok(rows.rows.every((r) => !r.t.includes(MARK) && !r.t.includes('2021-05-03')));
    const payloads = await owner.query('SELECT 1 FROM lfh.notification WHERE link_id IS NOT NULL AND payload IS NOT NULL');
    assert.equal(payloads.rowCount, 0);
  });
});
