import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CODE_ALPHABET,
  decryptSecret,
  encryptSecret,
  hmac,
  isCodeOfLength,
  matchTotp,
  newAlphabetCode,
  newEmailCode,
  newSessionId,
  newTotpSecret,
  normaliseTypedCode,
  openSetupKey,
  otpauthUri,
  sealSetupKey,
  sessionHash,
  showRecoveryCode,
  totpCode,
  totpStep,
} from '../src/auth/crypto.js';
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  breachedPasswordHash,
  hashPassword,
  passwordProblem,
  verifyPassword,
} from '../src/auth/passwords.js';
import { BREACHED_PASSWORD_SHA256 } from '../src/auth/breached-passwords.js';
import * as SQL from '../src/auth/sql.js';
import { readSessionId } from '../src/auth/cookie.js';
import { UnknownEmailCooldown } from '../src/auth/limits.js';
import type { Request } from 'express';

// Unit tests for the auth building blocks. Synthetic values only (SKILL.md §1.3).

describe('password policy (SKILL.md §3.3)', () => {
  it('needs at least 15 characters, counted as characters, not bytes', () => {
    assert.equal(PASSWORD_MIN, 15);
    assert.equal(passwordProblem('a'.repeat(14)), 'too_short');
    assert.equal(passwordProblem('synthetic pass 1'), null);
    // 15 emoji-free accented characters are 15 characters even though they are more bytes.
    assert.equal(passwordProblem('ñ'.repeat(15)), null);
    assert.equal(passwordProblem('ñ'.repeat(14)), 'too_short');
  });

  it('allows any character, spaces included, up to the maximum', () => {
    assert.equal(passwordProblem('  spaced  out  phrase  '), null);
    assert.equal(passwordProblem('x'.repeat(PASSWORD_MAX)), null);
    assert.equal(passwordProblem('x'.repeat(PASSWORD_MAX + 1)), 'too_long');
  });

  it('refuses a password on the breached list, whatever its letter case', () => {
    // A keyboard walk that every breached list holds; no name or number of a real person (SKILL.md §1.3).
    const sample = 'zxcvbnmasdfghjkl';
    assert.equal(passwordProblem(sample), 'breached');
    assert.equal(passwordProblem(sample.toUpperCase()), 'breached');
    assert.equal(passwordProblem('ZxcvbnmAsdfghjkl'), 'breached');
    assert.equal(passwordProblem('zxcvbnmasdfghjkm'), null);
  });

  it('ships only SHA-256 hashes, no plain entries (SKILL.md §1.3)', () => {
    const lines = BREACHED_PASSWORD_SHA256.split('\n').filter((l) => l !== '');
    assert.ok(lines.length > 5000, 'the full list is bundled');
    for (const line of lines) {
      assert.match(line, /^[0-9a-f]{64}$/);
    }
    assert.ok(lines.includes(breachedPasswordHash('ZXCVBNMASDFGHJKL')));
  });

  it('hashes with Argon2id at the OWASP parameters and verifies', async () => {
    const hash = await hashPassword('synthetic horse staple battery');
    assert.match(hash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    assert.equal(await verifyPassword(hash, 'synthetic horse staple battery'), true);
    assert.equal(await verifyPassword(hash, 'synthetic horse staple batterz'), false);
    assert.equal(await verifyPassword(null, 'anything at all here'), false);
    assert.equal(await verifyPassword('not-a-hash', 'anything at all here'), false);
  });
});

describe('session IDs and cookies (SKILL.md §3.7)', () => {
  it('a session ID has 256 random bits and only its SHA-256 is stored', () => {
    const id = newSessionId();
    assert.match(id, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(id, newSessionId());
    assert.equal(sessionHash(id).length, 32);
  });

  it('reads only a well-formed __Host-lfh_session cookie', () => {
    const id = newSessionId();
    const req = (cookie?: string) => ({ headers: { cookie } }) as unknown as Request;
    assert.equal(readSessionId(req(`a=b; __Host-lfh_session=${id}; c=d`)), id);
    assert.equal(readSessionId(req(`lfh_session=${id}`)), null);
    assert.equal(readSessionId(req('__Host-lfh_session=short')), null);
    assert.equal(readSessionId(req(`__Host-lfh_session=${id}x`)), null);
    assert.equal(readSessionId(req()), null);
  });
});

describe('codes (SKILL.md §3.6, §3.14, §3.21)', () => {
  it('email codes are 6 digits', () => {
    for (let i = 0; i < 50; i += 1) {
      assert.match(newEmailCode(), /^\d{6}$/);
    }
  });

  it('invite and recovery codes use the 32-character alphabet, and typing slips are forgiven', () => {
    const code = newAlphabetCode(10);
    assert.ok(isCodeOfLength(code, 10));
    assert.equal(CODE_ALPHABET.length, 32);
    assert.equal(normaliseTypedCode('ab12-cd34 ef'), 'AB12CD34EF');
    assert.equal(normaliseTypedCode('oIl0'), '0110');
    assert.equal(isCodeOfLength('AB12CD34EU', 10), false); // U is not in the alphabet
  });

  it('a code is stored as an HMAC under a server key', () => {
    const k1 = Buffer.alloc(32, 1);
    const k2 = Buffer.alloc(32, 2);
    assert.equal(hmac(k1, '123456').length, 32);
    assert.notDeepEqual(hmac(k1, '123456'), hmac(k2, '123456'));
  });
});

describe('TOTP (RFC 6238; SKILL.md §3.13)', () => {
  // RFC 6238 Appendix B, SHA-1 secret "12345678901234567890", last 6 digits of the 8-digit values.
  const rfcSecret = Buffer.from('12345678901234567890', 'ascii');
  it('matches the RFC 6238 test vectors', () => {
    assert.equal(totpCode(rfcSecret, totpStep(59_000)), '287082');
    assert.equal(totpCode(rfcSecret, totpStep(1_111_111_109_000)), '081804');
    assert.equal(totpCode(rfcSecret, totpStep(1_234_567_890_000)), '005924');
    assert.equal(totpCode(rfcSecret, totpStep(2_000_000_000_000)), '279037');
  });

  it('accepts one step of clock drift either way, not two', () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    assert.equal(matchTotp(rfcSecret, totpCode(rfcSecret, step - 1), now, null), step - 1);
    assert.equal(matchTotp(rfcSecret, totpCode(rfcSecret, step + 1), now, null), step + 1);
    assert.equal(matchTotp(rfcSecret, totpCode(rfcSecret, step - 2), now, null), null);
  });

  it('never accepts a step at or before the last one used (no replay)', () => {
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    const code = totpCode(rfcSecret, step);
    assert.equal(matchTotp(rfcSecret, code, now, step), null);
    assert.equal(matchTotp(rfcSecret, code, now, step - 1), step);
  });

  it('the secret is sealed with AES-256-GCM and a wrong key or a change is refused', () => {
    const key = Buffer.alloc(32, 7);
    const secret = Buffer.from('synthetic-secret-20b');
    const sealed = encryptSecret(key, secret);
    assert.deepEqual(decryptSecret(key, sealed), secret);
    assert.throws(() => decryptSecret(Buffer.alloc(32, 8), sealed));
    const tampered = Buffer.from(sealed);
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 1;
    assert.throws(() => decryptSecret(key, tampered));
    assert.throws(() => decryptSecret(key, Buffer.from('placeholder')));
  });
});

describe('the sealed set-up key (ADR 0044 Decision 1, Q4; SKILL.md §3.13)', () => {
  const key = Buffer.alloc(32, 7);
  const sessionA = sessionHash('session-a');
  const sessionB = sessionHash('session-b');
  const t0 = 1_800_000_000_000;

  it('opens to the same secret in the same session within 10 minutes', () => {
    const secret = newTotpSecret();
    assert.equal(secret.length, 20);
    const sealed = sealSetupKey(key, sessionA, secret, t0);
    assert.match(sealed, /^[A-Za-z0-9_-]+$/, 'base64url, safe in JSON and memory');
    assert.deepEqual(openSetupKey(key, sessionA, sealed, t0 + 9 * 60_000), secret);
  });

  it('is refused after 10 minutes', () => {
    const sealed = sealSetupKey(key, sessionA, newTotpSecret(), t0);
    assert.equal(openSetupKey(key, sessionA, sealed, t0 + 10 * 60_000), null);
    assert.equal(openSetupKey(key, sessionA, sealed, t0 + 60 * 60_000), null);
  });

  it('is refused in another session (the session hash is the additional data)', () => {
    const sealed = sealSetupKey(key, sessionA, newTotpSecret(), t0);
    assert.equal(openSetupKey(key, sessionB, sealed, t0 + 1000), null);
  });

  it('is refused when any byte is changed, when cut short, or under another key', () => {
    const sealed = sealSetupKey(key, sessionA, newTotpSecret(), t0);
    const raw = Buffer.from(sealed, 'base64url');
    for (let i = 0; i < raw.length; i += 1) {
      const t = Buffer.from(raw);
      t[i] = t[i]! ^ 1;
      assert.equal(openSetupKey(key, sessionA, t.toString('base64url'), t0 + 1000), null, `byte ${i}`);
    }
    assert.equal(openSetupKey(key, sessionA, sealed.slice(0, -4), t0 + 1000), null);
    assert.equal(openSetupKey(Buffer.alloc(32, 8), sessionA, sealed, t0 + 1000), null);
    assert.equal(openSetupKey(key, sessionA, 'not base64 !', t0), null);
    assert.equal(openSetupKey(key, sessionA, '', t0), null);
  });

  it('is not the stored-secret key: a sealed copy does not open with decryptSecret, nor a stored secret with openSetupKey', () => {
    const secret = newTotpSecret();
    const sealed = Buffer.from(sealSetupKey(key, sessionA, secret, t0), 'base64url');
    assert.throws(() => decryptSecret(key, sealed));
    assert.equal(openSetupKey(key, sessionA, encryptSecret(key, secret).toString('base64url'), t0), null);
  });

  it('the QR address names the clinic only, never an email (spec Q14), and carries the base32 secret', () => {
    const secret = Buffer.from('12345678901234567890');
    const uri = otpauthUri(secret);
    assert.equal(uri, 'otpauth://totp/Love%20Faith%20Hope?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Love%20Faith%20Hope&algorithm=SHA1&digits=6&period=30');
    assert.doesNotMatch(uri, /@/);
  });

  it('recovery codes are shown as XXXXX-XXXXX and typed back in any form', () => {
    assert.equal(showRecoveryCode('ABCDE12345'), 'ABCDE-12345');
    assert.equal(normaliseTypedCode('abcde-12345'), 'ABCDE12345');
  });
});

describe('cool-down mirror for unknown emails (ADR 0015; SKILL.md §3.18)', () => {
  it('5 failures in 15 minutes give 15 minutes, like the database rule', () => {
    let t = 1_000_000;
    const c = new UnknownEmailCooldown(() => t);
    for (let i = 0; i < 4; i += 1) {
      c.fail('nobody@example.test');
      t += 1000;
    }
    assert.equal(c.until('nobody@example.test'), null);
    c.fail('nobody@example.test');
    const until = c.until('nobody@example.test');
    assert.equal(until, t + 15 * 60 * 1000);
    t = until! + 1;
    assert.equal(c.until('nobody@example.test'), null);
  });
});

describe('lfh_auth SQL gates (DM 1.1 H1 CI check)', () => {
  it('every statement keyed by the session hash carries both gates, or is a tagged exception', () => {
    const statements = Object.entries(SQL).filter(([, v]) => typeof v === 'string') as [string, string][];
    const keyed = statements.filter(([, text]) => /id_hash\s*=\s*\$1/.test(text));
    assert.ok(keyed.length >= 8, 'found the session-keyed statements');
    for (const [name, text] of keyed) {
      const tag = /--\s*gate-exception:\s*([a-z-]+)/.exec(text)?.[1];
      if (tag) {
        assert.ok((SQL.GATE_EXCEPTIONS as readonly string[]).includes(tag), `${name}: unknown exception ${tag}`);
        continue;
      }
      assert.match(text, /idle_expires_at\s*>\s*now\(\)/, `${name}: live gate (idle)`);
      assert.match(text, /absolute_expires_at\s*>\s*now\(\)/, `${name}: live gate (absolute)`);
      assert.match(
        text,
        /\(u\.role\s*=\s*'parent'\s+OR\s+s\.mfa_verified_at\s+IS\s+NOT\s+NULL\)/,
        `${name}: second-factor gate`,
      );
    }
  });

  it('only the five exceptions DM 1.1 allows exist', () => {
    assert.deepEqual([...SQL.GATE_EXCEPTIONS].sort(), [
      'enrol',
      'request-lookup',
      'second-factor',
      'signin-replace',
      'signout-this-device',
    ]);
  });

  it('no statement is built from pieces: every one has placeholders only (§15.2)', () => {
    for (const [name, text] of Object.entries(SQL)) {
      if (typeof text === 'string') {
        assert.doesNotMatch(text, /\$\{/, name);
      }
    }
  });
});
