import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BrowserContext } from '@playwright/test';

// Synthetic accounts for the sign-in browser tests (SKILL.md §1.3). They are made on the throwaway database
// that scripts/e2e-api.mjs built, through psql on the owner login, as an admin tool would later. Hashing,
// sealing and TOTP use the API's own compiled code (apps/api/dist), so the tests can't drift from it.

export const PASSWORD = 'synthetic correct horse battery 4417';
export const NEW_PASSWORD = 'synthetic new staple lantern river 8820';

const ENV_FILE = fileURLToPath(new URL('../../api/dist-test/e2e-test.env', import.meta.url));
const API_DIST = new URL('../../api/dist/auth/', import.meta.url).href;
const PSQL = `${process.env.PG_BIN ?? 'C:/Users/SOIT/lfh-tools/pgsql18/bin'}/psql`;

function env(): Record<string, string> {
  return Object.fromEntries(
    readFileSync(ENV_FILE, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
}

/** Runs SQL on the owner login. Values go in as psql variables (:'name'), never pasted into the text. */
export function sql(text: string, vars: Record<string, string> = {}): string {
  const e = env();
  const args = ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-h', e.DB_HOST!, '-p', e.DB_PORT!, '-U', 'lfh_owner', '-d', e.DB_NAME!];
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`);
  return execFileSync(PSQL, args, {
    input: text,
    env: { ...process.env, PGPASSWORD: e.LFH_TEST_DB_OWNER_PASSWORD },
    encoding: 'utf8',
  }).trim();
}

interface CryptoModule {
  encryptSecret(key: Buffer, secret: Buffer): Buffer;
  hmac(key: Buffer, value: string): Buffer;
  totpCode(secret: Buffer, step: number): string;
  totpStep(ms: number): number;
  CODE_ALPHABET: string;
}
interface PasswordsModule {
  hashPassword(pw: string): Promise<string>;
}

async function apiCode(): Promise<{ crypto: CryptoModule; passwords: PasswordsModule }> {
  const crypto = (await import(`${API_DIST}crypto.js`)) as CryptoModule;
  const passwords = (await import(`${API_DIST}passwords.js`)) as PasswordsModule;
  return { crypto, passwords };
}

function keys() {
  const e = env();
  return {
    code: Buffer.from(e.CODE_HMAC_KEY!, 'base64'),
    recovery: Buffer.from(e.RECOVERY_HMAC_KEY!, 'base64'),
    totp: Buffer.from(e.TOTP_ENC_KEY!, 'base64'),
  };
}

export interface StaffAccount {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly secret: Buffer;
  readonly recoveryCodes: string[];
}

export function syntheticEmail(label: string): string {
  return `${label}.${randomUUID().slice(0, 8)}@example.test`;
}

export async function createStaff(role: 'admin' | 'coordinator' | 'therapist' = 'admin'): Promise<StaffAccount> {
  const { crypto, passwords } = await apiCode();
  const k = keys();
  const email = syntheticEmail(`staff-${role}`);
  const displayName = 'Liza T. (synthetic)';
  const hash = await passwords.hashPassword(PASSWORD);
  const id = sql(
    `INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
     VALUES (:'email', :'role', 'active', :'name', :'hash', now(), now()) RETURNING id;`,
    { email, role, name: displayName, hash },
  );
  const secret = randomBytes(20);
  sql(`INSERT INTO lfh.staff_mfa (user_id, totp_secret_enc, enrolled_at) VALUES (:'id', decode(:'sealed', 'hex'), now());`, {
    id,
    sealed: crypto.encryptSecret(k.totp, secret).toString('hex'),
  });
  const recoveryCodes: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    const code = Array.from(randomBytes(10), (b) => crypto.CODE_ALPHABET[b % 32]).join('');
    recoveryCodes.push(code);
    sql(`INSERT INTO lfh.mfa_recovery_code (user_id, code_hash) VALUES (:'id', decode(:'h', 'hex'));`, {
      id,
      h: crypto.hmac(k.recovery, code).toString('hex'),
    });
  }
  return { id, email, displayName, secret, recoveryCodes };
}

export async function createParent(): Promise<{ id: string; email: string }> {
  const { passwords } = await apiCode();
  const email = syntheticEmail('parent');
  const hash = await passwords.hashPassword(PASSWORD);
  const id = sql(
    `INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
     VALUES (:'email', 'parent', 'active', 'Ana Halimbawa (synthetic)', :'hash', now(), now()) RETURNING id;`,
    { email, hash },
  );
  return { id, email };
}

export async function totpNow(account: StaffAccount): Promise<string> {
  const { crypto } = await apiCode();
  return crypto.totpCode(account.secret, crypto.totpStep(Date.now()));
}

/** The newest code in the outbox for this user (Increment 1 has no mail worker). */
export function latestCode(userId: string, kind: string): string {
  return sql(
    `SELECT payload->>'code' FROM lfh.notification WHERE recipient_user_id = :'id' AND kind = :'kind'
     ORDER BY created_at DESC, id DESC LIMIT 1;`,
    { id: userId, kind },
  );
}

export function userIdByEmail(email: string): string {
  return sql(`SELECT id FROM lfh.app_user WHERE email = :'email';`, { email });
}

/** A family record with this email and a live invite, as the office would make one (ADR 0071). Returns the code. */
export async function createInvite(email: string): Promise<string> {
  const { crypto } = await apiCode();
  const code = Array.from(randomBytes(10), (b) => crypto.CODE_ALPHABET[b % 32]).join('');
  sql(
    `WITH a AS (SELECT id FROM lfh.app_user WHERE email = 'admin.1@example.invalid'),
          g AS (INSERT INTO lfh.guardian (full_name, contact_email, created_by_user_id)
                SELECT 'Synthetic Guardian', :'email', a.id FROM a RETURNING id)
     INSERT INTO lfh.link_invite (guardian_id, code_hash, expires_at, created_by_user_id)
     SELECT g.id, decode(:'h', 'hex'), now() + interval '72 hours', a.id FROM g, a;`,
    { h: crypto.hmac(keys().code, code).toString('hex'), email },
  );
  return code;
}

let ipCounter = Math.floor(Math.random() * 200);
/** A synthetic client address for this browser context, so the per-IP sign-in limit isn't shared. */
export async function ownClientIp(context: BrowserContext): Promise<void> {
  ipCounter = (ipCounter % 250) + 1;
  await context.setExtraHTTPHeaders({ 'X-Test-Client-Ip': `198.51.100.${ipCounter}` });
}

/** A staff account the office has made and nobody has claimed yet: pending, no password (ADR 0035, ADR 0044). */
export function createUnclaimedStaff(role: 'admin' | 'coordinator' | 'therapist' = 'therapist'): { id: string; email: string } {
  const email = syntheticEmail(`new-${role}`);
  const id = sql(
    `INSERT INTO lfh.app_user (email, role, status, display_name) VALUES (:'email', :'role', 'pending_verification', 'Liza T. (synthetic)') RETURNING id;`,
    { email, role },
  );
  return { id, email };
}

/** A staff account with a password and no authenticator yet: what the first password leaves. */
export async function createStaffWithoutApp(role: 'admin' | 'coordinator' | 'therapist' = 'therapist'): Promise<{ id: string; email: string }> {
  const { passwords } = await apiCode();
  const email = syntheticEmail(`enrol-${role}`);
  const hash = await passwords.hashPassword(PASSWORD);
  const id = sql(
    `INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at, email_verified_at)
     VALUES (:'email', :'role', 'active', 'Liza T. (synthetic)', :'hash', now(), now()) RETURNING id;`,
    { email, role, hash },
  );
  return { id, email };
}

/** The current authenticator code for a setup key as the page shows it (base32, maybe in groups of four). */
export async function totpForKey(setupKey: string, offset = 0): Promise<string> {
  const { crypto } = await apiCode();
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of setupKey.replace(/\s/g, '')) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return crypto.totpCode(Buffer.from(out), crypto.totpStep(Date.now()) + offset);
}
