import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { seatState } from '../src/schedule/schedule.service.js';
import {
  addDays,
  blocksProblem,
  clinicIso,
  isCalendarDate,
  isClockTime,
  isInstant,
  isZoomHost,
  linkProblem,
  shownHost,
  viewRange,
} from '../src/schedule/time.js';

// Unit tests for the pure helpers of the schedule routes. No database, no server.

describe('schedule dates', () => {
  it('accepts real calendar dates only', () => {
    assert.ok(isCalendarDate('2027-02-28'));
    assert.ok(isCalendarDate('2028-02-29'));
    for (const bad of ['2027-02-30', '2027-13-01', '2027-1-5', '27-01-05', '2027-01-05T00:00', '', null, 20270105]) {
      assert.equal(isCalendarDate(bad), false, String(bad));
    }
  });

  it('adds days across months and years', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2027-03-01', -1), '2027-02-28');
  });

  it('a day view covers that day', () => {
    assert.deepEqual(viewRange('day', '2027-01-06'), { from: '2027-01-06', to: '2027-01-06' });
  });

  it('a week runs Sunday to Saturday', () => {
    // 2027-01-06 is a Wednesday.
    assert.deepEqual(viewRange('week', '2027-01-06'), { from: '2027-01-03', to: '2027-01-09' });
    assert.deepEqual(viewRange('week', '2027-01-03'), { from: '2027-01-03', to: '2027-01-09' });
    assert.deepEqual(viewRange('week', '2027-01-09'), { from: '2027-01-03', to: '2027-01-09' });
  });

  it('a month view covers the calendar month', () => {
    assert.deepEqual(viewRange('month', '2027-02-14'), { from: '2027-02-01', to: '2027-02-28' });
    assert.deepEqual(viewRange('month', '2028-02-14'), { from: '2028-02-01', to: '2028-02-29' });
    assert.deepEqual(viewRange('month', '2026-12-31'), { from: '2026-12-01', to: '2026-12-31' });
  });

  it('instants need an offset (SKILL.md §11.1)', () => {
    assert.ok(isInstant('2027-01-25T09:00+08:00'));
    assert.ok(isInstant('2027-01-25T09:00:00+08:00'));
    assert.ok(isInstant('2027-01-25T01:00:00.000Z'));
    for (const bad of ['2027-01-25T09:00', '2027-01-25', '2027-02-30T09:00+08:00', '2027-01-25 09:00+08:00', 'now', 5]) {
      assert.equal(isInstant(bad), false, String(bad));
    }
  });

  it('writes instants as clinic wall clock with +08:00', () => {
    assert.equal(clinicIso(new Date('2027-01-25T01:00:00Z')), '2027-01-25T09:00:00+08:00');
    assert.equal(clinicIso(new Date('2027-01-25T16:30:00Z')), '2027-01-26T00:30:00+08:00');
  });
});

describe('weekly hours blocks', () => {
  const b = (start: string, end: string, online = true, faceToFace = true) => ({ start, end, online, faceToFace });

  it('clock times are HH:MM', () => {
    assert.ok(isClockTime('08:00'));
    assert.ok(isClockTime('23:59'));
    for (const bad of ['8:00', '24:00', '08:60', '08:00:00', '', 800]) {
      assert.equal(isClockTime(bad), false, String(bad));
    }
  });

  it('finds an end before the start, no mode, and overlapping blocks', () => {
    assert.equal(blocksProblem([]), null);
    assert.equal(blocksProblem([b('08:00', '12:00'), b('13:00', '17:00')]), null);
    assert.equal(blocksProblem([b('13:00', '17:00'), b('08:00', '13:00')]), null, 'touching blocks are fine');
    assert.equal(blocksProblem([b('12:00', '08:00')]), 'order');
    assert.equal(blocksProblem([b('08:00', '08:00')]), 'order');
    assert.equal(blocksProblem([b('08:00', '12:00', false, false)]), 'mode');
    assert.equal(blocksProblem([b('08:00', '12:00'), b('11:00', '15:00')]), 'overlap');
  });
});

describe('meeting link shape (SKILL.md §7.2)', () => {
  it('needs https, at most 500 characters, no spaces', () => {
    assert.equal(linkProblem('https://example.invalid/j/123?pwd=abc'), null);
    assert.equal(linkProblem('http://example.invalid/j/123'), 'not_https');
    assert.equal(linkProblem('example.invalid/j/123'), 'not_https');
    assert.equal(linkProblem('javascript:alert(1)'), 'not_https');
    assert.equal(linkProblem('https://example.invalid/j/1 2'), 'not_a_link');
    assert.equal(linkProblem('https://'), 'not_a_link');
    assert.equal(linkProblem(`https://example.invalid/${'a'.repeat(500)}`), 'too_long');
    assert.equal(linkProblem(`https://example.invalid/${'a'.repeat(476)}`), null, 'exactly 500');
  });

  it('refuses a user name in front of the host, which would show the wrong site name', () => {
    assert.equal(linkProblem('https://zoom.us@example.invalid/j/1'), 'not_a_link');
    assert.equal(linkProblem('https://zoom.us:x@example.invalid/j/1'), 'not_a_link');
  });

  it('refuses a backslash or an "@" anywhere, and any host a browser would read differently (§7.2, §16.16)', () => {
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
    }
  });

  it('for every link that passes, the host the database shows is the host the link opens', () => {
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
      assert.equal(shownHost(link)?.toLowerCase(), new URL(link).hostname, link);
    }
    assert.equal(shownHost('https://evil.example\\.zoom.us/j/1'), 'evil.example\\.zoom.us', 'what the database would have shown');
    assert.equal(new URL('https://evil.example\\.zoom.us/j/1').hostname, 'evil.example', 'what a browser opens');
    assert.ok(!isZoomHost(new URL('https://evil.example\\.zoom.us/j/1').hostname));
  });

  it('knows zoom.us and its subdomains, for the warning only (§16.16)', () => {
    assert.ok(isZoomHost('zoom.us'));
    assert.ok(isZoomHost('us02web.zoom.us'));
    assert.ok(isZoomHost('ZOOM.US'));
    assert.equal(isZoomHost('example.invalid'), false);
    assert.equal(isZoomHost('notzoom.us'), false);
    assert.equal(isZoomHost('zoom.us.example.invalid'), false);
    assert.equal(isZoomHost(null), false);
  });
});

describe('seat states on the calendar (SKILL.md §5.23)', () => {
  it('a pending seat waits for payment or for the clinic', () => {
    assert.equal(seatState('pending', true), 'waiting_for_payment');
    assert.equal(seatState('pending', false), 'waiting_for_clinic');
    assert.equal(seatState('confirmed', true), 'confirmed');
    assert.equal(seatState('cancelled', false), 'cancelled');
  });
});
