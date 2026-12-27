import { Inject, Injectable } from '@nestjs/common';
import type { Principal } from '../common/access.js';
import { ProblemException } from '../common/problem.js';
import { SlidingWindowLimiter } from '../assessment-requests/rate-limiter.js';
import { After as Refused, type Idempotency, type Written, fromDatabase, idempotentWrite, requestHash } from '../booking/booking.service.js';
import * as BOOKING from '../booking/booking.sql.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable, sqlState } from '../db/pool.js';
import { seatState } from '../schedule/schedule.service.js';
import { clinicIso } from '../schedule/time.js';
import { cleanImage, decodeBase64 } from './image.js';
import type {
  AddedProof,
  ClinicProof,
  ClinicProofState,
  NoProofList,
  ParentAddedProof,
  ParentRemovedProof,
  PaymentMethod,
  PaymentReview,
  PaymentSeat,
  ProofSeat,
  ProofSource,
  ProofStatus,
  RejectReason,
  ReviewDecision,
  ReviewList,
  StaffProofDto,
} from './payments.dto.js';
import * as SQL from './payments.sql.js';

// Payment screenshots (SKILL.md §5.22-5.27; ADR 0046 Decision 3, ADR 0047). A coordinator or admin adds, to
// one family's seat, the screenshot the family sent by Messenger or email. The upload never confirms the seat
// and never calls approve_payment(): approving stays its own step (§5.25, case 16). The review step reads one
// proof, serves its image only through lfh.payment_proof_image() (which logs every call, §5.26), and approves
// or rejects it only through lfh.approve_payment() / lfh.reject_payment(): approving confirms that one seat in
// the same transaction, and any refusal of the confirm rolls the approval back (§5.25, §16.63). Every rule is the
// database's (db/migrations/0005, 0016); this service checks and cleans the image (§5.24), writes the two rows
// under an Idempotency-Key (§11.5) and turns the database's refusals into answers (§11.4). Nothing about an
// image, a file name or a reference number is logged (§5.27, §10.8, case 14). Every read that names a child
// writes one audit.access_log row, also a refused one (§10.5).

/** Uploads one account may send per hour (§5.24 "a per-account rate limit"; an app setting, not a rule value). */
export const UPLOADS_PER_HOUR = 30;
export const PROOF_UPLOAD_LIMITER = Symbol('PROOF_UPLOAD_LIMITER');

export function uploadLimiter(): SlidingWindowLimiter {
  return new SlidingWindowLimiter(UPLOADS_PER_HOUR, 60 * 60 * 1000);
}

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');

/** The database confirms no seat for a contact without a confirmed link (LF022, never set aside; §5.18). */
const linkEnded = (): ProblemException =>
  new ProblemException(409, 'link_ended', 'This contact’s link to the client has ended, so the seat can’t be confirmed. The proof is still waiting.');

/** A refusal to answer with after the transaction commits, so its access-log row stays (§10.5). */
class After {
  constructor(readonly problem: ProblemException) {}
}

interface SeatRow {
  participant_id: string;
  appointment_id: string;
  start_at: Date;
  end_at: Date;
  mode: ProofSeat['mode'];
  service: string;
  child_first_name: string;
  child_family_name: string;
  parent_name: string;
  has_account: boolean;
  proofs_sent: number;
  not_accepted: number;
  removed_by_family: number;
  more_allowed: number;
}

interface PaymentSeatRow extends SeatRow {
  client_id: string;
  guardian_id: string;
  seat_status: 'pending' | 'confirmed' | 'waitlisted' | 'cancelled' | 'attended' | 'no_show';
  payment_required: boolean;
  session_cancelled: boolean;
  waiting: { paymentId: string; source: ProofSource; at: string } | null;
  approved_at: Date | null;
  open_for_proof: boolean;
  will_email: boolean;
  contact_linked: boolean;
}

interface ReviewRow extends SeatRow {
  contact_linked: boolean;
  payment_id: string;
  method: PaymentMethod;
  added_at: Date;
  source: ProofSource;
  by_you: boolean;
  added_by_name: string | null;
}

interface ProofReviewRow extends ReviewRow {
  reference_no: string | null;
  status: ProofStatus;
  reject_reason: RejectReason | null;
  reviewed_at: Date | null;
  reviewed_by_you: boolean | null;
  image_kept: boolean;
  number: number;
  client_id: string;
  guardian_id: string;
  seat_status: PaymentSeatRow['seat_status'];
  payment_required: boolean;
  session_cancelled: boolean;
  will_email: boolean;
  contact_linked: boolean;
}

export type Decision = { kind: 'approve' } | { kind: 'reject'; reason: RejectReason };

function proofSeat(r: SeatRow): ProofSeat {
  return {
    participantId: r.participant_id,
    appointmentId: r.appointment_id,
    start: clinicIso(r.start_at),
    end: clinicIso(r.end_at),
    service: r.service,
    mode: r.mode,
    childFirstName: r.child_first_name,
    childFamilyName: r.child_family_name,
    parentName: r.parent_name,
    hasAccount: r.has_account,
    proofsSent: r.proofs_sent,
    notAccepted: r.not_accepted,
    removedByFamily: r.removed_by_family,
    moreAllowed: r.more_allowed,
  };
}

function paymentSeat(r: PaymentSeatRow): PaymentSeat {
  return {
    ...proofSeat(r),
    state: seatState(r.seat_status, r.payment_required),
    sessionCancelled: r.session_cancelled,
    waiting: r.waiting ? { paymentId: r.waiting.paymentId, source: r.waiting.source, addedAt: clinicIso(new Date(r.waiting.at)) } : null,
    approvedAt: r.approved_at ? clinicIso(r.approved_at) : null,
    canAdd: r.open_for_proof && r.more_allowed > 0,
    willEmail: r.will_email,
    contactLinked: r.contact_linked,
  };
}

function paymentReview(r: ProofReviewRow): PaymentReview {
  return {
    ...proofSeat(r),
    paymentId: r.payment_id,
    method: r.method,
    addedAt: clinicIso(r.added_at),
    addedBy: { source: r.source, name: r.added_by_name ?? '', you: r.by_you },
    status: r.status,
    referenceNo: r.reference_no,
    rejectReason: r.reject_reason,
    reviewedAt: r.reviewed_at ? clinicIso(r.reviewed_at) : null,
    reviewedByYou: r.reviewed_by_you === true,
    number: r.number,
    imageKept: r.image_kept,
    state: seatState(r.seat_status, r.payment_required),
    sessionCancelled: r.session_cancelled,
    willEmail: r.will_email,
    contactLinked: r.contact_linked,
  };
}

const CLINIC_STATE: Readonly<Record<string, ClinicProofState>> = {
  submitted: 'checking',
  approved: 'approved',
  rejected: 'not_accepted',
};

function imageProblem(code: 'not_an_image' | 'too_large'): ProblemException {
  return new ProblemException(
    400,
    'validation_failed',
    code === 'too_large' ? 'The picture is larger than 5 MB.' : 'The file isn’t a PNG, JPEG or WebP picture.',
    [{ field: 'image', code }],
  );
}

/**
 * The database's refusal of a decision, in words for the review screen (design screen 21). Everything here was
 * rolled back: the proof still waits and no email was queued.
 */
function decisionRefusal(error: unknown, principal: Principal, decision: Decision): unknown {
  if (error instanceof ProblemException) {
    return error;
  }
  const state = sqlState(error);
  switch (state) {
    case undefined:
      return error;
    case '40P01':
      return new ProblemException(503, 'try_again', 'Please try again.');
    case '42501':
    case '23503':
      return notFound();
    case 'LF032':
      // Reviewed a moment ago by someone else, withdrawn, or the seat is no longer pending.
      return new ProblemException(409, 'proof_not_waiting', 'This proof isn’t waiting for review any more. Nothing was changed.');
    default:
      break;
  }
  if (decision.kind !== 'approve') {
    return error;
  }
  if (state === 'LF022') {
    // The link ended after decide() read it, while this approval waited for its turn.
    return linkEnded();
  }
  // Approving confirms the seat, so the seat's own rules run (capacity, overlap, consent, booking rules): the
  // booking words say which. Any other refusal of the confirm is still a refusal, never a 500 with half a change.
  const mapped = fromDatabase(error, principal.role);
  if (mapped instanceof ProblemException) {
    return mapped;
  }
  if (state.startsWith('LF') || state.startsWith('23')) {
    return new ProblemException(409, 'seat_not_confirmed', 'The seat couldn’t be confirmed, so the proof wasn’t approved. Nothing was changed.');
  }
  return error;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: AppDb,
    @Inject(PROOF_UPLOAD_LIMITER) private readonly limiter: SlidingWindowLimiter,
  ) {}

  /** A read: one transaction; a refusal the function returns is thrown after the commit. */
  private async read<T>(principal: Principal, reqId: string, fn: (c: Queryable) => Promise<T | After>): Promise<T> {
    let out: T | After;
    try {
      out = await this.db.asActor(principal, reqId, fn);
    } catch (error) {
      throw sqlState(error) === '42501' ? notFound() : error;
    }
    if (out instanceof After) {
      throw out.problem;
    }
    return out;
  }

  private async seatIn(c: Queryable, participantId: string): Promise<PaymentSeatRow | undefined> {
    return (await c.query<PaymentSeatRow>(SQL.PAYMENT_SEAT, [participantId])).rows[0];
  }

  /** The seat, or a logged not-found refusal. */
  private async seatOrRefusal(c: Queryable, participantId: string): Promise<PaymentSeatRow | After> {
    const row = await this.seatIn(c, participantId);
    if (!row) {
      await c.query(BOOKING.ACCESS_LOG, ['view', 'client', null, null, null, 'not_found']);
      return new After(notFound());
    }
    await c.query(BOOKING.ACCESS_LOG, ['view', 'client', row.client_id, row.appointment_id, row.guardian_id, 'allowed']);
    return row;
  }

  // ---- staff (coordinator or admin only; the controller's @Roles and the SQL's is_office() both say so) ----

  /** The "No proof yet" list (ADR 0047 Decision 1). */
  noProof(principal: Principal, reqId: string, q: string): Promise<NoProofList> {
    return this.read(principal, reqId, async (c) => {
      const rows = (await c.query<SeatRow>(SQL.NO_PROOF_SEATS, [q.toLowerCase()])).rows;
      const total = (await c.query<{ total: number }>(SQL.NO_PROOF_TOTAL, [])).rows[0]?.total ?? 0;
      // The answer names children: one access-log row per read (§10.5).
      await c.query(BOOKING.ACCESS_LOG, ['list', 'client', null, null, null, 'allowed']);
      return { total, seats: rows.map(proofSeat) };
    });
  }

  /** One seat for the add form. */
  seat(principal: Principal, reqId: string, participantId: string): Promise<PaymentSeat> {
    return this.read(principal, reqId, async (c) => {
      const row = await this.seatOrRefusal(c, participantId);
      return row instanceof After ? row : paymentSeat(row);
    });
  }

  /** Proofs waiting for review, with who added each (ADR 0047 Decision 4). */
  toReview(principal: Principal, reqId: string): Promise<ReviewList> {
    return this.read(principal, reqId, async (c) => {
      const rows = (await c.query<ReviewRow>(SQL.TO_REVIEW, [])).rows;
      await c.query(BOOKING.ACCESS_LOG, ['list', 'client', null, null, null, 'allowed']);
      return {
        proofs: rows.map((r) => ({
          ...proofSeat(r),
          paymentId: r.payment_id,
          method: r.method,
          addedAt: clinicIso(r.added_at),
          addedBy: { source: r.source, name: r.added_by_name ?? '', you: r.by_you },
          contactLinked: r.contact_linked,
        })),
      };
    });
  }

  /**
   * Adds the screenshot a family sent to their seat (§5.24). Per-account rate limit first, then the image is
   * checked and cleaned, then both rows are written in one transaction with the Idempotency-Key row. Never
   * approves: the seat stays waiting for payment (§5.25, case 16).
   */
  addProof(principal: Principal, reqId: string, participantId: string, body: StaffProofDto, idem: Idempotency): Promise<Written<AddedProof>> {
    return this.upload(principal, reqId, participantId, body, idem, {
      check: (c, id) => this.seatOrRefusal(c, id),
      value: async (c, id, paymentId) => ({ paymentId, seat: paymentSeat((await this.seatIn(c, id))!) }),
      seatNow: (c, id) => this.seatIn(c, id).then((r) => (r ? { approved: r.approved_at !== null, cancelled: r.session_cancelled || r.seat_status === 'cancelled' } : undefined)),
    });
  }

  /**
   * The parent sends a payment screenshot for their own seat in the portal (§5.24; design/payment-proof option A).
   * The same checks as a staff upload; the database decides whether the seat can take it (payment_parent_insert:
   * the own seat, pending, needing payment, session not cancelled; one waiting, 3 per seat). Another family's
   * seat, a second guardian of the same child and a seat that doesn't exist all answer the same 404 (case 15).
   */
  addOwnProof(principal: Principal, reqId: string, participantId: string, body: StaffProofDto, idem: Idempotency): Promise<Written<ParentAddedProof>> {
    const own = (c: Queryable, id: string) =>
      c.query<{ client_id: string; appointment_id: string; seat_status: string; session_cancelled: boolean }>(SQL.PARENT_PAY_SEAT, [id]).then((r) => r.rows[0]);
    return this.upload(principal, reqId, participantId, body, idem, {
      check: async (c, id) => {
        const seat = await own(c, id);
        if (!seat) {
          await c.query(BOOKING.ACCESS_LOG, ['view', 'appointment', null, null, null, 'denied']);
          return new After(notFound());
        }
        await c.query(BOOKING.ACCESS_LOG, ['view', 'appointment', seat.client_id, seat.appointment_id, null, 'allowed']);
        return seat;
      },
      value: async (c, id, paymentId) => ({ paymentId, appointmentId: (await own(c, id))!.appointment_id }),
      seatNow: (c, id) =>
        own(c, id).then((r) => (r ? { approved: r.seat_status === 'confirmed', cancelled: r.session_cancelled || r.seat_status === 'cancelled' } : undefined)),
      // A parent's insert on a seat that can't take a proof is refused by row-level security (payment_parent_insert,
      // 42501): on the parent's own seat that is said in words; on any other seat it stays a 404 (case 15).
      deniedOnOwnSeat: true,
    });
  }

  /**
   * A parent takes back the screenshot they sent themselves while it still waits for the clinic's check (§5.29; ADR
   * 0057). The route names only the seat: which screenshot is never the caller's choice. Another family's seat, or a
   * child no longer linked, answers 404 (§4.4; case 15). Nothing of the parent's own waiting there (approved, not
   * accepted, already removed, added by the clinic, none) answers 409 `proof_not_waiting`, and the page reads the
   * appointment again. The seat is neither confirmed nor cancelled by this; nobody is emailed. A repeat with the same
   * key answers the same and removes nothing more (§11.5).
   */
  removeOwnProof(principal: Principal, reqId: string, participantId: string, idem: Idempotency): Promise<Written<ParentRemovedProof>> {
    return idempotentWrite<ParentRemovedProof>(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const seat = (await c.query<{ client_id: string; appointment_id: string }>(SQL.PARENT_PAY_SEAT, [participantId])).rows[0];
        if (!seat) {
          await c.query(BOOKING.ACCESS_LOG, ['view', 'appointment', null, null, null, 'denied']);
          return new Refused(notFound());
        }
        await c.query(BOOKING.ACCESS_LOG, ['view', 'appointment', seat.client_id, seat.appointment_id, null, 'allowed']);
        const own = (await c.query<{ id: string }>(SQL.OWN_WAITING_UPLOAD, [participantId])).rows[0];
        const removed = own ? (await c.query(SQL.WITHDRAW_OWN, [own.id])).rowCount === 1 : false;
        if (!own || !removed) {
          return new Refused(new ProblemException(409, 'proof_not_waiting', 'There is no screenshot of yours waiting to be checked here.'));
        }
        return { id: own.id, value: { appointmentId: seat.appointment_id } };
      },
      async (c, id) => {
        const r = (await c.query<{ appointment_id: string }>(SQL.OWN_WITHDRAWN, [id])).rows[0];
        return r ? { appointmentId: r.appointment_id } : null;
      },
    );
  }

  private async upload<V>(
    principal: Principal,
    reqId: string,
    participantId: string,
    body: StaffProofDto,
    idem: Idempotency,
    side: {
      /** The seat, or a logged not-found refusal (§10.5). */
      check: (c: Queryable, participantId: string) => Promise<unknown>;
      value: (c: Queryable, participantId: string, paymentId: string) => Promise<V>;
      /** Read again after an LF032, to say why (already paid, cancelled). */
      seatNow: (c: Queryable, participantId: string) => Promise<{ approved: boolean; cancelled: boolean } | undefined>;
      deniedOnOwnSeat?: boolean;
    },
  ): Promise<Written<V>> {
    const rate = this.limiter.hit(principal.userId);
    if (!rate.allowed) {
      throw new ProblemException(429, 'too_many_uploads', 'Too many uploads in a short time. Please wait, then try again.', undefined, {
        'Retry-After': String(rate.retryAfterSeconds),
      });
    }
    const decoded = decodeBase64(body.image);
    if (!decoded) {
      throw imageProblem('not_an_image');
    }
    const image = cleanImage(decoded);
    if (!image.ok) {
      throw imageProblem(image.problem);
    }
    const hash = requestHash(idem.route, { method: body.method, referenceNo: body.referenceNo ?? null, image: body.image });

    const once = (): Promise<Written<V> | After> =>
      this.db.asActor(principal, reqId, async (c): Promise<Written<V> | After> => {
        await c.query(BOOKING.IDEM_PURGE, [idem.key]);
        const claimed = await c.query(BOOKING.IDEM_CLAIM, [idem.key, hash]);
        if (claimed.rowCount === 0) {
          const seen = (
            await c.query<{ request_hash: Buffer; state: string; resource_id: string | null }>(BOOKING.IDEM_READ, [idem.key])
          ).rows[0];
          if (seen && !seen.request_hash.equals(hash)) {
            throw new ProblemException(422, 'idempotency_key_reused', 'This Idempotency-Key was used for another request.');
          }
          if (!seen || seen.state !== 'done' || !seen.resource_id) {
            throw new ProblemException(409, 'request_in_progress', 'This request is still running. Please try again.');
          }
          // The replayed answer names the child again: it is read through the logging path (§10.5).
          const mine = (await c.query<{ participant_id: string }>(SQL.OWN_PAYMENT_SEAT, [seen.resource_id])).rows[0];
          if (!mine) {
            await c.query(BOOKING.ACCESS_LOG, ['view', 'client', null, null, null, 'not_found']);
            return new After(notFound());
          }
          const again = await side.check(c, mine.participant_id);
          if (again instanceof After) {
            return again;
          }
          return { value: await side.value(c, mine.participant_id, seen.resource_id), replayed: true };
        }
        const seat = await side.check(c, participantId);
        if (seat instanceof After) {
          // The refusal commits for its access-log row; the key must not stay behind half-done.
          await c.query(BOOKING.IDEM_PURGE_OWN, [idem.key]);
          return seat;
        }
        const id = (await c.query<{ id: string }>(BOOKING.NEW_ID, [])).rows[0]!.id;
        await c.query(SQL.PAYMENT_INSERT, [id, participantId, body.method, body.referenceNo ?? null]);
        await c.query(SQL.PROOF_INSERT, [id, image.type, image.bytes]);
        await c.query(BOOKING.IDEM_DONE, [idem.key, 201, id]);
        return { value: await side.value(c, participantId, id), replayed: false };
      });

    let out: Written<V> | After;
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
      throw await this.uploadRefusal(error, principal, reqId, participantId, side.seatNow, side.deniedOnOwnSeat === true);
    }
    if (out instanceof After) {
      throw out.problem;
    }
    return out;
  }

  /**
   * The database's refusal of an upload, in words for the screen. LF032 alone doesn't say why, so the seat is
   * read again in a new transaction: already paid, cancelled meanwhile, or changed for another reason (spec
   * §10, SU-57, SU-58, SU-61).
   */
  private async uploadRefusal(
    error: unknown,
    principal: Principal,
    reqId: string,
    participantId: string,
    seatNow: (c: Queryable, participantId: string) => Promise<{ approved: boolean; cancelled: boolean } | undefined>,
    deniedOnOwnSeat: boolean,
  ): Promise<unknown> {
    const state = sqlState(error);
    switch (state) {
      case '40P01':
        return new ProblemException(503, 'try_again', 'Please try again.');
      case '23503':
        return notFound();
      case '42501':
        // For a parent, row-level security refuses an insert on a seat that can't take a proof now
        // (payment_parent_insert): on the parent's own seat that is said in words below; any other seat stays 404.
        return deniedOnOwnSeat ? this.closedSeat(principal, reqId, participantId, seatNow, true) : notFound();
      case 'LF030':
        return new ProblemException(409, 'proof_limit', 'This seat already has 3 screenshots, the most one seat can take. Nothing was added.');
      case '23505':
        return new ProblemException(409, 'proof_waiting', 'A screenshot for this seat is already waiting for review. Nothing was added.');
      case '23514':
        return imageProblem('not_an_image');
      case 'LF032':
        return this.closedSeat(principal, reqId, participantId, seatNow, false);
      default:
        return error;
    }
  }

  /** Why a seat can't take a proof now, read again in a new transaction: already paid, cancelled, or other. */
  private async closedSeat(
    principal: Principal,
    reqId: string,
    participantId: string,
    seatNow: (c: Queryable, participantId: string) => Promise<{ approved: boolean; cancelled: boolean } | undefined>,
    unknownIsNotFound: boolean,
  ): Promise<ProblemException> {
    const seat = await this.db.asActor(principal, reqId, (c) => seatNow(c, participantId)).catch(() => undefined);
    if (!seat && unknownIsNotFound) {
      return notFound();
    }
    if (seat?.approved) {
      return new ProblemException(409, 'already_paid', 'A screenshot for this seat was already approved, so the seat is confirmed. Nothing was added.');
    }
    if (seat?.cancelled) {
      return new ProblemException(409, 'session_cancelled', 'This session was cancelled, so the screenshot wasn’t added. Nothing was saved.');
    }
    return new ProblemException(409, 'seat_not_open', 'This seat can’t take a screenshot now. Nothing was added.');
  }

  // ---- review: one proof, its image, approve and reject (§5.25, §5.26) ----

  private async reviewIn(c: Queryable, paymentId: string): Promise<ProofReviewRow | undefined> {
    return (await c.query<ProofReviewRow>(SQL.PROOF_REVIEW, [paymentId])).rows[0];
  }

  /** The proof, or a logged not-found refusal (§10.5). */
  private async reviewOrRefusal(c: Queryable, paymentId: string): Promise<ProofReviewRow | After> {
    const row = await this.reviewIn(c, paymentId);
    if (!row) {
      await c.query(BOOKING.ACCESS_LOG, ['view', 'client', null, null, null, 'not_found']);
      return new After(notFound());
    }
    await c.query(BOOKING.ACCESS_LOG, ['view', 'client', row.client_id, row.appointment_id, row.guardian_id, 'allowed']);
    return row;
  }

  /** One proof for the review screen, without its image. */
  review(principal: Principal, reqId: string, paymentId: string): Promise<PaymentReview> {
    return this.read(principal, reqId, async (c) => {
      const row = await this.reviewOrRefusal(c, paymentId);
      return row instanceof After ? row : paymentReview(row);
    });
  }

  /**
   * The proof's image, through lfh.payment_proof_image() only: it decides (the uploader or the office, never a
   * therapist) and writes one access-log row per call, a refused one included; the refusal is answered after
   * the commit so the row stays (§5.26, §10.5). A deleted image is "not found".
   */
  image(principal: Principal, reqId: string, paymentId: string): Promise<{ type: string; bytes: Buffer }> {
    return this.read(principal, reqId, async (c) => {
      const row = (await c.query<{ content_type: string; image: Buffer }>(SQL.PROOF_IMAGE, [paymentId])).rows[0];
      return row ? { type: row.content_type, bytes: row.image } : new After(notFound());
    });
  }

  /** The answer after a decision, read in the same transaction. */
  private async decisionOf(c: Queryable, row: ProofReviewRow, decision: Decision): Promise<ReviewDecision> {
    const proof = paymentReview(row);
    const approved = decision.kind === 'approve' && row.status === 'approved';
    const queued = approved
      ? ((await c.query<{ queued: boolean }>(SQL.CONFIRMATION_QUEUED, [row.participant_id])).rows[0]?.queued ?? false)
      : false;
    const minutes =
      approved && row.mode === 'online' ? ((await c.query<{ minutes: number }>(SQL.JOIN_WINDOW, [row.appointment_id])).rows[0]?.minutes ?? null) : null;
    const next = (await c.query<{ payment_id: string; child_first_name: string; start_at: Date }>(SQL.NEXT_TO_REVIEW, [row.payment_id])).rows[0];
    if (next) {
      // "Next: <child>" names another seat's child: that read is in the access log too (§10.5).
      await c.query(BOOKING.ACCESS_LOG, ['list', 'client', null, null, null, 'allowed']);
    }
    return {
      proof,
      confirmationQueued: queued,
      joinWindowMinutes: minutes,
      next: next ? { paymentId: next.payment_id, childFirstName: next.child_first_name, start: clinicIso(next.start_at) } : null,
    };
  }

  /**
   * Approves or rejects one proof (§5.25), under an Idempotency-Key (§11.5): the key row, the decision and its
   * effects commit together, so a retry with the same key decides once and queues one confirmation. Approving
   * is lfh.approve_payment() alone: it confirms this seat (never another seat of the same session) and the
   * database's enqueue trigger queues the confirmation in the same transaction; if the confirm is refused,
   * nothing is kept. Rejecting is lfh.reject_payment() alone and leaves the seat pending. No message to the
   * family is queued for a rejection, whoever added the proof (ADR 0047 Decision 5; no notice kind exists).
   */
  async decide(principal: Principal, reqId: string, paymentId: string, decision: Decision, idem: Idempotency): Promise<Written<ReviewDecision>> {
    const hash = requestHash(idem.route, idem.body);
    const once = (): Promise<Written<ReviewDecision> | After> =>
      this.db.asActor(principal, reqId, async (c): Promise<Written<ReviewDecision> | After> => {
        await c.query(BOOKING.IDEM_PURGE, [idem.key]);
        const claimed = await c.query(BOOKING.IDEM_CLAIM, [idem.key, hash]);
        if (claimed.rowCount === 0) {
          const seen = (
            await c.query<{ request_hash: Buffer; state: string; resource_id: string | null }>(BOOKING.IDEM_READ, [idem.key])
          ).rows[0];
          if (seen && !seen.request_hash.equals(hash)) {
            throw new ProblemException(422, 'idempotency_key_reused', 'This Idempotency-Key was used for another request.');
          }
          if (!seen || seen.state !== 'done' || !seen.resource_id) {
            throw new ProblemException(409, 'request_in_progress', 'This request is still running. Please try again.');
          }
          const again = await this.reviewOrRefusal(c, seen.resource_id);
          return again instanceof After ? again : { value: await this.decisionOf(c, again, decision), replayed: true };
        }
        const row = await this.reviewOrRefusal(c, paymentId);
        if (row instanceof After) {
          // The refusal commits for its access-log row; the key must not stay behind half-done.
          await c.query(BOOKING.IDEM_PURGE_OWN, [idem.key]);
          return row;
        }
        // Said in words here instead of as the confirm's refusal. Only for a proof that could be approved otherwise: one
        // no longer waiting is the database's `proof_not_waiting`. Rejecting stays possible.
        if (decision.kind === 'approve' && !row.contact_linked && row.status === 'submitted' && row.seat_status === 'pending') {
          await c.query(BOOKING.IDEM_PURGE_OWN, [idem.key]);
          return new After(linkEnded());
        }
        const done =
          decision.kind === 'approve'
            ? await c.query<{ ok: boolean }>(SQL.APPROVE, [paymentId])
            : await c.query<{ ok: boolean }>(SQL.REJECT, [paymentId, decision.reason]);
        if (done.rows[0]?.ok !== true) {
          throw notFound();
        }
        await c.query(BOOKING.IDEM_DONE, [idem.key, 200, paymentId]);
        const after = (await this.reviewIn(c, paymentId))!;
        return { value: await this.decisionOf(c, after, decision), replayed: false };
      });

    let out: Written<ReviewDecision> | After;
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
      throw decisionRefusal(error, principal, decision);
    }
    if (out instanceof After) {
      throw out.problem;
    }
    return out;
  }

  // ---- parent ----

  /**
   * ADR 0047 Decision 2: whether the clinic added a payment screenshot for the parent's own seat, and where it
   * stands. Never its image, method or reference number. Another family's seat, a second guardian of the same
   * child and a seat that doesn't exist all get the same 404 (§4.4, case 15).
   */
  clinicProof(principal: Principal, reqId: string, participantId: string): Promise<ClinicProof> {
    return this.read(principal, reqId, async (c) => {
      const own = (await c.query<{ client_id: string; appointment_id: string }>(SQL.PARENT_OWN_SEAT, [participantId])).rows[0];
      if (!own) {
        await c.query(BOOKING.ACCESS_LOG, ['view', 'appointment', null, null, null, 'denied']);
        return new After(notFound());
      }
      await c.query(BOOKING.ACCESS_LOG, ['view', 'appointment', own.client_id, own.appointment_id, null, 'allowed']);
      const status = (await c.query<{ status: string | null }>(SQL.STAFF_PROOF_STATUS, [participantId])).rows[0]?.status ?? null;
      return { status: status ? (CLINIC_STATE[status] ?? null) : null };
    });
  }
}
