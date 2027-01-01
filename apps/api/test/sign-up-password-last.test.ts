import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type pg from 'pg';
import {
  type Answer,
  Browser,
  PASSWORD,
  createAccount,
  createInvite,
  createUnclaimedStaff,
  finishBody,
  latestCode,
} from './auth-kit.js';
import { type TestServer, loginPool, ownerPool, startServer } from './helpers.js';

// ADR 0071 and ADR 0072 (SKILL.md §3.15, §3.20, §3.21, §4.23) through HTTP to /api/v1: nobody can prepare an account for
// someone else's email, whoever stops halfway can finish, and a code needs an email on record. Synthetic people only.
// The direct database half is db/tests/46_invite_email_password_last.sql and 47_invite_email_concurrent.sh.

const STRANGERS = 'synthetic stranger pass 11';
const HERS = 'synthetic parent own pass 22';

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

const newEmail = (tag: string): string => `${tag}.${randomUUID().slice(0, 8)}@example.invalid`;
const post = (path: string, body: Record<string, unknown>): Promise<Answer> => new Browser(server).post(path, body);
/** What a signed-out sender can see of an answer, without what differs by request. */
const seen = (a: Answer): unknown => ({
  status: a.status,
  body: a.body && { ...a.body, requestId: undefined },
  cookies: a.setCookies.length,
  retry: a.headers.get('retry-after'),
});

interface Row {
  id: string;
  role: string;
  status: string;
  display_name: string;
  password_hash: string | null;
  email_verified_at: Date | null;
}
const account = async (email: string): Promise<Row> =>
  (await owner.query<Row>('SELECT id, role, status, display_name, password_hash, email_verified_at FROM lfh.app_user WHERE email = $1', [email])).rows[0]!;
const count = async (sql: string, id: string): Promise<number> => (await owner.query<{ n: number }>(sql, [id])).rows[0]!.n;
const codesSent = (id: string): Promise<number> =>
  count("SELECT count(*)::int AS n FROM lfh.auth_code WHERE user_id = $1 AND purpose = 'verify_email'", id);
const tries = (id: string): Promise<number> =>
  count("SELECT coalesce(sum(attempts), 0)::int AS n FROM lfh.auth_code WHERE user_id = $1 AND purpose = 'verify_email'", id);
const wrongFor = (code: string): string => (code === '000000' ? '111111' : '000000');

/** An account made before ADR 0072: it waits, with the password and the name somebody typed at sign-up. */
async function oldWaiting(email: string, password = STRANGERS): Promise<void> {
  const donor = await createAccount(owner, 'parent', { password });
  await owner.query(
    `INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at)
     SELECT $1, 'parent', 'pending_verification', 'Typed By A Stranger', password_hash, now() FROM lfh.app_user WHERE id = $2`,
    [email, donor.id],
  );
}

describe('a stranger with a leaked invite code who knows the email (ADR 0072)', () => {
  it('can’t leave a password behind: the parent’s own password works, the stranger’s never does, and the invite code links her', async () => {
    const email = newEmail('story');
    const inviteCode = await createInvite(owner, { contactEmail: email });

    // The stranger first. A password is not taken, by this route or any other, without the emailed code.
    const withPassword = await post('/auth/sign-up', { inviteCode, email, displayName: 'Stranger', password: STRANGERS });
    assert.equal(withPassword.status, 400);
    assert.equal(withPassword.body!.code, 'validation_failed');
    assert.equal((await post('/auth/sign-up', { inviteCode, email })).status, 202);
    const { id } = await account(email);
    const first = await latestCode(owner, id, 'verify_email_code');
    assert.equal((await post('/auth/verify-email', finishBody(email, wrongFor(first), STRANGERS, 'Stranger'))).body!.code, 'code_invalid');
    let row = await account(email);
    assert.deepEqual([row.status, row.password_hash, row.email_verified_at], ['pending_verification', null, null]);

    // The parent opens her invite and goes through the normal page.
    assert.equal((await post('/auth/sign-up', { inviteCode, email })).status, 202);
    const code = await latestCode(owner, id, 'verify_email_code');
    assert.equal((await post('/auth/verify-email', finishBody(email, code, HERS, '  Synthetic Real Parent '))).status, 204);
    row = await account(email);
    assert.deepEqual([row.id, row.role, row.status, row.display_name], [id, 'parent', 'active', 'Synthetic Real Parent']);
    assert.ok(row.email_verified_at);

    assert.equal((await new Browser(server).signIn(email, STRANGERS)).status, 401);
    const hers = new Browser(server);
    assert.equal((await hers.signIn(email, HERS)).status, 200);
    assert.deepEqual((await hers.post('/auth/invite', { inviteCode })).body, { result: 'linked' });
    assert.deepEqual((await hers.get('/portal/me')).body, { linked: true });
    const kinds = await owner.query<{ kind: string }>('SELECT kind::text FROM audit.auth_event WHERE user_id = $1 ORDER BY id', [id]);
    assert.deepEqual(kinds.rows.map((r) => r.kind).filter((k) => k === 'email_verified' || k === 'password_set'), ['email_verified', 'password_set']);
  });

  it('no request confirms a code alone', async () => {
    const email = newEmail('alone');
    await post('/auth/sign-up', { inviteCode: await createInvite(owner, { contactEmail: email }), email });
    const { id } = await account(email);
    const code = await latestCode(owner, id, 'verify_email_code');
    for (const body of [{ email, code }, { email, code, password: HERS }, { email, code, displayName: 'Synthetic' }, { ...finishBody(email, code), displayName: '   ' }]) {
      const res = await post('/auth/verify-email', body);
      assert.equal(res.status, 400);
      assert.equal(res.body!.code, 'validation_failed');
    }
    assert.equal((await account(email)).status, 'pending_verification');
    assert.equal(await tries(id), 0);
    assert.equal((await post('/auth/verify-email', finishBody(email, code))).status, 204, 'the code still works');
  });

  it('a password the rules refuse uses up neither the code nor a try', async () => {
    const email = newEmail('rules');
    await post('/auth/sign-up', { inviteCode: await createInvite(owner, { contactEmail: email }), email });
    const { id } = await account(email);
    const code = await latestCode(owner, id, 'verify_email_code');
    for (const [password, why] of [['fourteen chars', 'too_short'], ['000000000000000', 'breached']] as const) {
      for (let i = 0; i < 4; i += 1) {
        const res = await post('/auth/verify-email', finishBody(email, i % 2 ? code : wrongFor(code), password));
        assert.equal(res.status, 400);
        assert.deepEqual(res.body!.errors, [{ field: 'password', code: why }]);
      }
      // The same answer for an email with no account: it says nothing about the email.
      assert.deepEqual(seen(await post('/auth/verify-email', finishBody(newEmail('nobody'), code, password))), seen(await post('/auth/verify-email', finishBody(email, code, password))));
    }
    assert.equal(await tries(id), 0);
    assert.equal((await post('/auth/verify-email', finishBody(email, code))).status, 204);
  });

  it('two requests with the right code at the same moment: one password is saved', async () => {
    const email = newEmail('twice');
    await post('/auth/sign-up', { inviteCode: await createInvite(owner, { contactEmail: email }), email });
    const code = await latestCode(owner, (await account(email)).id, 'verify_email_code');
    const answers = await Promise.all([HERS, STRANGERS].map((p) => post('/auth/verify-email', finishBody(email, code, p))));
    assert.deepEqual(answers.map((a) => a.status).sort(), [204, 400]);
    const winner = answers[0]!.status === 204 ? [200, 401] : [401, 200];
    assert.deepEqual([(await new Browser(server).signIn(email, HERS)).status, (await new Browser(server).signIn(email, STRANGERS)).status], winner);
  });
});

describe('whoever stops halfway (ADR 0072 Decisions 3 to 5)', () => {
  it('sign-up again with the same live code sends a new code, and the old one is dead; 5 an hour in all, always the same answer', async () => {
    const email = newEmail('again');
    const inviteCode = await createInvite(owner, { contactEmail: email });
    const answers = [];
    for (let i = 0; i < 3; i += 1) answers.push(seen(await post('/auth/sign-up', { inviteCode, email })));
    const { id } = await account(email);
    assert.equal(await codesSent(id), 3);
    for (let i = 0; i < 2; i += 1) answers.push(seen(await post('/auth/verify-email/resend', { email })));
    assert.equal(await codesSent(id), 5);
    const fifth = await latestCode(owner, id, 'verify_email_code');
    answers.push(seen(await post('/auth/sign-up', { inviteCode, email })), seen(await post('/auth/verify-email/resend', { email })));
    assert.equal(await codesSent(id), 5, 'the two requests count together');
    for (const answer of answers) assert.deepEqual(answer, answers[0]);
    assert.equal(await count("SELECT count(*)::int AS n FROM lfh.auth_code WHERE user_id = $1 AND consumed_at IS NULL", id), 1, 'one live code');
    assert.equal((await post('/auth/verify-email', finishBody(email, fifth))).status, 204);
  });

  it('a dead invite code sends nothing to a waiting account', async () => {
    const email = newEmail('dead');
    await post('/auth/sign-up', { inviteCode: await createInvite(owner, { contactEmail: email }), email });
    const { id } = await account(email);
    const res = await post('/auth/sign-up', { inviteCode: await createInvite(owner, { contactEmail: email, state: 'voided' }), email });
    assert.equal(res.body!.code, 'invite_invalid');
    assert.equal(await codesSent(id), 1);
  });

  it('a waiting account whose row is locked: sign-up says accepted like the rest and sends nothing', async () => {
    const email = newEmail('locked');
    const inviteCode = await createInvite(owner, { contactEmail: email });
    const free = seen(await post('/auth/sign-up', { inviteCode, email }));
    const { id } = await account(email);
    const holder = await owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM lfh.app_user WHERE id = $1 FOR UPDATE', [id]);
      assert.deepEqual(seen(await post('/auth/sign-up', { inviteCode, email })), free);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
    assert.equal(await codesSent(id), 1);
  });

  it('an old waiting account: the password typed before never works, and the new one takes its place', async () => {
    const email = newEmail('old');
    await oldWaiting(email);
    assert.equal((await new Browser(server).signIn(email, STRANGERS)).status, 401);
    assert.equal((await post('/auth/verify-email/resend', { email })).status, 202);
    const { id } = await account(email);
    const code = await latestCode(owner, id, 'verify_email_code');
    assert.equal((await post('/auth/verify-email', finishBody(email, code, HERS, 'Synthetic Real Parent'))).status, 204);
    assert.equal((await account(email)).display_name, 'Synthetic Real Parent');
    assert.equal((await new Browser(server).signIn(email, STRANGERS)).status, 401);
    assert.equal((await new Browser(server).signIn(email, HERS)).status, 200);
  });

  it('sign-in answers no account, a waiting one, and a waiting one with the right old password like a wrong password, through the pause', async () => {
    const wrong = (await createAccount(owner, 'parent')).email;
    const nobody = newEmail('nobody');
    const unfinished = newEmail('unfinished');
    await post('/auth/sign-up', { inviteCode: await createInvite(owner, { contactEmail: unfinished }), email: unfinished });
    const old = newEmail('oldsignin');
    await oldWaiting(old, PASSWORD);
    for (let i = 1; i <= 6; i += 1) {
      const answers = [];
      for (const [email, password] of [[wrong, STRANGERS], [nobody, PASSWORD], [unfinished, PASSWORD], [old, PASSWORD]] as const) {
        answers.push(await new Browser(server).signIn(email, password));
      }
      // The pause started within the same second or the next one, so its length is compared with that slack.
      const waits = answers.map((a) => Number(a.headers.get('retry-after') ?? 0));
      assert.ok(Math.max(...waits) - Math.min(...waits) <= 5, `try ${i}: ${waits.join(', ')}`);
      const same = answers.map((a) => ({ status: a.status, code: a.body!.code, title: a.body!.title, detail: a.body!.detail, keys: Object.keys(a.body!).sort(), cookies: a.setCookies.length }));
      for (const s of same) assert.deepEqual(s, same[0], `try ${i}`);
      assert.equal(same[0]!.status, i < 5 ? 401 : 429, `try ${i}`);
    }
  });

  it('during a pause only the right emailed code learns of it; nothing is saved, and the code works after it (§3.15)', async () => {
    const email = newEmail('paused');
    await post('/auth/sign-up', { inviteCode: await createInvite(owner, { contactEmail: email }), email });
    const { id } = await account(email);
    const code = await latestCode(owner, id, 'verify_email_code');
    // Five failed sign-ins whose pause ends in 4 seconds, on the owner login (no API login can set the time).
    await owner.query(
      "INSERT INTO audit.auth_event (user_id, kind, occurred_at) SELECT $1, 'signin_failed', now() - interval '896 seconds' FROM generate_series(1, 5)",
      [id],
    );
    const nobody = await post('/auth/verify-email', finishBody(newEmail('nobody'), wrongFor(code)));
    assert.deepEqual(seen(await post('/auth/verify-email', finishBody(email, wrongFor(code)))), seen(nobody));
    const paused = await post('/auth/verify-email', finishBody(email, code));
    assert.equal(paused.status, 429);
    assert.ok(Number(paused.headers.get('retry-after')) > 0);
    assert.equal((await account(email)).password_hash, null);
    while ((await owner.query<{ on: boolean }>('SELECT lfh.auth_cooldown_until($1) IS NOT NULL AS on', [id])).rows[0]!.on) await sleep(100);
    assert.equal((await post('/auth/verify-email', finishBody(email, code))).status, 204);
  });
});

describe('a staff account nobody has claimed (SKILL.md §4.23)', () => {
  it('is never emailed, changed or activated by the parent routes, even with a live invite for its email and a verify_email code in the database', async () => {
    for (const role of ['admin', 'therapist'] as const) {
      const staff = await createUnclaimedStaff(owner, role);
      const before = await account(staff.email);
      const inviteCode = await createInvite(owner, { contactEmail: staff.email });
      const fresh = newEmail('fresh');
      const ok = await post('/auth/sign-up', { inviteCode: await createInvite(owner, { contactEmail: fresh }), email: fresh });
      assert.deepEqual(seen(await post('/auth/sign-up', { inviteCode, email: staff.email })), seen(ok), role);
      await post('/auth/verify-email/resend', { email: staff.email });
      assert.equal(await codesSent(staff.id), 0, role);
      assert.equal(await count('SELECT count(*)::int AS n FROM lfh.notification WHERE recipient_user_id = $1', staff.id), 0, role);

      // A row that only the owner login could write, with a code this test knows.
      const fixture = await account(fresh);
      const known = await latestCode(owner, fixture.id, 'verify_email_code');
      await owner.query(
        `INSERT INTO lfh.auth_code (user_id, purpose, code_hash, expires_at)
         SELECT $1, 'verify_email', code_hash, now() + interval '15 minutes' FROM lfh.auth_code WHERE user_id = $2 AND consumed_at IS NULL`,
        [staff.id, fixture.id],
      );
      const res = await post('/auth/verify-email', finishBody(staff.email, known));
      assert.deepEqual(seen(res), seen(await post('/auth/verify-email', finishBody(newEmail('nobody'), known))), role);
      assert.deepEqual(await account(staff.email), before, role);
    }
  });

  it('the sign-in database login itself can’t activate a waiting account or give it a password', async () => {
    const email = newEmail('direct');
    await oldWaiting(email);
    const { id } = await account(email);
    const auth = loginPool('lfh_auth');
    try {
      for (const sql of [
        "UPDATE lfh.app_user SET status = 'active', email_verified_at = now() WHERE id = $1",
        "UPDATE lfh.app_user SET password_hash = '$argon2id$x', password_changed_at = now() WHERE id = $1",
      ]) {
        await assert.rejects(auth.query(sql, [id]), (e: unknown) => (e as { code?: string }).code === 'LF018', sql);
      }
    } finally {
      await auth.end();
    }
    assert.equal((await account(email)).status, 'pending_verification');
  });
});

describe('an invite code needs an email on record (ADR 0071)', () => {
  it('a family with a phone only: an old code is refused at sign-up and by a signed-in parent', async () => {
    const inviteCode = await createInvite(owner, { contactEmail: null });
    const made = await post('/auth/sign-up', { inviteCode, email: newEmail('phone') });
    assert.equal(made.status, 400);
    assert.equal(made.body!.code, 'invite_invalid');
    const parent = await createAccount(owner, 'parent');
    const b = new Browser(server);
    await b.signIn(parent.email);
    assert.equal((await b.post('/auth/invite', { inviteCode })).body!.code, 'invite_invalid');
    assert.deepEqual((await b.get('/portal/me')).body, { linked: false });
  });

  it('the office changes the email after the code was made: the code is refused at sign-up, and after sign-up at linking', async () => {
    const office = new Browser(server);
    await office.signInFully(await createAccount(owner, 'coordinator'));
    const change = async (from: string, to: string): Promise<void> => {
      const g = (await owner.query<{ id: string }>('SELECT id FROM lfh.guardian WHERE contact_email = $1', [from])).rows[0]!;
      assert.equal((await office.request('PUT', `/staff/guardians/${g.id}/email`, { email: to }, { 'Idempotency-Key': randomUUID() })).status, 200);
    };
    const early = newEmail('early');
    const first = await createInvite(owner, { contactEmail: early });
    await change(early, newEmail('moved'));
    assert.equal((await post('/auth/sign-up', { inviteCode: first, email: early })).body!.code, 'invite_invalid');

    const late = newEmail('late');
    const moved = newEmail('moved');
    const second = await createInvite(owner, { contactEmail: late });
    await post('/auth/sign-up', { inviteCode: second, email: late });
    const code = await latestCode(owner, (await account(late)).id, 'verify_email_code');
    assert.equal((await post('/auth/verify-email', finishBody(late, code))).status, 204);
    await change(late, moved);
    const b = new Browser(server);
    await b.signIn(late);
    assert.equal((await b.post('/auth/invite', { inviteCode: second })).body!.code, 'invite_invalid');
    // Also with the new address: the code is void, not tied to whoever is on record now.
    assert.equal((await post('/auth/sign-up', { inviteCode: second, email: moved })).body!.code, 'invite_invalid');
  });
});
