import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import type pg from 'pg';
import { CONTROLLERS } from '../src/app.js';
import { routeRules } from '../src/common/access.js';
import { sqlState } from '../src/db/pool.js';
import {
  type Account,
  Browser,
  NEW_PASSWORD,
  PASSWORD,
  createAccount,
  createInvite,
  createUnclaimedStaff,
  currentTotp,
  inviteHash,
  latestCode,
  syntheticEmail,
} from './auth-kit.js';
import { type TestServer, holdsCode, loginPool, ownerPool, startServer } from './helpers.js';

// API permission test suite (CLAUDE.md), the cases Increment 1 touches: 8, 10, 11, 13 (against the database)
// and 14. Each test names its case. Synthetic accounts only (SKILL.md §1.3).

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

async function roleAndStatus(id: string): Promise<{ role: string; status: string }> {
  const r = await owner.query<{ role: string; status: string }>('SELECT role, status FROM lfh.app_user WHERE id = $1', [id]);
  return r.rows[0]!;
}

describe('case 8: nobody changes their own role or status (SKILL.md §4.19, ADR 0002)', () => {
  const smuggled = { role: 'admin', status: 'active', userId: '00000000-0000-0000-0000-000000000000' };

  it('case 8: every auth write endpoint refuses a body with role, status or a user ID', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.signIn(parent.email);
    const writes: [string, Record<string, unknown>][] = [
      ['/auth/sign-in', { email: parent.email, password: PASSWORD }],
      ['/auth/sign-up', { inviteCode: 'ABCDE12345', displayName: 'Synthetic X', email: syntheticEmail('x'), password: PASSWORD }],
      ['/auth/verify-email', { email: parent.email, code: '123456' }],
      ['/auth/verify-email/resend', { email: parent.email }],
      ['/auth/forgot-password', { email: parent.email }],
      ['/auth/reset-password', { email: parent.email, code: '123456', newPassword: NEW_PASSWORD }],
      ['/auth/email', { currentPassword: PASSWORD, newEmail: syntheticEmail('y') }],
      ['/auth/email/confirm', { code: '123456' }],
      ['/auth/invite', { inviteCode: 'ABCDE12345' }],
    ];
    for (const [path, body] of writes) {
      for (const [field, value] of Object.entries(smuggled)) {
        // A fresh client IP each time, so the per-IP limit (§3.18) doesn't answer first.
        const client = new Browser(server);
        client.cookie = b.cookie;
        const res = await client.post(path, { ...body, [field]: value });
        assert.equal(res.status, 400, `${path} with ${field}`);
        assert.equal(res.body!.code, 'validation_failed', `${path} with ${field}`);
      }
    }
    assert.deepEqual(await roleAndStatus(parent.id), { role: 'parent', status: 'active' });
  });

  it('case 8: a parent signing up can’t make anything but a parent account', async () => {
    const email = syntheticEmail('wannabe');
    const res = await new Browser(server).post('/auth/sign-up', {
      inviteCode: await createInvite(owner),
      displayName: 'Synthetic Wannabe',
      email,
      password: PASSWORD,
      role: 'admin',
    });
    assert.equal(res.status, 400);
    const r = await owner.query('SELECT 1 FROM lfh.app_user WHERE email = $1', [email]);
    assert.equal(r.rowCount, 0);
  });

  it('case 8 (database): the sign-in login can’t change a role or status, nor create a staff account', async () => {
    const parent = await createAccount(owner, 'parent');
    const auth = loginPool('lfh_auth');
    try {
      for (const sql of [
        "UPDATE lfh.app_user SET role = 'admin' WHERE id = $1",
        "UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1",
      ]) {
        await assert.rejects(auth.query(sql, [parent.id]), (e: unknown) => sqlState(e) === 'LF018' || sqlState(e) === '42501', sql);
      }
      await assert.rejects(
        auth.query(
          "INSERT INTO lfh.app_user (email, role, status, display_name) VALUES ($1, 'admin', 'pending_verification', 'Synthetic')",
          [syntheticEmail('evil')],
        ),
        (e: unknown) => sqlState(e) === 'LF018',
      );
    } finally {
      await auth.end();
    }
    assert.deepEqual(await roleAndStatus(parent.id), { role: 'parent', status: 'active' });
  });

  it('case 8 (database): on the request login, a parent and a staff member can’t change their own role or status', async () => {
    const app = loginPool('lfh_app');
    try {
      for (const role of ['parent', 'coordinator', 'admin'] as const) {
        const acct = await createAccount(owner, role);
        // Fixed SQL text per case, never built from pieces (SKILL.md §15.2).
        const toOtherRole =
          role === 'admin'
            ? "UPDATE lfh.app_user SET role = 'therapist' WHERE id = $1"
            : "UPDATE lfh.app_user SET role = 'admin' WHERE id = $1";
        for (const sql of [toOtherRole, "UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1"]) {
          const c = await app.connect();
          try {
            await c.query('BEGIN');
            await c.query("SELECT set_config('app.user_id', $1, true), set_config('app.role', $2, true)", [acct.id, role]);
            const r = await c.query(sql, [acct.id]).then(
              (res) => ({ rows: res.rowCount ?? 0, state: null as string | null }),
              (e: unknown) => ({ rows: 0, state: sqlState(e) ?? 'error' }),
            );
            assert.equal(r.rows, 0, `${role}: ${sql}`);
          } finally {
            await c.query('ROLLBACK');
            c.release();
          }
        }
        assert.deepEqual(await roleAndStatus(acct.id), { role, status: 'active' });
      }
    } finally {
      await app.end();
    }
  });
});

describe('case 10: parents, and staff without the second step, reach no staff route (SKILL.md §3.13, §4.3)', () => {
  const staffRoutes = routeRules(CONTROLLERS).filter(
    (r) => r.roles !== null && !r.roles.includes('parent') && !r.isPublic,
  );
  const methodName = (m: number): string => RequestMethod[m] ?? 'GET';
  const url = (path: string): string => path.replace(/:[A-Za-z]+/g, '00000000-0000-0000-0000-000000000000');

  async function callAll(b: Browser): Promise<{ route: string; status: number; code: unknown }[]> {
    const out = [];
    for (const r of staffRoutes) {
      const res = await b.request(methodName(r.method), url(r.path), methodName(r.method) === 'GET' ? undefined : {});
      out.push({ route: r.route, status: res.status, code: res.body?.code });
    }
    return out;
  }

  it('case 10: the staff routes are found (the list grows with each increment)', () => {
    assert.ok(staffRoutes.some((r) => r.path === '/staff/therapists'));
  });

  it('case 10: a signed-in parent gets 403 on every staff route', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.signIn(parent.email);
    for (const r of await callAll(b)) {
      assert.equal(r.status, 403, r.route);
      assert.equal(r.code, 'forbidden', r.route);
    }
  });

  it('case 10: staff who gave only the password get 401 second_factor_required on every staff route', async () => {
    for (const role of ['therapist', 'coordinator', 'admin'] as const) {
      const staff = await createAccount(owner, role);
      const b = new Browser(server);
      await b.signIn(staff.email);
      for (const r of await callAll(b)) {
        assert.equal(r.status, 401, `${role} ${r.route}`);
        assert.equal(r.code, 'second_factor_required', `${role} ${r.route}`);
      }
    }
  });

  it('case 10: staff with no authenticator enrolled reach no staff route either', async () => {
    const staff = await createAccount(owner, 'admin', { totp: false });
    const b = new Browser(server);
    await b.signIn(staff.email);
    for (const r of await callAll(b)) {
      assert.equal(r.status, 401, r.route);
    }
  });

  it('case 10: no session at all gets 401', async () => {
    for (const r of await callAll(new Browser(server))) {
      assert.equal(r.status, 401, r.route);
    }
  });

  it('case 10: after the second step, each staff role reaches GET /staff/therapists', async () => {
    for (const role of ['therapist', 'coordinator', 'admin'] as const) {
      const staff = await createAccount(owner, role);
      const b = new Browser(server);
      await b.signInFully(staff);
      assert.equal((await b.get('/staff/therapists')).status, 200, role);
    }
  });

  it('case 10: staff can’t use the parent portal route either', async () => {
    const staff = await createAccount(owner, 'coordinator');
    const b = new Browser(server);
    await b.signInFully(staff);
    assert.equal((await b.get('/portal/me')).status, 403);
  });
});

describe('case 11: a signed-out or revoked session is refused on the next request (SKILL.md §3.10, §3.11)', () => {
  it('case 11: sign-out ends the session on the server, not just the cookie', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.signIn(parent.email);
    const stolen = b.cookie;
    const out = await b.post('/auth/sign-out');
    assert.equal(out.status, 204);
    assert.ok(out.setCookies.some((c) => /^__Host-lfh_session=;.*Max-Age=0/.test(c)));
    const replay = new Browser(server);
    replay.cookie = stolen;
    const res = await replay.get('/auth/session');
    assert.equal(res.status, 401);
    assert.equal((await owner.query('SELECT 1 FROM lfh.user_session WHERE user_id = $1', [parent.id])).rowCount, 0);
  });

  it('case 11: sign-out everywhere ends the sessions on other devices', async () => {
    const staff = await createAccount(owner, 'therapist');
    const phone = new Browser(server);
    const laptop = new Browser(server);
    await phone.signInFully(staff);
    await laptop.signInFully(staff);
    assert.equal((await laptop.post('/auth/sign-out-everywhere')).status, 204);
    assert.equal((await phone.get('/staff/therapists')).status, 401);
    assert.equal((await laptop.get('/staff/therapists')).status, 401);
  });

  it('case 11: a password reset ends every session of the account', async () => {
    const parent = await createAccount(owner, 'parent');
    const device = new Browser(server);
    await device.signIn(parent.email);
    await new Browser(server).post('/auth/forgot-password', { email: parent.email });
    const code = await latestCode(owner, parent.id, 'reset_password_code');
    await new Browser(server).post('/auth/reset-password', { email: parent.email, code, newPassword: NEW_PASSWORD });
    assert.equal((await device.get('/auth/session')).status, 401);
  });

  it('case 11: an account disabled while signed in is refused at once', async () => {
    const staff = await createAccount(owner, 'coordinator');
    const b = new Browser(server);
    await b.signInFully(staff);
    await owner.query("UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1", [staff.id]);
    assert.equal((await b.get('/staff/therapists')).status, 401);
  });

  it('case 11: an expired session is refused, and so is a made-up cookie', async () => {
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.signIn(parent.email);
    await owner.query("UPDATE lfh.user_session SET idle_expires_at = now() - interval '1 second' WHERE user_id = $1", [
      parent.id,
    ]);
    assert.equal((await b.get('/auth/session')).status, 401);
    const fake = new Browser(server);
    fake.cookie = 'A'.repeat(43);
    assert.equal((await fake.get('/portal/me')).status, 401);
  });

  it('case 11: a role change ends the session, so the next request gets the new role’s limits', async () => {
    const staff = await createAccount(owner, 'admin');
    const b = new Browser(server);
    await b.signInFully(staff);
    await owner.query("UPDATE lfh.app_user SET role = 'therapist' WHERE id = $1", [staff.id]);
    assert.equal((await b.get('/staff/therapists')).status, 401);
  });
});

describe('case 13: the sign-in login and the worker login can’t read what they don’t need (SKILL.md §5.29)', () => {
  const denied = (e: unknown): boolean => sqlState(e) === '42501';

  it('case 13: lfh_auth can’t read children, appointments, Zoom links or payment proofs', async () => {
    const auth = loginPool('lfh_auth');
    try {
      // One fixed statement per table, never built from pieces (SKILL.md §15.2).
      const reads: Record<string, string> = {
        client: 'SELECT 1 FROM lfh.client LIMIT 1',
        appointment: 'SELECT 1 FROM lfh.appointment LIMIT 1',
        appointment_participant: 'SELECT 1 FROM lfh.appointment_participant LIMIT 1',
        meeting_link: 'SELECT 1 FROM lfh.meeting_link LIMIT 1',
        payment_proof: 'SELECT 1 FROM lfh.payment_proof LIMIT 1',
        payment: 'SELECT 1 FROM lfh.payment LIMIT 1',
        guardian: 'SELECT 1 FROM lfh.guardian LIMIT 1',
        guardian_client_link: 'SELECT 1 FROM lfh.guardian_client_link LIMIT 1',
        link_invite: 'SELECT 1 FROM lfh.link_invite LIMIT 1',
      };
      for (const [table, sql] of Object.entries(reads)) {
        await assert.rejects(auth.query(sql), denied, table);
      }
      const someAppointment = '00000000-0000-0000-0000-000000000000';
      await assert.rejects(auth.query('SELECT lfh.join_link($1)', [someAppointment]), denied, 'join_link');
      await assert.rejects(auth.query('SELECT lfh.consume_invite($1)', [Buffer.alloc(32)]), denied, 'consume_invite');
    } finally {
      await auth.end();
    }
  });

  it('case 13: only lfh_auth may call check_invite() (ADR 0027), and it answers only yes or no', async () => {
    const invite = await createInvite(owner);
    const auth = loginPool('lfh_auth');
    const app = loginPool('lfh_app');
    const worker = loginPool('lfh_worker');
    try {
      const sql = 'SELECT lfh.check_invite($1, $2) AS ok';
      const live = await auth.query<{ ok: boolean }>(sql, [inviteHash(invite), syntheticEmail('c13')]);
      assert.deepEqual(live.rows, [{ ok: true }], 'lfh_auth: a live code -> true, one boolean column only');
      const madeUp = await auth.query<{ ok: boolean }>(sql, [inviteHash('ZZZZZ99999'), syntheticEmail('c13')]);
      assert.deepEqual(madeUp.rows, [{ ok: false }], 'lfh_auth: a made-up code -> false');
      await assert.rejects(app.query(sql, [inviteHash(invite), syntheticEmail('c13')]), denied, 'lfh_app');
      await assert.rejects(worker.query(sql, [inviteHash(invite), syntheticEmail('c13')]), denied, 'lfh_worker');
    } finally {
      await Promise.all([auth.end(), app.end(), worker.end()]);
    }
  });

  it('ADR 0035 (database, on the real lfh_auth login): a set_password code is refused for a claimed or parent account, and no code can be turned into one', async () => {
    // The full list of refused accounts is db/tests/19_set_password_code.sql. This one connects as lfh_auth
    // with its own password, the way the API does, so nothing but the database can be doing the refusing.
    const claimed = await createAccount(owner, 'admin');
    const parent = await createAccount(owner, 'parent');
    const unclaimed = await createUnclaimedStaff(owner, 'admin');
    const auth = loginPool('lfh_auth');
    const insert = `INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
                    VALUES ($1, $2, $3, now() + interval '15 minutes') RETURNING id`;
    try {
      await assert.rejects(auth.query(insert, [claimed.id, 'set_password', Buffer.alloc(32, 1)]), denied, 'claimed staff');
      await assert.rejects(auth.query(insert, [parent.id, 'set_password', Buffer.alloc(32, 2)]), denied, 'parent');
      const reset = await auth.query<{ id: string }>(insert, [claimed.id, 'reset_password', Buffer.alloc(32, 3)]);
      await assert.rejects(
        auth.query(`UPDATE lfh.auth_code SET purpose = 'set_password' WHERE id = $1`, [reset.rows[0]!.id]),
        denied,
        'a reset code turned into a first-password code',
      );
      const first = await auth.query<{ id: string }>(insert, [unclaimed.id, 'set_password', Buffer.alloc(32, 4)]);
      assert.equal(first.rowCount, 1, 'positive control: an unclaimed staff account');
      await assert.rejects(
        auth.query('UPDATE lfh.auth_code SET user_id = $2 WHERE id = $1', [first.rows[0]!.id, claimed.id]),
        denied,
        'a first-password code moved to a claimed account',
      );
    } finally {
      await auth.end();
    }
    const left = await owner.query(
      `SELECT 1 FROM lfh.auth_code WHERE purpose = 'set_password' AND user_id = ANY($1)`,
      [[claimed.id, parent.id]],
    );
    assert.equal(left.rowCount, 0);
  });

  it('case 13: lfh_worker can’t read payment proofs', async () => {
    const worker = loginPool('lfh_worker');
    try {
      await assert.rejects(worker.query('SELECT 1 FROM lfh.payment_proof LIMIT 1'), denied);
    } finally {
      await worker.end();
    }
  });
});

describe('case 14: no secret, code, session ID or personal data in logs or audit rows (SKILL.md §10.6, §10.8)', () => {
  it('case 14: a full round of auth flows leaves none of them in API logs, the change log or auth events', async () => {
    const start = server.logs.length;
    const changeLogFrom = (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.change_log')).rows[0]!.id;

    // Parent: sign-up with invite, verify, sign in, link, change email, reset, sign out.
    const invite = await createInvite(owner);
    const email = syntheticEmail('leakcheck');
    const name = 'Synthetic Leakcheck Parent 5531';
    const b = new Browser(server);
    await b.post('/auth/sign-up', { inviteCode: invite, displayName: name, email, password: PASSWORD });
    const userId = (await owner.query<{ id: string }>('SELECT id FROM lfh.app_user WHERE email = $1', [email])).rows[0]!.id;
    const verifyCode = await latestCode(owner, userId, 'verify_email_code');
    await b.post('/auth/verify-email', { email, code: verifyCode });
    await b.signIn(email, 'synthetic wrong password 7777');
    await b.signIn(email);
    const parentCookie = b.cookie!;
    await b.post('/auth/invite', { inviteCode: invite });
    const newEmail = syntheticEmail('leakmoved');
    await b.post('/auth/email', { currentPassword: PASSWORD, newEmail });
    const changeCode = await latestCode(owner, userId, 'change_email_code');
    await b.post('/auth/email/confirm', { code: changeCode });
    await b.post('/auth/forgot-password', { email: newEmail });
    const resetCode = await latestCode(owner, userId, 'reset_password_code');
    await b.post('/auth/reset-password', { email: newEmail, code: resetCode, newPassword: NEW_PASSWORD });
    await b.signIn(newEmail, NEW_PASSWORD);
    await b.post('/auth/sign-out');

    // Staff: password, wrong code, right code, recovery code, sign out everywhere.
    const staff: Account = await createAccount(owner, 'therapist');
    const s = new Browser(server);
    await s.signIn(staff.email);
    const staffCookie = s.cookie!;
    await s.post('/auth/second-factor', { code: '000000' });
    const totp = currentTotp(staff);
    await s.post('/auth/second-factor', { code: totp });
    const recovery = staff.recoveryCodes[1]!;
    const s2 = new Browser(server);
    await s2.signIn(staff.email);
    await s2.post('/auth/second-factor', { recoveryCode: recovery });
    await s2.post('/auth/sign-out-everywhere');

    // A staff account with no password yet asks for its first code (ADR 0035): twice, then over a locked row.
    const firstTimer = await createUnclaimedStaff(owner, 'admin');
    await new Browser(server).post('/auth/forgot-password', { email: firstTimer.email });
    const firstCodeOld = await latestCode(owner, firstTimer.id, 'set_password_code');
    await new Browser(server).post('/auth/forgot-password', { email: firstTimer.email });
    const firstCode = await latestCode(owner, firstTimer.id, 'set_password_code');
    const holder = await owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM lfh.app_user WHERE id = $1 FOR UPDATE', [firstTimer.id]);
      const busy = await new Browser(server).post('/auth/forgot-password', { email: firstTimer.email });
      assert.equal(busy.status, 202);
      const busyResend = await new Browser(server).post('/auth/verify-email/resend', { email: firstTimer.email });
      assert.equal(busyResend.status, 202);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
    assert.equal(await latestCode(owner, firstTimer.id, 'set_password_code'), firstCode, 'the locked-row request queued nothing');
    await new Browser(server).post('/auth/verify-email', { email: firstTimer.email, code: firstCode });
    await new Browser(server).post('/auth/reset-password', { email: firstTimer.email, code: firstCode, newPassword: NEW_PASSWORD });

    const secrets = [
      PASSWORD,
      NEW_PASSWORD,
      'synthetic wrong password 7777',
      verifyCode,
      changeCode,
      resetCode,
      totp,
      recovery,
      invite,
      parentCookie,
      staffCookie,
      email,
      newEmail,
      staff.email,
      name,
      staff.displayName,
      firstCodeOld,
      firstCode,
      firstTimer.email,
      firstTimer.displayName,
    ];
    // The six-digit codes are looked for as codes: random IDs and times hold any six digits by chance.
    const holds = (text: string, value: string): boolean => (/^\d{6}$/.test(value) ? holdsCode(text, value) : text.includes(value));
    const logText = server.logs.slice(start).join('\n');
    assert.ok(logText.length > 0, 'the flows were logged');
    // The busy path's own lines are among the logs searched below (ADR 0035: the locked-row case).
    assert.match(logText, /"event":"auth\.busy"/);
    assert.match(logText, /"event":"auth\.forgot_password"[^\n]*"outcome":"busy"/);
    assert.match(logText, /"event":"auth\.resend_verification"[^\n]*"outcome":"busy"/);
    for (const value of secrets) {
      assert.ok(!holds(logText, value), `API logs hold ${value.slice(0, 3)}…`);
    }
    // No IP address in the logs either (§10.8).
    assert.doesNotMatch(logText, /198\.51\.\d+\.\d+/);

    const changes = await owner.query<{ row: string }>(
      'SELECT coalesce(old_row::text, \'\') || coalesce(new_row::text, \'\') AS row FROM audit.change_log WHERE id > $1',
      [changeLogFrom],
    );
    const hashes = await owner.query<{ password_hash: string }>('SELECT password_hash FROM lfh.app_user WHERE id = ANY($1)', [
      [userId, staff.id],
    ]);
    const changeText = changes.rows.map((r) => r.row).join('\n');
    for (const value of [...secrets, ...hashes.rows.map((h) => h.password_hash)]) {
      assert.ok(!holds(changeText, value), `change log holds ${value.slice(0, 3)}…`);
    }

    const events = await owner.query<{ row: string }>(
      'SELECT row_to_json(e)::text AS row FROM audit.auth_event e WHERE user_id = ANY($1)',
      [[userId, staff.id, firstTimer.id]],
    );
    assert.ok(events.rowCount! > 5);
    assert.ok(events.rows.some((r) => r.row.includes(firstTimer.id)), 'the first-code request left auth events to check');
    // The first-password code is hashed where it is stored, and only the outbox payload holds it (§3.6, §8.8).
    const codeRows = await owner.query<{ row: string }>(
      `SELECT encode(code_hash, 'hex') || ' ' || encode(code_hash, 'escape') AS row FROM lfh.auth_code WHERE user_id = $1`,
      [firstTimer.id],
    );
    assert.equal(codeRows.rowCount, 2);
    for (const r of codeRows.rows) {
      assert.ok(!r.row.includes(firstCode) && !r.row.includes(firstCodeOld), 'auth_code holds the plain code');
    }
    const eventText = events.rows.map((r) => r.row).join('\n');
    for (const value of secrets) {
      assert.ok(!holds(eventText, value), `auth_event holds ${value.slice(0, 3)}…`);
    }
  });

  it('case 14: audit.auth_event has no column for an IP address', async () => {
    const cols = await owner.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = 'audit' AND table_name = 'auth_event'",
    );
    assert.deepEqual(cols.rows.map((c) => c.column_name).sort(), [
      'actor_user_id',
      'id',
      'kind',
      'occurred_at',
      'request_id',
      'user_id',
    ]);
  });

  it('case 14: outbox payloads hold only the code and, for a change of email, the address (§8.8)', async () => {
    const r = await owner.query<{ kind: string; keys: string[] }>(
      `SELECT kind::text, array(SELECT jsonb_object_keys(payload) ORDER BY 1) AS keys
       FROM lfh.notification WHERE auth_code_id IS NOT NULL AND payload IS NOT NULL`,
    );
    // A payload the outbox worker already cleared (sent, failed or cancelled; §8.8, §8.24) holds nothing, so
    // only rows that still have one are checked here. test/outbox.test.ts checks that ended rows have none.
    assert.ok(r.rowCount! > 0);
    assert.ok(r.rows.some((row) => row.kind === 'set_password_code'), 'a first-password code email is among them (ADR 0035)');
    for (const row of r.rows) {
      const allowed = row.kind === 'change_email_code' ? ['code', 'to'] : row.kind === 'change_email_notice' ? ['to'] : ['code'];
      assert.deepEqual(row.keys, allowed, row.kind);
    }
  });
});
