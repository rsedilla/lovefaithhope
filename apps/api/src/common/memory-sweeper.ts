import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { log } from './logger.js';

// Removes old entries from the in-memory stores on a timer, so an entry goes away when its time is up even if no
// later request ever comes (SKILL.md §8.16, §8.18, §15.9; content/privacy-notice-draft.md tells families the times).
//
// What is guaranteed: while the API runs, an expired entry is removed by the first sweep after its time is up. Sweeps
// are SWEEP_SECONDS apart, so it stays at most that long over its hour (or 24 hours), plus any time the process is too
// busy or paused to run a timer, or by which the server's clock is set back. It is not removed early by a
// sweep, unless the server's clock is set forward: that would let a client past its limit too soon, or let a retried
// request send again. A store that is full still drops its oldest entry to make room, as before. A stopped or
// restarted process holds nothing. "Removed" means out of the store: nothing can look the entry up again,
// and Node reuses the memory itself when it next collects garbage.

/** Seconds between sweeps: the longest an expired entry stays while the process runs normally. */
export const SWEEP_SECONDS = 1;

/** A store that can remove everything whose time is up, and nothing else. */
export interface Sweepable {
  sweep(): void;
}

export class MemorySweeper implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: NodeJS.Timeout | null = null;
  private failing = false;

  constructor(private readonly stores: readonly Sweepable[]) {}

  onApplicationBootstrap(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => this.sweepAll(), SWEEP_SECONDS * 1000);
    // The timer alone never keeps the process (or a test run) alive.
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** One store failing never stops the others, the timer or the API. */
  private sweepAll(): void {
    let failed = false;
    for (const store of this.stores) {
      try {
        store.sweep();
      } catch {
        failed = true;
      }
    }
    if (failed && !this.failing) {
      // Once per run of failures, and nothing about the store, its entries or the error text (§10.8).
      log('error', 'memory_sweep.failed');
    }
    this.failing = failed;
  }
}
