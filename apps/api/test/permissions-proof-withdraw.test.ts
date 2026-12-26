import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import { type Account, type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, giveConsent, makeFamily, makeTherapist, makeType, send } from './booking-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import { asUser, makeSeats, paymentsOf, png, seatStatus } from './payments-kit.js';
import { type CalendarStaff, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases a parent removing their own waiting payment screenshot touches
// (ADR 0057; SKILL.md §5.29, §5.24 to §5.27, §4.4, §11.5), through HTTP: 10 (parents only), 12 (one removal per
// Idempotency-Key), 14 (nothing of the picture in the logs), 15 (never another family's, never one the clinic added)
// and 16 (never a decided one; removing never confirms or cancels a seat). The same refusals are tested directly
// against the database here (on the app login as each actor) and in db/tests/45_booking_requests_withdraw.sql.
// The cast is made for this file: Parent A (child A1) and Parent B (child B1) share a Dyad with Therapist 1; Therapist
// 2, Coordinator, Admin. Synthetic data and pictures only (§1.3).

let server: TestServer;
let owner: pg.Pool;
let paidSolo: MadeType;
let paidDyad: MadeType;
let t1: CalendarStaff;
let t2: CalendarStaff;
let coordinator: Account;
let desk: Browser;
let boss: Browser;
let b1: Browser;
let b2: Browser;
let famA: Family;
let famB: Family;
let parentA: Browser;
let parentB: Browser;
let dyad: { appointmentId: string; seats: string[] };

const PICTURE = png().toString('base64');
const REF = 'SYN-REF 4471';
const codeOf = (a: Answer): string => `${a.status} ${String(a.body?.code ?? 'ok')}`;
const upload = (b: Browser, seat: string) => send(b, `/portal/seats/${seat}/payment-proofs`, { method: 'gcash', referenceNo: REF, image: PICTURE });
const staffAdd = (seat: string) => send(desk, `/staff/seats/${seat}/payment-proofs`, { method: 'bank_transfer', referenceNo: 'SYN-STAFF 42', image: PICTURE });
const remove = (b: Browser, seat: string, key?: string | null, body: Json = {}) => send(b, `/portal/seats/${seat}/payment-proofs/withdraw`, body, key);
const approve = (payment: string) => send(desk, `/staff/payments/${payment}/approve`, {});
const reject = (payment: string) => send(desk, `/staff/payments/${payment}/reject`, { reason: 'unclear' });

/** A family with a paid single online session of its own with Therapist 1. */
async function soloSeat(): Promise<{ family: Family; b: Browser; seat: string; appointmentId: string }> {
  const family = await makeFamily(owner);
  await giveConsent(owner, family, paidSolo);
  const made = await makeSeats(owner, paidSolo, t1.therapistId, [family], coordinator.id);
  return { family, b: await signedIn(server, family.parent!), seat: made.seats[0]!, appointmentId: made.appointmentId };
}
async function uploaded(b: Browser, seat: string): Promise<string> {
  const r = await upload(b, seat);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return (r.body as Json).paymentId as string;
}
const statuses = async (seat: string): Promise<string[]> => (await paymentsOf(owner, seat)).map((p) => `${p.source} ${p.status}`);
const noticesOf = async (appointmentId: string): Promise<number> =>
  (await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM lfh.notification WHERE appointment_id = $1', [appointmentId])).rows[0]!.n;
const appointmentStatus = async (id: string): Promise<string> =>
  (await owner.query<{ status: string }>('SELECT status::text AS status FROM lfh.appointment WHERE id = $1', [id])).rows[0]!.status;

function assertLooksNotFound(answer: Answer, missing: Answer, what: string): void {
  assert.equal(answer.status, 404, `${what}: ${JSON.stringify(answer.body)}`);
  const pick = (a: Answer) => ({ code: a.body?.code, title: a.body?.title, detail: a.body?.detail, type: a.body?.type });
  assert.deepEqual(pick(answer), pick(missing), what);
}

before(async () => {
  server = await startServer();
  owner = ownerPool();
  paidSolo = await makeType(owner, { pay: true });
  paidDyad = await makeType(owner, { pay: true, maxClients: 2 });
  t1 = await makeTherapist(owner, 'therapist', [paidSolo, paidDyad]);
  t2 = await makeTherapist(owner, 'therapist', []);
  coordinator = await createAccount(owner, 'coordinator', { recoveryCodes: 6 });
  desk = await signedIn(server, coordinator);
  boss = await signedIn(server, await createAccount(owner, 'admin', { recoveryCodes: 4 }));
  b1 = await signedIn(server, t1);
  b2 = await signedIn(server, t2);
  famA = await makeFamily(owner);
  famB = await makeFamily(owner);
  for (const f of [famA, famB]) await giveConsent(owner, f, paidDyad);
  parentA = await signedIn(server, famA.parent!);
  parentB = await signedIn(server, famB.parent!);
  dyad = await makeSeats(owner, paidDyad, t1.therapistId, [famA, famB], coordinator.id);
});
after(async () => {
  await owner.end();
  await server.close();
});

describe('a parent removes their own waiting payment screenshot (§5.29; ADR 0057)', () => {
  it('removes it by status; the booking stays and waits for payment; nobody is emailed; the clinic’s list says why it is back', async () => {
    const s = await soloSeat();
    const payment = await uploaded(s.b, s.seat);
    const noticesBefore = await noticesOf(s.appointmentId);

    const done = await remove(s.b, s.seat);
    assert.deepEqual([done.status, done.body], [200, { appointmentId: s.appointmentId }]);
    assert.equal(done.headers.get('cache-control'), 'no-store');
    const row = (await owner.query<Json>('SELECT status::text AS status, withdrawn_at, reviewed_at, reference_no FROM lfh.payment WHERE id = $1', [payment])).rows[0]!;
    assert.equal(row.status, 'withdrawn');
    assert.ok(row.withdrawn_at instanceof Date);
    assert.equal(row.reviewed_at, null);
    // Case 16: removing never confirms or cancels a seat.
    assert.equal(await seatStatus(owner, s.seat), 'pending');
    assert.equal(await appointmentStatus(s.appointmentId), 'pending');
    // ADR 0057: no email to the clinic or to anyone.
    assert.equal(await noticesOf(s.appointmentId), noticesBefore);
    // The picture is kept as it was (§16.59, §16.91): nothing deleted by this.
    const image = await owner.query('SELECT 1 FROM lfh.payment_proof WHERE payment_id = $1 AND image IS NOT NULL', [payment]);
    assert.equal(image.rowCount, 1);

    // The parent's page: back to "waiting for payment"; the removed one still counts toward the 3 (§16.68).
    const mine = ((await s.b.get(`/portal/appointments/${s.appointmentId}`)).body as Json).seats[0].payment as Json;
    assert.deepEqual([mine.needed, mine.proofs, mine.moreAllowed, mine.latest], [true, 1, 2, { from: 'portal', status: 'withdrawn' }]);

    // The clinic: it left "To review", is back under "No proof yet" with the removed count (SU-80), and its review page says removed.
    const waiting = ((await desk.get('/staff/payments/no-proof')).body as Json).seats as Json[];
    const listed = waiting.find((x) => x.participantId === s.seat)!;
    assert.deepEqual([listed.proofsSent, listed.notAccepted, listed.removedByFamily, listed.moreAllowed], [1, 0, 1, 2]);
    const review = (await desk.get(`/staff/payments/${payment}`)).body as Json;
    assert.equal(review.status, 'withdrawn');
    assert.equal(codeOf(await approve(payment)), '409 proof_not_waiting');
    assert.equal(codeOf(await reject(payment)), '409 proof_not_waiting');
    assert.equal(await seatStatus(owner, s.seat), 'pending');

    // The right picture can be sent straight after.
    await uploaded(s.b, s.seat);
    assert.deepEqual(await statuses(s.seat), ['portal withdrawn', 'portal submitted']);
  });

  it('case 12: a retry with the same key removes once and answers the same; a new request finds nothing waiting', async () => {
    const s = await soloSeat();
    await uploaded(s.b, s.seat);
    const key = randomUUID();
    const first = await remove(s.b, s.seat, key);
    const again = await remove(s.b, s.seat, key);
    assert.deepEqual([first.status, again.status, again.body], [200, 200, first.body]);
    assert.equal(first.headers.get('idempotent-replayed'), null);
    assert.equal(again.headers.get('idempotent-replayed'), 'true');
    assert.deepEqual(await statuses(s.seat), ['portal withdrawn']);
    assert.equal(codeOf(await remove(s.b, s.seat)), '409 proof_not_waiting', 'already removed');

    // A second upload, then the old key again: the old answer, and the new screenshot is not touched.
    await uploaded(s.b, s.seat);
    assert.equal((await remove(s.b, s.seat, key)).headers.get('idempotent-replayed'), 'true');
    assert.deepEqual(await statuses(s.seat), ['portal withdrawn', 'portal submitted']);
  });

  it('the same key sent twice at the same moment removes once', async () => {
    const s = await soloSeat();
    await uploaded(s.b, s.seat);
    const key = randomUUID();
    const both = await Promise.all([remove(s.b, s.seat, key), remove(s.b, s.seat, key)]);
    for (const r of both) assert.ok(['200 ok', '409 request_in_progress'].includes(codeOf(r)), codeOf(r));
    assert.ok(both.some((r) => r.status === 200));
    assert.deepEqual(await statuses(s.seat), ['portal withdrawn']);
  });

  it('the body takes no field and the key is needed', async () => {
    const s = await soloSeat();
    const payment = await uploaded(s.b, s.seat);
    for (const body of [{ paymentId: payment }, { status: 'withdrawn' }, { participantId: s.seat }, { source: 'staff' }]) {
      assert.equal(codeOf(await remove(s.b, s.seat, undefined, body)), '400 validation_failed', JSON.stringify(body));
    }
    assert.equal(codeOf(await remove(s.b, s.seat, null)), '400 idempotency_key_required');
    assert.equal(codeOf(await remove(s.b, 'not-an-id')), '400 validation_failed');
    assert.deepEqual(await statuses(s.seat), ['portal submitted']);
  });
});

describe('what a parent can never remove', () => {
  it('case 15: Parent B can’t remove Parent A’s screenshot by changing the seat ID; the answer looks like "not found"', async () => {
    const s = await soloSeat();
    const payment = await uploaded(s.b, s.seat);
    const missing = await remove(parentB, NIL);
    assert.equal(missing.status, 404);
    assertLooksNotFound(await remove(parentB, s.seat), missing, 'another family’s seat');
    assert.deepEqual(await statuses(s.seat), ['portal submitted']);

    // In the shared Dyad: A's seat is not B's to touch, and B's own seat has nothing of B's waiting.
    const [seatA, seatB] = dyad.seats as [string, string];
    const inDyad = await uploaded(parentA, seatA);
    assertLooksNotFound(await remove(parentB, seatA), missing, 'the other seat of the shared session');
    assert.equal(codeOf(await remove(parentB, seatB)), '409 proof_not_waiting');
    assert.deepEqual(await statuses(seatA), ['portal submitted']);

    // Directly against the database, on the app login as Parent B: no row of Parent A's is reached.
    for (const id of [payment, inDyad]) {
      const direct = await asUser(famB.parent!, "UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = $1", [id]);
      assert.equal(direct.rowCount, 0);
    }
    assert.deepEqual(await statuses(seatA), ['portal submitted']);
    assert.equal(codeOf(await remove(parentA, seatA)), '200 ok', 'Parent A can remove their own');
    assert.equal(await seatStatus(owner, seatB), 'pending');
  });

  it('case 15: a screenshot the clinic added to the parent’s own seat can’t be removed, also not behind the parent’s own decided one', async () => {
    const s = await soloSeat();
    const own = await uploaded(s.b, s.seat);
    assert.equal(codeOf(await reject(own)), '200 ok');
    const added = await staffAdd(s.seat);
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const staffPayment = (added.body as Json).paymentId as string;
    assert.deepEqual(await statuses(s.seat), ['portal rejected', 'staff submitted']);

    assert.equal(codeOf(await remove(s.b, s.seat)), '409 proof_not_waiting');
    assert.deepEqual(await statuses(s.seat), ['portal rejected', 'staff submitted'], 'nothing was removed');
    // The refusal tells the parent nothing the page doesn't already say: no picture, method or reference (ADR 0047).
    const refused = JSON.stringify((await remove(s.b, s.seat)).body);
    for (const secret of ['SYN-STAFF', 'bank_transfer', staffPayment]) assert.ok(!refused.includes(secret), secret);

    // Directly against the database: the parent's row-level security doesn't reach the clinic's row.
    const direct = await asUser(s.family.parent!, "UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = $1", [staffPayment]);
    assert.equal(direct.rowCount, 0);
    assert.deepEqual(await statuses(s.seat), ['portal rejected', 'staff submitted']);
  });

  it('case 16: an approved or a not-accepted screenshot can’t be removed, through the API or directly', async () => {
    const paid = await soloSeat();
    const approved = await uploaded(paid.b, paid.seat);
    assert.equal(codeOf(await approve(approved)), '200 ok');
    assert.equal(codeOf(await remove(paid.b, paid.seat)), '409 proof_not_waiting');
    assert.deepEqual(await statuses(paid.seat), ['portal approved']);
    assert.equal(await seatStatus(owner, paid.seat), 'confirmed', 'the seat stays confirmed');

    const refused = await soloSeat();
    const rejected = await uploaded(refused.b, refused.seat);
    assert.equal(codeOf(await reject(rejected)), '200 ok');
    assert.equal(codeOf(await remove(refused.b, refused.seat)), '409 proof_not_waiting');
    assert.deepEqual(await statuses(refused.seat), ['portal rejected']);

    for (const [who, id] of [
      [paid.family.parent!, approved],
      [refused.family.parent!, rejected],
    ] as const) {
      await assert.rejects(
        asUser(who, "UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = $1", [id]),
        (e: { code?: string }) => e.code === 'LF034',
      );
    }
    assert.deepEqual([await statuses(paid.seat), await statuses(refused.seat)], [['portal approved'], ['portal rejected']]);
  });

  it('case 16: a parent can only ever set "withdrawn": not approved, not rejected, no other column', async () => {
    const s = await soloSeat();
    const payment = await uploaded(s.b, s.seat);
    for (const sql of [
      "UPDATE lfh.payment SET status = 'approved' WHERE id = $1",
      "UPDATE lfh.payment SET status = 'rejected' WHERE id = $1",
    ]) {
      await assert.rejects(asUser(s.family.parent!, sql, [payment]), (e: { code?: string }) => e.code === 'LF034', sql);
    }
    await assert.rejects(
      asUser(s.family.parent!, "UPDATE lfh.payment SET reference_no = 'X' WHERE id = $1", [payment]),
      (e: { code?: string }) => e.code === '42501',
    );
    assert.deepEqual(await statuses(s.seat), ['portal submitted']);
    assert.equal(await seatStatus(owner, s.seat), 'pending');
  });

  it('case 10, 15: a therapist, a coordinator and an admin can’t use the route; a therapist can’t remove one in the database either', async () => {
    const s = await soloSeat();
    const payment = await uploaded(s.b, s.seat);
    for (const who of [b1, b2, desk, boss]) assert.equal(codeOf(await remove(who, s.seat)), '403 forbidden');
    assert.equal((await remove(new Browser(server), s.seat)).status, 401);
    // Also the office: it reviews, it doesn't take a family's screenshot back for them on this login.
    for (const who of [t1, t2, coordinator]) {
      const direct = await asUser(who, "UPDATE lfh.payment SET status = 'withdrawn', withdrawn_at = now() WHERE id = $1", [payment]).then(
        (r) => r.rowCount,
        (e: { code?: string }) => e.code,
      );
      assert.ok(direct === 0 || direct === '42501' || direct === 'LF034', `${who.role}: ${String(direct)}`);
    }
    assert.deepEqual(await statuses(s.seat), ['portal submitted']);
  });

  it('a parent whose link to the child has ended reaches nothing: the same 404', async () => {
    const s = await soloSeat();
    await uploaded(s.b, s.seat);
    const link = (await owner.query<{ id: string }>('SELECT id FROM lfh.guardian_client_link WHERE guardian_id = $1', [s.family.guardianId])).rows[0]!.id;
    assert.equal((await send(boss, `/staff/links/${link}/end`, { reason: 'entered_in_error' })).status, 200);
    assertLooksNotFound(await remove(s.b, s.seat), await remove(s.b, NIL), 'link ended');
    assert.deepEqual(await statuses(s.seat), ['portal submitted']);
  });
});

describe('at the same moment as the clinic’s decision', () => {
  it('a removal racing an approval: exactly one of them happens, and only an approval confirms the seat', async () => {
    for (let round = 0; round < 4; round += 1) {
      const s = await soloSeat();
      const payment = await uploaded(s.b, s.seat);
      const [r, a] = await Promise.all([remove(s.b, s.seat), approve(payment)]);
      const now = await statuses(s.seat);
      if (r.status === 200) {
        assert.equal(codeOf(a), '409 proof_not_waiting', `round ${round}`);
        assert.deepEqual([now, await seatStatus(owner, s.seat)], [['portal withdrawn'], 'pending']);
      } else {
        assert.deepEqual([codeOf(r), codeOf(a)], ['409 proof_not_waiting', '200 ok'], `round ${round}`);
        assert.deepEqual([now, await seatStatus(owner, s.seat)], [['portal approved'], 'confirmed']);
      }
    }
  });
});

describe('logs (case 14)', () => {
  it('case 14: no reference number, picture, file name or family name in the API log or the change log for a removal', async () => {
    const s = await soloSeat();
    const payment = await uploaded(s.b, s.seat);
    assert.equal((await remove(s.b, s.seat)).status, 200);
    const logs = server.logs.join('\n');
    assert.ok(logs.includes('/payment-proofs/withdraw'), 'positive control: the route is in the request log');
    for (const secret of [REF, 'SYN-REF', PICTURE.slice(0, 40), s.family.firstName, s.family.guardianName, s.family.parent!.email]) {
      assert.ok(!logs.includes(secret), secret);
    }
    const kept = await owner.query<{ t: string }>("SELECT to_jsonb(c)::text AS t FROM audit.change_log c WHERE c.table_name = 'payment' AND c.row_id = $1", [payment]);
    assert.ok((kept.rowCount ?? 0) >= 1, 'positive control: the change is in the change log');
    for (const row of kept.rows) {
      for (const secret of [REF, 'SYN-REF', 'image/png']) assert.ok(!row.t.includes(secret), secret);
    }
  });
});
