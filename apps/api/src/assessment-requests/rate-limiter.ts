import { createHmac, randomBytes } from 'node:crypto';

// SKILL.md §8.18: the request form allows 5 submissions per hour per IP. Kept in this
// process's memory only (Launch 1 has one API process and no database, §8.16). The IP is
// kept as an HMAC with a key made at start-up, never as the address itself, and the entry
// is dropped when its hour has passed. A restart clears all counts.

export const SUBMISSIONS_PER_HOUR = 5;
const WINDOW_MS = 60 * 60 * 1000;
const MAX_TRACKED = 50_000;

export type Clock = () => number;

export interface RateDecision {
  readonly allowed: boolean;
  /** Seconds until the oldest counted submission leaves the window. */
  readonly retryAfterSeconds: number;
}

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly key = randomBytes(32);

  constructor(
    private readonly limit: number = SUBMISSIONS_PER_HOUR,
    private readonly windowMs: number = WINDOW_MS,
    private readonly now: Clock = Date.now,
  ) {}

  /** Counts one submission for this client and says whether it may go ahead. */
  hit(clientIp: string): RateDecision {
    const t = this.now();
    const id = createHmac('sha256', this.key).update(clientIp).digest('base64url');
    const recent = (this.hits.get(id) ?? []).filter((at) => t - at < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(id, recent);
      const oldest = recent[0] ?? t;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - t) / 1000)),
      };
    }
    recent.push(t);
    this.hits.set(id, recent);
    if (this.hits.size > MAX_TRACKED) {
      this.prune(t);
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private prune(t: number): void {
    for (const [id, times] of this.hits) {
      if (times.every((at) => t - at >= this.windowMs)) {
        this.hits.delete(id);
      }
    }
    // Still too many: drop the oldest-first entries (Map keeps insertion order).
    while (this.hits.size > MAX_TRACKED) {
      const first = this.hits.keys().next().value;
      if (first === undefined) {
        break;
      }
      this.hits.delete(first);
    }
  }

  /** For tests: how many clients are being tracked. */
  get trackedClients(): number {
    return this.hits.size;
  }
}
