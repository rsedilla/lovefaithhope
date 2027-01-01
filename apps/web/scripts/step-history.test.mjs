import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { StepHistory } from '../src/lib/step-history.ts';

// A browser's history with one page before the form. go() finishes later, as in a browser: settle() runs what is waiting.
class FakeHistory {
  entries = ['before', { __NA: true, tree: 't' }];
  at = 1;
  waiting = [];
  onpop = () => {};
  get state() {
    return this.entries[this.at];
  }
  pushState(data) {
    this.entries.length = this.at + 1;
    this.entries.push(data);
    this.at += 1;
  }
  replaceState(data) {
    this.entries[this.at] = data;
  }
  go(delta) {
    this.waiting.push(delta);
  }
  settle() {
    while (this.waiting.length > 0) {
      const to = this.at + this.waiting.shift();
      if (to < 0 || to >= this.entries.length) continue; // a browser ignores it
      this.at = to;
      if (this.entries[to] !== 'before') this.onpop();
    }
  }
  press(delta) {
    this.go(delta);
    this.settle();
  }
  get steps() {
    return this.entries.slice(1).map((e) => e?.lfhStep ?? null);
  }
}

let h, steps, shown, allow;
beforeEach(() => {
  h = new FakeHistory();
  shown = 1;
  allow = (n) => n;
  steps = new StepHistory(h, (n) => allow(n), (n) => (shown = n));
  h.onpop = () => steps.popped();
  steps.start();
});

describe('steps in the browser history', () => {
  it('Continue adds one entry per step; Back and Forward show each step once', () => {
    steps.open(2);
    steps.open(3);
    assert.deepEqual(h.steps, [1, 2, 3]);
    shown = 3;
    h.press(-1);
    assert.equal(shown, 2);
    h.press(-1);
    assert.equal(shown, 1);
    h.press(2);
    assert.equal(shown, 3);
  });

  it('entries hold the router state and a step number, nothing else', () => {
    steps.open(2);
    assert.deepEqual(h.state, { __NA: true, tree: 't', lfhStep: 2 });
  });

  it("the form's own Back moves through history instead of adding to it", () => {
    steps.open(2);
    steps.open(3);
    steps.open(1);
    h.settle();
    assert.equal(h.at, 1);
    steps.open(2);
    assert.deepEqual(h.steps, [1, 2]);
  });

  it('Continue pressed while a move back is still running ends with one entry per step', () => {
    steps.open(2);
    steps.open(3);
    steps.open(1);
    steps.open(2);
    steps.open(3);
    h.settle();
    assert.deepEqual(h.steps, [1, 2, 3]);
    assert.equal(h.state.lfhStep, 3);
  });

  it('a jump over a step fills the step between', () => {
    steps.open(3);
    assert.deepEqual(h.steps, [1, 2, 3]);
  });

  it('a skip link entry belongs to its step and keeps the router state', () => {
    steps.open(2);
    h.pushState(null);
    h.onpop();
    assert.deepEqual(h.state, { __NA: true, tree: 't', lfhStep: 2 });
    steps.open(3);
    steps.open(1);
    h.settle();
    assert.equal(h.at, 1);
  });

  it('a step that may not open goes back to the one that may', () => {
    steps.open(2);
    steps.open(3);
    shown = 3;
    h.press(-2);
    allow = () => 1; // step 1 is no longer complete
    h.press(1);
    assert.equal(shown, 1);
    assert.equal(h.at, 1);
  });

  it('while sending, Back returns to step 3', () => {
    steps.open(3);
    shown = 3;
    allow = () => 3;
    h.press(-1);
    assert.equal(h.state.lfhStep, 3);
    assert.equal(shown, 3);
  });

  it('a new form on an old step 3 entry goes to the entry of step 1', () => {
    steps.open(3);
    const again = new StepHistory(h, () => 1, () => {});
    h.onpop = () => again.popped();
    again.start();
    again.start();
    h.settle();
    assert.equal(h.at, 1);
  });
});
