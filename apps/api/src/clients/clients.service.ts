import { Injectable } from '@nestjs/common';
import { aacChip } from '../aac/aac.service.js';
import { OFFICE_ROLES, type Principal } from '../common/access.js';
import { ProblemException } from '../common/problem.js';
import { After, type Idempotency, type Written, fromDatabase, idempotentWrite, notStarted, paymentNeeded } from '../booking/booking.service.js';
import { ACCESS_LOG } from '../booking/booking.sql.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable } from '../db/pool.js';
import type { SessionMode } from '../schedule/schedule.dto.js';
import { seatState } from '../schedule/schedule.service.js';
import { clinicIso } from '../schedule/time.js';
import {
  CLIENTS_PER_PAGE,
  type ClientCards,
  type ClientPerson,
  type ClientProfile,
  type ClientSearchDto,
  type ClientSession,
  type ContactEmailSaved,
  type EndedLink,
  type FamilyContact,
  type FamilyRelationship,
  type LastRecorded,
  type RecordDto,
  type RecordProgram,
  type RequestMove,
  type ServiceChoice,
  type SessionHistory,
  type SessionRecord,
} from './clients.dto.js';
import * as SQL from './clients.sql.js';

// Clients and Session history (PRD FR-30b, FR-34, FR-35, FR-40; ADR 0053; SKILL.md §5.33;
// design/clients-history/spec.md). Staff only; a therapist reaches only their own sessions and caseload (§4.2). Every
// method is one transaction as the signed-in actor (§4.11), so a record, its step, its AAC request and the notices it
// cancels are saved together or not at all. Migration 0036 decides what a record may be and what a correction does;
// this service checks the version the person was looking at and turns refusals into answers. Every look at a client
// writes one access-log row, refused ones too (§10.5). The search words are in no log and no access-log row.

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');
const changed = (): ProblemException => new ProblemException(409, 'session_changed', 'This session was moved or cancelled.');

type SeatStatus = Parameters<typeof seatState>[0];

interface SessionRow {
  appointment_id: string;
  client_id: string;
  seat_id: string;
  first_name: string;
  initial: string;
  start_at: Date;
  end_at: Date;
  service: string;
  service_code: string;
  mode: SessionMode;
  status: SeatStatus;
  payment_required: boolean;
  session_number: number | null;
  program_length: number | null;
  started: boolean;
  can_change: boolean;
  proof_waiting: boolean;
}

interface RecordRow extends SessionRow {
  cancelled: boolean;
  revision: number;
  recorded: string;
  recorded_at: Date | null;
  recorded_by: string | null;
  booking_type_id: string;
}

const isRecorded = (s: SeatStatus): boolean => s === 'attended' || s === 'no_show';

function session(r: SessionRow, office: boolean): ClientSession {
  const unpaid = r.status === 'pending' && r.payment_required;
  return {
    appointmentId: r.appointment_id,
    clientId: r.client_id,
    firstName: r.first_name,
    initial: r.initial,
    start: clinicIso(r.start_at),
    end: clinicIso(r.end_at),
    service: r.service,
    serviceCode: r.service_code,
    mode: r.mode,
    state: seatState(r.status, r.payment_required),
    sessionNumber: r.session_number,
    programLength: r.program_length,
    canRecord: r.started && !isRecorded(r.status) && !unpaid,
    canChange: r.can_change,
    ...(office && unpaid ? { seatId: r.seat_id, proofWaiting: r.proof_waiting } : {}),
  };
}

const version = (r: RecordRow): string => `${r.revision}.${r.recorded}`;

const MOVE: Readonly<Record<string, RequestMove>> = { under_review: 'waiting', scheduled: 'booked', completed: 'done', withdrawn: 'ended' };

interface NextJson {
  start: string;
  status: SeatStatus;
  paymentRequired: boolean;
}

interface ChoiceRow {
  booking_type_id: string;
  name: string;
  step_done: boolean;
  open: boolean;
  step_by_staff: boolean;
}

const choice = (s: ChoiceRow): ServiceChoice => ({ bookingTypeId: s.booking_type_id, name: s.name, open: s.open, stepDone: s.step_done });

@Injectable()
export class ClientsService {
  constructor(private readonly db: AppDb) {}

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

  // ---- clients ----

  search(principal: Principal, reqId: string, body: ClientSearchDto): Promise<ClientCards> {
    return this.read(principal, reqId, async (c) => {
      const rows = (
        await c.query<{
          total: number;
          client_id: string;
          first_name: string;
          initial: string;
          age_years: number | null;
          people: ClientPerson[];
          last: LastRecorded | null;
          next: NextJson | null;
        }>(SQL.CLIENT_CARDS, [body.list, (body.q ?? '').toLowerCase(), body.skip ?? 0, CLIENTS_PER_PAGE])
      ).rows;
      await c.query(ACCESS_LOG, ['list', 'client', null, null, null, 'allowed']);
      return {
        // No row = nothing matches, or every card is already shown.
        total: rows[0]?.total ?? body.skip ?? 0,
        clients: rows.map((r) => ({
          clientId: r.client_id,
          firstName: r.first_name,
          initial: r.initial,
          ageYears: r.age_years,
          people: r.people,
          last: r.last,
          next: r.next ? { start: clinicIso(new Date(r.next.start)), state: seatState(r.next.status, r.next.paymentRequired) } : null,
        })),
      };
    });
  }

  /** One client. Logged each time (CH-25). Anything the actor may not open answers the same 404 (§4.4). */
  client(principal: Principal, reqId: string, clientId: string): Promise<ClientProfile> {
    return this.read(principal, reqId, (c) => this.profileIn(c, principal, clientId));
  }

  private async profileIn(c: Queryable, principal: Principal, clientId: string): Promise<ClientProfile | After> {
    const office = OFFICE_ROLES.includes(principal.role);
    const r = (
      await c.query<{
        client_id: string;
        first_name: string;
        initial: string;
        age_years: number | null;
        date_of_birth: string | null;
        status: 'active' | 'inactive';
        given_name: string;
        family_name: string;
        preferred_name: string | null;
        version: string;
        last: LastRecorded | null;
      }>(SQL.CLIENT, [clientId])
    ).rows[0];
    await c.query(ACCESS_LOG, ['view', 'client', r ? clientId : null, null, null, r ? 'allowed' : office ? 'not_found' : 'denied']);
    if (!r) {
      return new After(notFound());
    }
    const family = (
      await c.query<{
        guardian_id: string;
        name: string;
        relationship: FamilyRelationship;
        has_account: boolean;
        account_email: string | null;
        has_email: boolean;
        version: string | null;
        link_id: string | null;
        linked_at: Date | null;
      }>(SQL.FAMILY, [clientId])
    ).rows;
    const ended = office
      ? (
          await c.query<{
            link_id: string;
            name: string;
            relationship: FamilyRelationship;
            linked_at: Date | null;
            linked_by: string | null;
            ended_at: Date;
            ended_by: string | null;
            reason: EndedLink['reason'];
          }>(SQL.ENDED_LINKS, [clientId])
        ).rows
      : null;
    const upcoming = (
      await c.query<SessionRow & { outside_age: boolean; contact_name: string | null; contact_link_ended: boolean }>(SQL.UPCOMING, [clientId])
    ).rows;
    const past = (await c.query<SessionRow>(SQL.CLIENT_PAST, [clientId])).rows;
    const pastTotal = (await c.query<{ total: number }>(SQL.PAST_COUNT, [clientId])).rows[0]!.total;
    const paths = (
      await c.query<{
        aac: boolean;
        other: boolean;
        screening_done: boolean;
        request: { id: string; status: Parameters<typeof aacChip>[0]; again: boolean; unpaid: boolean } | null;
      }>(SQL.PATHS, [clientId])
    ).rows[0]!;
    const q = paths.request;
    return {
      clientId: r.client_id,
      firstName: r.first_name,
      initial: r.initial,
      ageYears: r.age_years,
      dateOfBirth: r.date_of_birth,
      status: r.status,
      onFile: office ? { givenName: r.given_name, familyName: r.family_name, nickname: r.preferred_name, version: r.version } : null,
      family: family.map((g) => ({
        guardianId: g.guardian_id,
        name: g.name,
        relationship: g.relationship,
        hasAccount: g.has_account,
        accountEmail: g.account_email,
        hasEmail: g.has_email,
        version: g.version,
        ...(office && g.link_id ? { linkId: g.link_id, linkedAt: g.linked_at ? clinicIso(g.linked_at) : null } : {}),
      })),
      endedLinks:
        ended?.map((l) => ({
          linkId: l.link_id,
          name: l.name,
          relationship: l.relationship,
          linkedAt: l.linked_at ? clinicIso(l.linked_at) : null,
          linkedBy: l.linked_by,
          endedAt: clinicIso(l.ended_at),
          endedBy: l.ended_by,
          reason: l.reason,
        })) ?? null,
      upcoming: upcoming.map((s) => ({
        ...session(s, office),
        ...(office ? { outsideAge: s.outside_age, contactName: s.contact_name ?? '', contactLinkEnded: s.contact_link_ended } : {}),
      })),
      past: past.map((s) => session(s, office)),
      pastTotal,
      last: r.last,
      services: paths.aac && !paths.other ? null : (await this.choices(c, clientId)).map(choice),
      aac: paths.aac
        ? { screeningDone: paths.screening_done, requestId: q?.id ?? null, chip: q ? aacChip(q.status, q.again, q.unpaid) : null }
        : null,
      office,
    };
  }

  private async choices(c: Queryable, clientId: string): Promise<ChoiceRow[]> {
    return (await c.query<ChoiceRow>(SQL.SERVICE_CHOICES, [clientId])).rows;
  }

  /**
   * What the family can book (ADR 0053; SKILL.md §5.33): the whole list after this save. Opening needs the first step
   * done (409 `step_not_done`); ending never does. The last save wins; every row keeps who and when. Office only.
   */
  chooseServices(principal: Principal, reqId: string, idem: Idempotency, clientId: string, wanted: string[]): Promise<Written<ClientProfile>> {
    const want = new Set(wanted.map((id) => id.toLowerCase()));
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const known = (await c.query(SQL.CLIENT, [clientId])).rows.length > 0;
        await c.query(ACCESS_LOG, ['view', 'eligibility', known ? clientId : null, null, null, known ? 'allowed' : 'not_found']);
        if (!known) {
          return new After(notFound());
        }
        const all = await this.choices(c, clientId);
        if ([...want].some((id) => !all.some((s) => s.booking_type_id === id))) {
          return new After(new ProblemException(400, 'validation_failed', 'That service isn’t on the list.', [{ field: 'bookingTypeIds', code: 'unknownService' }]));
        }
        // Every choice is checked before the first write: a refusal commits, so it must leave only its access-log row.
        if (all.some((s) => want.has(s.booking_type_id) && !s.open && !s.step_done)) {
          return new After(new ProblemException(409, 'step_not_done', 'The service that comes first isn’t done yet.'));
        }
        for (const s of all) {
          const on = want.has(s.booking_type_id);
          if (on && !s.open) {
            // Why it was opened: a step the office marked by hand belongs to a client from before the site (§5.5).
            await c.query(SQL.SERVICE_OPEN, [clientId, s.booking_type_id, s.step_by_staff ? 'existing_client' : 'after_initial_assessment']);
          } else if (!on && s.open) {
            await c.query(SQL.SERVICE_END, [clientId, s.booking_type_id]);
          }
        }
        const value = await this.profileIn(c, principal, clientId);
        return value instanceof After ? value : { id: clientId, value };
      },
      async (c, id) => {
        const value = await this.profileIn(c, principal, id);
        return value instanceof After ? null : value;
      },
    );
  }

  // ---- the family's contact (office only) ----

  /** Phone, and the email of a parent with no account. lfh.guardian_contact() checks the role and logs every look. */
  contact(principal: Principal, reqId: string, guardianId: string): Promise<FamilyContact> {
    return this.read(principal, reqId, async (c): Promise<FamilyContact | After> => {
      const r = (
        await c.query<{
          mobile_phone: string | null;
          contact_email: string | null;
          has_account: boolean;
          name: string;
          version: string;
          phone_changed_at: Date | null;
          own_contact: boolean;
        }>(
          SQL.CONTACT,
          [guardianId],
        )
      ).rows[0];
      return r
        ? {
            name: r.name,
            version: r.version,
            phone: r.mobile_phone,
            email: r.contact_email,
            hasAccount: r.has_account,
            phoneChangedAt: r.phone_changed_at ? clinicIso(r.phone_changed_at) : null,
            ownContact: r.own_contact,
          }
        : new After(notFound());
    });
  }

  /** Changes the email on file while the parent has no account (ADR 0025 Decision 4). The address is in no log. */
  setEmail(principal: Principal, reqId: string, idem: Idempotency, guardianId: string, email: string): Promise<Written<ContactEmailSaved>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const answer = (await c.query<{ answer: string }>(SQL.SET_EMAIL, [guardianId, email])).rows[0]!.answer;
        const found = answer !== 'not_found';
        await c.query(ACCESS_LOG, ['view', 'guardian_contact', null, null, found ? guardianId : null, found ? 'allowed' : 'not_found']);
        switch (answer) {
          case 'done':
            return { id: guardianId, value: { guardianId } };
          case 'same':
            return new After(new ProblemException(400, 'validation_failed', 'This is already the email on file.', [{ field: 'email', code: 'same' }]));
          case 'has_account':
            return new After(new ProblemException(409, 'has_account', 'This parent has a portal account and changes the email there.'));
          default:
            return new After(notFound());
        }
      },
      async (_c, id) => ({ guardianId: id }),
    );
  }

  // ---- session history ----

  history(principal: Principal, reqId: string, clientId: string | null, month: string | null): Promise<SessionHistory> {
    const office = OFFICE_ROLES.includes(principal.role);
    return this.read(principal, reqId, async (c): Promise<SessionHistory | After> => {
      let client: SessionHistory['client'] = null;
      if (clientId) {
        const r = (await c.query<{ client_id: string; first_name: string; initial: string }>(SQL.CLIENT, [clientId])).rows[0];
        if (!r) {
          await c.query(ACCESS_LOG, ['list', 'appointment', null, null, null, office ? 'not_found' : 'denied']);
          return new After(notFound());
        }
        client = { clientId: r.client_id, firstName: r.first_name, initial: r.initial };
      }
      await c.query(ACCESS_LOG, ['list', 'appointment', clientId, null, null, 'allowed']);
      const before = async (m: string | null): Promise<string | null> =>
        (await c.query<{ month: string | null }>(SQL.MONTH_BEFORE, [clientId, m])).rows[0]?.month ?? null;
      const shown = month ?? (await before(null));
      return {
        client,
        pastTotal: (await c.query<{ total: number }>(SQL.PAST_COUNT, [clientId])).rows[0]!.total,
        toRecord: month ? [] : (await c.query<SessionRow>(SQL.TO_RECORD, [clientId])).rows.map((s) => session(s, office)),
        month: shown,
        sessions: shown ? (await c.query<SessionRow>(SQL.MONTH_SESSIONS, [clientId, shown])).rows.map((s) => session(s, office)) : [],
        olderMonth: shown ? await before(shown) : null,
      };
    });
  }

  // ---- one record ----

  private async recordRow(c: Queryable, appointmentId: string, clientId: string): Promise<RecordRow | null> {
    return (await c.query<RecordRow>(SQL.RECORD, [appointmentId, clientId])).rows[0] ?? null;
  }

  private async sheet(c: Queryable, r: RecordRow, office: boolean): Promise<SessionRecord> {
    let program: RecordProgram | null = null;
    if (r.program_length !== null) {
      const used = (await c.query<{ number: number; start_at: Date }>(SQL.USED_NUMBERS, [r.client_id, r.booking_type_id, r.seat_id])).rows;
      const lastRecorded = used[0]?.number ?? null;
      program = {
        length: r.program_length,
        lastRecorded,
        suggested: (lastRecorded ?? 0) + 1,
        used: used.map((u) => ({ number: u.number, start: clinicIso(u.start_at) })),
      };
    }
    const e = (
      await c.query<{
        step_done: boolean;
        step_stays: boolean;
        request_if_missed: string | null;
        request_if_attended: boolean;
        new_screening_booked: boolean;
      }>(SQL.EFFECTS, [r.seat_id])
    ).rows[0];
    const needs = (await c.query<{ id: string; name: string }>(SQL.NEEDS_THIS, [r.booking_type_id])).rows;
    const booked =
      needs.length === 0
        ? []
        : (
            await c.query<{ start_at: Date; service: string; status: SeatStatus; payment_required: boolean }>(SQL.BOOKED_LATER, [
              r.client_id,
              needs.map((n) => n.id),
            ])
          ).rows;
    return {
      ...session(r, office),
      version: version(r),
      recordedBy: r.recorded_by,
      recordedAt: r.recorded_at ? clinicIso(r.recorded_at) : null,
      program,
      effects: {
        stepDone: e?.step_done === true,
        stepStays: e?.step_stays === true,
        services: needs.map((n) => n.name),
        booked: booked.map((b) => ({ start: clinicIso(b.start_at), service: b.service, state: seatState(b.status, b.payment_required) })),
        requestIfMissed: e?.request_if_missed ? (MOVE[e.request_if_missed] ?? null) : null,
        requestIfAttended: e?.request_if_attended === true,
        newScreeningBooked: e?.new_screening_booked === true,
      },
    };
  }

  /** What the record dialog needs: the record and its version, the number, what saving would change. Logged. */
  record(principal: Principal, reqId: string, appointmentId: string, clientId: string): Promise<SessionRecord> {
    const office = OFFICE_ROLES.includes(principal.role);
    return this.read(principal, reqId, async (c): Promise<SessionRecord | After> => {
      const r = await this.recordRow(c, appointmentId, clientId);
      await this.logRecord(c, r, appointmentId, office);
      if (!r) {
        return new After(notFound());
      }
      return r.cancelled ? new After(changed()) : this.sheet(c, r, office);
    });
  }

  private async logRecord(c: Queryable, r: RecordRow | null, appointmentId: string, office: boolean): Promise<void> {
    await c.query(ACCESS_LOG, ['view', 'appointment', r?.client_id ?? null, appointmentId, null, r ? 'allowed' : office ? 'not_found' : 'denied']);
  }

  /**
   * Records a session, or corrects the record: attendance and number together (ADR 0053). 409 `session_changed`: moved
   * or cancelled since the page read it. 409 `already_recorded`: recorded or corrected since. 409 `nothing_changed`.
   * Also decided by the database: 409 `session_not_started` (LF045), 409 `payment_needed` (LF031). No email is queued (0036).
   */
  save(
    principal: Principal,
    reqId: string,
    idem: Idempotency,
    appointmentId: string,
    clientId: string,
    body: RecordDto,
  ): Promise<Written<SessionRecord>> {
    const office = OFFICE_ROLES.includes(principal.role);
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        await c.query(SQL.LOCK_SESSION, [appointmentId]);
        const r = await this.recordRow(c, appointmentId, clientId);
        await this.logRecord(c, r, appointmentId, office);
        if (!r) {
          return new After(notFound());
        }
        const [revision, recorded] = body.version.split('.');
        if (r.cancelled) {
          return new After(changed());
        }
        if (recorded !== r.recorded) {
          return new After(new ProblemException(409, 'already_recorded', 'This session was recorded a moment ago.'));
        }
        if (revision !== String(r.revision)) {
          return new After(changed());
        }
        if (body.sessionNumber !== null && r.program_length === null) {
          return new After(
            new ProblemException(400, 'validation_failed', 'This service has no session numbers.', [{ field: 'sessionNumber', code: 'noProgram' }]),
          );
        }
        if (r.status === (body.attended ? 'attended' : 'no_show') && r.session_number === body.sessionNumber) {
          return new After(new ProblemException(409, 'nothing_changed', 'Nothing is different yet.'));
        }
        // Asked here first, so the refused look stays in the access log; the database still has the last word (0005, 0036).
        if (r.status === 'pending' && r.payment_required) {
          return new After(paymentNeeded());
        }
        if (!r.started) {
          return new After(notStarted());
        }
        await c.query(SQL.SAVE_RECORD, [r.seat_id, body.attended, body.sessionNumber]);
        return { id: appointmentId, value: await this.sheet(c, (await this.recordRow(c, appointmentId, clientId))!, office) };
      },
      async (c, id) => {
        const r = await this.recordRow(c, id, clientId);
        await this.logRecord(c, r, id, office);
        return r ? this.sheet(c, r, office) : null;
      },
    );
  }
}
