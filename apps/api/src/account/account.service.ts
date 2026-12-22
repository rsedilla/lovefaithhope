import { Injectable } from '@nestjs/common';
import type { Principal } from '../common/access.js';
import { ProblemException } from '../common/problem.js';
import { AuthService } from '../auth/auth.service.js';
import { After, type Idempotency, type Written, fromDatabase, idempotentWrite } from '../booking/booking.service.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable } from '../db/pool.js';
import type { AccountDetails } from './account.dto.js';
import * as SQL from './account.sql.js';

// A parent's own name and phone (PRD FR-20; ADR 0055 Decisions 2-5, 10, 13; SKILL.md §3.17, §3.18, §3.19). Parent only.
// The parent is found by the session, never by an ID from the request. Each change is one transaction as the signed-in
// parent (§4.11) with its Idempotency-Key (§11.5): the change, the change-log row and the notice are saved together or
// not at all, and a retry changes nothing twice (case 12). The password re-check of a phone change runs first on
// lfh_auth through the session hash (§3.19) and is committed on its own, so a wrong password counts (§3.18); the
// change on lfh_app then needs that passed re-check of this very request (migration 0040). No name,
// phone or password is in any log (§10.8, case 14).

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');

interface DetailsRow {
  guardian_id: string;
  full_name: string;
  own_contact: boolean;
}

@Injectable()
export class AccountService {
  constructor(
    private readonly db: AppDb,
    private readonly auth: AuthService,
  ) {}

  private async detailsIn(c: Queryable): Promise<AccountDetails> {
    const account = (await c.query<{ display_name: string; email: string }>(SQL.MY_ACCOUNT, [])).rows[0];
    if (!account) {
      throw new ProblemException(401, 'unauthorized', 'Please sign in.');
    }
    const me = (await c.query<DetailsRow>(SQL.MY_DETAILS, [])).rows[0];
    if (!me) {
      return { name: account.display_name, phone: null, email: account.email, ownContact: false, linked: false };
    }
    const phone = (await c.query<{ mobile_phone: string | null }>(SQL.MY_PHONE, [me.guardian_id])).rows[0]?.mobile_phone ?? null;
    return { name: me.full_name, phone, email: account.email, ownContact: me.own_contact, linked: true };
  }

  /** The Account page: the name, phone and email the clinic has. The look at the phone is logged. */
  async details(principal: Principal, reqId: string): Promise<AccountDetails> {
    try {
      return await this.db.asActor(principal, reqId, (c) => this.detailsIn(c));
    } catch (error) {
      throw fromDatabase(error, principal.role);
    }
  }

  /**
   * One name, on the contact record and the account together (Decision 13). No password (Decision 3). 409 `own_contact`
   * for an adult who is their own contact: the clinic changes that name with the client’s. 404 before a link.
   */
  changeName(principal: Principal, reqId: string, idem: Idempotency, fullName: string): Promise<Written<AccountDetails>> {
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const me = (await c.query<DetailsRow>(SQL.MY_DETAILS, [])).rows[0];
        if (!me) {
          return new After(notFound());
        }
        const answer = (await c.query<{ answer: string }>(SQL.CHANGE_NAME, [fullName])).rows[0]!.answer;
        if (answer === 'own_contact') {
          return new After(new ProblemException(409, 'own_contact', 'Your name is the client’s name. The clinic changes it.'));
        }
        if (answer !== 'done' && answer !== 'same') {
          return new After(notFound());
        }
        return { id: me.guardian_id, value: await this.detailsIn(c) };
      },
      (c) => this.detailsIn(c),
    );
  }

  /**
   * The phone, after the current password (Decision 2). 400 `password_wrong` (it counts toward §3.18), 429
   * `too_many_attempts` with Retry-After, 404 before a link. The number is changed, never removed (Decision 10).
   */
  async changePhone(principal: Principal, reqId: string, idem: Idempotency, phone: string, currentPassword: string): Promise<Written<AccountDetails>> {
    // First, on lfh_auth, in its own transaction: throws the wrong-password or cool-down answer after committing its
    // event. Not inside the lfh_app transaction below: that one holds a key-share lock on the account row (the
    // Idempotency-Key row points at it), which the re-check's row lock would wait for. A retry checks the password
    // again; the change itself is still made once.
    await this.auth.recheckForPhoneChange(principal, currentPassword, reqId);
    return idempotentWrite(
      this.db,
      principal,
      reqId,
      idem,
      200,
      async (c) => {
        const me = (await c.query<DetailsRow>(SQL.MY_DETAILS, [])).rows[0];
        if (!me) {
          return new After(notFound());
        }
        const answer = (await c.query<{ answer: string }>(SQL.CHANGE_PHONE, [phone])).rows[0]!.answer;
        if (answer === 'recheck_needed') {
          // Can't happen after a passed re-check in this request; never changes anything.
          throw new ProblemException(503, 'try_again', 'Please try again.');
        }
        if (answer !== 'done' && answer !== 'same') {
          return new After(notFound());
        }
        return { id: me.guardian_id, value: await this.detailsIn(c) };
      },
      (c) => this.detailsIn(c),
    );
  }
}
