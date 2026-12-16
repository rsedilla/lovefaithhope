import type pg from 'pg';
import { type Account, Browser, type Role, createAccount } from './auth-kit.js';
import type { TestServer } from './helpers.js';

// Synthetic fixtures for the schedule tests (SKILL.md §1.3): staff accounts that are on the calendar, and
// appointments for the seeded children A1 and B1 (db/seeds/0001_test_cast.sql). Booking itself is Increment 3,
// so appointments are written on the owner login, as the seed does. Links are example.invalid only (§12.12).

export interface CalendarStaff extends Account {
  readonly therapistId: string;
}

/** A staff account with a therapist row that delivers every booking type. */
export async function createTherapist(owner: pg.Pool, role: Exclude<Role, 'parent'> = 'therapist'): Promise<CalendarStaff> {
  const account = await createAccount(owner, role, { recoveryCodes: 12 });
  const t = await owner.query<{ id: string }>(
    'INSERT INTO lfh.therapist (user_id, display_name) VALUES ($1, $2) RETURNING id',
    [account.id, account.displayName],
  );
  const therapistId = t.rows[0]!.id;
  await owner.query(
    'INSERT INTO lfh.therapist_booking_type (therapist_id, booking_type_id) SELECT $1, b.id FROM lfh.booking_type b',
    [therapistId],
  );
  return { ...account, therapistId };
}

export async function signedIn(server: TestServer, account: Account): Promise<Browser> {
  const b = new Browser(server);
  await b.signInFully(account);
  return b;
}

/** YYYY-MM-DD in clinic time, `days` from today. */
export function manilaDate(days = 0): string {
  const now = new Date(Date.now() + 8 * 3_600_000 + days * 86_400_000);
  return now.toISOString().slice(0, 10);
}

/** An instant on the wire: clinic wall clock with its offset (§11.1). The Philippines keeps +08:00 all year. */
export function at(date: string, time: string): string {
  return `${date}T${time}:00+08:00`;
}

/**
 * The start of a clinic hour, more than `hours - 1` and at most `hours` hours from now. For a time compared with a
 * window in hours: "tomorrow at HH:MM" is a different number of hours away at each time of day, this is not.
 */
export function hoursAhead(hours: number): string {
  const clinic = new Date(Date.now() + (8 + hours) * 3_600_000).toISOString();
  return at(clinic.slice(0, 10), `${clinic.slice(11, 13)}:00`);
}

// Each appointment gets its own day, so the seeded children never overlap themselves (§6.3). Test files run as
// separate processes on one database, so each file starts from its own first day.
let nextDay = 20;
export function startDaysAt(first: number): void {
  nextDay = first;
}
export function freshDay(): string {
  nextDay += 1;
  return manilaDate(nextDay);
}

export interface MadeAppointment {
  readonly id: string;
  readonly start: string;
  readonly end: string;
}

/**
 * One Speech Therapy session for a seeded child, one hour long, written on the owner login. `seat` is the
 * seat's status afterwards: `confirmed` also confirms the appointment (DM 3.2a).
 */
export async function makeAppointment(
  owner: pg.Pool,
  opts: {
    therapistId: string;
    child: 'A1' | 'B1';
    date: string;
    time?: string;
    mode?: 'online' | 'face_to_face';
    seat?: 'pending' | 'confirmed' | 'cancelled';
  },
): Promise<MadeAppointment> {
  const mode = opts.mode ?? 'online';
  const start = at(opts.date, opts.time ?? '14:00');
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const a = await c.query<{ id: string; end_at: Date }>(
      `INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
       SELECT b.id, $1, $2::lfh.session_mode,
              CASE WHEN $2 = 'face_to_face' THEN (SELECT r.id FROM lfh.room r ORDER BY r.name LIMIT 1) END,
              tstzrange($3::timestamptz, $3::timestamptz + interval '60 minutes'),
              (SELECT u.id FROM lfh.app_user u WHERE u.email = 'coordinator@example.invalid')
       FROM lfh.booking_type b WHERE b.code = 'speech_therapy'
       RETURNING id, upper(slot) AS end_at`,
      [opts.therapistId, mode, start],
    );
    const id = a.rows[0]!.id;
    await c.query(
      `INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
       SELECT $1, cl.id, tc.guardian_id, (SELECT u.id FROM lfh.app_user u WHERE u.email = 'coordinator@example.invalid'),
              CASE WHEN $3 = 'online' THEN tc.id END
       FROM lfh.client cl
       JOIN lfh.telepractice_consent tc ON tc.client_id = cl.id
       JOIN lfh.booking_type b ON b.id = tc.booking_type_id AND b.code = 'speech_therapy'
       WHERE cl.family_name = $2`,
      [id, opts.child, mode],
    );
    await c.query('COMMIT');
    if (opts.seat === 'confirmed') {
      await owner.query("UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE appointment_id = $1", [id]);
    } else if (opts.seat === 'cancelled') {
      await owner.query(
        "UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE appointment_id = $1",
        [id],
      );
    }
    return { id, start, end: new Date(a.rows[0]!.end_at).toISOString() };
  } catch (error) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

export async function appointmentStatus(owner: pg.Pool, id: string): Promise<string> {
  const r = await owner.query<{ status: string }>('SELECT status::text AS status FROM lfh.appointment WHERE id = $1', [id]);
  return r.rows[0]!.status;
}

/** The therapist's usual link, written on the owner login (as the seed does). */
export async function setUsualLink(owner: pg.Pool, staff: CalendarStaff, url: string): Promise<void> {
  await owner.query(
    `INSERT INTO lfh.meeting_link (therapist_id, url, updated_by_user_id) VALUES ($1, $2, $3)
     ON CONFLICT (therapist_id) DO UPDATE SET url = EXCLUDED.url`,
    [staff.therapistId, url, staff.id],
  );
}

export const put = (b: Browser, path: string, body: unknown) => b.request('PUT', path, body);
export const del = (b: Browser, path: string) => b.request('DELETE', path, {});
