import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { BREACHED_PASSWORD_SHA256 } from './breached-passwords.js';

// Passwords (SKILL.md §3.3, §3.4). At least 15 characters, no forced symbols or expiry, paste and password
// managers allowed (the screens never block them), checked against a bundled breached-password list.
// Hashed with Argon2id m = 19 MiB, t = 2, p = 1. A password is never stored or logged in plain text.
// The 15-character rule is built as §3.3 says; the owner question on it is open (§16.3).

export const PASSWORD_MIN = 15;
/** Upper bound so one request can't make Argon2id hash a huge input. Long passphrases still fit. */
export const PASSWORD_MAX = 256;

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
} as const;

// The list ships as SHA-256 hashes only, so the repo republishes no leaked password (SKILL.md §1.3).
const breached = new Set(BREACHED_PASSWORD_SHA256.split('\n').filter((h) => h.length === 64));

/** The normalisation the list was built with (scripts/breached-hashes.ts): lower-cased, then SHA-256 hex. */
export function breachedPasswordHash(password: string): string {
  return createHash('sha256').update(password.toLowerCase(), 'utf8').digest('hex');
}

export type PasswordProblem = 'too_short' | 'too_long' | 'breached';

/** Counts characters as a person does (code points), not UTF-16 units. */
export function passwordLength(password: string): number {
  return [...password].length;
}

export function passwordProblem(password: string): PasswordProblem | null {
  const n = passwordLength(password);
  if (n < PASSWORD_MIN) {
    return 'too_short';
  }
  if (n > PASSWORD_MAX) {
    return 'too_long';
  }
  if (breached.has(breachedPasswordHash(password))) {
    return 'breached';
  }
  return null;
}

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

/**
 * True only for a matching Argon2 hash. A malformed stored value (for example the seeds' placeholder) is
 * "no match", never an error that could tell an account apart.
 */
export async function verifyPassword(hash: string | null, password: string): Promise<boolean> {
  if (hash === null || !hash.startsWith('$argon2')) {
    await argon2.verify(DUMMY_HASH, password).catch(() => false);
    return false;
  }
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/**
 * Used when no account matches, so a wrong email takes as long as a wrong password (no account discovery by
 * timing). The hash of a random value made at start-up; nothing can match it.
 */
const DUMMY_HASH = await argon2.hash(randomBytes(32).toString('base64url'), ARGON2_OPTIONS);

export function spendTimeLikeAVerify(password: string): Promise<boolean> {
  return verifyPassword(null, password);
}
