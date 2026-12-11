import { createHmac, randomBytes } from 'node:crypto';
import { SlidingWindowLimiter, type Clock } from '../assessment-requests/rate-limiter.js';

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

/**
 * Failed sign-ins for an email that has no account, counted the way the database counts real accounts
 * (5 failures in 15 minutes give 15 minutes of "too many attempts"). Without it, the cool-down answer would
 * tell an attacker which emails have accounts. Kept in memory as an HMAC of the email (key made at start-up),
 * never the email itself; a restart clears it.
 */
export class UnknownEmailCooldown {
  private readonly failures = new Map<string, number[]>();
  private readonly key = randomBytes(32);
  private static readonly LIMIT = 5;
  private static readonly WINDOW_MS = 15 * 60 * 1000;
  private static readonly MAX_TRACKED = 50_000;

  constructor(private readonly now: Clock = Date.now) {}

  private id(email: string): string {
    return createHmac('sha256', this.key).update(email).digest('base64url');
  }

  /** When the pretend cool-down ends (ms), or null. Same rule as lfh.auth_cooldown_until(). */
  until(email: string): number | null {
    const t = this.now();
    const times = (this.failures.get(this.id(email)) ?? []).filter((at) => t - at < UnknownEmailCooldown.WINDOW_MS);
    for (let i = times.length - 1; i >= UnknownEmailCooldown.LIMIT - 1; i -= 1) {
      const at = times[i]!;
      const inWindow = times.filter((x) => x > at - UnknownEmailCooldown.WINDOW_MS && x <= at).length;
      if (inWindow >= UnknownEmailCooldown.LIMIT) {
        return at + UnknownEmailCooldown.WINDOW_MS;
      }
    }
    return null;
  }

  fail(email: string): void {
    const t = this.now();
    const id = this.id(email);
    const times = (this.failures.get(id) ?? []).filter((at) => t - at < UnknownEmailCooldown.WINDOW_MS);
    times.push(t);
    this.failures.set(id, times);
    if (this.failures.size > UnknownEmailCooldown.MAX_TRACKED) {
      const first = this.failures.keys().next().value;
      if (first !== undefined) {
        this.failures.delete(first);
      }
    }
  }
}
