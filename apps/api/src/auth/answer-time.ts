import { setTimeout as sleepMs } from 'node:timers/promises';

// Keeps the time of an answer from showing whether an email has an account (SKILL.md §3.15, ADR 0068). Used by the six
// signed-out routes that auth.controller.ts lists, and by no other route. The wait starts only when the work has ended,
// so it holds no database connection, transaction or row lock. Work that itself takes longer than the floor gets no
// extra wait, and there the time can still show a difference (accepted, ADR 0068 Decision 5).

/** Fixed here, never a server setting: production must not be able to turn it off (ADR 0068 Decision 4). */
export const ANSWER_FLOOR_MS = 1000;

export class AnswerTime {
  /** Tests give their own values through createApp(); main.ts gives none. */
  constructor(
    readonly floorMs: number = ANSWER_FLOOR_MS,
    private readonly sleep: (ms: number) => Promise<unknown> = sleepMs,
  ) {}

  /** Every answer waits, a success too: for a route that says "accepted" whatever happened. */
  async holdAll<T>(work: () => Promise<T>): Promise<T> {
    const start = performance.now();
    try {
      return await work();
    } finally {
      await this.untilFloor(start);
    }
  }

  /** Only a thrown answer waits: for a route whose success proves the sender has the password or the emailed code. */
  async holdErrors<T>(work: () => Promise<T>): Promise<T> {
    const start = performance.now();
    try {
      return await work();
    } catch (error) {
      await this.untilFloor(start);
      throw error;
    }
  }

  /** Measured on the clock that never jumps; a timer can fire a little early, so it looks again. */
  private async untilFloor(start: number): Promise<void> {
    let left = start + this.floorMs - performance.now();
    while (left > 0) {
      await this.sleep(Math.ceil(left));
      left = start + this.floorMs - performance.now();
    }
  }
}
