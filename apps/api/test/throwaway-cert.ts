import { X509Certificate, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

// A self-signed certificate for "localhost", made in memory each time the tests run (ADR 0038 Decision 8).
// For the fake SMTP server only. No key or certificate file is ever written or committed (SKILL.md §1.11).
// Built by hand (DER) with Node's own crypto, so the tests need no certificate tool and no extra package.

function length(n: number): Buffer {
  if (n < 0x80) {
    return Buffer.from([n]);
  }
  const bytes: number[] = [];
  for (let rest = n; rest > 0; rest >>= 8) {
    bytes.unshift(rest & 0xff);
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), length(body.length), body]);
}

const sequence = (...parts: Buffer[]): Buffer => der(0x30, ...parts);
const oid = (hex: string): Buffer => der(0x06, Buffer.from(hex, 'hex'));

function utcTime(at: Date): Buffer {
  const two = (n: number): string => String(n).padStart(2, '0');
  const text =
    two(at.getUTCFullYear() % 100) +
    two(at.getUTCMonth() + 1) +
    two(at.getUTCDate()) +
    two(at.getUTCHours()) +
    two(at.getUTCMinutes()) +
    two(at.getUTCSeconds()) +
    'Z';
  return der(0x17, Buffer.from(text, 'ascii'));
}

export interface ThrowawayCert {
  /** PEM private key (PKCS#8), in memory only. */
  readonly key: string;
  /** PEM certificate: CN and subjectAltName "localhost", valid for one day. */
  readonly cert: string;
}

export function throwawayCert(host = 'localhost'): ThrowawayCert {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecdsaSha256 = sequence(oid('2a8648ce3d040302'));
  const name = sequence(der(0x31, sequence(oid('550403'), der(0x0c, Buffer.from(host, 'utf8')))));
  const serialBytes = randomBytes(8);
  serialBytes[0] = (serialBytes[0]! & 0x7f) | 0x40; // positive, no leading zero byte
  const now = Date.now();
  const tbs = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))), // version 3
    der(0x02, serialBytes),
    ecdsaSha256,
    name, // issuer = subject: self-signed
    sequence(utcTime(new Date(now - 60 * 60 * 1000)), utcTime(new Date(now + 24 * 60 * 60 * 1000))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    // extensions: subjectAltName = DNS:<host>
    der(0xa3, sequence(sequence(oid('551d11'), der(0x04, sequence(der(0x82, Buffer.from(host, 'ascii'))))))),
  );
  const signature = sign('sha256', tbs, privateKey);
  const certDer = sequence(tbs, ecdsaSha256, der(0x03, Buffer.from([0]), signature));
  const cert = `-----BEGIN CERTIFICATE-----\n${certDer.toString('base64').replace(/(.{64})/g, '$1\n')}\n-----END CERTIFICATE-----\n`;
  // Fails here, not later in a TLS handshake, if the bytes above are not a certificate.
  const parsed = new X509Certificate(cert);
  if (!parsed.checkHost(host)) {
    throw new Error('throwaway certificate does not name its host');
  }
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), cert };
}
