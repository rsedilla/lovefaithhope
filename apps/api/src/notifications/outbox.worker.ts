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
  detailsChangedNotice,
} from './code-emails.js';
import {
  BOOKING_EMAIL_KINDS,
  type BookingEmailKind,
  type BookingFacts,
  LINK_KINDS,
  bookingEmail,
  isBookingEmailKind,
} from './booking-emails.js';
import { LINK_EMAIL_KINDS, isLinkEmailKind, linkEmail } from './link-emails.js';
import * as SQL from './outbox.sql.js';

// The outbox worker for code emails (ADR 0038; SKILL.md §8.5, §8.6, §8.8, §8.24; DM 3.7) and booking emails
// (ADR 0046 step (a); SKILL.md §7.8-7.10, §8.1, §8.4, §8.6, §8.9-8.12). Booking emails: see "Booking rows" below.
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
// Logs hold the outbox row ID, the kind and short codes only: never an address, a code, a name, a Zoom link or
// the mail server's reply text (§10.8, permission case 14).
//
// Booking rows (the family notices the booking triggers queue, migration 0006): claimed like code rows, then,
// just before the send, judged from the database as things are now (BOOKING_BEFORE_SEND):
//   - still current (the checks below pass) but due more than 24 hours ago (§8.6), any kind but the reminder
//                                          -> nothing sent; `failed`, `expired`, tried or not, so the clinic sees it
//                                             on the failed list and tells the family (§8.15);
//   - a reminder due more than 24 hours ago, or the appointment moved to a newer revision (§8.4), or the seat is
//     no longer in the state the email speaks of (a "received" email for a seat already confirmed, a reminder for
//     a cancelled session), or the session has begun (all but the cancellation)
//                                          -> nothing sent; `cancelled` if never tried, else `failed`;
//   - every cancellation is emailed, whatever the reason (§8.1); an erased family has no address, so its row
//     ends as below;
//   - no address to send to                -> `failed`, `no_address`, so it shows on the staff's failed list (§8.15);
//   - otherwise the staging list, the send and the endings are those of a code email; a temporary error is
//     retried on the §8.6 schedule for 24 hours from when the row was due.
// The Zoom link comes from lfh.meeting_link_for_notification() at that moment, only for the kinds that may carry
// it; the database decides (case 3). It lives in this one email only (§7.10).
//
// Child link rows (ADR 0051; booking-emails spec §6.7, §6.8): claimed and retried like booking rows, for 24 hours. They
// go to the parent's own active account and nowhere else, because they say "sign in"; an account that is gone or
// switched off -> `cancelled`. The email never says which child, or that a request was not approved (§8.9, §8.10).

/** How long a row of each sort is worked on, in minutes from when it was queued. */
export const CODE_MINUTES = EMAIL_CODE_MINUTES;
/** §8.6: "then hourly up to 24 hours". Only the two notices (no code) get the whole schedule (DM 3.7, ADR 0045). */
export const NOTICE_MINUTES = 24 * 60;
/** §8.6: a booking email is worked on for 24 hours from when it was due (its not_before for a reminder). */
export const BOOKING_MINUTES = 24 * 60;

/** Every kind this worker sends, for the §8.7 counts. */
export const SENT_KINDS: readonly string[] = [...CODE_EMAIL_KINDS, ...BOOKING_EMAIL_KINDS, ...LINK_EMAIL_KINDS];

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
 *   - `verify_email_code`: only a parent account still waiting to be verified can use it (§4.23).
 *   - `change_email_notice`: no code. It tells the old address about a change that already happened, so it
 *     goes out unless the account was erased.
 *   - `recovery_codes_notice` (ADR 0045): no code. A notice about a security change should reach her even if the
 *     office disabled the account or reset her second factor meanwhile: anything but erased.
 *   - `details_changed_notice` (ADR 0055): no code; the same reasoning, anything but erased.
 */
export function accountFits(kind: CodeEmailKind, role: string, status: string): boolean {
  switch (kind) {
    case 'set_password_code':
      return status === 'pending_verification' && role !== 'parent';
    case 'verify_email_code':
      return status === 'pending_verification' && role === 'parent';
    case 'reset_password_code':
    case 'change_email_code':
      return status === 'active';
    case 'change_email_notice':
    case 'recovery_codes_notice':
    case 'details_changed_notice':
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
  /** Due rows of our kinds still `pending` or `sending`, and how long the oldest has been due (§8.7). */
  readonly unsent: number;
  readonly oldestUnsentSeconds: number;
  /** Reminders more than 30 minutes past their time and not sent yet (§8.7). */
  readonly lateReminders: number;
}

export interface OutboxWorkerOptions {
  /** Reply-To on every email: the clinic inbox (§8.14). */
  readonly replyTo: string;
  /** PUBLIC_ORIGIN: the site the booking emails link to (portal, "how to prepare"). */
  readonly publicOrigin: string;
  /**
   * STAGING_MAIL_ALLOWLIST (config.ts; ADR 0043 Decision 2): when set, only these addresses (lower-cased) are
   * handed to the mail server. Null or absent: no list applies.
   */
  readonly allowlist?: readonly string[] | null;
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

interface ClaimedBookingRow {
  id: string;
  kind: string;
  attempts: number;
}

/** BOOKING_BEFORE_SEND: only columns the worker is granted (DM 4.6). */
interface BookingNow {
  kind: string;
  has_payload: boolean;
  family_row: boolean;
  link_ended: boolean;
  expired: boolean;
  superseded: boolean;
  started: boolean;
  own_seat: boolean;
  appointment_id: string;
  mode: string;
  appointment_status: string;
  cancellation_reason: string | null;
  starts_at: Date;
  ends_at: Date;
  seat_status: string;
  payment_required: boolean;
  service: string;
  notice_minutes: number;
  full_name: string | null;
  contact_email: string | null;
  has_login: boolean;
  account_email: string | null;
  account_role: string | null;
  account_status: string | null;
  link_setting: boolean;
  aac_rebook: boolean;
}

/** LINK_BEFORE_SEND: the parent's account only. */
interface LinkNow {
  has_payload: boolean;
  link_row: boolean;
  expired: boolean;
  link_ended: boolean;
  full_name: string | null;
  account_email: string | null;
  account_role: string | null;
  account_status: string | null;
}

/**
 * Is the email still about the seat as it is now? A booking email speaks of a state; once the state has moved on,
 * the email that told of it is out of date and is not sent (the newer state queued its own email). Pure, so it can
 * be tested without a database.
 */
export function stillCurrent(kind: BookingEmailKind, seat: string, appointment: string): boolean {
  const live = appointment !== 'cancelled' && appointment !== 'completed';
  switch (kind) {
    case 'booking_received':
      return seat === 'pending' && live;
    case 'booking_confirmed':
      return seat === 'confirmed' && live;
    case 'reminder':
      return seat === 'confirmed' && appointment === 'confirmed';
    case 'appointment_rescheduled':
      return (seat === 'pending' || seat === 'confirmed') && live;
    case 'appointment_cancelled':
      return seat === 'cancelled';
  }
}

/** Where a family email goes (DM 3.7): the account email of the guardian's login, else the contact email. */
export function familyAddress(now: Pick<BookingNow, 'has_login' | 'account_email' | 'account_status' | 'contact_email'>): string | null {
  if (now.has_login && now.account_email !== null && now.account_status !== 'erased') {
    return now.account_email;
  }
  return now.contact_email;
}

/** "With an account" (spec D1): the guardian is linked to an active parent account, so the portal is open to it. */
export function familyHasAccount(now: Pick<BookingNow, 'has_login' | 'account_role' | 'account_status'>): boolean {
  return now.has_login && now.account_role === 'parent' && now.account_status === 'active';
}

/** A link from the database used only if it is one plain https URL (the table CHECK says so; checked anyway). */
const SAFE_LINK = /^https:\/\/[^\s"'<>\\]+$/;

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
  private readonly replyTo: string;
  private readonly publicOrigin: string;
  private readonly allowlist: readonly string[] | null;

  constructor(
    private readonly db: Queryable,
    private readonly mailer: Mailer,
    options: OutboxWorkerOptions,
  ) {
    this.replyTo = options.replyTo;
    this.publicOrigin = options.publicOrigin.replace(/\/+$/, '');
    this.allowlist = options.allowlist ?? null;
  }

  /** Totals since this worker was made (§8.7: sent, failed, retries). */
  totals(): OutboxCounts {
    return { ...this.counts };
  }

  /** The totals plus what still waits in the outbox (§8.7: oldest unsent row). */
  async stats(): Promise<OutboxStats> {
    const r = await this.db.query<{ unsent: number; oldest_seconds: number }>(SQL.UNSENT, [SENT_KINDS]);
    const late = await this.db.query<{ late: number }>(SQL.LATE_REMINDERS);
    const row = r.rows[0];
    return {
      ...this.counts,
      unsent: row?.unsent ?? 0,
      oldestUnsentSeconds: row?.oldest_seconds ?? 0,
      lateReminders: late.rows[0]?.late ?? 0,
    };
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
    await this.passOver(BOOKING_EMAIL_KINDS, (row) => this.decideAndSendBooking(row));
    await this.passOver(LINK_EMAIL_KINDS, (row) => this.decideAndSendLink(row));
    return {
      sent: this.counts.sent - before.sent,
      failed: this.counts.failed - before.failed,
      retries: this.counts.retries - before.retries,
      cancelled: this.counts.cancelled - before.cancelled,
    };
  }

  /** Claims and handles the due rows of one group of kinds, a batch at a time. */
  private async passOver(kinds: readonly string[], send: (row: ClaimedBookingRow) => Promise<void>): Promise<void> {
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const claimed = await this.db.query<ClaimedBookingRow>(SQL.CLAIM_DUE_BOOKING, [kinds, BATCH]);
      for (const row of claimed.rows) {
        await this.handleClaimed(row, send);
      }
      if (claimed.rows.length < BATCH) {
        break;
      }
    }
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

  private async handleClaimed(row: ClaimedBookingRow, send: (row: ClaimedBookingRow) => Promise<void>): Promise<void> {
    try {
      await send(row);
    } catch (error) {
      // As for a code row: the row stays `sending` and is reclaimed after 10 minutes.
      log('error', 'outbox.row_error', {
        notificationId: row.id,
        kind: row.kind,
        sqlState: sqlState(error) ?? 'none',
        errorName: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  private async decideAndSendBooking(row: ClaimedBookingRow): Promise<void> {
    const kind = row.kind;
    const now = (await this.db.query<BookingNow>(SQL.BOOKING_BEFORE_SEND, [row.id, BOOKING_MINUTES])).rows[0];
    if (!isBookingEmailKind(kind) || !now || !now.family_row || now.has_payload || !now.own_seat) {
      // Can't happen past the table CHECKs and the triggers (a family row, keyed by its own seat, no payload).
      await this.end(row, 'failed', true, 'bad_row', 'bad_row');
      return;
    }
    // §8.25 (ADR 0055 Decision 6): the person's link to this client has ended. Nothing more goes to them about it, a
    // cancellation included. The database stops such rows when they are queued; this is the check at send time.
    if (now.link_ended) {
      await this.end(row, 'cancelled', true, null, 'link_ended');
      return;
    }
    // A row that no longer speaks of things as they are ends quietly (`cancelled` if never tried): an older
    // revision (§8.4), a seat or appointment in another state, a session already begun. Checked first, so only a
    // row that still matters can end on the failed list below.
    if (now.superseded) {
      await this.endUnusable(row, 'superseded');
      return;
    }
    if (!stillCurrent(kind, now.seat_status, now.appointment_status)) {
      await this.endUnusable(row, 'out_of_date');
      return;
    }
    if (kind !== 'appointment_cancelled' && now.started) {
      await this.endUnusable(row, 'too_late');
      return;
    }
    if (now.expired) {
      if (kind === 'reminder') {
        // A reminder past its time is simply no longer useful: `cancelled` if never tried.
        await this.endUnusable(row, 'expired');
      } else {
        // A still-relevant received, confirmation, changed-time or cancellation email that could not go out in its
        // 24 hours ends `failed`, tried or not, so the clinic sees it and tells the family (§8.6, §8.15).
        await this.end(row, 'failed', true, 'expired', 'expired');
      }
      return;
    }
    const to = familyAddress(now);
    if (to === null || !ADDRESS.test(to)) {
      // The family can't be told. Kept as failed, so the clinic sees it and calls them (§8.6, §8.15).
      await this.end(row, 'failed', true, 'no_address', 'no_address');
      return;
    }
    // Staging: an address not on the recipient list never reaches the mail server (ADR 0043 Decision 2), and the
    // Zoom link is not even fetched for it.
    if (!onMailAllowlist(this.allowlist, to)) {
      await this.end(row, 'cancelled', true, null, 'not_on_staging_list');
      return;
    }

    const online = now.mode === 'online';
    let zoomLink: string | null = null;
    if (online && LINK_KINDS.includes(kind)) {
      const url = (await this.db.query<{ url: string | null }>(SQL.MEETING_LINK, [row.id])).rows[0]?.url ?? null;
      zoomLink = url !== null && url.length <= 500 && SAFE_LINK.test(url) ? url : null;
    }
    const facts: BookingFacts = {
      kind,
      appointmentId: now.appointment_id,
      guardianName: now.full_name,
      hasAccount: familyHasAccount(now),
      service: now.service,
      online,
      startsAt: now.starts_at,
      endsAt: now.ends_at,
      seatConfirmed: now.seat_status === 'confirmed',
      paymentRequired: now.payment_required,
      cancellationReason: now.cancellation_reason,
      noticeMinutes: now.notice_minutes,
      linkSettingOn: now.link_setting,
      zoomLink,
      aacRebook: kind === 'appointment_cancelled' && now.aac_rebook,
    };
    const mail = bookingEmail(facts, to, { origin: this.publicOrigin, replyTo: this.replyTo }, new Date());

    await this.sendFamilyMail(row, mail);
  }

  private async decideAndSendLink(row: ClaimedBookingRow): Promise<void> {
    const kind = row.kind;
    const now = (await this.db.query<LinkNow>(SQL.LINK_BEFORE_SEND, [row.id, BOOKING_MINUTES])).rows[0];
    if (!isLinkEmailKind(kind) || !now || !now.link_row || now.has_payload) {
      await this.end(row, 'failed', true, 'bad_row', 'bad_row');
      return;
    }
    if (now.link_ended) {
      await this.end(row, 'cancelled', true, null, 'link_ended'); // §8.25, as for booking rows
      return;
    }
    const to = now.account_email;
    if (to === null || !ADDRESS.test(to) || now.account_role !== 'parent' || now.account_status !== 'active') {
      await this.end(row, 'cancelled', true, null, 'account_changed');
      return;
    }
    if (now.expired) {
      await this.end(row, 'failed', true, 'expired', 'expired');
      return;
    }
    if (!onMailAllowlist(this.allowlist, to)) {
      await this.end(row, 'cancelled', true, null, 'not_on_staging_list');
      return;
    }
    await this.sendFamilyMail(row, linkEmail(kind, now.full_name, to, { origin: this.publicOrigin, replyTo: this.replyTo }));
  }

  /** Hands a booking or child link email to the mail server and closes or re-queues its row. */
  private async sendFamilyMail(row: ClaimedBookingRow, mail: OutgoingMail): Promise<void> {
    try {
      await this.mailer.send(mail);
    } catch (error) {
      await this.afterBookingFailure(row, classify(error));
      return;
    }
    await this.db.query(SQL.MARK_SENT, [row.id, row.attempts]);
    this.counts.sent += 1;
    log('info', 'outbox.sent', { notificationId: row.id, kind: row.kind, attempts: row.attempts });
  }

  private async afterBookingFailure(row: ClaimedBookingRow, failure: SendFailure): Promise<void> {
    const kind = row.kind;
    if (failure.permanent) {
      await this.end(row, 'failed', false, failure.code, 'permanent');
      return;
    }
    const r = await this.db.query<{ status: string }>(SQL.BOOKING_RETRY_OR_FAIL, [
      row.id,
      row.attempts,
      retryDelaySeconds(row.attempts),
      BOOKING_MINUTES,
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
    if (kind === 'details_changed_notice') {
      // The same: the account email, read just now; the row holds no value (ADR 0055 Decision 4, case 14).
      return payload === null && ADDRESS.test(accountEmail) ? detailsChangedNotice(accountEmail, createdAt, this.replyTo) : null;
    }
    if (kind === 'change_email_notice') {
      const to = payloadField(payload, 'to');
      return to !== null && ADDRESS.test(to) ? emailChangedNotice(to, createdAt, this.replyTo) : null;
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
  private async endUnusable(row: { id: string; kind: string; attempts: number }, reason: 'expired' | 'superseded' | 'out_of_date' | 'too_late'): Promise<void> {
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
    row: { id: string; kind: string; attempts: number },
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
