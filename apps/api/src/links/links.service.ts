import { Injectable } from '@nestjs/common';
import type { Principal } from '../common/access.js';
import { ProblemException } from '../common/problem.js';
import { After, type Idempotency, type Written, fromDatabase, idempotentWrite } from '../booking/booking.service.js';
import { ACCESS_LOG } from '../booking/booking.sql.js';
import type { FamilyRelationship } from '../clients/clients.dto.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable } from '../db/pool.js';
import type { SessionMode } from '../schedule/schedule.dto.js';
import { clinicIso } from '../schedule/time.js';
import type { EndReason, LinkPage } from './links.dto.js';
import * as SQL from './links.sql.js';

// A contact link's own page, and the two fixes on it (PRD FR-35; ADR 0055 Decisions 6-9, 11, 12, 14; SKILL.md §3.24,
// §8.25). Office only. Every method is one transaction as the signed-in actor (§4.11); a write carries its
// Idempotency-Key (§11.5). Migration 0040 decides: confirmed links only, never to or from `self`, the identity check again
// for an account holder, a reason from the list, no undo, and nothing more sent to the person whose link ended. Every
// look and every write writes an access-log row with IDs only (§10.5); no name, phone or reason text is in any log.

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');
const conflict = (code: string, detail: string): After => new After(new ProblemException(409, code, detail));

interface PageRow {
  link_id: string;
  client_id: string;
  guardian_id: string;
  relationship: FamilyRelationship;
  status: 'confirmed' | 'revoked';
  client_first_name: string;
  client_initial: string;
  contact_name: string;
  has_account: boolean;
  confirmed_at: Date | null;
  confirmed_by: string | null;
  identity_checked_at: Date | null;
  identity_checked_by: string | null;
  revoked_at: Date | null;
  revoked_by: string | null;
  revoke_reason: EndReason | null;
  phone_changed_at: Date | null;
  other_contacts: number;
}

interface SessionRow {
  appointment_id: string;
  start_at: Date;
  end_at: Date;
  service: string;
  mode: SessionMode;
}

const iso = (d: Date | null): string | null => (d ? clinicIso(d) : null);

@Injectable()
export class LinksService {
  constructor(private readonly db: AppDb) {}

  private async pageIn(c: Queryable, linkId: string): Promise<LinkPage | null> {
    const r = (await c.query<PageRow>(SQL.LINK_PAGE, [linkId])).rows[0];
    if (!r) {
      return null;
    }
    const booked = (await c.query<SessionRow>(SQL.BOOKED_WITH, [r.guardian_id, r.client_id])).rows;
    return {
      linkId: r.link_id,
      clientId: r.client_id,
      clientFirstName: r.client_first_name,
      clientInitial: r.client_initial,
      guardianId: r.guardian_id,
      contactName: r.contact_name,
      relationship: r.relationship,
      ended: r.status === 'revoked',
      hasAccount: r.has_account,
      linkedAt: iso(r.confirmed_at),
      linkedBy: r.confirmed_by,
      identityCheckedAt: iso(r.identity_checked_at),
      identityCheckedBy: r.identity_checked_by,
      phoneChangedAt: iso(r.phone_changed_at),
      otherContacts: r.other_contacts,
      bookedWith: booked.map((s) => ({ appointmentId: s.appointment_id, start: clinicIso(s.start_at), end: clinicIso(s.end_at), service: s.service, mode: s.mode })),
      endedAt: iso(r.revoked_at),
      endedBy: r.revoked_by,
      endReason: r.revoke_reason,
    };
  }

  /** One access-log row for a look at or a change of a link: who it joins, by ID; `not_found` for an unknown one. */
  private async logged(c: Queryable, linkId: string): Promise<boolean> {
    const o = (await c.query<{ client_id: string; guardian_id: string }>(SQL.LINK_OWNERS, [linkId])).rows[0];
    await c.query(ACCESS_LOG, ['view', 'guardian_link', o?.client_id ?? null, null, o?.guardian_id ?? null, o ? 'allowed' : 'not_found']);
    return o !== undefined;
  }

  /** The link page. A waiting or closed request, or an erased family, is not found here. */
  async page(principal: Principal, reqId: string, linkId: string): Promise<LinkPage> {
    let out: LinkPage | null;
    try {
      out = await this.db.asActor(principal, reqId, async (c) => {
        const page = await this.pageIn(c, linkId);
        await this.logged(c, linkId);
        return page;
      });
    } catch (error) {
      throw fromDatabase(error, principal.role);
    }
    if (!out) {
      throw notFound();
    }
    return out;
  }

  private async again(c: Queryable, linkId: string): Promise<LinkPage | null> {
    return this.pageIn(c, linkId);
  }

  /** Corrects the relationship of a confirmed link. 409 `check_required`, `nothing_changed`, `self_link`, `link_ended`, `not_confirmed`. */
  correctRelationship(
    principal: Principal,
    reqId: string,
    idem: Idempotency,
    linkId: string,
    relationship: string,
    identityChecked: boolean,
  ): Promise<Written<LinkPage>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const answer = (await c.query<{ answer: string }>(SQL.CORRECT_RELATIONSHIP, [linkId, relationship, identityChecked])).rows[0]!.answer;
        await this.logged(c, linkId);
        switch (answer) {
          case 'done': {
            const page = await this.pageIn(c, linkId);
            return page ? { id: linkId, value: page } : new After(notFound());
          }
          case 'same':
            return conflict('nothing_changed', 'That is the relationship on record already.');
          case 'check_required':
            return conflict('check_required', 'Confirm that you checked who this person is to the client.');
          case 'self':
            return conflict('self_link', 'An adult who is their own contact stays “The client”.');
          case 'ended':
            return conflict('link_ended', 'This link has already ended.');
          case 'not_confirmed':
            return conflict('not_confirmed', 'This request is still waiting. Answer it in Child links.');
          default:
            return new After(notFound());
        }
      },
      (c, id) => this.again(c, id),
    );
  }

  /** Ends a confirmed link (no undo). 409 `already_ended` (someone else ended it, maybe in another tab), `not_confirmed`. */
  end(principal: Principal, reqId: string, idem: Idempotency, linkId: string, reason: EndReason): Promise<Written<LinkPage>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const answer = (await c.query<{ answer: string }>(SQL.END_LINK, [linkId, reason])).rows[0]!.answer;
        await this.logged(c, linkId);
        switch (answer) {
          case 'done': {
            const page = await this.pageIn(c, linkId);
            return page ? { id: linkId, value: page } : new After(notFound());
          }
          case 'already_ended':
            return conflict('already_ended', 'This link has already ended. Nothing was changed just now.');
          case 'not_confirmed':
            return conflict('not_confirmed', 'This request is still waiting. Answer it in Child links.');
          default:
            return new After(notFound());
        }
      },
      (c, id) => this.again(c, id),
    );
  }
}
