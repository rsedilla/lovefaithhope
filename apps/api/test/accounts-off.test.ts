import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import { ACCOUNTS_OFF_CONTROLLERS } from '../src/app.js';
import { routeRules } from '../src/common/access.js';
import { openApiDocument } from '../src/common/openapi.js';
import { type Account, Browser, PASSWORD, createAccount, createInvite, createUnclaimedStaff, syntheticEmail } from './auth-kit.js';
import {
  ORIGIN,
  SYNTHETIC,
  type TestServer,
  nextIp,
  ownerPool,
  postRequest,
  startServer,
  validBody,
} from './helpers.js';

// LFH_ACCOUNTS=off (SKILL.md §3.1; ADR 0042 Decision 2): production serves the Launch 1 routes only, and every other
// route answers exactly as a path that never existed. Two servers on one database: `off` is the one under test, `on`
// gives the list of routes and shows that the same requests do something when accounts are on.

/** Everything the API serves while accounts are off. A route added here needs a reason (app.ts ACCOUNTS_OFF_CONTROLLERS). */
const ALLOWED = ['GET /api/v1/health', 'POST /api/v1/assessment-requests'];

let on: TestServer;
let off: TestServer;
let owner: pg.Pool;
let admin: Browser;
const agent = new http.Agent({ keepAlive: true });

before(async () => {
  on = await startServer({ LFH_ACCOUNTS: 'on' });
  off = await startServer({ LFH_ACCOUNTS: 'off' });
  owner = ownerPool();
  admin = new Browser(on);
  await admin.signInFully(await createAccount(owner, 'admin'));
});
after(async () => {
  agent.destroy();
  await owner.end();
  await off.close();
  await on.close();
});

interface Route {
  readonly method: string;
  readonly path: string;
}

/** The routes the running application really has, from its Express router: nothing is typed by hand here. */
function routesOf(app: NestExpressApplication): Route[] {
  const express = app.getHttpAdapter().getInstance() as {
    router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] };
  };
  return express.router.stack.flatMap((layer) =>
    layer.route ? Object.keys(layer.route.methods).map((m) => ({ method: m.toUpperCase(), path: layer.route!.path })) : [],
  );
}

const label = (r: Route): string => `${r.method} ${r.path}`;

/** A route's path with plausible values in place of its parameters. */
function concrete(path: string): string {
  return path.replace(/:(\w+)/g, (_all, name: string) => (name === 'isoWeekday' ? '1' : randomUUID()));
}

/** The same address, same length, under a first segment no controller has ever used: a truly unknown route. */
function unknownTwin(path: string): string {
  const twin = path.replace(/^\/api\/v1\/([^/]+)/, (_all, first: string) => `/api/v1/${'z'.repeat(first.length)}`);
  assert.notEqual(twin, path);
  return twin;
}

interface RawAnswer {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

/** Sends the path byte for byte (fetch would tidy `//` and `..`). Drops only the two headers that differ on every request. */
function send(server: TestServer, method: string, path: string, headers: Record<string, string>, body?: string): Promise<RawAnswer> {
  const { hostname, port } = new URL(server.base);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        agent,
        hostname,
        port,
        method,
        path,
        headers: { ...headers, ...(body === undefined ? {} : { 'Content-Length': String(Buffer.byteLength(body)) }) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('error', reject);
        res.on('end', () => {
          const rest = { ...res.headers };
          assert.ok(rest['x-request-id'] && rest.date);
          delete rest['x-request-id'];
          delete rest.date;
          // Outside /api/v1 (a variant such as `//api/v1/...`) Express itself answers, and repeats the address typed.
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode!, headers: rest, body: text.replace(/(<pre>Cannot [A-Z]+) .*(<\/pre>)/, '$1 (address)$2') });
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE'];
const NO_BODY = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE']);
const JSON_HEADERS = { Origin: ORIGIN, 'Content-Type': 'application/json' };

/** Ways to ask, one for each piece of code that could answer before or instead of "unknown route". */
function requestShapes(): { name: string; headers: Record<string, string>; body: string }[] {
  return [
    { name: 'our own page', headers: JSON_HEADERS, body: '{}' },
    { name: 'another origin (§3.12 check)', headers: { ...JSON_HEADERS, Origin: 'https://elsewhere.example.test' }, body: '{}' },
    { name: 'CORS preflight', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' }, body: '' },
    { name: 'not JSON', headers: { Origin: ORIGIN, 'Content-Type': 'text/plain' }, body: 'x' },
    { name: 'broken JSON (body parser)', headers: JSON_HEADERS, body: '{"email":' },
    // 20 kB: over the normal limit, under the 7 MB one the upload route has while accounts are on.
    {
      name: 'a large body with a made-up session cookie (upload parser)',
      headers: { ...JSON_HEADERS, Cookie: '__Host-lfh_session=made-up' },
      body: JSON.stringify({ image: 'A'.repeat(20_000) }),
    },
    { name: 'a live admin session', headers: { ...JSON_HEADERS, Cookie: `__Host-lfh_session=${admin.cookie}` }, body: '{}' },
  ];
}

/**
 * Row counts of every table in the lfh and audit schemas, read from the catalog, so a new table is counted too. One
 * fixed statement: query_to_xml runs the count for each table name the database itself gives (SKILL.md §15.2).
 */
async function written(): Promise<Record<string, number>> {
  const r = await owner.query<{ name: string; rows: number }>(
    `SELECT format('%I.%I', schemaname, tablename) AS name,
            (xpath('/row/n/text()',
                   query_to_xml(format('SELECT count(*) AS n FROM %I.%I', schemaname, tablename), false, true, '')))[1]::text::int AS rows
     FROM pg_tables WHERE schemaname IN ('lfh', 'audit') ORDER BY 1`,
  );
  const counts = Object.fromEntries(r.rows.map((t) => [t.name, t.rows]));
  for (const name of ['lfh.app_user', 'lfh.user_session', 'lfh.staff_mfa', 'audit.auth_event', 'audit.change_log']) {
    assert.ok(counts[name]! > 0, `${name} is counted`); // the admin signed in before any test
  }
  return counts;
}

describe('accounts off: the list of served routes (SKILL.md §3.1, ADR 0042)', () => {
  it('serves exactly the allow-list, all of it public', () => {
    assert.deepEqual(routesOf(off.app).map(label).sort(), ALLOWED);
    assert.ok(routeRules(ACCOUNTS_OFF_CONTROLLERS).every((r) => r.isPublic));
  });

  it('the API contract made from it names no other route', () => {
    assert.deepEqual(Object.keys(openApiDocument(off.app).paths).sort(), ['/api/v1/assessment-requests', '/api/v1/health']);
  });

  it('with accounts on every documented route is in the list the tests below walk through', () => {
    const doc = openApiDocument(on.app);
    const documented = Object.entries(doc.paths).flatMap(([path, item]) =>
      Object.keys(item).map((m) => `${m.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')}`),
    );
    const walked = new Set(routesOf(on.app).map(label));
    assert.deepEqual(documented.filter((d) => !walked.has(d)), []);
    for (const area of ['auth', 'staff', 'portal']) {
      assert.ok([...walked].some((r) => r.includes(`/api/v1/${area}/`)), area);
    }
  });
});

describe('accounts off: every other route answers as an unknown one', () => {
  const closedRoutes = (): Route[] => routesOf(on.app).filter((r) => !ALLOWED.includes(label(r)));

  it('for every method and kind of request: same status, headers and body, and nothing is written', async () => {
    const before = await written();
    const paths = [...new Set(closedRoutes().map((r) => r.path))];
    for (const route of paths) {
      const path = concrete(route);
      for (const shape of requestShapes()) {
        for (const method of METHODS) {
          const what = `${method} ${route}, ${shape.name}`;
          const body = NO_BODY.has(method) ? undefined : shape.body;
          const answer = await send(off, method, path, shape.headers, body);
          assert.deepEqual(answer, await send(off, method, unknownTwin(path), shape.headers, body), what);
          assert.ok(answer.status >= 400 && answer.status < 500, `${what}: ${answer.status}`);
          for (const header of ['set-cookie', 'allow', 'retry-after', 'www-authenticate', 'access-control-allow-origin']) {
            assert.equal(answer.headers[header], undefined, `${what}: ${header}`);
          }
        }
      }
    }
    assert.deepEqual(await written(), before);
  });

  it('that answer is the plain Problem Details 404, for its own method, from our own page, signed in or not', async () => {
    const notFound = { type: 'about:blank', title: 'Not Found', status: 404, code: 'not_found' };
    for (const route of closedRoutes()) {
      for (const shape of requestShapes().filter((s) => s.body === '{}' && s.headers.Origin === ORIGIN)) {
        const answer = await send(off, route.method, concrete(route.path), shape.headers, route.method === 'GET' ? undefined : '{}');
        assert.equal(answer.status, 404, label(route));
        assert.deepEqual(JSON.parse(answer.body), notFound, label(route));
        assert.match(String(answer.headers['content-type']), /^application\/problem\+json/);
      }
    }
  });

  it('no other way of writing the address gets through', async () => {
    const variants: [string, (path: string) => string][] = [
      ['upper case', (p) => p.toUpperCase()],
      ['trailing slash', (p) => `${p}/`],
      ['double slash inside', (p) => p.replace('/v1/', '/v1//')],
      ['double slash in front', (p) => `/${p}`],
      ['encoded letter', (p) => p.replace(/\/v1\/(.)/, (_all, c: string) => `/v1/%${c.charCodeAt(0).toString(16)}`)],
      ['encoded slash', (p) => p.replace('/v1/', '/v1%2F')],
      ['bad encoding', (p) => `${p}%E0%A4%A`],
      ['query string', (p) => `${p}?x=1`],
      ['path parameter', (p) => `${p};x=1`],
      ['dot segments from an open route', (p) => p.replace('/v1/', '/v1/health/../')],
      ['encoded dot segments', (p) => p.replace('/v1/', '/v1/health/%2e%2e/')],
      ['backslash', (p) => p.replace('/v1/', '/v1\\')],
      ['full address', (p) => `http://lfh.example.test${p}`],
    ];
    for (const route of closedRoutes()) {
      const path = concrete(route.path);
      const body = route.method === 'GET' ? undefined : '{}';
      for (const [name, change] of variants) {
        const answer = await send(off, route.method, change(path), JSON_HEADERS, body);
        assert.deepEqual(
          answer,
          await send(off, route.method, change(unknownTwin(path)), JSON_HEADERS, body),
          `${label(route)}, ${name}`,
        );
        assert.ok(answer.status === 404 || answer.status === 400, `${label(route)}, ${name}: ${answer.status}`);
      }
    }
    // Why the variants matter: the router takes some of them for the real route when accounts are on.
    assert.equal((await send(on, 'GET', '/API/V1/STAFF/THERAPISTS/', {})).status, 401);
    assert.equal((await send(off, 'GET', '/API/V1/STAFF/THERAPISTS/', {})).status, 404);
  });
});

describe('accounts off: no code, no email, no trace', () => {
  it('requests that send a code or write an account when accounts are on do neither when off', async () => {
    const parent: Account = await createAccount(owner, 'parent');
    const pending = syntheticEmail('pending');
    await owner.query(
      `INSERT INTO lfh.app_user (email, role, status, display_name, password_hash, password_changed_at)
       SELECT $1, 'parent', 'pending_verification', 'Synthetic Pending', password_hash, now() FROM lfh.app_user WHERE id = $2`,
      [pending, parent.id],
    );
    const unclaimed = await createUnclaimedStaff(owner);
    const signedIn = new Browser(on);
    await signedIn.signInFully(parent);
    const guardian = await owner.query<{ id: string }>(
      `INSERT INTO lfh.guardian (full_name, contact_email, created_by_user_id)
       SELECT 'Synthetic Guardian', 'accounts.off@example.invalid', id FROM lfh.app_user WHERE email = 'admin.1@example.invalid' RETURNING id`,
    );

    const newcomer = syntheticEmail('new');
    const requests: [path: string, body: Record<string, unknown>, cookie: string | null, onStatus: number][] = [
      ['/auth/sign-up', { inviteCode: await createInvite(owner, { contactEmail: newcomer }), email: newcomer }, null, 202],
      ['/auth/forgot-password', { email: parent.email }, null, 202],
      ['/auth/forgot-password', { email: unclaimed.email }, null, 202],
      ['/auth/verify-email/resend', { email: pending }, null, 202],
      ['/auth/sign-in', { email: parent.email, password: PASSWORD }, null, 200],
      ['/auth/email', { currentPassword: PASSWORD, newEmail: syntheticEmail('moved') }, signedIn.cookie, 202],
      ['/auth/invite', { inviteCode: await createInvite(owner, { contactEmail: parent.email }) }, signedIn.cookie, 200],
      ['/auth/recovery-codes', { currentPassword: PASSWORD }, admin.cookie, 200],
      [`/staff/guardians/${guardian.rows[0]!.id}/invite`, {}, admin.cookie, 201],
    ];
    off.mailer.clear();
    for (const [path, body, cookie, onStatus] of requests) {
      const headers = { ...JSON_HEADERS, 'Idempotency-Key': randomUUID(), ...(cookie ? { Cookie: `__Host-lfh_session=${cookie}` } : {}) };
      const ask = (server: TestServer): Promise<RawAnswer> =>
        send(server, 'POST', `/api/v1${path}`, { ...headers, 'X-Forwarded-For': nextIp() }, JSON.stringify(body));

      const start = await written();
      const closed = await ask(off);
      assert.equal(closed.status, 404, path);
      assert.deepEqual(await written(), start, `${path} wrote nothing`);

      // The same request, accounts on: it is valid and it does write, so the check above can fail.
      const open = await ask(on);
      assert.ok(open.status === onStatus, `${path} with accounts on: ${open.status} ${open.body}`);
      assert.notDeepEqual(await written(), start, `${path} writes with accounts on`);
    }
    assert.equal(off.mailer.sent.length, 0);
  });

  it('asking again and again never reaches a rate limit', async () => {
    const ip = nextIp();
    for (let i = 0; i < 25; i += 1) {
      const answer = await send(off, 'POST', '/api/v1/auth/forgot-password', { ...JSON_HEADERS, 'X-Forwarded-For': ip }, '{}');
      assert.equal(answer.status, 404, `request ${i + 1}`);
    }
  });
});

describe('accounts off: the Launch 1 routes still work', () => {
  it('health answers ok, also with an old session cookie', async () => {
    for (const headers of [{}, { Cookie: `__Host-lfh_session=${admin.cookie}` }] as Record<string, string>[]) {
      const answer = await send(off, 'GET', '/api/v1/health', headers);
      assert.equal(answer.status, 200);
      assert.equal(answer.body, '{"status":"ok"}');
      assert.equal(answer.headers['set-cookie'], undefined);
    }
  });

  it('the request form emails the clinic and the family, once per Idempotency-Key', async () => {
    off.mailer.clear();
    const key = randomUUID();
    for (let i = 0; i < 2; i += 1) {
      const res = await postRequest(off, validBody(), { key });
      assert.equal(res.status, 202);
      assert.deepEqual(await res.json(), { status: 'received' });
    }
    assert.deepEqual(off.mailer.sent.map((m) => m.to).sort(), [off.config.clinicInbox, SYNTHETIC.email].sort());
  });

  it('the request form keeps its own checks: validation, origin and the per-IP limit', async () => {
    const invalid = await postRequest(off, validBody({ email: 'not-an-email' }));
    assert.equal(invalid.status, 400);
    assert.equal(((await invalid.json()) as { code: string }).code, 'validation_failed');
    assert.equal((await postRequest(off, validBody(), { origin: 'https://elsewhere.example.test' })).status, 403);
    const ip = nextIp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await postRequest(off, validBody(), { ip })).status);
    }
    assert.deepEqual(statuses, [202, 202, 202, 202, 202, 429]);
  });
});
