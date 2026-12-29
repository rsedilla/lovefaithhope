import { createHmac, randomBytes } from 'node:crypto';
import type { Sweepable } from '../common/memory-sweeper.js';

// SKILL.md §8.18: the request form allows 5 submissions per hour per IP. Kept in this
// process's memory only (Launch 1 has one API process and no database, §8.16). The IP is
// kept as an HMAC with a key made at start-up, never as the address itself. Each
// counted time is dropped once its hour has passed, and the entry with its last one, by a timer that needs no later
// request (common/memory-sweeper.ts says how exact that is). A restart clears all counts.

export const SUBMISSIONS_PER_HOUR = 5;
const WINDOW_MS = 60 * 60 * 1000;
const MAX_TRACKED = 50_000;

export type Clock = () => number;

export interface RateDecision {
  readonly allowed: boolean;
  /** Seconds until the oldest counted submission leaves the window. */
  readonly retryAfterSeconds: number;
}

export class SlidingWindowLimiter implements Sweepable {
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
      this.makeRoom();
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Drops every counted time whose window has passed, and each client with none left. Live ones stay as they are. */
  sweep(): void {
    const t = this.now();
    for (const [id, times] of this.hits) {
      const live = times.filter((at) => t - at < this.windowMs);
      if (live.length === 0) {
        this.hits.delete(id);
      } else if (live.length < times.length) {
        this.hits.set(id, live);
      }
    }
  }

  private makeRoom(): void {
    this.sweep();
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

  /** For tests: how many counted times are held, over all clients. */
  get trackedHits(): number {
    return [...this.hits.values()].reduce((n, times) => n + times.length, 0);
  }
}
