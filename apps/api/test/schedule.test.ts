import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import type { Browser } from './auth-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import {
  type CalendarStaff,
  appointmentStatus,
  at,
  createTherapist,
  del,
  freshDay,
  makeAppointment,
  manilaDate,
  put,
  setUsualLink,
  signedIn,
  startDaysAt,
} from './schedule-kit.js';

// Availability, time off, Zoom links and the staff calendar through HTTP (build plan Increment 2). Synthetic
// accounts and example.invalid links only (SKILL.md §1.3, §12.12). The permission cases are in
// permissions-schedule.test.ts.

let server: TestServer;
let owner: pg.Pool;
let therapist: CalendarStaff;
let t: Browser;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

before(async () => {
  startDaysAt(40);
  server = await startServer();
  owner = ownerPool();
  therapist = await createTherapist(owner);
  t = await signedIn(server, therapist);
});
after(async () => {
  await owner.end();
  await server.close();
});

const ME = '/staff/therapists/me';

/** The next date, from `from` on, that falls on an ISO weekday. */
function nextWeekday(isoWeekday: number, fromDays = 1): string {
  for (let i = fromDays; i < fromDays + 7; i += 1) {
    const d = manilaDate(i);
    const day = new Date(`${d}T00:00:00Z`).getUTCDay() || 7;
    if (day === isoWeekday) {
      return d;
    }
  }
  throw new Error('no such weekday');
}

describe('weekly hours (PRD FR-33, DM 1.5)', () => {
  it('a therapist with no hours gets seven empty days, Monday first', async () => {
    const r = await t.get(`${ME}/weekly-hours`);
    assert.equal(r.status, 200);
    const body = r.body as Json;
    assert.equal(body.therapist.id, therapist.therapistId);
    assert.equal(body.today, manilaDate());
    assert.deepEqual(body.days.map((d: Json) => d.isoWeekday), [1, 2, 3, 4, 5, 6, 7]);
    assert.ok(body.days.every((d: Json) => d.blocks.length === 0 && d.next === null));
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });

  it('replacing a day from today puts the new blocks in force, and saving twice changes nothing', async () => {
    const body = {
      blocks: [
        { start: '13:00', end: '17:00', online: true, faceToFace: false },
        { start: '08:00', end: '12:00', online: true, faceToFace: true },
      ],
      startingOn: manilaDate(),
    };
    const first = await put(t, `${ME}/weekly-hours/1`, body);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const again = await put(t, `${ME}/weekly-hours/1`, body);
    assert.equal(again.status, 200);
    const monday = (again.body as Json).days[0];
    assert.deepEqual(monday.blocks, [
      { start: '08:00', end: '12:00', online: true, faceToFace: true },
      { start: '13:00', end: '17:00', online: true, faceToFace: false },
    ]);
    assert.equal(monday.next, null);
    const rows = await owner.query(
      'SELECT 1 FROM lfh.therapist_weekly_hours WHERE therapist_id = $1 AND iso_weekday = 1',
      [therapist.therapistId],
    );
    assert.equal(rows.rowCount, 2, 'the repeat left no extra rows');
  });

  it('a change for a later date keeps today’s hours and shows the change as next', async () => {
    const later = manilaDate(30);
    const r = await put(t, `${ME}/weekly-hours/1`, {
      blocks: [{ start: '09:00', end: '15:00', online: true, faceToFace: true }],
      startingOn: later,
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const monday = (r.body as Json).days[0];
    assert.equal(monday.blocks.length, 2, 'today’s hours stay');
    assert.deepEqual(monday.next, { startingOn: later, blocks: [{ start: '09:00', end: '15:00', online: true, faceToFace: true }] });

    // "I don't work on Mondays" from a later date: the hours in force end, nothing follows.
    const off = await put(t, `${ME}/weekly-hours/1`, { blocks: [], startingOn: later });
    assert.equal(off.status, 200);
    assert.deepEqual((off.body as Json).days[0].next, { startingOn: later, blocks: [] });
  });

  it('changing a day never moves or cancels a booked session (SKILL.md §6.13)', async () => {
    const date = nextWeekday(2, 8);
    await put(t, `${ME}/weekly-hours/2`, {
      blocks: [{ start: '08:00', end: '17:00', online: true, faceToFace: true }],
      startingOn: manilaDate(),
    });
    const appt = await makeAppointment(owner, { therapistId: therapist.therapistId, child: 'A1', date, time: '14:00' });
    const r = await put(t, `${ME}/weekly-hours/2`, { blocks: [], startingOn: manilaDate() });
    assert.equal(r.status, 200);
    assert.deepEqual((r.body as Json).days[1].blocks, []);
    assert.equal(await appointmentStatus(owner, appt.id), 'pending');
    const slot = await owner.query<{ s: string }>('SELECT lower(slot)::text AS s FROM lfh.appointment WHERE id = $1', [appt.id]);
    assert.equal(new Date(slot.rows[0]!.s).getTime(), new Date(appt.start).getTime());
  });

  it('refuses bad blocks, a past start date and unknown fields with field codes, not values', async () => {
    const ok = { start: '08:00', end: '12:00', online: true, faceToFace: true };
    const cases: [unknown, string][] = [
      [{ blocks: [{ ...ok, end: '07:00' }], startingOn: manilaDate() }, 'blocks'],
      [{ blocks: [{ ...ok, online: false, faceToFace: false }], startingOn: manilaDate() }, 'blocks'],
      [{ blocks: [ok, { ...ok, start: '11:00', end: '13:00' }], startingOn: manilaDate() }, 'blocks'],
      [{ blocks: [ok], startingOn: manilaDate(-1) }, 'startingOn'],
      [{ blocks: [ok], startingOn: 'tomorrow' }, 'startingOn'],
      [{ blocks: [{ ...ok, start: '8am' }], startingOn: manilaDate() }, 'blocks'],
      [{ blocks: [ok, ok, ok, ok, ok], startingOn: manilaDate() }, 'blocks'],
      [{ blocks: [ok], startingOn: manilaDate(), therapistId: '00000000-0000-0000-0000-000000000000' }, 'therapistId'],
    ];
    for (const [body, field] of cases) {
      const r = await put(t, `${ME}/weekly-hours/3`, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal((r.body as Json).code, 'validation_failed');
      assert.ok(JSON.stringify((r.body as Json).errors).includes(field), `${field}: ${JSON.stringify(r.body)}`);
    }
    assert.equal((await put(t, `${ME}/weekly-hours/8`, { blocks: [], startingOn: manilaDate() })).status, 400);
    assert.equal((await put(t, `${ME}/weekly-hours/0`, { blocks: [], startingOn: manilaDate() })).status, 400);
    const rows = await owner.query(
      'SELECT 1 FROM lfh.therapist_weekly_hours WHERE therapist_id = $1 AND iso_weekday = 3',
      [therapist.therapistId],
    );
    assert.equal(rows.rowCount, 0);
  });

  it('two saves of the same day at once both finish and leave rows that don’t overlap', async () => {
    const save = (start: string) =>
      put(t, `${ME}/weekly-hours/4`, {
        blocks: [{ start, end: '16:00', online: true, faceToFace: true }],
        startingOn: manilaDate(),
      });
    const answers = await Promise.all([save('08:00'), save('09:00'), save('10:00')]);
    assert.deepEqual(answers.map((a) => a.status), [200, 200, 200]);
    const rows = await owner.query(
      `SELECT 1 FROM lfh.therapist_weekly_hours
       WHERE therapist_id = $1 AND iso_weekday = 4 AND (valid_to IS NULL OR valid_to >= (now() AT TIME ZONE 'Asia/Manila')::date)`,
      [therapist.therapistId],
    );
    assert.equal(rows.rowCount, 1);
  });

  it('an account with no therapist row has no "me" (404 not_on_calendar); an admin reaches any therapist by ID', async () => {
    const { createAccount } = await import('./auth-kit.js');
    const admin = await createAccount(owner, 'admin');
    const a = await signedIn(server, admin);
    const mine = await a.get(`${ME}/weekly-hours`);
    assert.equal(mine.status, 404);
    assert.equal((mine.body as Json).code, 'not_on_calendar');
    const theirs = await a.get(`/staff/therapists/${therapist.therapistId}/weekly-hours`);
    assert.equal(theirs.status, 200);
    const saved = await put(a, `/staff/therapists/${therapist.therapistId}/weekly-hours/6`, {
      blocks: [{ start: '08:00', end: '12:00', online: true, faceToFace: false }],
      startingOn: manilaDate(),
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await a.get('/staff/therapists/not-an-id/weekly-hours')).status, 400);
  });
});

describe('time off (PRD FR-33, SKILL.md §6.13)', () => {
  it('adds, lists soonest first, and removes time off', async () => {
    const d1 = manilaDate(60);
    const d2 = manilaDate(58);
    const a = await t.post(`${ME}/time-off`, { start: at(d1, '00:00'), end: at(manilaDate(61), '00:00'), kind: 'leave' });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.equal((a.body as Json).start, `${d1}T00:00:00+08:00`);
    assert.deepEqual((a.body as Json).conflicts, []);
    const b = await t.post(`${ME}/time-off`, { start: at(d2, '13:00'), end: at(d2, '17:00'), kind: 'training' });
    assert.equal(b.status, 201);

    const list = await t.get(`${ME}/time-off`);
    assert.equal(list.status, 200);
    const items = (list.body as Json).items as Json[];
    assert.deepEqual(items.map((i) => i.kind), ['training', 'leave']);
    assert.deepEqual(Object.keys(items[0]!).sort(), ['end', 'id', 'kind', 'start'], 'no reason and no author on the wire');

    const gone = await del(t, `${ME}/time-off/${(b.body as Json).id}`);
    assert.equal(gone.status, 204);
    assert.equal((await del(t, `${ME}/time-off/${(b.body as Json).id}`)).status, 404, 'a second remove finds nothing');
    assert.equal(((await t.get(`${ME}/time-off`)).body as Json).items.length, 1);
    await del(t, `${ME}/time-off/${(a.body as Json).id}`);
  });

  it('time off over booked sessions saves, lists them, and moves or cancels none (SKILL.md §6.13)', async () => {
    const date = freshDay();
    const appt = await makeAppointment(owner, { therapistId: therapist.therapistId, child: 'A1', date, time: '10:00' });
    const period = `start=${encodeURIComponent(at(date, '00:00'))}&end=${encodeURIComponent(at(date, '23:59'))}`;
    const preview = await t.get(`${ME}/time-off/conflicts?${period}`);
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    const found = (preview.body as Json).conflicts as Json[];
    assert.equal(found.length, 1);
    assert.equal(found[0]!.appointmentId, appt.id);
    assert.deepEqual(found[0]!.clients, ['Child']);
    assert.equal(found[0]!.start, `${date}T10:00:00+08:00`);

    const saved = await t.post(`${ME}/time-off`, { start: at(date, '00:00'), end: at(date, '23:59'), kind: 'holiday' });
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    assert.equal((saved.body as Json).conflicts.length, 1);
    assert.equal(await appointmentStatus(owner, appt.id), 'pending', 'the session is still booked');

    // A cancelled session is not a conflict.
    await owner.query("UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE appointment_id = $1", [appt.id]);
    await owner.query("UPDATE lfh.appointment SET status = 'cancelled' WHERE id = $1 AND status <> 'cancelled'", [appt.id]);
    assert.equal(await appointmentStatus(owner, appt.id), 'cancelled');
    const after = await t.get(`${ME}/time-off/conflicts?${period}`);
    assert.equal(after.status, 200);
    assert.deepEqual((after.body as Json).conflicts, []);
  });

  it('time off that overlaps time off is refused by the database: 409 time_off_overlaps', async () => {
    const d = manilaDate(70);
    const first = await t.post(`${ME}/time-off`, { start: at(d, '08:00'), end: at(d, '12:00'), kind: 'other' });
    assert.equal(first.status, 201);
    const clash = await t.post(`${ME}/time-off`, { start: at(d, '11:00'), end: at(d, '13:00'), kind: 'other' });
    assert.equal(clash.status, 409);
    assert.equal((clash.body as Json).code, 'time_off_overlaps');
    const touching = await t.post(`${ME}/time-off`, { start: at(d, '12:00'), end: at(d, '13:00'), kind: 'other' });
    assert.equal(touching.status, 201, 'back-to-back is fine');
  });

  it('the same time off sent twice at once is saved once', async () => {
    const d = manilaDate(72);
    const body = { start: at(d, '08:00'), end: at(d, '12:00'), kind: 'leave' };
    const answers = await Promise.all([t.post(`${ME}/time-off`, body), t.post(`${ME}/time-off`, body)]);
    assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409]);
  });

  it('refuses a period that ends before it starts, is over, has no offset, or an unknown kind', async () => {
    const d = manilaDate(74);
    const bad: unknown[] = [
      { start: at(d, '12:00'), end: at(d, '08:00'), kind: 'leave' },
      { start: at(d, '12:00'), end: at(d, '12:00'), kind: 'leave' },
      { start: at(manilaDate(-3), '08:00'), end: at(manilaDate(-2), '08:00'), kind: 'leave' },
      { start: `${d}T08:00`, end: `${d}T12:00`, kind: 'leave' },
      { start: at(d, '08:00'), end: at(d, '12:00'), kind: 'sick' },
      { start: at(d, '08:00'), end: at(d, '12:00'), kind: 'leave', reason: 'synthetic reason' },
      { start: at(d, '08:00'), end: at(d, '12:00'), kind: 'leave', createdByUserId: therapist.id },
    ];
    for (const body of bad) {
      const r = await t.post(`${ME}/time-off`, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal((r.body as Json).code, 'validation_failed');
    }
  });
});

describe('the usual Zoom link (SKILL.md §7.2, §7.8)', () => {
  const LINK = 'https://example.invalid/j/7700112233?pwd=synthetic-usual-4417';

  it('nothing saved yet: set is false', async () => {
    const r = await t.get(`${ME}/zoom-link`);
    assert.equal(r.status, 200);
    const { therapist: who, ...link } = r.body as Json;
    assert.equal(who.id, therapist.therapistId);
    assert.deepEqual(link, { set: false, host: null, savedAt: null, zoomHost: false });
    assert.equal((await t.post(`${ME}/zoom-link/open`)).status, 404);
  });

  it('saving answers with the site name only, and reading never returns the link', async () => {
    const saved = await put(t, `${ME}/zoom-link`, { url: `  ${LINK}  ` });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((saved.body as Json).host, 'example.invalid');
    assert.equal((saved.body as Json).zoomHost, false, 'not zoom.us: the screen warns, the link is saved (§16.16)');
    const read = await t.get(`${ME}/zoom-link`);
    assert.equal((read.body as Json).set, true);
    for (const answer of [saved, read]) {
      assert.ok(!JSON.stringify(answer.body).includes('7700112233'));
      assert.ok(!JSON.stringify(answer.body).includes('pwd'));
    }
    const row = await owner.query<{ url: string; by: string }>(
      'SELECT url, updated_by_user_id AS by FROM lfh.meeting_link WHERE therapist_id = $1',
      [therapist.therapistId],
    );
    assert.equal(row.rows[0]!.url, LINK, 'trimmed, otherwise as pasted');
    assert.equal(row.rows[0]!.by, therapist.id);
  });

  it('"Test link" returns the link and writes an access-log row', async () => {
    const before = await owner.query("SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND resource = 'meeting_url'", [therapist.id]);
    const r = await t.post(`${ME}/zoom-link/open`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { url: LINK });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const after = await owner.query<{ action: string; outcome: string }>(
      "SELECT action::text, outcome::text FROM audit.access_log WHERE actor_user_id = $1 AND resource = 'meeting_url' ORDER BY id",
      [therapist.id],
    );
    assert.equal(after.rowCount, (before.rowCount ?? 0) + 1);
    assert.deepEqual(after.rows.at(-1), { action: 'view', outcome: 'allowed' });
  });

  it('refuses http, a non-link, a link over 500 characters, a user name before the host, and extra fields', async () => {
    const bad: [unknown, string][] = [
      [{ url: 'http://example.invalid/j/1' }, 'not_https'],
      [{ url: 'example.invalid/j/1' }, 'not_https'],
      [{ url: 'https://example.invalid/j/1 2' }, 'not_a_link'],
      [{ url: 'https://zoom.us@example.invalid/j/1' }, 'not_a_link'],
      [{ url: `https://example.invalid/${'a'.repeat(500)}` }, 'too_long'],
    ];
    for (const [body, code] of bad) {
      const r = await put(t, `${ME}/zoom-link`, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.deepEqual((r.body as Json).errors, [{ field: 'url', code }]);
      assert.ok(!JSON.stringify(r.body).includes('example.invalid'), 'the answer never repeats the value sent');
    }
    // A backslash or an "@" anywhere: a browser would open another host than the one shown (§7.2, §16.16).
    for (const url of ['https://evil.example\\.zoom.us/j/1', 'https://zoom.us/j/1?to=a@example.invalid', 'https://zoom%2eus/j/1']) {
      const r = await put(t, `${ME}/zoom-link`, { url });
      assert.equal(r.status, 400, url);
      assert.deepEqual((r.body as Json).errors, [{ field: 'url', code: 'not_a_link' }]);
      assert.ok(!JSON.stringify(r.body).includes('evil.example'));
    }
    assert.equal((await put(t, `${ME}/zoom-link`, {})).status, 400);
    assert.equal((await put(t, `${ME}/zoom-link`, { url: LINK, updatedByUserId: therapist.id })).status, 400);
    assert.equal((await put(t, `${ME}/zoom-link`, { url: LINK, therapistId: therapist.therapistId })).status, 400);
    const row = await owner.query<{ url: string }>('SELECT url FROM lfh.meeting_link WHERE therapist_id = $1', [therapist.therapistId]);
    assert.equal(row.rows[0]!.url, LINK);
  });
});

describe('the site name shown is the site the link opens (SKILL.md §7.2, §16.16)', () => {
  it('for links that pass, the host the database reads out is the host a browser opens, for both link kinds', async () => {
    const staff = await createTherapist(owner);
    const s = await signedIn(server, staff);
    const appt = await makeAppointment(owner, { therapistId: staff.therapistId, child: 'B1', date: freshDay(), seat: 'confirmed' });
    const links: [string, boolean][] = [
      ['https://example.invalid/j/1', false],
      ['https://MEET.Example.INVALID/j/1?pwd=abc', false],
      ['https://meet.example.invalid:443/j/1', false],
      ['https://example.invalid?pwd=abc', false],
      ['https://example.invalid#start', false],
      ['https://zoom.us.example.invalid/j/1', false],
      ['https://xn--bcher-kva.example.invalid/room/a:b;c,d', false],
      ['https://US02WEB.zoom.us/j/0000000000', true],
    ];
    for (const [url, zoom] of links) {
      const opens = new URL(url).hostname;
      const usual = await put(s, `${ME}/zoom-link`, { url });
      assert.equal(usual.status, 200, url);
      assert.equal((usual.body as Json).host.toLowerCase(), opens, url);
      assert.equal((usual.body as Json).zoomHost, zoom, url);
      const own = await put(s, `/staff/appointments/${appt.id}/zoom-link`, { url });
      assert.equal(own.status, 200, url);
      assert.equal((own.body as Json).host.toLowerCase(), opens, url);
      assert.equal((own.body as Json).zoomHost, zoom, url);
      // The change log's host is taken out by the same pattern (migration 0002 audit.redact).
      const logged = await owner.query<{ host: string }>(
        `SELECT new_row->'url'->>'host' AS host FROM audit.change_log
         WHERE table_name = 'meeting_link' AND new_row->>'therapist_id' = $1 ORDER BY id DESC LIMIT 1`,
        [staff.therapistId],
      );
      assert.equal(logged.rows[0]!.host.toLowerCase(), opens, url);
    }
  });

  it('a link with a backslash never shows a zoom.us site name: it is refused and nothing is saved', async () => {
    const staff = await createTherapist(owner);
    const s = await signedIn(server, staff);
    const appt = await makeAppointment(owner, { therapistId: staff.therapistId, child: 'A1', date: freshDay(), seat: 'confirmed' });
    const url = 'https://evil.example\\.zoom.us/j/1';
    assert.equal(new URL(url).hostname, 'evil.example', 'what a browser would open');
    for (const path of [`${ME}/zoom-link`, `/staff/appointments/${appt.id}/zoom-link`]) {
      const r = await put(s, path, { url });
      assert.equal(r.status, 400, path);
      assert.deepEqual((r.body as Json).errors, [{ field: 'url', code: 'not_a_link' }]);
    }
    const rows = await owner.query(
      'SELECT 1 FROM lfh.meeting_link WHERE therapist_id = $1 OR appointment_id = $2',
      [staff.therapistId, appt.id],
    );
    assert.equal(rows.rowCount, 0);
  });
});

describe('one session’s own link (SKILL.md §7.2, §7.6, §7.12)', () => {
  const USUAL = 'https://example.invalid/j/usual-5501';
  const OWN = 'https://example.invalid/j/own-session-55500008802?pwd=synthetic';
  let staff: CalendarStaff;
  let s: Browser;

  before(async () => {
    staff = await createTherapist(owner);
    await setUsualLink(owner, staff, USUAL);
    s = await signedIn(server, staff);
  });

  it('a session uses the usual link until it gets its own, and goes back when that is removed', async () => {
    const appt = await makeAppointment(owner, { therapistId: staff.therapistId, child: 'A1', date: freshDay(), seat: 'confirmed' });
    const path = `/staff/appointments/${appt.id}/zoom-link`;
    const usual = await s.get(path);
    assert.equal(usual.status, 200, JSON.stringify(usual.body));
    const u = usual.body as Json;
    assert.equal(u.source, 'usual');
    assert.equal(u.host, 'example.invalid');
    assert.equal(u.canChange, true);
    assert.deepEqual(u.clients, ['Child']);
    assert.equal(u.mode, 'online');
    assert.deepEqual((await s.post(`${path}/open`)).body, { url: USUAL });

    const saved = await put(s, path, { url: OWN });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((saved.body as Json).source, 'own');
    // The link's words and its number, which is as long as a real meeting ID: random IDs don't hold it by chance.
    for (const never of ['own-session', '55500008802', '/j/', 'pwd']) assert.ok(!JSON.stringify(saved.body).includes(never), never);
    assert.deepEqual((await s.post(`${path}/open`)).body, { url: OWN });
    assert.equal((await put(s, path, { url: OWN })).status, 200, 'saving again is fine');

    const back = await del(s, path);
    assert.equal(back.status, 200);
    assert.equal((back.body as Json).source, 'usual');
    assert.deepEqual((await s.post(`${path}/open`)).body, { url: USUAL });
    assert.equal((await del(s, path)).status, 200, 'removing twice is fine');
  });

  it('a face-to-face session has no link and can’t get one: 409 appointment_not_online', async () => {
    const appt = await makeAppointment(owner, {
      therapistId: staff.therapistId,
      child: 'B1',
      date: freshDay(),
      mode: 'face_to_face',
      seat: 'confirmed',
    });
    const path = `/staff/appointments/${appt.id}/zoom-link`;
    const info = (await s.get(path)).body as Json;
    assert.equal(info.source, 'none');
    assert.equal(info.set, false);
    assert.equal(info.canChange, false);
    const r = await put(s, path, { url: OWN });
    assert.equal(r.status, 409);
    assert.equal((r.body as Json).code, 'appointment_not_online');
    assert.equal((await s.post(`${path}/open`)).status, 404);
  });

  it('a cancelled session can’t get its own link: 409 appointment_closed', async () => {
    const appt = await makeAppointment(owner, { therapistId: staff.therapistId, child: 'A1', date: freshDay(), seat: 'cancelled' });
    await owner.query("UPDATE lfh.appointment SET status = 'cancelled' WHERE id = $1 AND status <> 'cancelled'", [appt.id]);
    const r = await put(s, `/staff/appointments/${appt.id}/zoom-link`, { url: OWN });
    assert.equal(r.status, 409);
    assert.equal((r.body as Json).code, 'appointment_closed');
  });

  it('an unknown appointment is 404, a bad ID is 400', async () => {
    const nil = '00000000-0000-0000-0000-000000000000';
    assert.equal((await s.get(`/staff/appointments/${nil}/zoom-link`)).status, 404);
    assert.equal((await put(s, `/staff/appointments/${nil}/zoom-link`, { url: OWN })).status, 404);
    assert.equal((await s.post(`/staff/appointments/${nil}/zoom-link/open`)).status, 404);
    assert.equal((await s.get('/staff/appointments/abc/zoom-link')).status, 400);
  });
});

describe('the calendar (PRD FR-34)', () => {
  let staff: CalendarStaff;
  let s: Browser;
  const cal = (view: string, date: string) => s.get(`${ME}/calendar?view=${view}&date=${date}`);

  before(async () => {
    staff = await createTherapist(owner);
    s = await signedIn(server, staff);
  });

  it('an empty day', async () => {
    const date = manilaDate(3);
    const r = await cal('day', date);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const body = r.body as Json;
    assert.equal(body.from, date);
    assert.equal(body.to, date);
    assert.equal(body.today, manilaDate());
    assert.deepEqual(body.appointments, []);
    assert.deepEqual(body.blocked, []);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });

  it('day, week and month show the session, with unconfirmed seats apart from confirmed ones', async () => {
    const date = freshDay();
    const pending = await makeAppointment(owner, { therapistId: staff.therapistId, child: 'A1', date, time: '09:00' });
    const confirmed = await makeAppointment(owner, {
      therapistId: staff.therapistId,
      child: 'B1',
      date,
      time: '11:00',
      mode: 'face_to_face',
      seat: 'confirmed',
    });
    for (const view of ['day', 'week', 'month']) {
      const r = await cal(view, date);
      assert.equal(r.status, 200, view);
      const body = r.body as Json;
      assert.ok(body.from <= date && date <= body.to, view);
      const ids = (body.appointments as Json[]).map((a) => a.id);
      assert.deepEqual(ids, [pending.id, confirmed.id], `${view}: both sessions, earliest first`);
    }
    const [first, second] = ((await cal('day', date)).body as Json).appointments as Json[];
    assert.equal(first!.start, `${date}T09:00:00+08:00`);
    assert.equal(first!.end, `${date}T10:00:00+08:00`);
    assert.equal(first!.mode, 'online');
    assert.equal(first!.room, null);
    assert.equal(first!.status, 'pending');
    assert.deepEqual(first!.confirmedSeats, []);
    assert.equal(first!.unconfirmedSeats.length, 1);
    assert.equal(first!.unconfirmedSeats[0].firstName, 'Child');
    assert.match(first!.unconfirmedSeats[0].state, /^waiting_for_(payment|clinic)$/);
    assert.equal(second!.mode, 'face_to_face');
    assert.equal(second!.room, 'Room 1');
    assert.equal(second!.status, 'confirmed');
    // The therapist's own calendar carries no seat ID (the office's does, for adding a payment screenshot).
    const b1 = (await owner.query<{ id: string }>("SELECT id FROM lfh.client WHERE family_name = 'B1'")).rows[0]!.id;
    assert.deepEqual(second!.confirmedSeats, [{ clientId: b1, firstName: 'Child', state: 'confirmed', linkEnded: false }]);
    assert.equal('id' in first!.unconfirmedSeats[0], false);
    assert.deepEqual(second!.unconfirmedSeats, []);
  });

  it('the day before and the day after don’t show the session (clinic-time day edges)', async () => {
    const date = freshDay();
    const appt = await makeAppointment(owner, { therapistId: staff.therapistId, child: 'A1', date, time: '00:00' });
    const shows = async (day: string) =>
      (((await cal('day', day)).body as Json).appointments as Json[]).some((a) => a.id === appt.id);
    const [y, m, d] = date.split('-').map(Number) as [number, number, number];
    const shift = (n: number) => new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
    assert.equal(await shows(date), true);
    assert.equal(await shows(shift(-1)), false);
    assert.equal(await shows(shift(1)), false);
  });

  it('time off and clinic closures come back as blocked time', async () => {
    const date = manilaDate(80);
    const off = await s.post(`${ME}/time-off`, { start: at(date, '13:00'), end: at(date, '17:00'), kind: 'training' });
    assert.equal(off.status, 201);
    await owner.query(
      "INSERT INTO lfh.clinic_closure (period, label) VALUES (tstzrange($1::timestamptz, $2::timestamptz, '[)'), 'Synthetic closure')",
      [at(date, '08:00'), at(date, '10:00')],
    );
    const blocked = ((await cal('day', date)).body as Json).blocked as Json[];
    assert.deepEqual(
      blocked.map((b) => [b.kind, b.start.slice(11, 16), b.timeOffKind, b.label]),
      [
        ['clinic_closed', '08:00', null, 'Synthetic closure'],
        ['time_off', '13:00', 'training', null],
      ],
    );
  });

  it('no calendar answer holds a link, a family name, a payment or a contact detail', async () => {
    const date = freshDay();
    const appt = await makeAppointment(owner, { therapistId: staff.therapistId, child: 'A1', date });
    await setUsualLink(owner, staff, 'https://example.invalid/j/calendar-usual-55500003301');
    await put(s, `/staff/appointments/${appt.id}/zoom-link`, { url: 'https://example.invalid/j/calendar-own-55500003302' });
    const r = await cal('month', date);
    const text = JSON.stringify(r.body);
    const mine = ((r.body as Json).appointments as Json[]).find((a) => a.id === appt.id)!;
    assert.equal(mine.ownLink, true);
    for (const never of ['example.invalid', 'calendar-usual', '55500003301', 'calendar-own', '55500003302', '/j/', 'A1', '+1555', 'payment_', 'guardian', 'date_of_birth', 'dateOfBirth']) {
      assert.ok(!text.includes(never), never);
    }
  });

  it('each calendar read writes one access-log row (SKILL.md §10.5)', async () => {
    const count = async () =>
      (await owner.query("SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND action = 'list' AND resource = 'appointment'", [staff.id])).rowCount ?? 0;
    const before = await count();
    await cal('week', manilaDate());
    assert.equal(await count(), before + 1);
  });

  it('refuses an unknown view, a bad date and extra query fields', async () => {
    assert.equal((await cal('year', manilaDate())).status, 400);
    assert.equal((await cal('day', '2027-02-30')).status, 400);
    assert.equal((await s.get(`${ME}/calendar?view=day`)).status, 400);
    assert.equal((await s.get(`${ME}/calendar?view=day&date=${manilaDate()}&therapistId=x`)).status, 400);
  });
});
