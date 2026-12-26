import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CANCEL_BOX,
  MOVE_BOX,
  attemptKeys,
  bookedCase,
  bookedLine,
  byDay,
  changeState,
  childLabel,
  chipOf,
  dayTime,
  dayTimeYear,
  lastBookableDay,
  lengthText,
  modesOf,
  moreText,
  onlyMode,
  nextWindow,
  paidSomething,
  payState,
  periodText,
  rangeTo,
  refusalOf,
  removeAnswer,
  removeMoreText,
  removeState,
  sessionOver,
  settles,
  settlesChange,
  tickStands,
  whenLong,
} from '../src/lib/parent-booking.ts';

// The parent booking screens' words and small decisions (design/parent-booking/spec.md §4-§6;
// design/staff-proof-upload/spec.md PP-01 to PP-08b). Synthetic values only; every number here stands for a
// value the API sends, never one the web app keeps (SKILL.md §5.11).

const seat = (state, payment, own = true) => ({ state, payment, own });
const pay = (proofs, moreAllowed, latest = null, rejectReason = null) => ({ needed: true, proofs, moreAllowed, latest, rejectReason });

describe('words for times and periods (spec §6)', () => {
  it('says periods as the emails do', () => {
    assert.equal(periodText(60), '1 hour');
    assert.equal(periodText(24 * 60), '24 hours');
    assert.equal(periodText(72 * 60), '3 days');
    assert.equal(periodText(90), '90 minutes');
    assert.equal(periodText(45), '45 minutes');
  });
  it('says a time range in Philippine time (the API sends +08:00 instants), with AM/PM once unless it crosses noon', () => {
    assert.equal(rangeTo('2027-01-18T10:00:00+08:00', '2027-01-18T11:00:00+08:00'), '10:00 to 11:00 AM');
    assert.equal(rangeTo('2027-01-18T11:30:00+08:00', '2027-01-18T12:30:00+08:00'), '11:30 AM to 12:30 PM');
    assert.equal(whenLong('2027-01-18T10:00:00+08:00', '2027-01-18T11:00:00+08:00'), 'Mon 18 Jan 2027, 10:00 to 11:00 AM');
    assert.equal(dayTime('2027-01-18T09:00:00+08:00'), 'Mon 18 Jan, 9:00 AM');
    assert.equal(dayTimeYear('2027-01-17T10:00:00+08:00'), 'Sun 17 Jan 2027, 10:00 AM');
  });
  it('labels a child with the last initial only when there is one', () => {
    assert.equal(childLabel({ firstName: 'Tala', initial: 'R' }), 'Tala R.');
    assert.equal(childLabel({ firstName: 'Tala', initial: null }), 'Tala');
  });
  it('says the length per mode from the API', () => {
    const same = { lengthOnlineMinutes: 60, lengthFaceToFaceMinutes: 60 };
    const differ = { lengthOnlineMinutes: 60, lengthFaceToFaceMinutes: 45 };
    assert.equal(lengthText(same, null), '1 hour');
    assert.equal(lengthText(differ, null), '1 hour online, 45 minutes face-to-face');
    assert.equal(lengthText(differ, 'face_to_face'), '45 minutes');
    assert.equal(lengthText({ lengthOnlineMinutes: null, lengthFaceToFaceMinutes: null }, null), '');
  });
  it('lists the modes the service offers, online first', () => {
    assert.deepEqual(modesOf({ online: true, faceToFace: true }), ['online', 'face_to_face']);
    assert.deepEqual(modesOf({ online: false, faceToFace: true }), ['face_to_face']);
  });
  it('sets the mode itself only for a service that has one; never when online is closed and one of two is left', () => {
    assert.equal(onlyMode({ online: true, faceToFace: false }, true), 'online');
    assert.equal(onlyMode({ online: true, faceToFace: false }, false), null);
    assert.equal(onlyMode({ online: false, faceToFace: true }, false), 'face_to_face');
    assert.equal(onlyMode({ online: true, faceToFace: true }, true), null);
    assert.equal(onlyMode({ online: true, faceToFace: true }, false), null);
  });
  it('S3 line names the place without a fee', () => {
    const line = bookedLine('Tala', { service: 'Speech Therapy', start: '2027-01-18T10:00:00+08:00', end: '2027-01-18T11:00:00+08:00', mode: 'face_to_face' });
    assert.equal(line, 'Tala’s Speech Therapy, Mon 18 Jan 2027, 10:00 to 11:00 AM, at our Binondo clinic.');
    assert.doesNotMatch(line, /₱|PHP|\d+\.\d{2}/);
  });
});

describe('free times a week at a time (D1)', () => {
  it('groups slots by clinic day', () => {
    const days = byDay([
      { start: '2027-01-18T09:00:00+08:00', end: '2027-01-18T10:00:00+08:00' },
      { start: '2027-01-18T13:00:00+08:00', end: '2027-01-18T14:00:00+08:00' },
      { start: '2027-01-19T01:00:00+08:00', end: '2027-01-19T02:00:00+08:00' }, // 1 AM on the 19th, clinic time
    ]);
    assert.deepEqual(
      days.map((d) => [d.day, d.slots.length]),
      [
        ['2027-01-18', 2],
        ['2027-01-19', 1],
      ],
    );
  });
  it('the last day comes from the window the API sends', () => {
    assert.equal(lastBookableDay('2027-01-01', 60 * 24 * 60), '2027-03-02');
    assert.equal(lastBookableDay('2027-01-01', 36 * 60), '2027-01-02');
  });
  it('asks a week at a time and never past the last day', () => {
    assert.deepEqual(nextWindow('2027-01-01', '2027-03-02'), { from: '2027-01-01', to: '2027-01-07' });
    assert.deepEqual(nextWindow('2027-02-28', '2027-03-02'), { from: '2027-02-28', to: '2027-03-02' });
    assert.equal(nextWindow('2027-03-03', '2027-03-02'), null);
  });
});

describe('refusals and the Idempotency-Key (spec §4)', () => {
  it('maps the API codes to the screen states', () => {
    assert.equal(refusalOf(409, 'slot_taken'), 'taken');
    assert.equal(refusalOf(409, 'child_already_booked'), 'child');
    assert.equal(refusalOf(409, 'request_in_progress'), 'in_progress');
    assert.equal(refusalOf(422, 'idempotency_key_reused'), 'reused');
    assert.equal(refusalOf(409, 'consent_required'), 'consent');
    assert.equal(refusalOf(409, 'online_closed'), 'online_closed');
    assert.equal(refusalOf(409, 'too_late_to_change'), 'too_late');
    assert.equal(refusalOf(409, 'outside_booking_window'), 'not_open');
    assert.equal(refusalOf(404, undefined), 'not_found');
    assert.equal(refusalOf(500, undefined), 'failed');
    assert.equal(refusalOf(0, undefined), 'failed');
  });
  it('keeps one key per attempt: same answers retry with the same key', () => {
    let n = 0;
    const keys = attemptKeys(() => `k${++n}`);
    const first = keys.keyFor('a');
    assert.equal(keys.keyFor('a'), first, 'a retry after a dropped connection reuses the key');
    assert.notEqual(keys.keyFor('b'), first, 'a changed answer is a new attempt');
    const second = keys.keyFor('b');
    keys.settle();
    assert.notEqual(keys.keyFor('b'), second, 'after a definite answer the next press is new');
  });
  it('only definite answers settle the key; a dropped connection or a running request does not', () => {
    for (const r of ['ok', 'taken', 'child', 'too_late', 'not_open', 'not_found', 'consent', 'online_closed']) assert.equal(settles(r), true, r);
    for (const r of ['failed', 'in_progress', 'reused']) assert.equal(settles(r), false, r);
  });
  it('on Move and Cancel a 422 also drops the key, so the next press is not the same 422 again (§11.5)', () => {
    for (const r of ['failed', 'in_progress']) assert.equal(settlesChange(r), false, `${r} keeps the key: a retry must not change twice`);
    for (const r of ['ok', 'taken', 'child', 'too_late', 'not_open', 'not_found', 'consent', 'online_closed', 'reused']) assert.equal(settlesChange(r), true, r);
  });
  it('Move and Cancel have a box for every refusal; a definite no is never the “couldn’t tell” box', () => {
    const all = ['taken', 'child', 'in_progress', 'reused', 'consent', 'online_closed', 'too_late', 'not_open', 'not_found', 'failed'];
    assert.deepEqual(Object.keys(MOVE_BOX).sort(), [...all].sort());
    assert.deepEqual(Object.keys(CANCEL_BOX).sort(), [...all].sort());
    for (const r of ['consent', 'online_closed', 'not_open']) {
      assert.equal(MOVE_BOX[r], 'refused', `move ${r} (PB-32)`);
      assert.equal(CANCEL_BOX[r], 'refused', `cancel ${r} (PB-41)`);
    }
    for (const box of [MOVE_BOX, CANCEL_BOX]) {
      assert.equal(box.reused, 'unsure', 'only a 422 is "couldn’t tell if this was saved" (PB-33, PB-42)');
      assert.equal(box.not_found, 'missing', 'a 404 has its own box (PB-37, PB-45)');
    }
  });
  it('a consent tick stands only for the same child, service and text version', () => {
    const tick = { clientId: 'c1', bookingTypeId: 't1', version: 'v1' };
    assert.equal(tickStands(tick, { ...tick }), true);
    assert.equal(tickStands(tick, { ...tick, version: 'v2' }), false, 'a new text must be read and ticked again');
    assert.equal(tickStands(tick, { ...tick, version: null }), false);
    assert.equal(tickStands(tick, { ...tick, clientId: 'c2' }), false);
    assert.equal(tickStands(tick, { ...tick, bookingTypeId: 't2' }), false);
    assert.equal(tickStands(null, { ...tick }), false);
  });
  it('a session that is over or cancelled is told apart from one past the cut-off (PB-34, PB-35)', () => {
    const now = Date.parse('2027-01-18T10:30:00+08:00');
    const a = { status: 'confirmed', end: '2027-01-18T11:00:00+08:00' };
    assert.equal(sessionOver(a, { state: 'confirmed' }, now), false, 'running: PB-35');
    assert.equal(sessionOver({ ...a, end: '2027-01-18T10:00:00+08:00' }, { state: 'confirmed' }, now), true);
    assert.equal(sessionOver({ ...a, status: 'cancelled' }, { state: 'confirmed' }, now), true);
    assert.equal(sessionOver({ ...a, status: 'completed' }, { state: 'confirmed' }, now), true);
    assert.equal(sessionOver(a, { state: 'cancelled' }, now), true);
  });
});

describe('what S4, S5 and S6 say about a change (PB-34 to PB-36)', () => {
  const a = { status: 'scheduled', end: '2027-01-18T11:00:00+08:00', canChange: false, changeUntil: '2027-01-17T10:00:00+08:00' };
  const at = (t) => Date.parse(t);
  const s = { state: 'confirmed' };
  it('canChange decides; the time only picks the words', () => {
    assert.equal(changeState({ ...a, canChange: true }, s, at('2027-01-16T10:00:00+08:00')), 'open');
    assert.equal(changeState({ ...a, canChange: true }, s, at('2027-01-17T10:05:00+08:00')), 'open', 'a phone clock that runs ahead never closes it');
  });
  it('no, before the cut-off: not here (PB-36), up to and including the cut-off itself, as in the API', () => {
    assert.equal(changeState(a, s, at('2027-01-10T10:00:00+08:00')), 'not_here');
    assert.equal(changeState(a, s, at('2027-01-17T10:00:00+08:00')), 'not_here');
  });
  it('no, past the cut-off, also while it runs: too late (PB-35)', () => {
    assert.equal(changeState(a, s, at('2027-01-17T10:00:01+08:00')), 'too_late');
    assert.equal(changeState(a, s, at('2027-01-18T10:30:00+08:00')), 'too_late');
  });
  it('over or cancelled comes first (PB-34)', () => {
    assert.equal(changeState(a, s, at('2027-01-18T11:00:01+08:00')), 'over');
    assert.equal(changeState({ ...a, status: 'cancelled' }, s, at('2027-01-10T10:00:00+08:00')), 'over');
    assert.equal(changeState(a, { state: 'cancelled' }, at('2027-01-10T10:00:00+08:00')), 'over');
  });
});

describe('seat state and payment (D6, PP-01 to PP-08b, ADR 0047)', () => {
  it('S3 case from the seat state', () => {
    assert.equal(bookedCase({ state: 'waiting_for_payment' }), 'payment');
    assert.equal(bookedCase({ state: 'waiting_for_clinic' }), 'clinic');
    assert.equal(bookedCase({ state: 'confirmed' }), 'confirmed');
    assert.equal(chipOf('cancelled'), 'cancelled');
  });
  it('no payment block, or not the own seat: nothing to show', () => {
    assert.equal(payState(seat('waiting_for_payment', null)), 'none');
    assert.equal(payState(seat('waiting_for_payment', pay(0, 3), false)), 'none');
    assert.equal(payState(seat('cancelled', pay(1, 2, { from: 'portal', status: 'submitted' }))), 'none');
  });
  it('no screenshot yet: the upload form', () => {
    assert.equal(payState(seat('waiting_for_payment', pay(0, 3))), 'upload');
  });
  it('a staff-added screenshot waiting: PP-01 checking, no upload form', () => {
    assert.equal(payState(seat('waiting_for_payment', pay(1, 2, { from: 'staff', status: 'submitted' }))), 'checking_clinic');
  });
  it('a staff-added screenshot rejected: back to the upload form, no reason (PP-07)', () => {
    assert.equal(payState(seat('waiting_for_payment', pay(1, 2, { from: 'staff', status: 'rejected' }))), 'rejected_clinic');
  });
  it('a portal upload after a staff one: the newest decides (portal waiting)', () => {
    assert.equal(payState(seat('waiting_for_payment', pay(2, 1, { from: 'portal', status: 'submitted' }))), 'checking_own');
  });
  it('a rejected portal upload shows its reason; the newest staff one after it hides it', () => {
    assert.equal(payState(seat('waiting_for_payment', pay(2, 1, { from: 'portal', status: 'rejected' }, 'amount_mismatch'))), 'rejected_own');
    assert.equal(payState(seat('waiting_for_payment', pay(3, 0, { from: 'staff', status: 'rejected' }))), 'limit');
  });
  it('three screenshots whoever added them: the limit (PP-08b)', () => {
    assert.equal(payState(seat('waiting_for_payment', pay(3, 0, { from: 'portal', status: 'rejected' }, 'amount_mismatch'))), 'limit');
  });
  it('approved: who checked it decides the PP-06 line', () => {
    assert.equal(payState(seat('confirmed', pay(1, 2, { from: 'staff', status: 'approved' }))), 'approved_clinic');
    assert.equal(payState(seat('confirmed', pay(1, 2, { from: 'portal', status: 'approved' }))), 'approved_own');
  });
  it('PP-08 count words, neutral about who sent the earlier ones', () => {
    assert.equal(moreText(1), 'You can send 1 more screenshot for this booking.');
    assert.equal(moreText(2), 'You can send 2 more screenshots for this booking.');
    assert.doesNotMatch(moreText(2), /you sent|you have sent|you used/i);
  });
  it('S6 "Already paid?" only when a screenshot waits or was approved', () => {
    assert.equal(paidSomething({ payment: pay(1, 2, { from: 'staff', status: 'submitted' }) }), true);
    assert.equal(paidSomething({ payment: pay(1, 2, { from: 'portal', status: 'rejected' }) }), false);
    assert.equal(paidSomething({ payment: null }), false);
  });
});

// A parent removes their own waiting screenshot (design/parent-booking/withdraw-proof.md §4.5, §4.6; ADR 0057).
describe('remove your payment screenshot', () => {
  const R = (state, latest, more = 2) => removeState(seat(state, pay(1, more, latest)), false);
  it('only the parent’s own waiting screenshot gets the confirm page', () => {
    assert.equal(R('waiting_for_payment', { from: 'portal', status: 'submitted' }), 'confirm');
    assert.equal(R('waiting_for_payment', { from: 'portal', status: 'submitted' }, 0), 'confirm');
  });
  it('every other newest screenshot gets its own box, and nothing to press (PP-72 to PP-76)', () => {
    assert.equal(R('confirmed', { from: 'portal', status: 'approved' }), 'approved');
    assert.equal(R('waiting_for_payment', { from: 'portal', status: 'rejected' }), 'rejected');
    assert.equal(R('waiting_for_payment', { from: 'portal', status: 'withdrawn' }), 'removed');
    assert.equal(R('waiting_for_payment', { from: 'staff', status: 'submitted' }), 'clinic');
    assert.equal(R('waiting_for_payment', null), 'none');
    assert.equal(removeState(seat('waiting_for_payment', null), false), 'none');
    assert.equal(R('cancelled', { from: 'portal', status: 'submitted' }), 'none');
  });
  it('a session that is over or cancelled, or a seat that is not the parent’s own: nothing to remove', () => {
    const own = seat('waiting_for_payment', pay(1, 2, { from: 'portal', status: 'submitted' }));
    assert.equal(removeState(own, true), 'none');
    assert.equal(removeState({ ...own, own: false }, false), 'none');
  });
  it('what the API said (PP-77 to PP-79): a definite "no" reads the appointment again, never "couldn’t tell"', () => {
    assert.equal(removeAnswer(200, undefined), 'ok');
    assert.equal(removeAnswer(409, 'proof_not_waiting'), 'changed');
    assert.equal(removeAnswer(403, 'forbidden'), 'changed');
    assert.equal(removeAnswer(422, 'idempotency_key_reused'), 'changed');
    assert.equal(removeAnswer(404, 'not_found'), 'missing');
    assert.equal(removeAnswer(409, 'request_in_progress'), 'working');
    assert.equal(removeAnswer(429, 'too_many_requests'), 'wait');
    for (const status of [0, 408, 500, 502, 503, 504]) assert.equal(removeAnswer(status, undefined), 'unsure', String(status));
    assert.equal(removeAnswer(503, 'try_again'), 'unsure');
  });
  it('PP-64: how many more can be sent after this one', () => {
    assert.equal(removeMoreText(2), 'A booking can take 3 screenshots. After you remove this one, you can send 2 more.');
  });
});
