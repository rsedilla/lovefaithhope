import { createHmac, randomBytes } from 'node:crypto';
import { SlidingWindowLimiter, type Clock } from '../assessment-requests/rate-limiter.js';
import type { Sweepable } from '../common/memory-sweeper.js';

// Limits that live in the API, not the database (SKILL.md §3.18; DM 1.1 "the per-IP limit stays in the API").
// The per-account cool-down is the database's (lfh.auth_cooldown_until); the values here are §3.18's.

/** §3.18: 20 attempts per IP per 15 minutes, across the sign-in, code and invite routes. */
export const IP_ATTEMPTS = 20;
export const IP_WINDOW_MS = 15 * 60 * 1000;

export function ipLimiter(now?: Clock): SlidingWindowLimiter {
  return new SlidingWindowLimiter(IP_ATTEMPTS, IP_WINDOW_MS, now);
}

/**
 * §3.6: an email code can be used for 15 minutes. The database sets `auth_code.expires_at` with this same
 * number (auth/sql.ts: `interval '15 minutes'`; a test keeps the two in step). The outbox worker uses it to
 * stop sending a code that has run out (§8.24), because it never reads `auth_code`.
 */
export const EMAIL_CODE_MINUTES = 15;

/** §3.18: codes, 5 sends per hour per account (counted in the database from auth_code.created_at). */
export const CODE_SENDS_PER_HOUR = 5;

/** What is kept for one unknown email. */
interface UnknownEmail {
  /** Its failures of the last 15 minutes: the only ones that can still count toward a pause. */
  readonly times: readonly number[];
  /** The newest failure that was the 5th or later within 15 minutes: the pause runs 15 minutes from it. */
  readonly pausedBy: number | null;
}

/**
 * Failed sign-ins for an email that has no account, counted the way the database counts real accounts
 * (5 failures in 15 minutes give 15 minutes of "too many attempts"). Without it, the cool-down answer would
 * tell an attacker which emails have accounts. Kept in memory as an HMAC of the email (key made at start-up),
 * never the email itself. An entry goes away when its newest failure is 15 minutes old, by a timer that needs no
 * later request (common/memory-sweeper.ts says how exact that is); a restart clears them all.
 */
export class UnknownEmailCooldown implements Sweepable {
  private readonly entries = new Map<string, UnknownEmail>();
  private readonly key = randomBytes(32);
  private static readonly LIMIT = 5;
  private static readonly WINDOW_MS = 15 * 60 * 1000;
  private static readonly MAX_TRACKED = 50_000;

  constructor(private readonly now: Clock = Date.now) {}

  private id(email: string): string {
    return createHmac('sha256', this.key).update(email).digest('base64url');
  }

  /**
   * When the pretend cool-down ends (ms), or null. Same rule as lfh.auth_cooldown_until(): a failure that had 5 in
   * the 15 minutes up to it, itself included, pauses for 15 minutes. Whether it had them is settled when it happens
   * (fail()), so the older ones it was counted with can be forgotten during the pause.
   */
  until(email: string): number | null {
    const pausedBy = this.entries.get(this.id(email))?.pausedBy ?? null;
    return pausedBy !== null && this.now() - pausedBy < UnknownEmailCooldown.WINDOW_MS
      ? pausedBy + UnknownEmailCooldown.WINDOW_MS
      : null;
  }

  fail(email: string): void {
    const t = this.now();
    const id = this.id(email);
    const entry = this.entries.get(id);
    const times = [...UnknownEmailCooldown.live(entry?.times ?? [], t), t];
    let pausedBy = entry?.pausedBy ?? null;
    // All of them, not only this one: if the clock was set back, this failure can be the 5th for a later time.
    for (const at of times) {
      const inWindow = times.filter((x) => x > at - UnknownEmailCooldown.WINDOW_MS && x <= at).length;
      if (inWindow >= UnknownEmailCooldown.LIMIT && (pausedBy === null || at > pausedBy)) {
        pausedBy = at;
      }
    }
    this.entries.set(id, { times, pausedBy });
    if (this.entries.size > UnknownEmailCooldown.MAX_TRACKED) {
      const first = this.entries.keys().next().value;
      if (first !== undefined) {
        this.entries.delete(first);
      }
    }
  }

  /**
   * Drops every failure that is 15 minutes old, and each email with none left. A pause never outlasts its entry: the
   * failure it runs from is one of the times.
   */
  sweep(): void {
    const t = this.now();
    for (const [id, entry] of this.entries) {
      const times = UnknownEmailCooldown.live(entry.times, t);
      if (times.length === 0) {
        this.entries.delete(id);
      } else if (times.length < entry.times.length) {
        this.entries.set(id, { times, pausedBy: entry.pausedBy });
      }
    }
  }

  private static live(times: readonly number[], t: number): number[] {
    return times.filter((at) => t - at < UnknownEmailCooldown.WINDOW_MS);
  }

  /** For tests: how many emails are being tracked. */
  get trackedEmails(): number {
    return this.entries.size;
  }

  /** For tests: how many failure times are held, over all emails. */
  get trackedFailures(): number {
    return [...this.entries.values()].reduce((n, entry) => n + entry.times.length, 0);
  }
}
