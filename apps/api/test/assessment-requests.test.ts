import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  FEE_ROWS,
  nextIp,
  ORIGIN,
  PERSONAL_VALUES,
  postRequest,
  startServer,
  SYNTHETIC,
  type TestServer,
  validBody,
} from './helpers.js';

// API tests for POST /api/v1/assessment-requests, through real HTTP (CLAUDE.md Definition
// of Done). Rules: PRD FR-09–FR-11; SKILL.md §3.12, §8.16–8.18, §10.8, §11.2–11.6, §14.5,
// §14.12, §15.9.

async function problem(res: Response): Promise<{ code: string; errors?: { field: string; code: string }[] }> {
  assert.match(res.headers.get('content-type') ?? '', /^application\/problem\+json/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  return (await res.json()) as { code: string; errors?: { field: string; code: string }[] };
}

// ADR 0043 Decision 2 (SKILL.md §2.13): with a staging recipient list, the form's direct emails (§8.16) are sent
// only to listed addresses too. Memory transport, so nothing leaves the process either way.
describe('assessment request on staging with a recipient list', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({ APP_ENV: 'staging', STAGING_MAIL_ALLOWLIST: 'Clinic.Inbox@example.invalid' });
  });
  after(async () => server.close());
  beforeEach(() => server.mailer.clear());

  it('emails only the listed clinic inbox; the family confirmation to an unlisted address is not sent and not logged with its address', async () => {
    const logsFrom = server.logs.length;
    const res = await postRequest(server, validBody());
    assert.equal(res.status, 202, 'the clinic got the request, so the family sees it was sent');
    assert.deepEqual(
      server.mailer.sent.map((m) => m.to),
      [server.config.clinicInbox],
      'only the listed address (matched without regard to case) was handed to the transport',
    );
    const lines = server.logs.slice(logsFrom);
    assert.ok(lines.some((l) => l.includes('"event":"mail.not_sent"') && l.includes('"reason":"not_on_staging_list"')));
    assert.ok(lines.some((l) => l.includes('"event":"assessment_request.mail_failed"') && l.includes('"code":"not_on_staging_list"')));
    for (const line of lines) {
      assert.ok(!line.includes(SYNTHETIC.email), 'no address in the log');
    }
  });
});

describe('assessment request on staging with a recipient list that leaves out the clinic inbox', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({ APP_ENV: 'staging', STAGING_MAIL_ALLOWLIST: 'staging.tester@example.invalid' });
  });
  after(async () => server.close());
  beforeEach(() => server.mailer.clear());

  it('answers 503 send_failed, hands nothing to the mailer and logs no address', async () => {
    const logsFrom = server.logs.length;
    const res = await postRequest(server, validBody());
    assert.equal(res.status, 503);
    assert.equal((await problem(res)).code, 'send_failed');
    assert.equal(server.mailer.sent.length, 0, 'neither the clinic email nor the family confirmation reached the transport');
    const lines = server.logs.slice(logsFrom);
    assert.ok(lines.some((l) => l.includes('"event":"mail.not_sent"') && l.includes('"reason":"not_on_staging_list"')));
    assert.ok(
      lines.some((l) => l.includes('"event":"assessment_request.mail_failed"') && l.includes('"which":"clinic"') && l.includes('"code":"not_on_staging_list"')),
    );
    for (const line of lines) {
      for (const address of [SYNTHETIC.email, server.config.clinicInbox, 'staging.tester@example.invalid']) {
        assert.ok(!line.includes(address), 'no address in the log');
      }
    }
  });
});

describe('assessment request: happy path and emails', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer();
  });
  after(async () => server.close());
  beforeEach(() => server.mailer.clear());

  it('accepts a valid request with 202 and no-store', async () => {
    const res = await postRequest(server, validBody());
    assert.equal(res.status, 202);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { status: 'received' });
  });

  it('emails the clinic the full request, with Reply-To set to the family', async () => {
    await postRequest(server, validBody());
    const toClinic = server.mailer.sent.find((m) => m.to === server.config.clinicInbox);
    assert.ok(toClinic, 'clinic email was sent');
    assert.equal(toClinic.replyTo, SYNTHETIC.email);
    for (const value of [SYNTHETIC.name, SYNTHETIC.phoneNormalised, SYNTHETIC.email, SYNTHETIC.message]) {
      assert.ok(toClinic.text.includes(value), 'clinic email has every answer');
    }
    assert.ok(toClinic.text.includes('Speech Therapy'));
    assert.ok(toClinic.text.includes('3 to 5'));
    // The subject is generic: no personal data in the inbox list.
    for (const value of PERSONAL_VALUES) {
      assert.ok(!toClinic.subject.includes(value));
    }
  });

  it('sends the family a generic confirmation that repeats nothing they typed (§8.17)', async () => {
    await postRequest(server, validBody({ service: 'aac', age: '6-12' }));
    const toFamily = server.mailer.sent.find((m) => m.to === SYNTHETIC.email);
    assert.ok(toFamily, 'family confirmation was sent');
    assert.equal(toFamily.replyTo, server.config.clinicInbox);
    assert.equal(toFamily.subject, 'We received your request - Love Faith Hope');
    const everything = `${toFamily.subject}\n${toFamily.text}\n${toFamily.html}`;
    for (const value of [SYNTHETIC.name, SYNTHETIC.phone, SYNTHETIC.phoneNormalised, SYNTHETIC.message]) {
      assert.ok(!everything.includes(value), 'no typed value in the confirmation');
    }
    for (const typedChoice of ['AAC Intervention', '6 to 12', 'Online (Zoom)', 'My child']) {
      assert.ok(!everything.includes(typedChoice), `confirmation does not repeat "${typedChoice}"`);
    }
  });

  it('says the clinic will reply with fees while the fee setting is empty (§14.5, §16.64)', async () => {
    await postRequest(server, validBody());
    const toFamily = server.mailer.sent.find((m) => m.to === SYNTHETIC.email)!;
    assert.ok(toFamily.text.includes("We'll reply with our fees."));
    assert.doesNotMatch(
      `${toFamily.text}\n${toFamily.html}`,
      /PHP|₱|The same list goes to every family/u,
      'no fee list in the email',
    );
  });

  it('escapes HTML in answers in the clinic email', async () => {
    await postRequest(server, validBody({ name: 'Sample <b>Bold</b> & Co' }));
    const toClinic = server.mailer.sent.find((m) => m.to === server.config.clinicInbox)!;
    assert.ok(toClinic.html.includes('Sample &lt;b&gt;Bold&lt;/b&gt; &amp; Co'));
    assert.ok(!toClinic.html.includes('<b>Bold</b>'));
  });

  it('accepts adult requests with adult age ranges and no message', async () => {
    const body = validBody({ who: 'self', age: '60-plus', service: 'aac', mode: 'either' });
    delete body.message;
    const res = await postRequest(server, body);
    assert.equal(res.status, 202);
  });
});

describe('assessment request: fee list from the server setting (ADR 0013)', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({ FEE_LIST_JSON: JSON.stringify(FEE_ROWS) });
  });
  after(async () => server.close());
  beforeEach(() => server.mailer.clear());

  it('includes every fee row, the same list whatever service was chosen', async () => {
    const bodies: string[] = [];
    for (const [service, mode] of [
      ['speech', 'online'],
      ['coaching', 'f2f'],
      ['aac', 'either'],
    ] as const) {
      server.mailer.clear();
      const res = await postRequest(server, validBody({ service, mode }));
      assert.equal(res.status, 202);
      const toFamily = server.mailer.sent.find((m) => m.to === SYNTHETIC.email)!;
      for (const row of FEE_ROWS) {
        assert.ok(toFamily.text.includes(`${row.label}: ${row.amount}`));
      }
      bodies.push(toFamily.text);
    }
    assert.equal(new Set(bodies).size, 1, 'identical confirmation for every service');
  });

  it('never writes a fee amount to the logs', async () => {
    await postRequest(server, validBody());
    const logText = server.logs.join('\n');
    for (const row of FEE_ROWS) {
      assert.ok(!logText.includes(row.amount));
    }
  });
});

describe('assessment request: validation (FR-09, §11.6, §14.12)', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer();
  });
  after(async () => server.close());
  beforeEach(() => server.mailer.clear());

  const cases: Array<[string, Record<string, unknown>, string]> = [
    ['consent missing', { consent: undefined }, 'consent'],
    ['consent false', { consent: false }, 'consent'],
    ['consent as a string', { consent: 'true' }, 'consent'],
    ['who not on the list', { who: 'friend' }, 'who'],
    ['unknown service', { service: 'massage' }, 'service'],
    ['unknown mode', { mode: 'phone' }, 'mode'],
    ['empty name', { name: '   ' }, 'name'],
    ['name too long', { name: 'x'.repeat(101) }, 'name'],
    ['name with a line break', { name: 'Sample\r\nBcc: x@example.com' }, 'name'],
    ['landline number', { phone: '02 8123 4567' }, 'phone'],
    ['short mobile number', { phone: '0917 123' }, 'phone'],
    ['email without a domain', { email: 'parent.sample@' }, 'email'],
    ['message over 300 characters', { message: 'x'.repeat(301) }, 'message'],
  ];
  for (const [label, override, field] of cases) {
    it(`refuses ${label}`, async () => {
      const res = await postRequest(server, validBody(override));
      assert.equal(res.status, 400);
      const body = await problem(res);
      assert.equal(body.code, 'validation_failed');
      assert.ok(body.errors?.some((e) => e.field === field), `error names ${field}`);
      assert.equal(server.mailer.sent.length, 0, 'nothing sent');
    });
  }

  it('refuses an adult age for a child, and a child age for an adult', async () => {
    let res = await postRequest(server, validBody({ who: 'child', age: '18-59' }));
    assert.equal(res.status, 400);
    assert.ok((await problem(res)).errors?.some((e) => e.field === 'age'));
    res = await postRequest(server, validBody({ who: 'adult', age: '3-5' }));
    assert.equal(res.status, 400);
    assert.ok((await problem(res)).errors?.some((e) => e.field === 'age'));
  });

  // Removed group services (SKILL.md §5.30, ADR 0019): a request naming one is refused like
  // any unknown service, and nothing is sent.
  for (const removed of ['dyad', 'playgroup']) {
    it(`refuses the removed service "${removed}" (§5.30)`, async () => {
      const res = await postRequest(server, validBody({ service: removed, age: '6-12', mode: 'f2f' }));
      assert.equal(res.status, 400);
      const body = await problem(res);
      assert.equal(body.code, 'validation_failed');
      assert.deepEqual(body.errors?.map((e) => e.field), ['service']);
      assert.equal(server.mailer.sent.length, 0, 'nothing sent');
    });
  }

  it('accepts every remaining service online, with no face-to-face-only rule left', async () => {
    for (const service of ['unsure', 'coaching', 'speech', 'aac']) {
      server.mailer.clear();
      const res = await postRequest(server, validBody({ service, mode: 'online' }));
      assert.equal(res.status, 202, service);
    }
  });

  it('refuses fields the form does not have, such as a diagnosis (§14.12)', async () => {
    const res = await postRequest(server, validBody({ diagnosis: 'anything' }));
    assert.equal(res.status, 400);
    assert.equal((await problem(res)).code, 'validation_failed');
    assert.equal(server.mailer.sent.length, 0);
  });

  it('never echoes a submitted value in an error', async () => {
    const res = await postRequest(server, validBody({ email: 'synthetic-echo-check@', consent: false }));
    const text = await res.text();
    assert.ok(!text.includes('synthetic-echo-check'));
    assert.ok(!text.includes(SYNTHETIC.name));
  });

  it('answers malformed JSON with invalid_json and no echo', async () => {
    const res = await postRequest(server, null, { rawBody: '{"name":"synthetic-raw-echo",' });
    assert.equal(res.status, 400);
    const text = await res.text();
    assert.ok(text.includes('"code":"invalid_json"'));
    assert.ok(!text.includes('synthetic-raw-echo'));
  });

  it('refuses a body over the size limit', async () => {
    const res = await postRequest(server, null, {
      rawBody: JSON.stringify(validBody({ message: 'x'.repeat(20_000) })),
    });
    assert.equal(res.status, 413);
    assert.equal((await problem(res)).code, 'payload_too_large');
  });
});

describe('assessment request: origin and content type (§3.12)', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer();
  });
  after(async () => server.close());

  it('refuses a request with no Origin', async () => {
    const res = await postRequest(server, validBody(), { origin: null });
    assert.equal(res.status, 403);
    assert.equal((await problem(res)).code, 'origin_not_allowed');
  });

  it('refuses a request from another origin', async () => {
    const res = await postRequest(server, validBody(), { origin: 'https://evil.example' });
    assert.equal(res.status, 403);
  });

  it('refuses a body that is not application/json', async () => {
    const res = await postRequest(server, validBody(), { contentType: 'text/plain' });
    assert.equal(res.status, 415);
    assert.equal((await problem(res)).code, 'unsupported_media_type');
    const form = await postRequest(server, null, {
      contentType: 'application/x-www-form-urlencoded',
      rawBody: 'name=x',
    });
    assert.equal(form.status, 415);
  });

  it('accepts the configured origin', async () => {
    const res = await postRequest(server, validBody(), { origin: ORIGIN });
    assert.equal(res.status, 202);
  });
});

describe('assessment request: spam protection (§8.18)', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer();
  });
  after(async () => server.close());
  beforeEach(() => server.mailer.clear());

  it('honeypot filled: same 202 answer, nothing sent', async () => {
    const res = await postRequest(server, validBody({ website: 'https://spam.example' }));
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), { status: 'received' });
    assert.equal(server.mailer.sent.length, 0);
  });

  it('allows 5 submissions per hour from one IP and refuses the 6th with 429 and Retry-After', async () => {
    const ip = nextIp();
    for (let i = 0; i < 5; i += 1) {
      const res = await postRequest(server, validBody(), { ip });
      assert.equal(res.status, 202, `submission ${i + 1} accepted`);
    }
    const sixth = await postRequest(server, validBody(), { ip });
    assert.equal(sixth.status, 429);
    assert.equal((await problem(sixth)).code, 'rate_limited');
    const retryAfter = Number(sixth.headers.get('retry-after'));
    assert.ok(retryAfter > 0 && retryAfter <= 3600);
    assert.equal(server.mailer.sent.length, 10, 'five requests, two emails each, none for the 6th');
  });

  it('counts invalid submissions too, so floods of bad requests are limited', async () => {
    const ip = nextIp();
    for (let i = 0; i < 5; i += 1) {
      const res = await postRequest(server, validBody({ consent: false }), { ip });
      assert.equal(res.status, 400);
    }
    const res = await postRequest(server, validBody(), { ip });
    assert.equal(res.status, 429);
  });

  it('limits each IP on its own', async () => {
    const ipA = nextIp();
    for (let i = 0; i < 5; i += 1) {
      await postRequest(server, validBody(), { ip: ipA });
    }
    assert.equal((await postRequest(server, validBody(), { ip: ipA })).status, 429);
    assert.equal((await postRequest(server, validBody(), { ip: nextIp() })).status, 202);
  });
});

describe('assessment request: retries send one email (§15.9)', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer();
  });
  after(async () => server.close());
  beforeEach(() => server.mailer.clear());

  it('requires an Idempotency-Key with a UUID', async () => {
    let res = await postRequest(server, validBody(), { key: null });
    assert.equal(res.status, 400);
    assert.equal((await problem(res)).code, 'idempotency_key_required');
    res = await postRequest(server, validBody(), { key: 'not-a-uuid' });
    assert.equal(res.status, 400);
    assert.equal(server.mailer.sent.length, 0);
  });

  it('a retry with the same key and body gets 202 and sends nothing more', async () => {
    const key = randomUUID();
    const first = await postRequest(server, validBody(), { key });
    const second = await postRequest(server, validBody(), { key });
    assert.equal(first.status, 202);
    assert.equal(second.status, 202);
    assert.equal(server.mailer.sent.length, 2, 'one clinic email and one confirmation');
  });

  it('two requests with the same key at the same moment send once', async () => {
    const key = randomUUID();
    const results = await Promise.all([
      postRequest(server, validBody(), { key }),
      postRequest(server, validBody(), { key }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    assert.ok(
      JSON.stringify(statuses) === '[202,202]' || JSON.stringify(statuses) === '[202,409]',
      `got ${statuses.join(',')}`,
    );
    assert.equal(server.mailer.sent.length, 2);
  });

  it('the same key with a different body is refused with 422', async () => {
    const key = randomUUID();
    await postRequest(server, validBody(), { key });
    const res = await postRequest(server, validBody({ service: 'aac', mode: 'either' }), { key });
    assert.equal(res.status, 422);
    assert.equal((await problem(res)).code, 'idempotency_key_reused');
    assert.equal(server.mailer.sent.length, 2);
  });

  it('keeps only the key and a keyed hash, never the request (§8.16)', async () => {
    await postRequest(server, validBody());
    const { IDEMPOTENCY_STORE } = await import('../src/assessment-requests/assessment-requests.service.js');
    const idem = server.app.get(IDEMPOTENCY_STORE) as {
      snapshot(): ReadonlyArray<readonly [string, object]>;
    };
    const held = JSON.stringify(idem.snapshot());
    for (const value of PERSONAL_VALUES) {
      assert.ok(!held.includes(value), 'no personal value held in memory');
    }
  });
});

describe('assessment request: send failures (§8.17) and logs (§10.8)', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({ FEE_LIST_JSON: JSON.stringify(FEE_ROWS) });
  });
  after(async () => server.close());
  beforeEach(() => {
    server.mailer.clear();
    server.logs.length = 0;
  });

  it('clinic email fails: 503 send_failed, and "Try sending again" with the same key works', async () => {
    const key = randomUUID();
    server.mailer.failNext = 1;
    const res = await postRequest(server, validBody(), { key });
    assert.equal(res.status, 503);
    assert.equal((await problem(res)).code, 'send_failed');
    assert.equal(server.mailer.sent.length, 0);
    const retry = await postRequest(server, validBody(), { key });
    assert.equal(retry.status, 202);
    assert.equal(server.mailer.sent.length, 2);
  });

  it('confirmation fails after the clinic got the request: still 202', async () => {
    server.mailer.failWhen = (mail) => mail.to === SYNTHETIC.email;
    const res = await postRequest(server, validBody());
    assert.equal(res.status, 202);
    assert.equal(server.mailer.sent.length, 1);
    assert.equal(server.mailer.sent[0]?.to, server.config.clinicInbox);
  });

  it('no name, email, phone, message, IP, fee amount or body in any log line', async () => {
    const ip = '203.0.113.77';
    await postRequest(server, validBody(), { ip });
    await postRequest(server, validBody({ consent: false }), { ip });
    await postRequest(server, null, { rawBody: `{"name":"${SYNTHETIC.name}"`, ip });
    server.mailer.failNext = 1; // the simulated error message contains the recipient address
    await postRequest(server, validBody(), { ip });
    server.mailer.failWhen = (mail) => mail.to === SYNTHETIC.email;
    await postRequest(server, validBody(), { ip });

    assert.ok(server.logs.length > 0, 'something was logged');
    const logText = server.logs.join('\n');
    for (const value of [...PERSONAL_VALUES, ip, ...FEE_ROWS.map((r) => r.amount)]) {
      assert.ok(!logText.includes(value), `log does not contain a personal value or amount`);
    }
    assert.ok(!logText.includes('@example.'), 'no email address of any kind');
    for (const line of server.logs) {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      assert.equal(typeof parsed.event, 'string', 'structured JSON with an event name');
    }
    assert.ok(server.logs.some((l) => l.includes('"event":"assessment_request.mail_failed"')));
  });
});

describe('assessment request: nothing is stored (§8.16, FR-11)', () => {
  // Launch 2 adds the pg driver for accounts (build plan Increment 1). The request form still stores nothing
  // (§8.16): its module may not reach a database at all, and there is still no ORM or other driver (§15.2).
  it('the API has pg as its only database driver, and no ORM', async () => {
    const { readFile } = await import('node:fs/promises');
    const pkg = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const deps = Object.keys(pkg.dependencies);
    for (const banned of ['postgres', 'mysql2', 'sqlite3', 'better-sqlite3', 'redis', 'ioredis', 'typeorm', 'prisma', '@prisma/client', 'knex', 'sequelize', 'drizzle-orm', 'mikro-orm']) {
      assert.ok(!deps.includes(banned), `${banned} is not a dependency`);
    }
  });

  it('no source file writes to disk, and the request form never opens a database', async () => {
    const { readdir, readFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const root = new URL('../../src/', import.meta.url);
    const files: string[] = [];
    async function walk(dir: string): Promise<void> {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(p);
        } else if (p.endsWith('.ts')) {
          files.push(p);
        }
      }
    }
    await walk(fileURLToPath(root));
    assert.ok(files.length > 5);
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      assert.doesNotMatch(text, /\b(writeFile|appendFile|createWriteStream|fs\/promises|node:fs)\b/, file);
      const formCode = /[\\/](assessment-requests|mail)[\\/]/.test(file);
      if (formCode) {
        assert.doesNotMatch(text, /from 'pg'|require\('pg'\)|db\/|auth-db|AppDb|AuthDb/, file);
      } else if (!/[\\/](db|auth)[\\/]/.test(file)) {
        // Only the two pool modules open connections (SKILL.md §4.9, §15.5).
        assert.doesNotMatch(text, /from 'pg'|require\('pg'\)/, file);
      }
    }
  });
});
