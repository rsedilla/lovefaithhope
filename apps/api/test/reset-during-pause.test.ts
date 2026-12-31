import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import {
  type Account,
  type Answer,
  Browser,
  NEW_PASSWORD,
  PASSWORD,
  createAccount,
  createInvite,
  createUnclaimedStaff,
  currentTotp,
  latestCode,
  syntheticEmail,
} from './auth-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';

// ADR 0067 (SKILL.md §3.15, §3.18): during a cool-down only the right emailed code shows it on reset-password, and an
// account whose row is locked answers there, and on verify-email, like an email with no account. Synthetic accounts.

let server: TestServer;
let owner: pg.Pool;

before(async () => {
  server = await startServer();
  owner = ownerPool();
});
after(async () => {
  await owner.end();
  await server.close();
});

/** Everything a caller can see of an answer, minus what changes on every request. */
function seen(a: Answer): unknown {
  const headers = [...a.headers.entries()].filter(([name]) => name !== 'date' && name !== 'x-request-id').sort(([x], [y]) => x.localeCompare(y));
  return { status: a.status, body: a.body, headers, cookies: a.setCookies };
}

const post = (path: string, body: Record<string, unknown>): Promise<Answer> => new Browser(server).post(path, body);
const reset = (email: string, code: string, second: Record<string, string> = {}): Promise<Answer> =>
  post('/auth/reset-password', { email, code, newPassword: NEW_PASSWORD, ...second });
const wrongFor = (code: string): string => (code === '000000' ? '111111' : '000000');

const KINDS = {
  parent: { make: () => createAccount(owner, 'parent'), code: 'reset_password_code' },
  'staff member': { make: () => createAccount(owner, 'admin'), code: 'reset_password_code' },
  'staff member with no password yet': { make: () => createUnclaimedStaff(owner), code: 'set_password_code' },
} as const;
type Kind = keyof typeof KINDS;
const EVERY_KIND = Object.keys(KINDS) as Kind[];

/** A new account of this kind and the live code "Forgot password" sent it. */
async function withCode(kind: Kind): Promise<{ account: Account; code: string }> {
  const account = await KINDS[kind].make();
  assert.equal((await post('/auth/forgot-password', { email: account.email })).status, 202);
  return { account, code: await latestCode(owner, account.id, KINDS[kind].code) };
}

/** Five wrong passwords through the API: the pause anyone can start, with or without an account. */
async function startPause(email: string): Promise<void> {
  for (let i = 1; i <= 5; i += 1) {
    assert.equal((await new Browser(server).signIn(email, 'synthetic wrong password 0000')).status, i < 5 ? 401 : 429);
  }
}

/** Failed sign-ins with a chosen age, on the owner login (no API login can set the time). */
async function addFailures(userId: string, n: number, ageSeconds: number): Promise<void> {
  await owner.query(
    `INSERT INTO audit.auth_event (user_id, kind, occurred_at)
     SELECT $1, 'signin_failed', now() - make_interval(secs => $3) FROM generate_series(1, $2)`,
    [userId, n, ageSeconds],
  );
}

async function pauseEnd(userId: string): Promise<number | null> {
  const r = await owner.query<{ until: Date | null }>('SELECT lfh.auth_cooldown_until($1) AS until', [userId]);
  return r.rows[0]!.until?.getTime() ?? null;
}

interface State {
  attempts: number;
  live: boolean;
  password: string | null;
  status: string;
  totp_step: string | null;
  recovery_used: number;
}
async function state(userId: string): Promise<State> {
  const r = await owner.query<State>(
    `SELECT c.attempts, c.consumed_at IS NULL AS live, u.password_hash AS password, u.status::text AS status,
            m.last_used_step::text AS totp_step,
            (SELECT count(*)::int FROM lfh.mfa_recovery_code k WHERE k.user_id = u.id AND k.used_at IS NOT NULL) AS recovery_used
     FROM lfh.app_user u
     JOIN lfh.auth_code c ON c.user_id = u.id
     LEFT JOIN lfh.staff_mfa m ON m.user_id = u.id
     WHERE u.id = $1 ORDER BY c.created_at DESC, c.id DESC LIMIT 1`,
    [userId],
  );
  return r.rows[0]!;
}

/** How many auth events of each kind the account has. */
async function eventCounts(userId: string): Promise<Record<string, number>> {
  const r = await owner.query<{ kind: string; n: number }>(
    'SELECT kind::text AS kind, count(*)::int AS n FROM audit.auth_event WHERE user_id = $1 GROUP BY kind',
    [userId],
  );
  return Object.fromEntries(r.rows.map((row) => [row.kind, row.n]));
}

describe('a wrong emailed code during a cool-down (ADR 0067 Decisions 1 to 3)', () => {
  for (const kind of EVERY_KIND) {
    it(`a ${kind} answers exactly like an email with no account, from the 1st wrong code to the 6th`, async () => {
      const { account, code } = await withCode(kind);
      const nobody = syntheticEmail('nobody');
      assert.equal((await post('/auth/forgot-password', { email: nobody })).status, 202);
      await startPause(account.email);
      await startPause(nobody);
      const before = await state(account.id);
      const end = await pauseEnd(account.id);
      assert.ok(end, 'setup: the account is paused');
      for (let i = 1; i <= 6; i += 1) {
        const real = await reset(account.email, wrongFor(code));
        const unknown = await reset(nobody, wrongFor(code));
        assert.equal(real.status, 400, `try ${i}`);
        assert.equal(real.body!.code, 'code_invalid', `try ${i}`);
        assert.equal(real.headers.get('retry-after'), null, `try ${i}`);
        assert.deepEqual(seen(real), seen(unknown), `try ${i}`);
        assert.deepEqual(await state(account.id), { ...before, attempts: Math.min(i, 5) }, `try ${i}: one try used, nothing else`);
      }
      const events = await eventCounts(account.id);
      assert.equal(events.code_failed, 5);
      assert.equal(events.cooldown_refused, undefined);
      assert.equal(await pauseEnd(account.id), end, 'the pause is not longer');
      // Its 5 tries are gone, so now the right code looks like no account too.
      assert.deepEqual(seen(await reset(account.email, code)), seen(await reset(nobody, code)));
    });
  }

  it('wrong emailed codes never start a cool-down, not even after 4 failed sign-ins', async () => {
    const { account, code } = await withCode('parent');
    await addFailures(account.id, 4, 60);
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await reset(account.email, wrongFor(code))).body!.code, 'code_invalid');
    }
    assert.equal((await eventCounts(account.id)).code_failed, 5);
    assert.equal(await pauseEnd(account.id), null);
  });
});

describe('the right emailed code during a cool-down (ADR 0067 Decisions 1 to 3)', () => {
  it('answers "too many attempts" with the wait and changes nothing; the same code works once the cool-down is over', async () => {
    const LEFT = 8; // seconds of cool-down left when the tries start; it then really runs out
    const people = [];
    for (const kind of EVERY_KIND) people.push({ kind, ...(await withCode(kind)) });
    for (const { account } of people) await addFailures(account.id, 5, 15 * 60 - LEFT);

    for (const { kind, account, code } of people) {
      const before = await state(account.id);
      const seconds: Record<string, string>[] = [{}];
      if (kind === 'staff member') {
        const right = currentTotp(account);
        seconds.push({ totpCode: right }, { totpCode: wrongFor(right) }, { recoveryCode: account.recoveryCodes[0]! }, { recoveryCode: 'ABCDE12345' });
      }
      for (const second of seconds) {
        const label = `${kind}, ${Object.keys(second)[0] ?? 'emailed code only'}`;
        const res = await reset(account.email, code, second);
        assert.equal(res.status, 429, label);
        assert.equal(res.body!.code, 'too_many_attempts', label);
        const wait = Number(res.headers.get('retry-after'));
        assert.ok(wait >= 1 && wait <= LEFT, `${label}: Retry-After ${wait}`);
      }
      assert.deepEqual(await state(account.id), before, `${kind}: password, code, tries, authenticator and recovery codes as before`);
      const { code_sent, ...events } = await eventCounts(account.id);
      assert.equal(code_sent, 1);
      assert.deepEqual(events, { signin_failed: 5, cooldown_refused: seconds.length }, kind);
    }

    const last = people.at(-1)!.account.id;
    for (let i = 0; (await pauseEnd(last)) !== null; i += 1) {
      assert.ok(i < 100, 'the cool-down ends');
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    for (const { kind, account, code } of people) {
      const res = await reset(account.email, code, kind === 'staff member' ? { totpCode: currentTotp(account) } : {});
      assert.equal(res.status, 204, kind);
      assert.equal((await new Browser(server).signIn(account.email, NEW_PASSWORD)).status, 200, kind);
    }
  });
});

describe('an account row locked for over 2 s (ADR 0067 Decision 4)', () => {
  /** Runs the request while another connection holds the account row. */
  async function whileLocked(userId: string, request: () => Promise<Answer>): Promise<Answer> {
    const holder = await owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM lfh.app_user WHERE id = $1 FOR UPDATE', [userId]);
      return await request();
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  }

  /** The right code: like no account while the row is locked, with nothing written; then it works. */
  async function check(userId: string, email: string, send: (to: string) => Promise<Answer>): Promise<void> {
    const before = [await state(userId), await eventCounts(userId)];
    const res = await whileLocked(userId, () => send(email));
    assert.equal(res.status, 400);
    assert.equal(res.body!.code, 'code_invalid');
    assert.equal(res.headers.get('retry-after'), null);
    assert.deepEqual(seen(res), seen(await send(syntheticEmail('nobody'))));
    assert.deepEqual([await state(userId), await eventCounts(userId)], before, 'nothing written');
    assert.equal((await send(email)).status, 204, 'the same code works afterwards');
  }

  for (const kind of EVERY_KIND) {
    it(`reset-password, a ${kind}: like an email with no account, and nothing is written`, async () => {
      const { account, code } = await withCode(kind);
      const second: Record<string, string> = kind === 'staff member' ? { recoveryCode: account.recoveryCodes[0]! } : {};
      await check(account.id, account.email, (to) => reset(to, code, second));
    });
  }

  it('verify-email: like an email with no account, and nothing is written', async () => {
    const email = syntheticEmail('verifybusy');
    const inviteCode = await createInvite(owner);
    assert.equal((await post('/auth/sign-up', { inviteCode, displayName: 'Synthetic Verify Busy', email, password: PASSWORD })).status, 202);
    const { id } = (await owner.query<{ id: string }>('SELECT id FROM lfh.app_user WHERE email = $1', [email])).rows[0]!;
    const code = await latestCode(owner, id, 'verify_email_code');
    await check(id, email, (to) => post('/auth/verify-email', { email: to, code }));
  });
});
