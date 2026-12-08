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

const BASE_ENV = {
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

  it('documents exactly the Launch 1 routes, with the Idempotency-Key header required', () => {
    const doc = openApiDocument(server.app);
    assert.deepEqual(Object.keys(doc.paths).sort(), ['/api/v1/assessment-requests', '/api/v1/health']);
    const header = doc.paths['/api/v1/assessment-requests']?.post?.parameters?.find(
      (p) => 'name' in p && p.name === 'Idempotency-Key',
    );
    assert.ok(header && 'required' in header && header.required === true);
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
  it('every Launch 1 route has an access rule', () => {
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
