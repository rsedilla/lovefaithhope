import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, it, mock } from 'node:test';
import { ModulesContainer } from '@nestjs/core';
import { IDEMPOTENCY_STORE, RATE_LIMITER } from '../src/assessment-requests/assessment-requests.service.js';
import { IdempotencyStore } from '../src/assessment-requests/idempotency.js';
import { SlidingWindowLimiter, SUBMISSIONS_PER_HOUR } from '../src/assessment-requests/rate-limiter.js';
import { UnknownEmailCooldown } from '../src/auth/limits.js';
import { MemorySweeper, type Sweepable, SWEEP_SECONDS } from '../src/common/memory-sweeper.js';
import { setLogSink } from '../src/common/logger.js';
import { postRequest, startServer, type TestServer, validBody } from './helpers.js';

// The in-memory stores forget on time with no later request (SKILL.md §8.16, §8.18, §15.9), as the privacy notice
// draft tells families: the scrambled IP address one hour, the scrambled fingerprint up to 24 hours.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SWEEP = SWEEP_SECONDS * 1000;
const START = Date.UTC(2026, 11, 29, 4, 0, 0);

const fakeTime = (): void => mock.timers.enable({ apis: ['setInterval', 'Date'], now: START });

afterEach(() => mock.timers.reset());

describe('SlidingWindowLimiter.sweep()', () => {
  it('drops an entry when its window has passed, not a millisecond earlier', () => {
    let now = START;
    const limiter = new SlidingWindowLimiter(5, HOUR, () => now);
    limiter.hit('203.0.113.1');
    now += HOUR - 1;
    limiter.sweep();
    assert.equal(limiter.trackedClients, 1);
    now += 1;
    limiter.sweep();
    assert.equal(limiter.trackedClients, 0);
  });

  it('an entry with old and live times loses only the old ones, and the limit still counts the live ones', () => {
    let now = START;
    const limiter = new SlidingWindowLimiter(5, HOUR, () => now);
    limiter.hit('203.0.113.1');
    limiter.hit('203.0.113.1');
    now += HOUR / 2;
    for (let i = 0; i < 3; i += 1) limiter.hit('203.0.113.1');
    now += HOUR / 2;
    limiter.sweep();
    assert.equal(limiter.trackedClients, 1);
    assert.equal(limiter.trackedHits, 3);
    assert.equal(limiter.hit('203.0.113.1').allowed, true);
    assert.equal(limiter.hit('203.0.113.1').allowed, true);
    assert.deepEqual(limiter.hit('203.0.113.1'), { allowed: false, retryAfterSeconds: HOUR / 2 / 1000 });
  });

  it('answers are the same with and without sweeping, over a long run of attempts', () => {
    let now = START;
    const swept = new SlidingWindowLimiter(SUBMISSIONS_PER_HOUR, HOUR, () => now);
    const unswept = new SlidingWindowLimiter(SUBMISSIONS_PER_HOUR, HOUR, () => now);
    let refused = 0;
    for (let i = 0; i < 2000; i += 1) {
      now += (i * 7919) % (17 * 60 * 1000); // a fixed, uneven spread of gaps up to 17 minutes
      swept.sweep();
      const client = `client-${i % 2}`;
      const answer = swept.hit(client);
      assert.deepEqual(answer, unswept.hit(client));
      if (!answer.allowed) refused += 1;
    }
    assert.ok(refused > 100 && refused < 1900, `the run has both answers (${refused} refused)`);
  });
});

describe('IdempotencyStore.sweep()', () => {
  it('drops a key at 24 hours, not a millisecond earlier; until then a retry is still a replay or a conflict', () => {
    let now = START;
    const store = new IdempotencyStore(() => now);
    store.claim('old', 'body');
    store.complete('old');
    now += HOUR;
    store.claim('later', 'body');
    now += DAY - HOUR - 1;
    store.sweep();
    assert.equal(store.claim('old', 'body').kind, 'replay');
    assert.equal(store.claim('old', 'other').kind, 'conflict');
    assert.equal(store.claim('later', 'body').kind, 'in_progress');
    now += 1;
    store.sweep();
    assert.deepEqual(store.snapshot().map(([key]) => key), ['later']);
  });
});

describe('MemorySweeper', () => {
  it('a store that fails stops neither the others nor the timer; one log line, with nothing about the store', () => {
    fakeTime();
    const logs: string[] = [];
    setLogSink((line) => logs.push(line));
    let broken = true;
    let swept = 0;
    const sweeper = new MemorySweeper([
      { sweep: () => { if (broken) throw new Error('synthetic 203.0.113.77'); } },
      { sweep: () => { swept += 1; } },
    ]);
    try {
      sweeper.onApplicationBootstrap();
      mock.timers.tick(3 * SWEEP);
      assert.equal(swept, 3);
      assert.equal(logs.length, 1);
      assert.deepEqual(Object.keys(JSON.parse(logs[0]!) as object), ['time', 'level', 'event']);
      broken = false;
      mock.timers.tick(SWEEP);
      broken = true;
      mock.timers.tick(SWEEP);
      assert.equal(logs.length, 2); // a new failure after a good sweep is said again
    } finally {
      sweeper.onApplicationShutdown();
      setLogSink(null);
    }
  });

  it('the running timer does not keep the process alive', () => {
    const file = new URL('../src/common/memory-sweeper.js', import.meta.url).href;
    const code = `const { MemorySweeper } = await import(${JSON.stringify(file)}); new MemorySweeper([]).onApplicationBootstrap(); console.log('started');`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(run.stdout.trim(), 'started', run.stderr);
    assert.equal(run.signal, null, 'it ended by itself');
    assert.equal(run.status, 0);
  });
});

describe('the clean-up in the running API', () => {
  /** Every provider with a sweep(), so a new kind of store is found too. */
  const providedStores = (server: TestServer): Sweepable[] => {
    const found = new Set<Sweepable>();
    for (const module of server.app.get(ModulesContainer).values()) {
      for (const { instance } of module.providers.values()) {
        const it = instance as Partial<Sweepable> | null | undefined;
        if (typeof it?.sweep === 'function') found.add(it as Sweepable);
      }
    }
    return [...found];
  };

  for (const accounts of ['on', 'off']) {
    it(`one request, then silence: the address goes after an hour, the fingerprint after 24 (accounts ${accounts})`, async () => {
      fakeTime();
      const server = await startServer({ LFH_ACCOUNTS: accounts });
      try {
        const limiter = server.app.get<SlidingWindowLimiter>(RATE_LIMITER, { strict: false });
        const store = server.app.get<IdempotencyStore>(IDEMPOTENCY_STORE, { strict: false });
        assert.equal((await postRequest(server, validBody())).status, 202);
        assert.equal(limiter.trackedClients, 1);
        assert.equal(store.snapshot().length, 1);

        mock.timers.tick(HOUR - SWEEP);
        assert.equal(limiter.trackedClients, 1, 'kept until the hour is over');
        mock.timers.tick(2 * SWEEP);
        assert.equal(limiter.trackedClients, 0, 'gone with no later request');
        assert.equal(store.snapshot().length, 1);

        mock.timers.tick(DAY - HOUR - 2 * SWEEP);
        assert.equal(store.snapshot().length, 1, 'kept until the 24 hours are over');
        mock.timers.tick(2 * SWEEP);
        assert.equal(store.snapshot().length, 0, 'gone with no later request');
      } finally {
        await server.close();
      }
    });
  }

  // It sees only stores Nest provides: one a service makes for itself would not be found, and not swept.
  it('every provided store is swept, also the sign-in and screenshot ones; closing the app stops the timer', async () => {
    fakeTime();
    const server = await startServer();
    let closed = false;
    try {
      const stores = providedStores(server);
      assert.equal(stores.length, 5); // request form, double-send check, sign-in per IP, unknown emails, screenshot uploads
      const calls = stores.map((s) => mock.method(s, 'sweep'));
      mock.timers.tick(SWEEP);
      assert.deepEqual(calls.map((m) => m.mock.callCount()), [1, 1, 1, 1, 1], 'each one is in the MemorySweeper list');
      assert.equal(stores.filter((s) => s instanceof IdempotencyStore || s instanceof UnknownEmailCooldown).length, 2);
      const limiters = stores.filter((s) => s instanceof SlidingWindowLimiter);
      assert.equal(limiters.length, 3);
      for (const l of limiters) l.hit('synthetic-client');
      mock.timers.tick(HOUR + SWEEP);
      assert.deepEqual(limiters.map((l) => l.trackedClients), [0, 0, 0]);

      for (const l of limiters) l.hit('synthetic-client');
      await server.close();
      closed = true;
      mock.timers.tick(DAY);
      assert.deepEqual(limiters.map((l) => l.trackedClients), [1, 1, 1], 'no sweep after the app closed');
    } finally {
      if (!closed) await server.close();
    }
  });
});
