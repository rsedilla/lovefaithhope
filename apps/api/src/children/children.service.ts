import { Injectable } from '@nestjs/common';
import type { Principal } from '../common/access.js';
import { ProblemException } from '../common/problem.js';
import { After, type Idempotency, type Written, fromDatabase, idempotentWrite } from '../booking/booking.service.js';
import { ACCESS_LOG, NEW_ID } from '../booking/booking.sql.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable } from '../db/pool.js';
import type { SessionMode } from '../schedule/schedule.dto.js';
import { seatState } from '../schedule/schedule.service.js';
import { clinicIso } from '../schedule/time.js';
import type {
  AddChildDto,
  ChildLinkRequest,
  ChildLinkRequestDetail,
  ChildLinkRequests,
  ChildRecord,
  ChildSaved,
  ConfirmRequestDto,
  EarlierLink,
  EditChildDto,
  FoundRecords,
  GuardianPhone,
  LinkRequestDto,
  PortalChildDetails,
  PortalChildren,
  RecordParent,
  RefuseReason,
  RefuseRequestDto,
  Relationship,
  RequestAnswered,
  RequestList,
} from './children.dto.js';
import * as SQL from './children.sql.js';
import { AacService } from '../aac/aac.service.js';

// "My children" for parents and child link requests for the clinic (PRD FR-21, FR-35; SKILL.md §3.22, §3.23; ADR
// 0051, ADR 0023). Every method runs in one transaction as the signed-in actor (§4.11). Migration 0020 decides who may
// answer what, and which of two answers wins; this service turns its answers into words for the screens.
//
// Lock order of the writes: the request, then the family record, then the child (see 0020).
// The locks come before the checks, so the database's own LF041 (limit) and LF042 (edit of an answered request) are
// its last line of defence and no answer of this API.
// Every read of a child's details writes one audit.access_log row, refused ones too (§10.5). No name, birth date,
// reason or match is logged (§10.8, case 14).

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');
const alreadyAnswered = (): ProblemException =>
  new ProblemException(409, 'already_answered', 'The clinic has already checked this request.');

/** What the office functions of 0020 answer, apart from `done`. */
function officeRefusal(answer: string | undefined): ProblemException {
  switch (answer) {
    case 'changed':
      return new ProblemException(409, 'request_changed', 'The parent changed the details. Look at the new ones first.');
    case 'withdrawn':
      return new ProblemException(409, 'request_withdrawn', 'The parent withdrew this request.');
    case 'answered':
      return new ProblemException(409, 'request_answered', 'This request already has an answer.');
    case 'match_found':
      return new ProblemException(409, 'match_found', 'A child in your records has this name and birth date. Compare them first.');
    case 'check_required':
      return new ProblemException(409, 'check_required', 'Confirm that you checked who the parent is.');
    case 'already_linked':
      return new ProblemException(409, 'already_linked', 'This parent is already linked to that child.');
    case 'record_not_found':
      return new ProblemException(404, 'record_not_found', 'That record isn’t in your files.');
    default:
      return notFound();
  }
}

interface ChildRow {
  client_id: string;
  first_name: string;
  initial: string;
  link: 'confirmed' | 'pending';
  sent_at: Date;
  next: {
    appointmentId: string;
    start: string;
    end: string;
    service: string;
    mode: SessionMode;
    status: 'pending' | 'confirmed';
    paymentRequired: boolean;
  } | null;
}

interface PersonRow {
  client_id: string;
  given_name: string;
  family_name: string;
  preferred_name: string | null;
  date_of_birth: string;
}

interface DetailsRow extends PersonRow {
  relationship: Relationship | 'self';
  link: 'confirmed' | 'pending';
}

interface RequestRow extends PersonRow {
  request_id: string;
  guardian_id: string;
  status: 'pending' | 'confirmed' | 'revoked' | 'refused' | 'withdrawn' | 'duplicate';
  version: number;
  relationship: Relationship | 'self';
  sent_at: Date;
  answer_by: Date;
  closed_at: Date | null;
  reason: RefuseReason | null;
  parent_name: string;
  possible_match: boolean;
}

interface RequestDetailRow extends RequestRow {
  email: string;
  email_checked: boolean;
}

interface RecordRow extends PersonRow {
  parents: RecordParent[];
  sessions_done: number;
  next_session: Date | null;
  earlier_links: EarlierLink[];
  already_linked: boolean;
}

const person = (r: PersonRow): { givenName: string; familyName: string; nickname: string | null; dateOfBirth: string } => ({
  givenName: r.given_name,
  familyName: r.family_name,
  nickname: r.preferred_name,
  dateOfBirth: r.date_of_birth,
});

function request(r: RequestRow): ChildLinkRequest {
  const waiting = r.status === 'pending';
  return {
    requestId: r.request_id,
    parentName: r.parent_name,
    relationship: r.relationship,
    ...person(r),
    sentAt: clinicIso(r.sent_at),
    answerBy: waiting ? clinicIso(r.answer_by) : null,
    possibleMatch: r.possible_match,
    answeredAt: r.closed_at ? clinicIso(r.closed_at) : null,
    reason: r.reason,
  };
}

function record(r: RecordRow): ChildRecord {
  return {
    clientId: r.client_id,
    ...person(r),
    parents: r.parents,
    sessionsDone: r.sessions_done,
    nextSession: r.next_session ? clinicIso(r.next_session) : null,
    earlierLinks: r.earlier_links.map((l) => ({ endedAt: clinicIso(new Date(l.endedAt)), reason: l.reason })),
    alreadyLinked: r.already_linked,
  };
}

@Injectable()
export class ChildrenService {
  constructor(
    private readonly db: AppDb,
    private readonly aac: AacService,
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

  // ---- parent ----

  /** Linked and waiting children, requests not approved, and whether a link ended lately (§1.1, §3.23). */
  list(principal: Principal, reqId: string): Promise<PortalChildren> {
    return this.read(principal, reqId, async (c) => {
      const state = (await c.query<{ account_linked: boolean; link_ended: boolean }>(SQL.PORTAL_STATE, [])).rows[0]!;
      const children = (await c.query<ChildRow>(SQL.PORTAL_CHILDREN, [])).rows;
      const refused = (await c.query<{ request_id: string; shown_name: string }>(SQL.PORTAL_REFUSED, [])).rows;
      const aac = await this.aac.cards(c, children.map((r) => r.client_id));
      await c.query(ACCESS_LOG, ['list', 'client', null, null, null, 'allowed']);
      return {
        accountLinked: state.account_linked,
        children: children.map((r) => ({
          clientId: r.client_id,
          firstName: r.first_name,
          initial: r.initial,
          link: r.link,
          sentAt: r.link === 'pending' ? clinicIso(r.sent_at) : null,
          nextSession: r.next
            ? {
                appointmentId: r.next.appointmentId,
                start: clinicIso(new Date(r.next.start)),
                end: clinicIso(new Date(r.next.end)),
                service: r.next.service,
                mode: r.next.mode,
                state: seatState(r.next.status, r.next.paymentRequired),
              }
            : null,
          aac: aac.get(r.client_id)?.aac ?? null,
          mayAskAac: aac.get(r.client_id)?.mayAsk ?? false,
        })),
        notApproved: refused.map((r) => ({ requestId: r.request_id, firstName: r.shown_name })),
        linkEnded: state.link_ended,
      };
    });
  }

  /** One own linked or waiting child; anything else is the same 404 (§4.4). */
  details(principal: Principal, reqId: string, clientId: string): Promise<PortalChildDetails> {
    return this.read(principal, reqId, async (c): Promise<PortalChildDetails | After> => {
      const r = (await c.query<DetailsRow>(SQL.PORTAL_CHILD, [clientId])).rows[0];
      await c.query(ACCESS_LOG, ['view', 'client', clientId, null, null, r ? 'allowed' : 'denied']);
      return r ? { clientId: r.client_id, ...person(r), relationship: r.relationship, link: r.link } : new After(notFound());
    });
  }

  private async notListed(c: Queryable, body: EditChildDto, self: string | null): Promise<void> {
    const r = await c.query<{ listed: boolean }>(SQL.ALREADY_LISTED, [body.givenName, body.familyName, body.dateOfBirth, self]);
    if (r.rows[0]?.listed) {
      throw new ProblemException(409, 'already_on_list', 'This child is already on your list.');
    }
  }

  /**
   * Asks the clinic to add a child. The answer holds the new ID and nothing else, and nothing here looks for a match
   * (§3.22, ADR 0023): the statements, the answer and the status are the same for every child.
   */
  add(principal: Principal, reqId: string, idem: Idempotency, body: AddChildDto): Promise<Written<ChildSaved>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      201,
      async (c) => {
        const own = await c.query<{ id: string }>(SQL.LOCK_OWN_GUARDIAN, []);
        if (own.rowCount === 0) {
          // Adding first would stop the clinic's invite code from working (lfh.consume_invite()).
          throw new ProblemException(409, 'account_not_linked', 'Type the invite code from the clinic first.');
        }
        await this.notListed(c, body, null);
        const wait = (await c.query<{ seconds: number }>(SQL.REQUEST_WAIT, [])).rows[0]!.seconds;
        if (wait > 0) {
          throw new ProblemException(429, 'too_many_requests', 'You’ve sent several requests today. Please try again later.', undefined, {
            'Retry-After': String(wait),
          });
        }
        const id = (await c.query<{ id: string }>(NEW_ID, [])).rows[0]!.id;
        await c.query(SQL.CHILD_INSERT, [id, body.givenName, body.familyName, body.nickname ?? null, body.dateOfBirth]);
        await c.query(SQL.REQUEST_INSERT, [id, body.relationship]);
        return { id, value: { clientId: id } };
      },
      async (_c, id) => ({ clientId: id }),
    );
  }

  /** A request that can't be changed: `answered`, or the one 404 for everything else (MC-13, MC-60, MC-73). */
  private async closed(c: Queryable, clientId: string, answer: string | null): Promise<After | null> {
    if (answer === null || answer === 'done') {
      return null;
    }
    if (answer === 'answered') {
      return new After(alreadyAnswered());
    }
    await c.query(ACCESS_LOG, ['view', 'client', clientId, null, null, 'denied']);
    return new After(notFound());
  }

  edit(principal: Principal, reqId: string, idem: Idempotency, clientId: string, body: EditChildDto): Promise<Written<ChildSaved>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const state = (await c.query<{ answer: string | null }>(SQL.LOCK_OWN_REQUEST, [clientId])).rows[0]!.answer;
        const no = await this.closed(c, clientId, state);
        if (no) {
          return no;
        }
        await c.query(SQL.LOCK_OWN_GUARDIAN, []);
        await this.notListed(c, body, clientId);
        const r = await c.query(SQL.CHILD_UPDATE, [clientId, body.givenName, body.familyName, body.nickname ?? null, body.dateOfBirth]);
        if (r.rowCount === 0) {
          return (await this.closed(c, clientId, 'not_found'))!;
        }
        return { id: clientId, value: { clientId } };
      },
      async (_c, id) => ({ clientId: id }),
    );
  }

  withdraw(principal: Principal, reqId: string, idem: Idempotency, clientId: string): Promise<Written<ChildSaved>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const answer = (await c.query<{ answer: string }>(SQL.WITHDRAW, [clientId])).rows[0]!.answer;
        return (await this.closed(c, clientId, answer)) ?? { id: clientId, value: { clientId } };
      },
      async (_c, id) => ({ clientId: id }),
    );
  }

  // ---- clinic (office roles only, §4.23) ----

  waitingCount(principal: Principal, reqId: string): Promise<{ waiting: number }> {
    return this.read(principal, reqId, async (c) => ({ waiting: await this.count(c) }));
  }

  private async count(c: Queryable): Promise<number> {
    return (await c.query<{ waiting: number }>(SQL.REQUEST_COUNT, [])).rows[0]!.waiting;
  }

  requests(principal: Principal, reqId: string, list: RequestList): Promise<ChildLinkRequests> {
    return this.read(principal, reqId, async (c) => {
      const rows = (await c.query<RequestRow>(list === 'waiting' ? SQL.REQUESTS_WAITING : SQL.REQUESTS_REFUSED, [])).rows;
      await c.query(ACCESS_LOG, ['list', 'guardian_link', null, null, null, 'allowed']);
      const shown = (await c.query<{ days: number }>(SQL.REFUSED_SHOWN, [])).rows[0]!.days;
      return { waiting: await this.count(c), refusedShownDays: shown, requests: rows.map(request) };
    });
  }

  /** A waiting request, or the reason it can't be looked at any more (CL-67, CL-68). Logs the look (§10.5). */
  private async waiting(c: Queryable, requestId: string): Promise<RequestDetailRow | After> {
    const r = (await c.query<RequestDetailRow>(SQL.REQUEST, [requestId])).rows[0];
    const ok = r?.status === 'pending';
    await c.query(ACCESS_LOG, [
      'view', 'guardian_link', r?.client_id ?? null, null, r?.guardian_id ?? null, ok ? 'allowed' : r ? 'denied' : 'not_found',
    ]);
    if (!r) {
      return new After(notFound());
    }
    return ok ? r : new After(officeRefusal(r.status === 'withdrawn' ? 'withdrawn' : 'answered'));
  }

  private async records(c: Queryable, guardianId: string, ids: string[]): Promise<ChildRecord[]> {
    const rows = ids.length === 0 ? [] : (await c.query<RecordRow>(SQL.RECORDS, [guardianId, ids])).rows;
    for (const r of rows) {
      await c.query(ACCESS_LOG, ['view', 'client', r.client_id, null, null, 'allowed']);
    }
    return rows.map(record);
  }

  request(principal: Principal, reqId: string, requestId: string): Promise<ChildLinkRequestDetail> {
    return this.read(principal, reqId, async (c): Promise<ChildLinkRequestDetail | After> => {
      const r = await this.waiting(c, requestId);
      if (r instanceof After) {
        return r;
      }
      const ids = (await c.query<{ client_id: string }>(SQL.POSSIBLE_MATCHES, [r.client_id])).rows.map((m) => m.client_id);
      const matches = await this.records(c, r.guardian_id, ids);
      return {
        ...request(r),
        possibleMatch: matches.length > 0,
        version: r.version,
        accountEmail: r.email,
        emailChecked: r.email_checked,
        matches,
      };
    });
  }

  /** "Find the record": children the clinic holds, by name (CL-24). */
  findRecords(principal: Principal, reqId: string, requestId: string, name: string): Promise<FoundRecords> {
    return this.read(principal, reqId, async (c): Promise<FoundRecords | After> => {
      const r = await this.waiting(c, requestId);
      if (r instanceof After) {
        return r;
      }
      const rows = (await c.query<PersonRow>(SQL.FIND_RECORDS, [name])).rows;
      await c.query(ACCESS_LOG, ['list', 'client', null, null, null, 'allowed']);
      return { records: rows.map((x) => ({ clientId: x.client_id, ...person(x) })) };
    });
  }

  /** One record to compare with the request, found by name (CL-25). */
  compareRecord(principal: Principal, reqId: string, requestId: string, clientId: string): Promise<ChildRecord> {
    return this.read(principal, reqId, async (c): Promise<ChildRecord | After> => {
      const r = await this.waiting(c, requestId);
      if (r instanceof After) {
        return r;
      }
      const found = (await this.records(c, r.guardian_id, [clientId]))[0];
      if (!found) {
        await c.query(ACCESS_LOG, ['view', 'client', clientId, null, null, 'not_found']);
        return new After(officeRefusal('record_not_found'));
      }
      return found;
    });
  }

  private answer(
    principal: Principal,
    reqId: string,
    idem: Idempotency,
    requestId: string,
    sql: string,
    values: unknown[],
  ): Promise<Written<RequestAnswered>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const answer = (await c.query<{ answer: string }>(sql, [requestId, ...values])).rows[0]?.answer;
        return answer === 'done' ? { id: requestId, value: { requestId } } : new After(officeRefusal(answer));
      },
      async (_c, id) => ({ requestId: id }),
    );
  }

  confirm(principal: Principal, reqId: string, idem: Idempotency, requestId: string, body: ConfirmRequestDto): Promise<Written<RequestAnswered>> {
    return this.answer(principal, reqId, idem, requestId, SQL.CONFIRM, [body.version, body.differentFrom ?? []]);
  }

  link(principal: Principal, reqId: string, idem: Idempotency, requestId: string, body: LinkRequestDto): Promise<Written<RequestAnswered>> {
    return this.answer(principal, reqId, idem, requestId, SQL.LINK, [body.version, body.clientId, body.identityChecked]);
  }

  refuse(principal: Principal, reqId: string, idem: Idempotency, requestId: string, body: RefuseRequestDto): Promise<Written<RequestAnswered>> {
    return this.answer(principal, reqId, idem, requestId, SQL.REFUSE, [body.version, body.reason]);
  }

  /** The number on a guardian's record (CL-46). lfh.guardian_contact() checks the role and logs every look. */
  guardianPhone(principal: Principal, reqId: string, guardianId: string): Promise<GuardianPhone> {
    return this.read(principal, reqId, async (c): Promise<GuardianPhone | After> => {
      const r = (await c.query<{ mobile_phone: string | null; phone_changed_at: Date | null }>(SQL.GUARDIAN_PHONE, [guardianId])).rows[0];
      return r ? { phone: r.mobile_phone, phoneChangedAt: r.phone_changed_at ? clinicIso(r.phone_changed_at) : null } : new After(notFound());
    });
  }
}
