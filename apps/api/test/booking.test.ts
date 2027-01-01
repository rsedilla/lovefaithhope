import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import { type Account, type Browser, createAccount, inviteHash } from './auth-kit.js';
import {
  type Family,
  type Json,
  type MadeType,
  NIL,
  appointmentRow,
  deliver,
  giveConsent,
  grantEligibility,
  makeFamily,
  makeTherapist,
  makeType,
  markStepDone,
  nextStart,
  notices,
  seatRows,
  send,
} from './booking-kit.js';
import * as SQL from '../src/booking/booking.sql.js';
import { type TestServer, loginPool, ownerPool, startServer } from './helpers.js';
import { type CalendarStaff, at, hoursAhead, manilaDate, signedIn } from './schedule-kit.js';

// Booking, moving and cancelling through HTTP (build plan Increment 3; PRD FR-23 to FR-27, FR-30, FR-30a).
// What the database decides is asserted on its rows, read on the owner login. Synthetic data only (SKILL.md §1.3).

let server: TestServer;
let owner: pg.Pool;
let plain: MadeType; // self-book, no payment, no gate
let paid: MadeType; // needs payment
let first: MadeType; // the prerequisite of `gated`
let gated: MadeType; // prerequisite + eligibility
let onlineOnly: MadeType;
let pair: MadeType; // two clients: not booked through these routes
let unapproved: MadeType;
let admin: CalendarStaff; // the one staff account: admin with a therapist row (§4.23)
let therapist: CalendarStaff; // a therapist-role account
let coordinator: Account;
let office: Browser;
let own: Browser;
let desk: Browser;

const book = (b: Browser, body: Json, key?: string | null, who = 'me') => send(b, `/staff/therapists/${who}/appointments`, body, key);
const bodyFor = (f: Family, type: MadeType, extra: Json = {}): Json => ({
  clientId: f.clientId,
  guardianId: f.guardianId,
  bookingTypeId: type.id,
  mode: 'face_to_face',
  start: nextStart(),
  ...extra,
});

before(async () => {
  server = await startServer();
  owner = ownerPool();
  plain = await makeType(owner);
  paid = await makeType(owner, { pay: true, mode: 'parent_request' });
  first = await makeType(owner);
  gated = await makeType(owner, { prerequisiteId: first.id, needsEligibility: true });
  onlineOnly = await makeType(owner, { faceToFace: false });
  pair = await makeType(owner, { maxClients: 2, mode: 'coordinator_only' });
  unapproved = await makeType(owner, { approved: false });
  const all = [plain, paid, first, gated, onlineOnly, pair, unapproved];
  admin = await makeTherapist(owner, 'admin', all);
  therapist = await makeTherapist(owner, 'therapist', [plain]);
  coordinator = await createAccount(owner, 'coordinator');
  office = await signedIn(server, admin);
  own = await signedIn(server, therapist);
  desk = await signedIn(server, coordinator);
});
after(async () => {
  await owner.end();
  await server.close();
});

describe('staff: choosing a family, a service and a time', () => {
  it('lists families with their clients by name, and never an email or a phone number', async () => {
    const f = await makeFamily(owner, { ageYears: 4 });
    const r = await office.post('/staff/booking/families/search', { q: f.firstName.slice(0, 9).toUpperCase() });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const found = (r.body as Json).families.find((x: Json) => x.guardianId === f.guardianId);
    assert.deepEqual(found, {
      guardianId: f.guardianId,
      name: f.guardianName,
      hasAccount: true,
      hasEmail: true,
      clients: [{ clientId: f.clientId, firstName: f.firstName, familyName: f.familyName, ageMonths: 48 }],
    });
    const text = JSON.stringify(r.body);
    assert.ok(!text.includes(f.parent!.email) && !text.includes('+1555'), 'no contact details');
    const logged = await owner.query(
      "SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND action = 'list' AND resource = 'client' AND outcome = 'allowed'",
      [admin.id],
    );
    assert.ok((logged.rowCount ?? 0) >= 1, 'the list of children is in the access log (§10.5)');
    assert.equal((await office.post('/staff/booking/families/search', { q: 'x'.repeat(81) })).status, 400);
  });

  it('a family with only a pending link is not offered', async () => {
    const f = await makeFamily(owner, { link: 'pending' });
    const r = await office.post('/staff/booking/families/search', { q: f.firstName });
    assert.deepEqual((r.body as Json).families, []);
  });

  it('lists the services the therapist delivers for one client, with what each needs', async () => {
    const f = await makeFamily(owner);
    const r = await office.get(`/staff/therapists/me/clients/${f.clientId}/services?guardianId=${f.guardianId}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const b = r.body as Json;
    assert.equal(b.client.firstName, f.firstName);
    assert.equal(b.family.name, f.guardianName);
    assert.equal(b.office, true);
    assert.deepEqual(b.consent, { version: 'test-v1', text: 'Synthetic consent wording for tests only. Not for real use.' });
    const byId = Object.fromEntries(b.services.map((s: Json) => [s.bookingTypeId, s]));
    assert.deepEqual(byId[plain.id], {
      bookingTypeId: plain.id,
      name: plain.name,
      online: true,
      faceToFace: true,
      needsPayment: false,
      meetsRules: true,
      rulesApproved: true,
      consentOnFile: false,
    });
    assert.equal(byId[paid.id].needsPayment, true);
    assert.equal(byId[gated.id].meetsRules, false, 'the prerequisite is not done (lfh.bookable_types)');
    assert.equal(byId[onlineOnly.id].faceToFace, false);
    assert.equal(byId[unapproved.id].rulesApproved, false);
    assert.equal(byId[pair.id], undefined, 'a two-client service is not booked on this screen');
    // A guardian who is not linked to the client looks like no such pair.
    const other = await makeFamily(owner);
    const wrong = await office.get(`/staff/therapists/me/clients/${f.clientId}/services?guardianId=${other.guardianId}`);
    const missing = await office.get(`/staff/therapists/me/clients/${NIL}/services?guardianId=${other.guardianId}`);
    assert.equal(wrong.status, 404);
    assert.deepEqual(wrong.body, missing.body);
  });

  it('offers free hours inside the working hours and leaves out a booked one', async () => {
    const f = await makeFamily(owner);
    const day = manilaDate(26);
    const path = `/staff/therapists/me/free-slots?bookingTypeId=${plain.id}&mode=face_to_face&from=${day}&to=${day}`;
    const empty = await office.get(path);
    assert.equal(empty.status, 200, JSON.stringify(empty.body));
    const starts = (empty.body as Json).slots.map((s: Json) => s.start);
    assert.deepEqual(starts, [8, 9, 10, 11, 12, 13, 14, 15, 16].map((h) => at(day, String(h).padStart(2, '0') + ':00')));
    assert.equal((empty.body as Json).slots[0].end, at(day, '09:00'), 'the length is the service’s, from the database');
    assert.equal((empty.body as Json).rulesApproved, true);
    const made = await book(office, bodyFor(f, plain, { start: at(day, '10:00') }));
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const left = (await office.get(path)).body as Json;
    assert.ok(!left.slots.some((s: Json) => s.start === at(day, '10:00')));
    assert.equal(left.slots.length, 8);
    // Not a range the database answers, and a bad query.
    assert.equal((await office.get(path.replace(`to=${day}`, `to=${manilaDate(70)}`))).status, 400);
    assert.equal((await office.get(`/staff/therapists/me/free-slots?bookingTypeId=${plain.id}&mode=phone&from=${day}&to=${day}`)).status, 400);
    assert.deepEqual(
      ((await office.get(`/staff/therapists/me/free-slots?bookingTypeId=${NIL}&mode=online&from=${day}&to=${day}`)).body as Json).slots,
      [],
    );
  });
});

describe('staff: booking for a family (SKILL.md §5.19; PRD FR-30)', () => {
  it('books face-to-face: confirmed at once, with a room, the staff member as booker and one confirmation queued', async () => {
    const f = await makeFamily(owner);
    const body = bodyFor(f, plain);
    const r = await book(office, body);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const b = r.body as Json;
    assert.equal(b.status, 'confirmed');
    assert.equal(b.mode, 'face_to_face');
    assert.equal(b.start, body.start);
    assert.ok(['Room 1', 'Room 2'].includes(b.room));
    assert.deepEqual(b.exceptions, []);
    const [seat] = await seatRows(owner, b.id);
    assert.deepEqual(b.seats, [
      { seatId: seat!.id, clientId: f.clientId, firstName: f.firstName, state: 'confirmed', guardianId: f.guardianId, guardianName: f.guardianName, guardianHasAccount: true, guardianHasEmail: true, guardianLinkEnded: false },
    ]);
    const row = (await appointmentRow(owner, b.id))!;
    assert.equal(row.created_by_user_id, admin.id);
    assert.equal(row.therapist_id, admin.therapistId);
    assert.equal(row.minutes, 60);
    assert.equal(seat!.booked_by_user_id, admin.id, 'booked_by is the staff member (§5.19)');
    assert.equal(seat!.consent_method, null, 'no consent is needed face-to-face');
    const queued = await notices(owner, b.id);
    assert.equal(queued.booking_confirmed, 1);
    const logged = await owner.query<{ actor_user_id: string }>(
      "SELECT actor_user_id FROM audit.change_log WHERE table_name = 'appointment' AND row_id = $1 AND operation = 'INSERT'",
      [b.id],
    );
    assert.deepEqual(logged.rows, [{ actor_user_id: admin.id }], 'the change log records who booked it (FR-30)');
  });

  it('online: the consent the staff member read out is recorded with its version, time and method (PRD FR-26)', async () => {
    const f = await makeFamily(owner);
    const without = await book(office, bodyFor(f, plain, { mode: 'online' }));
    assert.equal(without.status, 409);
    assert.equal(without.body?.code, 'consent_required');
    assert.deepEqual(without.body?.errors, [{ field: 'consentRecorded', code: 'required' }]);
    const before = Date.now();
    const r = await book(office, bodyFor(f, plain, { mode: 'online', consentRecorded: true }));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((r.body as Json).room, null);
    const seat = (await seatRows(owner, (r.body as Json).id))[0]!;
    assert.equal(seat.consent_method, 'recorded_by_staff');
    assert.equal(seat.consent_version, 'test-v1');
    assert.equal(seat.consent_by, admin.id);
    assert.ok(Math.abs(seat.consented_at!.getTime() - before) < 60_000);
    // The next online booking of the same service uses the consent on file.
    const again = await book(office, bodyFor(f, plain, { mode: 'online' }));
    assert.equal(again.status, 201, JSON.stringify(again.body));
    const consents = await owner.query('SELECT 1 FROM lfh.telepractice_consent WHERE client_id = $1', [f.clientId]);
    assert.equal(consents.rowCount, 1);
  });

  it('consent is never set aside by an exception (§5.18)', async () => {
    const f = await makeFamily(owner);
    const r = await book(office, bodyFor(f, plain, { mode: 'online', exception: { reason: 'clinic_decision' } }));
    assert.equal(r.status, 409);
    assert.equal(r.body?.code, 'consent_required');
  });

  it('a service that needs payment waits for it: the seat and the session stay pending (§5.23; FR-30a)', async () => {
    const f = await makeFamily(owner, { account: false });
    const r = await book(office, bodyFor(f, paid));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const b = r.body as Json;
    assert.equal(b.status, 'pending');
    assert.equal(b.seats[0].state, 'waiting_for_payment');
    assert.equal(b.seats[0].guardianHasAccount, false);
    const seat = (await seatRows(owner, b.id))[0]!;
    assert.equal(b.seats[0].seatId, seat.id, 'the seat a payment screenshot is added to');
    assert.equal(seat.status, 'pending');
    assert.equal(seat.payment_required, true);
    assert.equal((await notices(owner, b.id)).booking_confirmed, undefined, 'no confirmation before payment');
    // An exception does not confirm it either (§5.18).
    const f2 = await makeFamily(owner);
    const forced = await book(office, bodyFor(f2, paid, { exception: { reason: 'clinic_decision' } }));
    assert.equal(forced.status, 201);
    assert.equal((forced.body as Json).seats[0].state, 'waiting_for_payment');
    assert.deepEqual((forced.body as Json).exceptions, []);
  });

  it('staff may book outside the working hours and the booking window (§5.14)', async () => {
    const f = await makeFamily(owner);
    const late = await book(office, bodyFor(f, plain, { start: at(manilaDate(40), '19:00') }));
    assert.equal(late.status, 201, JSON.stringify(late.body));
    const past = await book(office, bodyFor(f, plain, { start: at(manilaDate(-1), '10:00') }));
    assert.equal(past.status, 400);
    assert.deepEqual(past.body?.errors, [{ field: 'start', code: 'in_the_past' }]);
  });

  it('a rule not met: 409 with the rules, and nothing saved; an exception books it and is logged once per rule (§5.17)', async () => {
    const f = await makeFamily(owner);
    const body = bodyFor(f, gated);
    const refused = await book(office, body);
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.equal(refused.body?.code, 'rule_not_met');
    assert.deepEqual(
      (refused.body?.errors as Json[]).map((e) => e.code).sort(),
      ['eligibility', 'prerequisite'],
    );
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [f.clientId])).rowCount, 0);
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment WHERE created_by_user_id = $1 AND lower(slot) = $2', [admin.id, body.start])).rowCount, 0);

    const ok = await book(office, { ...body, exception: { reason: 'existing_arrangement' } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.deepEqual([...(ok.body as Json).exceptions].sort(), ['eligibility', 'prerequisite']);
    const seat = (await seatRows(owner, (ok.body as Json).id))[0]!;
    assert.equal(seat.rule_override_reason, 'existing_arrangement');
    const logged = await owner.query<{ rule: string; reason: string; approved_by_user_id: string }>(
      'SELECT rule::text AS rule, reason::text AS reason, approved_by_user_id FROM lfh.booking_override WHERE participant_id = $1 ORDER BY rule',
      [seat.id],
    );
    assert.deepEqual(
      logged.rows.map((o) => [o.rule, o.reason, o.approved_by_user_id]).sort(),
      [
        ['eligibility', 'existing_arrangement', admin.id],
        ['prerequisite', 'existing_arrangement', admin.id],
      ],
    );
  });

  it('an exception sets aside only what is unmet: with the step done, only eligibility', async () => {
    const f = await makeFamily(owner);
    await markStepDone(owner, f, first);
    const r = await book(office, bodyFor(f, gated, { exception: { reason: 'clinical_exception' } }));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual((r.body as Json).exceptions, ['eligibility']);
    // And none when every rule is met: the reason is not stored.
    const g = await makeFamily(owner);
    const clean = await book(office, bodyFor(g, plain, { exception: { reason: 'clinic_decision' } }));
    assert.equal(clean.status, 201);
    const seat = (await seatRows(owner, (clean.body as Json).id))[0]!;
    assert.equal(seat.override_rules, '{}');
    assert.equal(seat.rule_override_reason, null);
  });

  it('a therapist-role account cannot book an exception (403), and an unknown reason is a 400', async () => {
    const f = await makeFamily(owner);
    await grantEligibility(owner, f, plain, therapist.id); // on this therapist's caseload
    const r = await book(own, bodyFor(f, plain, { exception: { reason: 'clinic_decision' } }));
    assert.equal(r.status, 403);
    assert.equal(r.body?.code, 'exception_office_only');
    const bad = await book(office, bodyFor(f, plain, { exception: { reason: 'because' } }));
    assert.equal(bad.status, 400);
  });

  it('what is not offered here is refused: another therapist’s service, a two-client service, a mode the service lacks', async () => {
    const f = await makeFamily(owner);
    await grantEligibility(owner, f, plain, therapist.id);
    const notDelivered = await book(own, bodyFor(f, paid));
    assert.equal(notDelivered.status, 409);
    assert.equal(notDelivered.body?.code, 'service_not_offered');
    assert.equal((await book(office, bodyFor(f, pair))).body?.code, 'service_not_offered');
    assert.equal((await book(office, { ...bodyFor(f, plain), bookingTypeId: NIL })).body?.code, 'service_not_offered');
    const mode = await book(office, bodyFor(f, onlineOnly));
    assert.equal(mode.status, 409);
    assert.equal(mode.body?.code, 'mode_not_allowed');
  });

  it('a taken time gives 409 slot_taken and names nobody; the same child twice gives child_already_booked (§6.11)', async () => {
    const a = await makeFamily(owner);
    const b = await makeFamily(owner);
    const start = nextStart();
    assert.equal((await book(office, bodyFor(a, plain, { start }))).status, 201);
    const clash = await book(office, bodyFor(b, plain, { start }));
    assert.equal(clash.status, 409);
    assert.equal(clash.body?.code, 'slot_taken');
    assert.equal(clash.body?.detail, 'Just taken, please choose another time.');
    assert.ok(!JSON.stringify(clash.body).includes(a.firstName));
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [b.clientId])).rowCount, 0);
    // Half an hour later still overlaps.
    const half = await book(office, bodyFor(b, plain, { start: start.replace(':00:00+', ':30:00+') }));
    assert.equal(half.body?.code, 'slot_taken');
    // The same child with another therapist at that time.
    await grantEligibility(owner, a, plain, therapist.id);
    const twice = await book(own, bodyFor(a, plain, { start }));
    assert.equal(twice.status, 409);
    assert.equal(twice.body?.code, 'child_already_booked');
  });

  it('face-to-face takes a free room; when every room is taken at that time the answer is slot_taken', async () => {
    const start = nextStart();
    const third = await makeTherapist(owner, 'admin', [plain]);
    const thirdBrowser = await signedIn(server, third);
    const [a, b, c] = [await makeFamily(owner), await makeFamily(owner), await makeFamily(owner)];
    await grantEligibility(owner, b, plain, therapist.id);
    const one = await book(office, bodyFor(a, plain, { start }));
    const two = await book(own, bodyFor(b, plain, { start }));
    assert.equal(one.status, 201);
    assert.equal(two.status, 201, JSON.stringify(two.body));
    assert.notEqual((one.body as Json).room, (two.body as Json).room);
    const three = await book(thirdBrowser, bodyFor(c, plain, { start }));
    assert.equal(three.status, 409, JSON.stringify(three.body));
    assert.equal(three.body?.code, 'slot_taken');
    // Online needs no room.
    await giveConsent(owner, c, plain);
    assert.equal((await book(thirdBrowser, bodyFor(c, plain, { start, mode: 'online' }))).status, 201);
  });

  it('the office books into another therapist’s calendar by ID; a therapist only into their own', async () => {
    const f = await makeFamily(owner);
    const r = await book(desk, bodyFor(f, plain), undefined, therapist.therapistId);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await appointmentRow(owner, (r.body as Json).id))!.therapist_id, therapist.therapistId);
    assert.equal((await seatRows(owner, (r.body as Json).id))[0]!.booked_by_user_id, coordinator.id);
    // The coordinator has no calendar of their own.
    const mine = await book(desk, bodyFor(f, plain));
    assert.equal(mine.status, 404);
    assert.equal(mine.body?.code, 'not_on_calendar');
  });
});

describe('Idempotency-Key (SKILL.md §11.5)', () => {
  it('is required, as a UUID', async () => {
    const f = await makeFamily(owner);
    const none = await book(office, bodyFor(f, plain), null);
    assert.equal(none.status, 400);
    assert.equal(none.body?.code, 'idempotency_key_required');
    const bad = await office.request('POST', '/staff/therapists/me/appointments', bodyFor(f, plain), { 'Idempotency-Key': 'again' });
    assert.equal(bad.body?.code, 'idempotency_key_required');
    assert.equal((await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [f.clientId])).rowCount, 0);
  });

  it('the same key with another body gets 422; a refused request leaves no key behind', async () => {
    const f = await makeFamily(owner);
    const key = randomUUID();
    const body = bodyFor(f, plain);
    assert.equal((await book(office, body, key)).status, 201);
    const other = await book(office, { ...body, start: nextStart() }, key);
    assert.equal(other.status, 422);
    assert.equal(other.body?.code, 'idempotency_key_reused');
    const stored = await owner.query<{ state: string; response_status: number; n: number }>(
      'SELECT state::text AS state, response_status, octet_length(request_hash) AS n FROM lfh.idempotency_key WHERE user_id = $1 AND key = $2',
      [admin.id, key],
    );
    assert.deepEqual(stored.rows, [{ state: 'done', response_status: 201, n: 32 }]);
    // A refused booking can be sent again with the same key once the cause is fixed.
    const g = await makeFamily(owner);
    const key2 = randomUUID();
    const online = bodyFor(g, plain, { mode: 'online' });
    assert.equal((await book(office, online, key2)).status, 409);
    assert.equal((await owner.query('SELECT 1 FROM lfh.idempotency_key WHERE key = $1', [key2])).rowCount, 0);
    await giveConsent(owner, g, plain);
    assert.equal((await book(office, online, key2)).status, 201);
  });
});

describe('staff: moving and cancelling (PRD FR-30)', () => {
  it('reads one session; moves it: new time, same length and status, revision up, the family told once', async () => {
    const f = await makeFamily(owner);
    const made = (await book(office, bodyFor(f, paid))).body as Json;
    const read = await office.get(`/staff/appointments/${made.id}`);
    assert.equal(read.status, 200);
    assert.deepEqual(read.body, { ...made, exceptions: [] });
    const to = nextStart();
    const moved = await send(office, `/staff/appointments/${made.id}/move`, { start: to });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal((moved.body as Json).start, to);
    assert.equal((moved.body as Json).seats[0].state, 'waiting_for_payment', 'the status stays as it is');
    const row = (await appointmentRow(owner, made.id))!;
    assert.equal(row.revision, 2);
    assert.equal(row.minutes, 60);
    assert.equal(row.status, 'pending');
    assert.equal((await notices(owner, made.id)).appointment_rescheduled, 1);
  });

  it('a move onto a taken time is refused with slot_taken and changes nothing; a move into the past is a 400', async () => {
    const [a, b] = [await makeFamily(owner), await makeFamily(owner)];
    const one = (await book(office, bodyFor(a, plain))).body as Json;
    const two = (await book(office, bodyFor(b, plain))).body as Json;
    const clash = await send(office, `/staff/appointments/${two.id}/move`, { start: one.start });
    assert.equal(clash.status, 409);
    assert.equal(clash.body?.code, 'slot_taken');
    assert.equal((await appointmentRow(owner, two.id))!.revision, 1);
    const past = await send(office, `/staff/appointments/${two.id}/move`, { start: at(manilaDate(-2), '09:00') });
    assert.equal(past.status, 400);
    assert.equal((await send(office, `/staff/appointments/${two.id}/move`, { start: one.start, mode: 'online' })).status, 400);
    assert.equal((await send(office, `/staff/appointments/${two.id}/move`, { start: nextStart() }, null)).body?.code, 'idempotency_key_required');
  });

  it('cancels with a reason from the list: the seat is cancelled, the family is told once, the time is free again', async () => {
    const f = await makeFamily(owner);
    const made = (await book(office, bodyFor(f, plain))).body as Json;
    assert.equal((await send(office, `/staff/appointments/${made.id}/cancel`, { reason: 'class_below_minimum' })).status, 400);
    assert.equal((await send(office, `/staff/appointments/${made.id}/cancel`, {})).status, 400);
    const r = await send(office, `/staff/appointments/${made.id}/cancel`, { reason: 'therapist_unavailable' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((r.body as Json).status, 'cancelled');
    assert.equal((r.body as Json).canChange, false);
    assert.equal((r.body as Json).seats[0].state, 'cancelled');
    const row = (await appointmentRow(owner, made.id))!;
    assert.equal(row.cancellation_reason, 'therapist_unavailable');
    assert.equal((await notices(owner, made.id)).appointment_cancelled, 1);
    // Closed: no second cancel, no move.
    assert.equal((await send(office, `/staff/appointments/${made.id}/cancel`, { reason: 'other' })).body?.code, 'appointment_closed');
    assert.equal((await send(office, `/staff/appointments/${made.id}/move`, { start: nextStart() })).body?.code, 'appointment_closed');
    // The time can be booked again.
    const g = await makeFamily(owner);
    assert.equal((await book(office, bodyFor(g, plain, { start: made.start }))).status, 201);
  });

  it('a therapist-role account moves and cancels a session in its own calendar', async () => {
    const f = await makeFamily(owner);
    await grantEligibility(owner, f, plain, therapist.id);
    const made = await book(own, bodyFor(f, plain));
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = (made.body as Json).id;
    assert.equal((await send(own, `/staff/appointments/${id}/move`, { start: nextStart() })).status, 200);
    const gone = await send(own, `/staff/appointments/${id}/cancel`, { reason: 'parent_request' });
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.equal((await seatRows(owner, id))[0]!.status, 'cancelled');
  });
});

describe('staff: an invite code for a family without an account (SKILL.md §3.20, §3.21)', () => {
  it('the office gets a code once; only its HMAC is stored; a new one voids the old; it lasts 72 hours', async () => {
    const f = await makeFamily(owner, { account: false });
    await owner.query('UPDATE lfh.guardian SET contact_email = $1 WHERE id = $2', [`invitee.${f.guardianId}@example.invalid`, f.guardianId]);
    const logFrom = server.logs.length;
    const r = await office.post(`/staff/guardians/${f.guardianId}/invite`);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const code = (r.body as Json).code as string;
    assert.match(code, /^[0-9A-HJKMNP-TV-Z]{10}$/);
    const hours = (Date.parse((r.body as Json).expiresAt) - Date.now()) / 3_600_000;
    assert.ok(hours > 71.9 && hours <= 72);
    const stored = await owner.query<{ code_hash: Buffer; voided_at: Date | null }>(
      'SELECT code_hash, voided_at FROM lfh.link_invite WHERE guardian_id = $1',
      [f.guardianId],
    );
    assert.equal(stored.rowCount, 1);
    assert.ok(stored.rows[0]!.code_hash.equals(inviteHash(code)));
    assert.ok(!server.logs.slice(logFrom).join('\n').includes(code), 'the code is in no log');
    const second = await office.post(`/staff/guardians/${f.guardianId}/invite`);
    assert.equal(second.status, 201);
    assert.notEqual((second.body as Json).code, code);
    const after = await owner.query('SELECT 1 FROM lfh.link_invite WHERE guardian_id = $1 AND voided_at IS NULL', [f.guardianId]);
    assert.equal(after.rowCount, 1);
  });

  it('ADR 0071: no code for a family with no email on record: its own answer, no email in it, nothing made', async () => {
    const f = await makeFamily(owner, { account: false });
    const r = await office.post(`/staff/guardians/${f.guardianId}/invite`);
    assert.equal(r.status, 409);
    assert.equal(r.body?.code, 'invite_needs_email');
    assert.equal((await owner.query('SELECT 1 FROM lfh.link_invite WHERE guardian_id = $1', [f.guardianId])).rowCount, 0);
    // A family with an account and no email on the contact record (the account has it) is the other answer.
    assert.equal((await office.post(`/staff/guardians/${(await makeFamily(owner)).guardianId}/invite`)).body?.code, 'invite_not_possible');
    await owner.query('UPDATE lfh.guardian SET contact_email = $1 WHERE id = $2', [`invitee.${f.guardianId}@example.invalid`, f.guardianId]);
    assert.equal((await office.post(`/staff/guardians/${f.guardianId}/invite`)).status, 201, 'with an email it works');
  });

  it('no code for a family that has an account, for an unknown family, or from a therapist-role account', async () => {
    const f = await makeFamily(owner);
    const has = await office.post(`/staff/guardians/${f.guardianId}/invite`);
    assert.equal(has.status, 409);
    assert.equal(has.body?.code, 'invite_not_possible');
    assert.deepEqual((await office.post(`/staff/guardians/${NIL}/invite`)).body, has.body);
    const g = await makeFamily(owner, { account: false });
    assert.equal((await own.post(`/staff/guardians/${g.guardianId}/invite`)).status, 403);
    assert.equal((await owner.query('SELECT 1 FROM lfh.link_invite WHERE guardian_id = $1', [g.guardianId])).rowCount, 0);
  });
});

describe('parent: booking the own child (PRD FR-23 to FR-27)', () => {
  let fam: Family;
  let parent: Browser;
  const portalBody = (type: MadeType, extra: Json = {}): Json => ({
    clientId: fam.clientId,
    bookingTypeId: type.id,
    mode: 'face_to_face',
    start: nextStart(),
    ...extra,
  });

  before(async () => {
    fam = await makeFamily(owner);
    parent = await signedIn(server, fam.parent!);
  });

  it('lists what the child may book now: approved services only, never a gated or clinic-only one', async () => {
    const r = await parent.get(`/portal/clients/${fam.clientId}/services`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const ids = (r.body as Json).services.map((s: Json) => s.bookingTypeId);
    for (const t of [plain, paid, first, onlineOnly]) {
      assert.ok(ids.includes(t.id), t.name);
    }
    for (const t of [gated, pair, unapproved]) {
      assert.ok(!ids.includes(t.id), t.name);
    }
    const byId = Object.fromEntries((r.body as Json).services.map((s: Json) => [s.bookingTypeId, s]));
    assert.deepEqual(byId[plain.id], {
      bookingTypeId: plain.id,
      name: plain.name,
      online: true,
      faceToFace: true,
      needsPayment: false,
      starts: 'pending',
      consentOnFile: false,
      // The rule values for the screen's words come from the database (design D4; the test type's values).
      lengthOnlineMinutes: 60,
      lengthFaceToFaceMinutes: 60,
      leadMinutes: 24 * 60,
      aheadMinutes: 28 * 24 * 60,
      noticeMinutes: 24 * 60,
      initialAssessment: false,
      rulesApproved: true,
    });
    assert.equal((r.body as Json).consent.version, 'test-v1');
  });

  it('offers times only inside the booking window, and none for a service the child may not book', async () => {
    const day = manilaDate(5);
    const q = (type: MadeType, from = day, to = day) =>
      `/portal/booking/slots?clientId=${fam.clientId}&bookingTypeId=${type.id}&mode=face_to_face&from=${from}&to=${to}`;
    const r = await parent.get(q(plain));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok((r.body as Json).slots.length >= 1);
    assert.deepEqual(Object.keys((r.body as Json).slots[0]).sort(), ['end', 'start'], 'times only');
    assert.deepEqual(((await parent.get(q(plain, manilaDate(0), manilaDate(0)))).body as Json).slots, [], 'inside the lead time');
    assert.deepEqual(((await parent.get(q(plain, manilaDate(40), manilaDate(41)))).body as Json).slots, [], 'beyond the window');
    assert.deepEqual(((await parent.get(q(gated))).body as Json).slots, []);
    assert.deepEqual(((await parent.get(q(unapproved))).body as Json).slots, []);
  });

  it('a booking starts pending (§5.16): the parent is creator and booker, the clinic is told once', async () => {
    const body = portalBody(plain);
    const r = await send(parent, '/portal/appointments', body);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const b = r.body as Json;
    const seat0 = (await seatRows(owner, b.id))[0]!;
    assert.deepEqual(b.seats, [
      { participantId: seat0.id, clientId: fam.clientId, firstName: fam.firstName, state: 'waiting_for_clinic', own: true, payment: null, emailed: ['booked'] },
    ]);
    assert.equal(b.status, 'pending');
    assert.equal(b.start, body.start);
    assert.deepEqual(Object.keys(b).sort(), [
      'aheadMinutes',
      'bookingTypeId',
      'canChange',
      'changeUntil',
      'end',
      'fromAacRequest',
      'id',
      'joinWindowMinutes',
      'lengthMinutes',
      'mode',
      'noticeMinutes',
      'seats',
      'service',
      'start',
      'status',
    ]);
    const row = (await appointmentRow(owner, b.id))!;
    assert.equal(row.created_by_user_id, fam.parent!.id);
    assert.ok([admin.therapistId, therapist.therapistId].includes(row.therapist_id));
    assert.ok(row.room_id);
    const seat = (await seatRows(owner, b.id))[0]!;
    assert.equal(seat.booked_by_user_id, fam.parent!.id);
    assert.equal(seat.guardian_id, fam.guardianId);
    const queued = await notices(owner, b.id);
    assert.equal(queued.booking_received, 1);
    assert.ok((queued.staff_new_request ?? 0) >= 1);
    assert.equal(queued.booking_confirmed, undefined);
  });

  it('online needs the consent agreed on the screen: its version, time and method are recorded (FR-26)', async () => {
    const none = await send(parent, '/portal/appointments', portalBody(plain, { mode: 'online' }));
    assert.equal(none.status, 409);
    assert.equal(none.body?.code, 'consent_required');
    const old = await send(parent, '/portal/appointments', portalBody(plain, { mode: 'online', consentVersion: 'test-v0' }));
    assert.deepEqual(old.body?.errors, [{ field: 'consentVersion', code: 'not_current' }]);
    const r = await send(parent, '/portal/appointments', portalBody(plain, { mode: 'online', consentVersion: 'test-v1' }));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const seat = (await seatRows(owner, (r.body as Json).id))[0]!;
    assert.equal(seat.consent_method, 'portal');
    assert.equal(seat.consent_version, 'test-v1');
    assert.equal(seat.consent_by, fam.parent!.id);
    assert.ok(Date.now() - seat.consented_at!.getTime() < 60_000);
  });

  it('refuses what the child may not book, a time that is not offered, and a taken time', async () => {
    assert.equal((await send(parent, '/portal/appointments', portalBody(gated))).body?.code, 'not_open_for_booking');
    assert.equal((await send(parent, '/portal/appointments', portalBody(unapproved))).body?.code, 'not_open_for_booking');
    assert.equal((await send(parent, '/portal/appointments', portalBody(onlineOnly))).body?.code, 'mode_not_allowed');
    const outside = await send(parent, '/portal/appointments', portalBody(plain, { start: at(manilaDate(6), '19:00') }));
    assert.equal(outside.status, 409);
    assert.equal(outside.body?.code, 'slot_taken');
    const soon = await send(parent, '/portal/appointments', portalBody(plain, { start: at(manilaDate(0), '23:00') }));
    assert.equal(soon.body?.code, 'slot_taken');
    const start = nextStart();
    const other = await makeFamily(owner);
    assert.equal((await book(office, bodyFor(other, first, { start }))).status, 201);
    assert.equal((await book(own, { ...bodyFor(await caseload(), plain), start })).status, 201);
    const taken = await send(parent, '/portal/appointments', portalBody(first, { start }));
    assert.equal(taken.status, 409, JSON.stringify(taken.body));
    assert.equal(taken.body?.code, 'slot_taken');
  });

  async function caseload(): Promise<Family> {
    const f = await makeFamily(owner);
    await grantEligibility(owner, f, plain, therapist.id);
    return f;
  }

  it('with the clinic setting off, a self-booked unpaid service starts confirmed; a paid one still waits (§5.16, §5.23)', async () => {
    await owner.query('UPDATE lfh.clinic_setting SET parent_bookings_start_pending = false');
    try {
      const services = (await parent.get(`/portal/clients/${fam.clientId}/services`)).body as Json;
      const starts = Object.fromEntries(services.services.map((s: Json) => [s.bookingTypeId, s.starts]));
      assert.equal(starts[plain.id], 'confirmed');
      assert.equal(starts[paid.id], 'pending');
      const r = await send(parent, '/portal/appointments', portalBody(plain));
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal((r.body as Json).status, 'confirmed');
      assert.equal((await notices(owner, (r.body as Json).id)).booking_confirmed, 1);
      const p = await send(parent, '/portal/appointments', portalBody(paid));
      assert.equal(p.status, 201, JSON.stringify(p.body));
      assert.equal((p.body as Json).seats[0].state, 'waiting_for_payment');
    } finally {
      await owner.query('UPDATE lfh.clinic_setting SET parent_bookings_start_pending = true');
    }
  });

  // SKILL.md §5.13, §15.6; DM 4.9. What a parent's seat starts as is decided by the participant_rules trigger.
  // TYPE_FOR_BOOKING and PORTAL_SERVICES hold an accepted copy of its test, to say it before the booking. This
  // fails if the copy and the trigger drift, either way: the trigger takes a parent's 'confirmed' seat exactly
  // when the API predicts 'confirmed', and the seat the API then books is stored as predicted.
  it('predicted status = stored status: for each kind of service and clinic setting, what the API says a seat starts as is what the database takes and stores', async () => {
    const kinds: [string, MadeType, boolean][] = [
      ['self-book, no payment', await makeType(owner), false],
      ['self-book, payment', await makeType(owner, { pay: true }), true],
      ['request, no payment', await makeType(owner, { mode: 'parent_request' }), false],
      ['request, payment', await makeType(owner, { mode: 'parent_request', pay: true }), true],
    ];
    await deliver(owner, admin.therapistId, kinds.map(([, t]) => t));
    for (const [, t] of kinds) {
      await giveConsent(owner, fam, t);
    }
    const app = loginPool('lfh_app');
    /**
     * A parent's own 'confirmed' seat, written straight to the database and rolled back: taken, or refused by the
     * participant_rules trigger (LF018) or, only for a service that needs payment, by the payment gate (LF031).
     */
    const databaseTakesConfirmed = async (type: MadeType, pays: boolean, start: string): Promise<boolean> => {
      const consent = await owner.query<{ id: string }>('SELECT id FROM lfh.telepractice_consent WHERE client_id = $1 AND booking_type_id = $2', [
        fam.clientId,
        type.id,
      ]);
      const c = await app.connect();
      try {
        await c.query('BEGIN');
        await c.query("SELECT set_config('app.user_id', $1, true), set_config('app.role', 'parent', true), set_config('app.request_id', 'test', true)", [
          fam.parent!.id,
        ]);
        const id = randomUUID();
        await c.query(SQL.APPOINTMENT_INSERT, [id, type.id, admin.therapistId, 'online', start, null]);
        try {
          await c.query(SQL.SEAT_INSERT, [id, fam.clientId, fam.guardianId, 'confirmed', consent.rows[0]!.id, [], null]);
          return true;
        } catch (error) {
          const code = (error as { code?: string }).code;
          assert.ok(code === 'LF018' || (pays && code === 'LF031'), `refused for another reason: ${code} ${String(error)}`);
          return false;
        }
      } finally {
        await c.query('ROLLBACK').catch(() => undefined);
        c.release();
      }
    };
    const seen = new Set<string>();
    try {
      for (const setting of [true, false]) {
        await owner.query('UPDATE lfh.clinic_setting SET parent_bookings_start_pending = $1', [setting]);
        const services = (await parent.get(`/portal/clients/${fam.clientId}/services`)).body as Json;
        const starts = Object.fromEntries(services.services.map((s: Json) => [s.bookingTypeId, s.starts]));
        for (const [kind, type, pays] of kinds) {
          const what = `${kind}, parent bookings start pending = ${setting}`;
          const predicted = starts[type.id] as string;
          assert.ok(predicted === 'pending' || predicted === 'confirmed', `${what}: ${predicted}`);
          const start = nextStart();
          assert.equal(await databaseTakesConfirmed(type, pays, start), predicted === 'confirmed', `${what}: the trigger and PORTAL_SERVICES disagree`);
          const r = await send(parent, '/portal/appointments', { clientId: fam.clientId, bookingTypeId: type.id, mode: 'online', start });
          assert.equal(r.status, 201, `${what}: ${JSON.stringify(r.body)}`);
          const seat = (await seatRows(owner, (r.body as Json).id))[0]!;
          assert.equal(seat.status, predicted, `${what}: TYPE_FOR_BOOKING stored another status than PORTAL_SERVICES said`);
          assert.equal((r.body as Json).seats[0].state === 'confirmed', predicted === 'confirmed', what);
          seen.add(predicted);
        }
      }
    } finally {
      await owner.query('UPDATE lfh.clinic_setting SET parent_bookings_start_pending = true');
      await app.end();
    }
    assert.deepEqual([...seen].sort(), ['confirmed', 'pending'], 'both answers were exercised');
  });

  it('moves the own session to another free time and cancels it, before the cancel window (§5.15)', async () => {
    const made = (await send(parent, '/portal/appointments', portalBody(plain))).body as Json;
    const to = nextStart();
    const moved = await send(parent, `/portal/appointments/${made.id}/move`, { start: to });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal((moved.body as Json).start, to);
    assert.equal((await appointmentRow(owner, made.id))!.revision, 2);
    const outside = await send(parent, `/portal/appointments/${made.id}/move`, { start: at(manilaDate(7), '20:00') });
    assert.equal(outside.status, 409);
    assert.ok(['outside_working_hours', 'slot_taken'].includes(String(outside.body?.code)));
    assert.equal((await appointmentRow(owner, made.id))!.revision, 2);
    const gone = await send(parent, `/portal/appointments/${made.id}/cancel`, {});
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.equal((gone.body as Json).status, 'cancelled');
    const row = (await appointmentRow(owner, made.id))!;
    assert.equal(row.cancellation_reason, 'parent_request');
    assert.equal((await send(parent, `/portal/appointments/${made.id}/cancel`, {})).body?.code, 'appointment_closed');
  });

  it('inside the cancel window the parent is asked to contact the clinic (LF006)', async () => {
    // Staff book it 11 to 12 hours ahead: in the future and inside the test type's 24-hour window at any time of day.
    const soon = hoursAhead(12);
    const made = await book(office, { clientId: fam.clientId, guardianId: fam.guardianId, bookingTypeId: plain.id, mode: 'face_to_face', start: soon });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = (made.body as Json).id;
    const cancel = await send(parent, `/portal/appointments/${id}/cancel`, {});
    assert.equal(cancel.status, 409);
    assert.equal(cancel.body?.code, 'too_late_to_change');
    const move = await send(parent, `/portal/appointments/${id}/move`, { start: nextStart() });
    assert.equal(move.body?.code, 'too_late_to_change');
    assert.equal((await appointmentRow(owner, id))!.status, 'confirmed');
  });
});
