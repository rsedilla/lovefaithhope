import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import type pg from 'pg';
import { CONTROLLERS } from '../src/app.js';
import { routeRules } from '../src/common/access.js';
import { type Account, type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, giveConsent, makeFamily, makeTherapist, makeType, send } from './booking-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import { asOffice, makeSeats, paymentsOf, png, seatStatus } from './payments-kit.js';
import { type CalendarStaff, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases the staff payment screenshot upload touches (ADR 0046
// Decision 3, ADR 0047; SKILL.md §5.22-5.27), through HTTP: 10 and 11 (every new route is guarded), 12
// (Idempotency-Key), 14 (logs and change log), 15 (who adds and who sees a proof; the shared Dyad) and 16 (an
// upload never confirms a seat). Case 13 is database-only (db/tests/29_case15_16_staff_proof.sql). Each test
// names its case. The cast is made for this file: Parent A (child A1), Parent B (child B1), Therapist 1 (the
// Dyad's therapist), Therapist 2, Coordinator, Admin. Synthetic data and pictures only (§1.3).

let server: TestServer;
let owner: pg.Pool;
let paidSolo: MadeType;
let paidDyad: MadeType;
let t1: CalendarStaff;
let t2: CalendarStaff;
let coordinator: Account;
let admin: Account;
let famA: Family;
let famB: Family;
let desk: Browser;
let boss: Browser;
let b1: Browser;
let b2: Browser;
let parentA: Browser;
let parentB: Browser;
let dyad: { appointmentId: string; seats: string[] };

const PICTURE = png().toString('base64');
const addPath = (seat: string) => `/staff/seats/${seat}/payment-proofs`;
const add = (b: Browser, seat: string, body: Json = {}, key?: string | null) =>
  send(b, addPath(seat), { method: 'gcash', image: PICTURE, ...body }, key);

function assertLooksNotFound(answer: Answer, missing: Answer, what: string): void {
  assert.equal(answer.status, 404, `${what}: ${JSON.stringify(answer.body)}`);
  const pick = (a: Answer) => ({ code: a.body?.code, title: a.body?.title, detail: a.body?.detail, type: a.body?.type });
  assert.deepEqual(pick(answer), pick(missing), what);
}

/** The newest access-log row now, and the rows an actor wrote after it (action, child, outcome). */
async function accessMark(): Promise<string> {
  return (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.access_log')).rows[0]!.id;
}
async function accessSince(mark: string, actor: string): Promise<[string, string | null, string][]> {
  const r = await owner.query<{ action: string; client_id: string | null; outcome: string }>(
    'SELECT action::text AS action, client_id::text AS client_id, outcome::text AS outcome FROM audit.access_log WHERE id > $1::bigint AND actor_user_id = $2 ORDER BY id',
    [mark, actor],
  );
  return r.rows.map((x) => [x.action, x.client_id, x.outcome]);
}

/** A family with a paid single session of its own with Therapist 1; returns the family and the seat. */
async function paidSeat(opts: { account?: boolean } = {}): Promise<{ family: Family; seat: string; appointmentId: string }> {
  const family = await makeFamily(owner, opts);
  await giveConsent(owner, family, paidSolo);
  const made = await makeSeats(owner, paidSolo, t1.therapistId, [family], coordinator.id);
  return { family, seat: made.seats[0]!, appointmentId: made.appointmentId };
}

before(async () => {
  server = await startServer();
  owner = ownerPool();
  paidSolo = await makeType(owner, { pay: true });
  paidDyad = await makeType(owner, { pay: true, maxClients: 2, mode: 'coordinator_only' });
  t1 = await makeTherapist(owner, 'therapist', [paidSolo, paidDyad]);
  t2 = await makeTherapist(owner, 'therapist', [paidSolo]);
  coordinator = await createAccount(owner, 'coordinator', { recoveryCodes: 12 });
  admin = await createAccount(owner, 'admin', { recoveryCodes: 12 });
  famA = await makeFamily(owner);
  famB = await makeFamily(owner);
  for (const f of [famA, famB]) {
    await giveConsent(owner, f, paidDyad);
  }
  dyad = await makeSeats(owner, paidDyad, t1.therapistId, [famA, famB], coordinator.id);
  desk = await signedIn(server, coordinator);
  boss = await signedIn(server, admin);
  b1 = await signedIn(server, t1);
  b2 = await signedIn(server, t2);
  parentA = await signedIn(server, famA.parent!);
  parentB = await signedIn(server, famB.parent!);
});
after(async () => {
  await owner.end();
  await server.close();
});

describe('case 10 and 11: every payment screenshot route is guarded (SKILL.md §3.13, §4.3, §5.24)', () => {
  const OFFICE = [
    'GET /staff/payments/no-proof',
    'GET /staff/payments/to-review',
    'GET /staff/seats/:participantId/payment',
    'POST /staff/seats/:participantId/payment-proofs',
    // The review step (permissions-payment-review.test.ts sends each of them as every refused caller).
    'GET /staff/payments/:paymentId',
    'GET /staff/payments/:paymentId/image',
    'POST /staff/payments/:paymentId/approve',
    'POST /staff/payments/:paymentId/reject',
  ];
  const PORTAL = [
    'GET /portal/seats/:participantId/clinic-proof',
    'POST /portal/seats/:participantId/payment-proofs',
    // A parent removes their own waiting screenshot (ADR 0057; permissions-proof-withdraw.test.ts sends it as every refused caller).
    'POST /portal/seats/:participantId/payment-proofs/withdraw',
  ];

  it('case 10: the staff routes are coordinator and admin only (never a therapist), the portal route is parent only', () => {
    const rules = routeRules(CONTROLLERS).map((r) => ({ ...r, name: `${RequestMethod[r.method]} ${r.path}` }));
    const rolesOf = (name: string) => {
      const rule = rules.find((r) => r.name === name);
      assert.ok(rule, name);
      assert.equal(rule.isPublic, false, name);
      assert.equal(rule.stages, null, name);
      return [...(rule.roles ?? [])].sort();
    };
    for (const name of OFFICE) {
      assert.deepEqual(rolesOf(name), ['admin', 'coordinator'], name);
    }
    for (const name of PORTAL) {
      assert.deepEqual(rolesOf(name), ['parent'], name);
    }
    const mine = rules.filter((r) => r.route.startsWith('StaffPaymentsController.') || r.route.startsWith('PortalPaymentsController.'));
    assert.equal(mine.length, OFFICE.length + PORTAL.length, 'every payment route is listed in this test');
  });

  it('case 10 and 11: a therapist, a parent, a step-1 staff session, no session and a signed-out session are refused; nothing is written', async () => {
    const { family, seat } = await paidSeat();
    const parent = await signedIn(server, family.parent!);
    const staffCalls: [string, string, unknown?][] = [
      ['GET', `/staff/payments/no-proof?q=${family.firstName}`],
      ['GET', '/staff/payments/to-review'],
      ['GET', `/staff/seats/${seat}/payment`],
      ['POST', addPath(seat), { method: 'gcash', image: PICTURE }],
    ];
    const portalCalls: [string, string, unknown?][] = [
      ['GET', `/portal/seats/${seat}/clinic-proof`],
      ['POST', `/portal/seats/${seat}/payment-proofs`, { method: 'gcash', image: PICTURE }],
    ];
    const stepOne = new Browser(server);
    await stepOne.signIn(admin.email);
    const signedOut = await signedIn(server, famB.parent!);
    assert.ok((await signedOut.post('/auth/sign-out')).status < 300);
    const key = () => ({ 'Idempotency-Key': randomUUID() });
    for (const [method, path, body] of staffCalls) {
      for (const who of [b1, b2, parent, parentA]) {
        const r = await who.request(method, path, body, key());
        assert.equal(r.status, 403, `${method} ${path}`);
        assert.ok(!JSON.stringify(r.body).includes(family.firstName));
      }
    }
    for (const [method, path, body] of portalCalls) {
      for (const staff of [desk, boss, b1]) {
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
    assert.equal((await paymentsOf(owner, seat)).length, 0, 'no refused request added a proof');
  });

  it('case 11: a revoked coordinator session is refused on the next upload', async () => {
    const { seat } = await paidSeat();
    const extra = await createAccount(owner, 'coordinator', { recoveryCodes: 12 });
    const session = await signedIn(server, extra);
    assert.equal((await session.get('/staff/payments/no-proof')).status, 200);
    await owner.query('DELETE FROM lfh.user_session WHERE user_id = $1', [extra.id]);
    assert.equal((await add(session, seat)).status, 401);
    assert.equal((await paymentsOf(owner, seat)).length, 0);
  });

  it('case 10: only a request that carries a session cookie gets the large body parser; without one, 8 kB (413)', async () => {
    const { seat } = await paidSeat();
    const big = { method: 'gcash', image: 'A'.repeat(20_000) };
    const r = await new Browser(server).request('POST', addPath(seat), big, { 'Idempotency-Key': randomUUID() });
    assert.equal(r.status, 413);
    assert.equal((await paymentsOf(owner, seat)).length, 0);
  });

  it('case 10/11: a made-up session cookie gets the large parser but is still refused (401), and nothing is stored', async () => {
    const { seat } = await paidSeat();
    const forger = new Browser(server);
    forger.cookie = 'made-up-session-id-that-was-never-issued';
    const big = { method: 'gcash', image: PICTURE + 'A'.repeat(20_000) };
    const r = await forger.request('POST', addPath(seat), big, { 'Idempotency-Key': randomUUID() });
    assert.equal(r.status, 401, JSON.stringify(r.body));
    assert.equal((await paymentsOf(owner, seat)).length, 0, 'no proof stored');
    assert.equal(await seatStatus(owner, seat), 'pending');
  });
});

describe('case 15: only the office adds a proof, and the other Dyad family learns nothing (SKILL.md §5.24-5.26, ADR 0047)', () => {
  it('case 15: the coordinator adds Parent A’s screenshot to seat A1 of the shared Dyad; it is marked staff-added and waits', async () => {
    const [seatA] = dyad.seats as [string, string];
    const r = await add(desk, seatA, { method: 'bank_transfer', referenceNo: 'SYN 2901-A' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const body = r.body as Json;
    assert.equal(body.seat.participantId, seatA);
    assert.equal(body.seat.state, 'waiting_for_payment');
    assert.equal(body.seat.waiting.source, 'staff');
    assert.equal(body.seat.canAdd, false);
    assert.ok(!JSON.stringify(body).includes('SYN 2901-A'), 'the answer does not echo the reference number');
    const rows = await paymentsOf(owner, seatA);
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0]!.status, rows[0]!.source, rows[0]!.uploaded_by_user_id, rows[0]!.method], ['submitted', 'staff', coordinator.id, 'bank_transfer']);
  });

  it('case 15: Therapist 1 (the Dyad’s own therapist) and Therapist 2 cannot add or read a proof', async () => {
    const [, seatB] = dyad.seats as [string, string];
    for (const t of [b1, b2]) {
      assert.equal((await add(t, seatB)).status, 403);
      assert.equal((await t.get(`/staff/seats/${seatB}/payment`)).status, 403);
      assert.equal((await t.get('/staff/payments/to-review')).status, 403);
    }
    assert.equal((await paymentsOf(owner, seatB)).length, 0);
  });

  it('case 15: a parent cannot use the staff upload, not even for their own seat, and gains no access to Parent B’s seat', async () => {
    const [seatA, seatB] = dyad.seats as [string, string];
    assert.equal((await add(parentA, seatA)).status, 403);
    assert.equal((await add(parentA, seatB)).status, 403);
    assert.equal((await paymentsOf(owner, seatB)).length, 0);
  });

  it('case 15 (ADR 0047 Decision 2): Parent A reads only the status of the clinic-added proof on their own seat; Parent B learns nothing of it', async () => {
    const [seatA, seatB] = dyad.seats as [string, string];
    const own = await parentA.get(`/portal/seats/${seatA}/clinic-proof`);
    assert.equal(own.status, 200);
    assert.deepEqual(own.body, { status: 'checking' });
    const probe = await parentB.get(`/portal/seats/${seatA}/clinic-proof`);
    assertLooksNotFound(probe, await parentB.get(`/portal/seats/${NIL}/clinic-proof`), 'Parent B probes seat A1');
    assert.deepEqual((await parentB.get(`/portal/seats/${seatB}/clinic-proof`)).body, { status: null }, 'nothing on Parent B’s own seat');
    assertLooksNotFound(await parentA.get(`/portal/seats/${seatB}/clinic-proof`), await parentA.get(`/portal/seats/${NIL}/clinic-proof`), 'A probes B1');
    const denied = await owner.query(
      "SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND outcome = 'denied' AND resource = 'appointment'",
      [famB.parent!.id],
    );
    assert.ok((denied.rowCount ?? 0) >= 2, 'the refused probes are logged (§10.5)');
  });

  it('case 15: the office seat read of an unknown seat looks like any other not-found', async () => {
    assertLooksNotFound(await desk.get(`/staff/seats/${randomUUID()}/payment`), await desk.get(`/staff/seats/${NIL}/payment`), 'seat read');
    const r = await add(desk, NIL);
    assert.equal(r.status, 404);
  });
});

describe('case 16: an upload never confirms a seat; approving stays a separate step (SKILL.md §5.18, §5.23, §5.25)', () => {
  it('case 16: no body field sets a status, an uploader, a source or an amount; each is refused and nothing is written', async () => {
    const { seat } = await paidSeat();
    for (const extra of [{ status: 'approved' }, { source: 'portal' }, { uploadedByUserId: famA.parent!.id }, { amount: 1 }, { approve: true }, { fileName: 'x.png' }]) {
      const r = await add(desk, seat, extra);
      assert.equal(r.status, 400, JSON.stringify(extra));
      assert.equal(r.body?.code, 'validation_failed');
    }
    assert.equal((await paymentsOf(owner, seat)).length, 0);
  });

  it('case 16: after a staff upload the seat is still waiting for payment and no confirmation is queued', async () => {
    const { seat, appointmentId } = await paidSeat();
    const r = await add(boss, seat);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(await seatStatus(owner, seat), 'pending');
    const queued = await owner.query(
      "SELECT 1 FROM lfh.notification WHERE appointment_id = $1 AND kind IN ('booking_confirmed', 'seat_confirmed')",
      [appointmentId],
    );
    assert.equal(queued.rowCount, 0);
    const read = (await desk.get(`/staff/seats/${seat}/payment`)).body as Json;
    assert.equal(read.state, 'waiting_for_payment');
    assert.equal(read.approvedAt, null);
  });

  it('case 16: approving the staff-added proof on seat A1 confirms only seat A1, never Parent B’s seat; then “already paid”', async () => {
    const [seatA, seatB] = dyad.seats as [string, string];
    const waiting = (await paymentsOf(owner, seatA)).find((p) => p.status === 'submitted');
    assert.ok(waiting, 'the proof added earlier in this file is waiting');
    const ok = await asOffice<{ ok: boolean }>(coordinator, 'SELECT lfh.approve_payment($1) AS ok', [waiting.id]);
    assert.equal(ok.rows[0]!.ok, true);
    assert.equal(await seatStatus(owner, seatA), 'confirmed');
    assert.equal(await seatStatus(owner, seatB), 'pending', 'Parent B’s seat still waits for its own payment');
    assert.deepEqual((await parentA.get(`/portal/seats/${seatA}/clinic-proof`)).body, { status: 'approved' });
    const again = await add(desk, seatA);
    assert.equal(again.status, 409);
    assert.equal(again.body?.code, 'already_paid');
    assert.equal((await paymentsOf(owner, seatA)).length, 1);
  });
});

describe('the database’s upload refusals, in words for the screen (ADR 0047 Decision 3; spec §10)', () => {
  it('one waiting proof per seat: a second upload while one waits is proof_waiting', async () => {
    const { seat } = await paidSeat();
    assert.equal((await add(desk, seat)).status, 201);
    const second = await add(boss, seat);
    assert.equal(second.status, 409);
    assert.equal(second.body?.code, 'proof_waiting');
    assert.equal((await paymentsOf(owner, seat)).length, 1);
  });

  it('3 per seat, counted across every uploader: the 4th is proof_limit; rejecting queues no message (ADR 0047 Decision 5)', async () => {
    const { seat, appointmentId } = await paidSeat();
    const before = (await owner.query('SELECT count(*)::int AS n FROM lfh.notification WHERE appointment_id = $1', [appointmentId])).rows[0]!.n as number;
    for (let i = 0; i < 3; i += 1) {
      const r = await add(i % 2 === 0 ? desk : boss, seat);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal((r.body as Json).seat.moreAllowed, 2 - i);
      await asOffice(coordinator, 'SELECT lfh.reject_payment($1, $2)', [(r.body as Json).paymentId, 'unclear']);
    }
    const fourth = await add(desk, seat);
    assert.equal(fourth.status, 409);
    assert.equal(fourth.body?.code, 'proof_limit');
    assert.equal((await paymentsOf(owner, seat)).length, 3);
    const afterCount = (await owner.query('SELECT count(*)::int AS n FROM lfh.notification WHERE appointment_id = $1', [appointmentId])).rows[0]!.n;
    assert.equal(afterCount, before, 'no rejection or upload message was queued');
    const read = (await desk.get(`/staff/seats/${seat}/payment`)).body as Json;
    assert.deepEqual([read.proofsSent, read.notAccepted, read.moreAllowed, read.canAdd], [3, 3, 0, false]);
  });

  it('a cancelled session is session_cancelled, not “already paid” (LF032 split by reading the seat again)', async () => {
    const { seat, appointmentId } = await paidSeat();
    const cancelled = await send(desk, `/staff/appointments/${appointmentId}/cancel`, { reason: 'other' });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    const r = await add(desk, seat);
    assert.equal(r.status, 409);
    assert.equal(r.body?.code, 'session_cancelled');
    assert.equal((await paymentsOf(owner, seat)).length, 0);
  });

  it('the picture: not an image, a fake type, and more than 5 MB are refused; metadata blocks are removed before storing', async () => {
    const { seat } = await paidSeat();
    const notImage = await add(desk, seat, { image: Buffer.from('synthetic text, not a picture').toString('base64') });
    assert.equal(notImage.status, 400);
    assert.deepEqual(notImage.body?.errors, [{ field: 'image', code: 'not_an_image' }]);
    const badBase64 = await add(desk, seat, { image: 'not base64!' });
    assert.deepEqual(badBase64.body?.errors, [{ field: 'image', code: 'not_an_image' }]);
    const huge = Buffer.concat([png(), Buffer.alloc(5 * 1024 * 1024 + 1 - png().length)]);
    const tooBig = await add(desk, seat, { image: huge.toString('base64') });
    assert.equal(tooBig.status, 400, JSON.stringify(tooBig.body));
    assert.deepEqual(tooBig.body?.errors, [{ field: 'image', code: 'too_large' }]);
    assert.equal((await paymentsOf(owner, seat)).length, 0);

    const tagged = png({ text: 'SyntheticGPS 14.5995N 120.9842E' });
    const r = await add(desk, seat, { image: tagged.toString('base64') });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const stored = (
      await owner.query<{ image: Buffer; content_type: string }>('SELECT image, content_type FROM lfh.payment_proof WHERE payment_id = $1', [
        (r.body as Json).paymentId,
      ])
    ).rows[0]!;
    assert.equal(stored.content_type, 'image/png');
    assert.ok(!stored.image.includes(Buffer.from('SyntheticGPS')), 'the tEXt block was removed');
    assert.ok(stored.image.length < tagged.length);
  });
});

describe('the "No proof yet" list and the review data (ADR 0047 Decisions 1 and 4)', () => {
  it('a seat waiting for a screenshot is listed, found by the child’s or parent’s name, and leaves the list once a proof waits', async () => {
    const { family, seat } = await paidSeat({ account: false });
    const byChild = (await desk.get(`/staff/payments/no-proof?q=${family.firstName.toUpperCase()}`)).body as Json;
    assert.equal(byChild.seats.length, 1);
    const row = byChild.seats[0];
    assert.equal(row.participantId, seat);
    assert.equal(row.hasAccount, false);
    assert.deepEqual([row.proofsSent, row.notAccepted, row.moreAllowed], [0, 0, 3]);
    assert.ok(byChild.total >= 1);
    const byParent = (await boss.get(`/staff/payments/no-proof?q=${encodeURIComponent(family.guardianName.slice(0, 12))}`)).body as Json;
    assert.ok(byParent.seats.some((s: Json) => s.participantId === seat));
    assert.equal((await desk.get(`/staff/payments/no-proof?q=${'x'.repeat(81)}`)).status, 400);
    assert.equal((await add(desk, seat)).status, 201);
    const after = (await desk.get(`/staff/payments/no-proof?q=${family.firstName}`)).body as Json;
    assert.equal(after.seats.length, 0);
  });

  it('the review data says who added each waiting proof, and whether it was you', async () => {
    const { seat } = await paidSeat();
    const r = await add(desk, seat);
    assert.equal(r.status, 201);
    const id = (r.body as Json).paymentId as string;
    const forDesk = ((await desk.get('/staff/payments/to-review')).body as Json).proofs.find((p: Json) => p.paymentId === id);
    assert.deepEqual(forDesk.addedBy, { source: 'staff', name: coordinator.displayName, you: true });
    const forBoss = ((await boss.get('/staff/payments/to-review')).body as Json).proofs.find((p: Json) => p.paymentId === id);
    assert.deepEqual(forBoss.addedBy, { source: 'staff', name: coordinator.displayName, you: false });
    assert.ok(!JSON.stringify(forBoss).includes('image'), 'no picture in the list');
  });
});

describe('case 12: a retried upload with the same Idempotency-Key adds one proof (SKILL.md §11.5)', () => {
  it('case 12: the same picture sent twice with one key: one proof, the same answer, marked replayed; another body with that key is 422', async () => {
    const { family, seat } = await paidSeat();
    const key = randomUUID();
    const first = await add(desk, seat, {}, key);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const mark = await accessMark();
    const again = await add(desk, seat, {}, key);
    assert.equal(again.status, 201);
    assert.equal(again.headers.get('idempotent-replayed'), 'true');
    assert.equal((again.body as Json).paymentId, (first.body as Json).paymentId);
    // The replayed answer names the child again, so it is in the access log too (§10.5).
    assert.equal((again.body as Json).seat.childFirstName, family.firstName);
    assert.deepEqual(await accessSince(mark, coordinator.id), [['view', family.clientId, 'allowed']]);
    assert.equal((await paymentsOf(owner, seat)).length, 1);
    const other = await add(desk, seat, { image: png({ colour: 0x11 }).toString('base64') }, key);
    assert.equal(other.status, 422);
    assert.equal(other.body?.code, 'idempotency_key_reused');
    assert.equal((await add(desk, seat, {}, null)).body?.code, 'idempotency_key_required');
  });
});

describe('case 14: an upload leaves no picture, file name, reference number or name in the logs (SKILL.md §5.27, §10.8)', () => {
  it('case 14: API logs, the change log and the outbox hold none of them', async () => {
    const { family, seat, appointmentId } = await paidSeat();
    const logFrom = server.logs.length;
    const changeFrom = (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.change_log')).rows[0]!.id;
    const picture = png({ text: 'SyntheticCase14' }).toString('base64');
    assert.equal((await desk.get(`/staff/payments/no-proof?q=${family.firstName}`)).status, 200);
    const r = await add(desk, seat, { image: picture, referenceNo: 'REF14 SYNTH' });
    assert.equal(r.status, 201);
    assert.equal((await desk.get('/staff/payments/to-review')).status, 200);
    assert.equal((await add(desk, seat, { image: picture, referenceNo: 'REF14 SYNTH' })).status, 409);

    const logs = server.logs.slice(logFrom).join('\n');
    assert.ok(logs.includes('/api/v1/staff/seats/:participantId/payment-proofs'), 'the requests were logged, by route');
    for (const secret of [family.firstName, family.familyName, family.guardianName, 'REF14', picture.slice(0, 40), 'SyntheticCase14', '.png']) {
      assert.ok(!logs.includes(secret), `logs hold ${secret.slice(0, 6)}…`);
    }
    const changes = await owner.query<{ row: string }>(
      "SELECT coalesce(new_row, old_row)::text AS row FROM audit.change_log WHERE id > $1::bigint AND table_name IN ('payment', 'payment_proof')",
      [changeFrom],
    );
    assert.ok((changes.rowCount ?? 0) >= 1);
    for (const c of changes.rows) {
      assert.ok(!c.row.includes('REF14') && !c.row.includes('SyntheticCase14') && !c.row.includes(picture.slice(0, 40)), c.row.slice(0, 80));
    }
    const payloads = await owner.query<{ payload: string | null }>('SELECT payload::text AS payload FROM lfh.notification WHERE appointment_id = $1', [
      appointmentId,
    ]);
    for (const p of payloads.rows) {
      assert.ok(!(p.payload ?? '').includes('REF14'));
    }
  });
});
