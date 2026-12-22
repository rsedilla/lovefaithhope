import { Injectable } from '@nestjs/common';
import { OFFICE_ROLES, type Principal } from '../common/access.js';
import { ProblemException } from '../common/problem.js';
import { After, BookingService, type Idempotency, type Written, fromDatabase, idempotentWrite } from '../booking/booking.service.js';
import { ACCESS_LOG, NEW_ID } from '../booking/booking.sql.js';
import { CONSENT_TEXT } from '../booking/booking.sql.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable } from '../db/pool.js';
import type { SessionMode } from '../schedule/schedule.dto.js';
import { seatState } from '../schedule/schedule.service.js';
import { clinicIso } from '../schedule/time.js';
import type {
  AacAnswers,
  AacBookDto,
  AacBooked,
  AacCardState,
  AacChip,
  AacDone,
  AacForm,
  AacList,
  AacPayment,
  AacRequestDto,
  AacScreening,
  AacSent,
  AgeGroup,
  AppointmentAacRequest,
  CloseReason,
  CommunicationMethod,
  PortalAac,
  PortalAacRequest,
  PreferredMode,
  StaffAacList,
  StaffAacRequest,
  StaffAacRow,
} from './aac.dto.js';
import type { Relationship } from '../children/relationships.js';
import * as SQL from './aac.sql.js';

// AAC screening requests (PRD FR-29, J9; ADR 0052; SKILL.md §5.21, §5.31, §5.32; design/aac-requests/spec.md). Every
// method runs in one transaction as the signed-in actor (§4.11). Migration 0025 decides who may ask, which step a
// request may take, and which of two answers wins; this service turns its answers into words for the screens.
// Every look at a request writes one audit.access_log row (resource `screening`), refused ones too (§10.5). No answer
// of the family, no name and no reason is logged (§10.8, case 14). Emails are queued by the database (§8.2).

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');

/** What the functions of 0025 answer, apart from `done`. */
function refusal(answer: string | undefined, parent: boolean): ProblemException {
  switch (answer) {
    case 'withdrawn':
      return new ProblemException(409, 'request_withdrawn', 'The parent withdrew this request.');
    case 'answered':
      return parent
        ? new ProblemException(409, 'already_answered', 'The clinic has already answered this request.')
        : new ProblemException(409, 'request_answered', 'This request already has an answer.');
    case 'not_linked':
      return new ProblemException(409, 'child_not_linked', 'Confirm the child link first, then book.');
    default:
      return notFound();
  }
}

/**
 * The office's refusal, telling a request withdrawn by the parent from one withdrawn when the parent's link to the
 * child ended (ADR 0055 Decision 14): 409 `request_withdrawn_link_ended` for the second.
 */
async function officeRefusal(c: Queryable, answer: string | undefined, requestId: string): Promise<ProblemException> {
  if (answer === 'withdrawn' && (await c.query<{ link_ended: boolean }>(SQL.WITHDRAWN_BY_LINK_END, [requestId])).rows[0]?.link_ended) {
    return new ProblemException(409, 'request_withdrawn_link_ended', 'This request was withdrawn when the parent’s link to the child ended.');
  }
  return refusal(answer, false);
}

interface ScreeningJson {
  appointmentId: string;
  start: string;
  end: string;
  mode: SessionMode;
  status: 'pending' | 'confirmed' | 'cancelled' | 'attended' | 'no_show' | 'waitlisted';
  paymentRequired: boolean;
}

/** The parent's own read also names the seat, for its payment state. The seat's ID is not sent on. */
interface PortalScreeningJson extends ScreeningJson {
  participantId: string;
  own: boolean;
}

const screening = (s: ScreeningJson | null): AacScreening | null =>
  s
    ? {
        appointmentId: s.appointmentId,
        start: clinicIso(new Date(s.start)),
        end: clinicIso(new Date(s.end)),
        mode: s.mode,
        state: seatState(s.status, s.paymentRequired),
      }
    : null;

interface AnswerRow {
  communication_methods: CommunicationMethod[];
  uses_aac_tool: boolean;
  aac_tool_name: string | null;
  preferred_mode: PreferredMode;
  home_languages: string[];
  note: string | null;
}

const answers = (r: AnswerRow): AacAnswers => ({
  communicationMethods: r.communication_methods,
  usesAacTool: r.uses_aac_tool,
  aacToolName: r.aac_tool_name,
  preferredMode: r.preferred_mode,
  homeLanguages: r.home_languages,
  note: r.note,
});

interface OfficeRow {
  request_id: string;
  client_id: string;
  child_name: string;
  child_initial: string;
  age_years: number | null;
  age_group: AgeGroup;
  guardian_id: string;
  parent_name: string;
  relationship: Relationship | 'self' | null;
  sent_at: Date;
  preferred_mode: PreferredMode;
  status: 'submitted' | 'under_review' | 'scheduled' | 'completed' | 'declined';
  version: number;
  previous_screening: Date | null;
  child_linked: boolean;
  parent_sees: boolean;
  screening: ScreeningJson | null;
  closed_at: Date | null;
  close_reason: CloseReason | null;
}

/** The request's status word. `again`: an earlier screening didn't go ahead; `unpaid`: the booked one waits for payment. */
export function aacChip(status: OfficeRow['status'], again: boolean, unpaid: boolean): AacChip {
  switch (status) {
    case 'submitted':
      return again ? 'again' : 'new';
    case 'under_review':
      return again ? 'again' : 'contacted';
    case 'scheduled':
      return unpaid ? 'waiting_for_payment' : 'booked';
    case 'completed':
      return 'done';
    default:
      return 'closed';
  }
}

const chip = (r: OfficeRow): AacChip =>
  aacChip(r.status, r.previous_screening !== null, r.screening?.status === 'pending' && r.screening.paymentRequired);

const row = (r: OfficeRow): StaffAacRow => ({
  requestId: r.request_id,
  clientId: r.client_id,
  childName: r.child_name,
  childInitial: r.child_initial,
  ageYears: r.age_years,
  ageGroup: r.age_group,
  guardianId: r.guardian_id,
  parentName: r.parent_name,
  relationship: r.relationship,
  sentAt: clinicIso(r.sent_at),
  preferredMode: r.preferred_mode,
  chip: chip(r),
  previousScreening: r.previous_screening ? clinicIso(r.previous_screening) : null,
  childLinked: r.child_linked,
  parentSees: r.parent_sees,
  screening: screening(r.screening),
  closedAt: r.closed_at ? clinicIso(r.closed_at) : null,
  closeReason: r.close_reason,
});

/** The order of the card's states when a child has more than one row: the live request first. */
const CARD_ORDER: Readonly<Record<AacCardState, number>> = { waiting: 0, booked: 0, done: 1, closed: 2 };

@Injectable()
export class AacService {
  constructor(
    private readonly db: AppDb,
    private readonly booking: BookingService,
  ) {}

  /** A read: one transaction; a refusal is thrown after the commit, so its access-log row stays. */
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

  // ---- parent ----

  /** The form: the children it may name, and the account's contact details (AR-12, AR-23). */
  form(principal: Principal, reqId: string): Promise<AacForm> {
    return this.read(principal, reqId, async (c) => {
      const children = (
        await c.query<{ client_id: string; first_name: string; initial: string; link: 'confirmed' | 'pending'; may_ask: boolean; adult: boolean }>(
          SQL.FORM_CHILDREN,
          [],
        )
      ).rows;
      await c.query(ACCESS_LOG, ['list', 'client', null, null, null, 'allowed']);
      const contact = (await c.query<{ name: string | null; email: string; phone: string | null }>(SQL.FORM_CONTACT, [])).rows[0];
      return {
        children: children.map((r) => ({ clientId: r.client_id, firstName: r.first_name, initial: r.initial, link: r.link, mayAsk: r.may_ask, adult: r.adult })),
        contact: { name: contact?.name ?? '', email: contact?.email ?? '', phone: contact?.phone ?? null },
      };
    });
  }

  /**
   * Sends a request (AR-40 to AR-46). 404 for a child the parent doesn't see (§4.4); 409 `already_requested` when the
   * child has an open request (O7, the database's index decides); 409 `request_not_possible` when the child can't get
   * one now (18 or over, a done screening, a "Closed" still showing, a "self" link).
   */
  create(principal: Principal, reqId: string, idem: Idempotency, body: AacRequestDto): Promise<Written<AacSent>> {
    if (!body.usesAacTool && body.aacToolName) {
      throw new ProblemException(400, 'validation_failed', 'Only with a board, app or device.', [{ field: 'aacToolName', code: 'onlyWithTool' }]);
    }
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      201,
      async (c) => {
        const own = (await c.query<{ relationship: string }>(SQL.OWN_CHILD, [body.clientId])).rows[0];
        if (!own) {
          await c.query(ACCESS_LOG, ['view', 'screening', body.clientId, null, null, 'denied']);
          return new After(notFound());
        }
        const id = (await c.query<{ id: string }>(NEW_ID, [])).rows[0]!.id;
        await c.query(SQL.REQUEST_INSERT, [
          id,
          body.clientId,
          body.communicationMethods,
          body.usesAacTool,
          body.usesAacTool ? (body.aacToolName ?? null) : null,
          body.preferredMode,
          body.homeLanguages,
          body.note ?? null,
        ]);
        return { id, value: { requestId: id, clientId: body.clientId } };
      },
      async (c, id) => {
        const r = (await c.query<{ request_id: string; client_id: string }>(SQL.SENT_AGAIN, [id])).rows[0];
        return r ? { requestId: r.request_id, clientId: r.client_id } : null;
      },
    ).catch((error: unknown) => {
      throw this.createRefusal(error);
    });
  }

  private createRefusal(error: unknown): unknown {
    const e = error as { code?: unknown; constraint?: unknown; status?: unknown } | null;
    if (e?.code === '23505' && e.constraint === 'screening_one_open') {
      return new ProblemException(409, 'already_requested', 'This child already has an AAC screening request.');
    }
    if (e?.code === 'LF043') {
      return new ProblemException(409, 'request_not_possible', 'This child can’t get a new AAC screening request here now.');
    }
    return error;
  }

  /** "See what you sent" (AR-60): only to the account that sent it, while the family sees it. */
  ownRequest(principal: Principal, reqId: string, requestId: string): Promise<PortalAacRequest> {
    return this.read(principal, reqId, async (c): Promise<PortalAacRequest | After> => {
      const r = (await c.query<AnswerRow & { request_id: string; client_id: string; sent_at: Date }>(SQL.OWN_REQUEST, [requestId])).rows[0];
      await c.query(ACCESS_LOG, ['view', 'screening', r?.client_id ?? null, null, null, r ? 'allowed' : 'denied']);
      return r ? { requestId: r.request_id, sentAt: clinicIso(r.sent_at), ...answers(r) } : new After(notFound());
    });
  }

  /** Withdraws a waiting request (O8). 409 `already_answered` once booked or closed; 404 otherwise (AR-76). */
  withdraw(principal: Principal, reqId: string, idem: Idempotency, requestId: string): Promise<Written<AacDone>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const answer = (await c.query<{ answer: string }>(SQL.WITHDRAW, [requestId])).rows[0]!.answer;
        if (answer === 'done') {
          return { id: requestId, value: { requestId } };
        }
        if (answer !== 'answered') {
          await c.query(ACCESS_LOG, ['view', 'screening', null, null, null, 'denied']);
        }
        return new After(refusal(answer, true));
      },
      async (_c, id) => ({ requestId: id }),
    );
  }

  /**
   * The AAC section of each listed child (spec §4) and whether "Ask" shows (AR-01). Called inside the My children
   * read, so the list and its sections are one answer.
   */
  async cards(c: Queryable, clientIds: string[]): Promise<Map<string, { aac: PortalAac | null; mayAsk: boolean }>> {
    const out = new Map<string, { aac: PortalAac | null; mayAsk: boolean }>();
    if (clientIds.length === 0) {
      return out;
    }
    const may = (await c.query<{ client_id: string; may_ask: boolean }>(SQL.MAY_ASK, [clientIds])).rows;
    for (const m of may) {
      out.set(m.client_id, { aac: null, mayAsk: m.may_ask });
    }
    const rows = (
      await c.query<{
        client_id: string;
        request_id: string | null;
        state: AacCardState;
        mine: boolean;
        sent_at: Date | null;
        did_not_go_ahead: Date | null;
        screening: PortalScreeningJson | null;
        adult: boolean;
      }>(SQL.PORTAL_AAC, [])
    ).rows;
    for (const r of rows) {
      const card = out.get(r.client_id);
      if (!card || (card.aac && CARD_ORDER[card.aac.state] <= CARD_ORDER[r.state])) {
        continue;
      }
      const live = r.state === 'waiting' || r.state === 'booked';
      card.aac = {
        state: r.state,
        requestId: live ? r.request_id : null,
        mine: live && r.mine,
        sentAt: live && r.sent_at ? clinicIso(r.sent_at) : null,
        didNotGoAhead: r.state === 'waiting' && r.did_not_go_ahead ? clinicIso(r.did_not_go_ahead) : null,
        screening: r.state === 'booked' && r.screening ? { ...screening(r.screening)!, payment: await this.payment(c, r.screening) } : null,
        adult: r.adult,
      };
    }
    return out;
  }

  /**
   * AR-55 to AR-55e: the payment state of the family's own seat, read as the appointment page reads it (migration
   * 0018, F1). Of the reason, only whether it is `amount_mismatch`; never an image, method or reference (§5.26, §5.27).
   */
  private async payment(c: Queryable, s: PortalScreeningJson): Promise<AacPayment | null> {
    if (!s.own) {
      return null;
    }
    const p = await this.booking.seatPayment(c, s.participantId, s.paymentRequired);
    return p && { needed: p.needed, proofs: p.proofs, moreAllowed: p.moreAllowed, latest: p.latest, amountMismatch: p.rejectReason === 'amount_mismatch' };
  }

  /** Was the appointment made from an AAC request (AR-80, AR-81)? Inside the caller's read. */
  async fromRequest(c: Queryable, appointmentId: string): Promise<boolean> {
    return (await c.query<{ from_aac: boolean }>(SQL.FROM_AAC_REQUEST, [appointmentId])).rows[0]?.from_aac === true;
  }

  // ---- clinic (office roles only, §4.23) ----

  waitingCount(principal: Principal, reqId: string): Promise<{ waiting: number }> {
    return this.read(principal, reqId, async (c) => ({ waiting: await this.count(c) }));
  }

  private async count(c: Queryable): Promise<number> {
    return (await c.query<{ waiting: number }>(SQL.WAITING_COUNT, [])).rows[0]!.waiting;
  }

  list(principal: Principal, reqId: string, list: AacList): Promise<StaffAacList> {
    const sql = list === 'waiting' ? SQL.LIST_WAITING : list === 'booked' ? SQL.LIST_BOOKED : SQL.LIST_PAST;
    return this.read(principal, reqId, async (c) => {
      const rows = (await c.query<OfficeRow>(sql, [])).rows;
      await c.query(ACCESS_LOG, ['list', 'screening', null, null, null, 'allowed']);
      return { waiting: await this.count(c), requests: rows.map(row) };
    });
  }

  /** One request with the answers (AR-120 to AR-129). Logged (§10.5). */
  request(principal: Principal, reqId: string, requestId: string): Promise<StaffAacRequest> {
    return this.read(principal, reqId, async (c): Promise<StaffAacRequest | After> => {
      const r = (await c.query<OfficeRow & AnswerRow & { email: string | null; link_request_id: string | null }>(SQL.OFFICE_REQUEST, [requestId]))
        .rows[0];
      await c.query(ACCESS_LOG, ['view', 'screening', r?.client_id ?? null, null, r?.guardian_id ?? null, r ? 'allowed' : 'not_found']);
      if (!r || (r.status as string) === 'withdrawn') {
        return new After(r ? refusal('withdrawn', false) : notFound());
      }
      const waiting = r.status === 'submitted' || r.status === 'under_review';
      let booking: StaffAacRequest['booking'] = null;
      if (waiting && r.child_linked) {
        const t = (
          await c.query<{
            id: string;
            online: boolean;
            face_to_face: boolean;
            minutes_online: number | null;
            minutes_face_to_face: number | null;
            requires_payment: boolean;
            consent_on_file: boolean;
          }>(SQL.SCREENING_TYPE, [r.client_id])
        ).rows[0];
        const consent = (await c.query<{ version: string | null; body: string | null }>(CONSENT_TEXT, [])).rows[0];
        booking = t
          ? {
              bookingTypeId: t.id,
              online: t.online,
              faceToFace: t.face_to_face,
              minutesOnline: t.online ? t.minutes_online : null,
              minutesFaceToFace: t.face_to_face ? t.minutes_face_to_face : null,
              needsPayment: t.requires_payment,
              consentOnFile: t.consent_on_file,
              consent: consent?.version && consent.body ? { version: consent.version, text: consent.body } : null,
            }
          : null;
      }
      return {
        ...row(r),
        version: r.version,
        status: r.status,
        answers: answers(r),
        email: r.email ?? '',
        linkRequestId: r.child_linked ? null : r.link_request_id,
        booking,
      };
    });
  }

  private act(
    principal: Principal,
    reqId: string,
    idem: Idempotency,
    requestId: string,
    sql: string,
    values: unknown[],
  ): Promise<Written<AacDone>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const answer = (await c.query<{ answer: string }>(sql, [requestId, ...values])).rows[0]?.answer;
        return answer === 'done' ? { id: requestId, value: { requestId } } : new After(await officeRefusal(c, answer, requestId));
      },
      async (_c, id) => ({ requestId: id }),
    );
  }

  /** "Mark as contacted" (AR-124): no email; doing it twice is the same as once. */
  contacted(principal: Principal, reqId: string, idem: Idempotency, requestId: string, version: number): Promise<Written<AacDone>> {
    return this.act(principal, reqId, idem, requestId, SQL.CONTACTED, [version]);
  }

  /** Closes a waiting request with a reason (AR-126); the database queues the nameless email (O11). */
  close(principal: Principal, reqId: string, idem: Idempotency, requestId: string, version: number, reason: CloseReason): Promise<Written<AacDone>> {
    return this.act(principal, reqId, idem, requestId, SQL.CLOSE, [version, reason]);
  }

  /**
   * Books the screening and moves the request to Booked in one transaction, or neither (spec §9.3). The request is
   * locked first (lfh.screening_may_book()), then the booking is "Book for a family" itself (BookingService.bookIn()):
   * the same rules, the same consent step, the same answers (409 `slot_taken`, `child_already_booked`, ...).
   */
  book(principal: Principal, reqId: string, idem: Idempotency, requestId: string, body: AacBookDto): Promise<Written<AacBooked>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      201,
      async (c): Promise<{ id: string; value: AacBooked } | After> => {
        const may = (await c.query<{ answer: string }>(SQL.MAY_BOOK, [requestId, body.version])).rows[0]?.answer;
        if (may !== 'done') {
          return new After(await officeRefusal(c, may, requestId));
        }
        const fam = (await c.query<{ client_id: string; guardian_id: string }>(SQL.REQUEST_FAMILY, [requestId])).rows[0]!;
        const type = (await c.query<{ id: string }>(SQL.SCREENING_TYPE, [fam.client_id])).rows[0];
        if (!type) {
          throw new ProblemException(409, 'service_not_offered', 'This service can’t be booked here.');
        }
        const made = await this.booking.bookIn(c, principal, body.therapistId ?? 'me', {
          clientId: fam.client_id,
          guardianId: fam.guardian_id,
          bookingTypeId: type.id,
          mode: body.mode,
          start: body.start,
          consentRecorded: body.consentRecorded,
        });
        if (made instanceof After) {
          return made;
        }
        const done = (await c.query<{ answer: string }>(SQL.SCHEDULE, [requestId, body.version, made.id])).rows[0]?.answer;
        if (done !== 'done') {
          throw refusal(done, false); // rolls the appointment back too
        }
        return { id: requestId, value: (await this.booked(c, requestId))! };
      },
      (c, id) => this.booked(c, id),
    );
  }

  private async booked(c: Queryable, requestId: string): Promise<AacBooked | null> {
    const b = (
      await c.query<{ appointment_id: string; start_at: Date; end_at: Date; mode: SessionMode; seat_status: ScreeningJson['status']; payment_required: boolean }>(
        SQL.BOOKED,
        [requestId],
      )
    ).rows[0];
    return b
      ? {
          requestId,
          screening: {
            appointmentId: b.appointment_id,
            start: clinicIso(b.start_at),
            end: clinicIso(b.end_at),
            mode: b.mode,
            state: seatState(b.seat_status, b.payment_required),
          },
        }
      : null;
  }

  // ---- staff: the screening appointment (AR-170) ----

  appointmentRequest(principal: Principal, reqId: string, appointmentId: string): Promise<AppointmentAacRequest> {
    return this.read(principal, reqId, async (c): Promise<AppointmentAacRequest | After> => {
      const r = (await c.query<AnswerRow & { id: string; client_id: string }>(SQL.APPOINTMENT_REQUEST, [appointmentId])).rows[0];
      await c.query(ACCESS_LOG, ['view', 'screening', r?.client_id ?? null, appointmentId, null, r ? 'allowed' : 'not_found']);
      if (!r) {
        return new After(notFound());
      }
      return {
        requestId: OFFICE_ROLES.includes(principal.role) ? r.id : null,
        communicationMethods: r.communication_methods,
        usesAacTool: r.uses_aac_tool,
        aacToolName: r.aac_tool_name,
        homeLanguages: r.home_languages,
        note: r.note,
      };
    });
  }
}
