import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { type Account, type Answer, type Browser, type Role, createAccount } from './auth-kit.js';
import { type CalendarStaff, at, manilaDate } from './schedule-kit.js';

// Synthetic fixtures for the booking tests (SKILL.md §1.3, §12.12): families, booking types and therapists made
// for one test file, written on the owner login as the seed does. Each file's types are delivered only by its
// own therapists, so a parent's booking always lands in a calendar the file controls and files never clash.
// The rule values below (length, lead time, windows) are test values, not the clinic's.

export type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const NIL = '00000000-0000-0000-0000-000000000000';

async function adminId(owner: pg.Pool): Promise<string> {
  return (await owner.query<{ id: string }>("SELECT id FROM lfh.app_user WHERE email = 'admin.1@example.invalid'")).rows[0]!.id;
}

export interface MadeType {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

let typeNo = 0;
/** A single-client booking type, approved for parents unless `approved` is false. */
export async function makeType(
  owner: pg.Pool,
  opts: {
    mode?: 'parent_self_book' | 'parent_request' | 'coordinator_only';
    pay?: boolean;
    faceToFace?: boolean;
    approved?: boolean;
    prerequisiteId?: string | null;
    needsEligibility?: boolean;
    maxAgeMonths?: number | null;
    maxClients?: number;
  } = {},
): Promise<MadeType> {
  typeNo += 1;
  const code = `t3_${randomUUID().slice(0, 8)}_${typeNo}`;
  const name = `Synthetic Service ${typeNo} ${code.slice(3, 7)}`;
  const approved = opts.approved !== false;
  const r = await owner.query<{ id: string }>(
    `INSERT INTO lfh.booking_type
       (code, name, online_allowed, face_to_face_allowed, duration_online_min, duration_face_to_face_min, min_clients,
        max_clients, distinct_families_required, booking_mode, requires_eligibility, prerequisite_type_id, min_lead_time,
        max_advance, cancel_window, requires_payment, max_age_months, slot_step_min, rules_approved_by_user_id, rules_approved_at)
     VALUES ($1, $2, true, $3, 60, CASE WHEN $3 THEN 60 END, $9::smallint, $9::smallint, $9::smallint > 1, $4::lfh.booking_mode, $5, $6, interval '24 hours',
             interval '28 days', interval '24 hours', $7, $8, 60,
             CASE WHEN $10 THEN $11::uuid END, CASE WHEN $10 THEN now() END)
     RETURNING id`,
    [
      code,
      name,
      opts.faceToFace !== false,
      opts.mode ?? 'parent_self_book',
      opts.needsEligibility === true,
      opts.prerequisiteId ?? null,
      opts.pay === true,
      opts.maxAgeMonths ?? null,
      opts.maxClients ?? 1,
      approved,
      await adminId(owner),
    ],
  );
  return { id: r.rows[0]!.id, code, name };
}

/** A staff account on the calendar, working every day 08:00-17:00 clinic time, delivering only `types`. */
export async function makeTherapist(owner: pg.Pool, role: Exclude<Role, 'parent'>, types: readonly MadeType[]): Promise<CalendarStaff> {
  const account = await createAccount(owner, role, { recoveryCodes: 12 });
  const t = await owner.query<{ id: string }>('INSERT INTO lfh.therapist (user_id, display_name) VALUES ($1, $2) RETURNING id', [
    account.id,
    account.displayName,
  ]);
  const therapistId = t.rows[0]!.id;
  await deliver(owner, therapistId, types);
  await owner.query(
    `INSERT INTO lfh.therapist_weekly_hours (therapist_id, iso_weekday, start_local, end_local, valid_from)
     SELECT $1, d, time '08:00', time '17:00', (now() AT TIME ZONE 'Asia/Manila')::date - 1 FROM generate_series(1, 7) AS d`,
    [therapistId],
  );
  return { ...account, therapistId };
}

export async function deliver(owner: pg.Pool, therapistId: string, types: readonly MadeType[]): Promise<void> {
  for (const type of types) {
    await owner.query('INSERT INTO lfh.therapist_booking_type (therapist_id, booking_type_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
      therapistId,
      type.id,
    ]);
  }
}

export interface Family {
  /** The parent's portal account, or null for a family the clinic knows only by phone. */
  readonly parent: Account | null;
  readonly guardianId: string;
  readonly guardianName: string;
  readonly clientId: string;
  readonly firstName: string;
  readonly familyName: string;
}

let familyNo = 0;
/** One parent with one child and a confirmed link (or a pending one). Names are distinctive, to search logs for. */
export async function makeFamily(
  owner: pg.Pool,
  opts: { account?: boolean; ageYears?: number; link?: 'confirmed' | 'pending' } = {},
): Promise<Family> {
  familyNo += 1;
  const tag = randomUUID().slice(0, 6);
  const admin = await adminId(owner);
  const parent = opts.account === false ? null : await createAccount(owner, 'parent');
  const guardianName = `Zephyrine Guardian${familyNo}${tag}`;
  const firstName = `Quillon${familyNo}${tag}`;
  const familyName = `Vantongeren${tag}`;
  const g = await owner.query<{ id: string }>(
    'INSERT INTO lfh.guardian (user_id, full_name, mobile_phone, created_by_user_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [parent?.id ?? null, guardianName, '+15550100777', admin],
  );
  const c = await owner.query<{ id: string }>(
    `INSERT INTO lfh.client (given_name, family_name, date_of_birth, created_by_user_id)
     VALUES ($1, $2, (now() AT TIME ZONE 'Asia/Manila')::date - make_interval(years => $3::int), $4) RETURNING id`,
    [firstName, familyName, opts.ageYears ?? 5, admin],
  );
  const confirmed = opts.link !== 'pending';
  await owner.query(
    `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
     VALUES ($1, $2, 'mother', $3::lfh.link_status, $4, CASE WHEN $5 THEN $4::uuid END, CASE WHEN $5 THEN now() END)`,
    [g.rows[0]!.id, c.rows[0]!.id, confirmed ? 'confirmed' : 'pending', admin, confirmed],
  );
  return { parent, guardianId: g.rows[0]!.id, guardianName, clientId: c.rows[0]!.id, firstName, familyName };
}

/** An in-force consent at the current wording, as the portal would record it. */
export async function giveConsent(owner: pg.Pool, family: Family, type: MadeType): Promise<void> {
  await owner.query(
    `INSERT INTO lfh.telepractice_consent (client_id, booking_type_id, guardian_id, consent_version, method, recorded_by_user_id)
     SELECT $1, $2, $3, s.current_consent_version, 'recorded_by_staff', $4 FROM lfh.clinic_setting s`,
    [family.clientId, type.id, family.guardianId, await adminId(owner)],
  );
}

export async function markStepDone(owner: pg.Pool, family: Family, type: MadeType): Promise<void> {
  await owner.query(
    "INSERT INTO lfh.client_step_done (client_id, booking_type_id, source, marked_by_user_id) VALUES ($1, $2, 'marked_by_staff', $3)",
    [family.clientId, type.id, await adminId(owner)],
  );
}

/** Eligibility granted by `byUserId`: for a therapist this also puts the client on their caseload (§4.2). */
export async function grantEligibility(owner: pg.Pool, family: Family, type: MadeType, byUserId: string): Promise<void> {
  await owner.query(
    "INSERT INTO lfh.client_eligibility (client_id, booking_type_id, basis, granted_by_user_id) VALUES ($1, $2, 'after_initial_assessment', $3)",
    [family.clientId, type.id, byUserId],
  );
}

// Each booking gets its own hour: days 3 to 25 ahead (inside the test types' booking window), 08:00 to 16:00
// without 14:00, the hour the schedule tests write their sessions at. Rooms are shared by every test file on
// the one database, so each file takes its own share of these hours (startSlotsAt), as the schedule tests take
// their own days.
const HOURS = [8, 9, 10, 11, 12, 13, 15, 16];
const DAYS = 23;
/** The first file's share; the second file starts here and has the rest. */
export const FIRST_SHARE = 80;
let slotNo = 0;
let slotEnd = FIRST_SHARE;
export function startSlotsAt(first: number): void {
  slotNo = first;
  slotEnd = HOURS.length * DAYS;
}
export function nextStart(): string {
  if (slotNo >= slotEnd) {
    throw new Error('this test file used up its hours: see booking-kit.ts');
  }
  const n = slotNo;
  slotNo += 1;
  return at(manilaDate(3 + Math.floor(n / HOURS.length)), `${String(HOURS[n % HOURS.length]).padStart(2, '0')}:00`);
}

/** A POST with an `Idempotency-Key` (a fresh one unless given). */
export function send(b: Browser, path: string, body: unknown = {}, key: string | null = randomUUID()): Promise<Answer> {
  return b.request('POST', path, body, key === null ? {} : { 'Idempotency-Key': key });
}

export interface AppointmentRow {
  status: string;
  mode: string;
  room_id: string | null;
  revision: number;
  therapist_id: string;
  created_by_user_id: string;
  cancellation_reason: string | null;
  override_rules: string;
  start_at: Date;
  minutes: number;
}

export async function appointmentRow(owner: pg.Pool, id: string): Promise<AppointmentRow | undefined> {
  const r = await owner.query<AppointmentRow>(
    `SELECT status::text AS status, mode::text AS mode, room_id, revision, therapist_id, created_by_user_id,
            cancellation_reason::text AS cancellation_reason, override_rules::text AS override_rules, lower(slot) AS start_at,
            (extract(epoch FROM upper(slot) - lower(slot)) / 60)::int AS minutes
     FROM lfh.appointment WHERE id = $1`,
    [id],
  );
  return r.rows[0];
}

export interface SeatRow {
  id: string;
  status: string;
  client_id: string;
  guardian_id: string;
  booked_by_user_id: string;
  payment_required: boolean;
  override_rules: string;
  rule_override_reason: string | null;
  consent_method: string | null;
  consent_version: string | null;
  consent_by: string | null;
  consented_at: Date | null;
}

export async function seatRows(owner: pg.Pool, appointmentId: string): Promise<SeatRow[]> {
  const r = await owner.query<SeatRow>(
    `SELECT p.id, p.status::text AS status, p.client_id, p.guardian_id, p.booked_by_user_id, p.payment_required,
            p.override_rules::text AS override_rules, p.rule_override_reason::text AS rule_override_reason,
            tc.method::text AS consent_method, tc.consent_version, tc.recorded_by_user_id AS consent_by, tc.consented_at
     FROM lfh.appointment_participant p
     LEFT JOIN lfh.telepractice_consent tc ON tc.id = p.telepractice_consent_id
     WHERE p.appointment_id = $1 ORDER BY p.created_at, p.id`,
    [appointmentId],
  );
  return r.rows;
}

/** Outbox rows of one appointment, as `kind` counts. */
export async function notices(owner: pg.Pool, appointmentId: string): Promise<Record<string, number>> {
  const r = await owner.query<{ kind: string; n: string }>(
    'SELECT kind::text AS kind, count(*)::text AS n FROM lfh.notification WHERE appointment_id = $1 GROUP BY kind',
    [appointmentId],
  );
  return Object.fromEntries(r.rows.map((row) => [row.kind, Number(row.n)]));
}

export async function appointmentsOf(owner: pg.Pool, clientId: string): Promise<number> {
  const r = await owner.query('SELECT 1 FROM lfh.appointment_participant WHERE client_id = $1', [clientId]);
  return r.rowCount ?? 0;
}
