import { createHmac, randomBytes } from 'node:crypto';
import type { Sweepable } from '../common/memory-sweeper.js';

// SKILL.md §15.9: a retried request never sends a second email. The page sends one random
// Idempotency-Key per request; a retry with the same key and the same body is answered
// without sending again, and the same key with a different body is refused (as §11.5 does
// for bookings). Only the key and an HMAC of the body (key made at start-up, so it can't be
// reversed or compared across restarts) are kept, in memory, for up to 24 hours: a timer
// then removes them, with no later request needed (common/memory-sweeper.ts says how exact that is). The request
// itself is never stored (§8.16).

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_KEYS = 50_000;
export const IDEMPOTENCY_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type State = 'pending' | 'done';

interface Entry {
  readonly bodyMac: string;
  state: State;
  readonly at: number;
}

export type Claim =
  | { readonly kind: 'new' }
  | { readonly kind: 'replay' }
  | { readonly kind: 'in_progress' }
  | { readonly kind: 'conflict' };

export class IdempotencyStore implements Sweepable {
  private readonly entries = new Map<string, Entry>();
  private readonly macKey = randomBytes(32);

  constructor(private readonly now: () => number = Date.now) {}

  macOf(canonicalBody: string): string {
    return createHmac('sha256', this.macKey).update(canonicalBody).digest('base64url');
  }

  claim(key: string, canonicalBody: string): Claim {
    const t = this.now();
    this.sweep();
    this.makeRoom();
    const mac = this.macOf(canonicalBody);
    const found = this.entries.get(key);
    if (found) {
      if (found.bodyMac !== mac) {
        return { kind: 'conflict' };
      }
      return found.state === 'done' ? { kind: 'replay' } : { kind: 'in_progress' };
    }
    this.entries.set(key, { bodyMac: mac, state: 'pending', at: t });
    return { kind: 'new' };
  }

  /** The request was handled (mail sent, or dropped as spam): replays get the same answer. */
  complete(key: string): void {
    const found = this.entries.get(key);
    if (found) {
      found.state = 'done';
    }
  }

  /** Sending failed: forget the key so "Try sending again" can send. */
  release(key: string): void {
    this.entries.delete(key);
  }

  /** Drops every key whose 24 hours have passed. */
  sweep(): void {
    const t = this.now();
    for (const [key, entry] of this.entries) {
      if (t - entry.at < TTL_MS) {
        break; // Map keeps insertion order, so the rest are newer.
      }
      this.entries.delete(key);
    }
  }

  private makeRoom(): void {
    while (this.entries.size >= MAX_KEYS) {
      const first = this.entries.keys().next().value;
      if (first === undefined) {
        break;
      }
      this.entries.delete(first);
    }
  }

  /** For tests: a copy of what is held, to prove no request data is kept. */
  snapshot(): ReadonlyArray<readonly [string, Readonly<Entry>]> {
    return [...this.entries.entries()].map(([k, v]) => [k, { ...v }] as const);
  }
}
