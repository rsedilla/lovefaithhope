import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import type pg from 'pg';
import { CONTROLLERS } from '../src/app.js';
import { routeRules } from '../src/common/access.js';
import { type Account, type Answer, Browser, createAccount } from './auth-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import {
  type CalendarStaff,
  type MadeAppointment,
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

// API permission test suite (CLAUDE.md), the cases Increment 2 touches, through HTTP: 3 (staff side of the Zoom
// link), 5 (one therapist never reaches another's schedule, links or clients), 10 (every new route is a staff
// route) and 14 (no full link in any log). Each test names its case. Synthetic accounts and example.invalid
// links only (SKILL.md §1.3, §12.12).

let server: TestServer;
let owner: pg.Pool;
let t1: CalendarStaff;
let t2: CalendarStaff;
let coordinator: Account;
let parent: Account;
let b1: Browser;
let b2: Browser;
let office: Browser;
let family: Browser;

const T1_USUAL = 'https://example.invalid/j/t1-usual-55500009901?pwd=synthetic-secret-t1';
const T2_USUAL = 'https://example.invalid/j/t2-usual-9902?pwd=synthetic-secret-t2';
const NIL = '00000000-0000-0000-0000-000000000000';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let confirmedOnline: MadeAppointment; // Therapist 1, child A1, online, confirmed
let pendingOnline: MadeAppointment; // Therapist 1, child B1, online, seat pending
let faceToFace: MadeAppointment; // Therapist 1, child B1, face-to-face, confirmed

before(async () => {
  startDaysAt(100);
  server = await startServer();
  owner = ownerPool();
  t1 = await createTherapist(owner);
  t2 = await createTherapist(owner);
  coordinator = await createAccount(owner, 'coordinator');
  parent = await createAccount(owner, 'parent');
  await setUsualLink(owner, t1, T1_USUAL);
  await setUsualLink(owner, t2, T2_USUAL);
  confirmedOnline = await makeAppointment(owner, { therapistId: t1.therapistId, child: 'A1', date: freshDay(), seat: 'confirmed' });
  pendingOnline = await makeAppointment(owner, { therapistId: t1.therapistId, child: 'B1', date: freshDay() });
  faceToFace = await makeAppointment(owner, {
    therapistId: t1.therapistId,
    child: 'B1',
    date: freshDay(),
    mode: 'face_to_face',
    seat: 'confirmed',
  });
  b1 = await signedIn(server, t1);
  b2 = await signedIn(server, t2);
  office = await signedIn(server, coordinator);
  family = await signedIn(server, parent);
});
after(async () => {
  await owner.end();
  await server.close();
});

const open = (b: Browser, appointmentId: string): Promise<Answer> => b.post(`/staff/appointments/${appointmentId}/zoom-link/open`);

async function joinLogCount(userId: string, appointmentId: string, outcome: string): Promise<number> {
  const r = await owner.query(
    "SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND appointment_id = $2 AND action = 'join_link' AND outcome = $3::audit.access_outcome",
    [userId, appointmentId, outcome],
  );
  return r.rowCount ?? 0;
}

/** The same Problem Details as a row that doesn't exist (§4.4): status, code, title and detail. */
function assertLooksNotFound(answer: Answer, missing: Answer, what: string): void {
  assert.equal(answer.status, 404, what);
  const pick = (a: Answer) => ({ code: a.body?.code, title: a.body?.title, detail: a.body?.detail, type: a.body?.type });
  assert.deepEqual(pick(answer), pick(missing), what);
}

describe('case 3: a Zoom link goes only to someone in the appointment (SKILL.md §7.4-7.6)', () => {
  it('case 3: the therapist of a confirmed online session gets its link, and the call is logged', async () => {
    const before = await joinLogCount(t1.id, confirmedOnline.id, 'allowed');
    const r = await open(b1, confirmedOnline.id);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body, { url: T1_USUAL });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(await joinLogCount(t1.id, confirmedOnline.id, 'allowed'), before + 1);
  });

  it('case 3: Therapist 2 gets 404 for Therapist 1’s session, the same as for no session, and the refusal is logged', async () => {
    const missing = await open(b2, NIL);
    const r = await open(b2, confirmedOnline.id);
    assertLooksNotFound(r, missing, 'open another therapist’s link');
    assert.ok(!JSON.stringify(r.body).includes('example.invalid'));
    assert.ok((await joinLogCount(t2.id, confirmedOnline.id, 'allowed')) === 0);
    const refused = await owner.query(
      "SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND appointment_id = $2 AND action = 'join_link' AND outcome <> 'allowed'",
      [t2.id, confirmedOnline.id],
    );
    assert.equal(refused.rowCount, 1, 'join_link logs the refused call too');
  });

  it('case 3: no link for a session that is not confirmed, nor for a face-to-face one, even to its own therapist', async () => {
    assert.equal((await open(b1, pendingOnline.id)).status, 404);
    assert.equal((await open(b1, faceToFace.id)).status, 404);
    assert.equal((await open(office, pendingOnline.id)).status, 404);
  });

  it('case 3: a coordinator may open the link of any confirmed online session', async () => {
    const r = await open(office, confirmedOnline.id);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { url: T1_USUAL });
  });

  it('case 3: a parent gets no link from any staff route (403), also for their own child’s session', async () => {
    for (const path of [
      `/staff/appointments/${confirmedOnline.id}/zoom-link/open`,
      `/staff/therapists/${t1.therapistId}/zoom-link/open`,
      '/staff/therapists/me/zoom-link/open',
    ]) {
      const r = await family.post(path);
      assert.equal(r.status, 403, path);
      assert.ok(!JSON.stringify(r.body).includes('example.invalid'));
    }
    assert.equal((await family.get(`/staff/appointments/${confirmedOnline.id}/zoom-link`)).status, 403);
  });

  it('case 3: Therapist 2 can’t open or read Therapist 1’s usual link; "me" is always their own', async () => {
    const missing = await b2.post(`/staff/therapists/${NIL}/zoom-link/open`);
    assertLooksNotFound(await b2.post(`/staff/therapists/${t1.therapistId}/zoom-link/open`), missing, 'open');
    assert.deepEqual((await b2.post('/staff/therapists/me/zoom-link/open')).body, { url: T2_USUAL });
    const denied = await owner.query(
      "SELECT 1 FROM audit.access_log WHERE actor_user_id = $1 AND resource = 'meeting_url' AND action = 'view' AND outcome = 'denied'",
      [t2.id],
    );
    assert.ok((denied.rowCount ?? 0) >= 2, 'refused opens are logged');
  });

  it('case 3: only the two "open" routes ever answer with a link; every other schedule answer holds none', async () => {
    const own = 'https://example.invalid/j/own-link-55500007781?pwd=synthetic-secret-own';
    const answers: Answer[] = [
      await put(b1, `/staff/appointments/${pendingOnline.id}/zoom-link`, { url: own }),
      await b1.get(`/staff/appointments/${pendingOnline.id}/zoom-link`),
      await b1.get(`/staff/appointments/${confirmedOnline.id}/zoom-link`),
      await b1.get('/staff/therapists/me/zoom-link'),
      await put(b1, '/staff/therapists/me/zoom-link', { url: T1_USUAL }),
      await b1.get(`/staff/therapists/me/calendar?view=month&date=${confirmedOnline.start.slice(0, 10)}`),
      await office.get(`/staff/therapists/${t1.therapistId}/zoom-link`),
      await office.get(`/staff/appointments/${pendingOnline.id}/zoom-link`),
      await del(b1, `/staff/appointments/${pendingOnline.id}/zoom-link`),
    ];
    for (const a of answers) {
      assert.equal(a.status, 200, JSON.stringify(a.body));
      const text = JSON.stringify(a.body);
      for (const never of ['t1-usual', '55500009901', 'own-link', '55500007781', 'synthetic-secret', 'pwd', '/j/', 'https://']) {
        assert.ok(!text.includes(never), `${never} in ${text.slice(0, 80)}`);
      }
    }
  });
});

describe('case 5: Therapist 2 never reaches Therapist 1’s schedule, links or clients (SKILL.md §4.2, §4.4)', () => {
  const day = (): string => confirmedOnline.start.slice(0, 10);

  it('case 5: every read of Therapist 1’s rows answers like "not found"', async () => {
    const period = `start=${encodeURIComponent(at(day(), '00:00'))}&end=${encodeURIComponent(at(day(), '23:59'))}`;
    const reads = [
      'weekly-hours',
      'time-off',
      `time-off/conflicts?${period}`,
      'zoom-link',
      `calendar?view=day&date=${day()}`,
      `calendar?view=week&date=${day()}`,
      `calendar?view=month&date=${day()}`,
    ];
    for (const tail of reads) {
      const missing = await b2.get(`/staff/therapists/${NIL}/${tail}`);
      const r = await b2.get(`/staff/therapists/${t1.therapistId}/${tail}`);
      assertLooksNotFound(r, missing, tail);
      assert.ok(!JSON.stringify(r.body).includes('Child'), tail);
    }
    const missing = await b2.get(`/staff/appointments/${NIL}/zoom-link`);
    for (const appt of [confirmedOnline, pendingOnline, faceToFace]) {
      assertLooksNotFound(await b2.get(`/staff/appointments/${appt.id}/zoom-link`), missing, 'appointment link info');
    }
  });

  it('case 5: every write to Therapist 1’s rows answers like "not found" and changes nothing', async () => {
    const off = await b1.post('/staff/therapists/me/time-off', { start: at(manilaDate(90), '08:00'), end: at(manilaDate(90), '12:00'), kind: 'leave' });
    assert.equal(off.status, 201);
    const snapshot = async () =>
      (
        await owner.query<{ s: string }>(
          `SELECT md5(coalesce((SELECT string_agg(h::text, '|' ORDER BY h.id) FROM lfh.therapist_weekly_hours h WHERE h.therapist_id = $1), '')
                   || coalesce((SELECT string_agg(o::text, '|' ORDER BY o.id) FROM lfh.therapist_time_off o WHERE o.therapist_id = $1), '')
                   || coalesce((SELECT string_agg(m::text, '|' ORDER BY m.id) FROM lfh.meeting_link m
                                WHERE m.therapist_id = $1
                                   OR m.appointment_id IN (SELECT a.id FROM lfh.appointment a WHERE a.therapist_id = $1)), '')) AS s`,
          [t1.therapistId],
        )
      ).rows[0]!.s;
    const before = await snapshot();
    const base = `/staff/therapists/${t1.therapistId}`;
    const link = { url: 'https://example.invalid/j/t2-tries-6601' };
    const writes: Answer[] = [
      await put(b2, `${base}/weekly-hours/1`, { blocks: [], startingOn: manilaDate() }),
      await put(b2, `${base}/weekly-hours/2`, { blocks: [{ start: '08:00', end: '09:00', online: true, faceToFace: true }], startingOn: manilaDate() }),
      await b2.post(`${base}/time-off`, { start: at(manilaDate(91), '08:00'), end: at(manilaDate(91), '12:00'), kind: 'leave' }),
      await del(b2, `${base}/time-off/${(off.body as Json).id}`),
      await put(b2, `${base}/zoom-link`, link),
      await put(b2, `/staff/appointments/${confirmedOnline.id}/zoom-link`, link),
      await put(b2, `/staff/appointments/${pendingOnline.id}/zoom-link`, link),
      await del(b2, `/staff/appointments/${confirmedOnline.id}/zoom-link`),
    ];
    for (const w of writes) {
      assert.equal(w.status, 404, JSON.stringify(w.body));
      assert.equal(w.body?.code, 'not_found');
    }
    assert.equal(await snapshot(), before);
  });

  it('case 5: Therapist 2 can’t remove Therapist 1’s time off through their own path either', async () => {
    const off = await b1.post('/staff/therapists/me/time-off', { start: at(manilaDate(93), '08:00'), end: at(manilaDate(93), '12:00'), kind: 'leave' });
    const r = await del(b2, `/staff/therapists/me/time-off/${(off.body as Json).id}`);
    assert.equal(r.status, 404);
    const still = await owner.query('SELECT 1 FROM lfh.therapist_time_off WHERE id = $1', [(off.body as Json).id]);
    assert.equal(still.rowCount, 1);
  });

  it('case 5: Therapist 2’s own calendar and conflict list hold none of Therapist 1’s sessions or clients', async () => {
    for (const view of ['day', 'week', 'month']) {
      const r = await b2.get(`/staff/therapists/me/calendar?view=${view}&date=${day()}`);
      assert.equal(r.status, 200);
      assert.deepEqual((r.body as Json).appointments, [], view);
      assert.equal((r.body as Json).therapist.id, t2.therapistId);
    }
    const period = `start=${encodeURIComponent(at(day(), '00:00'))}&end=${encodeURIComponent(at(day(), '23:59'))}`;
    assert.deepEqual(((await b2.get(`/staff/therapists/me/time-off/conflicts?${period}`)).body as Json).conflicts, []);
    // Time off over Therapist 1's booked day: Therapist 2's answer lists no session of Therapist 1.
    const off = await b2.post('/staff/therapists/me/time-off', { start: at(day(), '00:00'), end: at(day(), '23:59'), kind: 'leave' });
    assert.equal(off.status, 201);
    assert.deepEqual((off.body as Json).conflicts, []);
  });

  it('case 5: a client who has only a cancelled seat with a therapist is no longer named to them (§16.23 interim)', async () => {
    const date = freshDay();
    const appt = await makeAppointment(owner, { therapistId: t2.therapistId, child: 'A1', date, seat: 'cancelled' });
    const r = await b2.get(`/staff/therapists/me/calendar?view=day&date=${date}`);
    const mine = ((r.body as Json).appointments as Json[]).find((a) => a.id === appt.id);
    assert.ok(mine, 'the therapist still sees their own appointment');
    const seatId = (await owner.query<{ id: string }>('SELECT id FROM lfh.appointment_participant WHERE appointment_id = $1', [appt.id])).rows[0]!.id;
    // No seat ID for a therapist, not even of a seat it can't open (otherSeats); the office gets it (ADR 0047).
    assert.deepEqual(mine.otherSeats, [{ clientId: null, firstName: null, state: 'cancelled', linkEnded: null }]);
    assert.ok(!JSON.stringify(r.body).includes('Child'));
    assert.ok(!JSON.stringify(r.body).includes(seatId), 'the seat ID is nowhere in the therapist’s answer');
    const forOffice = await office.get(`/staff/therapists/${t2.therapistId}/calendar?view=day&date=${date}`);
    const theirs = ((forOffice.body as Json).appointments as Json[]).find((a) => a.id === appt.id);
    assert.deepEqual(theirs?.otherSeats.map((s: Json) => [s.id, s.state]), [[seatId, 'cancelled']], 'the office gets the seat ID');
  });

  it('case 5: a therapist’s calendar carries no seat ID at all, for any seat group', async () => {
    for (const [b, path] of [
      [b1, `/staff/therapists/me/calendar?view=month&date=${day()}`],
      [b2, `/staff/therapists/me/calendar?view=month&date=${day()}`],
    ] as const) {
      const r = await b.get(path);
      assert.equal(r.status, 200);
      const seats = ((r.body as Json).appointments as Json[]).flatMap((a) => [...a.confirmedSeats, ...a.unconfirmedSeats, ...a.otherSeats]);
      assert.ok(seats.every((s: Json) => !('id' in s)), JSON.stringify(seats));
    }
    const all = ((await office.get(`/staff/therapists/${t1.therapistId}/calendar?view=month&date=${day()}`)).body as Json).appointments as Json[];
    const officeSeats = all.flatMap((a) => [...a.confirmedSeats, ...a.unconfirmedSeats, ...a.otherSeats]);
    assert.ok(officeSeats.length > 0 && officeSeats.every((s: Json) => typeof s.id === 'string'), 'the office gets every seat ID');
  });

  it('case 5: the list of therapists holds only one’s own row for a therapist, every therapist for the office', async () => {
    const mine = await b2.get('/staff/therapists');
    assert.equal(mine.status, 200);
    assert.deepEqual((mine.body as Json).therapists, [{ id: t2.therapistId, displayName: t2.displayName, mine: true }]);
    const all = ((await office.get('/staff/therapists')).body as Json).therapists as Json[];
    assert.ok(all.some((t) => t.id === t1.therapistId) && all.some((t) => t.id === t2.therapistId));
    assert.ok(all.every((t) => t.mine === false));
    assert.deepEqual(Object.keys(all[0]!).sort(), ['displayName', 'id', 'mine'], 'no email, no user ID');
    assert.equal((await family.get('/staff/therapists')).status, 403);
  });

  it('case 5: a coordinator and an admin reach any therapist’s schedule by ID', async () => {
    const r = await office.get(`/staff/therapists/${t1.therapistId}/calendar?view=day&date=${day()}`);
    assert.equal(r.status, 200);
    assert.equal(((r.body as Json).appointments as Json[]).length, 1);
    assert.equal((await office.get(`/staff/therapists/${t1.therapistId}/weekly-hours`)).status, 200);
    assert.equal((await office.get(`/staff/therapists/${t1.therapistId}/time-off`)).status, 200);
    const admin = await signedIn(server, await createAccount(owner, 'admin'));
    assert.equal((await admin.get(`/staff/therapists/${t1.therapistId}/zoom-link`)).status, 200);
  });
});

describe('case 5 and 14: a refused look at sessions is in the access log, with no link (SKILL.md §10.5, §7.8)', () => {
  interface AccessRow {
    action: string;
    resource: string;
    appointment_id: string | null;
    outcome: string;
    request_id: string | null;
    text: string;
  }

  /** The access-log rows one call left for one actor: everything after `fromId`. */
  async function rowsOf(userId: string, call: () => Promise<Answer>): Promise<{ answer: Answer; rows: AccessRow[] }> {
    const from = (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.access_log')).rows[0]!.id;
    const answer = await call();
    const r = await owner.query<AccessRow>(
      `SELECT a.action::text, a.resource::text, a.appointment_id, a.outcome::text, a.request_id, a::text AS text
       FROM audit.access_log a WHERE a.actor_user_id = $1 AND a.id > $2 ORDER BY a.id`,
      [userId, from],
    );
    return { answer, rows: r.rows };
  }

  function assertOneRow(rows: AccessRow[], want: { action: string; appointmentId: string | null; outcome: string }, what: string): void {
    assert.equal(rows.length, 1, `${what}: one access-log row, got ${rows.length}`);
    const row = rows[0]!;
    assert.deepEqual(
      { action: row.action, resource: row.resource, appointmentId: row.appointment_id, outcome: row.outcome },
      { resource: 'appointment', ...want },
      what,
    );
    assert.ok(row.request_id, `${what}: the row names the request`);
    for (const never of ['example.invalid', 'https://', 'pwd', '/j/', 'synthetic-secret', 'Child']) {
      assert.ok(!row.text.includes(never), `${what}: the access log holds ${never}`);
    }
  }

  const day = (): string => confirmedOnline.start.slice(0, 10);
  const period = (): string => `start=${encodeURIComponent(at(day(), '00:00'))}&end=${encodeURIComponent(at(day(), '23:59'))}`;

  it('case 5: Therapist 2 asking for Therapist 1’s appointment link leaves one denied row; so does an ID that does not exist', async () => {
    const theirs = await rowsOf(t2.id, () => b2.get(`/staff/appointments/${confirmedOnline.id}/zoom-link`));
    const missing = await rowsOf(t2.id, () => b2.get(`/staff/appointments/${NIL}/zoom-link`));
    assertLooksNotFound(theirs.answer, missing.answer, 'appointment link');
    assertOneRow(theirs.rows, { action: 'view', appointmentId: confirmedOnline.id, outcome: 'denied' }, 'not yours');
    assertOneRow(missing.rows, { action: 'view', appointmentId: NIL, outcome: 'denied' }, 'does not exist');
  });

  it('case 5: Therapist 2 asking for Therapist 1’s calendar leaves one denied row; so does an ID that does not exist', async () => {
    const theirs = await rowsOf(t2.id, () => b2.get(`/staff/therapists/${t1.therapistId}/calendar?view=day&date=${day()}`));
    const missing = await rowsOf(t2.id, () => b2.get(`/staff/therapists/${NIL}/calendar?view=day&date=${day()}`));
    assertLooksNotFound(theirs.answer, missing.answer, 'calendar');
    assertOneRow(theirs.rows, { action: 'list', appointmentId: null, outcome: 'denied' }, 'not yours');
    assertOneRow(missing.rows, { action: 'list', appointmentId: null, outcome: 'denied' }, 'does not exist');
  });

  it('case 5: Therapist 2 asking for Therapist 1’s conflicts leaves one denied row; so does an ID that does not exist', async () => {
    const theirs = await rowsOf(t2.id, () => b2.get(`/staff/therapists/${t1.therapistId}/time-off/conflicts?${period()}`));
    const missing = await rowsOf(t2.id, () => b2.get(`/staff/therapists/${NIL}/time-off/conflicts?${period()}`));
    assertLooksNotFound(theirs.answer, missing.answer, 'conflicts');
    assertOneRow(theirs.rows, { action: 'list', appointmentId: null, outcome: 'denied' }, 'not yours');
    assertOneRow(missing.rows, { action: 'list', appointmentId: null, outcome: 'denied' }, 'does not exist');
  });

  it('case 5: time off Therapist 2 tries to add for Therapist 1 leaves one denied row and no time off', async () => {
    const body = { start: at(manilaDate(97), '08:00'), end: at(manilaDate(97), '12:00'), kind: 'leave' };
    const count = async (): Promise<number> =>
      (await owner.query('SELECT 1 FROM lfh.therapist_time_off WHERE therapist_id = $1', [t1.therapistId])).rowCount ?? 0;
    const before = await count();
    const { answer, rows } = await rowsOf(t2.id, () => b2.post(`/staff/therapists/${t1.therapistId}/time-off`, body));
    assert.equal(answer.status, 404);
    assert.equal(answer.body?.code, 'not_found');
    assertOneRow(rows, { action: 'list', appointmentId: null, outcome: 'denied' }, 'add time off');
    assert.equal(await count(), before);
  });

  it('an account with no calendar asking for its own calendar gets 404 not_on_calendar and one not_found row', async () => {
    const { answer, rows } = await rowsOf(coordinator.id, () => office.get(`/staff/therapists/me/calendar?view=day&date=${day()}`));
    assert.equal(answer.status, 404);
    assert.equal(answer.body?.code, 'not_on_calendar');
    assertOneRow(rows, { action: 'list', appointmentId: null, outcome: 'not_found' }, 'no calendar');
  });

  it('case 14: saving and removing a session’s own link each leave one row with the appointment and no link', async () => {
    const path = `/staff/appointments/${pendingOnline.id}/zoom-link`;
    const own = 'https://example.invalid/j/own-4471?pwd=synthetic-secret-logged';
    const saved = await rowsOf(t1.id, () => put(b1, path, { url: own }));
    assert.equal(saved.answer.status, 200, JSON.stringify(saved.answer.body));
    assert.deepEqual((saved.answer.body as Json).clients, ['Child'], 'the answer names the child, so it is a view');
    assertOneRow(saved.rows, { action: 'view', appointmentId: pendingOnline.id, outcome: 'allowed' }, 'PUT');
    const removed = await rowsOf(t1.id, () => del(b1, path));
    assert.equal(removed.answer.status, 200);
    assertOneRow(removed.rows, { action: 'view', appointmentId: pendingOnline.id, outcome: 'allowed' }, 'DELETE');
  });

  it('case 5 and 14: Therapist 2’s PUT and DELETE on Therapist 1’s session each leave one denied row and no link', async () => {
    const path = `/staff/appointments/${confirmedOnline.id}/zoom-link`;
    const tried = await rowsOf(t2.id, () => put(b2, path, { url: 'https://example.invalid/j/t2-tries-6602?pwd=synthetic-secret-t2' }));
    assert.equal(tried.answer.status, 404);
    assertOneRow(tried.rows, { action: 'view', appointmentId: confirmedOnline.id, outcome: 'denied' }, 'PUT');
    const removed = await rowsOf(t2.id, () => del(b2, path));
    assert.equal(removed.answer.status, 404);
    assertOneRow(removed.rows, { action: 'view', appointmentId: confirmedOnline.id, outcome: 'denied' }, 'DELETE');
    const missing = await rowsOf(t2.id, () => del(b2, `/staff/appointments/${NIL}/zoom-link`));
    assertLooksNotFound(removed.answer, missing.answer, 'DELETE');
    assertOneRow(missing.rows, { action: 'view', appointmentId: NIL, outcome: 'denied' }, 'DELETE, does not exist');
    const links = await owner.query('SELECT 1 FROM lfh.meeting_link WHERE appointment_id = $1', [confirmedOnline.id]);
    assert.equal(links.rowCount, 0, 'nothing was saved');
  });

  it('a save the API refuses (400, 409) answers with no session and leaves no row', async () => {
    const bad = await rowsOf(t1.id, () => put(b1, `/staff/appointments/${confirmedOnline.id}/zoom-link`, { url: 'http://example.invalid/j/1' }));
    assert.equal(bad.answer.status, 400);
    assert.equal(bad.rows.length, 0);
    const closed = await rowsOf(t1.id, () => put(b1, `/staff/appointments/${faceToFace.id}/zoom-link`, { url: 'https://example.invalid/j/1' }));
    assert.equal(closed.answer.status, 409);
    assert.ok(!JSON.stringify(closed.answer.body).includes('Child'));
    assert.equal(closed.rows.length, 0);
  });
});

describe('case 10: the schedule routes are staff routes (SKILL.md §3.13, §4.3)', () => {
  // permissions-auth.test.ts sends a parent, a step-1 staff session and no session to every staff route it
  // finds. This checks that the routes of this increment are in that list, so none can be missed.
  it('case 10: every schedule route is listed as a staff route', () => {
    const staffRoutes = routeRules(CONTROLLERS)
      .filter((r) => r.path.startsWith('/staff/'))
      .map((r) => `${RequestMethod[r.method]} ${r.path}`);
    for (const route of [
      'GET /staff/therapists',
      'GET /staff/therapists/:therapistId/weekly-hours',
      'PUT /staff/therapists/:therapistId/weekly-hours/:isoWeekday',
      'GET /staff/therapists/:therapistId/time-off',
      'GET /staff/therapists/:therapistId/time-off/conflicts',
      'POST /staff/therapists/:therapistId/time-off',
      'DELETE /staff/therapists/:therapistId/time-off/:timeOffId',
      'GET /staff/therapists/:therapistId/zoom-link',
      'PUT /staff/therapists/:therapistId/zoom-link',
      'POST /staff/therapists/:therapistId/zoom-link/open',
      'GET /staff/therapists/:therapistId/calendar',
      'GET /staff/appointments/:appointmentId/zoom-link',
      'PUT /staff/appointments/:appointmentId/zoom-link',
      'DELETE /staff/appointments/:appointmentId/zoom-link',
      'POST /staff/appointments/:appointmentId/zoom-link/open',
    ]) {
      assert.ok(staffRoutes.includes(route), route);
    }
  });

  it('case 10: a parent and a step-1 staff session are refused before any schedule work, with real IDs too', async () => {
    const stepOne = new Browser(server);
    await stepOne.signIn(t1.email);
    const calls: [string, string, unknown?][] = [
      ['GET', `/staff/therapists/${t1.therapistId}/calendar?view=day&date=${manilaDate()}`],
      ['GET', '/staff/therapists/me/weekly-hours'],
      ['PUT', '/staff/therapists/me/zoom-link', { url: 'https://example.invalid/j/never-1' }],
      ['POST', '/staff/therapists/me/time-off', { start: at(manilaDate(95), '08:00'), end: at(manilaDate(95), '12:00'), kind: 'leave' }],
      ['POST', `/staff/appointments/${confirmedOnline.id}/zoom-link/open`],
    ];
    for (const [method, path, body] of calls) {
      const asParent = await family.request(method, path, body);
      assert.equal(asParent.status, 403, `${method} ${path}`);
      const half = await stepOne.request(method, path, body);
      assert.equal(half.status, 401, `${method} ${path}`);
      assert.equal(half.body?.code, 'second_factor_required');
      const nobody = await new Browser(server).request(method, path, body);
      assert.equal(nobody.status, 401, `${method} ${path}`);
    }
    const link = await owner.query<{ url: string }>('SELECT url FROM lfh.meeting_link WHERE therapist_id = $1', [t1.therapistId]);
    assert.equal(link.rows[0]!.url, T1_USUAL);
  });
});

describe('case 14: no log or audit row holds a full Zoom link (SKILL.md §7.8, §7.11, §10.6)', () => {
  it('case 14: saving, reading and opening links leaves host + fingerprint only', async () => {
    const staff = await createTherapist(owner);
    const s = await signedIn(server, staff);
    const appt = await makeAppointment(owner, { therapistId: staff.therapistId, child: 'A1', date: freshDay(), seat: 'confirmed' });
    const logStart = server.logs.length;
    const maxId = async (table: 'audit.change_log' | 'audit.access_log'): Promise<string> =>
      table === 'audit.change_log'
        ? (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.change_log')).rows[0]!.id
        : (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.access_log')).rows[0]!.id;
    const changeFrom = await maxId('audit.change_log');
    const accessFrom = await maxId('audit.access_log');

    const usualA = 'https://example.invalid/j/55501234001?pwd=LeakCheckUsualAlpha';
    const usualB = 'https://example.invalid/j/55501234002?pwd=LeakCheckUsualBravo';
    const own = 'https://example.invalid/j/55501234003?pwd=LeakCheckOwnCharlie';
    const refused = 'http://example.invalid/j/55501234004?pwd=LeakCheckRefusedDelta';
    assert.equal((await put(s, '/staff/therapists/me/zoom-link', { url: usualA })).status, 200);
    assert.equal((await put(s, '/staff/therapists/me/zoom-link', { url: usualB })).status, 200);
    assert.equal((await put(s, '/staff/therapists/me/zoom-link', { url: refused })).status, 400);
    assert.equal((await put(s, `/staff/appointments/${appt.id}/zoom-link`, { url: own })).status, 200);
    assert.equal((await put(s, `/staff/appointments/${appt.id}/zoom-link`, { url: refused })).status, 400);
    assert.equal((await s.post('/staff/therapists/me/zoom-link/open')).status, 200);
    assert.equal((await s.post(`/staff/appointments/${appt.id}/zoom-link/open`)).status, 200);
    assert.equal((await s.get(`/staff/appointments/${appt.id}/zoom-link`)).status, 200);
    assert.equal((await del(s, `/staff/appointments/${appt.id}/zoom-link`)).status, 200);
    assert.equal((await b2.post(`/staff/appointments/${appt.id}/zoom-link/open`)).status, 404);
    await s.get(`/staff/therapists/me/calendar?view=day&date=${appt.start.slice(0, 10)}`);

    const secrets = ['55501234', 'LeakCheck', 'pwd=', '/j/'];
    const logText = server.logs.slice(logStart).join('\n');
    assert.ok(logText.length > 0, 'the requests were logged');
    for (const value of [...secrets, staff.displayName, staff.email, 'Child']) {
      assert.ok(!logText.includes(value), `API logs hold ${value}`);
    }

    const changes = await owner.query<{ row: string }>(
      "SELECT coalesce(old_row::text, '') || coalesce(new_row::text, '') AS row FROM audit.change_log WHERE id > $1",
      [changeFrom],
    );
    assert.ok((changes.rowCount ?? 0) >= 4, 'the link changes were written to the change log');
    const changeText = changes.rows.map((r) => r.row).join('\n');
    for (const value of secrets) {
      assert.ok(!changeText.includes(value), `the change log holds ${value}`);
    }
    assert.match(changeText, /"host": ?"example\.invalid"/);
    assert.match(changeText, /"sha256_12": ?"[0-9a-f]{12}"/);

    const access = await owner.query<{ row: string }>('SELECT a::text AS row FROM audit.access_log a WHERE a.id > $1', [accessFrom]);
    assert.ok((access.rowCount ?? 0) >= 4, 'link opens and reads were written to the access log');
    const accessText = access.rows.map((r) => r.row).join('\n');
    for (const value of [...secrets, 'example.invalid']) {
      assert.ok(!accessText.includes(value), `the access log holds ${value}`);
    }

    const queued = await owner.query<{ row: string }>('SELECT n::text AS row FROM lfh.notification n');
    const queuedText = queued.rows.map((r) => r.row).join('\n');
    for (const value of secrets) {
      assert.ok(!queuedText.includes(value), `the outbox holds ${value}`);
    }
  });
});
