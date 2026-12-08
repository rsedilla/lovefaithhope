import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from '../src/app.js';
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

export async function startServer(envOverrides: Record<string, string> = {}): Promise<TestServer> {
  const logs: string[] = [];
  setLogSink((line) => logs.push(line));
  const config = loadConfig({
    APP_ENV: 'test',
    MAIL_TRANSPORT: 'memory',
    PUBLIC_ORIGIN: ORIGIN,
    MAIL_FROM: 'Love Faith Hope <notify@example.invalid>',
    CLINIC_INBOX: 'clinic.inbox@example.invalid',
    TRUST_PROXY_HOPS: '1',
    ...envOverrides,
  });
  const mailer = new MemoryMailer();
  const app = await createApp(config, mailer);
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

/** Everything a person could type, to search logs and the family's email for. */
export const PERSONAL_VALUES = [
  SYNTHETIC.name,
  SYNTHETIC.phone,
  SYNTHETIC.phoneNormalised,
  SYNTHETIC.email,
  SYNTHETIC.message,
];
