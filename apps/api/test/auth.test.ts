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
import { ORIGIN, TEST_KEYS, type TestServer, ownerPool, startServer } from './helpers.js';
import { hmac } from '../src/auth/crypto.js';

// Sign-in, second factor, sessions, codes, reset, change of email and invites, through HTTP to /api/v1
// (SKILL.md §3; DM 1.1). Synthetic accounts only. The permission suite cases are in permissions-auth.test.ts.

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
  const r = await owner.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM audit.auth_event WHERE user_id = $1 AND kind = $2',
    [userId, kind],
  );
  return r.rows[0]!.n;
}

async function queued(userId: string, kind: string): Promise<number> {
  const r = await owner.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM lfh.notification WHERE recipient_user_id = $1 AND kind = $2',
    [userId, kind],
  );
  return r.rows[0]!.n;
}

describe('sign-in and the session cookie (§3.7, §3.8)', () => {
  it('a parent signs in and gets a __Host- cookie that is HttpOnly, Secure and SameSite=Strict', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    const res = await b.signIn(parent.email);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { stage: 'ready', area: 'portal' });
    const cookie = res.setCookies.find((c) => c.startsWith('__Host-lfh_session='));
    assert.ok(cookie);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) {
      assert.ok(cookie.includes(part), part);
    }
    assert.doesNotMatch(cookie, /Domain=/i);
    assert.equal(res.headers.get('cache-control'), 'no-store');

    const session = await b.get('/auth/session');
    assert.equal(session.status, 200);
    assert.deepEqual(session.body, {
      stage: 'ready',
      area: 'portal',
      displayName: parent.displayName,
      email: parent.email,
      role: 'parent',
    });
    const me = await b.get('/portal/me');
    assert.deepEqual(me.body, { linked: false });
  });

  it('the database keeps only the SHA-256 of the session ID', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.signIn(parent.email);
    const r = await owner.query<{ id_hash: Buffer }>('SELECT id_hash FROM lfh.user_session WHERE user_id = $1', [parent.id]);
    assert.equal(r.rowCount, 1);
    assert.equal(r.rows[0]!.id_hash.length, 32);
    assert.ok(!r.rows[0]!.id_hash.toString('latin1').includes(b.cookie!));
  });

  it('a wrong password and an unknown email get the same answer', async () => {
    const parent = await createAccount(owner, 'parent');
    const wrong = await new Browser(server).signIn(parent.email, 'synthetic wrong password 0000');
    const unknown = await new Browser(server).signIn(syntheticEmail('nobody'), 'synthetic wrong password 0000');
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.deepEqual(wrong.body, unknown.body);
    assert.equal(wrong.body!.code, 'sign_in_failed');
  });

  it('a state-changing request from another origin, or not JSON, is refused (§3.12)', async () => {
    const parent = await createAccount(owner, 'parent');
    const body = JSON.stringify({ email: parent.email, password: PASSWORD });
    const foreign = await fetch(`${server.base}/auth/sign-in`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(foreign.status, 403);
    const form = await fetch(`${server.base}/auth/sign-in`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `email=${encodeURIComponent(parent.email)}`,
    });
    assert.equal(form.status, 415);
  });

  it('signing in replaces the browser’s previous session (DM 1.1 M3)', async () => {
    const a = await createAccount(owner, 'parent');
    const b2 = await createAccount(owner, 'parent');
    const browser = new Browser(server);
    await browser.signIn(a.email);
    const first = browser.cookie;
    await browser.signIn(b2.email);
    assert.notEqual(browser.cookie, first);
    const r = await owner.query('SELECT 1 FROM lfh.user_session WHERE user_id = $1', [a.id]);
    assert.equal(r.rowCount, 0);
  });

  it('a disabled account can’t sign in, with the same answer as a wrong password', async () => {
    const parent = await createAccount(owner, 'parent', { status: 'disabled' });
    const res = await new Browser(server).signIn(parent.email);
    assert.equal(res.status, 401);
    assert.equal(res.body!.code, 'sign_in_failed');
  });

  it('session lifetimes follow the settings: parent 30 days idle, staff 12 hours idle (§3.9)', async () => {
    const parent = await createAccount(owner, 'parent');
    const staff = await createAccount(owner, 'therapist');
    await new Browser(server).signIn(parent.email);
    await new Browser(server).signIn(staff.email);
    const r = await owner.query<{ user_id: string; idle_h: number; abs_h: number }>(
      `SELECT user_id, round(extract(epoch FROM idle_expires_at - created_at) / 3600)::int AS idle_h,
              round(extract(epoch FROM absolute_expires_at - created_at) / 3600)::int AS abs_h
       FROM lfh.user_session WHERE user_id = ANY($1)`,
      [[parent.id, staff.id]],
    );
    const by = new Map(r.rows.map((row) => [row.user_id, row]));
    assert.deepEqual([by.get(parent.id)!.idle_h, by.get(parent.id)!.abs_h], [720, 2160]);
    assert.deepEqual([by.get(staff.id)!.idle_h, by.get(staff.id)!.abs_h], [12, 168]);
  });
});

describe('staff second factor (§3.13, §3.14)', () => {
  it('staff reach nothing until the authenticator code is given', async () => {
    const staff = await createAccount(owner, 'coordinator');
    const b = new Browser(server);
    const first = await b.signIn(staff.email);
    assert.deepEqual(first.body, { stage: 'second_factor', area: 'staff' });
    const blocked = await b.get('/staff/therapists');
    assert.equal(blocked.status, 401);
    assert.equal(blocked.body!.code, 'second_factor_required');
    const session = await b.get('/auth/session');
    assert.equal(session.body!.stage, 'second_factor');

    const ok = await b.post('/auth/second-factor', { code: currentTotp(staff) });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body, { stage: 'ready', area: 'staff' });
    const open = await b.get('/staff/therapists');
    assert.equal(open.status, 200);
    assert.ok(Array.isArray(open.body!.therapists));
    // The "Today" route is gone with its page (ADR 0056 Decision 5): it answers as any unknown route.
    assert.equal((await b.get('/staff/today')).status, 404);
  });

  it('a wrong code gets the clock hint; a used code can’t be used again', async () => {
    const staff = await createAccount(owner, 'therapist');
    const b = new Browser(server);
    await b.signIn(staff.email);
    const code = currentTotp(staff);
    const wrong = await b.post('/auth/second-factor', { code: code === '000000' ? '111111' : '000000' });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body!.code, 'code_invalid');
    assert.match(String(wrong.body!.detail), /sets its time automatically/);
    assert.equal((await b.post('/auth/second-factor', { code })).status, 200);

    const again = new Browser(server);
    await again.signIn(staff.email);
    const replay = await again.post('/auth/second-factor', { code });
    assert.equal(replay.status, 400, 'same time-step refused (replay)');
  });

  it('a recovery code works once; typed in lower case with spaces it still works', async () => {
    const staff = await createAccount(owner, 'admin');
    const code = staff.recoveryCodes[0]!;
    const typed = `${code.slice(0, 5).toLowerCase()} ${code.slice(5).toLowerCase()}`;
    const b = new Browser(server);
    await b.signIn(staff.email);
    assert.equal((await b.post('/auth/second-factor', { recoveryCode: typed })).status, 200);
    assert.equal(await events(staff.id, 'recovery_code_used'), 1);

    const b2 = new Browser(server);
    await b2.signIn(staff.email);
    assert.equal((await b2.post('/auth/second-factor', { recoveryCode: code })).status, 400);
  });

  it('code and recovery code together, or neither, is refused', async () => {
    const staff = await createAccount(owner, 'therapist');
    const b = new Browser(server);
    await b.signIn(staff.email);
    assert.equal((await b.post('/auth/second-factor', {})).status, 400);
    assert.equal(
      (await b.post('/auth/second-factor', { code: currentTotp(staff), recoveryCode: staff.recoveryCodes[0] })).status,
      400,
    );
  });

  it('a parent has no second step: the route refuses them', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.signIn(parent.email);
    const res = await b.post('/auth/second-factor', { code: '123456' });
    assert.equal(res.status, 403);
  });

  it('staff with no authenticator set up are at stage enrol and reach nothing (enrolment comes later)', async () => {
    const staff = await createAccount(owner, 'therapist', { totp: false });
    const b = new Browser(server);
    const res = await b.signIn(staff.email);
    assert.deepEqual(res.body, { stage: 'enrol', area: 'staff' });
    assert.equal((await b.get('/staff/therapists')).status, 401);
    assert.equal((await b.post('/auth/second-factor', { code: '123456' })).status, 403);
  });
});

describe('cool-down after wrong tries (ADR 0015; SKILL.md §3.18)', () => {
  it('5 wrong passwords in 15 minutes pause sign-in; the right password is refused during it', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    for (let i = 1; i <= 4; i += 1) {
      assert.equal((await b.signIn(parent.email, `synthetic wrong password ${i}000`)).status, 401);
    }
    const fifth = await b.signIn(parent.email, 'synthetic wrong password 5000');
    assert.equal(fifth.status, 429);
    assert.equal(fifth.body!.code, 'too_many_attempts');
    const retry = Number(fifth.headers.get('retry-after'));
    assert.ok(retry > 800 && retry <= 900, `Retry-After ${retry}`);
    assert.equal(await events(parent.id, 'lockout_started'), 1);

    const right = await b.signIn(parent.email);
    assert.equal(right.status, 429);
    assert.equal(b.cookie, null, 'no session made');
    assert.equal(await events(parent.id, 'cooldown_refused'), 1);
    assert.equal(await events(parent.id, 'signin_failed'), 5, 'refusals don’t count as failures');
  });

  it('an unknown email gets the same pause after 5 tries, so the answer reveals no account', async () => {
    const email = syntheticEmail('ghost');
    const b = new Browser(server);
    for (let i = 1; i <= 4; i += 1) {
      assert.equal((await b.signIn(email, `synthetic wrong password ${i}000`)).status, 401);
    }
    const fifth = await b.signIn(email, 'synthetic wrong password 5000');
    assert.equal(fifth.status, 429, 'the 5th failure starts the pause, as for a real account');
    const retry = Number(fifth.headers.get('retry-after'));
    assert.ok(retry > 800 && retry <= 900, `Retry-After ${retry}`);
    const sixth = await b.signIn(email, 'synthetic wrong password 6000');
    assert.equal(sixth.status, 429);
  });

  it('a real account and an unknown email answer alike from the 1st wrong password to the 7th', async () => {
    const parent = await createAccount(owner, 'parent');
    const real = new Browser(server);
    const ghost = new Browser(server);
    const email = syntheticEmail('ghost');
    const varies = ['date', 'retry-after', 'x-request-id'];
    const headers = (a: Answer): [string, string][] => [...a.headers].filter(([name]) => !varies.includes(name));
    for (let i = 1; i <= 7; i += 1) {
      const a = await real.signIn(parent.email, `synthetic wrong password ${i}000`);
      const b = await ghost.signIn(email, `synthetic wrong password ${i}000`);
      assert.equal(a.status, i < 5 ? 401 : 429, `try ${i}`);
      assert.equal(b.status, a.status, `try ${i}`);
      assert.deepEqual(b.body, a.body, `try ${i}`);
      assert.deepEqual(headers(b), headers(a), `try ${i}`);
      const [waitA, waitB] = [a, b].map((r) => r.headers.get('retry-after'));
      assert.equal(waitB === null, waitA === null, `try ${i}`);
      assert.ok(Math.abs(Number(waitA) - Number(waitB)) <= 5, `try ${i}: Retry-After ${waitA} and ${waitB}`);
    }
  });

  it('wrong authenticator codes count too; during the pause even the right code is refused', async () => {
    const staff = await createAccount(owner, 'therapist');
    const b = new Browser(server);
    await b.signIn(staff.email);
    const good = currentTotp(staff);
    const bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1) {
      assert.equal((await b.post('/auth/second-factor', { code: bad })).status, 400);
    }
    assert.equal((await b.post('/auth/second-factor', { code: bad })).status, 429);
    assert.equal((await b.post('/auth/second-factor', { code: good })).status, 429);
    assert.equal((await b.post('/auth/second-factor', { recoveryCode: staff.recoveryCodes[0] })).status, 429);
    const r = await owner.query('SELECT 1 FROM lfh.user_session WHERE user_id = $1 AND mfa_verified_at IS NOT NULL', [
      staff.id,
    ]);
    assert.equal(r.rowCount, 0);
  });

  it('an account row locked by another attempt for over 2 s is answered like a cool-down and writes nothing', async () => {
    const parent = await createAccount(owner, 'parent');
    const holder = await owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM lfh.app_user WHERE id = $1 FOR UPDATE', [parent.id]);
      const res = await new Browser(server).signIn(parent.email);
      assert.equal(res.status, 429);
      assert.equal(res.body!.code, 'too_many_attempts');
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
    const r = await owner.query('SELECT 1 FROM audit.auth_event WHERE user_id = $1', [parent.id]);
    assert.equal(r.rowCount, 0);
  });
});

describe('per-IP limit (§3.18)', () => {
  it('the 21st attempt from one IP in 15 minutes is refused before anything is checked', async () => {
    const b = new Browser(server);
    const email = syntheticEmail('iplimit');
    for (let i = 0; i < 20; i += 1) {
      const res = await b.post('/auth/forgot-password', { email });
      assert.equal(res.status, 202, `attempt ${i + 1}`);
    }
    const res = await b.post('/auth/forgot-password', { email });
    assert.equal(res.status, 429);
    assert.equal(res.body!.code, 'too_many_attempts');
  });
});

describe('parent sign-up with an invite, email check, and linking (§3.2, §3.5, §3.21)', () => {
  it('invite code, sign-up, verify, sign in, redeem: the account is linked', async () => {
    const invite = await createInvite(owner);
    const email = syntheticEmail('newparent');
    const b = new Browser(server);
    const signUp = await b.post('/auth/sign-up', {
      inviteCode: invite,
      displayName: 'Synthetic New Parent',
      email,
      password: PASSWORD,
    });
    assert.equal(signUp.status, 202);
    assert.deepEqual(signUp.body, { status: 'accepted' });
    const user = (await owner.query<{ id: string; status: string }>('SELECT id, status FROM lfh.app_user WHERE email = $1', [email]))
      .rows[0]!;
    assert.equal(user.status, 'pending_verification');

    const early = await b.signIn(email);
    assert.equal(early.status, 403);
    assert.equal(early.body!.code, 'email_not_verified');

    const code = await latestCode(owner, user.id, 'verify_email_code');
    const wrong = await b.post('/auth/verify-email', { email, code: code === '000000' ? '111111' : '000000' });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body!.code, 'code_invalid');
    assert.equal((await b.post('/auth/verify-email', { email, code })).status, 204);
    assert.equal((await b.post('/auth/verify-email', { email, code })).status, 400, 'a code works once');

    assert.equal((await b.signIn(email)).status, 200);
    assert.deepEqual((await b.get('/portal/me')).body, { linked: false });
    const linked = await b.post('/auth/invite', { inviteCode: invite.toLowerCase() });
    assert.equal(linked.status, 200);
    assert.deepEqual(linked.body, { result: 'linked' });
    assert.deepEqual((await b.get('/portal/me')).body, { linked: true });
  });

  it('sign-up with a valid invite and an email that already has an account answers the same 202 and sends nothing (§3.15)', async () => {
    const existing = await createAccount(owner, 'parent');
    const res = await new Browser(server).post('/auth/sign-up', {
      inviteCode: await createInvite(owner),
      displayName: 'Synthetic Someone',
      email: existing.email,
      password: PASSWORD,
    });
    assert.equal(res.status, 202);
    assert.deepEqual(res.body, { status: 'accepted' });
    assert.equal(await queued(existing.id, 'verify_email_code'), 0);
  });

  it('sign-up needs an invite code of the right shape, and a password of 15+ characters not on the breached list', async () => {
    const base = { inviteCode: 'ABCDE12345', displayName: 'Synthetic P', email: syntheticEmail('p'), password: PASSWORD };
    const noInvite = await new Browser(server).post('/auth/sign-up', { ...base, inviteCode: 'short' });
    assert.equal(noInvite.status, 400);
    assert.deepEqual(noInvite.body!.errors, [{ field: 'inviteCode', code: 'invite_code_format' }]);
    const missing = await new Browser(server).post('/auth/sign-up', { ...base, inviteCode: undefined });
    assert.equal(missing.status, 400);
    const short = await new Browser(server).post('/auth/sign-up', { ...base, password: 'fourteen chars' });
    assert.deepEqual(short.body!.errors, [{ field: 'password', code: 'too_short' }]);
    const breached = await new Browser(server).post('/auth/sign-up', { ...base, password: '000000000000000' });
    assert.deepEqual(breached.body!.errors, [{ field: 'password', code: 'breached' }]);
  });

  it('a new code replaces the old one; 5 wrong tries end a code', async () => {
    const invite = await createInvite(owner);
    const email = syntheticEmail('codes');
    const b = new Browser(server);
    await b.post('/auth/sign-up', { inviteCode: invite, displayName: 'Synthetic C', email, password: PASSWORD });
    const id = (await owner.query<{ id: string }>('SELECT id FROM lfh.app_user WHERE email = $1', [email])).rows[0]!.id;
    const first = await latestCode(owner, id, 'verify_email_code');
    assert.equal((await b.post('/auth/verify-email/resend', { email })).status, 202);
    const second = await latestCode(owner, id, 'verify_email_code');
    if (first !== second) {
      assert.equal((await b.post('/auth/verify-email', { email, code: first })).status, 400, 'old code is dead');
    }
    for (let i = 0; i < 5; i += 1) {
      const bad = second === '000000' ? '111111' : '000000';
      await b.post('/auth/verify-email', { email, code: bad });
    }
    assert.equal((await b.post('/auth/verify-email', { email, code: second })).status, 400, 'ended after 5 tries');
  });

  it('ADR 0027: sign-up with a made-up invite code is refused and makes no account and sends nothing', async () => {
    const email = syntheticEmail('madeup');
    const res = await new Browser(server).post('/auth/sign-up', {
      inviteCode: 'ZZZZZ99999',
      displayName: 'Synthetic Made Up',
      email,
      password: PASSWORD,
    });
    assert.equal(res.status, 400);
    assert.equal(res.body!.code, 'invite_invalid');
    assert.deepEqual(res.body!.errors, [{ field: 'inviteCode', code: 'invite_invalid' }]);
    const r = await owner.query('SELECT 1 FROM lfh.app_user WHERE email = $1', [email]);
    assert.equal(r.rowCount, 0, 'no account');
  });

  it('ADR 0027: every reason a code fails gets the same answer, and none makes an account or uses an invite up', async () => {
    const recorded = syntheticEmail('recorded');
    const codes: Record<string, string> = {
      'made up': 'YYYYY88888',
      used: await createInvite(owner, { state: 'used' }),
      expired: await createInvite(owner, { state: 'expired' }),
      voided: await createInvite(owner, { state: 'voided' }),
      'another email': await createInvite(owner, { contactEmail: recorded }),
    };
    const invitesBefore = (await owner.query<{ s: string }>("SELECT md5(string_agg(i::text, '|' ORDER BY i.id)) AS s FROM lfh.link_invite i")).rows[0]!.s;
    const answers = new Set<string>();
    for (const [reason, inviteCode] of Object.entries(codes)) {
      const email = syntheticEmail('reason');
      const res = await new Browser(server).post('/auth/sign-up', { inviteCode, displayName: 'Synthetic R', email, password: PASSWORD });
      assert.equal(res.status, 400, reason);
      answers.add(JSON.stringify(res.body));
      assert.equal((await owner.query('SELECT 1 FROM lfh.app_user WHERE email = $1', [email])).rowCount, 0, `${reason}: no account`);
    }
    assert.equal(answers.size, 1, 'one answer for every reason');
    assert.equal(JSON.parse([...answers][0]!).code, 'invite_invalid');
    const invitesAfter = (await owner.query<{ s: string }>("SELECT md5(string_agg(i::text, '|' ORDER BY i.id)) AS s FROM lfh.link_invite i")).rows[0]!.s;
    assert.equal(invitesAfter, invitesBefore, 'the check counts nothing and uses nothing up');
  });

  it('ADR 0027: an invalid code with an email that has an account gets the same invite_invalid (no account discovery)', async () => {
    const existing = await createAccount(owner, 'parent');
    const fresh = syntheticEmail('fresh');
    const a = await new Browser(server).post('/auth/sign-up', { inviteCode: 'XXXXX77777', displayName: 'Synthetic E', email: existing.email, password: PASSWORD });
    const b = await new Browser(server).post('/auth/sign-up', { inviteCode: 'XXXXX77777', displayName: 'Synthetic E', email: fresh, password: PASSWORD });
    assert.equal(a.status, 400);
    assert.deepEqual(a.body, b.body);
  });

  it('Guardian run 2: an unbound code answers the same for an email recorded on another invite and for a fresh email', async () => {
    const recorded = syntheticEmail('recorded');
    await createInvite(owner, { contactEmail: recorded });
    const unbound = await createInvite(owner);
    const body = (email: string) => ({ inviteCode: unbound, displayName: 'Synthetic Probe', email, password: PASSWORD });
    const a = await new Browser(server).post('/auth/sign-up', body(recorded));
    const b = await new Browser(server).post('/auth/sign-up', body(syntheticEmail('fresh')));
    assert.equal(a.status, b.status);
    assert.deepEqual(a.body, b.body);
    assert.equal(a.status, 202);
  });

  it('ADR 0027: an invite with a recorded email works for that email, end to end through linking', async () => {
    const email = syntheticEmail('recorded');
    const invite = await createInvite(owner, { contactEmail: email });
    const b = new Browser(server);
    const signUp = await b.post('/auth/sign-up', { inviteCode: invite, displayName: 'Synthetic Recorded', email: email.toUpperCase(), password: PASSWORD });
    assert.equal(signUp.status, 202, 'the email is compared after lowercasing');
    const id = (await owner.query<{ id: string }>('SELECT id FROM lfh.app_user WHERE email = $1', [email])).rows[0]!.id;
    assert.equal((await b.post('/auth/verify-email', { email, code: await latestCode(owner, id, 'verify_email_code') })).status, 204);
    assert.equal((await b.signIn(email)).status, 200);
    const linked = await b.post('/auth/invite', { inviteCode: invite });
    assert.deepEqual(linked.body, { result: 'linked' });
    assert.deepEqual((await b.get('/portal/me')).body, { linked: true });
  });

  it('a wrong invite code is refused and counted', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.signIn(parent.email);
    const res = await b.post('/auth/invite', { inviteCode: 'ZZZZZ99999' });
    assert.equal(res.status, 400);
    assert.equal(res.body!.code, 'invite_invalid');
    assert.equal(await events(parent.id, 'invite_failed'), 1);
  });

  it('staff can’t redeem an invite', async () => {
    const staff = await createAccount(owner, 'coordinator');
    const b = new Browser(server);
    await b.signInFully(staff);
    assert.equal((await b.post('/auth/invite', { inviteCode: 'ABCDE12345' })).status, 403);
  });
});

describe('forgot and reset password (§3.15, §3.16)', () => {
  it('the answer is the same whether or not the email has an account', async () => {
    const parent = await createAccount(owner, 'parent');
    const known = await new Browser(server).post('/auth/forgot-password', { email: parent.email });
    const unknown = await new Browser(server).post('/auth/forgot-password', { email: syntheticEmail('nobody') });
    assert.equal(known.status, 202);
    assert.equal(unknown.status, 202);
    assert.deepEqual(known.body, unknown.body);
    assert.equal(await queued(parent.id, 'reset_password_code'), 1);
  });

  it('a parent resets with the emailed code; the old password stops working', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.post('/auth/forgot-password', { email: parent.email });
    const code = await latestCode(owner, parent.id, 'reset_password_code');
    const res = await b.post('/auth/reset-password', { email: parent.email, code, newPassword: NEW_PASSWORD });
    assert.equal(res.status, 204);
    assert.equal(await events(parent.id, 'password_reset'), 1);
    assert.equal((await new Browser(server).signIn(parent.email)).status, 401);
    assert.equal((await new Browser(server).signIn(parent.email, NEW_PASSWORD)).status, 200);
  });

  it('staff also need the authenticator code or a recovery code to reset', async () => {
    const staff = await createAccount(owner, 'admin');
    const b = new Browser(server);
    await b.post('/auth/forgot-password', { email: staff.email });
    const code = await latestCode(owner, staff.id, 'reset_password_code');
    const without = await b.post('/auth/reset-password', { email: staff.email, code, newPassword: NEW_PASSWORD });
    assert.equal(without.status, 400);
    assert.equal(without.body!.code, 'second_factor_required');
    const withTotp = await b.post('/auth/reset-password', {
      email: staff.email,
      code,
      newPassword: NEW_PASSWORD,
      totpCode: currentTotp(staff),
    });
    assert.equal(withTotp.status, 204);
    assert.equal((await new Browser(server).signIn(staff.email, NEW_PASSWORD)).status, 200);
  });

  it('the reset password must meet the policy too', async () => {
    const parent = await createAccount(owner, 'parent');
    await new Browser(server).post('/auth/forgot-password', { email: parent.email });
    const code = await latestCode(owner, parent.id, 'reset_password_code');
    const res = await new Browser(server).post('/auth/reset-password', { email: parent.email, code, newPassword: 'too short' });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body!.errors, [{ field: 'newPassword', code: 'too_short' }]);
  });

  it('at most 5 codes an hour per account; the answer stays the same (§3.18)', async () => {
    const parent = await createAccount(owner, 'parent');
    for (let i = 0; i < 7; i += 1) {
      const res = await new Browser(server).post('/auth/forgot-password', { email: parent.email });
      assert.equal(res.status, 202);
    }
    assert.equal(await queued(parent.id, 'reset_password_code'), 5);
  });
});

// ADR 0035 Decision 2 (SKILL.md §3.15, §4.23): "Forgot password" is the only way a staff account with no
// password asks for its first code, and the answer is the same in every case. Each test names its case.
describe('forgot password: the first-password code, and one answer for every case (ADR 0035 Decision 2)', () => {
  /** Everything a caller can see of an answer, minus what changes on every request. */
  function seen(a: Answer): unknown {
    const volatile = new Set(['date', 'x-request-id', 'keep-alive', 'connection']);
    const headers = [...a.headers.entries()].filter(([name]) => !volatile.has(name)).sort(([x], [y]) => x.localeCompare(y));
    return { status: a.status, body: a.body, headers, cookies: a.setCookies };
  }

  let baseline: unknown;
  /** Asks for the email and checks the answer is, byte for byte, the answer for an email with no account. */
  async function forgot(email: string, label: string): Promise<void> {
    baseline ??= seen(await new Browser(server).post('/auth/forgot-password', { email: syntheticEmail('nobody') }));
    const res = await new Browser(server).post('/auth/forgot-password', { email });
    assert.equal(res.status, 202, label);
    assert.deepEqual(res.body, { status: 'accepted' }, label);
    assert.equal(res.headers.get('retry-after'), null, label);
    assert.deepEqual(seen(res), baseline, `${label}: same status, body and headers as "no account"`);
  }

  async function codes(userId: string): Promise<{ purpose: string; live: boolean }[]> {
    const r = await owner.query<{ purpose: string; live: boolean }>(
      `SELECT purpose::text, consumed_at IS NULL AS live FROM lfh.auth_code WHERE user_id = $1 ORDER BY created_at, id`,
      [userId],
    );
    return r.rows;
  }
  async function account(userId: string): Promise<{ status: string; has_password: boolean; verified: boolean }> {
    const r = await owner.query<{ status: string; has_password: boolean; verified: boolean }>(
      `SELECT status::text, password_hash IS NOT NULL AS has_password, email_verified_at IS NOT NULL AS verified
       FROM lfh.app_user WHERE id = $1`,
      [userId],
    );
    return r.rows[0]!;
  }
  async function nothingSent(userId: string, label: string): Promise<void> {
    assert.deepEqual(await codes(userId), [], `${label}: no code row`);
    const n = await owner.query('SELECT 1 FROM lfh.notification WHERE recipient_user_id = $1', [userId]);
    assert.equal(n.rowCount, 0, `${label}: nothing queued`);
    assert.equal(await events(userId, 'code_sent'), 0, `${label}: no code_sent event`);
  }

  it('ADR 0035 case "no account": accepted, and nothing is written anywhere', async () => {
    const before = await owner.query<{ c: number; n: number; e: number }>(
      `SELECT (SELECT count(*)::int FROM lfh.auth_code) AS c, (SELECT count(*)::int FROM lfh.notification) AS n,
              (SELECT count(*)::int FROM audit.auth_event) AS e`,
    );
    await forgot(syntheticEmail('nobody'), 'no account');
    const after = await owner.query<{ c: number; n: number; e: number }>(
      `SELECT (SELECT count(*)::int FROM lfh.auth_code) AS c, (SELECT count(*)::int FROM lfh.notification) AS n,
              (SELECT count(*)::int FROM audit.auth_event) AS e`,
    );
    assert.deepEqual(after.rows[0], before.rows[0]);
  });

  it('ADR 0035 case "a parent account": an active parent gets a reset code, never a first-password code', async () => {
    const parent = await createAccount(owner, 'parent');
    await forgot(parent.email, 'active parent');
    assert.deepEqual(await codes(parent.id), [{ purpose: 'reset_password', live: true }]);
    assert.equal(await queued(parent.id, 'reset_password_code'), 1);
    assert.equal(await queued(parent.id, 'set_password_code'), 0);
  });

  it('ADR 0035 case "a parent account": a parent who has not verified yet gets nothing', async () => {
    const parent = await createAccount(owner, 'parent');
    await owner.query(
      `UPDATE lfh.app_user SET status = 'pending_verification', email_verified_at = NULL WHERE id = $1`,
      [parent.id],
    );
    await forgot(parent.email, 'pending parent');
    await nothingSent(parent.id, 'pending parent');
  });

  it('ADR 0035 case "a staff account with a password": a reset code, and the reset still needs the second factor (§3.16)', async () => {
    const staff = await createAccount(owner, 'admin');
    await forgot(staff.email, 'staff with a password');
    assert.deepEqual(await codes(staff.id), [{ purpose: 'reset_password', live: true }]);
    assert.equal(await queued(staff.id, 'set_password_code'), 0);
    const code = await latestCode(owner, staff.id, 'reset_password_code');
    const without = await new Browser(server).post('/auth/reset-password', { email: staff.email, code, newPassword: NEW_PASSWORD });
    assert.equal(without.status, 400);
    assert.equal(without.body!.code, 'second_factor_required');
    assert.equal((await new Browser(server).signIn(staff.email, NEW_PASSWORD)).status, 401, 'the password was not changed');
  });

  it('§16.76 (undecided, today’s behaviour kept): staff with a password but no authenticator get a reset code, and the reset still asks for the second factor', async () => {
    const staff = await createAccount(owner, 'admin', { totp: false });
    await forgot(staff.email, 'staff with a password, no authenticator');
    assert.deepEqual(await codes(staff.id), [{ purpose: 'reset_password', live: true }]);
    assert.equal(await queued(staff.id, 'set_password_code'), 0);
    const code = await latestCode(owner, staff.id, 'reset_password_code');
    const without = await new Browser(server).post('/auth/reset-password', { email: staff.email, code, newPassword: NEW_PASSWORD });
    assert.equal(without.status, 400);
    assert.equal(without.body!.code, 'second_factor_required');
    assert.equal((await new Browser(server).signIn(staff.email, NEW_PASSWORD)).status, 401, 'the password was not changed');
  });

  it('ADR 0035 case "a staff account without a password": the first set_password code is queued to the outbox, on lfh_auth', async () => {
    const staff = await createUnclaimedStaff(owner, 'admin');
    const mailsBefore = server.mailer.sent.length;
    await forgot(staff.email, 'unclaimed staff');
    assert.deepEqual(await codes(staff.id), [{ purpose: 'set_password', live: true }]);
    assert.equal(await queued(staff.id, 'set_password_code'), 1);
    assert.equal(await queued(staff.id, 'reset_password_code'), 0);
    assert.equal(await queued(staff.id, 'verify_email_code'), 0);
    assert.equal(await events(staff.id, 'code_sent'), 1);

    const row = await owner.query<{ payload: Record<string, unknown>; channel: string; status: string; code_hash: Buffer; minutes: number; login: string }>(
      `SELECT n.payload, n.channel::text, n.status::text, c.code_hash,
              round(extract(epoch FROM c.expires_at - c.created_at) / 60)::int AS minutes,
              (SELECT l.db_user FROM audit.change_log l WHERE l.table_name = 'notification' AND l.row_id = n.id LIMIT 1) AS login
       FROM lfh.notification n JOIN lfh.auth_code c ON c.id = n.auth_code_id
       WHERE n.recipient_user_id = $1 AND n.kind = 'set_password_code'`,
      [staff.id],
    );
    const n = row.rows[0]!;
    assert.deepEqual(Object.keys(n.payload), ['code'], 'the payload holds the code only (§8.8)');
    assert.match(String(n.payload.code), /^\d{6}$/);
    assert.equal(n.channel, 'email');
    assert.equal(n.status, 'pending');
    assert.equal(n.minutes, 15, 'valid 15 minutes (§3.6)');
    assert.ok(
      n.code_hash.equals(hmac(Buffer.from(TEST_KEYS.CODE_HMAC_KEY, 'base64'), String(n.payload.code))),
      'the stored hash is the HMAC of the queued code (§3.6)',
    );
    // Asking does not claim the account: still waiting, still no password, email not verified.
    assert.deepEqual(await account(staff.id), { status: 'pending_verification', has_password: false, verified: false });
    assert.equal(server.mailer.sent.length, mailsBefore, 'no email is sent by the request itself (the outbox worker is not built)');
  });

  it('ADR 0035 case "a staff account without a password": any staff role, and asking again replaces the live code', async () => {
    for (const role of ['therapist', 'coordinator'] as const) {
      const staff = await createUnclaimedStaff(owner, role);
      await forgot(staff.email, `unclaimed ${role}`);
      await forgot(staff.email, `unclaimed ${role}, again`);
      assert.deepEqual(await codes(staff.id), [
        { purpose: 'set_password', live: false },
        { purpose: 'set_password', live: true },
      ]);
      assert.equal(await queued(staff.id, 'set_password_code'), 2);
    }
  });

  it('ADR 0035 case "a disabled account": claimed or never claimed, and an erased one, get nothing', async () => {
    const claimed = await createAccount(owner, 'coordinator', { status: 'disabled' });
    await forgot(claimed.email, 'disabled staff with a password');
    await nothingSent(claimed.id, 'disabled staff with a password');

    const parent = await createAccount(owner, 'parent', { status: 'disabled' });
    await forgot(parent.email, 'disabled parent');
    await nothingSent(parent.id, 'disabled parent');

    // What the undo step leaves after a wrong address (ADR 0034 Decision 5).
    const unclaimed = await createUnclaimedStaff(owner, 'admin');
    await owner.query(`UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1`, [unclaimed.id]);
    await forgot(unclaimed.email, 'disabled unclaimed staff');
    await nothingSent(unclaimed.id, 'disabled unclaimed staff');
    assert.deepEqual(await account(unclaimed.id), { status: 'disabled', has_password: false, verified: false });

    const erased = await createUnclaimedStaff(owner, 'therapist');
    await owner.query(`UPDATE lfh.app_user SET status = 'erased', erased_at = now() WHERE id = $1`, [erased.id]);
    await forgot(erased.email, 'erased staff');
    await nothingSent(erased.id, 'erased staff');
  });

  it('ADR 0035 case "over the send limit": the first code too is limited to 5 an hour, and the answer stays the same (§3.18)', async () => {
    const staff = await createUnclaimedStaff(owner, 'admin');
    for (let i = 0; i < 7; i += 1) {
      await forgot(staff.email, `unclaimed staff, request ${i + 1}`);
    }
    assert.equal(await queued(staff.id, 'set_password_code'), 5);
    assert.equal((await codes(staff.id)).filter((c) => c.live).length, 1, 'one live code');
    assert.equal(await events(staff.id, 'code_sent'), 5);
  });

  it('ADR 0035 case "the row-lock timeout": a locked account row answers like every other case and writes nothing', async () => {
    const cases: [string, Account][] = [
      ['unclaimed staff', await createUnclaimedStaff(owner, 'admin')],
      ['active parent', await createAccount(owner, 'parent')],
      ['active staff', await createAccount(owner, 'therapist')],
    ];
    for (const [label, who] of cases) {
      const holder = await owner.connect();
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT 1 FROM lfh.app_user WHERE id = $1 FOR UPDATE', [who.id]);
        await forgot(who.email, `${label}, row locked`);
      } finally {
        await holder.query('ROLLBACK');
        holder.release();
      }
      await nothingSent(who.id, `${label}, row locked`);
      const any = await owner.query('SELECT 1 FROM audit.auth_event WHERE user_id = $1', [who.id]);
      assert.equal(any.rowCount, 0, `${label}, row locked: no auth event at all`);
    }
  });

  it('a pending staff account that somehow has a password is not "unclaimed": nothing is sent (DM 1.1)', async () => {
    const staff = await createAccount(owner, 'therapist', { totp: false });
    await owner.query(`UPDATE lfh.app_user SET status = 'pending_verification', email_verified_at = NULL WHERE id = $1`, [staff.id]);
    await forgot(staff.email, 'pending staff with a password');
    await nothingSent(staff.id, 'pending staff with a password');
  });

  it('the other signed-out routes give an unclaimed staff account the same answer as no account (ADR 0035 Decision 3)', async () => {
    const staff = await createUnclaimedStaff(owner, 'admin');
    const nobody = syntheticEmail('nobody');

    // "Send the code again" for email verification: accepted, and no verify_email code for a staff account.
    const resendStaff = await new Browser(server).post('/auth/verify-email/resend', { email: staff.email });
    const resendNobody = await new Browser(server).post('/auth/verify-email/resend', { email: nobody });
    assert.deepEqual(seen(resendStaff), seen(resendNobody));
    await nothingSent(staff.id, 'resend verification');

    await forgot(staff.email, 'unclaimed staff');
    const code = await latestCode(owner, staff.id, 'set_password_code');

    // The first-password code is not an email-verification code, even when it is right.
    const verifyStaff = await new Browser(server).post('/auth/verify-email', { email: staff.email, code });
    const verifyNobody = await new Browser(server).post('/auth/verify-email', { email: nobody, code });
    assert.equal(verifyStaff.status, 400);
    assert.equal(verifyStaff.body!.code, 'code_invalid');
    assert.deepEqual(seen(verifyStaff), seen(verifyNobody));
    // Since part 4 the right first-password code does set the password through this route (spec call 2,
    // auth-part4.test.ts). Without a valid code the answer still doesn't show which kind of account the email
    // is (ADR 0035 Decision 3): a wrong code gets what an email with no account gets.
    const wrongCode = code === '000000' ? '111111' : '000000';
    const resetStaff = await new Browser(server).post('/auth/reset-password', { email: staff.email, code: wrongCode, newPassword: NEW_PASSWORD });
    const resetNobody = await new Browser(server).post('/auth/reset-password', { email: nobody, code: wrongCode, newPassword: NEW_PASSWORD });
    assert.equal(resetStaff.status, 400);
    assert.equal(resetStaff.body!.code, 'code_invalid');
    assert.deepEqual(seen(resetStaff), seen(resetNobody));
    // Sign-in with any password: the same answer as an email with no account.
    const signInStaff = await new Browser(server).signIn(staff.email);
    const signInNobody = await new Browser(server).signIn(nobody);
    assert.equal(signInStaff.status, 401);
    assert.deepEqual(seen(signInStaff), seen(signInNobody));

    assert.deepEqual(await account(staff.id), { status: 'pending_verification', has_password: false, verified: false });
    assert.deepEqual(await codes(staff.id), [{ purpose: 'set_password', live: true }], 'the code was not used up');
  });

  it('"send the code again" for email verification: a locked account row answers like an email with no account and writes nothing (§3.15)', async () => {
    const invite = await createInvite(owner);
    const email = syntheticEmail('resendbusy');
    await new Browser(server).post('/auth/sign-up', { inviteCode: invite, displayName: 'Synthetic Resend Busy', email, password: PASSWORD });
    const id = (await owner.query<{ id: string }>('SELECT id FROM lfh.app_user WHERE email = $1', [email])).rows[0]!.id;
    assert.equal(await queued(id, 'verify_email_code'), 1, 'setup: the sign-up queued one code');
    const eventsBefore = (await owner.query('SELECT 1 FROM audit.auth_event WHERE user_id = $1', [id])).rowCount;
    const nobody = await new Browser(server).post('/auth/verify-email/resend', { email: syntheticEmail('nobody') });
    const holder = await owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM lfh.app_user WHERE id = $1 FOR UPDATE', [id]);
      const res = await new Browser(server).post('/auth/verify-email/resend', { email });
      assert.equal(res.status, 202);
      assert.equal(res.headers.get('retry-after'), null);
      assert.deepEqual(seen(res), seen(nobody), 'same status, body and headers as "no account"');
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
    assert.equal(await queued(id, 'verify_email_code'), 1, 'no second code was queued');
    assert.equal((await owner.query('SELECT 1 FROM audit.auth_event WHERE user_id = $1', [id])).rowCount, eventsBefore, 'no auth event');
    // Control: with the row free, the same request does send a new code.
    assert.deepEqual(seen(await new Browser(server).post('/auth/verify-email/resend', { email })), seen(nobody));
    assert.equal(await queued(id, 'verify_email_code'), 2);
  });

  it('the API cannot issue a first-password code the database would refuse: a claimed account never gets one, whatever the request', async () => {
    // The direct-database half is db/tests/19_set_password_code.sql; here, through HTTP, for every seeded account.
    const seeded = await owner.query<{ email: string }>(`SELECT email FROM lfh.app_user WHERE email LIKE '%@example.invalid' ORDER BY email`);
    assert.ok(seeded.rowCount! >= 9);
    for (const { email } of seeded.rows.slice(0, 9)) {
      await new Browser(server).post('/auth/forgot-password', { email });
    }
    // Only the seeded accounts asked here: since part 4 an account that used its first-password code is claimed
    // afterwards (auth-part4.test.ts), and its used code stays as history.
    const r = await owner.query(
      `SELECT 1 FROM lfh.auth_code c JOIN lfh.app_user u ON u.id = c.user_id
       WHERE c.purpose = 'set_password' AND u.email = ANY($1::text[])
         AND NOT (u.status = 'pending_verification' AND u.password_hash IS NULL AND u.role <> 'parent')`,
      [seeded.rows.slice(0, 9).map((row) => row.email)],
    );
    assert.equal(r.rowCount, 0);
  });
});

describe('change of email (§3.17)', () => {
  async function signedIn(role: 'parent' | 'therapist'): Promise<{ account: Account; b: Browser }> {
    const account = await createAccount(owner, role);
    const b = new Browser(server);
    await b.signInFully(account);
    return { account, b };
  }

  it('needs the current password; the code goes to the new address; a notice goes to the old one', async () => {
    const { account, b } = await signedIn('parent');
    const newEmail = syntheticEmail('moved');
    const wrong = await b.post('/auth/email', { currentPassword: 'synthetic wrong password 1234', newEmail });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body!.code, 'password_wrong');
    assert.equal(await events(account.id, 'recheck_failed'), 1);

    assert.equal((await b.post('/auth/email', { currentPassword: PASSWORD, newEmail })).status, 202);
    const row = await owner.query<{ payload: { code: string; to: string } }>(
      "SELECT payload FROM lfh.notification WHERE recipient_user_id = $1 AND kind = 'change_email_code'",
      [account.id],
    );
    assert.equal(row.rows[0]!.payload.to, newEmail);
    const code = row.rows[0]!.payload.code;
    assert.equal((await b.post('/auth/email/confirm', { code })).status, 204);
    assert.equal((await b.get('/auth/session')).body!.email, newEmail);
    const notice = await owner.query<{ payload: { to: string } }>(
      "SELECT payload FROM lfh.notification WHERE recipient_user_id = $1 AND kind = 'change_email_notice'",
      [account.id],
    );
    assert.deepEqual(notice.rows[0]!.payload, { to: account.email });
  });

  it('an address already in use gets the same answer and no code', async () => {
    const { account, b } = await signedIn('parent');
    const other = await createAccount(owner, 'parent');
    const res = await b.post('/auth/email', { currentPassword: PASSWORD, newEmail: other.email });
    assert.equal(res.status, 202);
    assert.equal(await queued(account.id, 'change_email_code'), 0);
  });

  it('staff can change their email too, after the second factor', async () => {
    const { account, b } = await signedIn('therapist');
    assert.equal((await b.post('/auth/email', { currentPassword: PASSWORD, newEmail: syntheticEmail('t') })).status, 202);
    assert.equal(await queued(account.id, 'change_email_code'), 1);
  });
});

describe('health (§11.8)', () => {
  it('reports ok when the database answers', async () => {
    const res = await fetch(`${server.base}/health`);
    assert.equal(res.status, 200);
  });
});
