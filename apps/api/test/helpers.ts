import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from '../src/app.js';
import { AnswerTime } from '../src/auth/answer-time.js';
import { setLogSink } from '../src/common/logger.js';
import { type AppConfig, loadConfig } from '../src/config/config.js';
import { MemoryMailer } from '../src/mail/memory-mailer.js';

// Synthetic test data only (SKILL.md §1.3). Distinctive values so a leak into logs or the
// family's confirmation email is easy to spot.
export const SYNTHETIC = {
  name: 'Testa Synthetica Uno',
  phone: '0917 555 0142',
  phoneNormalised: '09175550142',
  email: 'parent.synthetic.one@example.com',
  message: 'Best time to call is after lunch, synthetic note 7731',
} as const;

export const ORIGIN = 'https://lfh.example.test';

export const FEE_ROWS = [
  { label: 'Initial Assessment (first visit)', amount: 'PHP 9,991 (synthetic)' },
  { label: 'Speech Therapy', amount: 'PHP 8,882 (synthetic)' },
];

export function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    who: 'child',
    age: '3-5',
    service: 'speech',
    mode: 'online',
    name: SYNTHETIC.name,
    phone: SYNTHETIC.phone,
    email: SYNTHETIC.email,
    message: SYNTHETIC.message,
    consent: true,
    ...overrides,
  };
}

export interface TestServer {
  readonly app: NestExpressApplication;
  readonly base: string;
  readonly mailer: MemoryMailer;
  readonly logs: string[];
  readonly config: AppConfig;
  close(): Promise<void>;
}

/**
 * The throwaway test database that `npm test` builds first (db/tests/make-db.sh): connection settings with
 * passwords made for that run only.
 */
export function testDbEnv(): Record<string, string> {
  const file = new URL('../test-db.env', import.meta.url);
  const env: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const eq = line.indexOf('=');
    if (eq > 0) {
      env[line.slice(0, eq)] = line.slice(eq + 1).trim();
    }
  }
  return env;
}

/** Keys made for this test process only (never a real key, SKILL.md §1.3). */
export const TEST_KEYS = {
  CODE_HMAC_KEY: randomBytes(32).toString('base64'),
  RECOVERY_HMAC_KEY: randomBytes(32).toString('base64'),
  TOTP_ENC_KEY: randomBytes(32).toString('base64'),
} as const;

/** DB settings and keys the API needs, minus the owner password (the API never has it). */
export function apiDbEnv(): Record<string, string> {
  const db = testDbEnv();
  delete db.LFH_TEST_DB_OWNER_PASSWORD;
  delete db.LFH_TEST_DB_WORKER_PASSWORD;
  return { ...db, ...TEST_KEYS };
}

/** A pool on the owner login, for test set-up and for checks that bypass the API. Never used by the API. */
export function ownerPool(): pg.Pool {
  const env = testDbEnv();
  return new pg.Pool({
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    database: env.DB_NAME,
    user: 'lfh_owner',
    password: env.LFH_TEST_DB_OWNER_PASSWORD,
    max: 2,
  });
}

/** A pool on one API login, for database-level permission tests (case 13). */
export function loginPool(login: 'lfh_app' | 'lfh_auth' | 'lfh_worker'): pg.Pool {
  const env = testDbEnv();
  const passwords = {
    lfh_app: env.DB_APP_PASSWORD,
    lfh_auth: env.DB_AUTH_PASSWORD,
    lfh_worker: env.LFH_TEST_DB_WORKER_PASSWORD,
  };
  return new pg.Pool({
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    database: env.DB_NAME,
    user: login,
    password: passwords[login],
    max: 2,
  });
}

/** Without `answerTime` the sign-in answers don't wait, so the suite stays fast; answer-time.test.ts tests the wait. */
export async function startServer(
  envOverrides: Record<string, string> = {},
  answerTime: AnswerTime = new AnswerTime(0),
): Promise<TestServer> {
  const logs: string[] = [];
  setLogSink((line) => logs.push(line));
  const config = loadConfig({
    ...apiDbEnv(),
    APP_ENV: 'test',
    LFH_ACCOUNTS: 'on', // off is tested in accounts-off.test.ts
    MAIL_TRANSPORT: 'memory',
    PUBLIC_ORIGIN: ORIGIN,
    MAIL_FROM: 'Love Faith Hope <notify@example.invalid>',
    CLINIC_INBOX: 'clinic.inbox@example.invalid',
    TRUST_PROXY_HOPS: '1',
    ...envOverrides,
  });
  const mailer = new MemoryMailer();
  const app = await createApp(config, mailer, answerTime);
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return {
    app,
    base: `http://127.0.0.1:${port}/api/v1`,
    mailer,
    logs,
    config,
    async close() {
      await app.close();
      setLogSink(null);
    },
  };
}

let ipCounter = 0;
/** A fresh synthetic client IP per call, so per-IP rate limits never collide between tests. */
export function nextIp(): string {
  ipCounter += 1;
  return `198.51.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
}

export interface PostOptions {
  readonly origin?: string | null;
  readonly contentType?: string;
  readonly key?: string | null;
  /** Sets X-Forwarded-For, as Caddy does, so each test can use its own client IP. */
  readonly ip?: string;
  readonly rawBody?: string;
}

export async function postRequest(
  server: TestServer,
  body: unknown,
  opts: PostOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': opts.contentType ?? 'application/json',
  };
  if (opts.origin !== null) {
    headers.Origin = opts.origin ?? ORIGIN;
  }
  if (opts.key !== null) {
    headers['Idempotency-Key'] = opts.key ?? randomUUID();
  }
  headers['X-Forwarded-For'] = opts.ip ?? nextIp();
  return fetch(`${server.base}/assessment-requests`, {
    method: 'POST',
    headers,
    body: opts.rawBody ?? JSON.stringify(body),
  });
}

/**
 * What holds digits by chance in a log line or a row: a UUID, a full date and time with its zone, a SHA-256 or 128-bit
 * value in hex, a link's fingerprint and a transaction number (both by field name). Each pattern takes exactly that value,
 * so digits glued to one stay. db/tests/09_case14_logs.sql has the same list.
 */
const RANDOM_VALUES: readonly RegExp[] = [
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::\d{2})?)/g,
  /(?<![0-9a-f])(?:[0-9a-f]{64}|[0-9a-f]{32})(?![0-9a-f])/gi,
  /"sha256_12": ?"[0-9a-f]{12}"/g,
  /"txid": ?"?\d+"?/g,
];

/** Whether a text holds a six-digit code in any form, whatever touches it, once the values above are taken out. */
export const holdsCode = (text: string, code: string): boolean => RANDOM_VALUES.reduce((t, random) => t.replace(random, '#'), text).includes(code);

/** Everything a person could type, to search logs and the family's email for. */
export const PERSONAL_VALUES = [
  SYNTHETIC.name,
  SYNTHETIC.phone,
  SYNTHETIC.phoneNormalised,
  SYNTHETIC.email,
  SYNTHETIC.message,
];
