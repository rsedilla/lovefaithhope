import { EMAIL_CODE_MINUTES } from '../auth/limits.js';
import { log } from '../common/logger.js';
import { type Queryable, sqlState } from '../db/pool.js';
import { MailSendError, type Mailer, type OutgoingMail } from '../mail/mailer.js';
import { onMailAllowlist } from '../mail/staging-allowlist.js';
import {
  CODE_EMAIL_KINDS,
  type CodeEmailKind,
  codeEmail,
  emailChangedNotice,
  isCodeEmailKind,
  isNoticeKind,
  recoveryCodesNotice,
} from './code-emails.js';
import * as SQL from './outbox.sql.js';

// The outbox worker for code emails (ADR 0038; SKILL.md §8.5, §8.6, §8.8, §8.24; DM 3.7).
//
// One pass (`runOnce`): claim due rows in one committed statement, then, for each row and outside any
// transaction (§8.5), decide and send:
//   1. its time ran out, or a newer row of the same kind for the same recipient replaced its code
//                                          -> nothing sent; `cancelled` if never tried, else `failed` (Decision 4);
//   2. the account no longer fits the code -> nothing sent; `cancelled` (Decision 3);
//   Both are checked at the claim and again just before the send, with the account.
//   2b. a staging recipient list is set and the address is not on it
//                                          -> nothing sent; `cancelled` (ADR 0043 Decision 2, §2.13);
//   3. sent                                -> `sent`;
//   4. SMTP 5xx                            -> `failed` at once (Decision 5, §8.6);
//   5. SMTP 4xx, no connection, a timeout  -> `pending` again on the §8.6 schedule, while a try still fits
//                                             inside the row's time; otherwise `failed` (Decisions 4 and 5).
// Every ending clears `payload` (§8.8). A sending-limit refusal is just its reply class (Decision 6).
//
// Delivery is at-least-once (DM 3.7): a stop between the mail server's "accepted" and `sent` being recorded
// sends once more after the 10-minute lock runs out. Never the other way: a row is not `sent` unless the mail
// server accepted it.
//
// Logs hold the outbox row ID, the kind and short codes only: never an address, a code or the mail server's
// reply text (§10.8, permission case 14).

/** How long a row of each sort is worked on, in minutes from when it was queued. */
export const CODE_MINUTES = EMAIL_CODE_MINUTES;
/** §8.6: "then hourly up to 24 hours". Only the two notices (no code) get the whole schedule (DM 3.7, ADR 0045). */
export const NOTICE_MINUTES = 24 * 60;

/** Rows claimed per statement. Small on purpose: 10 slow sends still end well inside the 10-minute lock. */
export const BATCH = 10;
/** Batches per pass, so one pass ends even when rows keep arriving. */
const MAX_BATCHES = 5;

/** §8.6 backoff: 1, 5, 15, 60 minutes, then hourly. `attempts` = tries made so far (at least 1). */
export function retryDelaySeconds(attempts: number): number {
  const minutes = [1, 5, 15, 60];
  return (minutes[Math.max(attempts, 1) - 1] ?? 60) * 60;
}

/**
 * Does the account still fit the email (ADR 0038 Decision 3; DM 3.7)? From `role` and `status` alone, the
 * only account columns the worker reads besides the address (DM 4.6).
 *   - `set_password_code`: a staff account still waiting for its first password. Setting that password makes
 *     the account `active` in the same statement (DM 1.1), and the undo step makes it `disabled` (ADR 0034),
 *     so "staff and still pending_verification" is "still unclaimed".
 *   - `reset_password_code`, `change_email_code`: only an `active` account can use them.
 *   - `verify_email_code`: only an account still waiting to be verified can use it.
 *   - `change_email_notice`: no code. It tells the old address about a change that already happened, so it
 *     goes out unless the account was erased.
 *   - `recovery_codes_notice` (ADR 0045): no code. A notice about a security change should reach her even if the
 *     office disabled the account or reset her second factor meanwhile: anything but erased.
 */
export function accountFits(kind: CodeEmailKind, role: string, status: string): boolean {
  switch (kind) {
    case 'set_password_code':
      return status === 'pending_verification' && role !== 'parent';
    case 'verify_email_code':
      return status === 'pending_verification';
    case 'reset_password_code':
    case 'change_email_code':
      return status === 'active';
    case 'change_email_notice':
    case 'recovery_codes_notice':
      return status !== 'erased';
  }
}

export type SendFailure = { readonly permanent: boolean; readonly code: string };

/**
 * A send error reduced to its class and a short code for `last_error_code` (DM 1.9: `smtp_550`). By SMTP reply
 * class only (ADR 0038 Decisions 5 and 6): 5xx is permanent; 4xx, no reply at all (no connection, a timeout)
 * and anything unexpected are temporary. The reply text is never kept (it can quote the address).
 */
export function classify(error: unknown): SendFailure {
  if (error instanceof MailSendError) {
    if (error.responseCode !== undefined && error.responseCode >= 400 && error.responseCode <= 599) {
      return { permanent: error.responseCode >= 500, code: `smtp_${error.responseCode}` };
    }
    return { permanent: false, code: `smtp_${error.code.toLowerCase()}` };
  }
  return { permanent: false, code: 'send_error' };
}

export interface OutboxCounts {
  readonly sent: number;
  readonly failed: number;
  readonly retries: number;
  readonly cancelled: number;
}

export interface OutboxStats extends OutboxCounts {
  /** Rows of our kinds still `pending` or `sending`, and the age of the oldest (§8.7). */
  readonly unsent: number;
  readonly oldestUnsentSeconds: number;
}

interface ClaimedRow {
  id: string;
  kind: string;
  attempts: number;
  recipient_user_id: string | null;
  payload: unknown;
  created_at: Date;
  expired: boolean;
  superseded: boolean;
}

const SIX_DIGITS = /^\d{6}$/;
// One plain address, no display name, no control characters: the payload address goes into a mail header.
const ADDRESS = /^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/;

function payloadField(payload: unknown, field: 'code' | 'to'): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const value = (payload as Record<string, unknown>)[field];
  return typeof value === 'string' ? value : null;
}

export class OutboxWorker {
  private counts = { sent: 0, failed: 0, retries: 0, cancelled: 0 };

  constructor(
    private readonly db: Queryable,
    private readonly mailer: Mailer,
    /** Reply-To on every email: the clinic inbox (§8.14). */
    private readonly replyTo: string,
    /**
     * STAGING_MAIL_ALLOWLIST (config.ts; ADR 0043 Decision 2): when set, only these addresses (lower-cased) are
     * handed to the mail server. Null: no list applies.
     */
    private readonly allowlist: readonly string[] | null = null,
  ) {}

  /** Totals since this worker was made (§8.7: sent, failed, retries). */
  totals(): OutboxCounts {
    return { ...this.counts };
  }

  /** The totals plus what still waits in the outbox (§8.7: oldest unsent row). */
  async stats(): Promise<OutboxStats> {
    const r = await this.db.query<{ unsent: number; oldest_seconds: number }>(SQL.UNSENT, [CODE_EMAIL_KINDS]);
    const row = r.rows[0];
    return { ...this.counts, unsent: row?.unsent ?? 0, oldestUnsentSeconds: row?.oldest_seconds ?? 0 };
  }

  /** One pass over the due rows. Returns what this pass did. */
  async runOnce(): Promise<OutboxCounts> {
    const before = { ...this.counts };
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const claimed = await this.db.query<ClaimedRow>(SQL.CLAIM_DUE, [CODE_EMAIL_KINDS, BATCH, CODE_MINUTES, NOTICE_MINUTES]);
      for (const row of claimed.rows) {
        await this.handle(row);
      }
      if (claimed.rows.length < BATCH) {
        break;
      }
    }
    return {
      sent: this.counts.sent - before.sent,
      failed: this.counts.failed - before.failed,
      retries: this.counts.retries - before.retries,
      cancelled: this.counts.cancelled - before.cancelled,
    };
  }

  private async handle(row: ClaimedRow): Promise<void> {
    try {
      await this.decideAndSend(row);
    } catch (error) {
      // A database error while closing the row. The row stays `sending` and is reclaimed after 10 minutes.
      log('error', 'outbox.row_error', {
        notificationId: row.id,
        kind: row.kind,
        sqlState: sqlState(error) ?? 'none',
        errorName: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  private async decideAndSend(row: ClaimedRow): Promise<void> {
    const kind = row.kind;
    if (!isCodeEmailKind(kind) || row.recipient_user_id === null) {
      // The claim statement only returns our kinds, and they always have a user (table CHECK). Never sent.
      await this.end(row, 'failed', true, 'bad_row', 'bad_row');
      return;
    }
    if (row.expired || row.superseded) {
      await this.endUnusable(row, row.expired ? 'expired' : 'superseded');
      return;
    }
    // Just before the send: the account, and the same two checks again as things are now.
    const now = (
      await this.db.query<{ email: string; role: string; status: string; expired: boolean; superseded: boolean }>(
        SQL.BEFORE_SEND,
        [row.id, CODE_MINUTES, NOTICE_MINUTES],
      )
    ).rows[0];
    if (now && (now.expired || now.superseded)) {
      await this.endUnusable(row, now.expired ? 'expired' : 'superseded');
      return;
    }
    const account = now;
    if (!account || !accountFits(kind, account.role, account.status)) {
      await this.end(row, 'cancelled', true, null, 'account_changed');
      return;
    }
    const mail = this.render(kind, account.email, row.payload, row.created_at);
    if (mail === null) {
      await this.end(row, 'failed', true, 'bad_row', 'bad_row');
      return;
    }
    // Staging: an address not on the recipient list never reaches the mail server (ADR 0043 Decision 2). The
    // address the email would go to, the account's or `payload.to`, is what is checked.
    if (!onMailAllowlist(this.allowlist, mail.to)) {
      await this.end(row, 'cancelled', true, null, 'not_on_staging_list');
      return;
    }

    try {
      await this.mailer.send(mail);
    } catch (error) {
      await this.afterFailure(row, kind, classify(error));
      return;
    }
    await this.db.query(SQL.MARK_SENT, [row.id, row.attempts]);
    this.counts.sent += 1;
    log('info', 'outbox.sent', { notificationId: row.id, kind, attempts: row.attempts });
  }

  /** The address (DM 3.7: the account email, or `payload.to` for the two change-of-email kinds) and the text. */
  private render(kind: CodeEmailKind, accountEmail: string, payload: unknown, createdAt: Date): OutgoingMail | null {
    if (kind === 'recovery_codes_notice') {
      // The address is the account email, read just now; the row holds nothing (DM 3.7). A payload: bad_row.
      return payload === null && ADDRESS.test(accountEmail) ? recoveryCodesNotice(accountEmail, createdAt, this.replyTo) : null;
    }
    if (kind === 'change_email_notice') {
      const to = payloadField(payload, 'to');
      return to !== null && ADDRESS.test(to) ? emailChangedNotice(to, this.replyTo) : null;
    }
    const code = payloadField(payload, 'code');
    if (code === null || !SIX_DIGITS.test(code)) {
      return null;
    }
    const to = kind === 'change_email_code' ? payloadField(payload, 'to') : accountEmail;
    return to !== null && ADDRESS.test(to) ? codeEmail(kind, to, code, this.replyTo) : null;
  }

  /**
   * A row whose code can no longer be used: nothing is sent. `attempts` counts this claim, so 1 means no try
   * was ever made: `cancelled`. A row that was tried before ends `failed` (ADR 0038 Decision 4).
   */
  private async endUnusable(row: ClaimedRow, reason: 'expired' | 'superseded'): Promise<void> {
    await this.end(row, row.attempts <= 1 ? 'cancelled' : 'failed', true, null, reason);
  }

  private async afterFailure(row: ClaimedRow, kind: CodeEmailKind, failure: SendFailure): Promise<void> {
    if (failure.permanent) {
      await this.end(row, 'failed', false, failure.code, 'permanent');
      return;
    }
    const minutes = isNoticeKind(kind) ? NOTICE_MINUTES : CODE_MINUTES;
    const r = await this.db.query<{ status: string }>(SQL.RETRY_OR_FAIL, [
      row.id,
      row.attempts,
      retryDelaySeconds(row.attempts),
      minutes,
      failure.code,
    ]);
    const status = r.rows[0]?.status;
    if (status === 'pending') {
      this.counts.retries += 1;
      log('warn', 'outbox.retry', { notificationId: row.id, kind, attempts: row.attempts, errorCode: failure.code });
    } else if (status === 'failed') {
      this.counts.failed += 1;
      log('warn', 'outbox.failed', { notificationId: row.id, kind, attempts: row.attempts, reason: 'out_of_time', errorCode: failure.code });
    }
  }

  private async end(
    row: ClaimedRow,
    status: 'cancelled' | 'failed',
    nothingSentThisClaim: boolean,
    errorCode: string | null,
    reason: string,
  ): Promise<void> {
    const r = await this.db.query(SQL.MARK_ENDED, [row.id, row.attempts, status, nothingSentThisClaim ? 1 : 0, errorCode]);
    if (r.rowCount !== 1) {
      return; // another worker reclaimed the row; it will close it
    }
    const attempts = row.attempts - (nothingSentThisClaim ? 1 : 0);
    if (status === 'cancelled') {
      this.counts.cancelled += 1;
      log('info', 'outbox.cancelled', { notificationId: row.id, kind: row.kind, attempts, reason });
    } else {
      this.counts.failed += 1;
      log('warn', 'outbox.failed', { notificationId: row.id, kind: row.kind, attempts, reason, errorCode: errorCode ?? undefined });
    }
  }
}
