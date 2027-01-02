import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import { createApp } from '../src/app.js';
import { EMAIL_CODE_MINUTES } from '../src/auth/limits.js';
import * as AUTH_SQL from '../src/auth/sql.js';
import { sqlState } from '../src/db/pool.js';
import { ConfigError, loadConfig, parseMailAllowlist } from '../src/config/config.js';
import { SmtpMailer } from '../src/mail/smtp-mailer.js';
import { MAILER, MailSendError, type Mailer } from '../src/mail/mailer.js';
import {
  CODE_EMAIL_KINDS,
  type CodeEmailKind,
  codeEmail,
  emailChangedNotice,
  previewLine,
  recoveryCodesNotice,
  detailsChangedNotice,
} from '../src/notifications/code-emails.js';
import { OutboxRunner } from '../src/notifications/outbox.runner.js';
import { WorkerDb } from '../src/notifications/worker-db.js';
import {
  BATCH,
  CODE_MINUTES,
  NOTICE_MINUTES,
  OutboxWorker,
  SENT_KINDS,
  type OutboxWorkerOptions,
  accountFits,
  classify,
  retryDelaySeconds,
} from '../src/notifications/outbox.worker.js';
import { Browser, NEW_PASSWORD, PASSWORD, createAccount, createInvite, createUnclaimedStaff, finishBody, syntheticEmail } from './auth-kit.js';
import { type FakeSmtp, closedPort, startFakeSmtp } from './fake-smtp.js';
import { ORIGIN, type TestServer, apiDbEnv, holdsCode, loginPool, ownerPool, postRequest, startServer, testDbEnv, validBody } from './helpers.js';

// The outbox worker for code emails (ADR 0038; SKILL.md §8.5, §8.6, §8.8, §8.24; DM 3.7), against PostgreSQL
// on the real lfh_worker login and a fake SMTP server on this machine (ADR 0038 Decision 8). Nothing is sent
// to a real mail server. Synthetic accounts, addresses and codes only (§1.3).
//
// Time is never waited for: a row is made older, or its next try made due, by the owner login, and every
// decision uses the database clock.

const CLINIC_INBOX = 'clinic.inbox@example.invalid';
const MAIL_FROM = 'Love Faith Hope <notify@example.invalid>';
/** Put in every scripted refusal, next to the recipient, the way a real server quotes it. */
const REPLY_MARKER = 'synthetic-reply-text-7731';

let server: TestServer;
let owner: pg.Pool;
let workerPool: pg.Pool;
let fake: FakeSmtp;
let worker: OutboxWorker;

/** Everything that must never reach a log, an audit row or last_error_code (permission case 14). */
const usedCodes: string[] = [];
const usedAddresses: string[] = [];
let changeLogFrom = '0';

/** The worker's settings in these tests; `allowlist` set only for the staging-list tests. */
function workerOptions(allowlist: readonly string[] | null = null): OutboxWorkerOptions {
  return { replyTo: CLINIC_INBOX, publicOrigin: ORIGIN, allowlist };
}

function mailerTo(port: number): SmtpMailer {
  return new SmtpMailer(
    { host: '127.0.0.1', port, user: 'synthetic-smtp-user', pass: 'synthetic-smtp-key' },
    MAIL_FROM,
    { ca: fake.cert, servername: 'localhost' },
  );
}

before(async () => {
  server = await startServer(); // MAIL_TRANSPORT=memory: its own worker does not run (test j)
  owner = ownerPool();
  workerPool = loginPool('lfh_worker');
  fake = await startFakeSmtp();
  worker = new OutboxWorker(workerPool, mailerTo(fake.port), workerOptions());
  changeLogFrom = (await owner.query<{ id: string }>('SELECT coalesce(max(id), 0)::text AS id FROM audit.change_log')).rows[0]!.id;
});
after(async () => {
  await fake.close();
  await workerPool.end();
  await owner.end();
  await server.close();
});
beforeEach(async () => {
  fake.reset();
  // Rows an earlier test (or test file: the booking tests leave booking rows queued) left waiting are ended, so each
  // test sees only its own.
  await owner.query(
    `UPDATE lfh.notification SET status = 'cancelled', payload = NULL, locked_at = NULL
     WHERE kind = ANY($1::lfh.notification_kind[]) AND status IN ('pending', 'sending')`,
    [SENT_KINDS],
  );
});

let codeCounter = 0;
/** A synthetic 6-digit code, different each time. */
function nextCode(): string {
  codeCounter += 1;
  const code = String(770000 + codeCounter);
  usedCodes.push(code);
  return code;
}

async function account(role: 'parent' | 'admin' = 'parent'): Promise<{ id: string; email: string }> {
  const a = await createAccount(owner, role);
  usedAddresses.push(a.email);
  return a;
}

async function unclaimedStaff(): Promise<{ id: string; email: string }> {
  const a = await createUnclaimedStaff(owner, 'admin');
  usedAddresses.push(a.email);
  return a;
}

/** A parent who signed up and has not confirmed the email yet. */
async function unverifiedParent(): Promise<{ id: string; email: string }> {
  const a = await account('parent');
  await owner.query("UPDATE lfh.app_user SET status = 'pending_verification', email_verified_at = NULL WHERE id = $1", [a.id]);
  return a;
}

/** Queues one outbox row on the owner login, as lfh_auth would have (DM 3.7). Returns its ID. */
async function queue(kind: CodeEmailKind, userId: string, payload: Record<string, string>): Promise<string> {
  const r = await owner.query<{ id: string }>(
    `INSERT INTO lfh.notification (kind, channel, recipient_user_id, payload)
     VALUES ($1::lfh.notification_kind, 'email', $2, $3::jsonb) RETURNING id`,
    [kind, userId, JSON.stringify(payload)],
  );
  return r.rows[0]!.id;
}

/** Makes the row look as if it was queued this many minutes ago. */
async function queuedMinutesAgo(id: string, minutes: number): Promise<void> {
  await owner.query('UPDATE lfh.notification SET created_at = now() - make_interval(mins => $2) WHERE id = $1', [id, minutes]);
}

/** Makes the next try due now (instead of waiting out the backoff). */
async function makeDue(id: string): Promise<void> {
  await owner.query('UPDATE lfh.notification SET next_attempt_at = now() WHERE id = $1', [id]);
}

interface RowState {
  status: string;
  attempts: number;
  payload: Record<string, string> | null;
  last_error_code: string | null;
  sent: boolean;
  locked: boolean;
  wait_seconds: number;
}

async function state(id: string): Promise<RowState> {
  const r = await owner.query<RowState>(
    `SELECT status::text, attempts, payload, last_error_code, sent_at IS NOT NULL AS sent, locked_at IS NOT NULL AS locked,
            extract(epoch FROM next_attempt_at - now())::int AS wait_seconds
     FROM lfh.notification WHERE id = $1`,
    [id],
  );
  return r.rows[0]!;
}

/** The six digits on a line of their own in the text part. */
function codeIn(raw: string): string {
  const code = /^(\d{6})$/m.exec(raw.replace(/\r/g, ''))?.[1];
  assert.ok(code, 'the email holds a 6-digit code on its own line');
  return code;
}

function header(raw: string, name: string): string {
  return new RegExp(`^${name}: (.*)$`, 'mi').exec(raw.replace(/\r/g, ''))?.[1] ?? '';
}

/**
 * The recovery codes notice without the two places that hold the clock: the "on {date} at {time} (Manila
 * time)" phrase, in every part, and the Date header. Both can hold a 10 (October, the 10th, 10 o'clock, :10),
 * which is not a number of codes. Nothing else is removed, so the "no number of codes" check still sees the
 * rest of the email.
 */
function withoutWhen(body: string): string {
  return body.replace(/staff account on [^(<]*\(Manila time\)/g, 'staff account on WHEN (Manila time)').replace(/^Date: .*$/gim, 'Date: WHEN');
}

function assertEndedClean(s: RowState, status: string, attempts: number): void {
  assert.equal(s.status, status);
  assert.equal(s.payload, null, 'payload is cleared (§8.8)');
  assert.equal(s.attempts, attempts, 'attempts counts real tries');
  assert.equal(s.locked, false);
  assert.equal(s.sent, status === 'sent');
}

describe('code email text (SKILL.md §3.5, §8.9, §8.10, §8.14)', () => {
  it('each kind has a generic subject and preview line: no code, no name; the body has the code once per part and no link', () => {
    const code = '918273';
    for (const kind of CODE_EMAIL_KINDS) {
      const mail =
        kind === 'change_email_notice'
          ? emailChangedNotice('old.address@example.test', new Date(), CLINIC_INBOX)
          : kind === 'recovery_codes_notice'
            ? recoveryCodesNotice('someone@example.test', new Date(), CLINIC_INBOX)
            : kind === 'details_changed_notice'
              ? detailsChangedNotice('someone@example.test', new Date(), CLINIC_INBOX)
              : codeEmail(kind, 'someone@example.test', code, CLINIC_INBOX);
      assert.equal(mail.replyTo, CLINIC_INBOX, `${kind}: Reply-To is the clinic inbox`);
      assert.doesNotMatch(mail.subject, /\d/, `${kind}: the subject holds no digit, so no code`);
      assert.doesNotMatch(previewLine(kind), /\d/, `${kind}: the preview line holds no code`);
      assert.ok(mail.html.indexOf(previewLine(kind)) < mail.html.indexOf('Hello'), `${kind}: the preview line comes first in the HTML part`);
      for (const part of [mail.subject, mail.text, mail.html]) {
        assert.doesNotMatch(part, /https?:|href=|www\./i, `${kind}: no link (§3.5)`);
        assert.ok(!part.includes('someone@example.test') && !part.includes('old.address@example.test'), `${kind}: no address in the text`);
      }
      if (kind === 'change_email_notice' || kind === 'recovery_codes_notice' || kind === 'details_changed_notice') {
        assert.doesNotMatch(mail.text, /\d{6}/, 'the notice holds no code');
      } else {
        assert.equal(mail.text.split(code).length - 1, 1, `${kind}: the code once in the text part`);
        assert.equal(mail.html.split(code).length - 1, 1, `${kind}: the code once in the HTML part`);
        assert.ok(mail.text.includes(`${EMAIL_CODE_MINUTES} minutes`), `${kind}: says how long the code works`);
      }
    }
  });

  it('the changed-email notice says the day, where the clinic’s emails go now and both ways to reach the clinic, never the new address (§3.17)', () => {
    // 2026-12-23 09:30 in Manila.
    const mail = emailChangedNotice('old.address@example.test', new Date('2026-12-23T01:30:00Z'), CLINIC_INBOX);
    for (const part of [mail.text, mail.html]) {
      assert.match(part, /account was changed on [^.]*23[^.]*\. This address is no longer used to sign in, and the clinic(’|&#39;|&rsquo;)s emails now go to the new address\./);
      assert.match(part, /If you did this, you don(’|&#39;|&rsquo;)t need to do anything\./);
      assert.match(part, /If you didn(’|&#39;|&rsquo;)t, call the clinic at .+ or reply to this email straight away\./);
      assert.doesNotMatch(part, /@/, 'no address at all: not the old one, not the new one');
      assert.doesNotMatch(part, /\d{1,2}:\d{2}/, 'the day only, not the time');
    }
    assert.doesNotMatch(mail.subject, /\d/);
  });

  it('the worker and the database agree on how long a code lasts (SKILL.md §3.6)', () => {
    assert.equal(CODE_MINUTES, EMAIL_CODE_MINUTES);
    for (const statement of [AUTH_SQL.INSERT_CODE, AUTH_SQL.INSERT_CHANGE_EMAIL_CODE]) {
      assert.ok(statement.includes(`now() + interval '${EMAIL_CODE_MINUTES} minutes'`), 'auth_code.expires_at uses the same number');
    }
  });
});

describe('outbox worker rules without a database (ADR 0038 Decisions 3, 5, 6; SKILL.md §8.6)', () => {
  it('the recovery codes notice test ignores only the clock: 10:10:10 on 10 October passes, a "10" anywhere else still fails', () => {
    // 02:10:10 UTC is 10:10 AM in Manila, on 10 October: every part of the date and time is a 10.
    const at = new Date('2026-10-10T02:10:10Z');
    const mail = recoveryCodesNotice('someone@example.test', at, CLINIC_INBOX);
    const raw = `Date: Sat, 10 Oct 2026 02:10:10 +0000\nSubject: ${mail.subject}\n\n${mail.text}\n\n${mail.html}`;
    assert.match(raw, /\b10\b/, 'the trap is really there before the clock is removed');
    assert.doesNotMatch(withoutWhen(raw), /\b10\b|\bten\b/i, 'and gone after');
    assert.equal((raw.match(/staff account on [^(<]*\(Manila time\)/g) ?? []).length, 2, 'the phrase in both parts');
    for (const planted of ['You have 10 new codes.', 'ten codes', '<p>10</p>']) {
      assert.match(withoutWhen(`${raw}\n${planted}`), /\b10\b|\bten\b/i, `a number of codes is still caught: ${planted}`);
    }
  });

  it('SKILL.md §8.6: the backoff is 1, 5, 15, 60 minutes, then hourly, and the notice is worked on for 24 hours', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map((n) => retryDelaySeconds(n) / 60), [1, 5, 15, 60, 60, 60, 60]);
    assert.equal(NOTICE_MINUTES, 24 * 60);
  });

  it('ADR 0038 Decisions 5 and 6: an error is classed by its SMTP reply only, and its code is short', () => {
    assert.deepEqual(classify(new MailSendError('EENVELOPE', 550)), { permanent: true, code: 'smtp_550' });
    assert.deepEqual(classify(new MailSendError('EMESSAGE', 554)), { permanent: true, code: 'smtp_554' });
    assert.deepEqual(classify(new MailSendError('EAUTH', 535)), { permanent: true, code: 'smtp_535' });
    assert.deepEqual(classify(new MailSendError('EENVELOPE', 451)), { permanent: false, code: 'smtp_451' });
    assert.deepEqual(classify(new MailSendError('EMESSAGE', 421)), { permanent: false, code: 'smtp_421' });
    assert.deepEqual(classify(new MailSendError('ESOCKET', undefined)), { permanent: false, code: 'smtp_esocket' });
    assert.deepEqual(classify(new MailSendError('ETIMEDOUT', undefined)), { permanent: false, code: 'smtp_etimedout' });
    assert.deepEqual(classify(new Error('someone@example.test refused')), { permanent: false, code: 'send_error' });
    for (const e of [new MailSendError('EENVELOPE', 550), new MailSendError('UNKNOWN', undefined), new Error('x')]) {
      assert.match(classify(e).code, /^[a-z0-9_]{1,40}$/, 'fits the last_error_code CHECK');
    }
  });

  it('ADR 0038 Decision 3: which account still fits which email, from role and status alone', () => {
    const fits = (kind: CodeEmailKind, role: string, status: string): boolean => accountFits(kind, role, status);
    // set_password_code: only a staff account still waiting for its first password.
    assert.equal(fits('set_password_code', 'admin', 'pending_verification'), true);
    assert.equal(fits('set_password_code', 'therapist', 'pending_verification'), true);
    assert.equal(fits('set_password_code', 'admin', 'active'), false, 'claimed');
    assert.equal(fits('set_password_code', 'admin', 'disabled'), false, 'the undo step');
    assert.equal(fits('set_password_code', 'parent', 'pending_verification'), false);
    // reset_password_code and change_email_code: only an active account.
    for (const kind of ['reset_password_code', 'change_email_code'] as const) {
      assert.equal(fits(kind, 'parent', 'active'), true);
      for (const status of ['pending_verification', 'disabled', 'erased']) {
        assert.equal(fits(kind, 'parent', status), false, `${kind} ${status}`);
      }
    }
    // recovery_codes_notice (ADR 0045, DM 3.7): no code, so anything but erased, as the change-of-email notice.
    for (const status of ['active', 'pending_verification', 'disabled']) {
      assert.equal(fits('recovery_codes_notice', 'therapist', status), true, `recovery_codes_notice ${status}`);
    }
    assert.equal(fits('recovery_codes_notice', 'therapist', 'erased'), false);
    assert.equal(fits('verify_email_code', 'parent', 'pending_verification'), true);
    assert.equal(fits('verify_email_code', 'admin', 'pending_verification'), false, '§4.23: never to an unclaimed staff account');
    assert.equal(fits('verify_email_code', 'parent', 'active'), false);
    assert.equal(fits('verify_email_code', 'parent', 'disabled'), false);
    assert.equal(fits('change_email_notice', 'parent', 'active'), true);
    assert.equal(fits('change_email_notice', 'parent', 'disabled'), true, 'a notice about a change that happened still goes');
    assert.equal(fits('change_email_notice', 'parent', 'erased'), false);
  });
});

describe('(a) each of the five kinds is sent to the right address and ends sent with no payload (DM 3.7)', () => {
  it('(a) through the real API: sign-up, change of email, forgot password and a first staff password each send one email, and the emailed code works', async () => {
    // verify_email_code -> the account email.
    const email = syntheticEmail('outbox.parent');
    const invite = await createInvite(owner, { contactEmail: email });
    const newEmail = syntheticEmail('outbox.moved');
    usedAddresses.push(email, newEmail);
    const b = new Browser(server);
    assert.equal((await b.post('/auth/sign-up', { inviteCode: invite, email })).status, 202);
    const userId = (await owner.query<{ id: string }>('SELECT id FROM lfh.app_user WHERE email = $1', [email])).rows[0]!.id;
    assert.equal(fake.messages.length, 0, 'nothing is sent until the worker runs');
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assert.deepEqual(fake.messages[0]!.to, [email]);
    const verifyCode = codeIn(fake.messages[0]!.raw);
    usedCodes.push(verifyCode);
    assert.equal(header(fake.messages[0]!.raw, 'Reply-To'), CLINIC_INBOX);
    assert.doesNotMatch(header(fake.messages[0]!.raw, 'Subject'), /\d/);
    assert.equal((await b.post('/auth/verify-email', finishBody(email, verifyCode))).status, 204, 'the emailed code confirms the email');

    // change_email_code -> payload.to (the new address); change_email_notice -> payload.to (the old address).
    assert.equal((await b.signIn(email)).status, 200);
    assert.equal((await b.post('/auth/email', { currentPassword: PASSWORD, newEmail })).status, 202);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assert.deepEqual(fake.messages[1]!.to, [newEmail], 'the code goes to the new address');
    const changeCode = codeIn(fake.messages[1]!.raw);
    usedCodes.push(changeCode);
    assert.equal((await b.post('/auth/email/confirm', { code: changeCode })).status, 204);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assert.deepEqual(fake.messages[2]!.to, [email], 'the notice goes to the old address');
    assert.doesNotMatch(fake.messages[2]!.raw, /^\d{6}\r?$/m, 'the notice holds no code');
    assert.ok(!fake.messages[2]!.raw.includes(newEmail), 'the notice does not name the new address');

    // reset_password_code -> the account email (now the new one).
    assert.equal((await new Browser(server).post('/auth/forgot-password', { email: newEmail })).status, 202);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assert.deepEqual(fake.messages[3]!.to, [newEmail]);
    const resetCode = codeIn(fake.messages[3]!.raw);
    usedCodes.push(resetCode);
    assert.equal(
      (await new Browser(server).post('/auth/reset-password', { email: newEmail, code: resetCode, newPassword: NEW_PASSWORD })).status,
      204,
      'the emailed code resets the password',
    );

    // set_password_code -> the staff account email (the first staff sign-in, ADR 0034, ADR 0035).
    const staff = await unclaimedStaff();
    assert.equal((await new Browser(server).post('/auth/forgot-password', { email: staff.email })).status, 202);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assert.deepEqual(fake.messages[4]!.to, [staff.email]);
    usedCodes.push(codeIn(fake.messages[4]!.raw));

    assert.equal(fake.messages.length, 5);
    assert.equal(fake.seen.refusedPlain, 0, 'every message went over TLS, signed in');
    const rows = await owner.query<{ kind: string; status: string; payload: unknown; sent: boolean; attempts: number }>(
      `SELECT kind::text, status::text, payload, sent_at IS NOT NULL AS sent, attempts
       FROM lfh.notification WHERE recipient_user_id = ANY($1) ORDER BY created_at, id`,
      [[userId, staff.id]],
    );
    assert.deepEqual(
      rows.rows.map((r) => r.kind),
      ['verify_email_code', 'change_email_code', 'change_email_notice', 'reset_password_code', 'set_password_code'],
    );
    for (const r of rows.rows) {
      assert.deepEqual({ status: r.status, payload: r.payload, sent: r.sent, attempts: r.attempts }, { status: 'sent', payload: null, sent: true, attempts: 1 }, r.kind);
    }
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 0 }, 'a second pass sends nothing again (§15.9)');
    assert.equal(fake.messages.length, 5);
  });
});

describe('SKILL.md §8.24: a code email is sent only while its code can still be used and only if the account still fits the code', () => {
  it('(b) a set_password_code whose account was disabled by the undo step is not sent: cancelled, payload cleared', async () => {
    const staff = await unclaimedStaff();
    assert.equal((await new Browser(server).post('/auth/forgot-password', { email: staff.email })).status, 202);
    const row = (await owner.query<{ id: string; code: string }>(
      `SELECT id, payload->>'code' AS code FROM lfh.notification WHERE recipient_user_id = $1 AND kind = 'set_password_code'`,
      [staff.id],
    )).rows[0]!;
    usedCodes.push(row.code);
    // What infra/first-staff-account-undo.sql does to an unclaimed staff account (ADR 0034 Decision 5).
    await owner.query("UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1 AND password_hash IS NULL", [staff.id]);

    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 1 });
    assert.equal(fake.messages.length, 0);
    assert.equal(fake.seen.connections, 0, 'the mail server was not even contacted');
    assertEndedClean(await state(row.id), 'cancelled', 0);
  });

  it('(b) a set_password_code is not sent either once the account was claimed or is a parent account', async () => {
    const claimed = await account('admin'); // active, has a password
    const parent = await unverifiedParent();
    const a = await queue('set_password_code', claimed.id, { code: nextCode() });
    const b = await queue('set_password_code', parent.id, { code: nextCode() });
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 2 });
    assert.equal(fake.messages.length, 0);
    assertEndedClean(await state(a), 'cancelled', 0);
    assertEndedClean(await state(b), 'cancelled', 0);
  });

  it('(c) a reset_password_code for an account that is not active is not sent: cancelled, payload cleared', async () => {
    const disabled = await account('parent');
    const pending = await unverifiedParent();
    const stillActive = await account('parent');
    const a = await queue('reset_password_code', disabled.id, { code: nextCode() });
    const b = await queue('reset_password_code', pending.id, { code: nextCode() });
    const c = await queue('reset_password_code', stillActive.id, { code: nextCode() });
    // Disabled after the code was queued, before the worker got to it.
    await owner.query("UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1", [disabled.id]);

    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 2 });
    assert.deepEqual(fake.messages.map((m) => m.to), [[stillActive.email]], 'only the active account got its email');
    assertEndedClean(await state(a), 'cancelled', 0);
    assertEndedClean(await state(b), 'cancelled', 0);
    assertEndedClean(await state(c), 'sent', 1);
  });

  it('(c) the other code kinds follow the same rule: a verify code only while unverified, a change-of-email code only while active', async () => {
    const verified = await account('parent'); // already active
    const disabled = await account('parent');
    await owner.query("UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1", [disabled.id]);
    const moved = syntheticEmail('outbox.never');
    usedAddresses.push(moved);
    const a = await queue('verify_email_code', verified.id, { code: nextCode() });
    const b = await queue('change_email_code', disabled.id, { code: nextCode(), to: moved });
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 2 });
    assert.equal(fake.messages.length, 0);
    assertEndedClean(await state(a), 'cancelled', 0);
    assertEndedClean(await state(b), 'cancelled', 0);
  });

  it('(d) a code row older than the code lasts, never tried, is not sent: cancelled, payload cleared', async () => {
    const user = await account('parent');
    const tooOld = await queue('reset_password_code', user.id, { code: nextCode() });
    const stillGood = await queue('reset_password_code', user.id, { code: nextCode() });
    await queuedMinutesAgo(tooOld, EMAIL_CODE_MINUTES + 1);
    await queuedMinutesAgo(stillGood, EMAIL_CODE_MINUTES - 2);

    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 1 });
    assertEndedClean(await state(tooOld), 'cancelled', 0);
    assertEndedClean(await state(stillGood), 'sent', 1);
    assert.equal(fake.messages.length, 1, 'only the code that still works was emailed');
  });

  it('(e) SMTP 4xx: retried on the §8.6 schedule with the payload kept; when the next try no longer fits in the code’s time it ends failed, payload cleared, nothing sent', async () => {
    const user = await account('parent');
    const id = await queue('reset_password_code', user.id, { code: nextCode() });
    fake.reply = { rcpt: `451 4.7.1 ${REPLY_MARKER} greylisted {to}` };

    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });
    let s = await state(id);
    assert.deepEqual({ status: s.status, attempts: s.attempts, code: s.last_error_code }, { status: 'pending', attempts: 1, code: 'smtp_451' });
    assert.ok(s.payload?.code, 'the code is kept for the retry');
    assert.ok(s.wait_seconds > 50 && s.wait_seconds <= 60, `first retry after 1 minute (${s.wait_seconds}s)`);

    // Not due yet: another pass leaves it alone.
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 0 });
    assert.equal(fake.seen.rcptCommands, 1);

    await makeDue(id);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });
    s = await state(id);
    assert.deepEqual({ status: s.status, attempts: s.attempts }, { status: 'pending', attempts: 2 });
    assert.ok(s.wait_seconds > 290 && s.wait_seconds <= 300, `second retry after 5 minutes (${s.wait_seconds}s)`);

    // Third try fails too. The next one would be 15 minutes on: after the code has run out. So it ends now.
    await makeDue(id);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    s = await state(id);
    assertEndedClean(s, 'failed', 3);
    assert.equal(s.last_error_code, 'smtp_451');
    assert.equal(fake.messages.length, 0, 'nothing was sent');

    await makeDue(id);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 0 }, 'a failed row is not picked again');
  });

  it('(e) a row that was tried and whose code has since run out ends failed, payload cleared, even though the mail server is well again', async () => {
    const user = await account('parent');
    const id = await queue('reset_password_code', user.id, { code: nextCode() });
    fake.reply = { data: `451 4.3.0 ${REPLY_MARKER} try again later {to}` };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });

    fake.reset(); // the server accepts mail again
    await queuedMinutesAgo(id, EMAIL_CODE_MINUTES + 1);
    await makeDue(id);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    const s = await state(id);
    assertEndedClean(s, 'failed', 1);
    assert.equal(s.last_error_code, 'smtp_451', 'the code of the last real try is kept');
    assert.equal(fake.messages.length, 0, 'a dead code is never emailed');
    assert.equal(fake.seen.connections, 0);
  });

  it('(e) a temporary error that clears in time: the retry sends the email', async () => {
    const user = await account('parent');
    const id = await queue('reset_password_code', user.id, { code: nextCode() });
    fake.reply = { rcpt: `450 4.2.1 ${REPLY_MARKER} mailbox busy {to}` };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });
    fake.reset();
    await makeDue(id);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    const s = await state(id);
    assertEndedClean(s, 'sent', 2);
    assert.equal(s.last_error_code, null);
    assert.deepEqual(fake.messages.map((m) => m.to), [[user.email]]);
  });

  it('(e) no connection to the mail server: retried, and failed with the payload cleared once the code has run out', async () => {
    const user = await account('parent');
    const id = await queue('reset_password_code', user.id, { code: nextCode() });
    const offline = new OutboxWorker(workerPool, mailerTo(await closedPort()), workerOptions());

    assert.deepEqual(await offline.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });
    let s = await state(id);
    assert.equal(s.status, 'pending');
    assert.match(s.last_error_code ?? '', /^smtp_e[a-z]+$/, 'a short code, not the error text');
    assert.ok(s.payload?.code);
    assert.ok(s.wait_seconds > 50 && s.wait_seconds <= 60);

    await queuedMinutesAgo(id, EMAIL_CODE_MINUTES + 1);
    await makeDue(id);
    assert.deepEqual(await offline.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    s = await state(id);
    assertEndedClean(s, 'failed', 1);
    assert.equal(fake.messages.length, 0);
  });

  it('(e) the change-of-email notice carries no code, so it gets the whole §8.6 schedule: retried past 15 minutes, hourly later, ended after 24 hours', async () => {
    const user = await account('parent');
    const oldAddress = syntheticEmail('outbox.old');
    usedAddresses.push(oldAddress);
    const id = await queue('change_email_notice', user.id, { to: oldAddress });
    await queuedMinutesAgo(id, 20);
    fake.reply = { rcpt: `451 4.7.1 ${REPLY_MARKER} later {to}` };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });
    assert.equal((await state(id)).status, 'pending', 'not bound by the 15 minutes of a code');

    await owner.query('UPDATE lfh.notification SET attempts = 5, next_attempt_at = now() WHERE id = $1', [id]);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });
    let s = await state(id);
    assert.equal(s.attempts, 6);
    assert.ok(s.wait_seconds > 3590 && s.wait_seconds <= 3600, `hourly after the fourth retry (${s.wait_seconds}s)`);
    assert.deepEqual(s.payload, { to: oldAddress }, 'the address is kept for the retry');

    await queuedMinutesAgo(id, 24 * 60 + 1);
    await makeDue(id);
    fake.reset();
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    s = await state(id);
    assertEndedClean(s, 'failed', 6);
    assert.equal(fake.messages.length, 0);
  });

  it('(f) SMTP 5xx: failed at once, payload cleared, never retried', async () => {
    const user = await account('parent');
    const id = await queue('reset_password_code', user.id, { code: nextCode() });
    fake.reply = { rcpt: `550 5.1.1 ${REPLY_MARKER} no such mailbox {to}` };

    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    const s = await state(id);
    assertEndedClean(s, 'failed', 1);
    assert.equal(s.last_error_code, 'smtp_550');

    fake.reset();
    await makeDue(id);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 0 });
    assert.equal(fake.messages.length, 0);
    assert.equal(fake.seen.connections, 0);
  });

  it('(f) ADR 0038 Decision 6: a sending-limit refusal is treated by its reply class only: 5xx fails at once, 4xx is retried', async () => {
    const user = await account('parent');
    const permanent = await queue('reset_password_code', user.id, { code: nextCode() });
    fake.reply = { data: `554 5.7.1 ${REPLY_MARKER} daily sending limit reached {to}` };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    const p = await state(permanent);
    assertEndedClean(p, 'failed', 1);
    assert.equal(p.last_error_code, 'smtp_554');

    const temporary = await queue('reset_password_code', user.id, { code: nextCode() });
    fake.reply = { data: `452 4.5.3 ${REPLY_MARKER} daily sending limit reached {to}` };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });
    const t = await state(temporary);
    assert.deepEqual({ status: t.status, code: t.last_error_code }, { status: 'pending', code: 'smtp_452' });
    assert.equal(fake.messages.length, 0);
  });

  it('Guardian run 1, finding 1: two requests for a code inside one poll send only the newest; the replaced one is cancelled, payload cleared', async () => {
    // Through the real API: the second request makes the first code unusable (auth module, DM 1.1).
    const user = await account('parent');
    assert.equal((await new Browser(server).post('/auth/forgot-password', { email: user.email })).status, 202);
    assert.equal((await new Browser(server).post('/auth/forgot-password', { email: user.email })).status, 202);
    const rows = await owner.query<{ id: string; code: string }>(
      `SELECT id, payload->>'code' AS code FROM lfh.notification WHERE recipient_user_id = $1 ORDER BY id`,
      [user.id],
    );
    assert.equal(rows.rowCount, 2);
    usedCodes.push(rows.rows[0]!.code, rows.rows[1]!.code);

    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 1 });
    assertEndedClean(await state(rows.rows[0]!.id), 'cancelled', 0);
    assertEndedClean(await state(rows.rows[1]!.id), 'sent', 1);
    assert.equal(fake.messages.length, 1);
    const emailed = codeIn(fake.messages[0]!.raw);
    assert.equal(emailed, rows.rows[1]!.code, 'only the newest code was emailed');
    assert.equal(
      (await new Browser(server).post('/auth/reset-password', { email: user.email, code: emailed, newPassword: NEW_PASSWORD })).status,
      204,
      'and it is the code that works',
    );
  });

  it('Guardian run 1, finding 1: a 4xx outage followed by "send again" sends only the newest; the older row was tried, so it ends failed, payload cleared', async () => {
    const user = await account('parent');
    const first = await queue('reset_password_code', user.id, { code: nextCode() });
    fake.reply = { rcpt: `451 4.7.1 ${REPLY_MARKER} greylisted {to}` };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });

    // The person asks again; the mail server is well again; the first row's retry falls due.
    const newestCode = nextCode();
    const second = await queue('reset_password_code', user.id, { code: newestCode });
    fake.reset();
    await makeDue(first);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 1, retries: 0, cancelled: 0 });
    const f = await state(first);
    assertEndedClean(f, 'failed', 1);
    assert.equal(f.last_error_code, 'smtp_451', 'the code of its one real try is kept');
    assertEndedClean(await state(second), 'sent', 1);
    assert.deepEqual(fake.messages.map((m) => codeIn(m.raw)), [newestCode], 'the replaced code was never emailed');
  });

  it('Guardian run 1, finding 1: a newer row already sent, failed or cancelled still replaces the older one', async () => {
    const user = await account('parent');
    const older = await queue('reset_password_code', user.id, { code: nextCode() });
    const newer = await queue('reset_password_code', user.id, { code: nextCode() });
    await owner.query(`UPDATE lfh.notification SET status = 'cancelled', payload = NULL WHERE id = $1`, [newer]);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 1 });
    assertEndedClean(await state(older), 'cancelled', 0);
    assert.equal(fake.messages.length, 0);
  });

  it('Guardian run 1, finding 1: a newer row of a different kind, or for a different recipient, does not cancel a code email; nor does a second change-of-email notice cancel the first', async () => {
    const user = await account('parent');
    const other = await account('parent');
    const moved = syntheticEmail('outbox.newaddr');
    const oldA = syntheticEmail('outbox.old.a');
    const oldB = syntheticEmail('outbox.old.b');
    usedAddresses.push(moved, oldA, oldB);
    const reset = await queue('reset_password_code', user.id, { code: nextCode() });
    const change = await queue('change_email_code', user.id, { code: nextCode(), to: moved }); // same recipient, other kind
    const others = await queue('reset_password_code', other.id, { code: nextCode() }); // same kind, other recipient
    const noticeA = await queue('change_email_notice', user.id, { to: oldA });
    const noticeB = await queue('change_email_notice', user.id, { to: oldB }); // same kind and recipient, but no code
    assert.deepEqual(await worker.runOnce(), { sent: 5, failed: 0, retries: 0, cancelled: 0 });
    for (const id of [reset, change, others, noticeA, noticeB]) {
      assertEndedClean(await state(id), 'sent', 1);
    }
    assert.deepEqual(fake.messages.map((m) => m.to[0]).sort(), [user.email, moved, other.email, oldA, oldB].sort());
  });

  it('Guardian run 1, finding 1: a newer change-of-email code replaces the older one, also when it goes to another address', async () => {
    const user = await account('parent');
    const first = syntheticEmail('outbox.first.try');
    const second = syntheticEmail('outbox.second.try');
    usedAddresses.push(first, second);
    const older = await queue('change_email_code', user.id, { code: nextCode(), to: first });
    const newer = await queue('change_email_code', user.id, { code: nextCode(), to: second });
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 1 });
    assertEndedClean(await state(older), 'cancelled', 0);
    assertEndedClean(await state(newer), 'sent', 1);
    assert.deepEqual(fake.messages.map((m) => m.to), [[second]]);
  });

  it('Guardian run 1, finding 3: a row whose code runs out while it waits behind another send in its batch is not sent', async () => {
    const a = await account('parent');
    const b = await account('parent');
    const firstRow = await queue('reset_password_code', a.id, { code: nextCode() });
    const waitingRow = await queue('reset_password_code', b.id, { code: nextCode() });
    // Both rows are claimed together, in time. While the first is being sent, the second one's 15 minutes end.
    const real = mailerTo(fake.port);
    let sends = 0;
    const slow = new OutboxWorker(
      workerPool,
      {
        async send(mail) {
          sends += 1;
          if (sends === 1) {
            await queuedMinutesAgo(waitingRow, EMAIL_CODE_MINUTES + 1);
          }
          await real.send(mail);
        },
      },
      workerOptions(),
    );
    assert.deepEqual(await slow.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 1 });
    assertEndedClean(await state(firstRow), 'sent', 1);
    assertEndedClean(await state(waitingRow), 'cancelled', 0);
    assert.equal(sends, 1, 'the mailer was not called for the row that ran out');
    assert.deepEqual(fake.messages.map((m) => m.to), [[a.email]]);
  });

  it('Guardian run 1, findings 1 and 3: a row replaced by a newer request while it waits in its batch is not sent; the newest goes on the next pass', async () => {
    const a = await account('parent');
    const b = await account('parent');
    const firstRow = await queue('reset_password_code', a.id, { code: nextCode() });
    const waitingRow = await queue('reset_password_code', b.id, { code: nextCode() });
    const real = mailerTo(fake.port);
    let newest = '';
    const newestCode = nextCode();
    const slow = new OutboxWorker(
      workerPool,
      {
        async send(mail) {
          if (newest === '') {
            newest = await queue('reset_password_code', b.id, { code: newestCode }); // "send again", mid-batch
          }
          await real.send(mail);
        },
      },
      workerOptions(),
    );
    assert.deepEqual(await slow.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 1 });
    assertEndedClean(await state(firstRow), 'sent', 1);
    assertEndedClean(await state(waitingRow), 'cancelled', 0);
    assert.deepEqual(await slow.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assertEndedClean(await state(newest), 'sent', 1);
    assert.deepEqual(fake.messages.map((m) => codeIn(m.raw))[1], newestCode);
    assert.equal(fake.messages.length, 2);
  });
});

describe('the recovery codes notice (ADR 0045; SKILL.md §3.13, §8.2, §8.6, §8.9; DM 3.7)', () => {
  /** Queues a notice on the owner login, as the lfh_auth statement would (no payload, CHECK). */
  async function queueNotice(userId: string): Promise<string> {
    const r = await owner.query<{ id: string }>(
      `INSERT INTO lfh.notification (kind, channel, recipient_user_id) VALUES ('recovery_codes_notice', 'email', $1) RETURNING id`,
      [userId],
    );
    return r.rows[0]!.id;
  }

  it('through the real API: new recovery codes queue one notice, which goes to the account email with W37 and no code, count, IP or device', async () => {
    const staff = await createAccount(owner, 'therapist', { recoveryCodes: 4 });
    usedAddresses.push(staff.email);
    const b = new Browser(server);
    await b.signInFully(staff);
    const made = await b.post('/auth/recovery-codes', { currentPassword: PASSWORD });
    assert.equal(made.status, 200);
    const codes = made.body!.codes as string[];
    usedCodes.push(...codes);
    const queued = await owner.query<{ id: string; created_at: Date }>(
      `SELECT id, created_at FROM lfh.notification WHERE recipient_user_id = $1 AND kind = 'recovery_codes_notice'`,
      [staff.id],
    );
    assert.equal(queued.rows.length, 1, 'exactly one notice');

    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assertEndedClean(await state(queued.rows[0]!.id), 'sent', 1);
    assert.equal(fake.messages.length, 1);
    const m = fake.messages[0]!;
    assert.deepEqual(m.to, [staff.email], 'the account email, read at send time');
    assert.equal(header(m.raw, 'Subject'), 'A change to your Love Faith Hope sign-in', 'W37 subject, generic (§8.9)');
    const body = m.raw.replace(/=\r?\n/g, '');
    assert.ok(body.includes('Please check that this was you.'), 'W37 preview line');
    assert.ok(body.includes('New recovery codes were made for your Love Faith Hope staff account on'), 'W37 body');
    assert.ok(body.includes('(Manila time). The codes you had before no longer work.'));
    assert.ok(body.includes('contact the project owner straight away'));
    for (const code of codes) {
      assert.ok(!body.includes(code) && !body.includes(code.replace('-', '')), 'no recovery code in the email');
    }
    const phrases = body.match(/staff account on [^(<]*\(Manila time\)/g) ?? [];
    assert.equal(phrases.length, 2, 'the date-and-time phrase once in each part, and nothing else is cut');
    assert.doesNotMatch(withoutWhen(body), /\b10\b|\bten\b/i, 'no number of codes');
    assert.doesNotMatch(body, /https?:|href=|www\./i, 'no link');
    assert.doesNotMatch(body, /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|device|browser/i, 'no IP address and no device');
  });

  it('two replacements send two notices: a newer notice never replaces an older one', async () => {
    const staff = await account('admin');
    const first = await queueNotice(staff.id);
    const second = await queueNotice(staff.id);
    assert.deepEqual(await worker.runOnce(), { sent: 2, failed: 0, retries: 0, cancelled: 0 });
    assertEndedClean(await state(first), 'sent', 1);
    assertEndedClean(await state(second), 'sent', 1);
  });

  it('sent for any account status but erased: a disabled account still gets it, an erased one does not', async () => {
    const disabled = await account('admin');
    const erased = await account('admin');
    await owner.query("UPDATE lfh.app_user SET status = 'disabled' WHERE id = $1", [disabled.id]);
    const a = await queueNotice(disabled.id);
    const b = await queueNotice(erased.id);
    await owner.query("UPDATE lfh.app_user SET status = 'erased', erased_at = now() WHERE id = $1", [erased.id]);
    const r = await worker.runOnce();
    assert.equal(r.sent, 1);
    assertEndedClean(await state(a), 'sent', 1);
    assert.equal((await state(b)).status, 'cancelled');
    assert.deepEqual(fake.messages.map((m) => m.to[0]), [disabled.email]);
  });

  it('SKILL.md §8.6: retried past 15 minutes on the backoff; not tried within 24 hours, it is cancelled and never sent late', async () => {
    const staff = await account('admin');
    const id = await queueNotice(staff.id);
    await queuedMinutesAgo(id, 20);
    fake.reply = { rcpt: `451 4.7.1 ${REPLY_MARKER} later {to}` };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });
    const s = await state(id);
    assert.equal(s.status, 'pending', 'not bound by the 15 minutes of a code');
    assert.ok(s.wait_seconds > 50 && s.wait_seconds <= 60, 'next try in 1 minute');
    fake.reset();
    await makeDue(id);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });

    const late = await queueNotice(staff.id);
    await queuedMinutesAgo(late, 24 * 60 + 1);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 1 });
    assertEndedClean(await state(late), 'cancelled', 0);
  });

  it('SMTP 5xx: failed at once and kept for the failed list (§8.6)', async () => {
    const staff = await account('admin');
    const id = await queueNotice(staff.id);
    fake.reply = { rcpt: `550 5.1.1 ${REPLY_MARKER} no such user {to}` };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    const s = await state(id);
    assertEndedClean(s, 'failed', 1);
    assert.equal(s.last_error_code, 'smtp_550');
  });
});

describe('claiming rows (SKILL.md §8.5, §15.9; DM 1.9, 3.7)', () => {
  it('(g) three workers running at the same moment send one email per row', async () => {
    const codes: string[] = [];
    const userIds: string[] = [];
    const total = BATCH * 2 + 5; // more than one batch each
    // One account per row: a newer row for the same account would replace the older row's code (fix 1 below).
    for (let i = 0; i < total; i += 1) {
      const user = await account('parent');
      const code = nextCode();
      codes.push(code);
      userIds.push(user.id);
      await queue('reset_password_code', user.id, { code });
    }
    const pools = [loginPool('lfh_worker'), loginPool('lfh_worker'), loginPool('lfh_worker')];
    try {
      const workers = pools.map((pool) => new OutboxWorker(pool, mailerTo(fake.port), workerOptions()));
      // Two rounds, both concurrent, in case one worker's pass ended before another had rows left to claim.
      const results = [
        ...(await Promise.all(workers.map((w) => w.runOnce()))),
        ...(await Promise.all(workers.map((w) => w.runOnce()))),
      ];
      assert.equal(results.reduce((sum, r) => sum + r.sent, 0), total, 'the workers together report one send per row');
      assert.ok(results.filter((r) => r.sent > 0).length > 1, 'more than one worker really took part');
    } finally {
      await Promise.all(pools.map((pool) => pool.end()));
    }
    assert.equal(fake.messages.length, total, 'the mail server received exactly one email per row');
    for (const code of codes) {
      assert.equal(fake.messages.filter((m) => codeIn(m.raw) === code).length, 1, 'each code was emailed once');
    }
    const left = await owner.query(
      `SELECT 1 FROM lfh.notification WHERE recipient_user_id = ANY($1) AND (status <> 'sent' OR payload IS NOT NULL OR attempts <> 1)`,
      [userIds],
    );
    assert.equal(left.rowCount, 0, 'every row is sent, once, with no payload');
  });

  it('(h) a stale sending row (locked more than 10 minutes ago) is reclaimed and sent; a fresh lock is left alone', async () => {
    const stale = await queue('reset_password_code', (await account('parent')).id, { code: nextCode() });
    const fresh = await queue('reset_password_code', (await account('parent')).id, { code: nextCode() });
    // A worker that stopped after claiming: status sending, one try counted, lock never released.
    await owner.query(
      `UPDATE lfh.notification SET status = 'sending', attempts = 1,
              locked_at = now() - make_interval(mins => CASE WHEN id = $1 THEN 11 ELSE 9 END)
       WHERE id IN ($1, $2)`,
      [stale, fresh],
    );
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assertEndedClean(await state(stale), 'sent', 2);
    const f = await state(fresh);
    assert.deepEqual({ status: f.status, attempts: f.attempts, locked: f.locked }, { status: 'sending', attempts: 1, locked: true });
    assert.ok(f.payload?.code, 'the row another worker may still be sending keeps its payload');
    assert.equal(fake.messages.length, 1);
  });

  it('(h) a stale sending row whose code has run out is not sent: it was tried, so it ends failed, payload cleared', async () => {
    const user = await account('parent');
    const id = await queue('reset_password_code', user.id, { code: nextCode() });
    await owner.query(
      `UPDATE lfh.notification SET status = 'sending', attempts = 1, locked_at = now() - interval '11 minutes',
              created_at = now() - make_interval(mins => $2) WHERE id = $1`,
      [id, EMAIL_CODE_MINUTES + 1],
    );
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    assertEndedClean(await state(id), 'failed', 1);
    assert.equal(fake.messages.length, 0);
  });

  it('(i) a row of a kind this worker does not send is left pending (ADR 0038 Decision 2; booking kinds since ADR 0046)', async () => {
    const staff = await account('admin');
    const other = await owner.query<{ id: string }>(
      `INSERT INTO lfh.notification (kind, channel, recipient_user_id) VALUES ('staff_new_request', 'email', $1) RETURNING id`,
      [staff.id],
    );
    const before = await owner.query<{ status: string; n: number }>(
      `SELECT status::text, count(*)::int AS n FROM lfh.notification
       WHERE NOT (kind = ANY($1::lfh.notification_kind[])) GROUP BY status ORDER BY status`,
      [SENT_KINDS],
    );
    const ours = await queue('reset_password_code', staff.id, { code: nextCode() });

    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assertEndedClean(await state(ours), 'sent', 1);
    const s = await state(other.rows[0]!.id);
    assert.deepEqual({ status: s.status, attempts: s.attempts, locked: s.locked }, { status: 'pending', attempts: 0, locked: false });
    const afterRun = await owner.query<{ status: string; n: number }>(
      `SELECT status::text, count(*)::int AS n FROM lfh.notification
       WHERE NOT (kind = ANY($1::lfh.notification_kind[])) GROUP BY status ORDER BY status`,
      [SENT_KINDS],
    );
    assert.deepEqual(afterRun.rows, before.rows, 'no row of another kind changed status');
    assert.equal(fake.messages.length, 1);
    await owner.query('DELETE FROM lfh.notification WHERE id = $1', [other.rows[0]!.id]);
  });
});

describe('where the worker runs (ADR 0038 Decision 1)', () => {
  it('(j) with MAIL_TRANSPORT=memory the worker does not start, the API says so once, and queued rows stay queued', async () => {
    const runner = server.app.get(OutboxRunner);
    assert.equal(runner.running, false);
    assert.equal(runner.outbox, null);
    const lines = server.logs.filter((l) => l.includes('"event":"outbox.not_started"'));
    assert.equal(lines.length, 1, 'said once at start-up');
    assert.match(lines[0]!, /"reason":"mail_transport_memory"/);
    assert.ok(!server.logs.some((l) => l.includes('"event":"outbox.started"')));

    const user = await account('parent');
    assert.equal((await new Browser(server).post('/auth/forgot-password', { email: user.email })).status, 202);
    const row = await owner.query<{ status: string; code: string }>(
      `SELECT status::text, payload->>'code' AS code FROM lfh.notification WHERE recipient_user_id = $1`,
      [user.id],
    );
    usedCodes.push(row.rows[0]!.code);
    assert.equal(row.rows[0]!.status, 'pending');
    assert.equal(server.app.get(WorkerDb).opened, false, 'the API opened no pool on the worker login');
  });

  it('(j) with MAIL_TRANSPORT=smtp the worker starts inside the API on the lfh_worker login and sends a queued code', async () => {
    const config = loadConfig({
      ...apiDbEnv(),
      DB_WORKER_PASSWORD: testDbEnv().LFH_TEST_DB_WORKER_PASSWORD,
      APP_ENV: 'test',
      MAIL_TRANSPORT: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(fake.port),
      SMTP_USER: 'synthetic-smtp-user',
      SMTP_PASS: 'synthetic-smtp-key',
      PUBLIC_ORIGIN: ORIGIN,
      MAIL_FROM,
      CLINIC_INBOX,
    });
    const logsFrom = server.logs.length;
    const app: NestExpressApplication = await createApp(config, mailerTo(fake.port));
    const runner = app.get(OutboxRunner);
    try {
      await app.init();
      assert.equal(runner.running, true);
      const started = server.logs.slice(logsFrom).filter((l) => l.includes('"event":"outbox.started"'));
      assert.equal(started.length, 1);

      const user = await account('parent');
      const id = await queue('reset_password_code', user.id, { code: nextCode() });
      assert.deepEqual(await runner.outbox!.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
      assertEndedClean(await state(id), 'sent', 1);
      assert.deepEqual(fake.messages.map((m) => m.to), [[user.email]]);
      assert.equal(app.get(WorkerDb).opened, true, 'the pass ran on the API’s own lfh_worker pool');
    } finally {
      await app.close();
    }
    assert.equal(runner.running, false, 'stopped with the app');
  });

  it('(j) the preview copy (ADR 0073): with smtp and LFH_OUTBOX_WORKER=off a queued row stays pending, and the request form still sends, through the recipient list', async () => {
    // As compose.staging.yaml starts preview-api: staging, accounts off, no worker password.
    const form = validBody();
    const config = loadConfig({
      ...apiDbEnv(),
      APP_ENV: 'staging',
      LFH_ACCOUNTS: 'off',
      LFH_OUTBOX_WORKER: 'off',
      MAIL_TRANSPORT: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(fake.port),
      SMTP_USER: 'synthetic-smtp-user',
      SMTP_PASS: 'synthetic-smtp-key',
      PUBLIC_ORIGIN: ORIGIN,
      MAIL_FROM,
      CLINIC_INBOX,
      STAGING_MAIL_ALLOWLIST: CLINIC_INBOX,
    });
    assert.equal(config.db.workerPassword, null);
    const logsFrom = server.logs.length;
    const app: NestExpressApplication = await createApp(config, mailerTo(fake.port));
    const runner = app.get(OutboxRunner);
    try {
      const user = await account('parent');
      const id = await queue('reset_password_code', user.id, { code: nextCode() });
      await app.listen(0, '127.0.0.1');
      assert.equal(runner.running, false);
      assert.equal(runner.outbox, null);
      const lines = server.logs.slice(logsFrom);
      assert.equal(lines.filter((l) => l.includes('"event":"outbox.not_started"') && l.includes('"reason":"switched_off"')).length, 1, 'said once');
      assert.ok(!lines.some((l) => l.includes('"event":"outbox.started"')));

      const { port } = app.getHttpServer().address() as AddressInfo;
      const res = await postRequest({ ...server, base: `http://127.0.0.1:${port}/api/v1` }, form);
      assert.ok(res.ok, `the form is accepted (${res.status})`);
      assert.deepEqual(fake.messages.map((m) => m.to), [[CLINIC_INBOX]], 'the clinic email went out; the family is not on the list, so nothing to them');

      const row = await state(id);
      assert.equal(row.status, 'pending');
      assert.equal(row.attempts, 0);
      assert.equal(app.get(WorkerDb).opened, false, 'no pool on the worker login');
    } finally {
      await app.close();
    }
  });

  it('(j) MAIL_TRANSPORT=smtp without DB_WORKER_PASSWORD is refused at start-up, naming the setting and no value', () => {
    const env = {
      ...apiDbEnv(),
      APP_ENV: 'test',
      MAIL_TRANSPORT: 'smtp',
      SMTP_HOST: 'smtp.example.invalid',
      SMTP_USER: 'synthetic-smtp-user',
      SMTP_PASS: 'synthetic-smtp-key',
      PUBLIC_ORIGIN: ORIGIN,
      MAIL_FROM,
      CLINIC_INBOX,
    };
    assert.throws(
      () => loadConfig(env),
      (e: unknown) => e instanceof ConfigError && e.message === 'DB_WORKER_PASSWORD is required',
    );
    assert.equal(loadConfig({ ...env, MAIL_TRANSPORT: 'memory' }).db.workerPassword, null, 'not needed when no worker runs');
  });
});

describe('§8.7 counts', () => {
  it('SKILL.md §8.7: the worker counts sent, failed and retries, and reports the oldest unsent row', async () => {
    const user = await account('parent');
    const counting = new OutboxWorker(workerPool, mailerTo(fake.port), workerOptions());
    assert.deepEqual(await counting.stats(), {
      sent: 0,
      failed: 0,
      retries: 0,
      cancelled: 0,
      unsent: 0,
      oldestUnsentSeconds: 0,
      lateReminders: 0,
    });

    await queue('reset_password_code', user.id, { code: nextCode() });
    await counting.runOnce(); // sent
    fake.reply = { rcpt: `550 5.1.1 ${REPLY_MARKER} {to}` };
    await queue('reset_password_code', user.id, { code: nextCode() });
    await counting.runOnce(); // failed
    fake.reply = { rcpt: `451 4.7.1 ${REPLY_MARKER} {to}` };
    const waiting = await queue('reset_password_code', user.id, { code: nextCode() });
    await queuedMinutesAgo(waiting, 3);
    await counting.runOnce(); // retried, still unsent
    const old = await queue('reset_password_code', user.id, { code: nextCode() });
    await queuedMinutesAgo(old, EMAIL_CODE_MINUTES + 5);
    await counting.runOnce(); // cancelled

    const stats = await counting.stats();
    assert.deepEqual(
      { sent: stats.sent, failed: stats.failed, retries: stats.retries, cancelled: stats.cancelled, unsent: stats.unsent },
      { sent: 1, failed: 1, retries: 1, cancelled: 1, unsent: 1 },
    );
    assert.ok(stats.oldestUnsentSeconds >= 175 && stats.oldestUnsentSeconds <= 190, `the waiting row is about 3 minutes old (${stats.oldestUnsentSeconds}s)`);
  });
});

describe('ADR 0043 Decision 2: staging sends only to the addresses on its recipient list (SKILL.md §2.13, §8.24, §10.8)', () => {
  /** A synthetic smtp environment for loadConfig; the caller sets APP_ENV and the list. */
  function smtpEnv(overrides: Record<string, string | undefined>): Record<string, string | undefined> {
    return {
      ...apiDbEnv(),
      DB_WORKER_PASSWORD: testDbEnv().LFH_TEST_DB_WORKER_PASSWORD,
      MAIL_TRANSPORT: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(fake.port),
      SMTP_USER: 'synthetic-smtp-user',
      SMTP_PASS: 'synthetic-smtp-key',
      PUBLIC_ORIGIN: ORIGIN,
      MAIL_FROM,
      CLINIC_INBOX,
      ...overrides,
    };
  }
  const LISTED = 'staging.tester@example.invalid';

  it('the list is parsed trimmed, lower-cased and without repeats; a bad entry stops start-up, naming its position and not its value', () => {
    assert.equal(parseMailAllowlist(undefined), null);
    assert.equal(parseMailAllowlist('  '), null);
    assert.equal(parseMailAllowlist(' , ,'), null, 'only commas: no address, the same as not set');
    assert.deepEqual(parseMailAllowlist(' Staging.Tester@Example.INVALID , second.tester@example.invalid,,staging.tester@example.invalid, '), [
      LISTED,
      'second.tester@example.invalid',
    ]);
    for (const bad of ['not-an-address', 'Tester <staging.tester@example.invalid>', 'a@b.invalid;c@d.invalid']) {
      assert.throws(
        () => parseMailAllowlist(`${LISTED},${bad}`),
        (e: unknown) => e instanceof ConfigError && e.message === 'STAGING_MAIL_ALLOWLIST entry 2 must be one plain email address',
        bad,
      );
    }
    const eleven = Array.from({ length: 11 }, (_, i) => `tester${i}@example.invalid`).join(',');
    assert.throws(() => parseMailAllowlist(eleven), ConfigError, 'a test list, not a mailing list');
  });

  it('staging with MAIL_TRANSPORT=smtp refuses to start without the list, or with an empty one (fails closed)', () => {
    for (const list of [undefined, '', '   ', ' , ,']) {
      assert.throws(
        () => loadConfig(smtpEnv({ APP_ENV: 'staging', STAGING_MAIL_ALLOWLIST: list })),
        (e: unknown) =>
          e instanceof ConfigError && e.message === 'STAGING_MAIL_ALLOWLIST is required when APP_ENV is staging and MAIL_TRANSPORT is smtp',
        JSON.stringify(list),
      );
    }
    assert.deepEqual(loadConfig(smtpEnv({ APP_ENV: 'staging', STAGING_MAIL_ALLOWLIST: LISTED })).stagingMailAllowlist, [LISTED]);
    // memory sends nothing, so the list is not required there; outside production a list that is set applies.
    const memory = { ...smtpEnv({ APP_ENV: 'staging' }), MAIL_TRANSPORT: 'memory' };
    assert.equal(loadConfig(memory).stagingMailAllowlist, null);
    assert.deepEqual(loadConfig({ ...memory, STAGING_MAIL_ALLOWLIST: LISTED }).stagingMailAllowlist, [LISTED]);
    assert.equal(loadConfig(smtpEnv({ APP_ENV: 'test' })).stagingMailAllowlist, null, 'not required in development or test');
  });

  it('production refuses to start with the list set, even empty, and the message holds no address', () => {
    const prod = smtpEnv({ APP_ENV: 'production', PUBLIC_ORIGIN: 'https://lfh.example.test' });
    assert.equal(loadConfig(prod).stagingMailAllowlist, null, 'production starts without it');
    for (const list of [LISTED, '']) {
      assert.throws(
        () => loadConfig({ ...prod, STAGING_MAIL_ALLOWLIST: list }),
        (e: unknown) =>
          e instanceof ConfigError &&
          e.message === 'STAGING_MAIL_ALLOWLIST must not be set when APP_ENV is production' &&
          !e.message.includes('@'),
        JSON.stringify(list),
      );
    }
  });

  it('an address not on the list never reaches the mail server: the row ends cancelled, payload NULL, and the log has no address', async () => {
    const user = await account('parent');
    const listed = new OutboxWorker(workerPool, mailerTo(fake.port), workerOptions([LISTED]));
    const logsFrom = server.logs.length;
    const id = await queue('reset_password_code', user.id, { code: nextCode() });
    assert.deepEqual(await listed.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 1 });
    assert.equal(fake.messages.length, 0, 'nothing reached the mail server');
    assertEndedClean(await state(id), 'cancelled', 0);
    assert.equal((await state(id)).last_error_code, null);

    const lines = server.logs.slice(logsFrom);
    const cancelled = lines.filter((l) => l.includes('"event":"outbox.cancelled"') && l.includes(id));
    assert.equal(cancelled.length, 1);
    assert.match(cancelled[0]!, /"reason":"not_on_staging_list"/);
    for (const line of lines) {
      assert.ok(!line.includes(user.email) && !line.includes(LISTED), 'no address in the log');
      assert.doesNotMatch(line, /@example\.(test|invalid)/);
    }
  });

  it('an address on the list is sent, matched without regard to case, and payload.to is what is checked', async () => {
    const user = await account('parent');
    // The list holds the address in capitals; the account holds it in lower case.
    const listed = new OutboxWorker(workerPool, mailerTo(fake.port), workerOptions(parseMailAllowlist(` ${user.email.toUpperCase()} `)));
    const sentId = await queue('reset_password_code', user.id, { code: nextCode() });
    assert.deepEqual(await listed.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assertEndedClean(await state(sentId), 'sent', 1);
    assert.deepEqual(fake.messages.map((m) => m.to), [[user.email]]);

    // change_email_code goes to payload.to, the new address: the account's own address being listed does not let
    // it through. And a new address that is listed, typed in mixed case, is sent.
    fake.reset();
    const elsewhere = syntheticEmail('outbox.unlisted');
    usedAddresses.push(elsewhere);
    const blockedId = await queue('change_email_code', user.id, { code: nextCode(), to: elsewhere });
    assert.deepEqual(await listed.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 1 });
    assertEndedClean(await state(blockedId), 'cancelled', 0);
    assert.equal(fake.messages.length, 0);

    const other = await account('parent');
    const mixed = new OutboxWorker(workerPool, mailerTo(fake.port), workerOptions([LISTED]));
    const mixedId = await queue('change_email_code', other.id, { code: nextCode(), to: 'Staging.Tester@EXAMPLE.invalid' });
    assert.deepEqual(await mixed.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assertEndedClean(await state(mixedId), 'sent', 1);
    assert.equal(fake.messages.length, 1);
  });

  it('on staging with smtp the API’s own worker and its mailer both keep to the list', async () => {
    const config = loadConfig(smtpEnv({ APP_ENV: 'staging', STAGING_MAIL_ALLOWLIST: LISTED }));
    const app: NestExpressApplication = await createApp(config, mailerTo(fake.port));
    const runner = app.get(OutboxRunner);
    try {
      await app.init();
      assert.equal(runner.running, true);
      const user = await account('parent');
      const id = await queue('reset_password_code', user.id, { code: nextCode() });
      assert.deepEqual(await runner.outbox!.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 1 });
      assertEndedClean(await state(id), 'cancelled', 0);

      // Every other send goes through the same guard (the form emails of Launch 1 send directly, §8.16).
      const mailer = app.get<Mailer>(MAILER);
      await assert.rejects(
        mailer.send(codeEmail('reset_password_code', user.email, '000000', CLINIC_INBOX)),
        (e: unknown) => e instanceof MailSendError && e.code === 'not_on_staging_list' && e.responseCode === undefined,
      );
      assert.equal(fake.messages.length, 0, 'nothing reached the mail server');
      await mailer.send(codeEmail('reset_password_code', LISTED, '000000', CLINIC_INBOX));
      assert.deepEqual(fake.messages.map((m) => m.to), [[LISTED]]);
    } finally {
      await app.close();
    }
  });
});

// Runs last in this file: it searches everything the tests above wrote.
describe('permission cases 13 and 14 for the outbox worker', () => {
  it('(k) case 14: after all of the above, no API log line, audit row or last_error_code holds a code, an email address or the SMTP reply text (SKILL.md §10.6, §10.8, §8.8)', async () => {
    assert.ok(usedCodes.length > 30 && usedAddresses.length > 10, 'the tests above ran');
    const logText = server.logs.join('\n');
    for (const event of ['outbox.sent', 'outbox.retry', 'outbox.failed', 'outbox.cancelled']) {
      assert.ok(logText.includes(`"event":"${event}"`), `the logs searched include ${event}`);
    }

    const errorCodes = await owner.query<{ last_error_code: string }>(
      `SELECT DISTINCT last_error_code FROM lfh.notification
       WHERE kind = ANY($1::lfh.notification_kind[]) AND last_error_code IS NOT NULL`,
      [CODE_EMAIL_KINDS],
    );
    assert.ok(errorCodes.rowCount! >= 4, 'several kinds of failure were recorded');
    for (const { last_error_code } of errorCodes.rows) {
      assert.match(last_error_code, /^smtp_(\d{3}|e[a-z]+)$/, 'only a short code such as smtp_550');
    }

    const changes = await owner.query<{ row: string }>(
      `SELECT coalesce(old_row::text, '') || coalesce(new_row::text, '') AS row FROM audit.change_log WHERE id > $1`,
      [changeLogFrom],
    );
    const events = await owner.query<{ row: string }>(`SELECT row_to_json(e)::text AS row FROM audit.auth_event e`);
    assert.ok(changes.rowCount! > 0 && events.rowCount! > 0);
    const places: [string, string][] = [
      ['API logs', logText],
      ['last_error_code', errorCodes.rows.map((r) => r.last_error_code).join('\n')],
      ['the change log', changes.rows.map((r) => r.row).join('\n')],
      ['auth events', events.rows.map((r) => r.row).join('\n')],
    ];
    for (const [where, text] of places) {
      assert.ok(!text.includes(REPLY_MARKER) && !/greylisted|sending limit|no such mailbox/.test(text), `${where} hold SMTP reply text`);
      assert.doesNotMatch(text, /synthetic-smtp-(user|key)/, `${where} hold the SMTP sign-in`);
      for (const address of usedAddresses) {
        assert.ok(!text.includes(address), `${where} hold an email address (${address.slice(0, 6)}…)`);
      }
      for (const code of usedCodes) {
        assert.ok(!holdsCode(text, code), `${where} hold a code`);
      }
    }
    assert.doesNotMatch(logText, /@example\.(test|invalid)/, 'no address of any kind in the logs');

    // §8.8: no ended row of our kinds still holds a payload.
    const leftovers = await owner.query(
      `SELECT 1 FROM lfh.notification
       WHERE kind = ANY($1::lfh.notification_kind[]) AND status IN ('sent', 'failed', 'cancelled') AND payload IS NOT NULL`,
      [CODE_EMAIL_KINDS],
    );
    assert.equal(leftovers.rowCount, 0);
  });

  it('(l) case 13: the worker login still can’t read payment proofs, children, Zoom links, codes, sessions or password hashes (database-level; SKILL.md §5.29, §4.10)', async () => {
    const denied = (e: unknown): boolean => sqlState(e) === '42501';
    // One fixed statement per table, never built from pieces (SKILL.md §15.2).
    const reads: Record<string, string> = {
      payment_proof: 'SELECT 1 FROM lfh.payment_proof LIMIT 1',
      payment: 'SELECT 1 FROM lfh.payment LIMIT 1',
      client: 'SELECT 1 FROM lfh.client LIMIT 1',
      meeting_link: 'SELECT 1 FROM lfh.meeting_link LIMIT 1',
      auth_code: 'SELECT 1 FROM lfh.auth_code LIMIT 1',
      user_session: 'SELECT 1 FROM lfh.user_session LIMIT 1',
      password_hash: 'SELECT password_hash FROM lfh.app_user LIMIT 1',
      auth_event: 'SELECT 1 FROM audit.auth_event LIMIT 1',
    };
    for (const [what, sql] of Object.entries(reads)) {
      await assert.rejects(workerPool.query(sql), denied, what);
    }
    // It cannot write a payload either, only clear one (DM 4.6), nor queue a code email.
    const user = await account('parent');
    const id = await queue('reset_password_code', user.id, { code: nextCode() });
    await assert.rejects(
      workerPool.query(`UPDATE lfh.notification SET payload = '{"code":"000000"}'::jsonb WHERE id = $1`, [id]),
      (e: unknown) => sqlState(e) === 'LF018',
      'payload rewrite',
    );
    await assert.rejects(
      workerPool.query(`INSERT INTO lfh.notification (kind, channel, recipient_user_id, payload) VALUES ('reset_password_code', 'email', $1, '{"code":"000000"}'::jsonb)`, [user.id]),
      denied,
      'queueing a code email',
    );
    // Positive control: what the worker does need.
    const ok = await workerPool.query('SELECT email, role, status FROM lfh.app_user WHERE id = $1', [user.id]);
    assert.equal(ok.rowCount, 1);
  });
});
