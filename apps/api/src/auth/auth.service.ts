import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { log } from '../common/logger.js';
import type { Principal, SessionStageName } from '../common/access.js';
import { ProblemException } from '../common/problem.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { AppDb, type HumanRole } from '../db/app-db.js';
import { sqlState } from '../db/pool.js';
import { tooManyAttempts } from './answers.js';
import { AuthDb, BUSY } from './auth-db.js';
import {
  INVITE_CODE_LENGTH,
  RECOVERY_CODE_LENGTH,
  base32,
  decryptSecret,
  encryptSecret,
  hmac,
  isCodeOfLength,
  matchTotp,
  newAlphabetCode,
  newEmailCode,
  newSessionId,
  newTotpSecret,
  normaliseTypedCode,
  openSetupKey,
  otpauthUri,
  sameHash,
  sealSetupKey,
  sessionHash,
  showRecoveryCode,
} from './crypto.js';
import { CODE_SENDS_PER_HOUR, UnknownEmailCooldown } from './limits.js';
import { hashPassword, passwordProblem, spendTimeLikeAVerify, verifyPassword } from './passwords.js';
import * as SQL from './sql.js';

// Sign-in, the second factor, sessions, codes, reset, change of email and invite redemption (SKILL.md §3;
// DM 1.1). Every lfh_auth statement is in sql.ts. Outcomes that must keep a row (a failure, a cool-down
// refusal) are returned from the transaction, so it commits, and only then turned into an error answer.

type AuthEventKind =
  | 'signin_ok'
  | 'signin_failed'
  | 'lockout_started'
  | 'signout'
  | 'session_revoked'
  | 'code_sent'
  | 'code_failed'
  | 'email_verified'
  | 'password_reset'
  | 'password_set'
  | 'email_changed'
  | 'mfa_enrolled'
  | 'mfa_failed'
  | 'recovery_code_used'
  | 'recheck_failed'
  | 'cooldown_refused'
  | 'phone_recheck_passed';

type CodePurpose = 'verify_email' | 'reset_password' | 'set_password' | 'change_email';
type CodeKind =
  | 'verify_email_code'
  | 'reset_password_code'
  | 'set_password_code'
  | 'change_email_code'
  | 'change_email_notice';

export interface SignedIn {
  readonly sessionId: string;
  readonly maxAgeSeconds: number;
  readonly stage: SessionStageName;
  readonly area: 'portal' | 'staff';
}

interface UserRow {
  id: string;
  role: HumanRole;
  status: 'pending_verification' | 'active' | 'disabled' | 'erased';
  password_hash: string | null;
  email: string;
  display_name: string;
}

/** A parent account between "email me a code" and the emailed code. Never a staff account, which waits too (§4.23). */
function isWaitingParent(user: UserRow | undefined): user is UserRow {
  return user?.role === 'parent' && user.status === 'pending_verification';
}

/** Holds the place of the name until the parent gives it with the emailed code. Nobody sees it: the account can't sign in. */
const NAME_NOT_GIVEN = 'Name not given yet';

export function areaOf(role: HumanRole): 'portal' | 'staff' {
  return role === 'parent' ? 'portal' : 'staff';
}

const SIGN_IN_FAILED = (): ProblemException =>
  new ProblemException(401, 'sign_in_failed', 'That email and password don’t match an account.');
const CODE_INVALID = (): ProblemException =>
  new ProblemException(400, 'code_invalid', 'That code didn’t work, or it has expired.');

/** A set is 10 codes (SKILL.md §3.13). */
export const RECOVERY_SET_SIZE = 10;

const PASSWORD_WRONG = (): ProblemException =>
  new ProblemException(400, 'password_wrong', 'That isn’t your current password.', [
    { field: 'currentPassword', code: 'password_wrong' },
  ]);
const PASSWORD_REQUIRED = (): ProblemException =>
  new ProblemException(400, 'password_required', 'Please type your current password.', [
    { field: 'currentPassword', code: 'password_required' },
  ]);
const ALREADY_SET_UP = (): ProblemException =>
  new ProblemException(
    409,
    'authenticator_already_set_up',
    'Your authenticator app is already set up for this account. Sign in with a code from it.',
  );
const UNAUTHORIZED = (): ProblemException => new ProblemException(401, 'unauthorized', 'Please sign in.');

export interface AuthenticatorStart {
  readonly setupKey: string;
  readonly otpauthUri: string;
  readonly sealedKey: string;
}

const INVITE_TEXT = 'That invite code didn’t work. Check it, or ask the clinic for a new one.';
/** One answer for every reason an invite code fails (wrong, used, expired, voided, another email; ADR 0027). */
const INVITE_INVALID = (field?: string): ProblemException =>
  new ProblemException(400, 'invite_invalid', INVITE_TEXT, field ? [{ field, code: 'invite_invalid' }] : undefined);

function passwordRejected(field: string, problem: string): ProblemException {
  return new ProblemException(400, 'validation_failed', 'Some answers need checking.', [{ field, code: problem }]);
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: AuthDb,
    private readonly appDb: AppDb,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly unknownEmails: UnknownEmailCooldown,
  ) {}

  // ---- sessions -------------------------------------------------------------------------------------------
  private lifetimes(role: HumanRole): { idle: number; absolute: number } {
    const s = this.config.sessions;
    return role === 'parent'
      ? { idle: s.parentIdleHours, absolute: s.parentAbsoluteHours }
      : { idle: s.staffIdleHours, absolute: s.staffAbsoluteHours };
  }

  /** The principal behind a session cookie, or null. The role is read from app_user every time (§3.8). */
  async lookup(sessionId: string): Promise<Principal | null> {
    const hash = sessionHash(sessionId);
    const r = await this.db.query<{
      user_id: string;
      mfa_verified_at: Date | null;
      role: HumanRole;
      email: string;
      display_name: string;
      has_totp: boolean;
    }>(SQL.SESSION_LOOKUP, [hash]);
    const row = r.rows[0];
    if (!row) {
      return null;
    }
    await this.db.query(SQL.SESSION_EXTEND, [hash, this.lifetimes(row.role).idle]);
    const stage: SessionStageName =
      row.role === 'parent' || row.mfa_verified_at !== null ? 'ready' : row.has_totp ? 'second_factor' : 'enrol';
    return {
      userId: row.user_id,
      role: row.role,
      stage,
      email: row.email,
      displayName: row.display_name,
      sessionHash: hash,
    };
  }

  private async event(
    c: pg.PoolClient,
    userId: string | null,
    kind: AuthEventKind,
    actor: string | null,
    reqId: string,
  ): Promise<void> {
    await c.query(SQL.AUTH_EVENT, [userId, kind, actor, reqId]);
  }

  private async cooldownUntil(c: pg.PoolClient, userId: string): Promise<Date | null> {
    const r = await c.query<{ until: Date | null }>(SQL.COOLDOWN_UNTIL, [userId]);
    return r.rows[0]?.until ?? null;
  }

  /** After a counted failure: one lockout_started row when this failure started a cool-down. */
  private async failureCooldown(c: pg.PoolClient, userId: string, reqId: string): Promise<Date | null> {
    const until = await this.cooldownUntil(c, userId);
    if (until) {
      await this.event(c, userId, 'lockout_started', null, reqId);
    }
    return until;
  }

  // ---- sign-in ----------------------------------------------------------------------------------------------
  async signIn(email: string, password: string, previousSessionId: string | null, reqId: string): Promise<SignedIn> {
    type Outcome =
      | { kind: 'no_account' }
      | { kind: 'cooldown'; until: Date | null }
      | { kind: 'wrong'; until: Date | null }
      | { kind: 'not_usable' }
      | { kind: 'ok'; signedIn: SignedIn; userId: string };

    const outcome = await this.db.tx<Outcome>(async (c) => {
      const user = (await c.query<UserRow>(SQL.LOCK_USER_BY_EMAIL, [email])).rows[0];
      if (!user) {
        return { kind: 'no_account' };
      }
      // Cool-down first, in its own statement after the lock (ADR 0015): no password is checked during it.
      const until = await this.cooldownUntil(c, user.id);
      if (until) {
        await this.event(c, user.id, 'cooldown_refused', null, reqId);
        return { kind: 'cooldown', until };
      }
      // An account that still waits for its emailed code has no password that counts: one typed before ADR 0072 is
      // answered, and counted, as a wrong one (§3.15).
      const right = await verifyPassword(user.password_hash, password);
      if (!right || user.status === 'pending_verification') {
        await this.event(c, user.id, 'signin_failed', null, reqId);
        return { kind: 'wrong', until: await this.failureCooldown(c, user.id, reqId) };
      }
      if (user.status !== 'active') {
        return { kind: 'not_usable' };
      }
      // Sign-in replaces the browser's previous session, whoever it belonged to (DM 1.1 M3).
      if (previousSessionId) {
        const gone = await c.query<{ user_id: string }>(SQL.SESSION_DELETE_PREVIOUS, [sessionHash(previousSessionId)]);
        for (const row of gone.rows) {
          await this.event(c, row.user_id, 'signout', null, reqId);
        }
      }
      const sessionId = newSessionId();
      const life = this.lifetimes(user.role);
      await c.query(SQL.SESSION_INSERT, [sessionHash(sessionId), user.id, life.idle, life.absolute]);
      await c.query(SQL.SET_LAST_SIGNIN, [user.id]);
      await this.event(c, user.id, 'signin_ok', user.id, reqId);
      let stage: SessionStageName = 'ready';
      if (user.role !== 'parent') {
        const enrolled = await c.query(SQL.STAFF_TOTP, [user.id]);
        stage = enrolled.rowCount === 1 ? 'second_factor' : 'enrol';
      }
      return {
        kind: 'ok',
        userId: user.id,
        signedIn: { sessionId, maxAgeSeconds: life.absolute * 3600, stage, area: areaOf(user.role) },
      };
    });

    switch (outcome.kind) {
      case 'ok':
        log('info', 'auth.signin', { reqId, userId: outcome.userId, outcome: 'ok', stage: outcome.signedIn.stage });
        return outcome.signedIn;
      case 'no_account': {
        const refuseDuringPause = (): void => {
          const until = this.unknownEmails.until(email);
          if (until !== null) {
            log('info', 'auth.signin', { reqId, outcome: 'cooldown' });
            throw tooManyAttempts(new Date(until));
          }
        };
        // Before the slow step, as for a real account (ADR 0015): a pause answers without it, or the time would tell.
        refuseDuringPause();
        await spendTimeLikeAVerify(password);
        // And after it: other tries for this email may have started a pause meanwhile. A real account's row lock does this.
        refuseDuringPause();
        // Mirrors the database: this failure counts, and the 5th starts the pause, as for a real account.
        this.unknownEmails.fail(email);
        const started = this.unknownEmails.until(email);
        log('info', 'auth.signin', { reqId, outcome: started !== null ? 'cooldown_started' : 'failed' });
        throw started !== null ? tooManyAttempts(new Date(started)) : SIGN_IN_FAILED();
      }
      case 'cooldown':
        log('info', 'auth.signin', { reqId, outcome: 'cooldown' });
        throw tooManyAttempts(outcome.until);
      case 'wrong':
        log('info', 'auth.signin', { reqId, outcome: outcome.until ? 'cooldown_started' : 'failed' });
        throw outcome.until ? tooManyAttempts(outcome.until) : SIGN_IN_FAILED();
      case 'not_usable':
        log('info', 'auth.signin', { reqId, outcome: 'account_not_active' });
        throw SIGN_IN_FAILED();
    }
  }

  // ---- second factor ----------------------------------------------------------------------------------------
  async secondFactor(
    principal: Principal,
    code: string | undefined,
    recoveryCode: string | undefined,
    reqId: string,
  ): Promise<void> {
    if ((code === undefined) === (recoveryCode === undefined)) {
      throw new ProblemException(400, 'validation_failed', 'Type one code.', [{ field: 'code', code: 'one_of_code_or_recovery_code' }]);
    }
    type Outcome =
      | { kind: 'gone' }
      | { kind: 'already' }
      | { kind: 'cooldown'; until: Date | null }
      | { kind: 'wrong'; until: Date | null }
      | { kind: 'ok'; userId: string; how: 'totp' | 'recovery' };

    const outcome = await this.db.tx<Outcome>(async (c) => {
      const row = (
        await c.query<{
          id: string;
          mfa_verified_at: Date | null;
          totp_secret_enc: Buffer;
          last_used_step: string | null;
        }>(SQL.SECOND_FACTOR_LOCK, [principal.sessionHash])
      ).rows[0];
      if (!row) {
        return { kind: 'gone' };
      }
      if (row.mfa_verified_at !== null) {
        return { kind: 'already' };
      }
      const until = await this.cooldownUntil(c, row.id);
      if (until) {
        await this.event(c, row.id, 'cooldown_refused', row.id, reqId);
        return { kind: 'cooldown', until };
      }

      let spent = false;
      if (code !== undefined) {
        spent = await this.spendTotp(c, row.id, row.totp_secret_enc, row.last_used_step, code, reqId);
      } else if (recoveryCode !== undefined) {
        spent = await this.spendRecoveryCode(c, row.id, recoveryCode, reqId);
      }
      if (!spent) {
        await this.event(c, row.id, 'mfa_failed', row.id, reqId);
        return { kind: 'wrong', until: await this.failureCooldown(c, row.id, reqId) };
      }
      const verified = await c.query(SQL.VERIFY_SESSION, [principal.sessionHash]);
      if (verified.rowCount !== 1) {
        throw new Error('second factor: session not verified');
      }
      return { kind: 'ok', userId: row.id, how: code !== undefined ? 'totp' : 'recovery' };
    });

    switch (outcome.kind) {
      case 'ok':
        log('info', 'auth.second_factor', { reqId, userId: outcome.userId, outcome: 'ok', how: outcome.how });
        return;
      case 'already':
        return;
      case 'gone':
        throw new ProblemException(401, 'unauthorized');
      case 'cooldown':
        log('info', 'auth.second_factor', { reqId, userId: principal.userId, outcome: 'cooldown' });
        throw tooManyAttempts(outcome.until);
      case 'wrong':
        log('info', 'auth.second_factor', { reqId, userId: principal.userId, outcome: outcome.until ? 'cooldown_started' : 'failed' });
        if (outcome.until) {
          throw tooManyAttempts(outcome.until);
        }
        throw new ProblemException(
          400,
          'code_invalid',
          'That code didn’t work. Check that your phone sets its time automatically, then type the newest code.',
        );
    }
  }

  /** True when the TOTP code is right and its time-step was spent (newer than the last one used). */
  private async spendTotp(
    c: pg.PoolClient,
    userId: string,
    sealed: Buffer,
    lastUsedStep: string | null,
    code: string,
    reqId: string,
  ): Promise<boolean> {
    let secret: Buffer;
    try {
      secret = decryptSecret(this.config.keys.totpEnc, sealed);
    } catch {
      // A secret this server can't read (another key, or a placeholder): no code can match it.
      log('error', 'auth.totp_secret_unreadable', { reqId, userId });
      return false;
    }
    const step = matchTotp(secret, code, Date.now(), lastUsedStep === null ? null : Number(lastUsedStep));
    if (step === null) {
      return false;
    }
    const r = await c.query(SQL.SPEND_TOTP_STEP, [userId, step]);
    return r.rowCount === 1;
  }

  private async spendRecoveryCode(c: pg.PoolClient, userId: string, typed: string, reqId: string): Promise<boolean> {
    const h = hmac(this.config.keys.recoveryHmac, normaliseTypedCode(typed));
    const found = (await c.query<{ id: string }>(SQL.FIND_RECOVERY_CODE, [userId, h])).rows[0];
    if (!found) {
      return false;
    }
    const r = await c.query(SQL.SPEND_RECOVERY_CODE, [found.id, userId]);
    if (r.rowCount !== 1) {
      return false;
    }
    await this.event(c, userId, 'recovery_code_used', userId, reqId);
    return true;
  }

  // ---- sign-out ---------------------------------------------------------------------------------------------
  async signOut(sessionId: string | null, reqId: string): Promise<void> {
    if (!sessionId) {
      return;
    }
    const ended = await this.db.tx(async (c) => {
      const gone = await c.query<{ user_id: string }>(SQL.SIGN_OUT_THIS_DEVICE, [sessionHash(sessionId)]);
      for (const row of gone.rows) {
        await this.event(c, row.user_id, 'signout', row.user_id, reqId);
      }
      return gone.rows[0]?.user_id ?? null;
    });
    log('info', 'auth.signout', { reqId, userId: ended ?? undefined, outcome: ended ? 'ended' : 'no_session' });
  }

  async signOutEverywhere(principal: Principal, reqId: string): Promise<void> {
    const n = await this.db.tx(async (c) => {
      const gone = await c.query<{ user_id: string }>(SQL.SIGN_OUT_EVERYWHERE, [principal.sessionHash]);
      if ((gone.rowCount ?? 0) > 0) {
        await this.event(c, principal.userId, 'session_revoked', principal.userId, reqId);
      }
      return gone.rowCount ?? 0;
    });
    log('info', 'auth.signout_everywhere', { reqId, userId: principal.userId, sessions: n });
  }

  // ---- codes ------------------------------------------------------------------------------------------------
  /**
   * Queues a new email code for a user whose app_user row this transaction already holds locked (one lock
   * order, DM 1.1). The old live code of that purpose is consumed. At most 5 sends per hour per account
   * (§3.18): beyond that nothing is sent, and the caller still answers "accepted".
   */
  private async sendCode(
    c: pg.PoolClient,
    userId: string,
    purpose: Exclude<CodePurpose, 'change_email'>,
    kind: Exclude<CodeKind, 'change_email_code' | 'change_email_notice'>,
    reqId: string,
  ): Promise<boolean> {
    if (!(await this.underSendLimit(c, userId, reqId))) {
      return false;
    }
    await c.query(SQL.CONSUME_LIVE_CODE, [userId, purpose]);
    const code = newEmailCode();
    const inserted = await c.query<{ id: string }>(SQL.INSERT_CODE, [userId, purpose, hmac(this.config.keys.codeHmac, code)]);
    await c.query(SQL.QUEUE_CODE_EMAIL, [kind, userId, inserted.rows[0]!.id, JSON.stringify({ code })]);
    await this.event(c, userId, 'code_sent', null, reqId);
    return true;
  }

  private async underSendLimit(c: pg.PoolClient, userId: string, reqId: string): Promise<boolean> {
    const sent = (await c.query<{ n: number }>(SQL.CODES_SENT_LAST_HOUR, [userId])).rows[0]?.n ?? 0;
    if (sent >= CODE_SENDS_PER_HOUR) {
      log('info', 'auth.code_send_limited', { reqId, userId });
      return false;
    }
    return true;
  }

  /** Checks a typed code against the live code of a purpose; a wrong one uses one of its 5 tries (§3.6). */
  private async checkCode(
    c: pg.PoolClient,
    userId: string,
    purpose: CodePurpose,
    typed: string,
    reqId: string,
  ): Promise<{ id: string; newEmail: string | null } | null> {
    const live = (
      await c.query<{ id: string; code_hash: Buffer; new_email: string | null }>(SQL.LOCK_LIVE_CODE, [userId, purpose])
    ).rows[0];
    if (!live) {
      return null;
    }
    if (!sameHash(live.code_hash, hmac(this.config.keys.codeHmac, typed))) {
      await c.query(SQL.COUNT_CODE_ATTEMPT, [live.id]);
      await this.event(c, userId, 'code_failed', null, reqId);
      return null;
    }
    return { id: live.id, newEmail: live.new_email };
  }

  // ---- parent sign-up, invite only (§3.20, §3.21; ADR 0027, ADR 0071, ADR 0072) ------------------------------
  // Three steps. signUp: the invite code and the email are checked together (lfh.check_invite(), yes or no, nothing used
  // up) and a 6-digit code is emailed. verifyEmail: that code comes with the name and the password, and only then does
  // the account have either. redeemInvite: after she signs in, the invite code links the account.
  // The accounts these steps may touch are picked by role (a parent) and status (still waiting), never by "has a
  // password": an unclaimed staff account also waits without one, and has its own way in (§4.23, ADR 0035).

  /**
   * Same answer whether the email is new, waiting or already has an account (§3.15). A waiting one gets a new code, so
   * who stopped halfway can go on; within the send limit (§3.18), and nothing typed earlier is kept (ADR 0072 Decision 3).
   */
  async signUp(inviteCode: string, email: string, reqId: string): Promise<void> {
    const normalised = normaliseTypedCode(inviteCode);
    if (!isCodeOfLength(normalised, INVITE_CODE_LENGTH)) {
      throw new ProblemException(400, 'validation_failed', 'Some answers need checking.', [
        { field: 'inviteCode', code: 'invite_code_format' },
      ]);
    }
    // BUSY (the row stayed locked) is answered "accepted" like the rest: only an email with an account can cause it.
    const outcome = await this.db.txOrBusy(async (c): Promise<'invalid' | 'created' | 'sent' | 'limited' | 'none'> => {
      const check = await c.query<{ ok: boolean }>(SQL.CHECK_INVITE, [hmac(this.config.keys.codeHmac, normalised), email]);
      if (check.rows[0]?.ok !== true) {
        return 'invalid';
      }
      const made = (await c.query<{ id: string }>(SQL.INSERT_PARENT, [email, NAME_NOT_GIVEN])).rows[0];
      if (made) {
        await this.sendCode(c, made.id, 'verify_email', 'verify_email_code', reqId);
        return 'created';
      }
      return this.sendToWaitingParent(c, email, reqId);
    });
    log('info', 'auth.signup', { reqId, outcome: outcome === BUSY ? 'busy' : outcome === 'invalid' ? 'invite_invalid' : outcome });
    if (outcome === 'invalid') {
      throw INVITE_INVALID('inviteCode');
    }
  }

  /** A new code for a parent account that waits for one; nothing for any other account, or none. */
  private async sendToWaitingParent(c: pg.PoolClient, email: string, reqId: string): Promise<'sent' | 'limited' | 'none'> {
    const user = (await c.query<UserRow>(SQL.LOCK_USER_BY_EMAIL, [email])).rows[0];
    if (!isWaitingParent(user)) {
      return 'none';
    }
    return (await this.sendCode(c, user.id, 'verify_email', 'verify_email_code', reqId)) ? 'sent' : 'limited';
  }

  /**
   * The caller always answers "accepted" (§3.15): also over the send limit, and when the account row stayed
   * locked (BUSY), which only an email with an account can cause. Nothing is sent then, and nothing retried.
   */
  async resendVerification(email: string, reqId: string): Promise<void> {
    const outcome = await this.db.txOrBusy((c) => this.sendToWaitingParent(c, email, reqId));
    // The outcome alone, with no email and no user ID (§10.8).
    log('info', 'auth.resend_verification', { reqId, outcome: outcome === BUSY ? 'busy' : outcome });
  }

  /**
   * The emailed code with the name and the password, saved together or not at all (ADR 0072 Decisions 1, 2). The password
   * is checked first, so a refused one uses up neither the code nor a try; it is hashed before the account is looked up,
   * so the slow step is the same for every email. One answer for every refusal (§3.15): a wrong or expired code, no
   * account, an account that doesn't wait, a staff account, a locked row (BUSY, ADR 0067 Decision 4). Only the right code
   * learns of a cool-down, during which no password is saved; it keeps its tries and works after it.
   */
  async verifyEmail(email: string, code: string, displayName: string, password: string, reqId: string): Promise<void> {
    const problem = passwordProblem(password);
    if (problem) {
      throw passwordRejected('password', problem);
    }
    const hash = await hashPassword(password);
    type Outcome = { kind: 'invalid' } | { kind: 'cooldown'; until: Date } | { kind: 'ok'; userId: string };
    const result = await this.db.txOrBusy<Outcome>(async (c) => {
      const user = (await c.query<UserRow>(SQL.LOCK_USER_BY_EMAIL, [email])).rows[0];
      if (!isWaitingParent(user)) {
        return { kind: 'invalid' };
      }
      const ok = await this.checkCode(c, user.id, 'verify_email', code, reqId);
      if (!ok) {
        return { kind: 'invalid' };
      }
      const until = await this.cooldownUntil(c, user.id);
      if (until) {
        await this.event(c, user.id, 'cooldown_refused', null, reqId);
        return { kind: 'cooldown', until };
      }
      const saved = await c.query<{ ok: boolean }>(SQL.FINISH_PARENT_SIGN_UP, [ok.id, hash, displayName]);
      if (saved.rows[0]?.ok !== true) {
        throw new Error('verify: account not activated');
      }
      await this.event(c, user.id, 'email_verified', null, reqId);
      await this.event(c, user.id, 'password_set', null, reqId);
      return { kind: 'ok', userId: user.id };
    });
    const outcome = result === BUSY ? { kind: 'invalid' as const } : result;
    log('info', 'auth.verify_email', {
      reqId,
      userId: outcome.kind === 'ok' ? outcome.userId : undefined,
      outcome: result === BUSY ? 'busy' : outcome.kind === 'invalid' ? 'failed' : outcome.kind,
    });
    if (outcome.kind === 'cooldown') {
      throw tooManyAttempts(outcome.until);
    }
    if (outcome.kind === 'invalid') {
      throw CODE_INVALID();
    }
  }

  // ---- forgot and reset password (§3.15, §3.16) --------------------------------------------------------------
  /**
   * One request, two outcomes behind one answer (§3.15, ADR 0035 Decision 2):
   *   - an active account gets a reset code, as before;
   *   - a staff account nobody has claimed yet (waiting for its first password, none set) gets its first
   *     `set_password` code. This is the only way to ask for it (§4.23). The database refuses that code for
   *     any other account (migration 0009), so this check is not the only one (§15.1);
   *   - anything else gets nothing: no account, a parent who has not verified, a disabled or erased account.
   * The caller always answers "accepted": also over the send limit (§3.18, inside sendCode) and when the
   * account row stayed locked (BUSY), which only an email with an account can cause. Nothing is retried.
   */
  async forgotPassword(email: string, reqId: string): Promise<void> {
    const outcome = await this.db.txOrBusy(async (c): Promise<'reset' | 'first' | 'limited' | 'none'> => {
      const user = (await c.query<UserRow>(SQL.LOCK_USER_BY_EMAIL, [email])).rows[0];
      if (!user) {
        return 'none';
      }
      if (user.status === 'active') {
        return (await this.sendCode(c, user.id, 'reset_password', 'reset_password_code', reqId)) ? 'reset' : 'limited';
      }
      if (user.status === 'pending_verification' && user.role !== 'parent' && user.password_hash === null) {
        return (await this.sendCode(c, user.id, 'set_password', 'set_password_code', reqId)) ? 'first' : 'limited';
      }
      return 'none';
    });
    // No email and no user ID here: the outcome alone, for the operator (§10.8).
    log('info', 'auth.forgot_password', { reqId, outcome: outcome === BUSY ? 'busy' : outcome });
  }

  /**
   * Sets a new password with the emailed code. The emailed code is checked before the cool-down is read, so only
   * someone who has the right one learns of a cool-down; a wrong one gets the answer of an email with no account
   * (§3.15, ADR 0067). During a cool-down no authenticator or recovery code is checked and nothing is changed: the
   * code keeps its tries. A locked account row (BUSY) answers "code invalid" too, with nothing written.
   */
  async resetPassword(
    email: string,
    code: string,
    newPassword: string,
    totpCode: string | undefined,
    recoveryCode: string | undefined,
    reqId: string,
  ): Promise<void> {
    const problem = passwordProblem(newPassword);
    if (problem) {
      throw passwordRejected('newPassword', problem);
    }
    if (totpCode !== undefined && recoveryCode !== undefined) {
      throw new ProblemException(400, 'validation_failed', 'Type one code.', [{ field: 'totpCode', code: 'one_of_code_or_recovery_code' }]);
    }
    const hash = await hashPassword(newPassword);
    type Outcome =
      | { kind: 'invalid' }
      | { kind: 'cooldown'; until: Date | null }
      | { kind: 'second_factor_required' }
      | { kind: 'wrong_second_factor'; until: Date | null }
      | { kind: 'ok'; userId: string };

    const result = await this.db.txOrBusy<Outcome | { kind: 'first'; userId: string }>(async (c) => {
      const any = (await c.query<UserRow>(SQL.LOCK_USER_BY_EMAIL, [email])).rows[0];
      if (any && any.status === 'pending_verification' && any.role !== 'parent' && any.password_hash === null) {
        // A staff account nobody has claimed: the code from "Forgot password" is a set_password code (ADR 0035).
        return this.setFirstPassword(c, any.id, code, hash, reqId);
      }
      const user = any?.status === 'active' ? { id: any.id, role: any.role } : undefined;
      if (!user) {
        return { kind: 'invalid' };
      }
      const ok = await this.checkCode(c, user.id, 'reset_password', code, reqId);
      if (!ok) {
        return { kind: 'invalid' };
      }
      const until = await this.cooldownUntil(c, user.id);
      if (until) {
        await this.event(c, user.id, 'cooldown_refused', null, reqId);
        return { kind: 'cooldown', until };
      }
      if (user.role !== 'parent') {
        // Staff reset also needs the second factor (§3.16), under the same cool-down (ADR 0015).
        if (totpCode === undefined && recoveryCode === undefined) {
          return { kind: 'second_factor_required' };
        }
        let spent = false;
        if (totpCode !== undefined) {
          const m = (
            await c.query<{ totp_secret_enc: Buffer; last_used_step: string | null }>(SQL.STAFF_TOTP, [user.id])
          ).rows[0];
          spent = m ? await this.spendTotp(c, user.id, m.totp_secret_enc, m.last_used_step, totpCode, reqId) : false;
        } else if (recoveryCode !== undefined) {
          spent = await this.spendRecoveryCode(c, user.id, recoveryCode, reqId);
        }
        if (!spent) {
          await c.query(SQL.COUNT_CODE_ATTEMPT, [ok.id]);
          await this.event(c, user.id, 'mfa_failed', null, reqId);
          return { kind: 'wrong_second_factor', until: await this.failureCooldown(c, user.id, reqId) };
        }
      }
      const changed = await c.query(SQL.SET_PASSWORD_BY_RESET_CODE, [ok.id, hash]);
      if (changed.rowCount !== 1) {
        throw new Error('reset: password not changed');
      }
      // The trigger kill_sessions_on_change has now ended every session of this user (§3.11).
      await c.query(SQL.MARK_CODE_USED, [ok.id]);
      await this.event(c, user.id, 'password_reset', null, reqId);
      return { kind: 'ok', userId: user.id };
    });
    const outcome = result === BUSY ? { kind: 'invalid' as const } : result;

    switch (outcome.kind) {
      case 'ok':
        log('info', 'auth.reset_password', { reqId, userId: outcome.userId, outcome: 'ok' });
        return;
      case 'first':
        log('info', 'auth.set_password', { reqId, userId: outcome.userId, outcome: 'ok' });
        return;
      case 'invalid':
        throw CODE_INVALID();
      case 'cooldown':
        throw tooManyAttempts(outcome.until);
      case 'second_factor_required':
        throw new ProblemException(
          400,
          'second_factor_required',
          'Clinic staff also type the code from their authenticator app, or a recovery code.',
        );
      case 'wrong_second_factor':
        if (outcome.until) {
          throw tooManyAttempts(outcome.until);
        }
        throw new ProblemException(400, 'second_factor_invalid', 'That authenticator or recovery code didn’t work.');
    }
  }

  /**
   * The first password of an unclaimed staff account, from its set_password code (ADR 0035, ADR 0044 Decision 1;
   * DM 1.1 F8). The caller holds the app_user row locked. One statement sets the password, email_verified_at and
   * status = 'active'; no session is made (the person signs in next, so every staff session starts with a
   * password sign-in, ADR 0044). A wrong code uses one of its 5 tries (§3.6). The code is checked before the
   * cool-down, like a reset (ADR 0067 Decision 3).
   */
  private async setFirstPassword(
    c: pg.PoolClient,
    userId: string,
    code: string,
    hash: string,
    reqId: string,
  ): Promise<{ kind: 'invalid' } | { kind: 'cooldown'; until: Date | null } | { kind: 'first'; userId: string }> {
    const ok = await this.checkCode(c, userId, 'set_password', code, reqId);
    if (!ok) {
      return { kind: 'invalid' };
    }
    const until = await this.cooldownUntil(c, userId);
    if (until) {
      await this.event(c, userId, 'cooldown_refused', null, reqId);
      return { kind: 'cooldown', until };
    }
    const changed = await c.query(SQL.SET_FIRST_PASSWORD, [ok.id, hash]);
    if (changed.rowCount !== 1) {
      throw new Error('set password: not set');
    }
    await c.query(SQL.MARK_CODE_USED, [ok.id]);
    await this.event(c, userId, 'password_set', null, reqId);
    return { kind: 'first', userId };
  }

  // ---- first authenticator set-up (§3.13; ADR 0044; DM 1.1 "TOTP enrolment") -------------------------------
  /**
   * A new secret for the QR code and the setup key. Nothing is stored: the page keeps the sealed copy in memory
   * and sends it back with the first code (ADR 0044 Decision 1, Q4). Refused during a cool-down; the cool-down
   * is only read here, no row is written (no password or code was checked).
   */
  async startAuthenticator(principal: Principal): Promise<AuthenticatorStart> {
    if (principal.role === 'parent') {
      throw new ProblemException(403, 'forbidden');
    }
    if (principal.stage !== 'enrol') {
      throw ALREADY_SET_UP();
    }
    const until = (await this.db.query<{ until: Date | null }>(SQL.COOLDOWN_UNTIL, [principal.userId])).rows[0]?.until;
    if (until) {
      throw tooManyAttempts(until);
    }
    const secret = newTotpSecret();
    return {
      setupKey: base32(secret),
      otpauthUri: otpauthUri(secret),
      sealedKey: sealSetupKey(this.config.keys.totpEnc, principal.sessionHash, secret, Date.now()),
    };
  }

  /**
   * Finishes the set-up: the first code from the new secret, and the current password unless this session was
   * started less than 5 minutes ago (decided by the database from user_session.created_at, ADR 0044 Decision 2).
   * In one transaction: enrol, verify this session, make the first 10 recovery codes. Returns the codes, shown once.
   */
  async finishAuthenticator(
    principal: Principal,
    code: string,
    sealedKey: string,
    currentPassword: string | undefined,
    reqId: string,
  ): Promise<string[]> {
    if (principal.role === 'parent') {
      throw new ProblemException(403, 'forbidden');
    }
    const secret = openSetupKey(this.config.keys.totpEnc, principal.sessionHash, sealedKey, Date.now());
    if (!secret) {
      throw new ProblemException(400, 'setup_expired', 'This set-up has expired. Please start again.');
    }
    type Outcome =
      | { kind: 'gone' }
      | { kind: 'already' }
      | { kind: 'cooldown' | 'wrong_password'; until: Date | null }
      | { kind: 'password_required' }
      | { kind: 'bad_code' }
      | { kind: 'ok'; userId: string; codes: string[]; rechecked: boolean };

    const outcome = await this.db.tx<Outcome>(async (c) => {
      const row = (
        await c.query<{ id: string; password_hash: string | null; fresh: boolean; enrolled: boolean }>(SQL.ENROL_LOCK, [
          principal.sessionHash,
        ])
      ).rows[0];
      if (!row) {
        return { kind: 'gone' };
      }
      if (row.enrolled) {
        return { kind: 'already' };
      }
      const until = await this.cooldownUntil(c, row.id);
      if (until) {
        await this.event(c, row.id, 'cooldown_refused', row.id, reqId);
        return { kind: 'cooldown', until };
      }
      let rechecked = false;
      if (!row.fresh) {
        if (currentPassword === undefined) {
          return { kind: 'password_required' };
        }
        if (!(await verifyPassword(row.password_hash, currentPassword))) {
          await this.event(c, row.id, 'recheck_failed', row.id, reqId);
          return { kind: 'wrong_password', until: await this.failureCooldown(c, row.id, reqId) };
        }
        rechecked = true;
      }
      // The first code from the new secret. A wrong one is not counted (whoever enrols holds the new secret).
      const step = matchTotp(secret, code, Date.now(), null);
      if (step === null) {
        return { kind: 'bad_code' };
      }
      const inserted = await c.query(SQL.ENROL_INSERT, [
        principal.sessionHash,
        encryptSecret(this.config.keys.totpEnc, secret),
        rechecked,
      ]);
      if (inserted.rowCount !== 1) {
        return { kind: 'already' };
      }
      // The code just used can't be used again to sign in (time-step rule, DM 1.1).
      await c.query(SQL.SPEND_TOTP_STEP, [row.id, step]);
      const verified = await c.query(SQL.ENROL_VERIFY, [principal.sessionHash]);
      if (verified.rowCount !== 1) {
        throw new Error('enrol: session not verified');
      }
      await this.event(c, row.id, 'mfa_enrolled', row.id, reqId);
      const codes = await this.makeRecoveryCodes(c, principal.sessionHash, reqId);
      return { kind: 'ok', userId: row.id, codes, rechecked };
    });

    switch (outcome.kind) {
      case 'ok':
        log('info', 'auth.enrol', { reqId, userId: outcome.userId, outcome: 'ok', password: outcome.rechecked });
        return outcome.codes;
      case 'gone':
        throw UNAUTHORIZED();
      case 'already':
        throw ALREADY_SET_UP();
      case 'cooldown':
        log('info', 'auth.enrol', { reqId, userId: principal.userId, outcome: 'cooldown' });
        throw tooManyAttempts(outcome.until);
      case 'password_required':
        throw PASSWORD_REQUIRED();
      case 'wrong_password':
        log('info', 'auth.enrol', { reqId, userId: principal.userId, outcome: outcome.until ? 'cooldown_started' : 'password_wrong' });
        throw outcome.until ? tooManyAttempts(outcome.until) : PASSWORD_WRONG();
      case 'bad_code':
        log('info', 'auth.enrol', { reqId, userId: principal.userId, outcome: 'code_wrong' });
        throw new ProblemException(
          400,
          'second_factor_invalid',
          'That code didn’t work. Check that your phone sets its time automatically, then type the newest code.',
          [{ field: 'code', code: 'second_factor_invalid' }],
        );
    }
  }

  /**
   * DM 1.1 "New recovery codes" steps 2 and 3 in the caller's transaction (the account row is locked). The old
   * set, if any, is deleted and its notice queued by the same statement (ADR 0045). Returns the codes as shown.
   */
  private async makeRecoveryCodes(c: pg.PoolClient, hash: Buffer, reqId: string): Promise<string[]> {
    const codes = Array.from({ length: RECOVERY_SET_SIZE }, () => newAlphabetCode(RECOVERY_CODE_LENGTH));
    await c.query(SQL.DELETE_RECOVERY_CODES, [hash, reqId]);
    const inserted = await c.query(SQL.INSERT_RECOVERY_CODES, [
      hash,
      codes.map((code) => hmac(this.config.keys.recoveryHmac, code)),
    ]);
    if (inserted.rowCount !== RECOVERY_SET_SIZE) {
      throw new Error('recovery codes: set not stored'); // rolls back, the old set and its notice with it
    }
    return codes.map(showRecoveryCode);
  }

  /** A new set of recovery codes; the old set stops working (§3.13, ADR 0044 Decision 3, ADR 0045). */
  async newRecoveryCodes(principal: Principal, currentPassword: string | undefined, reqId: string): Promise<string[]> {
    if (currentPassword === undefined) {
      throw PASSWORD_REQUIRED();
    }
    const outcome = await this.db.tx(async (c) => {
      const check = await this.recheck(c, principal, currentPassword, reqId);
      if (check.kind !== 'ok') {
        return check;
      }
      return { kind: 'ok' as const, codes: await this.makeRecoveryCodes(c, principal.sessionHash, reqId) };
    });
    switch (outcome.kind) {
      case 'ok':
        log('info', 'auth.recovery_codes', { reqId, userId: principal.userId, outcome: 'replaced' });
        return outcome.codes;
      case 'gone':
        throw UNAUTHORIZED();
      case 'cooldown':
        throw tooManyAttempts(outcome.until);
      case 'wrong':
        log('info', 'auth.recovery_codes', { reqId, userId: principal.userId, outcome: outcome.until ? 'cooldown_started' : 'password_wrong' });
        throw outcome.until ? tooManyAttempts(outcome.until) : PASSWORD_WRONG();
    }
  }

  /** How many recovery codes are left, and the size of the set (ADR 0045 Decision 2). Numbers only. */
  async recoveryCodeCount(principal: Principal): Promise<{ unused: number; setSize: number }> {
    const row = (
      await this.db.query<{ unused: number; set_size: number }>(SQL.COUNT_RECOVERY_CODES, [principal.sessionHash])
    ).rows[0];
    if (!row) {
      throw UNAUTHORIZED();
    }
    return { unused: row.unused, setSize: row.set_size };
  }

  // ---- change of email (§3.17) ------------------------------------------------------------------------------
  /**
   * Re-check of the current password under the cool-down rule (DM 1.1): lock through the session hash, read
   * the cool-down, then verify. A wrong password is logged recheck_failed and counts.
   */
  private async recheck(
    c: pg.PoolClient,
    principal: Principal,
    password: string,
    reqId: string,
  ): Promise<{ kind: 'ok'; email: string } | { kind: 'gone' } | { kind: 'cooldown' | 'wrong'; until: Date | null }> {
    const user = (
      await c.query<{ id: string; email: string; password_hash: string | null }>(SQL.RECHECK_LOCK, [principal.sessionHash])
    ).rows[0];
    if (!user) {
      return { kind: 'gone' };
    }
    const until = await this.cooldownUntil(c, user.id);
    if (until) {
      await this.event(c, user.id, 'cooldown_refused', user.id, reqId);
      return { kind: 'cooldown', until };
    }
    if (!(await verifyPassword(user.password_hash, password))) {
      await this.event(c, user.id, 'recheck_failed', user.id, reqId);
      return { kind: 'wrong', until: await this.failureCooldown(c, user.id, reqId) };
    }
    return { kind: 'ok', email: user.email };
  }

  /**
   * The password re-check before a parent changes their own phone (ADR 0055 Decision 2; SKILL.md §3.17, §3.18, §3.19):
   * on lfh_auth, through the session hash, under the cool-down rule. A wrong password is `recheck_failed` and counts. A
   * right one writes `phone_recheck_passed` with this request's ID, which `lfh.change_own_phone()` on lfh_app requires
   * in the same request. Committed before the change, so a wrong password counts even though nothing changes.
   */
  async recheckForPhoneChange(principal: Principal, currentPassword: string, reqId: string): Promise<void> {
    const outcome = await this.db.tx(async (c) => {
      const check = await this.recheck(c, principal, currentPassword, reqId);
      if (check.kind === 'ok') {
        await this.event(c, principal.userId, 'phone_recheck_passed', principal.userId, reqId);
      }
      return check;
    });
    switch (outcome.kind) {
      case 'ok':
        return;
      case 'gone':
        throw UNAUTHORIZED();
      case 'cooldown':
        throw tooManyAttempts(outcome.until);
      case 'wrong':
        log('info', 'auth.phone_recheck', { reqId, userId: principal.userId, outcome: outcome.until ? 'cooldown_started' : 'password_wrong' });
        throw outcome.until ? tooManyAttempts(outcome.until) : PASSWORD_WRONG();
    }
  }

  async requestEmailChange(principal: Principal, currentPassword: string, newEmail: string, reqId: string): Promise<void> {
    const outcome = await this.db.tx(async (c) => {
      const check = await this.recheck(c, principal, currentPassword, reqId);
      if (check.kind !== 'ok') {
        return check;
      }
      const inUse = (await c.query(SQL.EMAIL_IN_USE, [newEmail])).rowCount ?? 0;
      // Same answer when the address is taken or the send limit is reached. The time can still differ (see auth.controller.ts).
      if (newEmail === check.email || inUse > 0 || !(await this.underSendLimit(c, principal.userId, reqId))) {
        return { kind: 'ok' as const, email: check.email };
      }
      await c.query(SQL.CONSUME_LIVE_CODE, [principal.userId, 'change_email']);
      const code = newEmailCode();
      const inserted = await c.query<{ id: string }>(SQL.INSERT_CHANGE_EMAIL_CODE, [
        principal.sessionHash,
        hmac(this.config.keys.codeHmac, code),
        newEmail,
      ]);
      const codeId = inserted.rows[0]?.id;
      if (!codeId) {
        throw new Error('change email: code not stored');
      }
      // The worker can't read auth_code.new_email, so the new address travels in the payload (DM 3.7, F6).
      await c.query(SQL.QUEUE_CODE_EMAIL, ['change_email_code', principal.userId, codeId, JSON.stringify({ code, to: newEmail })]);
      await this.event(c, principal.userId, 'code_sent', principal.userId, reqId);
      return { kind: 'ok' as const, email: check.email };
    });
    switch (outcome.kind) {
      case 'ok':
        return;
      case 'gone':
        throw new ProblemException(401, 'unauthorized');
      case 'cooldown':
        throw tooManyAttempts(outcome.until);
      case 'wrong':
        if (outcome.until) {
          throw tooManyAttempts(outcome.until);
        }
        throw new ProblemException(400, 'password_wrong', 'That isn’t your current password.');
    }
  }

  async confirmEmailChange(principal: Principal, code: string, reqId: string): Promise<void> {
    const outcome = await this.db.tx(async (c) => {
      const user = (await c.query<{ id: string; email: string }>(SQL.RECHECK_LOCK, [principal.sessionHash])).rows[0];
      if (!user) {
        return 'gone' as const;
      }
      const ok = await this.checkCode(c, user.id, 'change_email', code, reqId);
      if (!ok) {
        return 'invalid' as const;
      }
      await c.query('SAVEPOINT change_email');
      try {
        const changed = await c.query(SQL.CONFIRM_EMAIL_CHANGE, [principal.sessionHash, ok.id]);
        if (changed.rowCount !== 1) {
          throw new Error('change email: not changed');
        }
      } catch (error) {
        if (sqlState(error) === '23505') {
          await c.query('ROLLBACK TO SAVEPOINT change_email');
          return 'unavailable' as const;
        }
        throw error;
      }
      await c.query(SQL.MARK_CODE_USED, [ok.id]);
      // The notice goes to the old address, which can't be read back after the change (§3.17, DM 3.7).
      await c.query(SQL.QUEUE_CODE_EMAIL, ['change_email_notice', user.id, ok.id, JSON.stringify({ to: user.email })]);
      await this.event(c, user.id, 'email_changed', user.id, reqId);
      return 'ok' as const;
    });
    if (outcome === 'gone') {
      throw new ProblemException(401, 'unauthorized');
    }
    if (outcome === 'invalid') {
      throw CODE_INVALID();
    }
    if (outcome === 'unavailable') {
      throw new ProblemException(409, 'email_unavailable', 'That email can’t be used. Please choose another.');
    }
  }

  // ---- invite (lfh_app, lfh.consume_invite(); §3.20, §3.21) -------------------------------------------------
  async redeemInvite(principal: Principal, inviteCode: string, reqId: string): Promise<void> {
    const normalised = normaliseTypedCode(inviteCode);
    if (!isCodeOfLength(normalised, INVITE_CODE_LENGTH)) {
      throw INVITE_INVALID();
    }
    const result = await this.appDb.asActor({ userId: principal.userId, role: 'parent' }, reqId, async (c) => {
      const r = await c.query<{ result: string }>('SELECT lfh.consume_invite($1) AS result', [
        hmac(this.config.keys.codeHmac, normalised),
      ]);
      return r.rows[0]?.result ?? 'invalid';
    });
    log('info', 'auth.invite', { reqId, userId: principal.userId, outcome: result });
    switch (result) {
      case 'linked':
        return;
      case 'locked':
        throw new ProblemException(429, 'invite_locked', 'Too many wrong invite codes. Please contact the clinic.');
      case 'needs_staff':
        throw new ProblemException(409, 'invite_needs_staff', 'The clinic needs to link this for you. Please contact the clinic.');
      default:
        throw INVITE_INVALID();
    }
  }
}
