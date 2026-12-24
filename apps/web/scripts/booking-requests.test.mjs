import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  answerOf,
  bookedText,
  calendarDay,
  cantConfirm,
  daysFromToday,
  declinedNote,
  decliningDoes,
  endedBody,
  endedRowNote,
  groups,
  leavesList,
  moveNote,
  passedNote,
  rowDay,
  rowWhen,
  serviceLine,
  settles,
  shortOf,
  unsureDeclineNote,
  whenFull,
  whenSpoken,
} from '../src/lib/booking-requests.ts';

// The words and answers of the clinic's Booking requests page (design/staff-dashboard/booking-requests/spec.md;
// ADR 0056). Synthetic bookings only (SKILL.md §1.3). "Today" is Wed 13 Jan 2027, as in the mockup.

const TODAY = '2027-01-13';
const at = (day, start, end) => ({ start: `${day}T${start}:00+08:00`, end: `${day}T${end}:00+08:00` });

describe('booking requests: the row’s words', () => {
  it('BQ-05 and BQ-06: today and tomorrow carry the date, other days say how far away they are', () => {
    const today = at('2027-01-13', '15:00', '16:00');
    assert.equal(rowWhen(today, TODAY), 'Today, 3:00 to 4:00 PM');
    assert.equal(rowDay(today, TODAY), 'Wed 13 Jan 2027');
    const tomorrow = at('2027-01-14', '09:00', '10:00');
    assert.equal(rowWhen(tomorrow, TODAY), 'Tomorrow, 9:00 to 10:00 AM');
    assert.equal(rowDay(tomorrow, TODAY), 'Thu 14 Jan 2027');
    const fri = at('2027-01-15', '14:00', '15:00');
    assert.equal(rowWhen(fri, TODAY), 'Fri 15 Jan, 2:00 to 3:00 PM');
    assert.equal(rowDay(fri, TODAY), 'In 2 days');
    const noon = at('2027-01-21', '11:00', '12:00');
    assert.equal(rowWhen(noon, TODAY), 'Thu 21 Jan, 11:00 AM to 12:00 PM');
    assert.equal(rowDay(noon, TODAY), 'In 8 days');
  });
  it('a session whose time has passed: "Yesterday", then days ago', () => {
    const y = at('2027-01-12', '16:00', '17:00');
    assert.equal(rowWhen(y, TODAY), 'Tue 12 Jan, 4:00 to 5:00 PM');
    assert.equal(rowDay(y, TODAY), 'Yesterday');
    assert.equal(rowDay(at('2027-01-10', '16:00', '17:00'), TODAY), '3 days ago');
    assert.equal(daysFromToday('2026-12-31T09:00:00+08:00', '2027-01-01'), -1);
  });
  it('BQ-11: the button’s name says the day and the start time', () => {
    assert.equal(whenSpoken(at('2027-01-13', '15:00', '16:00'), TODAY), 'today, 3:00 PM');
    assert.equal(whenSpoken(at('2027-01-14', '15:00', '16:00'), TODAY), 'tomorrow, 3:00 PM');
    assert.equal(whenSpoken(at('2027-01-15', '14:00', '15:00'), TODAY), 'Fri 15 Jan, 2:00 PM');
  });
  it('BQ-34: the new time in full', () => {
    assert.equal(whenFull(at('2027-01-18', '10:00', '11:00')), 'Mon 18 Jan, 10:00 to 11:00 AM');
  });
  it('BQ-07 to BQ-09: short names, the service and when it was booked', () => {
    assert.equal(shortOf({ firstName: 'Yna', initial: 'S' }), 'Yna S.');
    assert.equal(shortOf({ firstName: 'Yna', initial: '' }), 'Yna');
    assert.equal(serviceLine({ service: 'Speech Therapy', mode: 'online' }), 'Speech Therapy, online');
    assert.equal(serviceLine({ service: 'Speech Therapy', mode: 'face_to_face' }), 'Speech Therapy, face-to-face');
    assert.equal(bookedText({ bookedAt: '2027-01-11T10:30:00+08:00' }, TODAY), 'Booked Mon 11 Jan');
    assert.equal(bookedText({ bookedAt: '2027-01-13T08:12:00+08:00' }, TODAY), 'Booked today, 8:12 AM');
  });
  it('BQ-74: one booking or several, and no promise of a cancellation email (SKILL.md §8.25)', () => {
    assert.equal(
      passedNote(1),
      'Nobody answered this one before its session time. If the session happened, record it: that confirms it, and no email goes out. If it didn’t, cancel it: the Cancel page says whether the family is emailed.',
    );
    assert.equal(
      passedNote(2),
      'Nobody answered these before their session time. If the session happened, record them: that confirms them, and no email goes out. If it didn’t, cancel them: the Cancel page says whether the family is emailed.',
    );
    for (const n of [1, 2, 5]) assert.doesNotMatch(passedNote(n), /gets? the cancellation email|is on its way/);
  });
  it('the two groups follow the server’s "ended", in the order given', () => {
    const rows = [{ id: 1, sessionEnded: true }, { id: 2, sessionEnded: false }, { id: 3, sessionEnded: false }];
    assert.deepEqual(groups(rows).waiting.map((r) => r.id), [2, 3]);
    assert.deepEqual(groups(rows).passed.map((r) => r.id), [1]);
  });
  it('only the booking’s ID and a date are ever in an address (SKILL.md §2.4)', () => {
    assert.equal(cantConfirm('abc'), '/staff/booking-requests/cant-confirm?id=abc');
    assert.equal(calendarDay('2027-01-15T14:00:00+08:00'), '/staff/calendar?view=day&date=2027-01-15');
  });
});

describe('booking requests: the page never claims an email or a way out the API didn’t give (BQ-54, BQ-72 to BQ-78)', () => {
  const people = { child: { firstName: 'Yna', initial: 'H' }, parent: { firstName: 'Ana', initial: 'H' } };
  const row = (willEmail, contactLinked, contactCanBook) => ({ ...people, willEmail, contactLinked, contactCanBook });
  const CANCELLED = 'The booking is cancelled, and the time is free again.';
  const NO_EMAIL = 'No email goes out for this one. Please tell the family yourself.';
  const ENDED = 'No email goes out for this one. Decide who needs to know, then tell them yourself.';

  it('BQ-54: linked, with an account and an address: the email and the portal are both named', () => {
    assert.deepEqual(decliningDoes(row(true, true, true)), [
      CANCELLED,
      'Ana gets an email that the clinic could not confirm this booking. It doesn’t say why.',
      'Ana can book another time in the portal.',
    ]);
  });
  it('BQ-73: no account, or one that is switched off: the portal line is gone', () => {
    assert.deepEqual(decliningDoes(row(false, true, false)), [CANCELLED, NO_EMAIL]);
    assert.equal(decliningDoes(row(true, true, false)).length, 2);
  });
  it('BQ-77, BQ-78: a link that has ended: no email line and no portal line, whatever else is said', () => {
    for (const r of [row(false, false, false), row(true, false, true)]) assert.deepEqual(decliningDoes(r), [CANCELLED, ENDED]);
  });
  it('BQ-62, BQ-63: the declined box follows the answer: emailed, linked with no email, link ended', () => {
    const told = (emailQueued, linkEnded) => declinedNote({ parent: 'Ana', emailQueued, linkEnded });
    assert.equal(told(true, false), 'The time is free again. An email is on its way to Ana. It doesn’t say why.');
    assert.equal(told(false, false), `The time is free again. ${NO_EMAIL}`);
    assert.equal(told(false, true), `The time is free again. ${ENDED}`);
    assert.doesNotMatch(told(false, true), /no email on file|tell the family/i);
  });
  it('BQ-64: no email is mentioned to a contact whose link has ended', () => {
    assert.equal(unsureDeclineNote(row(true, true, true)), 'Check the connection, then try again. It won’t be declined twice, and Ana won’t get two emails.');
    assert.equal(unsureDeclineNote(row(false, false, false)), 'Check the connection, then try again. It won’t be declined twice.');
  });
  it('BQ-55, BQ-72, BQ-77: Move promises an email only when one goes, and isn’t offered once the link has ended', () => {
    assert.equal(moveNote(row(true, true, true)), 'Moving keeps the booking and emails Ana the new time. It still waits for your answer after the move.');
    assert.equal(moveNote(row(false, true, false)), 'Moving keeps the booking. Nobody is emailed about the new time. It still waits for your answer after the move.');
    assert.equal(moveNote(row(false, false, false)), null);
    assert.equal(moveNote(row(true, false, true)), null);
  });
  it('BQ-75, BQ-76: short names on the row, first names in the box, and never "try again"', () => {
    assert.equal(endedRowNote(people), 'Ana H.’s link to Yna H. has ended, so this booking can’t be confirmed.');
    assert.equal(
      endedBody(people),
      'Ana’s link to Yna has ended, so the booking can’t be confirmed with them. Decline it. If the session should still happen, book it again with a contact who is linked to Yna.',
    );
    assert.doesNotMatch(endedBody(people) + endedRowNote(people), /try again/i);
  });
});

describe('booking requests: what the API said', () => {
  it('each answer of spec §3 and §4', () => {
    assert.equal(answerOf(200, undefined), 'ok');
    assert.equal(answerOf(409, 'booking_changed'), 'moved');
    assert.equal(answerOf(409, 'appointment_closed'), 'cancelled');
    assert.equal(answerOf(409, 'already_confirmed'), 'already');
    assert.equal(answerOf(409, 'payment_needed'), 'payment');
    assert.equal(answerOf(409, 'session_over'), 'over');
    assert.equal(answerOf(404, 'not_found'), 'gone');
    assert.equal(answerOf(409, 'link_ended'), 'ended');
    assert.equal(answerOf(409, 'rule_not_met'), 'refused');
    assert.equal(answerOf(409, 'request_in_progress'), 'working');
  });
  it('no answer, a server error or a proxy’s page: unknown, so the same key goes again (SKILL.md §11.5)', () => {
    for (const status of [0, 404, 408, 500, 502, 504]) {
      assert.equal(answerOf(status, undefined), 'unsure', String(status));
      assert.equal(settles(answerOf(status, undefined)), false);
    }
    assert.equal(settles('working'), false);
    for (const a of ['ok', 'moved', 'cancelled', 'already', 'payment', 'over', 'ended', 'gone', 'refused']) assert.equal(settles(a), true, a);
  });
  it('the row leaves the list only when the booking no longer waits', () => {
    for (const a of ['ok', 'cancelled', 'already']) assert.equal(leavesList(a), true, a);
    // BQ-76: an ended link keeps the row and the menu count: the booking still waits for an answer.
    for (const a of ['unsure', 'working', 'moved', 'payment', 'over', 'ended', 'gone', 'refused']) assert.equal(leavesList(a), false, a);
  });
});
