import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { PASSWORD, type StaffAccount, createStaff, sql, totpNow } from './account-kit';

// Synthetic fixtures for the schedule browser tests (SKILL.md §1.3): therapists, hours, example.invalid links,
// time off, and sessions for the seeded children A1 and B1 (db/seeds/0001_test_cast.sql). Booking is a later
// increment, so sessions are written on the owner login, as the seed does. Values go in as psql variables.

export interface TherapistAccount extends StaffAccount {
  readonly therapistId: string;
}

/** A staff account that is on the calendar (a therapist row that delivers every booking type). */
export async function createTherapist(
  role: 'admin' | 'coordinator' | 'therapist' = 'therapist',
  name = 'Liza T. (synthetic)',
): Promise<TherapistAccount> {
  const staff = await createStaff(role);
  sql(`UPDATE lfh.app_user SET display_name = :'name' WHERE id = :'id';`, { id: staff.id, name });
  const therapistId = sql(`INSERT INTO lfh.therapist (user_id, display_name) VALUES (:'id', :'name') RETURNING id;`, {
    id: staff.id,
    name,
  });
  sql(`INSERT INTO lfh.therapist_booking_type (therapist_id, booking_type_id) SELECT :'t'::uuid, b.id FROM lfh.booking_type b;`, {
    t: therapistId,
  });
  return { ...staff, displayName: name, therapistId };
}

/** Monday to Friday 9:00–12:00 and 1:00–5:00 PM (online and face-to-face), Saturday 9:00–12:00 online only. */
export function setUsualHours(t: TherapistAccount): void {
  sql(
    `INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, allows_online, allows_face_to_face, valid_from)
     SELECT :'t'::uuid, d, s::time, e::time, true, true, date '2026-01-01'
     FROM generate_series(1, 5) AS d CROSS JOIN (VALUES ('09:00', '12:00'), ('13:00', '17:00')) AS v(s, e)
     UNION ALL SELECT :'t'::uuid, 6, time '09:00', time '12:00', true, false, date '2026-01-01';`,
    { t: t.therapistId },
  );
}

export function setUsualLink(t: TherapistAccount, url: string): void {
  sql(
    `INSERT INTO lfh.meeting_link (therapist_id, url, updated_by_user_id) VALUES (:'t', :'url', :'u')
     ON CONFLICT (therapist_id) DO UPDATE SET url = EXCLUDED.url;`,
    { t: t.therapistId, url, u: t.id },
  );
}

export function addTimeOff(t: TherapistAccount, start: string, end: string, kind: 'leave' | 'training' | 'holiday' | 'other'): void {
  sql(
    `INSERT INTO lfh.therapist_time_off (therapist_id, period, kind, created_by_user_id)
     VALUES (:'t', tstzrange(:'s'::timestamptz, :'e'::timestamptz, '[)'), :'k', :'u');`,
    { t: t.therapistId, s: start, e: end, k: kind, u: t.id },
  );
}

/** One 60-minute Speech Therapy session for a seeded child. `seat` is the seat's status afterwards. */
export function addSession(
  t: TherapistAccount,
  o: { child: 'A1' | 'B1'; date: string; time: string; mode?: 'online' | 'face_to_face'; seat?: 'pending' | 'confirmed' | 'cancelled' },
): string {
  const mode = o.mode ?? 'online';
  const id = sql(
    `WITH co AS (SELECT id FROM lfh.app_user WHERE email = 'coordinator@example.invalid'),
          a AS (INSERT INTO lfh.appointment (booking_type_id, therapist_id, mode, room_id, slot, created_by_user_id)
                SELECT b.id, :'t'::uuid, :'mode'::lfh.session_mode,
                       CASE WHEN :'mode' = 'face_to_face' THEN (SELECT r.id FROM lfh.room r ORDER BY r.name LIMIT 1) END,
                       tstzrange(:'start'::timestamptz, :'start'::timestamptz + interval '60 minutes'), co.id
                FROM lfh.booking_type b, co WHERE b.code = 'speech_therapy' RETURNING id),
          p AS (INSERT INTO lfh.appointment_participant (appointment_id, client_id, guardian_id, booked_by_user_id, telepractice_consent_id)
                SELECT a.id, cl.id, tc.guardian_id, co.id, CASE WHEN :'mode' = 'online' THEN tc.id END
                FROM a CROSS JOIN co CROSS JOIN lfh.client cl
                JOIN lfh.telepractice_consent tc ON tc.client_id = cl.id
                JOIN lfh.booking_type b ON b.id = tc.booking_type_id AND b.code = 'speech_therapy'
                WHERE cl.family_name = :'child' RETURNING id)
     SELECT a.id FROM a, p;`,
    { t: t.therapistId, mode, start: `${o.date}T${o.time}:00+08:00`, child: o.child },
  );
  if (o.seat === 'confirmed') sql(`UPDATE lfh.appointment_participant SET status = 'confirmed' WHERE appointment_id = :'id';`, { id });
  if (o.seat === 'cancelled') {
    sql(`UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE appointment_id = :'id';`, { id });
    sql(`UPDATE lfh.appointment SET status = 'cancelled' WHERE id = :'id' AND status <> 'cancelled';`, { id });
  }
  return id;
}

/** YYYY-MM-DD in clinic time, `days` from today. */
export function manilaDate(days = 0): string {
  return new Date(Date.now() + 8 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
}

/** Password, then the authenticator code; ends on the staff home, My calendar (ADR 0056). */
export async function signInStaff(page: Page, staff: StaffAccount): Promise<void> {
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(staff.email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/sign-in/code');
  await page.getByLabel('Code', { exact: true }).fill(await totpNow(staff));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL('**/staff/calendar');
  await expect(page.locator('h1')).toHaveText('My calendar');
}
