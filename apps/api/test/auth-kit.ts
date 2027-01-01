import { randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { CODE_ALPHABET, encryptSecret, hmac, totpCode, totpStep } from '../src/auth/crypto.js';
import { hashPassword } from '../src/auth/passwords.js';
import { ORIGIN, TEST_KEYS, type TestServer, nextIp } from './helpers.js';

// Synthetic accounts and an HTTP client with a cookie jar, for the auth and permission tests. Every value is
// made up per test (SKILL.md §1.3). Accounts are created on the owner login, as an admin tool later would.

export const PASSWORD = 'synthetic correct horse battery 4417';
export const NEW_PASSWORD = 'synthetic new staple lantern river 8820';

const KEYS = {
  code: Buffer.from(TEST_KEYS.CODE_HMAC_KEY, 'base64'),
  recovery: Buffer.from(TEST_KEYS.RECOVERY_HMAC_KEY, 'base64'),
  totp: Buffer.from(TEST_KEYS.TOTP_ENC_KEY, 'base64'),
};

export type Role = 'parent' | 'therapist' | 'coordinator' | 'admin';

export interface Account {
  readonly id: string;
  readonly email: string;
  readonly role: Role;
  readonly displayName: string;
  readonly totpSecret: Buffer | null;
  /** Unused recovery codes; signInFully spends them from the front. */
  readonly recoveryCodes: string[];
}

export function syntheticEmail(label: string): string {
  return `${label}.${randomUUID().slice(0, 8)}@example.test`;
}

let names = 0;
export async function createAccount(
  owner: pg.Pool,
  role: Role,
  opts: { totp?: boolean; recoveryCodes?: number; status?: 'active' | 'disabled'; password?: string } = {},
): Promise<Account> {
  names += 1;
  const email = syntheticEmail(role);
  const displayName = `Synthetic ${role} ${names}`;
  const hash = await hashPassword(opts.password ?? PASSWORD);
  const r = await owner.query<{ id: string }>(
    `INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
     VALUES ($1, $2, $3, $4, $5, now(), now()) RETURNING id`,
    [email, role, opts.status ?? 'active', displayName, hash],
  );
  const id = r.rows[0]!.id;
  let totpSecret: Buffer | null = null;
  const recoveryCodes: string[] = [];
  if (role !== 'parent' && opts.totp !== false) {
    totpSecret = randomBytes(20);
    await owner.query('INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at) VALUES ($1, $2, now())', [
      id,
      encryptSecret(KEYS.totp, totpSecret),
    ]);
    for (let i = 0; i < (opts.recoveryCodes ?? 6); i += 1) {
      const code = Array.from(randomBytes(10), (b) => CODE_ALPHABET[b % 32]).join('');
      recoveryCodes.push(code);
      await owner.query('INSERT INTO lfh.mfa_recovery_code (user_id, code_hash) VALUES ($1, $2)', [
        id,
        hmac(KEYS.recovery, code),
      ]);
    }
  }
  return { id, email, role, displayName, totpSecret, recoveryCodes };
}

/**
 * A staff account nobody has claimed yet: waiting for its first password, none set, no authenticator
 * (SKILL.md §4.23). Made on the owner login, as the `first-staff-account` setup step makes it (ADR 0034).
 */
export async function createUnclaimedStaff(owner: pg.Pool, role: Exclude<Role, 'parent'> = 'admin'): Promise<Account> {
  names += 1;
  const email = syntheticEmail(`unclaimed.${role}`);
  const displayName = `Synthetic unclaimed ${role} ${names}`;
  const r = await owner.query<{ id: string }>(
    `INSERT INTO lfh.app_user (email, role, status, display_name) VALUES ($1, $2, 'pending_verification', $3) RETURNING id`,
    [email, role, displayName],
  );
  return { id: r.rows[0]!.id, email, role, displayName, totpSecret: null, recoveryCodes: [] };
}

/** The current authenticator code for a synthetic staff account. */
export function currentTotp(account: Account, offsetSteps = 0): string {
  if (!account.totpSecret) {
    throw new Error('no TOTP secret');
  }
  return totpCode(account.totpSecret, totpStep(Date.now()) + offsetSteps);
}

/** The newest code queued in the outbox for this user (Increment 1 has no mail worker yet). */
export async function latestCode(owner: pg.Pool, userId: string, kind: string): Promise<string> {
  const r = await owner.query<{ code: string }>(
    `SELECT payload->>'code' AS code FROM lfh.notification
     WHERE recipient_user_id = $1 AND kind = $2 ORDER BY created_at DESC, id DESC LIMIT 1`,
    [userId, kind],
  );
  const code = r.rows[0]?.code;
  if (!code) {
    throw new Error(`no ${kind} queued`);
  }
  return code;
}

export function inviteHash(code: string): Buffer {
  return hmac(KEYS.code, code);
}

export type InviteState = 'live' | 'used' | 'expired' | 'voided';

/**
 * A guardian record with an invite, as the office would make one (synthetic). Returns the code. `state` makes
 * an invite that is no longer live (ADR 0027 tests). `contactEmail` is the email on the family's record, the only one
 * the code works with (ADR 0071); left out, it is an address nobody uses; null makes a record with a phone only.
 */
export async function createInvite(
  owner: pg.Pool,
  opts: { contactEmail?: string | null; state?: InviteState } = {},
): Promise<string> {
  const admin = await owner.query<{ id: string }>("SELECT id FROM lfh.app_user WHERE email = 'admin.1@example.invalid'");
  const adminId = admin.rows[0]!.id;
  const contactEmail = opts.contactEmail === undefined ? syntheticEmail('contact') : opts.contactEmail;
  const g = await owner.query<{ id: string }>(
    `INSERT INTO lfh.guardian (full_name, contact_email, mobile_phone, created_by_user_id)
     VALUES ('Synthetic Guardian', $1, $2, $3) RETURNING id`,
    [contactEmail, contactEmail ? null : '+15550100099', adminId],
  );
  const code = Array.from(randomBytes(10), (b) => CODE_ALPHABET[b % 32]).join('');
  const state = opts.state ?? 'live';
  // One fixed statement per state, never built from pieces (SKILL.md §15.2).
  const insert: Record<InviteState, string> = {
    live: `INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id)
           VALUES ($1, $2, now() + interval '72 hours', $3)`,
    used: `INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id, consumed_at, consumed_by_user_id)
           VALUES ($1, $2, now() + interval '72 hours', $3, now(), $3)`,
    expired: `INSERT INTO lfh.link_invite (guardian_id, code_hash, created_at, expires_at, created_by_user_id)
              VALUES ($1, $2, now() - interval '80 hours', now() - interval '8 hours', $3)`,
    voided: `INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id, voided_at)
             VALUES ($1, $2, now() + interval '72 hours', $3, now())`,
  };
  await owner.query(insert[state], [g.rows[0]!.id, inviteHash(code), adminId]);
  return code;
}

/** The body of POST /auth/verify-email: the emailed code with the name and the password (ADR 0072). */
export const finishBody = (email: string, code: string, password = PASSWORD, displayName = 'Synthetic New Parent') => ({
  email,
  code,
  displayName,
  password,
});

export interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown> | null;
  readonly headers: Headers;
  readonly setCookies: string[];
}

/** One browser: keeps the session cookie between requests, sends our Origin and JSON. */
export class Browser {
  cookie: string | null = null;
  readonly ip: string;

  constructor(
    private readonly server: TestServer,
    ip?: string,
  ) {
    this.ip = ip ?? nextIp();
  }

  async request(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Answer> {
    const headers: Record<string, string> = { 'X-Forwarded-For': this.ip, ...extra };
    if (method !== 'GET') {
      headers.Origin = ORIGIN;
      headers['Content-Type'] = 'application/json';
    }
    if (this.cookie) {
      headers.Cookie = `__Host-lfh_session=${this.cookie}`;
    }
    const res = await fetch(`${this.server.base}${path}`, {
      method,
      headers,
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
    const setCookies = res.headers.getSetCookie();
    for (const c of setCookies) {
      const m = /^__Host-lfh_session=([^;]*);/.exec(c);
      if (m) {
        this.cookie = m[1] ? m[1] : null;
      }
    }
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }
    return { status: res.status, body: parsed, headers: res.headers, setCookies };
  }

  post(path: string, body?: unknown): Promise<Answer> {
    return this.request('POST', path, body);
  }

  get(path: string): Promise<Answer> {
    return this.request('GET', path);
  }

  signIn(email: string, password = PASSWORD): Promise<Answer> {
    return this.post('/auth/sign-in', { email, password });
  }

  /** Full sign-in: password, then for staff the authenticator code. */
  async signInFully(account: Account, password = PASSWORD): Promise<void> {
    const first = await this.signIn(account.email, password);
    if (first.status !== 200) {
      throw new Error(`sign-in failed: ${first.status} ${JSON.stringify(first.body)}`);
    }
    if (account.role !== 'parent') {
      // A recovery code each time: a TOTP step can be used once only (replay rule), and tests sign in often.
      const recoveryCode = account.recoveryCodes.shift();
      if (!recoveryCode) {
        throw new Error('no recovery codes left');
      }
      const second = await this.post('/auth/second-factor', { recoveryCode });
      if (second.status !== 200) {
        throw new Error(`second factor failed: ${second.status} ${JSON.stringify(second.body)}`);
      }
    }
  }
}
