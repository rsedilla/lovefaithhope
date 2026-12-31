import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { after, before, describe, it, mock } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { ANSWER_FLOOR_MS, AnswerTime } from '../src/auth/answer-time.js';
import { AuthDb } from '../src/auth/auth-db.js';
import { UnknownEmailCooldown } from '../src/auth/limits.js';
import {
  type Account,
  type Answer,
  Browser,
  NEW_PASSWORD,
  PASSWORD,
  createAccount,
  createInvite,
  createUnclaimedStaff,
  latestCode,
  syntheticEmail,
} from './auth-kit.js';
import { ORIGIN, type TestServer, apiDbEnv, nextIp, ownerPool, startServer } from './helpers.js';

// ADR 0068 (SKILL.md §3.15): on the six signed-out routes, failed sign-ins, code requests, wrong codes and sign-up answer
// no sooner than 1 second after the request, so the time does not show whether an email has an account unless the work
// itself takes longer. Change of email (POST /auth/email) does not wait and is not tested here. Synthetic accounts only.
// Only lower bounds are measured on a clock. That something does NOT wait is shown with a wait that the test holds shut.

const WRONG = 'synthetic wrong password 0000';
const wrongFor = (code: string): string => (code === '000000' ? '111111' : '000000');

let owner: pg.Pool;
before(() => {
  owner = ownerPool();
});
after(() => owner.end());

const post = (server: TestServer, path: string, body: Record<string, unknown>): Promise<Answer> => new Browser(server).post(path, body);

const signUp = async (server: TestServer, email: string): Promise<Answer> =>
  post(server, '/auth/sign-up', { inviteCode: await createInvite(owner), displayName: 'Synthetic Answer Time', email, password: PASSWORD });

const idOf = async (email: string): Promise<string> =>
  (await owner.query<{ id: string }>('SELECT id FROM lfh.app_user WHERE email = $1', [email])).rows[0]!.id;

/** A parent who signed up and has not confirmed the email yet, with the live code. */
async function pending(server: TestServer): Promise<{ id: string; email: string; code: string }> {
  const email = syntheticEmail('pending');
  assert.equal((await signUp(server, email)).status, 202);
  const id = await idOf(email);
  return { id, email, code: await latestCode(owner, id, 'verify_email_code') };
}

/** An account with a live emailed code from "Forgot password". */
async function withResetCode(server: TestServer, account: Account, kind = 'reset_password_code'): Promise<string> {
  assert.equal((await post(server, '/auth/forgot-password', { email: account.email })).status, 202);
  return latestCode(owner, account.id, kind);
}

/** A wait that starts as usual but does not end until open() is called. */
function held(): { time: AnswerTime; waits: number[]; open: () => void } {
  const waits: number[] = [];
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => { open = resolve; });
  const time = new AnswerTime(ANSWER_FLOOR_MS, async (ms) => {
    waits.push(ms);
    await opened;
    await sleep(ms);
  });
  return { time, waits, open };
}

async function until(what: string, test: () => boolean): Promise<void> {
  for (let i = 0; !test(); i += 1) {
    assert.ok(i < 1000, `waited 10 s for: ${what}`);
    await sleep(10);
  }
}

/** The answer of a request that must not wait: if it starts a wait, this fails instead of hanging on the shut one. */
async function atOnce(waits: number[], send: () => Promise<Answer>): Promise<Answer> {
  const before = waits.length;
  let answered = false;
  const answer = send().finally(() => { answered = true; });
  await until('an answer', () => answered || waits.length > before);
  assert.equal(waits.length, before, 'it did not wait');
  return answer;
}

/** Runs fn on a server whose waits are held shut; they are opened at the end whatever happens. */
async function whileHeld(fn: (server: TestServer, h: ReturnType<typeof held>) => Promise<void>): Promise<void> {
  const h = held();
  const server = await startServer({}, h.time);
  try {
    await fn(server, h);
  } finally {
    h.open();
    await server.close();
  }
}

describe('with the real 1 second: a real account and an email with no account (§3.15, ADR 0068 Decisions 1 and 2)', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({}, new AnswerTime());
  });
  after(() => server.close());

  async function timed(send: () => Promise<Answer>): Promise<{ answer: Answer; ms: number }> {
    const start = performance.now();
    const answer = await send();
    return { answer, ms: performance.now() - start };
  }

  /** Sends the same request for both emails and checks the status and the time of each. */
  async function both(status: number, real: string, send: (email: string) => Promise<Answer>, nobody = syntheticEmail('nobody')): Promise<Answer[]> {
    const results = await Promise.all([real, nobody].map((email) => timed(() => send(email))));
    for (const [i, { answer, ms }] of results.entries()) {
      const who = i === 0 ? 'real account' : 'no account';
      assert.equal(answer.status, status, who);
      assert.ok(ms >= ANSWER_FLOOR_MS, `${who}: answered after ${ms.toFixed(1)} ms`);
    }
    assert.deepEqual(results[0]!.answer.body, results[1]!.answer.body);
    return results.map((r) => r.answer);
  }

  it('the floor is 1000 ms', () => {
    assert.equal(ANSWER_FLOOR_MS, 1000);
    assert.equal(server.app.get(AnswerTime, { strict: false }).floorMs, 1000);
  });

  it('sign-in, wrong password', async () => {
    const account = await createAccount(owner, 'parent');
    await both(401, account.email, (email) => new Browser(server).signIn(email, WRONG));
  });

  it('sign-in, an account that is not active or not confirmed', async () => {
    const disabled = await createAccount(owner, 'parent', { status: 'disabled' });
    await both(401, disabled.email, (email) => new Browser(server).signIn(email));
    const { email } = await pending(server);
    const { answer, ms } = await timed(() => new Browser(server).signIn(email));
    assert.equal(answer.body!.code, 'email_not_verified');
    assert.ok(ms >= ANSWER_FLOOR_MS, `answered after ${ms.toFixed(1)} ms`);
  });

  it('sign-in during a pause; whoever obeys Retry-After is not back too early', async () => {
    const { email: real, id } = await createAccount(owner, 'parent');
    const nobody = syntheticEmail('nobody');
    await Promise.all([real, nobody].flatMap((email) => Array.from({ length: 5 }, () => new Browser(server).signIn(email, WRONG))));
    const answers = await both(429, real, (email) => new Browser(server).signIn(email, WRONG), nobody);
    const now = Date.now();
    const ends = [
      (await owner.query<{ until: Date }>('SELECT lfh.auth_cooldown_until($1) AS until', [id])).rows[0]!.until.getTime(),
      server.app.get(UnknownEmailCooldown, { strict: false }).until(nobody)!,
    ];
    for (const [i, answer] of answers.entries()) {
      const wait = Number(answer.headers.get('retry-after'));
      assert.ok(wait > 14 * 60 && wait <= 15 * 60, `Retry-After ${wait}`);
      assert.ok(now + wait * 1000 >= ends[i]!, `Retry-After ${wait} ends before the pause`);
    }
  });

  it('forgot-password', async () => {
    const account = await createAccount(owner, 'parent');
    await both(202, account.email, (email) => post(server, '/auth/forgot-password', { email }));
    await latestCode(owner, account.id, 'reset_password_code'); // the real account did the extra work
  });

  it('verify-email/resend, and verify-email with a wrong code while the right one is live', async () => {
    const { email: real, id, code } = await pending(server);
    await both(400, real, (email) => post(server, '/auth/verify-email', { email, code: wrongFor(code) }));
    await both(202, real, (email) => post(server, '/auth/verify-email/resend', { email }));
    assert.notEqual(await latestCode(owner, id, 'verify_email_code'), code);
  });

  it('reset-password with a wrong code while the right one is live, and staff without the second factor', async () => {
    const account = await createAccount(owner, 'admin');
    const code = await withResetCode(server, account);
    await both(400, account.email, (email) => post(server, '/auth/reset-password', { email, code: wrongFor(code), newPassword: NEW_PASSWORD }));
    const { answer, ms } = await timed(() => post(server, '/auth/reset-password', { email: account.email, code, newPassword: NEW_PASSWORD }));
    assert.equal(answer.body!.code, 'second_factor_required');
    assert.ok(ms >= ANSWER_FLOOR_MS, `answered after ${ms.toFixed(1)} ms`);
  });

  it('sign-up with a live invite: a taken email and a new one', async () => {
    const { email: taken } = await createAccount(owner, 'parent');
    const fresh = syntheticEmail('fresh');
    await both(202, taken, (email) => signUp(server, email), fresh);
    await idOf(fresh); // the new one was made
  });
});

describe('what does not wait (ADR 0068 Decision 2)', () => {
  it('a right password and a right emailed code are answered while every wait is held shut', async () => {
    const setup = await startServer();
    const parent = await createAccount(owner, 'parent');
    const unclaimed = await createUnclaimedStaff(owner);
    const fresh = await pending(setup);
    const resetCode = await withResetCode(setup, parent);
    const firstCode = await withResetCode(setup, unclaimed, 'set_password_code');
    await setup.close();
    await whileHeld(async (server, { waits }) => {
      assert.equal((await atOnce(waits, () => new Browser(server).signIn(parent.email))).status, 200);
      assert.equal((await atOnce(waits, () => post(server, '/auth/verify-email', { email: fresh.email, code: fresh.code }))).status, 204);
      for (const [email, code] of [[parent.email, resetCode], [unclaimed.email, firstCode]]) {
        const answer = await atOnce(waits, () => post(server, '/auth/reset-password', { email, code, newPassword: NEW_PASSWORD }));
        assert.equal(answer.status, 204);
      }
    });
  });

  it('a body that is not valid, and the limit per internet address', async () => {
    await whileHeld(async (server, { waits }) => {
      const browser = new Browser(server);
      for (let i = 0; i < 20; i += 1) {
        assert.equal((await atOnce(waits, () => browser.post('/auth/forgot-password', { email: 'not an email' }))).status, 400);
      }
      assert.equal((await atOnce(waits, () => browser.post('/auth/forgot-password', { email: syntheticEmail('nobody') }))).status, 429);
    });
  });
});

describe('while answers wait (ADR 0068 Decision 3)', () => {
  it('no connection and no account row is held: with 7 waiting (the pool has 2), the same person signs in', async () => {
    const account = await createAccount(owner, 'parent');
    await whileHeld(async (server, { waits, open }) => {
      let answered = 0;
      const waiting = [
        ...Array.from({ length: 4 }, () => new Browser(server).signIn(account.email, WRONG)),
        post(server, '/auth/forgot-password', { email: account.email }),
        new Browser(server).signIn(syntheticEmail('nobody'), WRONG),
        signUp(server, account.email),
      ].map((p) => p.finally(() => { answered += 1; }));
      await until('7 waiting answers', () => waits.length === 7);
      assert.equal((await atOnce(waits, () => new Browser(server).signIn(account.email))).status, 200);
      await owner.query('SELECT 1 FROM lfh.app_user WHERE id = $1 FOR UPDATE NOWAIT', [account.id]);
      assert.equal(answered, 0, 'all 7 were still waiting');
      open();
      assert.deepEqual((await Promise.all(waiting)).map((a) => a.status), [401, 401, 401, 401, 202, 401, 202]);
    });
  });

  it('an unexpected error waits too, on all six signed-out routes', async () => {
    await whileHeld(async (server, { waits, open }) => {
      const fault = mock.method(server.app.get(AuthDb, { strict: false }), 'txOrBusy', () => Promise.reject(new Error('synthetic fault')));
      try {
        const email = syntheticEmail('fault');
        let answered = 0;
        const waiting = [
          new Browser(server).signIn(email),
          signUp(server, email),
          post(server, '/auth/verify-email', { email, code: '000000' }),
          post(server, '/auth/verify-email/resend', { email }),
          post(server, '/auth/forgot-password', { email }),
          post(server, '/auth/reset-password', { email, code: '000000', newPassword: NEW_PASSWORD }),
        ].map((p) => p.finally(() => { answered += 1; }));
        await until('6 waiting errors', () => waits.length === 6);
        assert.equal(answered, 0);
        open();
        for (const answer of await Promise.all(waiting)) {
          assert.equal(answer.status, 500);
          assert.equal(answer.body!.code, 'internal_error');
        }
      } finally {
        fault.mock.restore();
      }
    });
  });

  it('a normal shutdown sends the waiting answer before it ends', async () => {
    const h = held();
    const server = await startServer({}, h.time);
    let closing: Promise<void> | undefined;
    try {
      const waiting = new Browser(server).signIn(syntheticEmail('nobody'), WRONG);
      await until('the waiting answer', () => h.waits.length === 1);
      let closed = false;
      closing = server.close().then(() => { closed = true; });
      await sleep(100);
      assert.equal(closed, false, 'the shutdown waits for the answer');
      h.open();
      assert.equal((await waiting).status, 401);
    } finally {
      h.open();
      await (closing ?? server.close());
    }
  });

  it('a sender who leaves early causes no error', async () => {
    await whileHeld(async (server, { waits, open }) => {
      const leave = new AbortController();
      const gone = fetch(`${server.base}/auth/sign-in`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'X-Forwarded-For': nextIp() },
        body: JSON.stringify({ email: syntheticEmail('nobody'), password: WRONG }),
        signal: leave.signal,
      });
      await until('the waiting answer', () => waits.length === 1);
      leave.abort();
      await assert.rejects(gone, { name: 'AbortError' });
      open();
      // This one starts later, so when it is answered the first one's wait is over too.
      assert.equal((await new Browser(server).signIn(syntheticEmail('nobody'), WRONG)).status, 401);
      assert.deepEqual(server.logs.filter((line) => line.includes('"level":"error"')), []);
    });
  });
});

describe('AnswerTime', () => {
  it('looks again when a timer fires early', async () => {
    let sleeps = 0;
    const time = new AnswerTime(60, (ms) => {
      sleeps += 1;
      return sleep(sleeps === 1 ? ms / 2 : ms);
    });
    const start = performance.now();
    assert.equal(await time.holdAll(() => Promise.resolve('done')), 'done');
    assert.ok(performance.now() - start >= 60);
    assert.ok(sleeps >= 2);
  });

  it('adds nothing when the work itself took longer (ADR 0068 Decision 5)', async () => {
    const wait = mock.fn(() => Promise.resolve());
    const time = new AnswerTime(20, wait);
    await time.holdAll(() => sleep(40));
    await assert.rejects(time.holdErrors(() => sleep(40).then(() => Promise.reject(new Error('synthetic')))), /synthetic/);
    assert.equal(wait.mock.callCount(), 0);
  });
});

describe('the app as main.ts starts it (ADR 0068 Decision 4)', () => {
  it('waits the full 1 second', async () => {
    const probe = createServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const { port } = probe.address() as AddressInfo;
    probe.close();
    const main = spawn(process.execPath, [fileURLToPath(new URL('../src/main.js', import.meta.url))], {
      env: {
        ...process.env,
        ...apiDbEnv(),
        APP_ENV: 'test',
        LFH_ACCOUNTS: 'on',
        MAIL_TRANSPORT: 'memory',
        PUBLIC_ORIGIN: ORIGIN,
        MAIL_FROM: 'Love Faith Hope <notify@example.invalid>',
        CLINIC_INBOX: 'clinic.inbox@example.invalid',
        TRUST_PROXY_HOPS: '1',
        PORT: String(port),
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      let listening = false;
      for await (const line of createInterface({ input: main.stdout })) {
        listening = line.includes('startup.listening');
        if (listening) break;
      }
      assert.ok(listening, 'main.ts started');
      const start = performance.now();
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/auth/forgot-password`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: syntheticEmail('nobody') }),
      });
      const ms = performance.now() - start;
      assert.equal(res.status, 202);
      assert.ok(ms >= 1000, `answered after ${ms.toFixed(1)} ms`);
    } finally {
      if (main.exitCode === null) {
        main.kill();
        await once(main, 'exit');
      }
    }
  });
});
