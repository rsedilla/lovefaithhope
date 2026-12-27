import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import { type Account, type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, giveConsent, makeFamily, makeTherapist, makeType, send } from './booking-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import { asUser, asUserSteps, makeSeats, paymentsOf, png, seatStatus } from './payments-kit.js';
import { type CalendarStaff, setUsualLink, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases the payment proof review step touches (SKILL.md §5.18,
// §5.23, §5.25-5.27, §7.4; ADR 0047 Decisions 4 and 5), through HTTP: 3 (the Zoom link only after approval),
// 10 and 11 (every review route is guarded), 12 (one decision per Idempotency-Key), 14 (no picture, reference
// number or name in the logs), 15 (who sees a proof and its image; the shared Dyad) and 16 (approving confirms
// that seat only, rejecting leaves it pending, a parent can't decide). Each test names its case. The cast is
// made for this file: Parent A (child A1), Parent B (child B1), Therapist 1 (the Dyad's therapist), Therapist 2,
// Coordinator, Admin. Synthetic data and pictures only (§1.3).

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

const LINK = 'https://zoom.example.test/j/9900112233?pwd=SyntheticReview';
const PICTURE = png().toString('base64');
const addProof = (b: Browser, seat: string, body: Json = {}) =>
  send(b, `/staff/seats/${seat}/payment-proofs`, { method: 'gcash', image: PICTURE, ...body });
const approve = (b: Browser, payment: string, key?: string | null) => send(b, `/staff/payments/${payment}/approve`, {}, key);
const reject = (b: Browser, payment: string, reason: string, key?: string | null) => send(b, `/staff/payments/${payment}/reject`, { reason }, key);

function assertLooksNotFound(answer: Answer, missing: Answer, what: string): void {
  assert.equal(answer.status, 404, `${what}: ${JSON.stringify(answer.body)}`);
  const pick = (a: Answer) => ({ code: a.body?.code, title: a.body?.title, detail: a.body?.detail, type: a.body?.type });
  assert.deepEqual(pick(answer), pick(missing), what);
}

/** The image route as a browser would load it: the raw bytes and the headers. */
async function getImage(b: Browser, payment: string): Promise<{ status: number; bytes: Buffer; headers: Headers }> {
  const res = await fetch(`${server.base}/staff/payments/${payment}/image`, {
    headers: { ...(b.cookie ? { Cookie: `__Host-lfh_session=${b.cookie}` } : {}), 'X-Forwarded-For': b.ip },
  });
  return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()), headers: res.headers };
}

/** A family with a paid single online session of its own with Therapist 1, and a proof the office added. */
async function waitingProof(
  opts: { start?: string; ref?: string; therapist?: CalendarStaff; account?: boolean; by?: Browser } = {},
): Promise<{ family: Family; seat: string; appointmentId: string; paymentId: string }> {
  const family = await makeFamily(owner, { account: opts.account });
  await giveConsent(owner, family, paidSolo);
  const made = await makeSeats(owner, paidSolo, (opts.therapist ?? t1).therapistId, [family], coordinator.id, opts.start);
  const seat = made.seats[0]!;
  const r = await addProof(opts.by ?? desk, seat, opts.ref ? { referenceNo: opts.ref } : {});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { family, seat, appointmentId: made.appointmentId, paymentId: (r.body as Json).paymentId as string };
}

/** A proof the parent sent in the portal, written on the app login as that parent (the parent upload route is step (c)). */
async function parentProof(family: Family, seat: string): Promise<string> {
  const id = randomUUID();
  await asUserSteps(family.parent!, [
    ['INSERT INTO lfh.payment (id, participant_id, uploaded_by_user_id, method) VALUES ($1, $2, lfh.actor_id(), $3)', [id, seat, 'bank_transfer']],
    ['INSERT INTO lfh.payment_proof (payment_id, content_type, image) VALUES ($1, $2, $3)', [id, 'image/png', png({ colour: 0x22 })]],
  ]);
  return id;
}

async function confirmations(seat: string): Promise<number> {
  const r = await owner.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM lfh.notification WHERE participant_id = $1 AND channel = 'email' AND kind IN ('booking_confirmed', 'seat_confirmed')",
    [seat],
  );
  return r.rows[0]!.n;
}

/** The clinic ends the contact's link to the client, on the client's page (ADR 0055). */
async function endLink(f: Family): Promise<void> {
  const id = (await owner.query<{ id: string }>('SELECT id FROM lfh.guardian_client_link WHERE guardian_id = $1 AND client_id = $2', [f.guardianId, f.clientId])).rows[0]!.id;
  assert.equal((await send(desk, `/staff/links/${id}/end`, { reason: 'entered_in_error' })).status, 200);
}

/** Whether the clinic's email reaches the contact, and whether their link is live, as one answer says it. */
const reach = (x: Json): [unknown, unknown] => [x.willEmail, x.contactLinked];
/** The same facts on the review page's proof and on the seat of the add page. */
async function reachNow(seat: string, paymentId: string): Promise<[unknown, unknown][]> {
  return [reach((await desk.get(`/staff/payments/${paymentId}`)).body as Json), reach((await desk.get(`/staff/seats/${seat}/payment`)).body as Json)];
}

async function noticesOf(appointmentId: string): Promise<number> {
  return (await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM lfh.notification WHERE appointment_id = $1', [appointmentId])).rows[0]!.n;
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

async function imageViews(paymentId: string): Promise<{ outcome: string; actor: string }[]> {
  return (
    await owner.query<{ outcome: string; actor: string }>(
      "SELECT outcome::text AS outcome, actor_user_id::text AS actor FROM audit.access_log WHERE payment_id = $1 AND resource = 'payment_proof' ORDER BY id",
      [paymentId],
    )
  ).rows;
}

before(async () => {
  server = await startServer();
  owner = ownerPool();
  paidSolo = await makeType(owner, { pay: true });
  paidDyad = await makeType(owner, { pay: true, maxClients: 2, mode: 'coordinator_only' });
  t1 = await makeTherapist(owner, 'therapist', [paidSolo, paidDyad]);
  t2 = await makeTherapist(owner, 'therapist', [paidSolo]);
  await setUsualLink(owner, t1, LINK);
  await setUsualLink(owner, t2, LINK);
  coordinator = await createAccount(owner, 'coordinator', { recoveryCodes: 12 });
  admin = await createAccount(owner, 'admin', { recoveryCodes: 12 });
  famA = await makeFamily(owner);
  famB = await makeFamily(owner);
  for (const f of [famA, famB]) {
    await giveConsent(owner, f, paidDyad);
  }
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

describe('case 10 and 11: every review route is guarded (SKILL.md §3.13, §4.3, §5.25, §5.26)', () => {
  it('case 10 and 11: a therapist, a parent (also the seat’s own), a step-1 staff session, no session and a signed-out session are refused; nothing is decided', async () => {
    const { family, seat, paymentId } = await waitingProof();
    const own = await signedIn(server, family.parent!);
    const calls: [string, string, unknown?][] = [
      ['GET', `/staff/payments/${paymentId}`],
      ['GET', `/staff/payments/${paymentId}/image`],
      ['POST', `/staff/payments/${paymentId}/approve`, {}],
      ['POST', `/staff/payments/${paymentId}/reject`, { reason: 'unclear' }],
    ];
    const stepOne = new Browser(server);
    await stepOne.signIn(admin.email);
    const signedOut = await signedIn(server, famB.parent!);
    assert.ok((await signedOut.post('/auth/sign-out')).status < 300);
    const key = () => ({ 'Idempotency-Key': randomUUID() });
    for (const [method, path, body] of calls) {
      for (const who of [b1, b2, own, parentA]) {
        const r = await who.request(method, path, body, key());
        assert.equal(r.status, 403, `${method} ${path}`);
        assert.ok(!JSON.stringify(r.body).includes(family.firstName));
      }
      const half = await stepOne.request(method, path, body, key());
      assert.equal(half.status, 401, `${method} ${path}`);
      assert.equal(half.body?.code, 'second_factor_required');
      assert.equal((await new Browser(server).request(method, path, body, key())).status, 401, `${method} ${path}`);
      assert.equal((await signedOut.request(method, path, body, key())).status, 401, `signed out: ${method} ${path}`);
    }
    assert.deepEqual(
      (await paymentsOf(owner, seat)).map((p) => p.status),
      ['submitted'],
      'no refused request decided the proof',
    );
    assert.equal(await seatStatus(owner, seat), 'pending');
  });

  it('case 11: a revoked coordinator session is refused on the next approve', async () => {
    const { seat, paymentId } = await waitingProof();
    const extra = await createAccount(owner, 'coordinator', { recoveryCodes: 12 });
    const session = await signedIn(server, extra);
    assert.equal((await session.get(`/staff/payments/${paymentId}`)).status, 200);
    await owner.query('DELETE FROM lfh.user_session WHERE user_id = $1', [extra.id]);
    assert.equal((await approve(session, paymentId)).status, 401);
    assert.equal(await seatStatus(owner, seat), 'pending');
  });

  it('case 10: a decision needs an Idempotency-Key, and a reason from the list only', async () => {
    const { paymentId } = await waitingProof();
    assert.equal((await approve(desk, paymentId, null)).body?.code, 'idempotency_key_required');
    assert.equal((await reject(desk, paymentId, 'unclear', null)).body?.code, 'idempotency_key_required');
    for (const reason of ['', 'other', 'UNCLEAR', 'free text from staff']) {
      const r = await reject(desk, paymentId, reason);
      assert.equal(r.status, 400, reason);
      assert.equal(r.body?.code, 'validation_failed');
    }
    const extra = await send(desk, `/staff/payments/${paymentId}/reject`, { reason: 'unclear', note: 'free text' });
    assert.equal(extra.status, 400, 'no free-text field');
    assert.equal((await desk.get('/staff/payments/not-a-uuid')).status, 400);
  });
});

describe('the review data and the image (SKILL.md §5.26; ADR 0047 Decision 4)', () => {
  it('the office reads one proof: seat, what was sent, who added it, which proof of the seat it is; never the image', async () => {
    const { family, seat, paymentId } = await waitingProof({ ref: 'SYN 77-REV' });
    const forDesk = (await desk.get(`/staff/payments/${paymentId}`)).body as Json;
    assert.equal(forDesk.paymentId, paymentId);
    assert.equal(forDesk.participantId, seat);
    assert.equal(forDesk.childFirstName, family.firstName);
    assert.equal(forDesk.parentName, family.guardianName);
    assert.deepEqual([forDesk.status, forDesk.method, forDesk.referenceNo, forDesk.number], ['submitted', 'gcash', 'SYN 77-REV', 1]);
    assert.deepEqual(forDesk.addedBy, { source: 'staff', name: coordinator.displayName, you: true });
    assert.deepEqual([forDesk.state, forDesk.imageKept, forDesk.rejectReason, forDesk.reviewedAt], ['waiting_for_payment', true, null, null]);
    const forBoss = (await boss.get(`/staff/payments/${paymentId}`)).body as Json;
    assert.deepEqual(forBoss.addedBy, { source: 'staff', name: coordinator.displayName, you: false });
    assert.ok(!('image' in forBoss) && !JSON.stringify(forBoss).includes(PICTURE.slice(0, 24)), 'no picture in the review data');
    const views = await owner.query(
      "SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND client_id = $2 AND action = 'view' AND outcome = 'allowed'",
      [admin.id, family.clientId],
    );
    assert.ok((views.rowCount ?? 0) >= 1, 'the read is in the access log (§10.5)');
  });

  it('a proof the parent sent in the portal shows the parent as the sender', async () => {
    const family = await makeFamily(owner);
    await giveConsent(owner, family, paidSolo);
    const { seats } = await makeSeats(owner, paidSolo, t1.therapistId, [family], coordinator.id);
    const paymentId = await parentProof(family, seats[0]!);
    const r = (await desk.get(`/staff/payments/${paymentId}`)).body as Json;
    assert.deepEqual(r.addedBy, { source: 'portal', name: family.guardianName, you: false });
    assert.equal(r.method, 'bank_transfer');
    const listed = ((await desk.get('/staff/payments/to-review')).body as Json).proofs.find((p: Json) => p.paymentId === paymentId);
    assert.ok(listed, 'it waits in To review like a staff-added one');
  });

  it('the image: only through /api/v1, with its checked type, nosniff, a sandboxing CSP and no-store; one access-log row per view', async () => {
    const { paymentId } = await waitingProof();
    const stored = (await owner.query<{ image: Buffer }>('SELECT image FROM lfh.payment_proof WHERE payment_id = $1', [paymentId])).rows[0]!.image;
    const first = await getImage(desk, paymentId);
    assert.equal(first.status, 200);
    assert.ok(first.bytes.equals(stored), 'the stored bytes, unchanged');
    assert.equal(first.headers.get('content-type'), 'image/png');
    assert.equal(first.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(first.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    assert.equal(first.headers.get('cache-control'), 'no-store');
    assert.equal(first.headers.get('content-disposition'), null, 'no file name, ever (§5.27)');
    assert.equal((await getImage(boss, paymentId)).status, 200);
    assert.deepEqual(
      (await imageViews(paymentId)).map((v) => [v.outcome, v.actor]),
      [
        ['allowed', coordinator.id],
        ['allowed', admin.id],
      ],
    );
  });

  it('an unknown proof looks like any other not-found, for the data and the image, and the probe is logged', async () => {
    const probe = randomUUID();
    assertLooksNotFound(await desk.get(`/staff/payments/${probe}`), await desk.get(`/staff/payments/${NIL}`), 'review data');
    const img = await getImage(desk, probe);
    assert.equal(img.status, 404);
    assert.equal(img.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    assert.deepEqual((await imageViews(probe)).map((v) => v.outcome), ['not_found']);
    assert.equal((await approve(desk, probe)).status, 404);
    assert.equal((await reject(desk, probe, 'unclear')).status, 404);
  });
});

describe('case 15: no therapist and no other family sees a proof (SKILL.md §5.25, §5.26)', () => {
  it('case 15: Therapist 1 (the session’s own) and Therapist 2 get neither the data nor the image; also directly in the database', async () => {
    const { paymentId } = await waitingProof();
    for (const t of [b1, b2]) {
      assert.equal((await t.get(`/staff/payments/${paymentId}`)).status, 403);
      const img = await getImage(t, paymentId);
      assert.equal(img.status, 403);
      assert.equal(img.bytes.includes(Buffer.from('IDAT')), false);
    }
    for (const t of [t1, t2]) {
      const direct = await asUser(t, 'SELECT * FROM lfh.payment_proof_image($1)', [paymentId]);
      assert.equal(direct.rowCount, 0, 'payment_proof_image() gives a therapist nothing');
    }
    const denied = (await imageViews(paymentId)).filter((v) => v.outcome === 'denied').map((v) => v.actor);
    assert.deepEqual(denied.sort(), [t1.id, t2.id].sort(), 'the database logs each refused call');
  });

  it('case 15 (§10.5): a role-check refusal of the image route reads no record and writes no access-log row; the office’s view writes one', async () => {
    const dyad = await makeSeats(owner, paidDyad, t1.therapistId, [famA, famB], coordinator.id);
    const [seatA] = dyad.seats as [string, string];
    const added = await addProof(desk, seatA);
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const paymentId = (added.body as Json).paymentId as string;
    const count = async () => (await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM audit.access_log')).rows[0]!.n;

    // Therapist 1 (the session's own) and Parent A (the seat's own parent) are refused by the role check: 403
    // forbidden, before any record is read, so no access-log row (SKILL.md §10.5 as amended, ADR 0047).
    for (const [who, b] of [['Therapist 1', b1], ['Parent A', parentA]] as const) {
      const before = await count();
      const img = await getImage(b, paymentId);
      assert.equal(img.status, 403, who);
      assert.equal((JSON.parse(img.bytes.toString('utf8')) as Json).code, 'forbidden', who);
      assert.equal(img.bytes.includes(Buffer.from('IDAT')), false, `${who}: no picture bytes`);
      assert.equal(await count(), before, `${who}: no access-log row`);
    }

    // Positive control: the office's view of the same image writes its row.
    const before = await count();
    const seen = await getImage(desk, paymentId);
    assert.equal(seen.status, 200);
    assert.equal(await count(), before + 1, 'the office view writes one access-log row');
    assert.deepEqual((await imageViews(paymentId)).map((v) => [v.outcome, v.actor]), [['allowed', coordinator.id]]);
  });

  it('case 15: in the shared Dyad, Parent A can’t open Parent B’s proof, staff-added or sent in the portal; the database refuses too', async () => {
    const dyad = await makeSeats(owner, paidDyad, t1.therapistId, [famA, famB], coordinator.id);
    const [, seatB] = dyad.seats as [string, string];
    const paymentB = await parentProof(famB, seatB);
    for (const p of [parentA, parentB]) {
      assert.equal((await getImage(p, paymentB)).status, 403, 'the staff image route is not a parent route');
    }
    const direct = await asUser(famA.parent!, 'SELECT * FROM lfh.payment_proof_image($1)', [paymentB]);
    assert.equal(direct.rowCount, 0, 'Parent A gets nothing of Parent B’s proof');
    const own = await asUser(famB.parent!, 'SELECT content_type FROM lfh.payment_proof_image($1)', [paymentB]);
    assert.equal(own.rowCount, 1, 'the uploader still can (their own upload, §5.26)');
  });
});

describe('case 16: approving confirms that seat only; rejecting leaves it pending (SKILL.md §5.18, §5.23, §5.25)', () => {
  it('case 16: approving Parent A’s proof in the shared Dyad confirms seat A1 only and queues one confirmation for it; Parent B’s seat still waits', async () => {
    const dyad = await makeSeats(owner, paidDyad, t1.therapistId, [famA, famB], coordinator.id);
    const [seatA, seatB] = dyad.seats as [string, string];
    const added = await addProof(desk, seatA);
    const paymentA = (added.body as Json).paymentId as string;
    const paymentB = await parentProof(famB, seatB);
    const r = await approve(boss, paymentA);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const body = r.body as Json;
    assert.deepEqual([body.proof.status, body.proof.state, body.proof.reviewedByYou], ['approved', 'confirmed', true]);
    assert.equal(body.confirmationQueued, true);
    assert.equal(typeof body.joinWindowMinutes, 'number', 'online: when the Join button shows is the setting’s value');
    assert.equal(await seatStatus(owner, seatA), 'confirmed');
    assert.equal(await seatStatus(owner, seatB), 'pending', 'Parent B’s seat still waits for its own payment');
    assert.equal(await confirmations(seatA), 1);
    assert.equal(await confirmations(seatB), 0);
    assert.deepEqual(
      (await paymentsOf(owner, seatB)).map((p) => [p.id, p.status]),
      [[paymentB, 'submitted']],
      'Parent B’s proof is untouched',
    );
    assert.deepEqual((await parentA.get(`/portal/seats/${seatA}/clinic-proof`)).body, { status: 'approved' });
  });

  it('case 16: rejecting leaves the seat pending, keeps the reason, queues no message (staff-added, ADR 0047 Decision 5; portal: no notice kind exists)', async () => {
    const { seat, appointmentId, paymentId } = await waitingProof();
    const before = await noticesOf(appointmentId);
    const r = await reject(desk, paymentId, 'amount_mismatch');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const body = r.body as Json;
    assert.deepEqual([body.proof.status, body.proof.rejectReason, body.proof.state], ['rejected', 'amount_mismatch', 'waiting_for_payment']);
    assert.deepEqual([body.confirmationQueued, body.joinWindowMinutes], [false, null]);
    assert.equal(await seatStatus(owner, seat), 'pending');
    assert.equal(await noticesOf(appointmentId), before, 'no message queued');

    const family = await makeFamily(owner);
    await giveConsent(owner, family, paidSolo);
    const solo = await makeSeats(owner, paidSolo, t1.therapistId, [family], coordinator.id);
    const fromParent = await parentProof(family, solo.seats[0]!);
    const beforeParent = await noticesOf(solo.appointmentId);
    assert.equal((await reject(boss, fromParent, 'unclear')).status, 200);
    assert.equal(await seatStatus(owner, solo.seats[0]!), 'pending');
    assert.equal(await noticesOf(solo.appointmentId), beforeParent, 'no message queued for a portal upload either');
  });

  it('case 16: a parent can’t approve or reject, not even their own proof; also directly in the database', async () => {
    const family = await makeFamily(owner);
    await giveConsent(owner, family, paidSolo);
    const { seats } = await makeSeats(owner, paidSolo, t1.therapistId, [family], coordinator.id);
    const paymentId = await parentProof(family, seats[0]!);
    const parent = await signedIn(server, family.parent!);
    assert.equal((await approve(parent, paymentId)).status, 403);
    assert.equal((await reject(parent, paymentId, 'unclear')).status, 403);
    const direct = await asUser(family.parent!, 'SELECT lfh.approve_payment($1) AS ok', [paymentId]);
    assert.equal(direct.rows[0]!.ok, false);
    assert.equal(await seatStatus(owner, seats[0]!), 'pending');
    assert.deepEqual((await paymentsOf(owner, seats[0]!)).map((p) => p.status), ['submitted']);
  });

  it('case 16: a proof already decided can’t be decided again; an approved one can’t be rejected', async () => {
    const { paymentId } = await waitingProof();
    assert.equal((await approve(desk, paymentId)).status, 200);
    for (const again of [await approve(boss, paymentId), await reject(boss, paymentId, 'unclear')]) {
      assert.equal(again.status, 409);
      assert.equal(again.body?.code, 'proof_not_waiting');
    }
    assert.equal((await owner.query<{ status: string }>('SELECT status::text AS status FROM lfh.payment WHERE id = $1', [paymentId])).rows[0]!.status, 'approved');
  });

  it('case 16: a refused confirm keeps nothing: the proof still waits, the seat is pending, no email is queued (§16.63)', async () => {
    const { family, seat, appointmentId, paymentId } = await waitingProof();
    await owner.query('UPDATE lfh.telepractice_consent SET withdrawn_at = now() WHERE client_id = $1', [family.clientId]);
    const before = await noticesOf(appointmentId);
    const r = await approve(desk, paymentId);
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body?.code, 'consent_required');
    assert.deepEqual((await paymentsOf(owner, seat)).map((p) => p.status), ['submitted']);
    assert.equal(await seatStatus(owner, seat), 'pending');
    assert.equal(await noticesOf(appointmentId), before);
  });

  it('case 16: the answer after a decision names the next proof’s child, and that read is in the access log (§10.5)', async () => {
    const decided = await waitingProof();
    await waitingProof();
    const mark = await accessMark();
    const r = await reject(desk, decided.paymentId, 'unclear');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const next = (r.body as Json).next;
    assert.ok(next && typeof next.childFirstName === 'string', 'a next proof is named');
    assert.notEqual(next.paymentId, decided.paymentId);
    assert.deepEqual(await accessSince(mark, coordinator.id), [
      ['view', decided.family.clientId, 'allowed'],
      ['list', null, 'allowed'],
    ]);
  });

  it('case 16: two reviewers approving at the same moment: exactly one approval and one confirmation', async () => {
    const { seat, paymentId } = await waitingProof();
    const both = await Promise.all([approve(desk, paymentId), approve(boss, paymentId)]);
    assert.deepEqual(both.map((a) => a.status).sort(), [200, 409], JSON.stringify(both.map((a) => a.body)));
    assert.equal(await seatStatus(owner, seat), 'confirmed');
    assert.equal(await confirmations(seat), 1);
  });
});

describe('will the family be emailed (SKILL.md §5.18, §8.2, §8.25; ADR 0055)', () => {
  const [YES, NO_EMAIL, ENDED] = [
    [true, true],
    [false, true],
    [false, false],
  ] as const;

  it('case 16: a linked contact with an address: every answer says they will be emailed, and approving queues the email', async () => {
    const { seat, paymentId } = await waitingProof({ by: boss });
    assert.deepEqual(await reachNow(seat, paymentId), [YES, YES]);
    assert.equal((await reject(desk, paymentId, 'unclear')).status, 200);
    const again = (await addProof(boss, seat)).body as Json;
    assert.deepEqual(reach(again.seat), YES, 'the answer to Add');
    const r = (await approve(desk, again.paymentId as string)).body as Json;
    assert.deepEqual([reach(r.proof), r.confirmationQueued], [YES, true]);
    assert.equal(await confirmations(seat), 1);
  });

  it('case 16: a linked contact with no address: the seat is confirmed and no answer promises an email', async () => {
    const { seat, paymentId } = await waitingProof({ account: false, by: boss });
    assert.deepEqual(await reachNow(seat, paymentId), [NO_EMAIL, NO_EMAIL]);
    const key = randomUUID();
    const r = (await approve(desk, paymentId, key)).body as Json;
    assert.deepEqual([r.proof.status, reach(r.proof), r.confirmationQueued], ['approved', NO_EMAIL, false]);
    assert.equal(await seatStatus(owner, seat), 'confirmed');
    assert.equal(((await approve(desk, paymentId, key)).body as Json).confirmationQueued, false, 'a retry says the same');
    const other = await waitingProof({ account: false, by: boss });
    const no = (await reject(desk, other.paymentId, 'unclear')).body as Json;
    assert.deepEqual([reach(no.proof), no.confirmationQueued], [NO_EMAIL, false]);
  });

  it('case 16: the Join button’s minutes are given only for an online session that has not started', async () => {
    const ahead = await waitingProof();
    assert.equal(typeof ((await approve(desk, ahead.paymentId)).body as Json).joinWindowMinutes, 'number');
    const begun = await waitingProof();
    await owner.query("UPDATE lfh.appointment SET slot = tstzrange(now() - interval '20 minutes', now() + interval '40 minutes') WHERE id = $1", [begun.appointmentId]);
    const r = (await approve(desk, begun.paymentId)).body as Json;
    // Frees the therapist's time now, which the join-window tests below use.
    await owner.query("UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'other' WHERE id = $1", [begun.appointmentId]);
    assert.deepEqual([r.proof.status, r.joinWindowMinutes, r.confirmationQueued], ['approved', null, false]);
  });

  it('case 15 and 16: To review and the session’s calendar say the link ended to the office; a therapist, who then no longer sees the contact, is not told', async () => {
    const live = await waitingProof();
    const gone = await waitingProof();
    const seen = async (b: Browser, who: string, appointmentId: string) => {
      const start = (await owner.query<{ d: string }>("SELECT to_char(lower(slot) AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD') AS d FROM lfh.appointment WHERE id = $1", [appointmentId])).rows[0]!.d;
      const r = await b.get(`/staff/therapists/${who}/calendar?view=day&date=${start}`);
      const a = (((r.body as Json).appointments ?? []) as Json[]).find((x) => x.id === appointmentId);
      return a ? (a.unconfirmedSeats as Json[]).map((s) => s.linkEnded) : r.status;
    };
    assert.deepEqual(await seen(b1, 'me', gone.appointmentId), [false]);
    await endLink(gone.family);
    const waits = ((await desk.get('/staff/payments/to-review')).body as Json).proofs as Json[];
    const linked = (id: string) => waits.find((p) => p.paymentId === id)?.contactLinked;
    assert.deepEqual([linked(live.paymentId), linked(gone.paymentId)], [true, false]);
    assert.deepEqual(await seen(b1, 'me', live.appointmentId), [false]);
    assert.deepEqual(await seen(b1, 'me', gone.appointmentId), [null]);
    assert.deepEqual(await seen(desk, t1.therapistId, gone.appointmentId), [true]);
    assert.equal(await seen(b2, t1.therapistId, gone.appointmentId), 404, 'case 5: never another therapist');
  });

  for (const account of [true, false]) {
    it(`case 16: the link ended (${account ? 'with' : 'without'} an address): approve is 409 link_ended and changes nothing; adding and rejecting still work; nobody is told`, async () => {
      const { family, seat, paymentId } = await waitingProof({ account, by: boss });
      await endLink(family);
      assert.deepEqual(await reachNow(seat, paymentId), [ENDED, ENDED]);
      const told = async () =>
        (await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM lfh.notification WHERE recipient_guardian_id = $1', [family.guardianId])).rows[0]!.n;
      const before = await told();
      const mark = await accessMark();
      const key = randomUUID();
      const refused = await approve(desk, paymentId, key);
      assert.deepEqual([refused.status, refused.body?.code], [409, 'link_ended'], JSON.stringify(refused.body));
      assert.deepEqual(await accessSince(mark, coordinator.id), [['view', family.clientId, 'allowed']], 'the look stays in the access log (§10.5)');
      assert.equal((await approve(desk, paymentId, key)).body?.code, 'link_ended', 'the key is free again');
      assert.deepEqual((await paymentsOf(owner, seat)).map((p) => p.status), ['submitted']);
      assert.equal(await seatStatus(owner, seat), 'pending');
      assert.equal(await told(), before);
      const waits = ((await desk.get('/staff/payments/to-review')).body as Json).proofs as Json[];
      assert.ok(waits.some((p) => p.paymentId === paymentId), 'still in To review');
      // The database says no by itself too, and nothing sets it aside (LF022).
      await assert.rejects(asUser(admin, 'SELECT lfh.approve_payment($1)', [paymentId]), (e: { code?: string }) => e.code === 'LF022');

      const no = await reject(desk, paymentId, 'unclear');
      assert.equal(no.status, 200, JSON.stringify(no.body));
      assert.deepEqual([(no.body as Json).proof.status, reach((no.body as Json).proof), (no.body as Json).confirmationQueued], ['rejected', ENDED, false]);
      const added = await addProof(boss, seat);
      assert.equal(added.status, 201, JSON.stringify(added.body));
      assert.deepEqual([reach((added.body as Json).seat), (added.body as Json).seat.state], [ENDED, 'waiting_for_payment']);
      assert.equal(await told(), before, 'nothing of any kind for them (§8.25)');
      // A proof already decided is "not waiting" first, whatever the link is.
      assert.equal((await approve(desk, paymentId)).body?.code, 'proof_not_waiting');
    });
  }

  it('case 16: the link ends while an approval waits its turn: the database refuses, and the answer is still link_ended', async () => {
    const { family, seat, appointmentId, paymentId } = await waitingProof({ by: boss });
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      const holder = (await c.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      await c.query('SELECT 1 FROM lfh.appointment WHERE id = $1 FOR UPDATE', [appointmentId]);
      const sent = approve(desk, paymentId);
      let waits = 0;
      for (let i = 0; i < 200 && waits === 0; i += 1) {
        await new Promise((r) => setTimeout(r, 25));
        waits = (await owner.query<{ n: number }>('SELECT count(DISTINCT l.pid)::int AS n FROM pg_locks l WHERE NOT l.granted AND $1 = ANY(pg_blocking_pids(l.pid))', [holder])).rows[0]!.n;
      }
      assert.equal(waits, 1, 'the approval passed its own check and waits for the session');
      await owner.query(
        "UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = $3, revoked_at = now(), revoke_reason = 'other' WHERE guardian_id = $1 AND client_id = $2",
        [family.guardianId, family.clientId, admin.id],
      );
      await c.query('COMMIT');
      const r = await sent;
      assert.deepEqual([r.status, r.body?.code], [409, 'link_ended'], JSON.stringify(r.body));
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      c.release();
    }
    assert.deepEqual((await paymentsOf(owner, seat)).map((p) => p.status), ['submitted']);
    assert.equal(await seatStatus(owner, seat), 'pending');
    assert.equal(await confirmations(seat), 0);
  });

  it('case 16: a session that has started can still be approved, but no email goes out then, so none is promised', async () => {
    const { seat, paymentId } = await waitingProof({ start: new Date(Date.now() - 20 * 60_000).toISOString(), therapist: await makeTherapist(owner, 'therapist', [paidSolo]), by: boss });
    assert.deepEqual(await reachNow(seat, paymentId), [NO_EMAIL, NO_EMAIL]);
    const r = await approve(desk, paymentId);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([reach((r.body as Json).proof), (r.body as Json).confirmationQueued], [NO_EMAIL, false]);
    assert.equal(await seatStatus(owner, seat), 'confirmed');
  });

  it('case 15: neither fact reaches a parent or a therapist; of the office’s lists only To review says whether the link is live', async () => {
    const { family, seat, paymentId } = await waitingProof({ by: boss });
    const parent = await signedIn(server, family.parent!);
    const clinic = await parent.get(`/portal/seats/${seat}/clinic-proof`);
    assert.deepEqual(Object.keys(clinic.body as Json), ['status']);
    assert.equal((await reject(desk, paymentId, 'unclear')).status, 200);
    const own = await send(parent, `/portal/seats/${seat}/payment-proofs`, { method: 'gcash', image: PICTURE });
    assert.equal(own.status, 201, JSON.stringify(own.body));
    assert.deepEqual(Object.keys(own.body as Json).sort(), ['appointmentId', 'paymentId']);
    for (const who of [parent, b1, b2]) {
      for (const path of [`/staff/payments/${(own.body as Json).paymentId}`, `/staff/seats/${seat}/payment`]) {
        const r = await who.get(path);
        assert.equal(r.status, 403, path);
        assert.ok(!/willEmail|contactLinked/.test(JSON.stringify(r.body)), path);
      }
      assert.equal((await approve(who, (own.body as Json).paymentId as string)).status, 403);
    }
    const list = async (name: string) => JSON.stringify((await desk.get(`/staff/payments/${name}`)).body);
    assert.ok(!/willEmail|contactLinked/.test(await list('no-proof')), 'no-proof');
    assert.ok(!/willEmail/.test(await list('to-review')), 'to-review');
    for (const who of [parent, b1, b2]) assert.equal((await who.get('/staff/payments/to-review')).status, 403);
  });
});

describe('case 12: a retried decision with the same Idempotency-Key decides once (SKILL.md §11.5)', () => {
  it('case 12: approve sent twice with one key: one approval, one confirmation, the same answer marked replayed; that key on reject is 422', async () => {
    const { seat, paymentId } = await waitingProof();
    const key = randomUUID();
    const first = await approve(desk, paymentId, key);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const again = await approve(desk, paymentId, key);
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.headers.get('idempotent-replayed'), 'true');
    assert.deepEqual((again.body as Json).proof, (first.body as Json).proof);
    assert.equal(await confirmations(seat), 1);
    const changes = await owner.query(
      "SELECT 1 FROM audit.change_log WHERE table_name = 'payment' AND operation = 'UPDATE' AND new_row->>'id' = $1",
      [paymentId],
    );
    assert.equal(changes.rowCount, 1, 'one approval written');
    const other = await reject(desk, paymentId, 'unclear', key);
    assert.equal(other.status, 422);
    assert.equal(other.body?.code, 'idempotency_key_reused');
  });

  it('case 12: reject sent twice with one key rejects once', async () => {
    const { paymentId } = await waitingProof();
    const key = randomUUID();
    assert.equal((await reject(boss, paymentId, 'not_found', key)).status, 200);
    await waitingProof();
    const mark = await accessMark();
    const again = await reject(boss, paymentId, 'not_found', key);
    assert.equal(again.status, 200);
    assert.equal(again.headers.get('idempotent-replayed'), 'true');
    // The replayed answer names this child and the next proof's: both reads are in the access log (§10.5).
    assert.ok((again.body as Json).next, 'a next proof is named');
    assert.deepEqual(
      (await accessSince(mark, admin.id)).map(([action, , outcome]) => [action, outcome]),
      [
        ['view', 'allowed'],
        ['list', 'allowed'],
      ],
    );
    assert.equal((await reject(boss, paymentId, 'unclear', key)).status, 422, 'another reason with the same key');
  });
});

describe('case 3: the Zoom link only after approval (SKILL.md §5.23, §7.4)', () => {
  it('case 3: Parent A gets no link while the seat waits for an approved proof; after approval, inside the join window, the link opens; Parent B in the Dyad still gets none', async () => {
    const soon = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const dyad = await makeSeats(owner, paidDyad, t1.therapistId, [famA, famB], coordinator.id, soon);
    const [seatA] = dyad.seats as [string, string];
    const join = async (f: Family) => (await asUser<{ url: string | null }>(f.parent!, 'SELECT lfh.join_link($1) AS url', [dyad.appointmentId])).rows[0]!.url;
    const added = await addProof(desk, seatA);
    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.equal(await join(famA), null, 'pending, proof waiting: no link');
    assert.equal(await confirmations(seatA), 0, 'no confirmation email (so no emailed link) before approval');
    const r = await approve(desk, (added.body as Json).paymentId as string);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await join(famA), LINK, 'confirmed, inside the window');
    assert.equal(await join(famB), null, 'Parent B’s seat still waits: no link');
  });

  it('case 3: a rejected proof never opens the link, inside the join window too', async () => {
    const rejected = await waitingProof({ start: new Date(Date.now() + 5 * 60 * 1000).toISOString(), therapist: t2 });
    assert.equal((await reject(desk, rejected.paymentId, 'unclear')).status, 200);
    const url = (await asUser<{ url: string | null }>(rejected.family.parent!, 'SELECT lfh.join_link($1) AS url', [rejected.appointmentId])).rows[0]!.url;
    assert.equal(url, null);
  });

  it('case 3: no review answer holds a meeting link', async () => {
    const { paymentId } = await waitingProof();
    const read = await desk.get(`/staff/payments/${paymentId}`);
    const ok = await approve(desk, paymentId);
    for (const a of [read, ok]) {
      assert.ok(!JSON.stringify(a.body).includes('zoom.example.test'));
    }
  });
});

describe('case 14: reviewing leaves no picture, reference number or name in the logs (SKILL.md §5.27, §10.8)', () => {
  it('case 14: API logs, the change log, the access log and the outbox hold none of them', async () => {
    const logFrom = server.logs.length;
    const changeFrom = (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.change_log')).rows[0]!.id;
    const { family, appointmentId, paymentId } = await waitingProof({ ref: 'REF14R SYNTH' });
    const other = await waitingProof({ ref: 'REF14X SYNTH' });
    assert.equal((await desk.get(`/staff/payments/${paymentId}`)).status, 200);
    const img = await getImage(desk, paymentId);
    assert.equal(img.status, 200);
    assert.equal((await approve(desk, paymentId)).status, 200);
    assert.equal((await reject(desk, other.paymentId, 'other_booking')).status, 200);

    const logs = server.logs.slice(logFrom).join('\n');
    assert.ok(logs.includes('/api/v1/staff/payments/:paymentId/image'), 'the requests were logged, by route');
    for (const secret of [family.firstName, family.familyName, family.guardianName, 'REF14', PICTURE.slice(0, 40), img.bytes.toString('base64').slice(0, 40), '.png']) {
      assert.ok(!logs.includes(secret), `logs hold ${secret.slice(0, 6)}…`);
    }
    const changes = await owner.query<{ row: string }>(
      "SELECT coalesce(old_row::text, '') || coalesce(new_row::text, '') AS row FROM audit.change_log WHERE id > $1::bigint AND table_name IN ('payment', 'payment_proof', 'appointment_participant')",
      [changeFrom],
    );
    assert.ok((changes.rowCount ?? 0) >= 3);
    for (const c of changes.rows) {
      assert.ok(!c.row.includes('REF14') && !c.row.includes(PICTURE.slice(0, 40)), c.row.slice(0, 80));
    }
    const access = await owner.query<{ row: string }>('SELECT to_jsonb(l)::text AS row FROM audit.access_log l WHERE payment_id = $1', [paymentId]);
    for (const a of access.rows) {
      assert.ok(!a.row.includes('REF14') && !a.row.includes(family.firstName));
    }
    const payloads = await owner.query<{ payload: string | null }>('SELECT payload::text AS payload FROM lfh.notification WHERE appointment_id = ANY($1::uuid[])', [
      [appointmentId, other.appointmentId],
    ]);
    for (const p of payloads.rows) {
      assert.ok(!(p.payload ?? '').includes('REF14'));
    }
  });
});
