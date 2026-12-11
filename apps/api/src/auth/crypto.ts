import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

// Small crypto helpers for sign-in, built on node:crypto only (no new library, SKILL.md §1.10, §15.3).
// - Session IDs: 256 random bits in the cookie, only their SHA-256 in the database (§3.7).
// - Email codes and invite codes: HMAC-SHA-256 with CODE_HMAC_KEY; recovery codes with RECOVERY_HMAC_KEY
//   (§3.6, §3.19, §3.21). Never the code itself.
// - TOTP (RFC 6238: HMAC-SHA-1, 6 digits, 30-second steps), the secret encrypted with AES-256-GCM under
//   TOTP_ENC_KEY before it reaches the database (§3.13).

/** A new session ID for the cookie: 256 random bits, base64url (43 characters). */
export function newSessionId(): string {
  return randomBytes(32).toString('base64url');
}

/** What the database stores for a session ID (§3.7). */
export function sessionHash(sessionId: string): Buffer {
  return createHash('sha256').update(sessionId, 'utf8').digest();
}

export function hmac(key: Buffer, value: string): Buffer {
  return createHmac('sha256', key).update(value, 'utf8').digest();
}

/** Constant-time compare of two hashes. Different lengths are simply "not equal". */
export function sameHash(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A 6-digit email code, uniformly random (§3.5). */
export function newEmailCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export const EMAIL_CODE = /^\d{6}$/;

// ---- invite and recovery codes ---------------------------------------------------------------------------
/**
 * 32 characters without look-alikes (Crockford base32: no I, L, O, U). An invite code is 10 of them, 50 bits
 * (§3.21, DM 1.2). Typed codes are normalised first, so "ab12-cd34 ef" and "AB12CD34EF" are the same code,
 * and the look-alikes a person may type (O, I, L) are read as 0 and 1.
 */
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function normaliseTypedCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

export function isCodeOfLength(normalised: string, length: number): boolean {
  return normalised.length === length && [...normalised].every((c) => CODE_ALPHABET.includes(c));
}

/** A random code from the alphabet (used for recovery codes now, invite codes when the office builds them). */
export function newAlphabetCode(length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
}

export const INVITE_CODE_LENGTH = 10;
export const RECOVERY_CODE_LENGTH = 10;

// ---- TOTP (RFC 6238) ---------------------------------------------------------------------------------------
export const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
/** Steps either side of now that are still accepted, for a phone clock a little off. */
const TOTP_DRIFT_STEPS = 1;

export function totpStep(atMs: number): number {
  return Math.floor(atMs / 1000 / TOTP_STEP_SECONDS);
}

export function totpCode(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const bin = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** TOTP_DIGITS;
  return String(bin).padStart(TOTP_DIGITS, '0');
}

/**
 * The time-step a typed code belongs to, or null. Only steps newer than `lastUsedStep` count, so a code
 * can't be used twice (DM 1.1: "time-step > last_used_step").
 */
export function matchTotp(secret: Buffer, code: string, atMs: number, lastUsedStep: number | null): number | null {
  if (!EMAIL_CODE.test(code)) {
    return null;
  }
  const now = totpStep(atMs);
  let found: number | null = null;
  for (let step = now - TOTP_DRIFT_STEPS; step <= now + TOTP_DRIFT_STEPS; step += 1) {
    // Compare every candidate, so the time taken doesn't depend on which one matched.
    const same = timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code));
    if (same && (lastUsedStep === null || step > lastUsedStep) && found === null) {
      found = step;
    }
  }
  return found;
}

// ---- TOTP secret at rest (AES-256-GCM) --------------------------------------------------------------------
const ENC_VERSION = 1;

export function encryptSecret(key: Buffer, secret: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key.subarray(0, 32), iv);
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([Buffer.from([ENC_VERSION]), iv, cipher.getAuthTag(), body]);
}

/** Throws if the value was not made with this key (tampered, another key, or a placeholder). */
export function decryptSecret(key: Buffer, sealed: Buffer): Buffer {
  if (sealed.length < 1 + 12 + 16 + 1 || sealed[0] !== ENC_VERSION) {
    throw new Error('totp_secret_unreadable');
  }
  const iv = sealed.subarray(1, 13);
  const tag = sealed.subarray(13, 29);
  const decipher = createDecipheriv('aes-256-gcm', key.subarray(0, 32), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(sealed.subarray(29)), decipher.final()]);
}

/** RFC 4648 base32, for showing a TOTP secret to an authenticator app (enrolment). */
export function base32(bytes: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += alphabet[(value << (5 - bits)) & 31];
  }
  return out;
}

// ---- the authenticator set-up key, held in page memory (ADR 0044 Decision 1, Q4; SKILL.md §3.13) ----------------
// Between "start" and "finish" the new TOTP secret is kept nowhere on the server. The page holds a sealed copy:
// AES-256-GCM under a key derived (HKDF-SHA-256) from TOTP_ENC_KEY, so it is never the key that seals stored
// secrets; bound to the session (the SHA-256 of the session cookie is the additional data), so a copy taken to
// another session opens to nothing; good for 10 minutes (the end time is inside the sealed text, so it can't be
// changed). Any failure gives null: the API answers 400 `setup_expired` and the page starts again.

export const TOTP_SECRET_BYTES = 20;
export const SETUP_KEY_MINUTES = 10;
const SETUP_VERSION = 1;
const SETUP_INFO = 'lfh totp setup key v1';

function setupKey(totpEncKey: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', totpEncKey, Buffer.alloc(0), SETUP_INFO, 32));
}

/** A new random TOTP secret (160 bits, RFC 4226 §4 recommends at least 128). */
export function newTotpSecret(): Buffer {
  return randomBytes(TOTP_SECRET_BYTES);
}

/** The sealed copy for the page: base64url(version | iv | tag | AES-GCM(expiry ms as 8 bytes | secret)). */
export function sealSetupKey(totpEncKey: Buffer, sessionHashValue: Buffer, secret: Buffer, nowMs: number): string {
  const plain = Buffer.alloc(8 + secret.length);
  plain.writeBigUInt64BE(BigInt(nowMs + SETUP_KEY_MINUTES * 60_000));
  secret.copy(plain, 8);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', setupKey(totpEncKey), iv);
  cipher.setAAD(sessionHashValue);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from([SETUP_VERSION]), iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** The secret, or null when the copy is tampered with, from another session or key, or past its 10 minutes. */
export function openSetupKey(totpEncKey: Buffer, sessionHashValue: Buffer, sealed: string, nowMs: number): Buffer | null {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(sealed)) {
    return null;
  }
  const raw = Buffer.from(sealed, 'base64url');
  if (raw.length !== 1 + 12 + 16 + 8 + TOTP_SECRET_BYTES || raw[0] !== SETUP_VERSION) {
    return null;
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', setupKey(totpEncKey), raw.subarray(1, 13));
    decipher.setAuthTag(raw.subarray(13, 29));
    decipher.setAAD(sessionHashValue);
    const plain = Buffer.concat([decipher.update(raw.subarray(29)), decipher.final()]);
    if (Number(plain.readBigUInt64BE(0)) <= nowMs) {
      return null;
    }
    return plain.subarray(8);
  } catch {
    return null;
  }
}

/** The otpauth URI for the QR code. The account label is the clinic name only, never the email (spec Q14). */
export function otpauthUri(secret: Buffer): string {
  const label = encodeURIComponent('Love Faith Hope');
  return `otpauth://totp/${label}?secret=${base32(secret)}&issuer=${label}&algorithm=SHA1&digits=6&period=30`;
}

/** A recovery code as shown: 10 characters in two groups of five (XXXXX-XXXXX). */
export function showRecoveryCode(code: string): string {
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}
