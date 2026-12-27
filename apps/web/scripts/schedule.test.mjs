import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  addMonths,
  blockOnDay,
  blockOnHour,
  blockTimeOnDay,
  daySummary,
  endedSeatText,
  hourSpan,
  instant,
  isYmd,
  linkProblem,
  looksLikeZoom,
  nextWeekday,
  periodText,
  sessionKind,
  sessionLabel,
  sessionNames,
  sessionStatusText,
  summaryParts,
  time12,
  timeRange,
  weekStart,
  weekTitle,
} from '../src/lib/schedule.ts';

// Pure helpers of the staff schedule screens (src/lib/schedule.ts). Synthetic first names only (SKILL.md §1.3).

const seat = (firstName, state) => ({ firstName, state });
const appt = (over = {}) => ({
  id: 'a',
  start: '2027-01-13T14:00:00+08:00',
  end: '2027-01-13T15:00:00+08:00',
  service: 'Dyad session',
  mode: 'online',
  room: null,
  status: 'pending',
  confirmedSeats: [],
  unconfirmedSeats: [],
  otherSeats: [],
  ownLink: false,
  ...over,
});

describe('schedule dates and times', () => {
  it('checks and moves calendar dates without a time zone', () => {
    assert.ok(isYmd('2028-02-29'));
    assert.equal(isYmd('2027-02-29'), false);
    assert.equal(isYmd(null), false);
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
    assert.equal(addMonths('2027-01-15', -1), '2026-12-15');
  });

  it('a week starts on Sunday', () => {
    assert.equal(weekStart('2027-01-13'), '2027-01-10');
    assert.equal(weekStart('2027-01-10'), '2027-01-10');
    assert.equal(weekTitle('2027-01-13'), '10–16 January 2027');
    assert.equal(weekTitle('2027-02-01'), '31 Jan – 6 Feb 2027');
  });

  it('finds the next date of a weekday, today included', () => {
    assert.equal(nextWeekday('2027-01-13', 3), '2027-01-13'); // a Wednesday
    assert.equal(nextWeekday('2027-01-13', 1), '2027-01-18');
    assert.equal(nextWeekday('2027-01-13', 7), '2027-01-17');
  });

  it('writes 12-hour times and ranges', () => {
    assert.equal(time12('00:00'), '12:00 AM');
    assert.equal(time12('12:30'), '12:30 PM');
    assert.equal(timeRange('13:00', '17:00'), '1:00–5:00 PM');
    assert.equal(timeRange('09:00', '12:00'), '9:00 AM–12:00 PM');
  });

  it('words a time-off period', () => {
    assert.equal(periodText(instant('2027-01-25', '00:00'), instant('2027-01-26', '00:00')), 'Mon 25 Jan, all day');
    assert.equal(periodText(instant('2027-01-25', '00:00'), instant('2027-01-28', '00:00')), 'Mon 25 Jan – Wed 27 Jan, all day');
    assert.equal(periodText(instant('2027-02-05', '13:00'), instant('2027-02-05', '18:00')), 'Fri 5 Feb, 1:00–6:00 PM');
  });
});

describe('Zoom link field (SKILL.md §7.2, §16.16)', () => {
  it('refuses what the API refuses', () => {
    assert.equal(linkProblem('https://example.invalid/j/1'), null);
    assert.equal(linkProblem('zoom.us/j/0000000000'), 'not_https');
    assert.equal(linkProblem('http://example.invalid/j/1'), 'not_https');
    assert.equal(linkProblem('https://example.invalid/a b'), 'not_a_link');
    assert.equal(linkProblem('https://zoom.us@example.invalid/j/1'), 'not_a_link');
    assert.equal(linkProblem(`https://example.invalid/${'a'.repeat(500)}`), 'too_long');
  });

  it('refuses a backslash or an "@" anywhere, and any host a browser would read differently', () => {
    // Browsers read "\" as "/": the first link opens evil.example while its text shows a zoom.us host.
    for (const link of [
      'https://evil.example\\.zoom.us/j/1',
      'https://evil.example\\@zoom.us/j/1',
      'https://zoom.us\\@evil.example/j/1',
      'https://zoom.us/j/1\\..\\x',
      'https://zoom.us/j/1?pwd=a\\b',
      'https://zoom.us/j/1?email=a@example.invalid',
      'https://zoom.us/j/1#@x',
      'https://zoom.us/@room',
      'https://evil.example%2f.zoom.us/j/1',
      'https://zoom%2eus/j/1',
      'https://[::1]/j/1',
      'https://0x7f.1/j/1',
      'https://zoom。us/j/1',
      'https://zoom.us\u0000.example.invalid/j/1',
      'https://:443/j/1',
    ]) {
      assert.equal(linkProblem(link), 'not_a_link', JSON.stringify(link));
      assert.equal(looksLikeZoom(link), false, JSON.stringify(link));
    }
  });

  it('for every link that passes, the host in its text is the host the link opens', () => {
    for (const link of [
      'https://zoom.us/j/1',
      'https://US02WEB.Zoom.US/j/1?pwd=abc',
      'https://us02web.zoom.us:443/j/1',
      'https://zoom.us?pwd=abc',
      'https://zoom.us#start',
      'https://zoom.us./j/1',
      'https://xn--bcher-kva.example.invalid/j/1',
      'https://127.0.0.1/j/1',
      'https://meet.example.invalid/room/a:b;c,d',
    ]) {
      assert.equal(linkProblem(link), null, link);
      assert.equal(/^https:\/\/([^/:?#]+)/.exec(link)?.[1].toLowerCase(), new URL(link).hostname, link);
    }
  });

  it('warns for a host that is not zoom.us, without refusing it', () => {
    assert.equal(looksLikeZoom('https://us02web.zoom.us/j/1'), true);
    assert.equal(looksLikeZoom('https://zoom.us/j/1'), true);
    assert.equal(looksLikeZoom('https://meet.example.invalid/room'), false);
    assert.equal(looksLikeZoom('https://zoom.us.example.invalid/j/1'), false);
  });
});

describe('calendar words', () => {
  it('keeps unconfirmed seats apart from confirmed ones', () => {
    const dyad = appt({ confirmedSeats: [seat('Jun', 'confirmed')], unconfirmedSeats: [seat('Rafa', 'waiting_for_payment')] });
    assert.equal(sessionKind(dyad), 'payment');
    assert.equal(sessionNames(dyad), 'Jun + Rafa');
    assert.equal(sessionStatusText(dyad), '1 of 2 waiting for payment');
    assert.equal(sessionLabel(dyad), '2:00–3:00 PM, Jun + Rafa, Dyad session, online, 1 of 2 waiting for payment. Open details.');

    const clinic = appt({ unconfirmedSeats: [seat('Yna', 'waiting_for_clinic')] });
    assert.equal(sessionKind(clinic), 'clinic');
    assert.equal(sessionStatusText(clinic), 'Waiting for clinic');

    const done = appt({ status: 'confirmed', confirmedSeats: [seat('Mia', 'confirmed')] });
    assert.equal(sessionKind(done), 'confirmed');
    assert.equal(sessionStatusText(done), null);

    const cancelled = appt({ status: 'cancelled', otherSeats: [seat(null, 'cancelled')] });
    assert.equal(sessionKind(cancelled), 'cancelled');
    assert.equal(sessionNames(cancelled), 'Client');
  });

  it('names a group by its size, never by a list of children', () => {
    const group = appt({ confirmedSeats: [seat('A', 'confirmed'), seat('B', 'confirmed'), seat('C', 'confirmed')] });
    assert.equal(sessionNames(group), '3 children');
  });

  it('counts a day: cancelled sessions are not sessions; time off is marked', () => {
    const data = {
      appointments: [
        appt({ id: '1', status: 'confirmed', confirmedSeats: [seat('Mia', 'confirmed')] }),
        appt({ id: '2', unconfirmedSeats: [seat('Tala', 'waiting_for_payment')] }),
        appt({ id: '3', status: 'cancelled' }),
      ],
      blocked: [{ id: 'b', kind: 'time_off', start: instant('2027-01-13', '13:00'), end: instant('2027-01-13', '17:00'), timeOffKind: 'leave', label: null }],
    };
    assert.deepEqual(daySummary(data, '2027-01-13'), { sessions: 2, waiting: 1, cancelled: 1, off: true });
    assert.deepEqual(daySummary(data, '2027-01-14'), { sessions: 0, waiting: 0, cancelled: 0, off: false });
    assert.deepEqual(summaryParts(data), ['2 sessions', '1 waiting for payment', '1 cancelled', '1 time blocked']);
  });

  it('knows which days and hours a blocked period covers', () => {
    const b = { start: instant('2027-01-13', '13:00'), end: instant('2027-01-13', '17:00') };
    assert.equal(blockOnDay(b, '2027-01-13'), true);
    assert.equal(blockOnDay(b, '2027-01-14'), false);
    assert.equal(blockOnHour(b, '2027-01-13', 12), false);
    assert.equal(blockOnHour(b, '2027-01-13', 13), true);
    assert.equal(blockOnHour(b, '2027-01-13', 16), true);
    assert.equal(blockOnHour(b, '2027-01-13', 17), false);
    assert.equal(blockTimeOnDay(b, '2027-01-13'), '1:00–5:00 PM');
    const allDay = { start: instant('2027-01-13', '00:00'), end: instant('2027-01-15', '00:00') };
    assert.equal(blockOnDay(allDay, '2027-01-14'), true);
    assert.equal(blockOnDay(allDay, '2027-01-15'), false);
    assert.equal(blockTimeOnDay(allDay, '2027-01-14'), 'all day');
  });

  it('shows 8 AM to 5 PM, wider when a session needs it', () => {
    assert.deepEqual(hourSpan({ appointments: [], blocked: [] }, ['2027-01-13']), [8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    const early = { appointments: [appt({ start: '2027-01-13T07:00:00+08:00' }), appt({ start: '2027-01-13T19:00:00+08:00' })], blocked: [] };
    const span = hourSpan(early, ['2027-01-13']);
    assert.equal(span[0], 7);
    assert.equal(span.at(-1), 19);
  });
});

describe('a seat whose contact’s link has ended (SU-102)', () => {
  it('says the seat can’t be confirmed; what to do only when it is the session’s one seat', () => {
    const why = 'The contact’s link to Mika has ended, so this seat can’t be confirmed, even with a payment.';
    assert.equal(endedSeatText('Mika', false), why);
    assert.equal(endedSeatText('Mika', true), `${why} Cancel the session. If it should still happen, book it again with a contact who is linked to Mika.`);
    assert.match(endedSeatText(null, false), /link to this client has ended/);
  });
});
