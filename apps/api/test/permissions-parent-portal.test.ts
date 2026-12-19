import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import { type Account, type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, giveConsent, makeFamily, makeTherapist, makeType, notices, send } from './booking-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import { makeSeats, paymentsOf, png, seatStatus } from './payments-kit.js';
import { type CalendarStaff, manilaDate, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases the parent booking screens touch (build step (c) of ADR 0046;
// design/parent-booking/spec.md S1-S6; design/staff-proof-upload/spec.md PP-01 to PP-08b), through HTTP:
// 1 (another family's session by ID), 2 (the shared Dyad), 3 (no meeting link in any answer), 4 (a pending link),
// 9 (a parent changes only the time, before the cut-off), 12 (Idempotency-Key on the upload), 15 (who sees and
// sends a proof; the count with staff uploads; never the image, method, reference or uploader) and 16 (an upload
// never confirms a seat). The database half is db/tests/32_parent_seat_reads.sql. Each test names its case.
// Online sessions only: rooms are shared by every test file (booking-kit.ts), online sessions take none. The
// cast is this file's own; synthetic data and pictures only (§1.3).

let server: TestServer;
let owner: pg.Pool;
let paid: MadeType;
let free: MadeType;
let paidDyad: MadeType;
let late: MadeType;
let t1: CalendarStaff;
let coordinator: Account;
let desk: Browser;
let famA: Family;
let famB: Family;
let parentA: Browser;
let parentB: Browser;

const PICTURE = png().toString('base64');
let dayNo = 0;
/** Each booking its own day (days 3 to 20 ahead, inside the test types' 28-day window). */
const nextDay = (): string => manilaDate(3 + dayNo++);

function assertLooksNotFound(answer: Answer, missing: Answer, what: string): void {
  assert.equal(answer.status, 404, `${what}: ${JSON.stringify(answer.body)}`);
  const pick = (a: Answer) => ({ code: a.body?.code, title: a.body?.title, detail: a.body?.detail, type: a.body?.type });
  assert.deepEqual(pick(answer), pick(missing), what);
}

/** The first free online time on a day for this child and service, as the S1 screen asks for it. */
async function firstFree(b: Browser, f: Family, type: MadeType, day = nextDay()): Promise<string> {
  const r = await b.request('GET', `/portal/booking/slots?clientId=${f.clientId}&bookingTypeId=${type.id}&mode=online&from=${day}&to=${day}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const slots = (r.body as Json).slots as { start: string }[];
  assert.ok(slots.length > 0, `free times on ${day}`);
  return slots[0]!.start;
}

async function book(b: Browser, f: Family, type: MadeType, key: string = randomUUID()): Promise<Answer> {
  const start = await firstFree(b, f, type);
  return send(b, '/portal/appointments', { clientId: f.clientId, bookingTypeId: type.id, mode: 'online', start }, key);
}

const detail = (b: Browser, id: string) => b.request('GET', `/portal/appointments/${id}`);
const upload = (b: Browser, seat: string, key: string = randomUUID()) =>
  send(b, `/portal/seats/${seat}/payment-proofs`, { method: 'gcash', referenceNo: 'SYN-REF 777', image: PICTURE }, key);
const staffAdd = (seat: string) => send(desk, `/staff/seats/${seat}/payment-proofs`, { method: 'bank_transfer', referenceNo: 'SYN-STAFF 42', image: PICTURE });
const reject = (paymentId: string, reason = 'unclear') => send(desk, `/staff/payments/${paymentId}/reject`, { reason });

function ownSeat(a: Answer): Json {
  const seats = (a.body as Json).seats as Json[];
  assert.equal(seats.length, 1, JSON.stringify(a.body));
  return seats[0]!;
}

/** Nothing that names a proof's picture, method, reference number or uploader is in a parent's answer (case 15). */
function assertNoProofDetails(a: Answer, staff: Account): void {
  const text = JSON.stringify(a.body);
  for (const secret of ['SYN-REF', 'SYN-STAFF', 'gcash', 'bank_transfer', PICTURE.slice(0, 24), staff.email, staff.displayName, 'paymentId', 'image']) {
    assert.ok(!text.includes(secret), `the answer holds ${secret}: ${text}`);
  }
}

before(async () => {
  server = await startServer();
  owner = ownerPool();
  paid = await makeType(owner, { pay: true });
  free = await makeType(owner);
  paidDyad = await makeType(owner, { pay: true, maxClients: 2, mode: 'coordinator_only' });
  late = await makeType(owner, { pay: true });
  // A cut-off longer than the booking window: every session of this type is already past it (S4 "too close").
  await owner.query("UPDATE lfh.booking_type SET cancel_window = interval '60 days' WHERE id = $1", [late.id]);
  t1 = await makeTherapist(owner, 'therapist', [paid, free, paidDyad, late]);
  coordinator = await createAccount(owner, 'coordinator', { recoveryCodes: 12 });
  desk = await signedIn(server, coordinator);
  famA = await makeFamily(owner);
  famB = await makeFamily(owner);
  for (const f of [famA, famB]) {
    for (const t of [paid, free, paidDyad, late]) {
      await giveConsent(owner, f, t);
    }
  }
  parentA = await signedIn(server, famA.parent!);
  parentB = await signedIn(server, famB.parent!);
});
after(async () => {
  await owner.end();
  await server.close();
});

describe('S1 data: the parent’s own children and what each can book (design S1; D4, D5)', () => {
  it('case 1 / case 4: GET /portal/children lists only the own children; a pending link is marked and is not bookable', async () => {
    const r = await parentA.request('GET', '/portal/children');
    assert.equal(r.status, 200);
    assert.deepEqual((r.body as Json).children, [{ clientId: famA.clientId, firstName: famA.firstName, initial: famA.familyName[0], link: 'confirmed', sentAt: null, nextSession: null, aac: null, mayAskAac: true }]);
    assert.ok(!JSON.stringify(r.body).includes(famB.firstName));

    const pending = await makeFamily(owner, { link: 'pending' });
    // The parent submitted the child themselves (the only way a parent sees a pending child, §4.5).
    await owner.query('UPDATE lfh.client SET created_by_user_id = $1 WHERE id = $2', [pending.parent!.id, pending.clientId]);
    const p = await signedIn(server, pending.parent!);
    const mine = await p.request('GET', '/portal/children');
    assert.deepEqual(((mine.body as Json).children as Json[]).map((c) => [c.clientId, c.link]), [[pending.clientId, 'pending']]);
    const services = await p.request('GET', `/portal/clients/${pending.clientId}/services`);
    assert.equal(services.status, 404, 'case 4: a child with only a pending link cannot be booked');
    assert.deepEqual((await p.request('GET', '/portal/appointments')).body, { appointments: [] });
  });

  it('D4/D5: the services answer carries the lengths, the booking window, the notice period and the consent need, from the database', async () => {
    const r = await parentA.request('GET', `/portal/clients/${famA.clientId}/services`);
    assert.equal(r.status, 200);
    const s = ((r.body as Json).services as Json[]).find((x) => x.bookingTypeId === paid.id)!;
    assert.ok(s, JSON.stringify(r.body));
    assert.deepEqual(
      {
        online: s.lengthOnlineMinutes,
        f2f: s.lengthFaceToFaceMinutes,
        lead: s.leadMinutes,
        ahead: s.aheadMinutes,
        notice: s.noticeMinutes,
        ia: s.initialAssessment,
        approved: s.rulesApproved,
        pay: s.needsPayment,
        starts: s.starts,
        consent: s.consentOnFile,
      },
      { online: 60, f2f: 60, lead: 24 * 60, ahead: 28 * 24 * 60, notice: 24 * 60, ia: false, approved: true, pay: true, starts: 'pending', consent: true },
    );
  });
});

describe('S3 and S4: the booking answer and the appointment page (D4, D6)', () => {
  it('D6: a paid booking answers waiting for payment, no proof yet, 3 allowed, the booking email queued, changeable until 24 hours before', async () => {
    const r = await book(parentA, famA, paid);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const a = r.body as Json;
    const seat = ownSeat(r);
    assert.equal(seat.state, 'waiting_for_payment');
    assert.equal(seat.own, true);
    assert.deepEqual(seat.payment, { needed: true, proofs: 0, moreAllowed: 3, latest: null, rejectReason: null });
    assert.deepEqual(seat.emailed, ['booked']);
    assert.equal(a.canChange, true);
    assert.equal(a.noticeMinutes, 24 * 60);
    assert.equal(a.lengthMinutes, 60);
    assert.equal(new Date(a.start as string).getTime() - new Date(a.changeUntil as string).getTime(), 24 * 3_600_000);
    assert.match(a.changeUntil as string, /\+08:00$/, 'clinic wall clock with its offset (§11.1)');
    const again = await detail(parentA, a.id as string);
    assert.equal(again.status, 200);
    assert.deepEqual(again.body, a, 'the appointment page reads the same as the booking answer');
  });

  it('D6: a booking that needs no payment answers waiting for the clinic with no payment block', async () => {
    const r = await book(parentA, famA, free);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const seat = ownSeat(r);
    assert.equal(seat.state, 'waiting_for_clinic');
    assert.equal(seat.payment, null);
    assert.deepEqual(seat.emailed, ['booked']);
  });

  it('case 3: no answer of the new routes holds a meeting link', async () => {
    const r = await book(parentA, famA, free);
    const id = (r.body as Json).id as string;
    for (const a of [r, await detail(parentA, id), await parentA.request('GET', '/portal/appointments')]) {
      const text = JSON.stringify(a.body).toLowerCase();
      assert.ok(!text.includes('zoom') && !text.includes('https://') && !text.includes('link'), text);
    }
  });

  it('GET /portal/appointments lists the own upcoming sessions, soonest first; a cancelled one leaves the list', async () => {
    const f = await makeFamily(owner);
    await giveConsent(owner, f, free);
    const p = await signedIn(server, f.parent!);
    const one = (await book(p, f, free)).body as Json;
    const two = (await book(p, f, free)).body as Json;
    const list = await p.request('GET', '/portal/appointments');
    assert.equal(list.status, 200);
    assert.deepEqual(((list.body as Json).appointments as Json[]).map((x) => x.id), [one.id, two.id]);
    const cancelled = await send(p, `/portal/appointments/${one.id}/cancel`, {});
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    const seat = ownSeat(cancelled);
    assert.equal(seat.state, 'cancelled');
    assert.deepEqual(seat.emailed, ['cancelled'], 'S6: the cancel email was queued (the booking email of a cancelled seat no longer counts)');
    assert.equal((cancelled.body as Json).canChange, false);
    const after = await p.request('GET', '/portal/appointments');
    assert.deepEqual(((after.body as Json).appointments as Json[]).map((x) => x.id), [two.id]);
  });

  it('S4 after a move: the changed-time email is queued at the new time and the seat keeps its status', async () => {
    const made = (await book(parentA, famA, paid)).body as Json;
    const start = await firstFree(parentA, famA, paid);
    const moved = await send(parentA, `/portal/appointments/${made.id}/move`, { start });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    const seat = ownSeat(moved);
    assert.equal(seat.state, 'waiting_for_payment');
    assert.ok((seat.emailed as string[]).includes('moved'), JSON.stringify(seat));
    assert.ok(!(seat.emailed as string[]).includes('booked'), 'the booking email of the earlier time no longer counts');
    assert.equal(new Date((moved.body as Json).start as string).getTime(), new Date(start).getTime());
  });

  it('S5: the move times are the session’s own therapist’s free times, without the current time; another family’s session is 404', async () => {
    const made = (await book(parentA, famA, free)).body as Json;
    const day = (made.start as string).slice(0, 10);
    const r = await parentA.request('GET', `/portal/appointments/${made.id}/free-slots?from=${day}&to=${day}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const starts = ((r.body as Json).slots as Json[]).map((x) => new Date(x.start as string).getTime());
    assert.ok(starts.length > 0);
    assert.ok(!starts.includes(new Date(made.start as string).getTime()), 'the current time is not offered');
    const probe = await parentB.request('GET', `/portal/appointments/${made.id}/free-slots?from=${day}&to=${day}`);
    assertLooksNotFound(probe, await parentB.request('GET', `/portal/appointments/${NIL}/free-slots?from=${day}&to=${day}`), 'case 1: move times of Parent A’s session');
    const wide = await parentA.request('GET', `/portal/appointments/${made.id}/free-slots?from=${day}&to=${manilaDate(60)}`);
    assert.equal(wide.status, 400, 'at most 31 days per call (§6.14)');
  });

  it('case 9: past the cut-off the page says it can’t be changed, and the API refuses a move and a cancel (409 too_late_to_change)', async () => {
    const made = await book(parentA, famA, late);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const a = made.body as Json;
    assert.equal(a.canChange, false);
    assert.equal(a.noticeMinutes, 60 * 24 * 60);
    const day = (a.start as string).slice(0, 10);
    const none = await parentA.request('GET', `/portal/appointments/${a.id}/free-slots?from=${day}&to=${day}`);
    assert.deepEqual((none.body as Json).slots, [], 'no move times past the cut-off');
    const start = await firstFree(parentA, famA, late);
    const move = await send(parentA, `/portal/appointments/${a.id}/move`, { start });
    assert.equal(move.status, 409);
    assert.equal(move.body?.code, 'too_late_to_change');
    const cancel = await send(parentA, `/portal/appointments/${a.id}/cancel`, {});
    assert.equal(cancel.status, 409);
    assert.equal(cancel.body?.code, 'too_late_to_change');
  });
});

describe('case 1 and 2: another family’s session by ID, and the shared Dyad (SKILL.md §4.4, §4.6)', () => {
  it('case 1: Parent B asks for Parent A’s session by ID: the same 404 as an ID that doesn’t exist, and a denied access-log row', async () => {
    const mine = (await book(parentA, famA, free)).body as Json;
    const missing = await detail(parentB, NIL);
    const mark = (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.access_log')).rows[0]!.id;
    const probe = await detail(parentB, mine.id as string);
    assertLooksNotFound(probe, missing, 'case 1: Parent B reads Parent A’s session');
    assert.ok(!JSON.stringify(probe.body).includes(famA.firstName));
    const rows = await owner.query<{ outcome: string }>(
      'SELECT outcome::text AS outcome FROM audit.access_log WHERE id > $1::bigint AND actor_user_id = $2',
      [mark, famB.parent!.id],
    );
    assert.deepEqual(rows.rows.map((x) => x.outcome), ['denied']);
    const list = await parentB.request('GET', '/portal/appointments');
    assert.ok(!((list.body as Json).appointments as Json[]).some((x) => x.id === mine.id), 'not in Parent B’s list');
  });

  it('case 2 / case 15: in the shared Dyad, Parent A sees only the own seat, its own count, never Parent B’s child or proof', async () => {
    const dyad = await makeSeats(owner, paidDyad, t1.therapistId, [famA, famB], coordinator.id);
    const [seatA, seatB] = dyad.seats as [string, string];
    assert.equal((await staffAdd(seatB)).status, 201, 'the office adds a screenshot to Parent B’s seat');
    const a = await detail(parentA, dyad.appointmentId);
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const seat = ownSeat(a);
    assert.equal(seat.participantId, seatA);
    assert.equal(seat.clientId, famA.clientId);
    assert.deepEqual(seat.payment, { needed: true, proofs: 0, moreAllowed: 3, latest: null, rejectReason: null }, 'Parent B’s proof is not counted');
    const text = JSON.stringify(a.body);
    assert.ok(!text.includes(famB.firstName) && !text.includes(famB.clientId) && !text.includes(seatB), text);
    assert.equal(a.body?.canChange, false, 'a Dyad is never changed by a parent (§5.15)');
    const b = await detail(parentB, dyad.appointmentId);
    assert.deepEqual(ownSeat(b).payment, { needed: true, proofs: 1, moreAllowed: 2, latest: { from: 'staff', status: 'submitted' }, rejectReason: null });
    assertNoProofDetails(b, coordinator);
    const probe = await upload(parentA, seatB);
    assertLooksNotFound(probe, await upload(parentA, NIL), 'case 15: Parent A uploads to Parent B’s seat');
    assert.equal((await paymentsOf(owner, seatB)).length, 1, 'nothing was added to Parent B’s seat');
  });
});

describe('case 15 and 16: the parent’s payment states on the appointment page (PP-01 to PP-08b, ADR 0047)', () => {
  it('PP-08: the count includes staff uploads; the newest proof decides the state; a staff rejection shows no reason, a portal one does', async () => {
    const made = (await book(parentA, famA, paid)).body as Json;
    const id = made.id as string;
    const seat = ownSeat(await detail(parentA, id)).participantId as string;

    // 1. The office adds the screenshot the family sent by Messenger (PP-01): checking, staff-added.
    const s1 = await staffAdd(seat);
    assert.equal(s1.status, 201, JSON.stringify(s1.body));
    let d = await detail(parentA, id);
    assert.deepEqual(ownSeat(d).payment, { needed: true, proofs: 1, moreAllowed: 2, latest: { from: 'staff', status: 'submitted' }, rejectReason: null });
    assert.equal(ownSeat(d).state, 'waiting_for_payment', 'case 16: a staff upload never confirms the seat');
    assertNoProofDetails(d, coordinator);

    // 2. Rejected (PP-07): back to waiting, no reason shown (ADR 0047 Decision 5).
    assert.equal((await reject((s1.body as Json).paymentId as string, 'unclear')).status, 200);
    d = await detail(parentA, id);
    assert.deepEqual(ownSeat(d).payment, { needed: true, proofs: 1, moreAllowed: 2, latest: { from: 'staff', status: 'rejected' }, rejectReason: null });

    // 3. The parent sends one in the portal: the newest is now the parent's own, waiting.
    const p1 = await upload(parentA, seat);
    assert.equal(p1.status, 201, JSON.stringify(p1.body));
    assert.deepEqual(Object.keys(p1.body as Json).sort(), ['appointmentId', 'paymentId']);
    assert.equal((p1.body as Json).appointmentId, id);
    d = await detail(parentA, id);
    assert.deepEqual(ownSeat(d).payment, { needed: true, proofs: 2, moreAllowed: 1, latest: { from: 'portal', status: 'submitted' }, rejectReason: null });
    assert.equal(await seatStatus(owner, seat), 'pending', 'case 16: a parent upload never confirms the seat');
    const twice = await upload(parentA, seat);
    assert.equal(twice.status, 409);
    assert.equal(twice.body?.code, 'proof_waiting', 'one waiting at a time');

    // 4. The clinic rejects the portal one: its reason is restored for the parent.
    assert.equal((await reject((p1.body as Json).paymentId as string, 'amount_mismatch')).status, 200);
    d = await detail(parentA, id);
    assert.deepEqual(ownSeat(d).payment, {
      needed: true,
      proofs: 2,
      moreAllowed: 1,
      latest: { from: 'portal', status: 'rejected' },
      rejectReason: 'amount_mismatch',
    });

    // 5. The office adds a third (PP-08b): the limit; the newest is staff-added, so no portal reason shows.
    const s2 = await staffAdd(seat);
    assert.equal(s2.status, 201, JSON.stringify(s2.body));
    d = await detail(parentA, id);
    assert.deepEqual(ownSeat(d).payment, { needed: true, proofs: 3, moreAllowed: 0, latest: { from: 'staff', status: 'submitted' }, rejectReason: null });
    assertNoProofDetails(d, coordinator);
    assert.equal((await reject((s2.body as Json).paymentId as string)).status, 200);
    const fourth = await upload(parentA, seat);
    assert.equal(fourth.status, 409);
    assert.equal(fourth.body?.code, 'proof_limit', 'the 4th screenshot is refused, whoever added the others');
    assert.equal((await paymentsOf(owner, seat)).length, 3);
  });

  it('PP-06 / case 16: once staff approve, the seat is confirmed and the latest shows approved; a parent can’t approve and can’t upload again', async () => {
    const made = (await book(parentA, famA, paid)).body as Json;
    const seat = (made.seats as Json[])[0]!.participantId as string;
    const p = await upload(parentA, seat);
    const paymentId = (p.body as Json).paymentId as string;
    const asParent = await send(parentA, `/staff/payments/${paymentId}/approve`, {});
    assert.equal(asParent.status, 403, 'case 16: a parent cannot approve');
    assert.equal(await seatStatus(owner, seat), 'pending');
    const ok = await send(desk, `/staff/payments/${paymentId}/approve`, {});
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const d = await detail(parentA, made.id as string);
    assert.equal(ownSeat(d).state, 'confirmed');
    assert.deepEqual(ownSeat(d).payment, { needed: true, proofs: 1, moreAllowed: 2, latest: { from: 'portal', status: 'approved' }, rejectReason: null });
    assert.ok((ownSeat(d).emailed as string[]).includes('confirmed'), 'the confirmation email was queued');
    const again = await upload(parentA, seat);
    assert.equal(again.status, 409);
    assert.equal(again.body?.code, 'already_paid');
  });

  it('case 12: a retried parent upload with the same Idempotency-Key adds one proof and answers the same', async () => {
    const made = (await book(parentA, famA, paid)).body as Json;
    const seat = (made.seats as Json[])[0]!.participantId as string;
    const key = randomUUID();
    const first = await upload(parentA, seat, key);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const again = await upload(parentA, seat, key);
    assert.equal(again.status, 201);
    assert.equal(again.headers.get('idempotent-replayed'), 'true');
    assert.deepEqual(again.body, first.body);
    assert.equal((await paymentsOf(owner, seat)).length, 1);
    const other = await send(parentA, `/portal/seats/${seat}/payment-proofs`, { method: 'bank_transfer', image: PICTURE }, key);
    assert.equal(other.status, 422);
    assert.equal(other.body?.code, 'idempotency_key_reused');
  });

  it('case 15: a second guardian of the same child sees the seat but not its payment, and cannot upload to it', async () => {
    const made = (await book(parentA, famA, paid)).body as Json;
    const seat = (made.seats as Json[])[0]!.participantId as string;
    assert.equal((await upload(parentA, seat)).status, 201);
    const second = await createAccount(owner, 'parent');
    const g = await owner.query<{ id: string }>(
      "INSERT INTO lfh.guardian (user_id, full_name, mobile_phone, created_by_user_id) VALUES ($1, 'Synthetic Second Guardian', '+15550100778', $2) RETURNING id",
      [second.id, coordinator.id],
    );
    await owner.query(
      `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
       VALUES ($1, $2, 'father', 'confirmed', $3, $3, now())`,
      [g.rows[0]!.id, famA.clientId, coordinator.id],
    );
    const b = await signedIn(server, second);
    const d = await detail(b, made.id as string);
    assert.equal(d.status, 200, JSON.stringify(d.body));
    const s = ownSeat(d);
    assert.deepEqual([s.own, s.payment, s.emailed], [false, null, []]);
    const probe = await upload(b, seat);
    assertLooksNotFound(probe, await upload(b, NIL), 'case 15: a second guardian uploads to the seat');
    assert.equal((await paymentsOf(owner, seat)).length, 1);
    assert.equal((await notices(owner, made.id as string)).booking_received, 1, 'still one booking email (to the seat’s own parent)');
  });

  it('case 10: a parent upload without a session cookie gets the small body parser (413), with one the large parser', async () => {
    const made = (await book(parentA, famA, paid)).body as Json;
    const seat = (made.seats as Json[])[0]!.participantId as string;
    const big = { method: 'gcash', image: 'A'.repeat(20_000) };
    const anon = await new Browser(server).request('POST', `/portal/seats/${seat}/payment-proofs`, big, { 'Idempotency-Key': randomUUID() });
    assert.equal(anon.status, 413);
    const signed = await send(parentA, `/portal/seats/${seat}/payment-proofs`, big);
    assert.equal(signed.status, 400, 'with a session: parsed, then refused as not a picture');
    assert.equal((await paymentsOf(owner, seat)).length, 0);
  });
});
