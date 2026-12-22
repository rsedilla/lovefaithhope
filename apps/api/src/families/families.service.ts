import { Injectable } from '@nestjs/common';
import type { Principal } from '../common/access.js';
import { type FieldError, ProblemException } from '../common/problem.js';
import { After, type Idempotency, type Written, fromDatabase, idempotentWrite } from '../booking/booking.service.js';
import { ACCESS_LOG } from '../booking/booking.sql.js';
import type { ClientList, FamilyRelationship } from '../clients/clients.dto.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable } from '../db/pool.js';
import type { SessionMode } from '../schedule/schedule.dto.js';
import { seatState } from '../schedule/schedule.service.js';
import { clinicIso } from '../schedule/time.js';
import type {
  AddFamilyAnswer,
  AddFamilyDto,
  ClientCorrected,
  ContactCorrected,
  CorrectClientDto,
  CorrectContactDto,
  FamilyMatches,
  FamilyMatchesDto,
  MatchedContactClient,
  MatchedPerson,
} from './families.dto.js';
import * as SQL from './families.sql.js';

// "Add a family" and its corrections (PRD FR-21, FR-30, FR-35; ADR 0054; SKILL.md §3.17, §3.22, §5.34). Office only. Every
// method is one transaction as the signed-in actor (§4.11). Migration 0037 decides: it compares, saves everything or
// nothing, needs the identity check, and refuses an old version; this service turns its answers into words. Every match
// shown and every record corrected writes an access-log row with IDs only (§10.5); no name, email, phone or birth date
// is in any log (§10.8, case 14).

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');
const conflict = (code: string, detail: string): After => new After(new ProblemException(409, code, detail));
const invalid = (errors: FieldError[]): ProblemException =>
  new ProblemException(400, 'validation_failed', 'Some answers need checking.', errors);

/** Ends a save that found a match: nothing is saved and the access-log rows stay. add() turns it into its answer. */
class MatchesFound extends ProblemException {
  constructor(readonly matches: FamilyMatches) {
    super(409, 'match_found');
  }
}

const CHILD_FIELDS = ['givenName', 'familyName', 'dateOfBirth'] as const;
const missing = (b: FamilyMatchesDto): FieldError[] => CHILD_FIELDS.filter((f) => !b[f]).map((field) => ({ field, code: 'required' }));
const given = (...values: unknown[]): boolean => values.some((v) => v !== undefined && v !== null);

/** One person is either on record or new, and a new one has everything a booking needs (ADR 0054 Decision 8). */
export function familyErrors(b: AddFamilyDto): FieldError[] {
  const out: FieldError[] = [];
  if (b.guardianId) {
    if (given(b.contactName, b.email, b.phone)) {
      out.push({ field: 'guardianId', code: 'onRecordOrNew' });
    }
  } else {
    if (b.relationship === 'self' && b.contactName) {
      out.push({ field: 'contactName', code: 'sameAsClient' });
    } else if (b.relationship !== 'self' && !b.contactName) {
      out.push({ field: 'contactName', code: 'required' });
    }
    if (!b.email && !b.phone) {
      out.push({ field: 'email', code: 'emailOrPhone' });
    }
  }
  if (!b.clientId) {
    out.push(...missing(b));
  } else if (given(b.givenName, b.familyName, b.dateOfBirth)) {
    out.push({ field: 'clientId', code: 'onRecordOrNew' });
  }
  return out;
}

interface MatchRow {
  kind: 'client' | 'contact' | 'request';
  id: string;
  same_email: boolean;
  same_phone: boolean;
}

interface MatchedClientRow {
  id: string;
  given_name: string;
  family_name: string;
  date_of_birth: string;
  status: ClientList;
  people: MatchedPerson[];
}

interface MatchedContactRow {
  id: string;
  name: string;
  has_account: boolean;
  clients: MatchedContactClient[];
}

interface MatchedRequestRow {
  id: string;
  client_id: string;
  guardian_id: string;
  given_name: string;
  family_name: string;
  date_of_birth: string;
  parent_name: string;
  relationship: FamilyRelationship;
  sent_at: Date;
}

interface OutsideAgeRow {
  appointment_id: string;
  start_at: Date;
  end_at: Date;
  service: string;
  mode: SessionMode;
  status: 'pending' | 'confirmed';
  payment_required: boolean;
}

@Injectable()
export class FamiliesService {
  constructor(private readonly db: AppDb) {}

  /** Every match, with what the page shows of it. One log row for the look and one per record shown (§10.5). */
  private async matchesIn(c: Queryable, b: FamilyMatchesDto): Promise<FamilyMatches> {
    const found = (
      await c.query<MatchRow>(SQL.MATCHES, [b.givenName ?? null, b.familyName ?? null, b.dateOfBirth ?? null, b.email ?? null, b.phone ?? null])
    ).rows;
    const idsOf = (kind: MatchRow['kind']): string[] => found.filter((m) => m.kind === kind).map((m) => m.id);
    const clients = (await c.query<MatchedClientRow>(SQL.MATCHED_CLIENTS, [idsOf('client')])).rows;
    const contacts = (await c.query<MatchedContactRow>(SQL.MATCHED_CONTACTS, [idsOf('contact')])).rows;
    const requests = (await c.query<MatchedRequestRow>(SQL.MATCHED_REQUESTS, [idsOf('request')])).rows;
    await c.query(ACCESS_LOG, ['list', 'client', null, null, null, 'allowed']);
    for (const r of clients) {
      await c.query(ACCESS_LOG, ['view', 'client', r.id, null, null, 'allowed']);
    }
    for (const r of contacts) {
      await c.query(ACCESS_LOG, ['view', 'guardian_contact', null, null, r.id, 'allowed']);
    }
    for (const r of requests) {
      await c.query(ACCESS_LOG, ['view', 'guardian_link', r.client_id, null, r.guardian_id, 'allowed']);
    }
    const same = new Map(found.map((m) => [m.id, m]));
    const theirs = new Set([b.guardianId?.toLowerCase(), ...contacts.map((r) => r.id)]);
    const children = new Set([b.clientId?.toLowerCase(), ...clients.map((r) => r.id)]);
    return {
      clients: clients.map((r) => ({
        id: r.id,
        givenName: r.given_name,
        familyName: r.family_name,
        dateOfBirth: r.date_of_birth,
        status: r.status,
        alreadyLinked: r.people.some((p) => theirs.has(p.guardianId)),
        people: r.people,
      })),
      contacts: contacts.map((r) => ({
        id: r.id,
        name: r.name,
        hasAccount: r.has_account,
        sameEmail: same.get(r.id)?.same_email === true,
        samePhone: same.get(r.id)?.same_phone === true,
        alreadyLinked: r.clients.some((x) => children.has(x.clientId)),
        clients: r.clients,
      })),
      requests: requests.map((r) => ({
        id: r.id,
        givenName: r.given_name,
        familyName: r.family_name,
        dateOfBirth: r.date_of_birth,
        parentName: r.parent_name,
        relationship: r.relationship,
        hasAccount: true, // only an account sends a request (§3.22)
        sentAt: clinicIso(r.sent_at),
      })),
    };
  }

  /** Likely matches for details that aren't saved. Saves nothing. */
  async matches(principal: Principal, reqId: string, body: FamilyMatchesDto): Promise<FamilyMatches> {
    const left = missing(body);
    if (left.length > 0 && left.length < CHILD_FIELDS.length) {
      throw invalid(left); // a name or a birth date alone matches nothing
    }
    if (left.length > 0 && !body.email && !body.phone) {
      throw invalid([{ field: 'email', code: 'nothingToCompare' }]);
    }
    try {
      return await this.db.asActor(principal, reqId, (c) => this.matchesIn(c, body));
    } catch (error) {
      throw fromDatabase(error, principal.role);
    }
  }

  private async saved(c: Queryable, linkId: string): Promise<AddFamilyAnswer | null> {
    const r = (await c.query<{ guardian_id: string; client_id: string }>(SQL.SAVED, [linkId])).rows[0];
    return r ? { saved: { guardianId: r.guardian_id, clientId: r.client_id }, matches: null } : null;
  }

  /**
   * Saves the contact, the client and their confirmed link, or nothing. A match the person has not judged stops it: the
   * answer holds every match, and the key was not used up. 409 `check_required`: the contact has an account. 409
   * `request_needed`: a client on record is linked to an account holder only from that parent's request (§3.22).
   */
  async add(principal: Principal, reqId: string, idem: Idempotency, b: AddFamilyDto): Promise<Written<AddFamilyAnswer>> {
    const errors = familyErrors(b);
    if (errors.length > 0) {
      throw invalid(errors);
    }
    try {
      return await idempotentWrite<AddFamilyAnswer>(this.db, principal, reqId, idem, 201, (c) => this.save(c, b), (c, id) => this.saved(c, id));
    } catch (error) {
      if (error instanceof MatchesFound) {
        return { value: { saved: null, matches: error.matches }, replayed: false };
      }
      throw error;
    }
  }

  private async save(c: Queryable, b: AddFamilyDto): Promise<{ id: string; value: AddFamilyAnswer } | After> {
    const r = (
      await c.query<{ answer: string; link_id: string | null }>(SQL.ADD_FAMILY, [
        b.guardianId ?? null,
        b.contactName ?? null,
        b.email ?? null,
        b.phone ?? null,
        b.clientId ?? null,
        b.givenName ?? null,
        b.familyName ?? null,
        b.dateOfBirth ?? null,
        b.relationship,
        b.identityChecked === true,
        b.differentFrom ?? [],
      ])
    ).rows[0]!;
    if (b.guardianId || b.clientId) {
      const outcome = r.answer === 'not_found' ? 'not_found' : 'allowed';
      await c.query(ACCESS_LOG, ['view', 'guardian_link', b.clientId ?? null, null, b.guardianId ?? null, outcome]);
    }
    switch (r.answer) {
      case 'done':
        return { id: r.link_id!, value: (await this.saved(c, r.link_id!))! };
      case 'match_found':
        return new After(new MatchesFound(await this.matchesIn(c, b)));
      case 'check_required':
        return conflict('check_required', 'Confirm that you checked who the parent is.');
      case 'request_needed':
        return conflict('request_needed', 'This parent has a portal account. They add the child in My children first.');
      case 'already_linked':
        return conflict('already_linked', 'This contact is already linked to that client.');
      case 'not_same_person': // an own contact on record has the client's name (§5.34)
        return new After(invalid([{ field: 'relationship', code: 'notSamePerson' }]));
      case 'not_adult':
        return new After(invalid([{ field: 'relationship', code: 'adultOnly' }]));
      default:
        return new After(notFound());
    }
  }

  private async corrected(c: Queryable, clientId: string): Promise<ClientCorrected> {
    const rows = (await c.query<OutsideAgeRow>(SQL.OUTSIDE_AGE, [clientId])).rows;
    return {
      clientId,
      outsideAge: rows.map((r) => ({
        appointmentId: r.appointment_id,
        start: clinicIso(r.start_at),
        end: clinicIso(r.end_at),
        service: r.service,
        mode: r.mode,
        state: seatState(r.status, r.payment_required),
      })),
    };
  }

  /** Why a correction was not saved. */
  private refused(answer: string): After {
    switch (answer) {
      case 'changed':
        return conflict('details_changed', 'Someone changed these details a moment ago. Look at the new ones first.');
      case 'same':
        return conflict('nothing_changed', 'Nothing is different yet.');
      case 'has_account':
        return conflict('has_account', 'This parent has a portal account and changes these details there.');
      case 'own_contact':
        // An adult who is their own contact has one name (ADR 0055 Decision 13, ADR 0054 Decision 11): only the
        // client's correction changes it, both records together. Same code as the portal's own-name change.
        return conflict('own_contact', 'This is the client’s own name. Correct it on the client’s details; it changes both.');
      case 'unreachable':
        return new After(invalid([{ field: 'phone', code: 'emailOrPhone' }]));
      default:
        return new After(notFound());
    }
  }

  /** Corrects a client's name and birth date. No session is moved or cancelled; those outside the age rule are listed. */
  correctClient(principal: Principal, reqId: string, idem: Idempotency, clientId: string, b: CorrectClientDto): Promise<Written<ClientCorrected>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const answer = (await c.query<{ answer: string }>(SQL.CORRECT_CLIENT, [clientId, b.version, b.givenName, b.familyName, b.dateOfBirth]))
          .rows[0]!.answer;
        await c.query(ACCESS_LOG, ['view', 'client', clientId, null, null, answer === 'not_found' ? 'not_found' : 'allowed']);
        return answer === 'done' ? { id: clientId, value: await this.corrected(c, clientId) } : this.refused(answer);
      },
      (c, id) => this.corrected(c, id),
    );
  }

  /** Corrects the name and phone of a contact without an account (§3.17). */
  correctContact(principal: Principal, reqId: string, idem: Idempotency, guardianId: string, b: CorrectContactDto): Promise<Written<ContactCorrected>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const answer = (await c.query<{ answer: string }>(SQL.CORRECT_CONTACT, [guardianId, b.version, b.name, b.phone ?? null])).rows[0]!.answer;
        await c.query(ACCESS_LOG, ['view', 'guardian_contact', null, null, guardianId, answer === 'not_found' ? 'not_found' : 'allowed']);
        return answer === 'done' ? { id: guardianId, value: { guardianId } } : this.refused(answer);
      },
      async (_c, id) => ({ guardianId: id }),
    );
  }
}
