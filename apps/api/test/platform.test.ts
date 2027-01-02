import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Controller, Get } from '@nestjs/common';
import { Public, routesWithoutAccessRule } from '../src/common/access.js';
import { CONTROLLERS } from '../src/app.js';
import { openApiDocument } from '../src/common/openapi.js';
import { ConfigError, loadConfig, parseFeeList } from '../src/config/config.js';
import { IdempotencyStore } from '../src/assessment-requests/idempotency.js';
import { SlidingWindowLimiter, SUBMISSIONS_PER_HOUR } from '../src/assessment-requests/rate-limiter.js';
import { startServer, type TestServer } from './helpers.js';

const KEY_A = Buffer.alloc(32, 1).toString('base64');
const KEY_B = Buffer.alloc(32, 2).toString('base64');
const KEY_C = Buffer.alloc(32, 3).toString('base64');

const BASE_ENV = {
  DB_HOST: '127.0.0.1',
  DB_NAME: 'lfh_unused',
  DB_APP_PASSWORD: 'synthetic-app-pw',
  DB_AUTH_PASSWORD: 'synthetic-auth-pw',
  CODE_HMAC_KEY: KEY_A,
  RECOVERY_HMAC_KEY: KEY_B,
  TOTP_ENC_KEY: KEY_C,
  APP_ENV: 'development',
  MAIL_TRANSPORT: 'memory',
  PUBLIC_ORIGIN: 'https://lfh.example.test',
  MAIL_FROM: 'Love Faith Hope <notify@example.invalid>',
  CLINIC_INBOX: 'clinic@example.invalid',
};

describe('health and Problem Details (§11.2, §11.3, §11.8, §9.8)', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer();
  });
  after(async () => server.close());

  it('GET /api/v1/health answers ok, holds no data, no-store', async () => {
    const res = await fetch(`${server.base}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { status: 'ok' });
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  it('an unknown route is a Problem Details 404', async () => {
    const res = await fetch(`${server.base}/does-not-exist`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type') ?? '', /application\/problem\+json/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.code, 'not_found');
    assert.equal(body.type, 'about:blank');
    assert.ok(!('stack' in body) && !('message' in body));
  });

  it('a GET to the form endpoint is refused without leaking framework text', async () => {
    const res = await fetch(`${server.base}/assessment-requests`);
    assert.equal(res.status, 404);
    const text = await res.text();
    assert.doesNotMatch(text, /Cannot GET|Error:|at /);
  });
});

describe('OpenAPI contract (§11.7)', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer();
  });
  after(async () => server.close());

  it('documents exactly the built routes, with the Idempotency-Key header required', () => {
    const doc = openApiDocument(server.app);
    assert.deepEqual(Object.keys(doc.paths).sort(), [
      '/api/v1/assessment-requests',
      '/api/v1/auth/authenticator/finish',
      '/api/v1/auth/authenticator/start',
      '/api/v1/auth/email',
      '/api/v1/auth/email/confirm',
      '/api/v1/auth/forgot-password',
      '/api/v1/auth/invite',
      '/api/v1/auth/recovery-codes',
      '/api/v1/auth/reset-password',
      '/api/v1/auth/second-factor',
      '/api/v1/auth/session',
      '/api/v1/auth/sign-in',
      '/api/v1/auth/sign-out',
      '/api/v1/auth/sign-out-everywhere',
      '/api/v1/auth/sign-up',
      '/api/v1/auth/verify-email',
      '/api/v1/auth/verify-email/resend',
      '/api/v1/health',
      '/api/v1/portal/aac-requests',
      '/api/v1/portal/aac-requests/form',
      '/api/v1/portal/aac-requests/{requestId}',
      '/api/v1/portal/aac-requests/{requestId}/withdraw',
      '/api/v1/portal/account',
      '/api/v1/portal/account/name',
      '/api/v1/portal/account/phone',
      '/api/v1/portal/appointments',
      '/api/v1/portal/appointments/{appointmentId}',
      '/api/v1/portal/appointments/{appointmentId}/cancel',
      '/api/v1/portal/appointments/{appointmentId}/free-slots',
      '/api/v1/portal/appointments/{appointmentId}/move',
      '/api/v1/portal/appointments/{appointmentId}/zoom-link/open',
      '/api/v1/portal/booking/slots',
      '/api/v1/portal/children',
      '/api/v1/portal/children/{clientId}',
      '/api/v1/portal/children/{clientId}/withdraw',
      '/api/v1/portal/clients/{clientId}/services',
      '/api/v1/portal/me',
      '/api/v1/portal/seats/{participantId}/clinic-proof',
      '/api/v1/portal/seats/{participantId}/payment-proofs',
      '/api/v1/portal/seats/{participantId}/payment-proofs/withdraw',
      '/api/v1/staff/aac-requests',
      '/api/v1/staff/aac-requests/count',
      '/api/v1/staff/aac-requests/{requestId}',
      '/api/v1/staff/aac-requests/{requestId}/book',
      '/api/v1/staff/aac-requests/{requestId}/close',
      '/api/v1/staff/aac-requests/{requestId}/contacted',
      '/api/v1/staff/appointments/{appointmentId}',
      '/api/v1/staff/appointments/{appointmentId}/aac-request',
      '/api/v1/staff/appointments/{appointmentId}/cancel',
      '/api/v1/staff/appointments/{appointmentId}/clients/{clientId}/record',
      '/api/v1/staff/appointments/{appointmentId}/move',
      '/api/v1/staff/appointments/{appointmentId}/zoom-link',
      '/api/v1/staff/appointments/{appointmentId}/zoom-link/open',
      '/api/v1/staff/booking-requests',
      '/api/v1/staff/booking-requests/count',
      '/api/v1/staff/booking-requests/{appointmentId}',
      '/api/v1/staff/booking-requests/{appointmentId}/confirm',
      '/api/v1/staff/booking-requests/{appointmentId}/decline',
      '/api/v1/staff/booking/families/search',
      '/api/v1/staff/child-links',
      '/api/v1/staff/child-links/count',
      '/api/v1/staff/child-links/{requestId}',
      '/api/v1/staff/child-links/{requestId}/confirm',
      '/api/v1/staff/child-links/{requestId}/link',
      '/api/v1/staff/child-links/{requestId}/records',
      '/api/v1/staff/child-links/{requestId}/records/{clientId}',
      '/api/v1/staff/child-links/{requestId}/refuse',
      '/api/v1/staff/clients/search',
      '/api/v1/staff/clients/{clientId}',
      '/api/v1/staff/clients/{clientId}/details',
      '/api/v1/staff/clients/{clientId}/services',
      '/api/v1/staff/families',
      '/api/v1/staff/families/matches',
      '/api/v1/staff/guardians/{guardianId}/contact',
      '/api/v1/staff/guardians/{guardianId}/email',
      '/api/v1/staff/guardians/{guardianId}/invite',
      '/api/v1/staff/guardians/{guardianId}/phone',
      '/api/v1/staff/links/{linkId}',
      '/api/v1/staff/links/{linkId}/end',
      '/api/v1/staff/links/{linkId}/relationship',
      '/api/v1/staff/payments/no-proof',
      '/api/v1/staff/payments/to-review',
      '/api/v1/staff/payments/{paymentId}',
      '/api/v1/staff/payments/{paymentId}/approve',
      '/api/v1/staff/payments/{paymentId}/image',
      '/api/v1/staff/payments/{paymentId}/reject',
      '/api/v1/staff/seats/{participantId}/payment',
      '/api/v1/staff/seats/{participantId}/payment-proofs',
      '/api/v1/staff/session-history',
      '/api/v1/staff/therapists',
      '/api/v1/staff/therapists/{therapistId}/appointments',
      '/api/v1/staff/therapists/{therapistId}/calendar',
      '/api/v1/staff/therapists/{therapistId}/clients/{clientId}/services',
      '/api/v1/staff/therapists/{therapistId}/free-slots',
      '/api/v1/staff/therapists/{therapistId}/time-off',
      '/api/v1/staff/therapists/{therapistId}/time-off/conflicts',
      '/api/v1/staff/therapists/{therapistId}/time-off/{timeOffId}',
      '/api/v1/staff/therapists/{therapistId}/weekly-hours',
      '/api/v1/staff/therapists/{therapistId}/weekly-hours/{isoWeekday}',
      '/api/v1/staff/therapists/{therapistId}/zoom-link',
      '/api/v1/staff/therapists/{therapistId}/zoom-link/open',
    ]);
    const header = doc.paths['/api/v1/assessment-requests']?.post?.parameters?.find(
      (p) => 'name' in p && p.name === 'Idempotency-Key',
    );
    assert.ok(header && 'required' in header && header.required === true);
    // Booking, move and cancel need the key too (§11.5).
    for (const path of [
      '/api/v1/portal/appointments',
      '/api/v1/portal/appointments/{appointmentId}/cancel',
      '/api/v1/portal/appointments/{appointmentId}/move',
      '/api/v1/staff/appointments/{appointmentId}/cancel',
      '/api/v1/staff/appointments/{appointmentId}/move',
      '/api/v1/staff/payments/{paymentId}/approve',
      '/api/v1/staff/payments/{paymentId}/reject',
      '/api/v1/staff/seats/{participantId}/payment-proofs',
      '/api/v1/portal/seats/{participantId}/payment-proofs',
      '/api/v1/staff/therapists/{therapistId}/appointments',
      '/api/v1/portal/children',
      '/api/v1/portal/children/{clientId}/withdraw',
      '/api/v1/portal/aac-requests',
      '/api/v1/portal/aac-requests/{requestId}/withdraw',
      '/api/v1/staff/aac-requests/{requestId}/contacted',
      '/api/v1/staff/aac-requests/{requestId}/close',
      '/api/v1/staff/aac-requests/{requestId}/book',
      '/api/v1/staff/child-links/{requestId}/confirm',
      '/api/v1/staff/child-links/{requestId}/link',
      '/api/v1/staff/child-links/{requestId}/refuse',
      '/api/v1/staff/links/{linkId}/end',
      '/api/v1/staff/booking-requests/{appointmentId}/confirm',
      '/api/v1/staff/booking-requests/{appointmentId}/decline',
      '/api/v1/portal/seats/{participantId}/payment-proofs/withdraw',
    ]) {
      const key = doc.paths[path]?.post?.parameters?.find((p) => 'name' in p && p.name === 'Idempotency-Key');
      assert.ok(key && 'required' in key && key.required === true, path);
    }
    for (const path of [
      '/api/v1/staff/appointments/{appointmentId}/clients/{clientId}/record',
      '/api/v1/staff/clients/{clientId}/details',
      '/api/v1/staff/clients/{clientId}/services',
      '/api/v1/staff/guardians/{guardianId}/contact',
      '/api/v1/staff/guardians/{guardianId}/email',
      '/api/v1/portal/account/name',
      '/api/v1/portal/account/phone',
      '/api/v1/staff/links/{linkId}/relationship',
    ]) {
      const key = doc.paths[path]?.put?.parameters?.find((p) => 'name' in p && p.name === 'Idempotency-Key');
      assert.ok(key && 'required' in key && key.required === true, path);
    }
  });

  it('the API serves no Swagger UI or JSON document', async () => {
    const origin = new URL(server.base).origin;
    for (const path of ['/api', '/api-json', '/api/v1/docs', '/api/v1/docs-json', '/api/v1/openapi.json']) {
      const res = await fetch(`${origin}${path}`);
      assert.equal(res.status, 404, path);
    }
  });
});

describe('deny by default (§4.3)', () => {
  it('every route has an access rule', () => {
    assert.deepEqual(routesWithoutAccessRule(CONTROLLERS), []);
  });

  it('a route without @Public() is reported, so the app refuses to start', () => {
    @Controller('x')
    class Leaky {
      @Get()
      open(): string {
        return 'x';
      }

      @Public()
      @Get('ok')
      fine(): string {
        return 'ok';
      }
    }
    assert.deepEqual(routesWithoutAccessRule([Leaky]), ['Leaky.open']);
  });
});

describe('configuration (§1.11, §14.5)', () => {
  it('loads a minimal development config', () => {
    const config = loadConfig(BASE_ENV);
    assert.equal(config.mailTransport, 'memory');
    assert.deepEqual(config.feeList, []);
    assert.equal(config.trustProxyHops, 1);
  });

  it('accounts are on only when LFH_ACCOUNTS is exactly "on"; missing or empty is off in every environment (§3.1)', () => {
    const production = {
      ...BASE_ENV,
      APP_ENV: 'production',
      MAIL_TRANSPORT: 'smtp',
      SMTP_HOST: 'smtp.example.invalid',
      SMTP_USER: 'synthetic-smtp-user',
      SMTP_PASS: 'synthetic-smtp-key',
      DB_WORKER_PASSWORD: 'synthetic-worker-pw',
    };
    for (const env of [production, { ...BASE_ENV, APP_ENV: 'staging' }, BASE_ENV, { ...BASE_ENV, APP_ENV: 'test' }]) {
      assert.equal(loadConfig(env).accountsOn, false, `${env.APP_ENV}, missing`);
      for (const value of ['', '  ', 'off']) {
        assert.equal(loadConfig({ ...env, LFH_ACCOUNTS: value }).accountsOn, false, `${env.APP_ENV}, "${value}"`);
      }
      assert.equal(loadConfig({ ...env, LFH_ACCOUNTS: 'on' }).accountsOn, true, env.APP_ENV);
      for (const value of ['true', 'false', '1', '0', 'yes', 'ON', 'Off', 'on,off', 'enabled']) {
        assert.throws(
          () => loadConfig({ ...env, LFH_ACCOUNTS: value }),
          (e: unknown) => e instanceof ConfigError && e.message === 'LFH_ACCOUNTS must be one of: on, off',
          `${env.APP_ENV}, "${value}" refuses to start`,
        );
      }
    }
  });

  it('LFH_OUTBOX_WORKER: missing, empty or "on" is on, "off" is off but never on production, anything else refuses to start (§2.13, ADR 0073)', () => {
    const smtp = { ...BASE_ENV, MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'smtp.example.invalid', SMTP_USER: 'synthetic-smtp-user', SMTP_PASS: 'synthetic-smtp-key' };
    const production = { ...smtp, APP_ENV: 'production', DB_WORKER_PASSWORD: 'synthetic-worker-pw' };
    const staging = { ...BASE_ENV, APP_ENV: 'staging' };
    for (const env of [production, staging, BASE_ENV]) {
      for (const accounts of ['on', 'off']) {
        assert.equal(loadConfig({ ...env, LFH_ACCOUNTS: accounts }).outboxWorkerOn, true, `${env.APP_ENV}, accounts ${accounts}: it does not follow them (§3.1)`);
      }
      for (const value of ['', '  ', 'on']) {
        assert.equal(loadConfig({ ...env, LFH_OUTBOX_WORKER: value }).outboxWorkerOn, true, `${env.APP_ENV}, "${value}"`);
      }
      for (const value of ['true', 'false', '0', 'no', 'OFF', 'On', 'on,off']) {
        assert.throws(
          () => loadConfig({ ...env, LFH_OUTBOX_WORKER: value }),
          (e: unknown) => e instanceof ConfigError && e.message === 'LFH_OUTBOX_WORKER must be one of: on, off',
          `${env.APP_ENV}, "${value}" refuses to start`,
        );
      }
    }
    assert.equal(loadConfig({ ...staging, LFH_OUTBOX_WORKER: 'off' }).outboxWorkerOn, false);
    assert.throws(
      () => loadConfig({ ...production, LFH_OUTBOX_WORKER: 'off' }),
      (e: unknown) => e instanceof ConfigError && e.message === 'LFH_OUTBOX_WORKER must not be off when APP_ENV is production',
    );
    // With smtp the worker password is needed only where the worker runs (§4.7-4.9).
    assert.equal(loadConfig({ ...smtp, LFH_OUTBOX_WORKER: 'off' }).db.workerPassword, null);
    assert.throws(() => loadConfig({ ...smtp, LFH_OUTBOX_WORKER: 'on' }), (e: unknown) => e instanceof ConfigError && e.message === 'DB_WORKER_PASSWORD is required');
  });

  it('refuses the memory transport in production', () => {
    assert.throws(
      () => loadConfig({ ...BASE_ENV, APP_ENV: 'production' }),
      (e: unknown) => e instanceof ConfigError && /MAIL_TRANSPORT/.test(e.message),
    );
  });

  it('requires SMTP settings for the smtp transport and never repeats a value', () => {
    const secret = 'synthetic-smtp-secret-123';
    assert.throws(
      () => loadConfig({ ...BASE_ENV, MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'smtp.example.invalid', SMTP_PASS: secret }),
      (e: unknown) => e instanceof ConfigError && /SMTP_USER/.test(e.message) && !e.message.includes(secret),
    );
  });

  it('requires the database and key settings, and never repeats a value (§1.11, §10.8)', () => {
    for (const name of ['DB_HOST', 'DB_NAME', 'DB_APP_PASSWORD', 'DB_AUTH_PASSWORD', 'CODE_HMAC_KEY', 'TOTP_ENC_KEY']) {
      const env: Record<string, string> = { ...BASE_ENV };
      delete env[name];
      assert.throws(() => loadConfig(env), (e: unknown) => e instanceof ConfigError && e.message.includes(name), name);
    }
    const short = Buffer.alloc(16, 9).toString('base64');
    assert.throws(
      () => loadConfig({ ...BASE_ENV, TOTP_ENC_KEY: short }),
      (e: unknown) => e instanceof ConfigError && !e.message.includes(short),
    );
    assert.throws(() => loadConfig({ ...BASE_ENV, TOTP_ENC_KEY: KEY_A }), ConfigError); // keys must differ
  });

  it('session lifetimes default to §3.9 and idle may not exceed absolute', () => {
    const config = loadConfig(BASE_ENV);
    assert.deepEqual(config.sessions, {
      parentIdleHours: 720,
      parentAbsoluteHours: 2160,
      staffIdleHours: 12,
      staffAbsoluteHours: 168,
    });
    assert.throws(() => loadConfig({ ...BASE_ENV, SESSION_STAFF_IDLE_HOURS: '200' }), ConfigError);
  });

  it('refuses a PUBLIC_ORIGIN with a path', () => {
    assert.throws(() => loadConfig({ ...BASE_ENV, PUBLIC_ORIGIN: 'https://lfh.example.test/x' }), ConfigError);
  });

  it('parses a fee list and refuses bad ones without quoting the value', () => {
    assert.deepEqual(parseFeeList('[{"label":"Initial Assessment","amount":"PHP 1 (synthetic)"}]'), [
      { label: 'Initial Assessment', amount: 'PHP 1 (synthetic)' },
    ]);
    assert.deepEqual(parseFeeList(''), []);
    assert.deepEqual(parseFeeList(undefined), []);
    const leaky = '[{"label":"X","amount":"PHP 4242 synthetic"'; // broken JSON holding an amount
    assert.throws(
      () => parseFeeList(leaky),
      (e: unknown) => e instanceof ConfigError && !e.message.includes('4242'),
    );
    assert.throws(() => parseFeeList('{"label":"X","amount":"1"}'), ConfigError);
    assert.throws(() => parseFeeList('[{"label":"X","amount":"1","extra":"y"}]'), ConfigError);
    assert.throws(() => parseFeeList('[{"label":"","amount":"1"}]'), ConfigError);
    assert.throws(() => parseFeeList('[{"label":"X\\nY","amount":"1"}]'), ConfigError);
  });
});

describe('rate limiter (§8.18)', () => {
  it('allows 5 in an hour, refuses the 6th, then allows again after the hour', () => {
    let now = 1_000_000;
    const limiter = new SlidingWindowLimiter(SUBMISSIONS_PER_HOUR, 3_600_000, () => now);
    for (let i = 0; i < 5; i += 1) {
      assert.equal(limiter.hit('203.0.113.9').allowed, true);
      now += 1000;
    }
    const refused = limiter.hit('203.0.113.9');
    assert.equal(refused.allowed, false);
    assert.ok(refused.retryAfterSeconds > 3000);
    now += 3_600_000;
    assert.equal(limiter.hit('203.0.113.9').allowed, true);
  });

  it('the limit value is 5, as SKILL.md §8.18 says', () => {
    assert.equal(SUBMISSIONS_PER_HOUR, 5);
  });
});

describe('idempotency store (§15.9)', () => {
  it('new, replay after complete, conflict on another body, release on failure', () => {
    const store = new IdempotencyStore();
    assert.equal(store.claim('k1', 'body-a').kind, 'new');
    assert.equal(store.claim('k1', 'body-a').kind, 'in_progress');
    store.complete('k1');
    assert.equal(store.claim('k1', 'body-a').kind, 'replay');
    assert.equal(store.claim('k1', 'body-b').kind, 'conflict');
    assert.equal(store.claim('k2', 'body-a').kind, 'new');
    store.release('k2');
    assert.equal(store.claim('k2', 'body-a').kind, 'new');
  });

  it('forgets keys after 24 hours', () => {
    let now = 0;
    const store = new IdempotencyStore(() => now);
    store.claim('k', 'b');
    store.complete('k');
    now += 24 * 60 * 60 * 1000 + 1;
    assert.equal(store.claim('k', 'b').kind, 'new');
  });
});
