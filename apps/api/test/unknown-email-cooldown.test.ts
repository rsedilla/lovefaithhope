import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import argon2 from 'argon2';
import { UnknownEmailCooldown } from '../src/auth/limits.js';
import { SWEEP_SECONDS } from '../src/common/memory-sweeper.js';
import { Browser, createAccount } from './auth-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';

// The pause for an email with no account ends exactly when lfh.auth_cooldown_until() would end it for a real one, and
// its scrambled entry goes away on time (ADR 0015; SKILL.md §3.15, §3.18). Synthetic emails only.

const MIN = 60 * 1000;
const WINDOW = 15 * MIN;
const EMAIL = 'nobody@example.invalid';
const START = Date.UTC(2026, 11, 31, 4, 0, 0);

afterEach(() => mock.timers.reset());

/** A cool-down with its own clock; times are ms after START. */
function fixture(): { c: UnknownEmailCooldown; at: (ms: number) => void; failAt: (...ms: number[]) => void; until: () => number | null } {
  let now = START;
  const c = new UnknownEmailCooldown(() => now);
  return {
    c,
    at: (ms) => { now = START + ms; },
    failAt: (...times) => {
      for (const ms of times) {
        now = START + ms;
        c.fail(EMAIL);
      }
    },
    until: () => {
      const end = c.until(EMAIL);
      return end === null ? null : end - START;
    },
  };
}

/** Repeatable pseudo-random whole numbers below n (mulberry32). */
function seeded(seed: number): (n: number) => number {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) % n;
  };
}

/** Growing failure times on a grid of minutes, some a millisecond off it, so the 15-minute edges are hit often. */
function failureTimes(next: (n: number) => number): number[] {
  const times: number[] = [];
  let t = MIN;
  for (let i = 4 + next(9); i > 0; i -= 1) {
    times.push(t);
    t = Math.max(t, t + [0, 1, 1, 2, 3, 4, 7, 11, 15][next(9)]! * MIN + next(3) - 1);
  }
  return times;
}

describe('the pause for an unknown email', () => {
  it('failures at minutes 0, 1, 2, 3 and 14 pause it until minute 29, not minute 15', () => {
    const f = fixture();
    f.failAt(0, MIN, 2 * MIN, 3 * MIN, 14 * MIN);
    for (const ms of [14 * MIN, 15 * MIN, 18 * MIN, 29 * MIN - 1]) {
      f.at(ms);
      assert.equal(f.until(), 29 * MIN, `at ${ms / MIN} min`);
    }
    f.at(29 * MIN);
    assert.equal(f.until(), null);
  });

  it('the edges: a failure exactly 15 minutes old does not count, one a millisecond younger does', () => {
    const old = fixture();
    old.failAt(0, 1, 2, 3, WINDOW);
    assert.equal(old.until(), null);
    const young = fixture();
    young.failAt(0, 1, 2, 3, WINDOW - 1);
    assert.equal(young.until(), 2 * WINDOW - 1);
  });

  it('after a pause, the failures that are still young count toward the next one', () => {
    const f = fixture();
    f.failAt(0, 1, 2, 3, 14 * MIN, 29 * MIN - 1, 29 * MIN - 1, 29 * MIN - 1); // the last three: tries already under way
    assert.equal(f.until(), 29 * MIN);
    f.failAt(29 * MIN - 1);
    assert.equal(f.until(), 44 * MIN - 1);
  });

  it('a clock set back a little does not hide the 5th failure', () => {
    const f = fixture();
    f.failAt(5000, 5000, 5000, 5000, 4500);
    assert.equal(f.until(), 5000 + WINDOW);
  });
});

describe('UnknownEmailCooldown.sweep()', () => {
  it('drops an entry when its newest failure is 15 minutes old, not a millisecond earlier', () => {
    const f = fixture();
    f.failAt(0, 1000);
    f.at(WINDOW + 999);
    f.c.sweep();
    assert.equal(f.c.trackedEmails, 1);
    f.at(WINDOW + 1000);
    f.c.sweep();
    assert.equal(f.c.trackedEmails, 0);
  });

  it('a paused entry loses its old times but keeps its pause, and goes away when the pause ends', () => {
    const f = fixture();
    f.failAt(0, MIN, 2 * MIN, 3 * MIN, 14 * MIN);
    f.at(20 * MIN);
    f.c.sweep();
    assert.equal(f.c.trackedFailures, 1);
    assert.equal(f.until(), 29 * MIN);
    f.at(29 * MIN - 1);
    f.c.sweep();
    assert.equal(f.c.trackedEmails, 1);
    assert.equal(f.until(), 29 * MIN);
    f.at(29 * MIN);
    f.c.sweep();
    assert.equal(f.c.trackedEmails, 0);
  });

  it('never changes an answer: swept and unswept agree over 500 generated runs', () => {
    const next = seeded(318);
    let paused = 0;
    let open = 0;
    for (let run = 0; run < 500; run += 1) {
      const swept = fixture();
      const unswept = fixture();
      const same = (ms: number): void => {
        swept.at(ms);
        unswept.at(ms);
        swept.c.sweep();
        const answer = swept.until();
        assert.equal(answer, unswept.until(), `run ${run} at ${ms}`);
        if (answer === null) open += 1;
        else paused += 1;
      };
      let last = 0;
      for (const ms of failureTimes(next)) {
        for (let step = last; step < ms; step += 2 * MIN) same(step);
        same(ms);
        swept.failAt(ms);
        unswept.failAt(ms);
        same(ms);
        last = ms;
      }
      for (const ms of [WINDOW - 1, WINDOW, WINDOW + 1]) same(last + ms);
      assert.equal(swept.c.trackedEmails, 0);
    }
    assert.ok(paused > 500 && open > 500, `both answers occur (${paused} paused, ${open} open)`);
  });
});

describe('the same rule as the database (SKILL.md §3.15, §3.18)', () => {
  it('until() equals the real lfh.auth_cooldown_until() for 400 generated runs, each at 6 moments', async () => {
    const next = seeded(15);
    const cases: { ages: number[]; expected: number | null }[] = [];
    for (let run = 0; run < 400; run += 1) {
      const times = failureTimes(next);
      const some = times[next(times.length)]!;
      const last = times.at(-1)!;
      const moments = [some, some + WINDOW - 1, some + WINDOW, last + WINDOW - 1, last + WINDOW, last + next(16) * MIN];
      for (const moment of moments) {
        const seen = times.filter((ms) => ms <= moment);
        const f = fixture();
        f.failAt(...seen);
        f.at(moment);
        const end = f.until();
        cases.push({ ages: seen.map((ms) => moment - ms), expected: end === null ? null : end - moment });
      }
    }

    // One transaction, so now() is one moment: every case is one synthetic user whose failures are that much older
    // than now(). It is rolled back, because audit.auth_event is append-only.
    const owner = ownerPool();
    const db = await owner.connect();
    try {
      await db.query('BEGIN');
      await db.query(
        `INSERT INTO lfh.app_user (email, role, status, display_name)
         SELECT 'mirror.' || n || '@example.invalid', 'parent', 'pending_verification', 'Synthetic mirror ' || n
         FROM generate_series(0, $1::int - 1) n`,
        [cases.length],
      );
      const flat = cases.flatMap((k, n) => k.ages.map((age) => ({ n, age })));
      await db.query(
        `INSERT INTO audit.auth_event (user_id, kind, occurred_at)
         SELECT u.id, 'signin_failed', now() - v.age * interval '1 millisecond'
         FROM unnest($1::int[], $2::int[]) AS v(n, age)
         JOIN lfh.app_user u ON u.email = 'mirror.' || v.n || '@example.invalid'`,
        [flat.map((v) => v.n), flat.map((v) => v.age)],
      );
      const r = await db.query<{ n: number; left_ms: number | null }>(
        `SELECT n, (extract(epoch FROM lfh.auth_cooldown_until(u.id) - now()) * 1000)::float8 AS left_ms
         FROM generate_series(0, $1::int - 1) n
         JOIN lfh.app_user u ON u.email = 'mirror.' || n || '@example.invalid' ORDER BY n`,
        [cases.length],
      );
      assert.equal(r.rowCount, cases.length);
      const paused = r.rows.filter((row) => row.left_ms !== null).length;
      assert.ok(paused > 200 && paused < cases.length - 200, `both answers occur (${paused} of ${cases.length} paused)`);
      const different = r.rows.filter((row) => row.left_ms !== cases[row.n]!.expected);
      assert.equal(different.length, 0, `first difference: ${JSON.stringify({ ...different[0], ...cases[different[0]?.n ?? 0] })}`);
    } finally {
      await db.query('ROLLBACK');
      db.release();
      await owner.end();
    }
  });

  it('over HTTP: with failures 16, 15, 14, 13 and 2 minutes ago, an unknown email and a real account are both paused', async () => {
    const ages = [16, 15, 14, 13, 2];
    const realNow = Date.now();
    mock.timers.enable({ apis: ['setInterval', 'Date'], now: realNow - ages[0]! * MIN });
    const server = await startServer();
    const owner = ownerPool();
    try {
      for (const [i, age] of ages.entries()) {
        mock.timers.setTime(realNow - age * MIN);
        const res = await new Browser(server).signIn(EMAIL, 'synthetic wrong password 0000');
        assert.equal(res.status, i < 4 ? 401 : 429);
      }
      mock.timers.setTime(realNow);
      const account = await createAccount(owner, 'parent');
      await owner.query(
        `INSERT INTO audit.auth_event (user_id, kind, occurred_at)
         SELECT $1, 'signin_failed', now() - make_interval(mins => m) FROM unnest($2::int[]) m`,
        [account.id, ages],
      );
      const real = await new Browser(server).signIn(account.email, 'synthetic wrong password 0000');
      const unknown = await new Browser(server).signIn(EMAIL, 'synthetic wrong password 0000');
      assert.equal(real.status, 429);
      assert.equal(unknown.status, 429);
      assert.deepEqual(unknown.body, real.body);
      const waits = [real, unknown].map((res) => Number(res.headers.get('retry-after')));
      // The database's clock runs on while the API's is held still here, so allow the seconds the test itself takes.
      assert.ok(waits.every((s) => s >= 13 * 60 && s <= 13 * 60 + 30), `Retry-After ${waits.join(' and ')}`);
    } finally {
      await owner.end();
      await server.close();
    }
  });
});

describe('no password is checked during a pause (ADR 0015 Decision 2; SKILL.md §3.15)', () => {
  /** The status of each try and how many password checks it cost, for a real account and for an unknown email; and what was logged. */
  async function both(tries: (server: TestServer, email: string) => Promise<number[]>): Promise<{ statuses: number[]; checks: number; outcomes: string[] }[]> {
    const server = await startServer();
    const owner = ownerPool();
    const verify = mock.method(argon2, 'verify');
    try {
      const account = await createAccount(owner, 'parent');
      const results = [];
      for (const email of [account.email, EMAIL]) {
        verify.mock.resetCalls();
        server.logs.length = 0;
        const statuses = await tries(server, email);
        const lines = server.logs.map((line) => JSON.parse(line) as { event: string; outcome: string });
        const outcomes = lines.filter((line) => line.event === 'auth.signin').map((line) => line.outcome);
        results.push({ statuses, checks: verify.mock.callCount(), outcomes });
      }
      return results;
    } finally {
      verify.mock.restore();
      await owner.end();
      await server.close();
    }
  }
  const wrong = async (server: TestServer, email: string): Promise<number> =>
    (await new Browser(server).signIn(email, 'synthetic wrong password 0000')).status;

  it('8 tries one after the other: one check for each of the first 5, none after, also for an unknown email', async () => {
    const [real, unknown] = await both(async (server, email) => {
      const statuses: number[] = [];
      for (let i = 0; i < 8; i += 1) statuses.push(await wrong(server, email));
      return statuses;
    });
    assert.deepEqual(real, {
      statuses: [401, 401, 401, 401, 429, 429, 429, 429],
      checks: 5,
      outcomes: ['failed', 'failed', 'failed', 'failed', 'cooldown_started', 'cooldown', 'cooldown', 'cooldown'],
    });
    assert.deepEqual(unknown, real);
  });

  it('8 tries at the same moment: four get 401 and four get 429, for a real account and an unknown email', async () => {
    const [real, unknown] = await both(async (server, email) =>
      (await Promise.all(Array.from({ length: 8 }, () => wrong(server, email)))).sort((a, b) => a - b),
    );
    assert.deepEqual(real!.statuses, [401, 401, 401, 401, 429, 429, 429, 429]);
    assert.deepEqual(unknown!.statuses, real!.statuses);
    // Only the 5th starts the pause; the tries still under way are refused and don't count, or they would stretch it.
    for (const { outcomes } of [real!, unknown!]) {
      assert.equal(outcomes.filter((o) => o === 'cooldown_started').length, 1);
      assert.equal(outcomes.filter((o) => o === 'cooldown').length, 3);
    }
  });
});

describe('the clean-up in the running API', () => {
  it('one failed sign-in with an unknown email, then silence: its entry goes after 15 minutes', async () => {
    const sweep = SWEEP_SECONDS * 1000;
    mock.timers.enable({ apis: ['setInterval', 'Date'], now: START });
    const server = await startServer();
    try {
      const store = server.app.get(UnknownEmailCooldown, { strict: false });
      assert.equal((await new Browser(server).signIn(EMAIL, 'synthetic wrong password 0000')).status, 401);
      assert.equal(store.trackedEmails, 1);
      mock.timers.tick(WINDOW - sweep);
      assert.equal(store.trackedEmails, 1, 'kept until the 15 minutes are over');
      mock.timers.tick(2 * sweep);
      assert.equal(store.trackedEmails, 0, 'gone with no later request');
    } finally {
      await server.close();
    }
  });
});
