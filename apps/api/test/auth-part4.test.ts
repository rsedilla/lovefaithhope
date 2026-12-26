import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type pg from 'pg';
import { totpCode, totpStep } from '../src/auth/crypto.js';
import { IP_ATTEMPTS } from '../src/auth/limits.js';
import {
  type Account,
  Browser,
  NEW_PASSWORD,
  PASSWORD,
  createAccount,
  createUnclaimedStaff,
  latestCode,
} from './auth-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';

// Part 4 of the first staff sign-in, through the API (ADR 0044, ADR 0045; SKILL.md §3.13, §3.18; DM 1.1, §10;
// permission cases 10, 11 and 14). The first password, the authenticator set-up with the 5-minute rule, the
// first recovery codes, the count and new codes with their notice. Synthetic accounts only (SKILL.md §1.3).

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

async function events(userId: string, kind: string): Promise<number> {
  const r = await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM audit.auth_event WHERE user_id = $1 AND kind = $2', [userId, kind]);
  return r.rows[0]!.n;
}
async function notices(userId: string): Promise<number> {
  const r = await owner.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM lfh.notification WHERE recipient_user_id = $1 AND kind = 'recovery_codes_notice'",
    [userId],
  );
  return r.rows[0]!.n;
}
async function codeRows(userId: string): Promise<number> {
  const r = await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM lfh.mfa_recovery_code WHERE user_id = $1', [userId]);
  return r.rows[0]!.n;
}
/** Makes every session of the user look older (owner login; lfh_auth can't set created_at, L3). */
async function sessionsMinutesOld(userId: string, minutes: number): Promise<void> {
  await owner.query('UPDATE lfh.user_session SET created_at = now() - make_interval(mins => $2) WHERE user_id = $1', [userId, minutes]);
}

/** A staff account with a password and no authenticator: what the first password leaves. */
async function newStaff(role: 'therapist' | 'coordinator' | 'admin' = 'therapist'): Promise<Account> {
  return createAccount(owner, role, { totp: false });
}

/** Signs in with the password and starts the set-up. Returns the browser, the secret and the sealed key. */
async function startSetUp(staff: Account): Promise<{ b: Browser; secret: Buffer; sealedKey: string; setupKey: string }> {
  const b = new Browser(server);
  const signIn = await b.signIn(staff.email);
  assert.equal(signIn.status, 200);
  assert.equal(signIn.body!.stage, 'enrol');
  const start = await b.post('/auth/authenticator/start');
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const setupKey = start.body!.setupKey as string;
  return { b, secret: base32Decode(setupKey), sealedKey: start.body!.sealedKey as string, setupKey };
}

function base32Decode(text: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of text) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
const codeFor = (secret: Buffer, offset = 0): string => totpCode(secret, totpStep(Date.now()) + offset);

describe('per-IP limit on the authenticator set-up (§3.18, api-contracts part 4)', () => {
  it('start counts toward the 20 attempts per IP: sign-in plus 19 starts pass, the next start gets 429 too_many_attempts', async () => {
    const staff = await newStaff('therapist');
    const b = new Browser(server);
    assert.equal((await b.signIn(staff.email)).status, 200, 'attempt 1: sign-in');
    for (let i = 2; i <= IP_ATTEMPTS; i += 1) {
      assert.equal((await b.post('/auth/authenticator/start')).status, 200, `attempt ${i}: start`);
    }
    const refused = await b.post('/auth/authenticator/start');
    assert.equal(refused.status, 429);
    assert.equal(refused.body!.code, 'too_many_attempts');
    assert.ok(refused.headers.get('retry-after'), 'Retry-After is set');
  });
});

describe('the first password from a set_password code (ADR 0035, ADR 0044 Decision 1)', () => {
  it('saves the password, activates the account and starts no session; the next sign-in leads to the set-up', async () => {
    const staff = await createUnclaimedStaff(owner, 'therapist');
    const b = new Browser(server);
    assert.equal((await b.post('/auth/forgot-password', { email: staff.email })).status, 202);
    const code = await latestCode(owner, staff.id, 'set_password_code');
    const saved = await b.post('/auth/reset-password', { email: staff.email, code, newPassword: NEW_PASSWORD });
    assert.equal(saved.status, 204);
    assert.equal(b.cookie, null, 'no session cookie');
    assert.ok(!saved.setCookies.some((c) => /__Host-lfh_session=[^;]+;/.test(c)), 'no session is set');
    assert.equal((await owner.query('SELECT 1 FROM lfh.user_session WHERE user_id = $1', [staff.id])).rowCount, 0, 'no session row');
    const u = (
      await owner.query<{ status: string; verified: boolean; has_password: boolean }>(
        'SELECT status::text, email_verified_at IS NOT NULL AS verified, password_hash IS NOT NULL AS has_password FROM lfh.app_user WHERE id = $1',
        [staff.id],
      )
    ).rows[0]!;
    assert.deepEqual(u, { status: 'active', verified: true, has_password: true }, 'one statement set all three');
    assert.equal(await events(staff.id, 'password_set'), 1);
    assert.equal((await b.post('/auth/reset-password', { email: staff.email, code, newPassword: NEW_PASSWORD })).status, 400, 'the code is used up');

    const signIn = await b.signIn(staff.email, NEW_PASSWORD);
    assert.equal(signIn.status, 200);
    assert.equal(signIn.body!.stage, 'enrol');
  });

  it('a wrong code answers code_invalid and uses one of its 5 tries; the fifth wrong try ends the code', async () => {
    const staff = await createUnclaimedStaff(owner, 'admin');
    const b = new Browser(server);
    await b.post('/auth/forgot-password', { email: staff.email });
    const code = await latestCode(owner, staff.id, 'set_password_code');
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      const res = await new Browser(server).post('/auth/reset-password', { email: staff.email, code: wrong, newPassword: NEW_PASSWORD });
      assert.equal(res.status, 400);
      assert.equal(res.body!.code, 'code_invalid');
    }
    const late = await new Browser(server).post('/auth/reset-password', { email: staff.email, code, newPassword: NEW_PASSWORD });
    assert.equal(late.body!.code, 'code_invalid', 'the right code after 5 wrong tries is refused');
    assert.equal((await owner.query<{ s: string }>('SELECT status::text AS s FROM lfh.app_user WHERE id = $1', [staff.id])).rows[0]!.s, 'pending_verification');
  });
});

describe('authenticator set-up: the 5-minute rule (ADR 0044 Decision 2; DM §10 fresh-session tests)', () => {
  it('(a) a session under 5 minutes old enrols without the password: 10 codes once, this session verified, no notice, no recheck_failed', async () => {
    const staff = await newStaff();
    const { b, secret, setupKey } = await startSetUp(staff);
    assert.match(setupKey, /^[A-Z2-7]{32}$/, '20 random bytes as base32');
    const done = await b.post('/auth/authenticator/finish', { code: codeFor(secret), sealedKey: (await b.post('/auth/authenticator/start')).body!.sealedKey });
    // The second start made a new key: its sealed copy belongs to a different secret, so the code fails.
    assert.equal(done.status, 400);
    assert.equal(done.body!.code, 'second_factor_invalid');

    const again = await b.post('/auth/authenticator/start');
    const secret2 = base32Decode(again.body!.setupKey as string);
    const setUpCode = codeFor(secret2);
    const ok = await b.post('/auth/authenticator/finish', { code: setUpCode, sealedKey: again.body!.sealedKey });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const codes = ok.body!.codes as string[];
    assert.equal(codes.length, 10);
    assert.equal(new Set(codes).size, 10);
    for (const c of codes) {
      assert.match(c, /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/, 'XXXXX-XXXXX (Crockford)');
    }
    assert.equal((await b.get('/auth/session')).body!.stage, 'ready', 'this session is verified');
    assert.equal((await b.get('/staff/therapists')).status, 200, 'staff routes open');
    assert.equal(await codeRows(staff.id), 10);
    assert.equal(await notices(staff.id), 0, 'ADR 0045: the first set queues no notice');
    assert.equal(await events(staff.id, 'recovery_codes_replaced'), 0);
    assert.equal(await events(staff.id, 'recheck_failed'), 0);
    assert.equal(await events(staff.id, 'mfa_enrolled'), 1);
    assert.equal(await events(staff.id, 'mfa_failed'), 0, 'the wrong first code was not counted');
    const count = await b.get('/auth/recovery-codes');
    assert.deepEqual(count.body, { unused: 10, setSize: 10 });

    // The code that finished the set-up can't sign in again (time-step rule), but the next one can.
    const other = new Browser(server);
    await other.signIn(staff.email);
    const replay = await other.post('/auth/second-factor', { code: setUpCode });
    assert.equal(replay.status, 400, 'the set-up code is spent');
    const rc = await other.post('/auth/second-factor', { recoveryCode: codes[0] });
    assert.equal(rc.status, 200, 'a first recovery code signs in');
    assert.deepEqual((await other.get('/auth/recovery-codes')).body, { unused: 9, setSize: 10 }, 'the count drops by one');
  });

  it('(b) a session 6 minutes old: no password -> 400 password_required, nothing written; wrong -> password_wrong and recheck_failed; right -> enrols', async () => {
    const staff = await newStaff();
    const { b, secret, sealedKey } = await startSetUp(staff);
    await sessionsMinutesOld(staff.id, 6);
    const none = await b.post('/auth/authenticator/finish', { code: codeFor(secret), sealedKey });
    assert.equal(none.status, 400);
    assert.equal(none.body!.code, 'password_required');
    assert.equal(await events(staff.id, 'recheck_failed'), 0);
    assert.equal((await owner.query('SELECT 1 FROM lfh.staff_mfa WHERE user_id = $1', [staff.id])).rowCount, 0);

    const wrong = await b.post('/auth/authenticator/finish', { code: codeFor(secret), sealedKey, currentPassword: 'not the password at all 123' });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body!.code, 'password_wrong');
    assert.equal(await events(staff.id, 'recheck_failed'), 1, 'counts toward the cool-down');

    const ok = await b.post('/auth/authenticator/finish', { code: codeFor(secret), sealedKey, currentPassword: PASSWORD });
    assert.equal(ok.status, 200);
    assert.equal((ok.body!.codes as string[]).length, 10);
  });

  it('the page can’t make a session fresh: the decision comes from the database, not from anything sent', async () => {
    const staff = await newStaff();
    const { b, secret, sealedKey } = await startSetUp(staff);
    await sessionsMinutesOld(staff.id, 6);
    const res = await b.post('/auth/authenticator/finish', { code: codeFor(secret), sealedKey, fresh: true });
    assert.equal(res.status, 400);
    assert.equal(res.body!.code, 'validation_failed', 'no field but code, sealedKey and currentPassword');
  });

  it('5 wrong passwords start the cool-down; then even the right password and code get 429 (cooldown_refused, nothing enrolled)', async () => {
    const staff = await newStaff();
    const { b, secret, sealedKey } = await startSetUp(staff);
    await sessionsMinutesOld(staff.id, 6);
    for (let i = 0; i < 5; i += 1) {
      const res = await b.post('/auth/authenticator/finish', { code: codeFor(secret), sealedKey, currentPassword: `wrong password number ${i}` });
      assert.equal(res.status, i < 4 ? 400 : 429, `try ${i + 1}`);
    }
    assert.equal(await events(staff.id, 'lockout_started'), 1);
    const right = await b.post('/auth/authenticator/finish', { code: codeFor(secret), sealedKey, currentPassword: PASSWORD });
    assert.equal(right.status, 429);
    assert.ok(Number(right.headers.get('retry-after')) > 0);
    assert.equal(await events(staff.id, 'cooldown_refused'), 1);
    assert.equal((await b.post('/auth/authenticator/start')).status, 429, 'start reads the cool-down too');
    assert.equal(await events(staff.id, 'cooldown_refused'), 1, 'start writes no row');
    assert.equal((await owner.query('SELECT 1 FROM lfh.staff_mfa WHERE user_id = $1', [staff.id])).rowCount, 0);
  });

  it('(d) a fresh session during a cool-down is refused too (the cool-down still applies without the password)', async () => {
    const staff = await newStaff();
    const { b, secret, sealedKey } = await startSetUp(staff);
    await owner.query(
      "INSERT INTO audit.auth_event (user_id, kind, occurred_at) SELECT $1, 'signin_failed', now() - make_interval(secs => n) FROM generate_series(1, 5) n",
      [staff.id],
    );
    const res = await b.post('/auth/authenticator/finish', { code: codeFor(secret), sealedKey });
    assert.equal(res.status, 429);
    assert.equal((await owner.query('SELECT 1 FROM lfh.staff_mfa WHERE user_id = $1', [staff.id])).rowCount, 0);
  });
});

describe('authenticator set-up: the sealed key and the already-set-up answer (ADR 0044 Decision 1, Q4; A-06c)', () => {
  it('a tampered sealed key, or one from another session of the same person, gets 400 setup_expired', async () => {
    const staff = await newStaff();
    const first = await startSetUp(staff);
    const tampered = first.sealedKey.slice(0, -2) + (first.sealedKey.endsWith('AA') ? 'BB' : 'AA');
    const t = await first.b.post('/auth/authenticator/finish', { code: codeFor(first.secret), sealedKey: tampered });
    assert.equal(t.status, 400);
    assert.equal(t.body!.code, 'setup_expired');

    const second = new Browser(server);
    await second.signIn(staff.email);
    const moved = await second.post('/auth/authenticator/finish', { code: codeFor(first.secret), sealedKey: first.sealedKey });
    assert.equal(moved.status, 400);
    assert.equal(moved.body!.code, 'setup_expired', 'bound to the session that started it');
    assert.equal(await events(staff.id, 'mfa_failed'), 0);
  });

  it('set-up finished in another session: start and finish answer 409 authenticator_already_set_up; nothing is overwritten', async () => {
    const staff = await newStaff();
    const a = await startSetUp(staff);
    const b = await startSetUp(staff);
    const ok = await a.b.post('/auth/authenticator/finish', { code: codeFor(a.secret), sealedKey: a.sealedKey });
    assert.equal(ok.status, 200);
    const late = await b.b.post('/auth/authenticator/finish', { code: codeFor(b.secret, 1), sealedKey: b.sealedKey });
    assert.equal(late.status, 409);
    assert.equal(late.body!.code, 'authenticator_already_set_up');
    assert.equal((await b.b.post('/auth/authenticator/start')).body!.code, 'authenticator_already_set_up');
    assert.equal((await b.b.get('/auth/session')).body!.stage, 'second_factor', 'the other session still needs a code');
    assert.equal((await a.b.post('/auth/authenticator/start')).status, 409, 'also for the verified session');
    assert.equal(await codeRows(staff.id), 10);
  });

  it('a parent can’t start or finish a set-up (403); no session gets 401', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.signIn(parent.email);
    assert.equal((await b.post('/auth/authenticator/start')).status, 403);
    assert.equal((await b.post('/auth/authenticator/finish', { code: '123456', sealedKey: 'x' })).status, 403);
    assert.equal((await new Browser(server).post('/auth/authenticator/start')).status, 401);
  });

  it('set-up answers are never stored by a browser or a proxy (Cache-Control: no-store)', async () => {
    const staff = await newStaff();
    const { b } = await startSetUp(staff);
    const res = await b.post('/auth/authenticator/start');
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
  });
});

describe('new recovery codes (ADR 0044 Decision 3, ADR 0045)', () => {
  async function enrolled(): Promise<{ staff: Account; b: Browser; codes: string[] }> {
    const staff = await createAccount(owner, 'coordinator', { recoveryCodes: 6 });
    const b = new Browser(server);
    await b.signInFully(staff);
    return { staff, b, codes: staff.recoveryCodes };
  }

  it('always needs the password: missing -> password_required, wrong -> password_wrong; neither changes the codes or queues a notice', async () => {
    const { staff, b } = await enrolled();
    const missing = await b.post('/auth/recovery-codes', {});
    assert.equal(missing.status, 400);
    assert.equal(missing.body!.code, 'password_required');
    const wrong = await b.post('/auth/recovery-codes', { currentPassword: 'definitely not the password 9' });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body!.code, 'password_wrong');
    assert.equal(await events(staff.id, 'recheck_failed'), 1);
    assert.equal(await notices(staff.id), 0, 'a failed attempt queues none');
    assert.equal(await events(staff.id, 'recovery_codes_replaced'), 0);
    assert.deepEqual((await b.get('/auth/recovery-codes')).body, { unused: 5, setSize: 6 }, 'codes unchanged');
  });

  it('replaces the set: an old code fails at sign-in, a new one works; exactly one notice and one auth event; the count is 10 of 10', async () => {
    const { staff, b, codes: oldCodes } = await enrolled();
    const res = await b.post('/auth/recovery-codes', { currentPassword: PASSWORD });
    assert.equal(res.status, 200);
    const fresh = res.body!.codes as string[];
    assert.equal(fresh.length, 10);
    assert.equal(await notices(staff.id), 1);
    assert.equal(await events(staff.id, 'recovery_codes_replaced'), 1);
    const n = (
      await owner.query<{ payload: unknown; auth_code_id: string | null }>(
        "SELECT payload, auth_code_id FROM lfh.notification WHERE recipient_user_id = $1 AND kind = 'recovery_codes_notice'",
        [staff.id],
      )
    ).rows[0]!;
    assert.deepEqual(n, { payload: null, auth_code_id: null }, 'case 14: the payload holds nothing');
    assert.deepEqual((await b.get('/auth/recovery-codes')).body, { unused: 10, setSize: 10 });

    const old = new Browser(server);
    await old.signIn(staff.email);
    const refused = await old.post('/auth/second-factor', { recoveryCode: oldCodes[0] });
    assert.equal(refused.status, 400, 'an old code no longer works');
    const accepted = await old.post('/auth/second-factor', { recoveryCode: fresh[3]!.toLowerCase() });
    assert.equal(accepted.status, 200, 'a new code works, typed in any case');
  });

  it('two requests at the same moment: both are answered, the database keeps one set of 10, and each replacement has its notice', async () => {
    const { staff, b } = await enrolled();
    const [x, y] = await Promise.all([
      b.post('/auth/recovery-codes', { currentPassword: PASSWORD }),
      b.post('/auth/recovery-codes', { currentPassword: PASSWORD }),
    ]);
    const statuses = [x.status, y.status].sort();
    assert.ok(statuses[0] === 200, `at least one succeeds (${statuses.join(', ')})`);
    for (const s of statuses) {
      assert.ok(s === 200 || s === 429, `200, or 429 when the row stayed locked (${s})`);
    }
    const ok = statuses.filter((s) => s === 200).length;
    assert.equal(await codeRows(staff.id), 10, 'one set of 10, never 20');
    assert.equal(await notices(staff.id), ok, 'one notice per replacement');
    assert.equal(await events(staff.id, 'recovery_codes_replaced'), ok);
  });

  it('case 10: a parent gets 403 and a staff member who gave only the password gets 401 second_factor_required, for the count and new codes', async () => {
    const parent = await createAccount(owner, 'parent');
    const p = new Browser(server);
    await p.signIn(parent.email);
    assert.equal((await p.get('/auth/recovery-codes')).status, 403);
    assert.equal((await p.post('/auth/recovery-codes', { currentPassword: PASSWORD })).status, 403);
    const staff = await createAccount(owner, 'therapist');
    const s = new Browser(server);
    await s.signIn(staff.email);
    for (const res of [await s.get('/auth/recovery-codes'), await s.post('/auth/recovery-codes', { currentPassword: PASSWORD })]) {
      assert.equal(res.status, 401);
      assert.equal(res.body!.code, 'second_factor_required');
    }
    assert.equal(await notices(staff.id), 0);
    assert.equal((await new Browser(server).get('/auth/recovery-codes')).status, 401, 'case 11: no session');
  });

  it('case 11: after sign-out the same cookie reads no count and makes no codes', async () => {
    const { staff, b } = await enrolled();
    const cookie = b.cookie;
    await b.post('/auth/sign-out');
    const stale = new Browser(server);
    stale.cookie = cookie;
    assert.equal((await stale.get('/auth/recovery-codes')).status, 401);
    assert.equal((await stale.post('/auth/recovery-codes', { currentPassword: PASSWORD })).status, 401);
    assert.equal(await notices(staff.id), 0);
  });
});

describe('case 14 for part 4: no code, key, password or count in the logs (SKILL.md §10.8)', () => {
  it('set-up and new codes leave no setup key, sealed key, recovery code or password in any API log line', async () => {
    const staff = await newStaff('admin');
    const { b, secret, sealedKey, setupKey } = await startSetUp(staff);
    const first = await b.post('/auth/authenticator/finish', { code: codeFor(secret), sealedKey });
    const second = await b.post('/auth/recovery-codes', { currentPassword: PASSWORD });
    const secrets = [setupKey, sealedKey, PASSWORD, ...(first.body!.codes as string[]), ...(second.body!.codes as string[])];
    const all = server.logs.join('\n');
    for (const value of secrets) {
      assert.ok(!all.includes(value), 'a secret value reached the logs');
      assert.ok(!all.includes(value.replace('-', '')), 'a recovery code reached the logs');
    }
    assert.ok(!all.includes(staff.email), 'no email in the logs');
    const events = await owner.query<{ row: string }>(
      'SELECT row_to_json(e)::text AS row FROM audit.auth_event e WHERE user_id = $1',
      [staff.id],
    );
    for (const e of events.rows) {
      for (const value of secrets) {
        assert.ok(!e.row.includes(value), 'no secret in an auth event');
      }
    }
  });
});
