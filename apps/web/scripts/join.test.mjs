import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_TAP,
  SAY,
  afterRefusal,
  answerOf,
  childOf,
  clinicInstant,
  fingerprint,
  joinLine,
  joinOpen,
  joinSeat,
  joinSession,
  joinState,
  keepWaiting,
  nextChange,
  openNow,
  opensAt,
  seatUntilEnd,
  zoneView,
} from '../src/lib/join.ts';
import { changeState, sessionOver } from '../src/lib/parent-booking.ts';

// "Join on Zoom": every row of design/join-session/spec.md §4 and §5, with a fake clock (PRD FR-32; SKILL.md §7.4).
// Case numbers: CLAUDE.md "API permission test suite". The API decides; these are what the screen shows.

const at = (clock, day = '2027-01-18') => Date.parse(`${day}T${clock}+08:00`);
const base = {
  id: 'a1',
  mode: 'online',
  status: 'confirmed',
  seat: 'confirmed',
  start: '2027-01-18T15:00:00+08:00',
  end: '2027-01-18T16:00:00+08:00',
  joinWindowMinutes: 15,
};
const s = (o = {}) => ({ ...base, ...o });
const first = { page: 'first' };
const page = { page: 'appointment' };
const both = (session, now, expected, ctx = {}) => {
  for (const p of [first, page]) assert.equal(joinState(session, now, { ...p, ...ctx }), expected, `${p.page} page`);
};
const tap = (phase, session = base, o = {}) => ({ phase, here: false, about: fingerprint(session), at: at('14:50:00'), n: 1, ...o });
const lineId = (session, now, ctx = first) => {
  const state = joinState(session, now, ctx);
  return state === 'none' ? null : joinLine(state, session, now).id;
};

describe('which state shows (spec §4)', () => {
  it('row 1: a cancelled appointment or seat has no zone, also in the window and after the end', () => {
    for (const now of [at('10:00:00'), at('15:10:00'), at('17:00:00')]) {
      both(s({ status: 'cancelled' }), now, 'none');
      both(s({ seat: 'cancelled' }), now, 'none');
    }
  });
  it('row 2: face-to-face has no zone at any time', () => {
    for (const now of [at('10:00:00'), at('15:10:00'), at('17:00:00')]) both(s({ mode: 'face_to_face', joinWindowMinutes: null }), now, 'none');
  });
  it('row 3: ended, was confirmed: JZ-14; on the appointment page only on the day it ended', () => {
    both(base, at('16:00:00'), 'ended');
    both(s({ status: 'completed', seat: 'attended' }), at('15:30:00'), 'ended');
    both(s({ status: 'completed', seat: 'no_show' }), at('23:59:59'), 'ended');
    assert.equal(joinState(base, at('00:00:00', '2027-01-19'), page), 'none');
    assert.equal(joinState(base, at('00:00:00', '2027-01-19'), first), 'ended', 'the first page: until the list is read again');
  });
  it('row 3: ended, never confirmed: no zone', () => {
    both(s({ status: 'pending', seat: 'waiting_for_payment' }), at('16:00:00'), 'none');
    both(s({ seat: 'waiting_for_payment' }), at('16:00:00'), 'none');
    both(s({ status: 'pending' }), at('16:00:00'), 'none');
  });
  it('row 4: the seat or the appointment is not confirmed: JZ-03, also inside the window; not twice with "What happens next"', () => {
    for (const now of [at('10:00:00'), at('15:10:00')]) {
      both(s({ status: 'pending', seat: 'waiting_for_payment' }), now, 'after_confirm');
      both(s({ status: 'pending', seat: 'waiting_for_clinic' }), now, 'after_confirm');
      both(s({ seat: 'waiting_for_payment' }), now, 'after_confirm');
      both(s({ status: 'pending' }), now, 'after_confirm');
      assert.equal(joinState(s({ seat: 'waiting_for_payment' }), now, { ...page, nextStepsShown: true }), 'none');
    }
  });
  it('row 5: before the window: JZ-01 on the day it opens, JZ-02 before that day, changing at midnight in the Philippines', () => {
    both(base, at('14:44:59'), 'before');
    assert.equal(lineId(base, at('14:44:59')), 'JZ-01');
    assert.equal(lineId(base, at('00:00:00')), 'JZ-01');
    assert.equal(lineId(base, at('23:59:59', '2027-01-17')), 'JZ-02');
  });
  it('row 5: a window that opens on the day before the session is told with that day', () => {
    const late = s({ start: '2027-01-21T00:05:00+08:00', end: '2027-01-21T01:05:00+08:00' });
    assert.equal(joinLine('before', late, at('12:00:00')).strong, 'You can join from 11:50 PM on Wed 20 Jan.');
    assert.equal(joinLine('before', late, at('12:00:00', '2027-01-20')).strong, 'You can join from 11:50 PM.');
  });
  it('rows 7 and 9: open from the opening (included), started at the start, until the end (not included)', () => {
    both(base, at('14:45:00'), 'open');
    both(base, at('14:59:59'), 'open');
    both(base, at('15:00:00'), 'started');
    both(base, at('15:59:59'), 'started');
    assert.deepEqual([at('14:44:59'), at('14:45:00'), at('15:59:59'), at('16:00:00')].map((n) => joinOpen(base, n)), [false, true, true, false]);
  });
  it('row 8: first page only: an earlier session also shows Join: JZ-06 until it starts', () => {
    const ctx = { ...first, earlierOpen: true };
    assert.equal(joinState(base, at('14:50:00'), ctx), 'also');
    assert.equal(joinState(base, at('15:00:00'), ctx), 'started');
    assert.equal(joinState(base, at('14:50:00'), { ...page, earlierOpen: true }), 'open');
  });
  it('the minutes are the API’s (§5.11): another window moves the opening and the words', () => {
    const wide = s({ joinWindowMinutes: 40 });
    assert.equal(opensAt(wide), at('14:20:00'));
    assert.equal(joinState(wide, at('14:20:00'), first), 'open');
    assert.equal(joinLine('before', wide, at('09:00:00')).strong, 'You can join from 2:20 PM.');
    assert.equal(joinState(s({ joinWindowMinutes: 0 }), at('14:59:59'), first), 'before');
  });
  it('recorded while it runs, either way: the same as a confirmed seat until the end (ADR 0053 Decision 9)', () => {
    for (const seat of ['attended', 'no_show']) {
      const recorded = s({ seat });
      both(recorded, at('15:30:00'), 'started');
      assert.ok(joinOpen(recorded, at('15:59:59')));
      assert.ok(!joinOpen(recorded, at('16:00:00')));
      both(recorded, at('16:00:00'), 'ended');
      assert.equal(joinSeat([{ state: 'waiting_for_payment' }, { state: seat }]).state, seat);
      assert.deepEqual(seatUntilEnd({ state: seat, own: true }), { state: 'confirmed', own: true });
      assert.equal(fingerprint(recorded), fingerprint(base), 'a record alone is no "this session changed"');
    }
    for (const state of ['waiting_for_payment', 'waiting_for_clinic', 'cancelled']) {
      assert.deepEqual(seatUntilEnd({ state }), { state });
      assert.ok(!joinOpen(s({ seat: state }), at('15:30:00')), state);
    }
  });
});

describe('the words (spec §3)', () => {
  const text = (state, session = base, now = at('14:50:00')) => {
    const l = joinLine(state, session, now);
    return [l.id, [l.strong, l.text].filter(Boolean).join(' ')];
  };
  it('JZ-01 to JZ-06 and JZ-14', () => {
    assert.deepEqual(text('before', base, at('09:00:00')), ['JZ-01', 'You can join from 2:45 PM. The button shows here by itself.']);
    assert.deepEqual(text('before', base, at('09:00:00', '2027-01-15')), ['JZ-02', 'You can join from 2:45 PM on Mon 18 Jan. The button shows here by itself.']);
    assert.deepEqual(text('after_confirm'), ['JZ-03', 'After the clinic confirms this booking, you’ll see here when you can join on Zoom.']);
    assert.deepEqual(text('open'), ['JZ-04', 'You can join until 4:00 PM. The therapist lets you in from Zoom’s waiting room.']);
    assert.deepEqual(text('started'), ['JZ-05', 'Started at 3:00 PM. You can still join until 4:00 PM. The therapist lets you in from Zoom’s waiting room.']);
    assert.deepEqual(text('also'), ['JZ-06', 'Starts at 3:00 PM. You can join now and wait in Zoom.']);
    assert.deepEqual(text('ended'), ['JZ-14', 'This session has ended. Couldn’t get in? Message us and we’ll help.']);
  });
  it('JZ-40 and JZ-43 name the child, or say "your child"', () => {
    assert.equal(SAY.open(childOf('Mika')), 'You can join Mika’s session now.');
    assert.equal(SAY.open(childOf(null)), 'You can join your child’s session now.');
    assert.equal(SAY.ended(childOf('Mika')), 'Mika’s session has ended.');
    assert.equal(SAY.ended(childOf(null)), 'Your child’s session has ended.');
  });
  it('times are Philippine time, whatever the phone’s zone', () => assert.equal(clinicInstant(Date.UTC(2027, 0, 17, 16, 0)), '2027-01-18T00:00:00+08:00'));
});

describe('what a tap’s answer means (spec §5)', () => {
  it('a link, refused (404 and 403), signed out, and everything else', () => {
    assert.equal(answerOf(200, true), 'link');
    assert.equal(answerOf(404, false), 'refused');
    assert.equal(answerOf(403, false), 'refused');
    assert.equal(answerOf(401, false), 'signed_out');
    for (const status of [500, 502, 429, 400, null]) assert.equal(answerOf(status, false), 'failed', String(status));
    assert.equal(answerOf(200, false), 'failed', 'a 200 with no link');
  });
  const about = fingerprint(base);
  const read = (session) => ({ kind: 'read', session });
  const now = at('15:10:00');
  it('after a refusal: unchanged or not readable → JZ-10', () => {
    for (const p of ['first', 'appointment']) {
      assert.equal(afterRefusal(about, read(base), now, p), 'refused');
      assert.equal(afterRefusal(about, { kind: 'unread' }, now, p), 'refused');
    }
  });
  it('after a refusal: another time, mode, status or seat → JZ-12', () => {
    for (const o of [
      { start: '2027-01-18T17:00:00+08:00', end: '2027-01-18T18:00:00+08:00' },
      { mode: 'face_to_face', joinWindowMinutes: null },
      { status: 'cancelled', seat: 'cancelled' },
      { seat: 'waiting_for_clinic' },
    ]) {
      assert.equal(afterRefusal(about, read(s(o)), now, 'appointment'), 'changed', JSON.stringify(o));
    }
  });
  it('after a refusal: only the clinic’s window changed → never JZ-12, still open or not', () => {
    for (const p of ['first', 'appointment']) {
      for (const joinWindowMinutes of [5, 40]) assert.equal(afterRefusal(about, read(s({ joinWindowMinutes })), at('14:50:00'), p), 'refused', `${p}, ${joinWindowMinutes}`);
    }
  });
  it('after a refusal: ended → JZ-14; not in the list → JZ-13; not found on the appointment page → PB-20', () => {
    assert.equal(afterRefusal(about, read(base), at('16:00:00'), 'appointment'), 'ended');
    assert.equal(afterRefusal(about, read(null), now, 'first'), 'gone');
    assert.equal(afterRefusal(about, read(null), now, 'appointment'), 'missing');
  });
});

describe('what the zone shows with a tap (spec §4 row 6, §5)', () => {
  const now = at('15:10:00');
  const view = (t, session = base, n = now) => zoneView(session, n, t, page);
  const brief = (v) => v && [v.message, v.button, v.line?.id ?? null];
  it('no tap: the button and its line', () => assert.deepEqual(brief(view(NO_TAP)), [null, 'join', 'JZ-05']));
  it('waiting: "Opening Zoom…" and JZ-07, also when the session ends or changes meanwhile (§6)', () => {
    for (const phase of ['opening', 'leaving']) {
      assert.deepEqual(brief(view(tap(phase))), [null, 'opening', 'JZ-07']);
      assert.deepEqual(brief(view(tap(phase), base, at('16:00:01'))), [null, 'opening', 'JZ-07']);
      assert.deepEqual(brief(view(tap(phase), s({ status: 'cancelled' }))), [null, 'opening', 'JZ-07']);
    }
  });
  it('opened JZ-08, blocked JZ-09, refused JZ-10, failed JZ-11', () => {
    assert.deepEqual(brief(view(tap('opened'))), ['opened', 'join', null]);
    assert.deepEqual(brief(view(tap('blocked', base, { here: true }))), ['blocked', 'here', null]);
    assert.deepEqual(brief(view(tap('refused'))), ['refused', null, null]);
    assert.deepEqual(brief(view(tap('failed'))), ['failed', 'join', null]);
  });
  it('after one block the button stays "Open Zoom here"', () => {
    for (const phase of ['failed', 'opened', 'idle']) assert.equal(view(tap(phase, base, { here: true })).button, 'here', phase);
  });
  it('JZ-12 sits above the state that is now true, also when that state has no zone', () => {
    const moved = s({ start: '2027-01-18T17:00:00+08:00', end: '2027-01-18T18:00:00+08:00' });
    assert.deepEqual(brief(view(tap('changed', moved), moved)), ['changed', null, 'JZ-01']);
    const off = s({ status: 'cancelled', seat: 'cancelled' });
    assert.deepEqual(brief(view(tap('changed', off), off)), ['changed', null, null]);
  });
  it('a result stays past the start, and goes when the session ends or its details change', () => {
    const before = at('14:50:00');
    for (const phase of ['opened', 'blocked', 'refused', 'failed']) {
      assert.equal(view(tap(phase), base, before).message, phase);
      assert.equal(view(tap(phase), base, at('15:00:00')).message, phase, `${phase} past the start`);
      assert.deepEqual(brief(view(tap(phase), base, at('16:00:00'))), [null, null, 'JZ-14']);
      const later = s({ end: '2027-01-18T16:30:00+08:00' });
      assert.deepEqual(brief(view(tap(phase), later)), [null, 'join', 'JZ-05'], `${phase} after a change`);
    }
  });
  it('refused, only the window changed, still open: JZ-10 stays, on both pages', () => {
    for (const p of [first, page]) {
      for (const joinWindowMinutes of [12, 40]) {
        assert.deepEqual(brief(zoneView(s({ joinWindowMinutes }), at('14:50:00'), tap('refused'), p)), ['refused', null, null], `${p.page}, ${joinWindowMinutes}`);
      }
    }
  });
  it('refused, only the window changed, not open yet: the JZ-01 line alone, then a fresh button when it opens', () => {
    const narrow = s({ joinWindowMinutes: 5 });
    for (const p of [first, page]) {
      for (const phase of ['refused', 'failed', 'blocked', 'opened']) {
        const shows = (clock) => zoneView(narrow, at(clock), tap(phase), p);
        assert.deepEqual(brief(shows('14:50:00')), [null, null, 'JZ-01'], `${p.page}, ${phase}`);
        assert.equal(shows('14:50:00').line.strong, 'You can join from 2:55 PM.');
        assert.deepEqual(brief(shows('14:55:00')), [null, 'join', 'JZ-04'], `${p.page}, ${phase}: the old result does not come back`);
      }
    }
  });
  it('JZ-12 stays when the changed session’s window opens', () => {
    const moved = s({ start: '2027-01-18T17:00:00+08:00', end: '2027-01-18T18:00:00+08:00' });
    assert.deepEqual(brief(view(tap('changed', moved), moved, at('16:45:00'))), ['changed', 'join', 'JZ-04']);
  });
  it('a refused tap on a session that ended shows JZ-14 alone', () => assert.deepEqual(brief(view(tap('ended'), base, at('16:00:00'))), [null, null, 'JZ-14']));
});

describe('time passing and two sessions (spec §6, §7)', () => {
  const mika = base;
  const paolo = s({ id: 'a2', start: '2027-01-18T16:00:00+08:00', end: '2027-01-18T17:00:00+08:00' });
  it('the next change: opening, start, end, midnight', () => {
    assert.equal(nextChange([base], at('09:00:00')), at('14:45:00'));
    assert.equal(nextChange([base], at('14:45:00')), at('15:00:00'));
    assert.equal(nextChange([base], at('15:00:00')), at('16:00:00'));
    assert.equal(nextChange([base], at('16:00:00')), at('00:00:00', '2027-01-19'));
    assert.equal(nextChange([], at('07:00:00')), at('00:00:00', '2027-01-19'));
    assert.equal(nextChange([mika, paolo], at('15:10:00')), at('15:45:00'));
  });
  it('two children back to back: the first is the solid one, then the second alone', () => {
    const list = [mika, paolo];
    assert.deepEqual(openNow(list, at('15:44:59')), ['a1']);
    assert.deepEqual(openNow(list, at('15:45:00')), ['a1', 'a2']);
    assert.deepEqual(openNow(list, at('16:00:00')), ['a2']);
    assert.deepEqual(openNow([s({ seat: 'waiting_for_payment' }), paolo], at('15:45:00')), ['a2']);
  });
  it('a card whose tap waits is neither changed nor removed by a list read again', () => {
    const fresh = [{ ...paolo, status: 'cancelled' }];
    assert.deepEqual(keepWaiting([mika, paolo], fresh, new Set(['a1'])), [mika, fresh[0]]);
    assert.deepEqual(keepWaiting([mika, paolo], fresh, new Set()), fresh);
    assert.deepEqual(keepWaiting([mika, paolo], fresh, new Set(['a2'])), [paolo]);
  });
  it('the session and its seat, from the API’s answer', () => {
    const a = { id: 'a1', mode: 'online', status: 'confirmed', start: base.start, end: base.end, joinWindowMinutes: 15, seats: [{ state: 'waiting_for_clinic' }, { state: 'confirmed' }] };
    assert.deepEqual(joinSession(a, joinSeat(a.seats)), base);
    assert.equal(joinSession(a, undefined).seat, 'waiting_for_clinic', 'no seat: never joinable');
  });
  it('the appointment page: the session is over at its end, as the link is (§7.4)', () => {
    const a = { status: 'confirmed', end: base.end, canChange: false, changeUntil: '2027-01-17T15:00:00+08:00' };
    assert.equal(sessionOver(a, { state: 'confirmed' }, at('15:59:59')), false);
    assert.equal(sessionOver(a, { state: 'confirmed' }, at('16:00:00')), true);
    assert.equal(changeState(a, { state: 'confirmed' }, at('16:00:00')), 'over');
  });
});
