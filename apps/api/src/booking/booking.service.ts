import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { OFFICE_ROLES, type Principal } from '../common/access.js';
import { log } from '../common/logger.js';
import { ProblemException } from '../common/problem.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { INVITE_CODE_LENGTH, hmac, newAlphabetCode } from '../auth/crypto.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable, sqlState } from '../db/pool.js';
import type { LinkToOpen, SessionMode } from '../schedule/schedule.dto.js';
import { PROOFS_PER_SEAT } from '../payments/payments.sql.js';
import type { ProofSource, ProofStatus, RejectReason } from '../payments/payments.dto.js';
import { seatState } from '../schedule/schedule.service.js';
import { THERAPIST_IN_SCOPE } from '../schedule/schedule.sql.js';
import { clinicIso } from '../schedule/time.js';
import type {
  AppointmentStatus,
  ClientChoice,
  ConsentText,
  EmailKind,
  ExceptionRule,
  FamilyChoice,
  InviteCode,
  PortalAppointment,
  PortalAppointmentDetail,
  PortalAppointments,
  PortalBookDto,
  PortalSeatDetail,
  PortalServices,
  Slots,
  StaffAppointment,
  StaffBookDto,
  StaffCancelReason,
  StaffServices,
} from './booking.dto.js';
import * as SQL from './booking.sql.js';
import { FROM_AAC_REQUEST } from '../aac/aac.sql.js';

// Booking for staff and parents (build plan Increment 3; PRD FR-23 to FR-27, FR-30, FR-30a). Every method runs
// in one transaction as the signed-in actor (SKILL.md §4.11, §11.10). The database holds every booking rule
// (§5.11, §5.13, §6.4): this service asks lfh.bookable_types() and lfh.free_slots(), writes the rows, and turns
// the database's refusals into answers (§11.4). "Not allowed" and "not found" give the same 404 (§4.4). A look
// at a child's record or sessions writes one audit.access_log row, also when it is refused: that 404 is thrown
// after the transaction commits, so the row stays (§10.5). Notices are queued by the database's triggers in the
// same transaction (§8.2); nothing here sends or queues one.

/** How long an invite code lasts, in hours: the most SKILL.md §3.21 and lfh.create_invite() allow. */
const INVITE_HOURS = 72;

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');
const slotTaken = (): ProblemException =>
  new ProblemException(409, 'slot_taken', 'Just taken, please choose another time.');
const closed = (): ProblemException => new ProblemException(409, 'appointment_closed', 'This session is over or cancelled.');

const recorded = (): ProblemException =>
  new ProblemException(409, 'session_recorded', 'This session is recorded, so it can’t be moved or cancelled.');

function fieldProblem(field: string, code: string, detail: string): ProblemException {
  return new ProblemException(400, 'validation_failed', detail, [{ field, code }]);
}

function ruleNotMet(rules: readonly string[]): ProblemException {
  return new ProblemException(
    409,
    'rule_not_met',
    'A booking rule for this service isn’t met.',
    rules.map((code) => ({ field: 'exception', code })),
  );
}

function constraintOf(error: unknown): string | undefined {
  const c = (error as { constraint?: unknown } | null)?.constraint;
  return typeof c === 'string' ? c : undefined;
}

const isRoomClash = (error: unknown): boolean =>
  sqlState(error) === '23P01' && constraintOf(error) === 'appointment_room_no_overlap';

/** The rule an overridable refusal names (DM 3.5, 3.10). */
const RULE_OF: Readonly<Record<string, ExceptionRule>> = { LF004: 'age', LF016: 'prerequisite', LF019: 'eligibility' };

/** Also answered before the write, so the refused look stays in the access log (clients.service.ts). */
export const paymentNeeded = (): ProblemException =>
  new ProblemException(409, 'payment_needed', 'This session waits for an approved payment proof.');
export const notStarted = (): ProblemException => new ProblemException(409, 'session_not_started', 'This session hasn’t started yet.');

/**
 * Database refusals as caller-facing answers (§6.11, §11.4; DM 3.10). The database is the rule; these are only
 * its words for the screen. A parent never learns that another family's row exists (§4.4). Anything not listed
 * stays a 500 with no detail (§11.3).
 */
export function fromDatabase(error: unknown, role: Principal['role']): unknown {
  const state = sqlState(error);
  if (!state) {
    return error;
  }
  const parent = role === 'parent';
  switch (state) {
    case '23P01': {
      const constraint = constraintOf(error);
      if (constraint === 'appointment_therapist_no_overlap' || constraint === 'appointment_room_no_overlap') {
        return slotTaken();
      }
      if (constraint === 'participant_client_no_overlap') {
        return new ProblemException(409, 'child_already_booked', 'This client already has a session at that time.');
      }
      return error;
    }
    case '42501':
    case 'LF022':
      return notFound();
    case 'LF001':
    case 'LF021':
      return parent ? notFound() : new ProblemException(409, 'appointment_full', 'This session can’t take that client.');
    case 'LF002':
      return new ProblemException(409, 'mode_not_allowed', 'This service isn’t offered that way.');
    case 'LF004':
    case 'LF016':
    case 'LF019':
      return ruleNotMet([RULE_OF[state]!]);
    case 'LF015':
      return ruleNotMet(['duration']);
    case 'LF005':
      return new ProblemException(409, 'outside_booking_window', 'That time is too soon or too far ahead to book online.');
    case 'LF006':
      return new ProblemException(409, 'too_late_to_change', 'It’s too close to the session to change it here. Please contact the clinic.');
    case 'LF007':
      return new ProblemException(409, 'consent_required', 'An online session needs the online-session consent first.');
    case 'LF009':
      return new ProblemException(409, 'service_not_offered', 'This service can’t be booked here.');
    case 'LF010':
      return new ProblemException(409, 'outside_working_hours', 'That time is outside the clinic’s hours.');
    case 'LF017':
      return new ProblemException(403, 'exception_office_only', 'Only the clinic office can book an exception.');
    case 'LF018':
      return new ProblemException(409, 'contact_clinic', 'This can’t be changed here. Please contact the clinic.');
    case 'LF020':
      return new ProblemException(409, 'first_session_by_clinic', 'The clinic books the first session. Please contact the clinic.');
    case 'LF023':
      return new ProblemException(409, 'not_open_for_booking', 'This service can’t be booked online yet.');
    case 'LF031':
      return paymentNeeded();
    case 'LF045':
      return notStarted();
    case 'LF046':
      // A recorded session is corrected, never moved or cancelled (§5.33). A parent hears that it is over.
      return parent ? closed() : recorded();
    case 'LF044':
      return new ProblemException(409, 'child_not_linked', 'Confirm the child link first, then book.');
    default:
      return error;
  }
}

/** A refusal to answer with after the transaction commits, so its access-log row stays (§10.5). */
export class After {
  constructor(readonly problem: ProblemException) {}
}

export interface Idempotency {
  /** The `Idempotency-Key` header: a UUID (§11.5). */
  readonly key: string;
  /** Method and path of the request. */
  readonly route: string;
  readonly body: unknown;
}

export interface Written<T> {
  readonly value: T;
  /** True when the same key had already done this: the answer is read again, nothing is written twice. */
  readonly replayed: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The key a booking, move or cancel must carry (§11.5). */
export function idempotencyKey(header: unknown): string {
  if (typeof header !== 'string' || !UUID.test(header)) {
    throw new ProblemException(400, 'idempotency_key_required', 'Send an Idempotency-Key header with a UUID.');
  }
  return header.toLowerCase();
}

/** Keys in a fixed order, so the same body always gives the same hash. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** SHA-256 of method + path + body (DM 1.1). Only the hash is stored, never the body. */
export function requestHash(route: string, body: unknown): Buffer {
  return createHash('sha256').update(`${route}\n${canonical(body)}`).digest();
}

interface TherapistRow {
  id: string;
  display_name: string;
}

interface TypeRow {
  id: string;
  name: string;
  is_active: boolean;
  is_class: boolean;
  max_clients: number;
  requires_payment: boolean;
  mode_ok: boolean;
  staff_seat_status: 'pending' | 'confirmed';
  parent_seat_status: 'pending' | 'confirmed';
  delivered: boolean;
}

type SeatStatus = 'pending' | 'confirmed' | 'waitlisted' | 'cancelled' | 'attended' | 'no_show';

interface StaffAppointmentRow {
  id: string;
  start_at: Date;
  end_at: Date;
  mode: SessionMode;
  status: AppointmentStatus;
  therapist_id: string;
  booking_type_id: string;
  room_id: string | null;
  service: string;
  room: string | null;
  rules_approved: boolean;
  can_change: boolean;
  recorded: boolean;
  seats: {
    seatId: string;
    clientId: string;
    firstName: string | null;
    status: SeatStatus;
    paymentRequired: boolean;
    guardianId: string;
    guardianName: string | null;
    guardianHasAccount: boolean | null;
    guardianHasEmail: boolean | null;
    guardianLinkEnded: boolean | null;
  }[];
}

interface PortalAppointmentRow {
  id: string;
  start_at: Date;
  end_at: Date;
  mode: SessionMode;
  status: AppointmentStatus;
  service: string;
  booking_type_id: string;
  change_until: Date;
  can_change: boolean;
  notice_minutes: number;
  ahead_minutes: number;
  length_minutes: number;
  join_window_minutes: number | null;
  seats: { participantId: string; clientId: string; firstName: string | null; status: SeatStatus; paymentRequired: boolean; own: boolean }[];
}

/** The outbox kinds a parent's own action queues (migration 0018), in the screen's words. */
const EMAIL_OF: Readonly<Record<string, EmailKind>> = {
  booking_received: 'booked',
  booking_confirmed: 'confirmed',
  appointment_rescheduled: 'moved',
  appointment_cancelled: 'cancelled',
};

interface PairRow {
  client_id: string;
  first_name: string;
  family_name: string;
  age_months: number | null;
  guardian_id: string;
  guardian_name: string;
  has_account: boolean;
  has_email: boolean;
}

interface ServiceRow {
  id: string;
  name: string;
  online: boolean;
  face_to_face: boolean;
  requires_payment: boolean;
  consent_on_file: boolean;
}

function staffAppointment(a: StaffAppointmentRow, exceptions: ExceptionRule[] = []): StaffAppointment {
  return {
    id: a.id,
    start: clinicIso(a.start_at),
    end: clinicIso(a.end_at),
    service: a.service,
    mode: a.mode,
    room: a.room,
    status: a.status,
    bookingTypeId: a.booking_type_id,
    therapistId: a.therapist_id,
    canChange: a.can_change,
    rulesApproved: a.rules_approved,
    seats: a.seats.map((s) => ({
      seatId: s.seatId,
      clientId: s.clientId,
      firstName: s.firstName,
      state: seatState(s.status, s.paymentRequired),
      guardianId: s.guardianId,
      guardianName: s.guardianName,
      guardianHasAccount: s.guardianHasAccount === true,
      guardianHasEmail: s.guardianHasEmail,
      guardianLinkEnded: s.guardianLinkEnded,
    })),
    exceptions,
  };
}

function portalAppointment(a: PortalAppointmentRow): PortalAppointment {
  return {
    id: a.id,
    start: clinicIso(a.start_at),
    end: clinicIso(a.end_at),
    service: a.service,
    mode: a.mode,
    status: a.status,
    joinWindowMinutes: a.join_window_minutes,
    seats: a.seats.map((s) => ({ clientId: s.clientId, firstName: s.firstName, state: seatState(s.status, s.paymentRequired) })),
  };
}

/**
 * One change under an `Idempotency-Key` (§11.5, DM 1.1). The key row is written in the same
 * transaction as the change: a second request with the key waits for the first, then reads the result again
 * instead of writing twice (permission case 12). Only the hash, the status and the changed row's ID are
 * kept. A refused request rolls back with its key, so the same key may be sent again. A deadlock (40P01) is
 * tried once more (DM 3.2a).
 */
export async function idempotentWrite<T>(
  db: AppDb,
  principal: Principal,
  reqId: string,
  idem: Idempotency,
  status: number,
  work: (c: Queryable) => Promise<{ id: string; value: T } | After>,
  again: (c: Queryable, id: string) => Promise<T | null>,
): Promise<Written<T>> {
  const hash = requestHash(idem.route, idem.body);
  const once = (): Promise<Written<T> | After> =>
    db.asActor(principal, reqId, async (c): Promise<Written<T> | After> => {
      await c.query(SQL.IDEM_PURGE, [idem.key]);
      const claimed = await c.query(SQL.IDEM_CLAIM, [idem.key, hash]);
      if (claimed.rowCount === 0) {
        const seen = (
          await c.query<{ request_hash: Buffer; state: string; response_status: number | null; resource_id: string | null }>(
            SQL.IDEM_READ,
            [idem.key],
          )
        ).rows[0];
        if (seen && !seen.request_hash.equals(hash)) {
          throw new ProblemException(422, 'idempotency_key_reused', 'This Idempotency-Key was used for another request.');
        }
        if (!seen || seen.state !== 'done' || !seen.resource_id) {
          throw new ProblemException(409, 'request_in_progress', 'This request is still running. Please try again.');
        }
        const value = await again(c, seen.resource_id);
        if (value === null) {
          return new After(notFound());
        }
        return { value, replayed: true };
      }
      const done = await work(c);
      if (done instanceof After) {
        // The refusal commits for its access-log row; the key must not stay behind half-done.
        await c.query(SQL.IDEM_PURGE_OWN, [idem.key]);
        return done;
      }
      await c.query(SQL.IDEM_DONE, [idem.key, status, done.id]);
      return { value: done.value, replayed: false };
    });
  let out: Written<T> | After;
  try {
    try {
      out = await once();
    } catch (error) {
      if (sqlState(error) !== '40P01') {
        throw error;
      }
      out = await once();
    }
  } catch (error) {
    if (sqlState(error) === '40P01') {
      throw new ProblemException(503, 'try_again', 'Please try again.');
    }
    throw fromDatabase(error, principal.role);
  }
  if (out instanceof After) {
    throw out.problem;
  }
  return out;
}

@Injectable()
export class BookingService {
  constructor(
    private readonly db: AppDb,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** A read: one transaction; a refusal the function returns is thrown after the commit. */
  private async read<T>(principal: Principal, reqId: string, fn: (c: Queryable) => Promise<T | After>): Promise<T> {
    let out: T | After;
    try {
      out = await this.db.asActor(principal, reqId, fn);
    } catch (error) {
      throw fromDatabase(error, principal.role);
    }
    if (out instanceof After) {
      throw out.problem;
    }
    return out;
  }

  /** Every write here goes through idempotentWrite(). */
  private write<T>(
    principal: Principal,
    reqId: string,
    idem: Idempotency,
    status: number,
    work: (c: Queryable) => Promise<{ id: string; value: T } | After>,
    again: (c: Queryable, id: string) => Promise<T | null>,
  ): Promise<Written<T>> {
    return idempotentWrite(this.db, principal, reqId, idem, status, work, again);
  }

  private async therapist(c: Queryable, therapistId: string): Promise<TherapistRow | null> {
    const r = await c.query<TherapistRow>(THERAPIST_IN_SCOPE, [therapistId === 'me' ? null : therapistId]);
    return r.rows[0] ?? null;
  }

  private noTherapist(therapistId: string): ProblemException {
    return therapistId === 'me' ? new ProblemException(404, 'not_on_calendar', 'This account has no calendar.') : notFound();
  }

  private async consentText(c: Queryable): Promise<ConsentText | null> {
    const row = (await c.query<{ version: string | null; body: string | null }>(SQL.CONSENT_TEXT)).rows[0];
    return row?.version && row.body ? { version: row.version, text: row.body } : null;
  }

  /** Inserts the appointment, trying the rooms in order when it is face-to-face (§6.2: the constraint decides). */
  private async insertAppointment(
    c: Queryable,
    id: string,
    typeId: string,
    therapistId: string,
    mode: SessionMode,
    start: string,
    end: Date,
  ): Promise<void> {
    if (mode === 'online') {
      await c.query(SQL.APPOINTMENT_INSERT, [id, typeId, therapistId, mode, start, null]);
      return;
    }
    const rooms = (await c.query<{ id: string }>(SQL.ROOMS_TO_TRY, [typeId, start, end, null, null])).rows;
    if (rooms.length === 0) {
      throw slotTaken();
    }
    for (const [i, room] of rooms.entries()) {
      await c.query(SQL.SAVEPOINT);
      try {
        await c.query(SQL.APPOINTMENT_INSERT, [id, typeId, therapistId, mode, start, room.id]);
        return;
      } catch (error) {
        if (!isRoomClash(error) || i === rooms.length - 1) {
          throw error;
        }
        await c.query(SQL.SAVEPOINT_BACK);
      }
    }
  }

  // ---- staff: choosing ----

  /**
   * Families the actor may book for (§4.2): all for the office, the caseload for a therapist. With a client, only that
   * client's families, the one with a portal account first (/staff/book?client=, design/clients-history/spec.md §1).
   */
  families(principal: Principal, reqId: string, q: string, clientId: string | null): Promise<FamilyChoice[]> {
    return this.read(principal, reqId, async (c) => {
      const r = await c.query<{ id: string; full_name: string; has_account: boolean; has_email: boolean; clients: ClientChoice[] | null }>(
        SQL.FAMILIES,
        [q.toLowerCase(), clientId],
      );
      // The answer names children: one access-log row per read (§10.5).
      await c.query(SQL.ACCESS_LOG, ['list', 'client', null, null, null, 'allowed']);
      return r.rows.map((g) => ({ guardianId: g.id, name: g.full_name, hasAccount: g.has_account, hasEmail: g.has_email, clients: g.clients ?? [] }));
    });
  }

  /** What one client can be booked into with this therapist, and the consent wording in force. */
  staffServices(principal: Principal, reqId: string, therapistId: string, clientId: string, guardianId: string): Promise<StaffServices> {
    return this.read(principal, reqId, async (c): Promise<StaffServices | After> => {
      const therapist = await this.therapist(c, therapistId);
      const pair = therapist ? (await c.query<PairRow>(SQL.FAMILY_PAIR, [clientId, guardianId])).rows[0] : undefined;
      if (!therapist || !pair) {
        await c.query(SQL.ACCESS_LOG, ['view', 'client', clientId, null, guardianId, 'denied']);
        return new After(therapist ? notFound() : this.noTherapist(therapistId));
      }
      const services = await c.query<ServiceRow & { meets_rules: boolean; rules_approved: boolean }>(SQL.STAFF_SERVICES, [
        therapist.id,
        clientId,
      ]);
      await c.query(SQL.ACCESS_LOG, ['view', 'client', clientId, null, guardianId, 'allowed']);
      const client: ClientChoice = {
        clientId: pair.client_id,
        firstName: pair.first_name,
        familyName: pair.family_name,
        ageMonths: pair.age_months,
      };
      return {
        client,
        family: {
          guardianId: pair.guardian_id,
          name: pair.guardian_name,
          hasAccount: pair.has_account,
          hasEmail: pair.has_email,
          clients: [client],
        },
        services: services.rows.map((s) => ({
          bookingTypeId: s.id,
          name: s.name,
          online: s.online,
          faceToFace: s.face_to_face,
          needsPayment: s.requires_payment,
          meetsRules: s.meets_rules,
          rulesApproved: s.rules_approved,
          consentOnFile: s.consent_on_file,
        })),
        consent: await this.consentText(c),
        office: OFFICE_ROLES.includes(principal.role),
      };
    });
  }

  /** Free times from lfh.free_slots() (§5.13). Times only: no child's record is read. */
  staffSlots(
    principal: Principal,
    reqId: string,
    therapistId: string,
    q: { bookingTypeId: string; mode: SessionMode; from: string; to: string },
  ): Promise<Slots> {
    return this.read(principal, reqId, async (c): Promise<Slots | After> => {
      const therapist = await this.therapist(c, therapistId);
      if (!therapist) {
        return new After(this.noTherapist(therapistId));
      }
      return this.slots(c, SQL.FREE_SLOTS, [therapist.id, q.bookingTypeId, q.mode, q.from, q.to], q);
    });
  }

  private async slots(
    c: Queryable,
    sql: string,
    values: readonly unknown[],
    q: { bookingTypeId: string; from: string; to: string },
  ): Promise<Slots> {
    const days = (await c.query<{ ok: boolean; today: string }>(SQL.DAYS_OK, [q.from, q.to])).rows[0]!;
    if (!days.ok) {
      throw fieldProblem('to', 'range', 'Choose a last day on or after the first, at most 31 days later.');
    }
    const flags = (await c.query<{ rules_approved: boolean }>(SQL.TYPE_FLAGS, [q.bookingTypeId])).rows[0];
    const r = await c.query<{ start_at: Date; end_at: Date }>(sql, values);
    return {
      today: days.today,
      slots: r.rows.map((s) => ({ start: clinicIso(s.start_at), end: clinicIso(s.end_at) })),
      rulesApproved: flags?.rules_approved === true,
    };
  }

  // ---- staff: one session ----

  private async staffAppointmentIn(c: Queryable, appointmentId: string): Promise<StaffAppointmentRow | null> {
    return (await c.query<StaffAppointmentRow>(SQL.STAFF_APPOINTMENT, [appointmentId])).rows[0] ?? null;
  }

  /** The session, or the logged refusal (§10.5). */
  private async staffAppointmentOrRefusal(c: Queryable, appointmentId: string): Promise<StaffAppointmentRow | After> {
    const a = await this.staffAppointmentIn(c, appointmentId);
    if (!a) {
      await c.query(SQL.ACCESS_LOG, ['view', 'appointment', null, appointmentId, null, 'denied']);
      return new After(notFound());
    }
    await c.query(SQL.ACCESS_LOG, ['view', 'appointment', null, appointmentId, null, 'allowed']);
    return a;
  }

  staffAppointment(principal: Principal, reqId: string, appointmentId: string): Promise<StaffAppointment> {
    return this.read(principal, reqId, async (c) => {
      const a = await this.staffAppointmentOrRefusal(c, appointmentId);
      return a instanceof After ? a : staffAppointment(a);
    });
  }

  private async staffAgainIn(c: Queryable, id: string): Promise<StaffAppointment | null> {
    const a = await this.staffAppointmentIn(c, id);
    if (!a) {
      return null;
    }
    await c.query(SQL.ACCESS_LOG, ['view', 'appointment', null, id, null, 'allowed']);
    return staffAppointment(a);
  }

  /**
   * Books one client into the therapist's calendar for a family (§5.19; PRD FR-30). The seat starts as the
   * database row says (§5.23): waiting for payment when the service needs one, else confirmed. Staff may book
   * outside the working hours and the booking window (§5.14). An exception sets aside only the rules the
   * database reports as unmet, with the reason, and the database logs each once (§5.17); what §5.18 lists is
   * never set aside.
   */
  staffBook(principal: Principal, reqId: string, therapistId: string, body: StaffBookDto, idem: Idempotency): Promise<Written<StaffAppointment>> {
    return this.write(principal, reqId, idem, 201, (c) => this.bookIn(c, principal, therapistId, body), (c, id) => this.staffAgain(c, id));
  }

  /**
   * The work of staffBook() inside a transaction the caller holds, so another change can share it (the AAC screening
   * request is booked with its appointment, or neither: design/aac-requests/spec.md §9.3).
   */
  async bookIn(
    c: Queryable,
    principal: Principal,
    therapistId: string,
    body: StaffBookDto,
  ): Promise<{ id: string; value: StaffAppointment } | After> {
    const office = OFFICE_ROLES.includes(principal.role);
    const therapist = await this.therapist(c, therapistId);
    const pair = therapist ? (await c.query<PairRow>(SQL.FAMILY_PAIR, [body.clientId, body.guardianId])).rows[0] : undefined;
    if (!therapist || !pair) {
      await c.query(SQL.ACCESS_LOG, ['view', 'client', body.clientId, null, body.guardianId, 'denied']);
      return new After(therapist ? notFound() : this.noTherapist(therapistId));
    }
    if (body.exception && !office) {
      throw new ProblemException(403, 'exception_office_only', 'Only the clinic office can book an exception.');
    }
    const type = (await c.query<TypeRow>(SQL.TYPE_FOR_BOOKING, [body.bookingTypeId, body.mode, therapist.id])).rows[0];
    if (!type || !type.is_active || type.is_class || type.max_clients !== 1 || !type.delivered) {
      throw new ProblemException(409, 'service_not_offered', 'This service can’t be booked here.');
    }
    if (!type.mode_ok) {
      throw new ProblemException(409, 'mode_not_allowed', 'This service isn’t offered that way.');
    }
    const slot = (await c.query<{ ahead: boolean; end_at: Date }>(SQL.SLOT_FOR, [body.start, type.id, body.mode])).rows[0]!;
    if (!slot.ahead) {
      throw fieldProblem('start', 'in_the_past', 'Choose a time that hasn’t passed.');
    }

    let consentId: string | null = null;
    if (body.mode === 'online') {
      consentId = (await c.query<{ id: string }>(SQL.CONSENT_IN_FORCE, [pair.client_id, type.id])).rows[0]?.id ?? null;
      if (!consentId) {
        if (!(await this.consentText(c))) {
          throw new ProblemException(409, 'online_closed', 'Online booking is closed until the consent wording is approved.');
        }
        if (body.consentRecorded !== true || !office) {
          // Only the office can record a consent for a parent (row-level security, DM 4.5).
          throw new ProblemException(409, 'consent_required', 'An online session needs the online-session consent first.', [
            { field: 'consentRecorded', code: office ? 'required' : 'office_only' },
          ]);
        }
        consentId =
          (await c.query<{ id: string }>(SQL.CONSENT_INSERT, [pair.client_id, type.id, pair.guardian_id, 'recorded_by_staff'])).rows[0]?.id ??
          (await c.query<{ id: string }>(SQL.CONSENT_IN_FORCE, [pair.client_id, type.id])).rows[0]?.id ??
          null;
      }
    }

    const id = (await c.query<{ id: string }>(SQL.NEW_ID)).rows[0]!.id;
    await this.insertAppointment(c, id, type.id, therapist.id, body.mode, body.start, slot.end_at);

    // The seat. An overridable refusal names its rule; the office's exception adds exactly that rule and the
    // insert runs again, so no rule is worked out in this code (§5.13). Without an exception the office still
    // gets the whole list of unmet rules, and everything is rolled back.
    const rules: ExceptionRule[] = [];
    const reason = body.exception?.reason ?? 'clinic_decision';
    for (;;) {
      await c.query(SQL.SAVEPOINT);
      try {
        await c.query(SQL.SEAT_INSERT, [
          id,
          pair.client_id,
          pair.guardian_id,
          type.staff_seat_status,
          consentId,
          rules,
          rules.length > 0 ? reason : null,
        ]);
        break;
      } catch (error) {
        const rule = RULE_OF[sqlState(error) ?? ''];
        if (!rule || rules.includes(rule)) {
          throw error;
        }
        if (!office) {
          throw ruleNotMet([rule]);
        }
        await c.query(SQL.SAVEPOINT_BACK);
        rules.push(rule);
      }
    }
    if (rules.length > 0 && !body.exception) {
      throw ruleNotMet(rules);
    }

    await c.query(SQL.ACCESS_LOG, ['view', 'appointment', pair.client_id, id, pair.guardian_id, 'allowed']);
    const made = (await this.staffAppointmentIn(c, id))!;
    return { id, value: staffAppointment(made, rules) };
  }

  /** The answer to a booking made again with the same key. */
  staffAgain(c: Queryable, id: string): Promise<StaffAppointment | null> {
    return this.staffAgainIn(c, id);
  }

  /** Moves a session to a new start; the length, the mode and each seat's status stay (PRD FR-30). */
  staffMove(principal: Principal, reqId: string, appointmentId: string, start: string, idem: Idempotency): Promise<Written<StaffAppointment>> {
    return this.write(
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const a = await this.staffAppointmentOrRefusal(c, appointmentId);
        if (a instanceof After) {
          return a;
        }
        if (!a.can_change) {
          throw a.recorded ? recorded() : closed();
        }
        const slot = (await c.query<{ ahead: boolean; end_at: Date }>(SQL.SLOT_FOR, [start, a.booking_type_id, a.mode])).rows[0]!;
        if (!slot.ahead) {
          throw fieldProblem('start', 'in_the_past', 'Choose a time that hasn’t passed.');
        }
        if (a.mode === 'online') {
          await c.query(SQL.STAFF_MOVE, [a.id, start, null]);
        } else {
          const rooms = (await c.query<{ id: string }>(SQL.ROOMS_TO_TRY, [a.booking_type_id, start, slot.end_at, a.id, a.room_id])).rows;
          const order = rooms.length > 0 ? rooms.map((r) => r.id) : [a.room_id];
          for (const [i, room] of order.entries()) {
            await c.query(SQL.SAVEPOINT);
            try {
              await c.query(SQL.STAFF_MOVE, [a.id, start, room]);
              break;
            } catch (error) {
              if (!isRoomClash(error) || i === order.length - 1) {
                throw error;
              }
              await c.query(SQL.SAVEPOINT_BACK);
            }
          }
        }
        return { id: a.id, value: staffAppointment((await this.staffAppointmentIn(c, a.id))!) };
      },
      (c, id) => this.staffAgain(c, id),
    );
  }

  /** Cancels a whole session with a reason from the list; the database cancels its seats and queues the notices. */
  staffCancel(
    principal: Principal,
    reqId: string,
    appointmentId: string,
    reason: StaffCancelReason,
    idem: Idempotency,
  ): Promise<Written<StaffAppointment>> {
    return this.write(
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const a = await this.staffAppointmentOrRefusal(c, appointmentId);
        if (a instanceof After) {
          return a;
        }
        if (!a.can_change) {
          throw a.recorded ? recorded() : closed();
        }
        await c.query(SQL.STAFF_CANCEL, [a.id, reason]);
        return { id: a.id, value: staffAppointment((await this.staffAppointmentIn(c, a.id))!) };
      },
      (c, id) => this.staffAgain(c, id),
    );
  }

  /**
   * A new invite code for a family without a portal account and with an email on record (§3.20, §3.21, ADR 0071).
   * Office only; lfh.create_invite() checks all of that again, stores only the HMAC and voids an earlier live code. The
   * code is in this answer once and in no log.
   */
  async invite(principal: Principal, reqId: string, guardianId: string): Promise<InviteCode> {
    const code = newAlphabetCode(INVITE_CODE_LENGTH);
    const made = await this.read(principal, reqId, async (c) => {
      const id = (
        await c.query<{ id: string | null }>(SQL.CREATE_INVITE, [guardianId, hmac(this.config.keys.codeHmac, code), INVITE_HOURS])
      ).rows[0]?.id;
      if (!id) {
        const why = (await c.query<{ needs_email: boolean | null }>(SQL.INVITE_NEEDS_EMAIL, [guardianId])).rows[0];
        return why?.needs_email ? 'needs_email' : null;
      }
      return (await c.query<{ expires_at: Date }>(SQL.INVITE_EXPIRY, [id])).rows[0]?.expires_at ?? null;
    });
    log('info', 'booking.invite', { reqId, userId: principal.userId, outcome: made instanceof Date ? 'made' : (made ?? 'refused') });
    if (made === 'needs_email') {
      throw new ProblemException(409, 'invite_needs_email', 'An invite code needs an email on the family’s record first.');
    }
    if (!made) {
      throw new ProblemException(409, 'invite_not_possible', 'An invite code is only for a family without a portal account.');
    }
    return { code, expiresAt: clinicIso(made) };
  }

  // ---- parent ----

  /** The actor's guardian row when the child is theirs by a confirmed link, else the logged refusal (§4.4, §10.5). */
  private async ownClient(c: Queryable, clientId: string): Promise<string | After> {
    const r = (await c.query<{ ok: boolean; guardian_id: string | null }>(SQL.CAN_SEE_CLIENT, [clientId])).rows[0];
    if (!r?.ok || !r.guardian_id) {
      await c.query(SQL.ACCESS_LOG, ['view', 'client', clientId, null, null, 'denied']);
      return new After(notFound());
    }
    await c.query(SQL.ACCESS_LOG, ['view', 'client', clientId, null, r.guardian_id, 'allowed']);
    return r.guardian_id;
  }

  /** The parent's own upcoming sessions (PRD FR-31). */
  portalAppointments(principal: Principal, reqId: string): Promise<PortalAppointments> {
    return this.read(principal, reqId, async (c) => {
      const r = await c.query<PortalAppointmentRow>(SQL.PORTAL_UPCOMING, []);
      await c.query(SQL.ACCESS_LOG, ['list', 'appointment', null, null, null, 'allowed']);
      return { appointments: r.rows.map(portalAppointment) };
    });
  }

  /** One of the parent's own sessions, with what the parent may still do and where the payment stands. */
  portalAppointment(principal: Principal, reqId: string, appointmentId: string): Promise<PortalAppointmentDetail> {
    return this.read(principal, reqId, async (c): Promise<PortalAppointmentDetail | After> => {
      const a = await this.portalAppointmentOrRefusal(c, appointmentId);
      return a instanceof After ? a : this.portalDetail(c, a);
    });
  }

  /**
   * Where the payment of the parent's own seat stands: the screenshot count with staff-added ones (ADR 0047
   * Decision 6), the newest one's source and status, the reason only when the newest is the family's own rejected
   * portal upload (Decision 5). Null when the seat needs none and has none, or isn't this parent's (migration 0018).
   */
  async seatPayment(c: Queryable, participantId: string, paymentRequired: boolean): Promise<PortalSeatDetail['payment']> {
    const p = (
      await c.query<{ proofs: number; latest_source: ProofSource | null; latest_status: ProofStatus | null }>(SQL.PARENT_SEAT_PROOFS, [participantId])
    ).rows[0];
    if (!p || (!paymentRequired && p.proofs === 0)) {
      return null;
    }
    let rejectReason: RejectReason | null = null;
    if (p.latest_source === 'portal' && p.latest_status === 'rejected') {
      const own = (await c.query<{ status: string; reject_reason: RejectReason | null }>(SQL.OWN_LATEST_UPLOAD, [participantId])).rows[0];
      rejectReason = own?.status === 'rejected' ? own.reject_reason : null;
    }
    return {
      needed: paymentRequired,
      proofs: p.proofs,
      moreAllowed: Math.max(0, PROOFS_PER_SEAT - p.proofs),
      latest: p.latest_source && p.latest_status ? { from: p.latest_source, status: p.latest_status } : null,
      rejectReason,
    };
  }

  /**
   * The detail of a session for its parent. Of the parent's own seat (its guardian is the actor) only: its payment
   * (seatPayment()), and which booking emails were queued (migration 0018). Never an image, method, reference
   * number or uploader (§5.26).
   */
  private async portalDetail(c: Queryable, a: PortalAppointmentRow): Promise<PortalAppointmentDetail> {
    const seats: PortalSeatDetail[] = [];
    for (const s of a.seats) {
      let payment: PortalSeatDetail['payment'] = null;
      let emailed: EmailKind[] = [];
      if (s.own) {
        payment = await this.seatPayment(c, s.participantId, s.paymentRequired);
        emailed = (await c.query<{ kind: string }>(SQL.OWN_NOTICES, [s.participantId])).rows.map((r) => EMAIL_OF[r.kind]!).filter(Boolean);
      }
      seats.push({
        participantId: s.participantId,
        clientId: s.clientId,
        firstName: s.firstName,
        state: seatState(s.status, s.paymentRequired),
        own: s.own,
        payment,
        emailed,
      });
    }
    return {
      ...portalAppointment(a),
      bookingTypeId: a.booking_type_id,
      changeUntil: clinicIso(a.change_until),
      canChange: a.can_change,
      noticeMinutes: a.notice_minutes,
      lengthMinutes: a.length_minutes,
      aheadMinutes: a.ahead_minutes,
      seats,
      fromAacRequest: (await c.query<{ from_aac: boolean }>(FROM_AAC_REQUEST, [a.id])).rows[0]?.from_aac === true,
    };
  }

  /**
   * "Join on Zoom": the link to open at once, for the parent's own confirmed seat inside the join window (§7.4).
   * lfh.join_link() decides and logs every call; on a refusal it returns NULL, and the 404 is thrown after the
   * commit so the log row stays (§7.5). The refusal never says why, and the link is in no log (§7.8).
   */
  openZoom(principal: Principal, reqId: string, appointmentId: string): Promise<LinkToOpen> {
    return this.read(principal, reqId, async (c): Promise<LinkToOpen | After> => {
      const url = (await c.query<{ url: string | null }>(SQL.PORTAL_JOIN_LINK, [appointmentId])).rows[0]?.url;
      return url ? { url } : new After(notFound());
    });
  }

  portalServices(principal: Principal, reqId: string, clientId: string): Promise<PortalServices> {
    return this.read(principal, reqId, async (c): Promise<PortalServices | After> => {
      const own = await this.ownClient(c, clientId);
      if (own instanceof After) {
        return own;
      }
      const r = await c.query<
        ServiceRow & {
          starts: 'pending' | 'confirmed';
          length_online: number | null;
          length_face_to_face: number | null;
          lead_minutes: number;
          ahead_minutes: number;
          notice_minutes: number;
          initial_assessment: boolean;
          rules_approved: boolean;
        }
      >(SQL.PORTAL_SERVICES, [clientId]);
      return {
        services: r.rows.map((s) => ({
          bookingTypeId: s.id,
          name: s.name,
          online: s.online,
          faceToFace: s.face_to_face,
          needsPayment: s.requires_payment,
          starts: s.starts,
          consentOnFile: s.consent_on_file,
          lengthOnlineMinutes: s.online ? s.length_online : null,
          lengthFaceToFaceMinutes: s.face_to_face ? s.length_face_to_face : null,
          leadMinutes: s.lead_minutes,
          aheadMinutes: s.ahead_minutes,
          noticeMinutes: s.notice_minutes,
          initialAssessment: s.initial_assessment,
          rulesApproved: s.rules_approved,
        })),
        consent: await this.consentText(c),
      };
    });
  }

  /** Free times for a service this child may book; nothing for one they may not (§5.12, §5.13). No therapist is named (§4.23). */
  portalSlots(
    principal: Principal,
    reqId: string,
    q: { clientId: string; bookingTypeId: string; mode: SessionMode; from: string; to: string },
  ): Promise<Slots> {
    return this.read(principal, reqId, async (c): Promise<Slots | After> => {
      const own = await this.ownClient(c, q.clientId);
      if (own instanceof After) {
        return own;
      }
      const bookable = (await c.query<{ ok: boolean }>(SQL.PORTAL_BOOKABLE, [q.clientId, q.bookingTypeId])).rows[0]?.ok === true;
      const out = await this.slots(c, SQL.PORTAL_SLOTS, [q.bookingTypeId, q.mode, q.from, q.to], q);
      return bookable ? out : { ...out, slots: [] };
    });
  }

  /** Free times to move the parent's own session to (S5): its own therapist, service and mode (§5.15, §6.12). */
  portalMoveSlots(principal: Principal, reqId: string, appointmentId: string, q: { from: string; to: string }): Promise<Slots> {
    return this.read(principal, reqId, async (c): Promise<Slots | After> => {
      const a = await this.portalAppointmentOrRefusal(c, appointmentId);
      if (a instanceof After) {
        return a;
      }
      const out = await this.slots(c, SQL.PORTAL_MOVE_SLOTS, [a.id, q.from, q.to], { bookingTypeId: a.booking_type_id, ...q });
      return a.can_change ? out : { ...out, slots: [] };
    });
  }

  private async portalAppointmentIn(c: Queryable, appointmentId: string): Promise<PortalAppointmentRow | null> {
    return (await c.query<PortalAppointmentRow>(SQL.PORTAL_APPOINTMENT, [appointmentId])).rows[0] ?? null;
  }

  private async portalAppointmentOrRefusal(c: Queryable, appointmentId: string): Promise<PortalAppointmentRow | After> {
    const a = await this.portalAppointmentIn(c, appointmentId);
    if (!a || a.seats.length === 0) {
      await c.query(SQL.ACCESS_LOG, ['view', 'appointment', null, appointmentId, null, 'denied']);
      return new After(notFound());
    }
    await c.query(SQL.ACCESS_LOG, ['view', 'appointment', null, appointmentId, null, 'allowed']);
    return a;
  }

  private async portalAgain(c: Queryable, id: string): Promise<PortalAppointmentDetail | null> {
    const a = await this.portalAppointmentIn(c, id);
    if (!a) {
      return null;
    }
    await c.query(SQL.ACCESS_LOG, ['view', 'appointment', null, id, null, 'allowed']);
    return this.portalDetail(c, a);
  }

  /**
   * A parent books their own child (PRD FR-23 to FR-26). The therapist is whoever lfh.free_slots() offers that
   * time for; the room, the length and what the seat starts as are the database's (§5.11, §5.16, §5.23). The
   * body can name none of them (§5.15, permission case 9).
   */
  portalBook(principal: Principal, reqId: string, body: PortalBookDto, idem: Idempotency): Promise<Written<PortalAppointmentDetail>> {
    return this.write(
      principal,
      reqId,
      idem,
      201,
      async (c) => {
        const guardianId = await this.ownClient(c, body.clientId);
        if (guardianId instanceof After) {
          return guardianId;
        }
        const bookable = (await c.query<{ ok: boolean }>(SQL.PORTAL_BOOKABLE, [body.clientId, body.bookingTypeId])).rows[0]?.ok === true;
        if (!bookable) {
          throw new ProblemException(409, 'not_open_for_booking', 'This service can’t be booked online yet.');
        }
        const type = (await c.query<TypeRow>(SQL.TYPE_FOR_BOOKING, [body.bookingTypeId, body.mode, null])).rows[0]!;
        if (!type.mode_ok) {
          throw new ProblemException(409, 'mode_not_allowed', 'This service isn’t offered that way.');
        }
        const therapistId = (await c.query<{ id: string }>(SQL.PORTAL_THERAPIST_FOR, [type.id, body.mode, body.start])).rows[0]?.id;
        if (!therapistId) {
          throw slotTaken();
        }
        const slot = (await c.query<{ ahead: boolean; end_at: Date }>(SQL.SLOT_FOR, [body.start, type.id, body.mode])).rows[0]!;

        let consentId: string | null = null;
        if (body.mode === 'online') {
          consentId = (await c.query<{ id: string }>(SQL.CONSENT_IN_FORCE, [body.clientId, type.id])).rows[0]?.id ?? null;
          if (!consentId) {
            const text = await this.consentText(c);
            if (!text) {
              throw new ProblemException(409, 'online_closed', 'Online booking is closed until the consent wording is approved.');
            }
            if (body.consentVersion !== text.version) {
              throw new ProblemException(409, 'consent_required', 'An online session needs the online-session consent first.', [
                { field: 'consentVersion', code: body.consentVersion ? 'not_current' : 'required' },
              ]);
            }
            consentId = (await c.query<{ id: string }>(SQL.CONSENT_INSERT, [body.clientId, type.id, guardianId, 'portal'])).rows[0]?.id ?? null;
            if (!consentId) {
              // A consent for this child is on file under another guardian, which this parent can't use (DM 4.5).
              throw new ProblemException(409, 'contact_clinic', 'This can’t be booked here. Please contact the clinic.');
            }
          }
        }

        const id = (await c.query<{ id: string }>(SQL.NEW_ID)).rows[0]!.id;
        await this.insertAppointment(c, id, type.id, therapistId, body.mode, body.start, slot.end_at);
        await c.query(SQL.SEAT_INSERT, [id, body.clientId, guardianId, type.parent_seat_status, consentId, [], null]);
        await c.query(SQL.ACCESS_LOG, ['view', 'appointment', body.clientId, id, guardianId, 'allowed']);
        return { id, value: await this.portalDetail(c, (await this.portalAppointmentIn(c, id))!) };
      },
      (c, id) => this.portalAgain(c, id),
    );
  }

  /**
   * A parent moves their own single-client session (§5.15; PRD FR-27). The database refuses a Dyad or class,
   * a change inside the cancel window, and a time outside the booking window or working hours; the time must
   * also be one lfh.free_slots() offers, so buffers hold (§6.12).
   */
  portalMove(principal: Principal, reqId: string, appointmentId: string, start: string, idem: Idempotency): Promise<Written<PortalAppointmentDetail>> {
    return this.write(
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const a = await this.portalAppointmentOrRefusal(c, appointmentId);
        if (a instanceof After) {
          return a;
        }
        if (a.status === 'cancelled' || a.status === 'completed') {
          throw closed();
        }
        if (new Date(start).getTime() !== a.start_at.getTime()) {
          const free = (await c.query<{ ok: boolean }>(SQL.PORTAL_SLOT_FREE, [a.id, start])).rows[0]?.ok === true;
          await c.query(SQL.PORTAL_MOVE, [a.id, start]); // the guard's refusals come first (§5.15)
          if (!free) {
            throw slotTaken();
          }
        }
        return { id: a.id, value: await this.portalDetail(c, (await this.portalAppointmentIn(c, a.id))!) };
      },
      (c, id) => this.portalAgain(c, id),
    );
  }

  /** A parent cancels their own single-client session before the cancel window (§5.15). */
  portalCancel(principal: Principal, reqId: string, appointmentId: string, idem: Idempotency): Promise<Written<PortalAppointmentDetail>> {
    return this.write(
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const a = await this.portalAppointmentOrRefusal(c, appointmentId);
        if (a instanceof After) {
          return a;
        }
        if (a.status === 'cancelled' || a.status === 'completed') {
          throw closed();
        }
        await c.query(SQL.PORTAL_CANCEL, [a.id]);
        return { id: a.id, value: await this.portalDetail(c, (await this.portalAppointmentIn(c, a.id))!) };
      },
      (c, id) => this.portalAgain(c, id),
    );
  }
}
