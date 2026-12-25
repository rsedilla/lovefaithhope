import { Injectable } from '@nestjs/common';
import type { Principal } from '../common/access.js';
import { log } from '../common/logger.js';
import { ProblemException } from '../common/problem.js';
import { After, type Idempotency, type Written, fromDatabase, idempotentWrite, paymentNeeded } from '../booking/booking.service.js';
import { ACCESS_LOG } from '../booking/booking.sql.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable, sqlState } from '../db/pool.js';
import type { SessionMode } from '../schedule/schedule.dto.js';
import { clinicIso } from '../schedule/time.js';
import type { BookingAnswered, BookingDeclined, BookingRequest, BookingRequests, BookingRequestsCount } from './booking-requests.dto.js';
import * as SQL from './booking-requests.sql.js';

// The clinic answers the bookings that wait for it (SKILL.md §5.35; ADR 0056). Office accounts only (§4.23): the
// route says so, every statement says so again, and the database has the last word (§4.6): only the office may
// confirm a seat, and a seat that needs payment is never confirmed without an approved proof, by any field (§5.18).
// An answer names the version the page showed and is checked while the session's row is held, so a move, a cancel or
// a second answer at the same moment can't slip in between the check and the write (the way a session record is
// saved, ADR 0053). The emails are queued by the database's triggers in the same transaction (§8.2), never here.

interface Row {
  appointment_id: string;
  seat_id: string;
  client_id: string;
  version: string;
  start_at: Date;
  end_at: Date;
  service: string;
  mode: SessionMode;
  child_first_name: string;
  child_initial: string;
  parent_name: string;
  booked_at: Date;
  ended: boolean;
  will_email: boolean;
  contact_linked: boolean;
  contact_can_book: boolean;
}

interface State {
  status: string;
  version: string;
  ended: boolean;
  live: number;
  seat_id: string | null;
  seat_status: string | null;
  payment_required: boolean | null;
  linked: boolean | null;
}

type Refusal = 'booking_changed' | 'appointment_closed' | 'already_confirmed' | 'payment_needed' | 'session_over' | 'link_ended' | 'not_found';

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');

const REFUSALS: Readonly<Record<Refusal, () => ProblemException>> = {
  not_found: notFound,
  payment_needed: paymentNeeded,
  booking_changed: () => new ProblemException(409, 'booking_changed', 'This booking changed. Read it again before you answer.'),
  appointment_closed: () => new ProblemException(409, 'appointment_closed', 'This session is over or cancelled.'),
  already_confirmed: () => new ProblemException(409, 'already_confirmed', 'This booking is already confirmed.'),
  link_ended: () =>
    new ProblemException(409, 'link_ended', 'This contact’s link to the client has ended, so the booking can’t be confirmed with them.'),
  session_over: () => new ProblemException(409, 'session_over', 'This session’s time has passed. Record it or cancel it.'),
};

/** "Ana Reyes Santos" as first name and the last word's first letter, the short name staff lists use. */
function shortParent(full: string): { firstName: string; initial: string } {
  const words = full.trim().split(/\s+/).filter(Boolean);
  const last = words.length > 1 ? [...words[words.length - 1]!][0] : undefined;
  return { firstName: words[0] ?? '', initial: last ? last.toUpperCase() : '' };
}

function request(r: Row): BookingRequest {
  return {
    appointmentId: r.appointment_id,
    seatId: r.seat_id,
    clientId: r.client_id,
    version: r.version,
    start: clinicIso(r.start_at),
    end: clinicIso(r.end_at),
    service: r.service,
    mode: r.mode,
    child: { firstName: r.child_first_name, initial: (r.child_initial ?? '').toUpperCase() },
    parent: shortParent(r.parent_name),
    bookedAt: clinicIso(r.booked_at),
    sessionEnded: r.ended,
    willEmail: r.will_email,
    contactLinked: r.contact_linked,
    contactCanBook: r.contact_can_book,
  };
}

/**
 * Why an answer can't be given now, or null. The order matters to the page: what the booking has become comes before
 * "you looked at an older version", so a cancelled or confirmed booking never reads as "moved".
 */
export function refusalOf(s: State | undefined, version: string, answer: 'confirm' | 'decline'): Refusal | null {
  if (!s || !s.seat_id || s.live > 1) {
    return 'not_found';
  }
  if (s.status === 'cancelled' || s.status === 'completed' || s.seat_status === 'cancelled') {
    return 'appointment_closed';
  }
  if (s.seat_status !== 'pending') {
    return 'already_confirmed';
  }
  if (s.payment_required) {
    // Never answered here (§5.23 to §5.25). Confirm says where it is answered; Decline has nothing to say about it.
    return answer === 'confirm' ? 'payment_needed' : 'not_found';
  }
  if (s.version !== version) {
    return 'booking_changed';
  }
  if (s.ended) {
    return 'session_over';
  }
  // The database confirms a seat only for a contact with a confirmed link, and nothing sets that aside (its rule,
  // LF022). Said in words here instead of as that refusal's 404. Declining stays possible: it cancels.
  return answer === 'confirm' && !s.linked ? 'link_ended' : null;
}

@Injectable()
export class BookingRequestsService {
  constructor(private readonly db: AppDb) {}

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

  count(principal: Principal, reqId: string): Promise<BookingRequestsCount> {
    return this.read(principal, reqId, async (c) => ({ waiting: (await c.query<{ waiting: number }>(SQL.COUNT, [])).rows[0]!.waiting }));
  }

  /** The waiting bookings, soonest first. One access-log row for the look (§10.5). */
  list(principal: Principal, reqId: string): Promise<BookingRequests> {
    return this.read(principal, reqId, async (c) => {
      const rows = (await c.query<Row>(SQL.LIST, [])).rows;
      await c.query(ACCESS_LOG, ['list', 'appointment', null, null, null, 'allowed']);
      return { requests: rows.map(request) };
    });
  }

  /** One waiting booking; anything else answers the same 404 (§4.4), logged either way (§10.5). */
  one(principal: Principal, reqId: string, appointmentId: string): Promise<BookingRequest> {
    return this.read(principal, reqId, async (c) => {
      const r = (await c.query<Row>(SQL.ONE, [appointmentId])).rows[0];
      await c.query(ACCESS_LOG, ['view', 'appointment', r?.client_id ?? null, appointmentId, null, r ? 'allowed' : 'not_found']);
      return r ? request(r) : new After(notFound());
    });
  }

  private async answered(c: Queryable, appointmentId: string, kinds: readonly string[]): Promise<BookingAnswered> {
    return { emailQueued: (await c.query<{ queued: boolean }>(SQL.EMAIL_QUEUED, [appointmentId, kinds])).rows[0]?.queued === true };
  }

  private async declined(c: Queryable, appointmentId: string): Promise<BookingDeclined> {
    const { emailQueued } = await this.answered(c, appointmentId, ['appointment_cancelled', 'class_cancelled']);
    return { emailQueued, linkEnded: (await c.query<{ ended: boolean }>(SQL.LINK_ENDED, [appointmentId])).rows[0]?.ended === true };
  }

  private async confirmSeat(c: Queryable, seatId: string): Promise<{ rowCount: number | null }> {
    try {
      return await c.query(SQL.CONFIRM, [seatId]);
    } catch (error) {
      // The link ended after STATE read it, while this confirm waited for its turn. Thrown, so nothing is kept.
      throw sqlState(error) === 'LF022' ? REFUSALS.link_ended() : error;
    }
  }

  /** `told` reads what the answer says, after the write and again on a retry with the same key (§11.5). */
  private answer<T extends BookingAnswered>(
    principal: Principal,
    reqId: string,
    appointmentId: string,
    version: string,
    idem: Idempotency,
    what: 'confirm' | 'decline',
    told: (c: Queryable, id: string) => Promise<T>,
  ): Promise<Written<T>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const held = (await c.query(SQL.LOCK, [appointmentId])).rowCount === 1;
        // A new statement after the lock: it sees what a change that held the row before us has committed.
        const s = held ? (await c.query<State>(SQL.STATE, [appointmentId])).rows[0] : undefined;
        const refusal = refusalOf(s, version, what);
        const outcome = refusal ?? 'done';
        await c.query(ACCESS_LOG, ['view', 'appointment', null, appointmentId, null, refusal === 'not_found' ? 'not_found' : 'allowed']);
        log('info', `booking_requests.${what}`, { reqId, userId: principal.userId, outcome });
        if (refusal) {
          return new After(REFUSALS[refusal]());
        }
        const done = what === 'confirm' ? await this.confirmSeat(c, s!.seat_id!) : await c.query(SQL.DECLINE, [appointmentId]);
        if (done.rowCount !== 1) {
          // The checks above ran under the lock, so this is the database saying no in a way they don't know.
          throw new Error(`booking request ${what}: no row changed`);
        }
        return { id: appointmentId, value: await told(c, appointmentId) };
      },
      told,
    );
  }

  /** Confirms the booking. Never a seat that needs payment; no field of the body can ask for that (§5.18, §11.6). */
  confirm(principal: Principal, reqId: string, appointmentId: string, version: string, idem: Idempotency): Promise<Written<BookingAnswered>> {
    return this.answer(principal, reqId, appointmentId, version, idem, 'confirm', (c, id) => this.answered(c, id, ['booking_confirmed', 'seat_confirmed']));
  }

  /** Declines the booking: the session is cancelled as `clinic_declined` and its time is free again. */
  decline(principal: Principal, reqId: string, appointmentId: string, version: string, idem: Idempotency): Promise<Written<BookingDeclined>> {
    return this.answer(principal, reqId, appointmentId, version, idem, 'decline', (c, id) => this.declined(c, id));
  }
}
