// The browser's Back and Forward buttons for a form whose steps are screens of one page. Every step has its own history
// entry, in order: step 1 is the entry the page was opened with, and Continue adds the next one. An entry holds the
// step number and nothing else of ours: no answer goes into history, the address or storage (SKILL.md §9.9).
//
// No imports: scripts/step-history.test.mjs loads this file directly with Node's type stripping.

type Step = 1 | 2 | 3;

const KEY = 'lfhStep';

/** The part of window.history this needs. */
export interface HistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string): void;
  replaceState(data: unknown, unused: string): void;
  go(delta: number): void;
}

function stepIn(state: unknown): Step | null {
  const n = typeof state === 'object' && state !== null ? (state as Record<string, unknown>)[KEY] : undefined;
  return n === 1 || n === 2 || n === 3 ? n : null;
}

export class StepHistory {
  private readonly history: HistoryLike;
  private readonly allow: (to: Step) => Step;
  private readonly arrive: (step: Step) => void;
  /** The step on screen. */
  private shown: Step = 1;
  /** Where a move we started must end. Moves through history finish later, with a popstate event. */
  private want: Step | null = null;
  /** A step to open once that move has ended. */
  private then: Step | null = null;
  /** The entry's state as the Next router made it: an entry without it makes the router reload the page. */
  private base: object = {};
  private started = false;

  /**
   * `allow` says which step may show when the visitor asks for one with Back or Forward.
   * `arrive` shows a step the visitor reached that way; it is not called for `open`.
   */
  constructor(history: HistoryLike, allow: (to: Step) => Step, arrive: (step: Step) => void) {
    this.history = history;
    this.allow = allow;
    this.arrive = arrive;
  }

  /** Call once, when the form appears (always on step 1). */
  start(): void {
    if (this.started) return;
    this.started = true;
    if (typeof this.history.state === 'object' && this.history.state !== null) this.base = this.history.state;
    const at = stepIn(this.history.state);
    // After a reload, or on return from another page, this can be the entry of step 2 or 3 while the answers are gone.
    if (at !== null && at > 1) this.move(1, at);
    else this.mark(1);
  }

  /** The form shows `to` now (Continue, its own Back, a Change link, an error): bring history in line. */
  open(to: Step): void {
    const from = this.shown;
    this.shown = to;
    if (this.want !== null) {
      // Still moving: finish that first.
      this.then = to > this.want ? to : null;
      if (to < this.want) this.want = to;
      return;
    }
    if (to > from) this.push(from, to);
    else if (to < from) this.move(to, stepIn(this.history.state) ?? from);
  }

  /** A popstate event on the form's own address. */
  popped(): void {
    let at = stepIn(this.history.state);
    if (at === null) {
      // An in-page link ("Skip to main content") made this entry. It belongs to the step it was pressed on.
      this.mark(this.shown);
      at = this.shown;
    }
    if (this.want !== null) {
      if (at !== this.want) {
        this.history.go(this.want - at);
        return;
      }
      const from = this.want;
      const then = this.then;
      this.want = null;
      this.then = null;
      if (then !== null) this.push(from, then);
      return;
    }
    const to = this.allow(at);
    if (to !== at) this.move(to, at);
    if (to !== this.shown) {
      this.shown = to;
      this.arrive(to);
    }
  }

  private move(to: Step, at: Step): void {
    if (to === at) return;
    this.want = to;
    this.history.go(to - at);
  }

  private push(from: Step, to: Step): void {
    for (let n = from + 1; n <= to; n += 1) this.history.pushState({ ...this.base, [KEY]: n }, '');
  }

  private mark(step: Step): void {
    this.history.replaceState({ ...this.base, [KEY]: step }, '');
  }
}
