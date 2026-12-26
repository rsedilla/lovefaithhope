import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import type pg from 'pg';
import { CONTROLLERS } from '../src/app.js';
import { routeRules } from '../src/common/access.js';
import { isPhone, storedPhone } from '../src/families/families.dto.js';
import { type Account, type Answer, Browser, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, giveConsent, makeFamily, makeTherapist, makeType, send } from './booking-kit.js';
import { type TestServer, ownerPool, startServer } from './helpers.js';
import { makeSeats, png } from './payments-kit.js';
import { type CalendarStaff, at, manilaDate, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases adding a family touches (ADR 0054; SKILL.md §3.17, §3.22, §5.34),
// through HTTP: 1, 5, 8, 10, 11, 12, 14 and 16, plus the matches, the corrections and two saves at the same moment. The
// rules the database holds are tested against it directly in db/tests/40_add_family.sql and 41_add_family_concurrent.sh.
// Synthetic only (§1.3).

let server: TestServer;
let owner: pg.Pool;
let boss: CalendarStaff;
let office: Browser;
let coordinator: Browser;
let coordinatorAccount: Account;
let therapist: Browser;
let therapistStaff: CalendarStaff;
let plain: MadeType;
let paid: MadeType;

const codeOf = (r: Answer): string => `${r.status} ${r.status < 300 ? 'ok' : String(r.body?.code)}`;
const errorsOf = (r: Answer): unknown => r.body?.errors;
const tag = (): string => randomUUID().slice(0, 8);
/** A made-up Philippine mobile number, as it is stored. */
const phone = (): string => `+639${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
const put = (b: Browser, path: string, body: unknown, key: string | null = randomUUID()): Promise<Answer> =>
  b.request('PUT', path, body, key === null ? {} : { 'Idempotency-Key': key });

interface NewFamily {
  contactName: string;
  email: string;
  phone: string;
  givenName: string;
  familyName: string;
  dateOfBirth: string;
  relationship: string;
}
const newFamily = (over: Partial<NewFamily> = {}): NewFamily => {
  const t = tag();
  return {
    contactName: `Wilhelmina Contact${t}`,
    email: `w.${t}@example.test`,
    phone: phone(),
    givenName: `Ottoline${t}`,
    familyName: `Brakspear${t}`,
    dateOfBirth: '2019-04-05',
    relationship: 'mother',
    ...over,
  };
};
/** Saves it and returns the two IDs. */
async function added(body: unknown, b: Browser = office): Promise<{ guardianId: string; clientId: string }> {
  const r = await send(b, '/staff/families', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((r.body as Json).matches, null);
  return (r.body as Json).saved;
}
const counts = async (): Promise<unknown> =>
  (
    await owner.query(
      'SELECT (SELECT count(*) FROM lfh.guardian) AS g, (SELECT count(*) FROM lfh.client) AS c, (SELECT count(*) FROM lfh.guardian_client_link) AS l, (SELECT count(*) FROM lfh.notification) AS n, (SELECT count(*) FROM lfh.link_invite) AS i',
    )
  ).rows[0];
const profile = async (clientId: string, b: Browser = office): Promise<Json> => {
  const r = await b.get(`/staff/clients/${clientId}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body as Json;
};
const contact = async (guardianId: string): Promise<Json> => (await office.get(`/staff/guardians/${guardianId}/contact`)).body as Json;

before(async () => {
  server = await startServer();
  owner = ownerPool();
  plain = await makeType(owner, { maxAgeMonths: 120 });
  paid = await makeType(owner, { maxAgeMonths: 120, pay: true });
  boss = await makeTherapist(owner, 'admin', [plain, paid]);
  office = await signedIn(server, boss);
  coordinatorAccount = await createAccount(owner, 'coordinator', { recoveryCodes: 4 });
  coordinator = await signedIn(server, coordinatorAccount);
  therapistStaff = await makeTherapist(owner, 'therapist', [plain, paid]);
  therapist = await signedIn(server, therapistStaff);
});
after(async () => {
  await owner.end();
  await server.close();
});

describe('a phone number as typed (design/add-family/spec.md §2)', () => {
  it('is stored in one form, and anything else is refused', () => {
    for (const [typed, stored] of [
      ['0917 123 4567', '+639171234567'],
      ['(0917) 123-4567', '+639171234567'],
      ['639171234567', '+639171234567'],
      ['+63 917 123 4567', '+639171234567'],
      ['02 8123 4567', '+63281234567'],
      ['+1 555.010.0777', '+15550100777'],
    ] as const) {
      assert.equal(storedPhone(typed), stored, typed);
      assert.equal(isPhone(stored), true, stored);
    }
    assert.equal(storedPhone('  '), null);
    for (const bad of ['9171234567', '0917 123 456', '+63917123456', '+6391712345678', 'call me', '+0 12345678', '+1234567']) {
      assert.equal(isPhone(storedPhone(bad)), false, bad);
    }
  });
});

describe('adding a family (ADR 0054)', () => {
  it('saves the contact, the client and the link, and says nothing to anyone; booking and the client page find them', async () => {
    const before = (await counts()) as Json;
    const f = newFamily();
    const saved = await added({ ...f, email: ` ${f.email.toUpperCase()} `, phone: f.phone.replace('+63', '0') });
    const now = (await counts()) as Json;
    assert.deepEqual([Number(now.g), Number(now.c), Number(now.l)], [Number(before.g) + 1, Number(before.c) + 1, Number(before.l) + 1]);
    assert.deepEqual([now.n, now.i], [before.n, before.i], 'no email and no invite');
    const c = await contact(saved.guardianId);
    assert.deepEqual([c.name, c.email, c.phone, c.hasAccount], [f.contactName, f.email, f.phone, false]);
    const me = await profile(saved.clientId);
    assert.deepEqual([me.onFile.givenName, me.onFile.familyName, me.onFile.nickname, me.dateOfBirth], [f.givenName, f.familyName, null, f.dateOfBirth]);
    assert.deepEqual(me.family.map((p: Json) => [p.guardianId, p.relationship, p.hasAccount, p.hasEmail]), [[saved.guardianId, 'mother', false, true]]);
    const found = (await office.post('/staff/booking/families/search', { q: f.contactName.toUpperCase() })).body as Json;
    assert.deepEqual(found.families.map((x: Json) => [x.guardianId, x.hasAccount, x.hasEmail]), [[saved.guardianId, false, true]]);
    const byChild = (await office.post('/staff/booking/families/search', { q: f.givenName })).body as Json;
    assert.deepEqual(byChild.families, found.families, 'found by the client’s name too');
    const old = await office.get('/staff/booking/families');
    assert.equal(old.status, 404, 'no search with the name in the address');
    const link = await owner.query('SELECT status::text, requested_by_user_id, confirmed_by_user_id, identity_checked_at FROM lfh.guardian_client_link WHERE client_id = $1', [saved.clientId]);
    assert.deepEqual(link.rows, [{ status: 'confirmed', requested_by_user_id: boss.id, confirmed_by_user_id: boss.id, identity_checked_at: null }], 'case 8: the office user, whatever is sent');
  });

  it('a phone or an email alone is enough; the answers say who has no email', async () => {
    const byPhone = await added({ ...newFamily(), email: undefined });
    await added({ ...newFamily(), phone: '' });
    const me = await profile(byPhone.clientId);
    assert.equal(me.family[0].hasEmail, false);
    const found = (await office.post('/staff/booking/families/search', { clientId: byPhone.clientId })).body as Json;
    assert.equal(found.families[0].hasEmail, false);
    const services = (await office.get(`/staff/therapists/me/clients/${byPhone.clientId}/services?guardianId=${byPhone.guardianId}`)).body as Json;
    assert.equal(services.family.hasEmail, false);
  });

  it('refuses what is missing or wrong, each named, and saves nothing', async () => {
    const before = await counts();
    const f = newFamily();
    const tries: [Json, unknown][] = [
      [{}, [{ field: 'relationship', code: 'isIn' }]],
      [{ relationship: 'mother' }, [
        { field: 'contactName', code: 'required' }, { field: 'email', code: 'emailOrPhone' },
        { field: 'givenName', code: 'required' }, { field: 'familyName', code: 'required' }, { field: 'dateOfBirth', code: 'required' },
      ]],
      [{ ...f, email: null, phone: null }, [{ field: 'email', code: 'emailOrPhone' }]],
      [{ ...f, phone: '0917 123 456' }, [{ field: 'phone', code: 'phone' }]],
      [{ ...f, email: 'not an email' }, [{ field: 'email', code: 'isEmail' }]],
      [{ ...f, dateOfBirth: manilaDate(1) }, [{ field: 'dateOfBirth', code: 'notAfterToday' }]],
      [{ ...f, dateOfBirth: '2021-02-30' }, [{ field: 'dateOfBirth', code: 'realDate' }]],
      [{ ...f, givenName: 'x'.repeat(81) }, [{ field: 'givenName', code: 'maxLength' }]],
      [{ ...f, contactName: 'x'.repeat(161) }, [{ field: 'contactName', code: 'maxLength' }]],
      [{ ...f, relationship: 'self' }, [{ field: 'contactName', code: 'sameAsClient' }]],
      [{ ...f, relationship: 'self', contactName: undefined }, [{ field: 'relationship', code: 'adultOnly' }]],
      [{ ...f, guardianId: NIL }, [{ field: 'guardianId', code: 'onRecordOrNew' }]],
      [{ ...f, clientId: NIL }, [{ field: 'clientId', code: 'onRecordOrNew' }]],
    ];
    for (const [body, errors] of tries) {
      const r = await send(office, '/staff/families', body);
      assert.deepEqual([codeOf(r), errorsOf(r)], ['400 validation_failed', errors], JSON.stringify(body));
    }
    // Case 8 and §11.6: no field for who saved, an account, a role, a status, a nickname or a note.
    for (const extra of ['userId', 'createdByUserId', 'requestedByUserId', 'status', 'role', 'nickname', 'note', 'address']) {
      assert.equal((await send(office, '/staff/families', { ...f, [extra]: boss.id })).status, 400, extra);
    }
    assert.equal(codeOf(await send(office, '/staff/families', f, null)), '400 idempotency_key_required');
    assert.deepEqual(await counts(), before);
  });

  it('an adult is their own contact, with the client’s name; correcting the client’s name renames the contact too (ADR 0055 Decision 13)', async () => {
    const f = newFamily({ relationship: 'self', dateOfBirth: '1990-02-03' });
    const saved = await added({ ...f, contactName: undefined });
    assert.equal((await contact(saved.guardianId)).name, `${f.givenName} ${f.familyName}`);
    const me = await profile(saved.clientId);
    assert.equal(me.family[0].relationship, 'self');
    const r = await put(office, `/staff/clients/${saved.clientId}/details`, { givenName: 'Renamed', familyName: f.familyName, dateOfBirth: f.dateOfBirth, version: me.onFile.version });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await contact(saved.guardianId)).name, `Renamed ${f.familyName}`, 'the same-name rule keeps holding');
  });

  it('an adult is their own contact on a record only with the same name; anyone else is refused and nothing changes (§5.34)', async () => {
    const held = newFamily();
    const first = await added(held);
    const account = await makeFamily(owner);
    const adult = newFamily({ dateOfBirth: '1990-02-03' });
    const client = await added({ ...adult, relationship: 'other_relative' });
    const person = { givenName: 'Own', familyName: adult.familyName, dateOfBirth: '1990-02-04' };
    const theirs = async (): Promise<unknown> =>
      (
        await owner.query(
          `SELECT g.id, g.user_id, g.full_name, g.contact_email, g.mobile_phone, g.updated_at, l.id AS link, l.client_id, l.relationship, l.status
           FROM lfh.guardian g LEFT JOIN lfh.guardian_client_link l ON l.guardian_id = g.id WHERE g.id = ANY ($1::uuid[]) ORDER BY g.id, l.id`,
          [[first.guardianId, account.guardianId]],
        )
      ).rows;
    const before = [await counts(), await theirs()];
    for (const guardianId of [first.guardianId, account.guardianId]) {
      for (const who of [person, { clientId: client.clientId }]) {
        for (const identityChecked of [false, true]) {
          const r = await send(office, '/staff/families', { guardianId, relationship: 'self', identityChecked, ...who });
          assert.deepEqual([codeOf(r), errorsOf(r)], ['400 validation_failed', [{ field: 'relationship', code: 'notSamePerson' }]]);
          assert.ok(!JSON.stringify(r.body).includes(held.contactName), 'the answer names nobody');
        }
      }
    }
    assert.deepEqual([await counts(), await theirs()], before);
    // The same name, whatever the capitals: the same person.
    const [given, ...rest] = (held.contactName as string).split(' ');
    const own = await added({ guardianId: first.guardianId, relationship: 'self', givenName: given!.toUpperCase(), familyName: rest.join(' '), dateOfBirth: '1990-02-04' });
    assert.equal(own.guardianId, first.guardianId);
    assert.equal((await profile(own.clientId)).family[0].relationship, 'self');
  });

  it('another child for a contact on record, another parent for a client on record, and a pair linked already', async () => {
    const f = newFamily();
    const first = await added(f);
    const kid = newFamily();
    const second = await added({ guardianId: first.guardianId, relationship: 'mother', givenName: kid.givenName, familyName: kid.familyName, dateOfBirth: kid.dateOfBirth });
    assert.equal(second.guardianId, first.guardianId);
    const dad = newFamily();
    const third = await added({ clientId: first.clientId, relationship: 'father', contactName: dad.contactName, phone: dad.phone });
    assert.equal(third.clientId, first.clientId);
    assert.deepEqual((await profile(first.clientId)).family.map((p: Json) => p.guardianId).sort(), [first.guardianId, third.guardianId].sort());
    assert.equal(codeOf(await send(office, '/staff/families', { clientId: first.clientId, guardianId: first.guardianId, relationship: 'mother' })), '409 already_linked');
    for (const body of [
      { guardianId: NIL, relationship: 'mother', givenName: 'A', familyName: 'B', dateOfBirth: '2020-01-01' },
      { clientId: NIL, relationship: 'mother', contactName: 'C', phone: phone() },
    ]) {
      assert.equal(codeOf(await send(office, '/staff/families', body)), '404 not_found');
    }
  });
});

describe('likely matches (Decisions 2 and 3)', () => {
  it('shows each kind with whether the email or phone is the same, an account and a link; never the email or phone; logs each', async () => {
    const f = newFamily();
    const saved = await added(f);
    const withAccount = await makeFamily(owner);
    const body = { givenName: f.givenName.toUpperCase(), familyName: ` ${f.familyName}`, dateOfBirth: f.dateOfBirth, phone: f.phone, email: withAccount.parent!.email };
    const r = await coordinator.post('/staff/families/matches', body);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const m = r.body as Json;
    assert.deepEqual(m.clients, [
      {
        id: saved.clientId, givenName: f.givenName, familyName: f.familyName, dateOfBirth: f.dateOfBirth, status: 'active', alreadyLinked: true,
        people: [{ guardianId: saved.guardianId, name: f.contactName, relationship: 'mother', hasAccount: false }],
      },
    ]);
    const mine = m.contacts.find((c: Json) => c.id === saved.guardianId);
    assert.deepEqual([mine.name, mine.hasAccount, mine.sameEmail, mine.samePhone, mine.alreadyLinked, mine.clients.length], [f.contactName, false, false, true, true, 1]);
    const account = m.contacts.find((c: Json) => c.id === withAccount.guardianId);
    assert.deepEqual([account.hasAccount, account.sameEmail, account.samePhone, account.alreadyLinked], [true, true, false, false]);
    assert.deepEqual(m.requests, []);
    for (const secret of [f.email, f.phone, withAccount.parent!.email, '+1555']) {
      assert.ok(!JSON.stringify(m).includes(secret), secret);
    }
    const log = await owner.query(
      "SELECT resource, client_id, guardian_id FROM audit.access_log WHERE actor_user_id = $1 AND outcome = 'allowed' AND (client_id = $2 OR guardian_id = ANY ($3::uuid[]))",
      [coordinatorAccount.id, saved.clientId, [saved.guardianId, withAccount.guardianId]],
    );
    assert.deepEqual(log.rows.map((x: Json) => x.resource).sort(), ['client', 'guardian_contact', 'guardian_contact'], '§10.5: one row per match shown');
    assert.deepEqual((await office.post('/staff/families/matches', { phone: phone() })).body, { clients: [], contacts: [], requests: [] });
    assert.deepEqual(errorsOf(await office.post('/staff/families/matches', {})), [{ field: 'email', code: 'nothingToCompare' }]);
    assert.deepEqual(errorsOf(await office.post('/staff/families/matches', { givenName: 'A' })), [{ field: 'familyName', code: 'required' }, { field: 'dateOfBirth', code: 'required' }]);
  });

  it('an unseen match stops the save and comes back; the same key then saves it, once each match is judged', async () => {
    const f = newFamily();
    const first = await added(f);
    const before = await counts();
    const key = randomUUID();
    const twin = { ...newFamily(), givenName: f.givenName, familyName: f.familyName, email: f.email };
    const stopped = await send(office, '/staff/families', twin, key);
    assert.equal(stopped.status, 200, JSON.stringify(stopped.body));
    const m = (stopped.body as Json).matches as Json;
    assert.equal((stopped.body as Json).saved, null);
    assert.deepEqual([m.clients.map((x: Json) => x.id), m.contacts.map((x: Json) => x.id)], [[first.clientId], [first.guardianId]]);
    const half = await send(office, '/staff/families', { ...twin, differentFrom: [first.clientId] }, key);
    assert.equal(half.status, 200);
    assert.equal((half.body as Json).matches.clients.length, 1, 'a match already judged is still told');
    assert.deepEqual(await counts(), before, 'nothing was saved');
    const done = await send(office, '/staff/families', { ...twin, differentFrom: [first.clientId, first.guardianId] }, key);
    assert.equal(done.status, 201, JSON.stringify(done.body));
    assert.notEqual((done.body as Json).saved.clientId, first.clientId);
    assert.equal((await send(office, '/staff/families', { ...twin, differentFrom: ['x'] })).status, 400);
  });

  it('a waiting child request is a match, with the parent’s name', async () => {
    const parent = await makeFamily(owner);
    const b = await signedIn(server, parent.parent!);
    const t = tag();
    const asked = await send(b, '/portal/children', { givenName: 'Wait', familyName: `Ing${t}`, dateOfBirth: '2021-05-03', relationship: 'mother' });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    const r = await send(office, '/staff/families', newFamily({ givenName: 'Wait', familyName: `Ing${t}`, dateOfBirth: '2021-05-03' }));
    const q = (r.body as Json).matches.requests as Json[];
    assert.deepEqual(q.map((x) => [x.givenName, x.familyName, x.parentName, x.relationship, x.hasAccount, typeof x.sentAt]), [
      ['Wait', `Ing${t}`, parent.guardianName, 'mother', true, 'string'],
    ]);
    assert.deepEqual((r.body as Json).matches.clients, [], 'not a client yet');
  });
});

describe('a parent with an account (§3.22, Decision 4)', () => {
  it('a new child needs the identity check, which is kept; a child on record needs the parent’s own request', async () => {
    const p = await makeFamily(owner);
    const b = await signedIn(server, p.parent!);
    const kid = newFamily();
    const body = { guardianId: p.guardianId, relationship: 'mother', givenName: kid.givenName, familyName: kid.familyName, dateOfBirth: kid.dateOfBirth };
    const before = await counts();
    assert.equal(codeOf(await send(office, '/staff/families', body)), '409 check_required');
    assert.equal(codeOf(await send(office, '/staff/families', { ...body, identityChecked: false })), '409 check_required');
    assert.equal((await send(office, '/staff/families', { ...body, identityChecked: 'true' })).status, 400);
    const held = await added(newFamily());
    assert.equal(
      codeOf(await send(office, '/staff/families', { guardianId: p.guardianId, clientId: held.clientId, relationship: 'mother', identityChecked: true })),
      '409 request_needed',
    );
    assert.deepEqual([(await counts() as Json).n, (await counts() as Json).i], [(before as Json).n, (before as Json).i]);
    const saved = await added({ ...body, identityChecked: true }, coordinator);
    const link = await owner.query('SELECT identity_checked_by_user_id AS who, identity_checked_at IS NOT NULL AS at FROM lfh.guardian_client_link WHERE client_id = $1', [saved.clientId]);
    assert.deepEqual(link.rows, [{ who: coordinatorAccount.id, at: true }]);
    const seen = ((await b.get('/portal/children')).body as Json).children.map((c: Json) => c.clientId);
    assert.ok(seen.includes(saved.clientId), 'the parent sees the child');
    assert.ok(!seen.includes(held.clientId));
  });

  it('the contact read gives the number on file, never the account’s email (the check uses it)', async () => {
    const p = await makeFamily(owner);
    const r = await office.get(`/staff/guardians/${p.guardianId}/contact`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const c = r.body as Json;
    assert.deepEqual([c.name, c.phone, c.email, c.hasAccount], [p.guardianName, '+15550100777', null, true]);
    assert.ok(!JSON.stringify(c).includes(p.parent!.email));
    const log = await owner.query("SELECT outcome::text FROM audit.access_log WHERE resource = 'guardian_contact' AND guardian_id = $1", [p.guardianId]);
    assert.deepEqual(log.rows, [{ outcome: 'allowed' }], 'and it is logged');
  });
});

describe('corrections (Decisions 5, 6 and 10)', () => {
  it('a client: saved at the version seen, 409 when it changed or nothing is different', async () => {
    const f = newFamily();
    const { clientId } = await added(f);
    const path = `/staff/clients/${clientId}/details`;
    const { version } = (await profile(clientId)).onFile;
    const body = { givenName: 'Correct', familyName: f.familyName, dateOfBirth: f.dateOfBirth, version };
    const key = randomUUID();
    assert.deepEqual((await put(office, path, body, key)).body, { clientId, outsideAge: [] });
    const again = await put(office, path, body, key);
    assert.deepEqual([again.status, again.headers.get('idempotent-replayed'), again.body], [200, 'true', { clientId, outsideAge: [] }]);
    assert.equal(codeOf(await put(coordinator, path, { ...body, givenName: 'Stale' })), '409 details_changed');
    const latest = (await profile(clientId)).onFile;
    assert.equal(latest.givenName, 'Correct', 'and the latest is there to read again');
    assert.equal(codeOf(await put(office, path, { ...body, version: latest.version })), '409 nothing_changed');
    assert.equal(codeOf(await put(office, `/staff/clients/${NIL}/details`, body)), '404 not_found');
    assert.deepEqual(errorsOf(await put(office, path, { ...body, dateOfBirth: manilaDate(1) })), [{ field: 'dateOfBirth', code: 'notAfterToday' }]);
    assert.equal((await put(office, path, { ...body, nickname: 'X' })).status, 400);
  });

  it('a contact without an account: name and phone; never left unreachable; with an account: 409', async () => {
    const f = newFamily();
    const { guardianId } = await added({ ...f, email: undefined });
    const path = `/staff/guardians/${guardianId}/contact`;
    let c = await contact(guardianId);
    const noPhone = await put(office, path, { name: f.contactName, phone: '', version: c.version });
    assert.deepEqual([codeOf(noPhone), errorsOf(noPhone)], ['400 validation_failed', [{ field: 'phone', code: 'emailOrPhone' }]]);
    assert.equal(codeOf(await put(office, path, { name: 'Corrected Name', phone: '0917 765 4321', version: c.version })), '200 ok');
    assert.equal(codeOf(await put(office, path, { name: 'Stale', phone: f.phone, version: c.version })), '409 details_changed');
    c = await contact(guardianId);
    assert.deepEqual([c.name, c.phone], ['Corrected Name', '+639177654321']);
    assert.equal(codeOf(await put(office, path, { name: c.name, phone: c.phone, version: c.version })), '409 nothing_changed');
    assert.equal((await put(office, `/staff/guardians/${guardianId}/email`, { email: f.email })).status, 200);
    c = await contact(guardianId);
    assert.equal(codeOf(await put(office, path, { name: c.name, phone: null, version: c.version })), '200 ok', 'with an email the phone may go');
    const p = await makeFamily(owner);
    const theirs = await contact(p.guardianId);
    assert.equal(codeOf(await put(office, `/staff/guardians/${p.guardianId}/contact`, { name: 'X', phone: f.phone, version: theirs.version })), '409 has_account');
    assert.equal(codeOf(await put(office, `/staff/guardians/${NIL}/contact`, { name: 'X', phone: f.phone, version: '1' })), '404 not_found');
  });

  it('two corrections at the same moment: one is saved', async () => {
    const f = newFamily();
    const { clientId } = await added(f);
    const { version } = (await profile(clientId)).onFile;
    const body = { familyName: f.familyName, dateOfBirth: f.dateOfBirth, version };
    const both = await Promise.all([
      put(office, `/staff/clients/${clientId}/details`, { ...body, givenName: 'One' }),
      put(coordinator, `/staff/clients/${clientId}/details`, { ...body, givenName: 'Two' }),
    ]);
    assert.deepEqual(both.map(codeOf).sort(), ['200 ok', '409 details_changed']);
  });

  it('a birth date that no longer fits: the sessions are listed, marked and stay; case 16: the waiting one can’t be confirmed', async () => {
    const f = await makeFamily(owner, { ageYears: 5 });
    await giveConsent(owner, f, plain);
    await giveConsent(owner, f, paid);
    const kept = await makeSeats(owner, plain, boss.therapistId, [f], boss.id, at(manilaDate(45), '10:00'));
    const waiting = await makeSeats(owner, paid, boss.therapistId, [f], boss.id, at(manilaDate(46), '10:00'));
    const exception = await makeSeats(owner, plain, boss.therapistId, [f], boss.id, at(manilaDate(47), '10:00'));
    const cancelled = await makeSeats(owner, plain, boss.therapistId, [f], boss.id, at(manilaDate(48), '10:00'));
    await owner.query("UPDATE lfh.appointment_participant SET override_rules = '{age}', rule_override_reason = (enum_range(NULL::lfh.rule_override_reason))[1] WHERE id = $1", [exception.seats[0]]);
    await owner.query("UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [cancelled.seats[0]]);
    const me = await profile(f.clientId);
    assert.ok(me.upcoming.every((s: Json) => s.outsideAge === false));
    const r = await put(office, `/staff/clients/${f.clientId}/details`, { givenName: f.firstName, familyName: f.familyName, dateOfBirth: '2001-01-01', version: me.onFile.version });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual((r.body as Json).outsideAge.map((s: Json) => [s.appointmentId, s.service, s.mode, s.state]), [
      [kept.appointmentId, plain.name, 'online', 'waiting_for_clinic'],
      [waiting.appointmentId, paid.name, 'online', 'waiting_for_payment'],
    ]);
    const now = await profile(f.clientId);
    assert.deepEqual(now.upcoming.map((s: Json) => [s.appointmentId, s.outsideAge]), [[kept.appointmentId, true], [waiting.appointmentId, true], [exception.appointmentId, false]]);
    // Design AF-83: approving the payment is refused, and the proof still waits.
    const proof = await owner.query<{ id: string }>(
      `WITH y AS (INSERT INTO lfh.payment (participant_id, uploaded_by_user_id, method) VALUES ($1, $2, 'bank_transfer') RETURNING id)
       INSERT INTO lfh.payment_proof (payment_id, content_type, image) SELECT id, 'image/png', $3 FROM y RETURNING payment_id AS id`,
      [waiting.seats[0], f.parent!.id, png()],
    );
    const approve = await send(office, `/staff/payments/${proof.rows[0]!.id}/approve`);
    assert.equal(codeOf(approve), '409 rule_not_met', JSON.stringify(approve.body));
    const row = await owner.query('SELECT p.status::text AS seat, y.status::text AS proof FROM lfh.payment y JOIN lfh.appointment_participant p ON p.id = y.participant_id WHERE y.id = $1', [proof.rows[0]!.id]);
    assert.deepEqual(row.rows, [{ seat: 'pending', proof: 'submitted' }]);
  });
});

describe('booking says whether an email can go out (design §10.1)', () => {
  it('booked, moved and cancelled answers: yes or no for the contact, never the address', async () => {
    const none = newFamily({ dateOfBirth: `${Number(manilaDate().slice(0, 4)) - 5}-01-01` });
    const some = newFamily({ dateOfBirth: none.dateOfBirth });
    for (const [f, want] of [[{ ...none, email: undefined }, false], [some, true]] as const) {
      const saved = await added(f);
      const start = at(manilaDate(want ? 20 : 21), '09:00');
      const booked = await send(office, '/staff/therapists/me/appointments', {
        clientId: saved.clientId, guardianId: saved.guardianId, bookingTypeId: plain.id, mode: 'face_to_face', start,
      });
      assert.equal(booked.status, 201, JSON.stringify(booked.body));
      const id = (booked.body as Json).id as string;
      const moved = await send(office, `/staff/appointments/${id}/move`, { start: start.replace('T09', 'T11') });
      const gone = await send(office, `/staff/appointments/${id}/cancel`, { reason: 'other' });
      for (const r of [booked, moved, gone]) {
        assert.equal(r.status < 300, true, JSON.stringify(r.body));
        assert.equal((r.body as Json).seats[0].guardianHasEmail, want);
        assert.equal((r.body as Json).seats[0].guardianLinkEnded, false, 'linked, with an address or without one');
        assert.ok(!JSON.stringify(r.body).includes('@'));
      }
    }
  });
});

describe('a therapist learns about an email only while they see the contact (case 5)', () => {
  it('case 5: moving says yes; after cancelling the only session, or once the link has ended, null', async () => {
    const made: { guardianId: string; id: string; start: string }[] = [];
    for (const day of [22, 23]) {
      const saved = await added(newFamily({ dateOfBirth: `${Number(manilaDate().slice(0, 4)) - 5}-01-01` }));
      const start = at(manilaDate(day), '09:00');
      const booked = await send(office, `/staff/therapists/${therapistStaff.therapistId}/appointments`, {
        clientId: saved.clientId, guardianId: saved.guardianId, bookingTypeId: plain.id, mode: 'face_to_face', start,
      });
      assert.equal(booked.status, 201, JSON.stringify(booked.body));
      made.push({ guardianId: saved.guardianId, id: (booked.body as Json).id, start });
    }
    const [one, two] = [made[0]!, made[1]!];
    const has = (r: Answer): unknown => {
      assert.ok(r.status < 300, JSON.stringify(r.body));
      const seat = (r.body as Json).seats[0] as Json;
      assert.equal(seat.guardianLinkEnded === null, seat.guardianHasEmail === null, 'both answers, or neither');
      return seat.guardianHasEmail;
    };
    assert.equal(has(await send(therapist, `/staff/appointments/${one.id}/move`, { start: one.start.replace('T09', 'T11') })), true);
    assert.equal(has(await send(therapist, `/staff/appointments/${one.id}/cancel`, { reason: 'other' })), null);
    assert.equal(has(await therapist.get(`/staff/appointments/${one.id}`)), null);
    assert.equal(has(await office.get(`/staff/appointments/${one.id}`)), true, 'the office still knows');
    await owner.query("UPDATE lfh.guardian_client_link SET status = 'revoked', revoked_by_user_id = $2, revoked_at = now(), revoke_reason = 'other' WHERE guardian_id = $1", [two.guardianId, boss.id]);
    const told = await therapist.get(`/staff/appointments/${two.id}`);
    assert.equal(has(told), null, 'a live seat whose link has ended');
    assert.equal(((told.body as Json).seats as Json[])[0]!.guardianLinkEnded, null, 'and not told that it ended');
    const known = ((await office.get(`/staff/appointments/${two.id}`)).body as Json).seats[0] as Json;
    assert.deepEqual([known.guardianHasEmail, known.guardianLinkEnded], [false, true], 'the office is');
  });

  it('case 5: a contact seen through another client: after cancelling the only session of one client, null about that client, link ended or not', async () => {
    const born = `${Number(manilaDate().slice(0, 4)) - 5}-01-01`;
    const facts = (r: Answer): unknown[] => {
      assert.ok(r.status < 300, JSON.stringify(r.body));
      const seat = (r.body as Json).seats[0] as Json;
      return [seat.guardianHasEmail, seat.guardianLinkEnded];
    };
    for (const [day, ended] of [[24, true], [25, false]] as const) {
      // Ana is the contact of A1 and A2, both seen by the therapist through one coming session each.
      const a1 = await added(newFamily({ dateOfBirth: born }));
      const a2 = await added(newFamily({ dateOfBirth: born }));
      await owner.query(
        `INSERT INTO lfh.guardian_client_link (guardian_id, client_id, relationship, status, requested_by_user_id, confirmed_by_user_id, confirmed_at)
         VALUES ($1, $2, 'mother', 'confirmed', $3, $3, now())`,
        [a1.guardianId, a2.clientId, boss.id],
      );
      const ids: string[] = [];
      for (const [clientId, time] of [[a1.clientId, '09:00'], [a2.clientId, '11:00']] as const) {
        const r = await send(office, `/staff/therapists/${therapistStaff.therapistId}/appointments`, {
          clientId, guardianId: a1.guardianId, bookingTypeId: plain.id, mode: 'face_to_face', start: at(manilaDate(day), time),
        });
        assert.equal(r.status, 201, JSON.stringify(r.body));
        ids.push((r.body as Json).id as string);
      }
      const [one, two] = [ids[0]!, ids[1]!];
      if (ended) {
        const link = (await owner.query<{ id: string }>('SELECT id FROM lfh.guardian_client_link WHERE guardian_id = $1 AND client_id = $2', [a1.guardianId, a1.clientId])).rows[0]!.id;
        assert.equal((await send(office, `/staff/links/${link}/end`, { reason: 'entered_in_error' })).status, 200);
      }
      const truth = [!ended, ended];
      assert.deepEqual(facts(await therapist.get(`/staff/appointments/${one}`)), truth, 'positive control: A1 is still on the caseload');
      const key = randomUUID();
      assert.deepEqual(facts(await send(therapist, `/staff/appointments/${one}/cancel`, { reason: 'other' }, key)), [null, null], 'the cancelled answer');
      assert.deepEqual(facts(await send(therapist, `/staff/appointments/${one}/cancel`, { reason: 'other' }, key)), [null, null], 'a retry says the same');
      assert.deepEqual(facts(await therapist.get(`/staff/appointments/${one}`)), [null, null], 'reading it again');
      assert.deepEqual(facts(await therapist.get(`/staff/appointments/${two}`)), [true, false], 'the contact is still seen through A2');
      assert.deepEqual(facts(await office.get(`/staff/appointments/${one}`)), truth, 'the office still knows');
      const told = await owner.query(
        "SELECT 1 FROM lfh.notification WHERE recipient_guardian_id = $1 AND appointment_id = $2 AND kind = 'appointment_cancelled' AND channel = 'email'",
        [a1.guardianId, one],
      );
      assert.equal(told.rowCount, ended ? 0 : 1, 'nothing is queued about A1 once the link has ended (§8.25)');
    }
  });
});

describe('two saves at the same moment and retries (§11.5, case 12)', () => {
  it('two people save the same family at once: one is saved, the other gets it as a match', async () => {
    const f = newFamily();
    const both = await Promise.all([send(office, '/staff/families', f), send(coordinator, '/staff/families', f)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 201], JSON.stringify(both.map((r) => r.body)));
    const saved = (both.find((r) => r.status === 201)!.body as Json).saved;
    const told = (both.find((r) => r.status === 200)!.body as Json).matches;
    assert.deepEqual([told.clients[0].id, told.contacts[0].id], [saved.clientId, saved.guardianId]);
    assert.equal((await owner.query('SELECT 1 FROM lfh.client WHERE family_name = $1', [f.familyName])).rowCount, 1);
  });

  it('case 12: one key, sent three times at once and once later: one family, one answer; another body is 422', async () => {
    const f = newFamily();
    const key = randomUUID();
    const three = await Promise.all([1, 2, 3].map(() => send(office, '/staff/families', f, key)));
    const later = await send(office, '/staff/families', f, key);
    for (const r of [...three, later]) {
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.deepEqual(r.body, three[0]!.body);
    }
    assert.equal(later.headers.get('idempotent-replayed'), 'true');
    assert.equal((await owner.query('SELECT 1 FROM lfh.guardian WHERE full_name = $1', [f.contactName])).rowCount, 1);
    assert.equal(codeOf(await send(office, '/staff/families', { ...f, contactName: 'Somebody Else' }, key)), '422 idempotency_key_reused');
  });
});

describe('who may do what (cases 1, 5, 8, 10, 11)', () => {
  const ROUTES = ['POST /staff/families/matches', 'POST /staff/families', 'PUT /staff/clients/:clientId/details', 'PUT /staff/guardians/:guardianId/contact'];

  it('case 10: every route is for the office only, and this list is complete', () => {
    const rules = routeRules(CONTROLLERS)
      .filter((r) => r.route.startsWith('StaffFamiliesController.'))
      .map((r) => [`${RequestMethod[r.method]} ${r.path}`, r.isPublic, r.stages, [...(r.roles ?? [])].sort().join()] as const);
    assert.deepEqual(rules.map((r) => r[0]).sort(), [...ROUTES].sort());
    for (const [name, ...rest] of rules) {
      assert.deepEqual(rest, [false, null, 'admin,coordinator'], name);
    }
  });

  it('cases 1, 5, 10 and 11: a parent, a therapist, a step-1 staff session, a revoked one and no session change and learn nothing', async () => {
    const p: Family = await makeFamily(owner);
    const other = await makeFamily(owner);
    await giveConsent(owner, other, plain);
    await makeSeats(owner, plain, therapistStaff.therapistId, [other], boss.id, at(manilaDate(49), '10:00')); // on the therapist's caseload
    const seen = await profile(other.clientId, therapist);
    assert.deepEqual([seen.onFile, seen.family[0].version, 'outsideAge' in seen.upcoming[0]], [null, null, false], 'a therapist gets nothing to correct with');
    const stepOne = new Browser(server);
    await stepOne.signIn(boss.email);
    const extra = await createAccount(owner, 'coordinator', { recoveryCodes: 2 });
    const revoked = await signedIn(server, extra);
    await owner.query('DELETE FROM lfh.user_session WHERE user_id = $1', [extra.id]);
    const version = (await profile(other.clientId)).onFile.version as string;
    const calls: [string, string, unknown][] = [
      ['POST', '/staff/families/matches', { email: other.parent!.email }],
      ['POST', '/staff/families', { ...newFamily(), email: other.parent!.email }],
      ['POST', '/staff/families', { guardianId: p.guardianId, clientId: other.clientId, relationship: 'mother', identityChecked: true }],
      ['PUT', `/staff/clients/${other.clientId}/details`, { givenName: 'Taken', familyName: 'Over', dateOfBirth: '2020-01-01', version }],
      ['PUT', `/staff/guardians/${other.guardianId}/contact`, { name: 'Taken Over', phone: phone(), version }],
    ];
    const before = await counts();
    const parent = await signedIn(server, p.parent!);
    for (const [method, path, body] of calls) {
      for (const [b, want] of [[parent, 403], [therapist, 403], [stepOne, 401], [revoked, 401], [new Browser(server), 401]] as const) {
        const r = await b.request(method, path, body, { 'Idempotency-Key': randomUUID() });
        assert.equal(r.status, want, `${method} ${path} ${JSON.stringify(r.body)}`);
        assert.ok(!JSON.stringify(r.body).includes(other.firstName) && !JSON.stringify(r.body).includes(other.guardianName));
      }
    }
    assert.deepEqual(await counts(), before, 'nothing was saved');
    assert.equal((await parent.post('/staff/booking/families/search', { q: other.firstName })).status, 403, 'case 10');
    const stranger = await makeFamily(owner);
    assert.deepEqual((await therapist.post('/staff/booking/families/search', { q: stranger.firstName })).body, { families: [] }, 'case 5');
    const me = await profile(other.clientId);
    assert.deepEqual([me.onFile.givenName, me.family.length], [other.firstName, 1], 'and nothing changed');
  });
});

describe('case 14: nothing personal in the logs (§10.5, §10.8)', () => {
  it('names, emails, phones, birth dates and search words are in no API log, access log or change log', async () => {
    const f = newFamily({ dateOfBirth: '2018-11-23' });
    await office.post('/staff/families/matches', { email: f.email, phone: f.phone });
    const saved = await added(f);
    await send(office, '/staff/families', { ...f, familyName: `${f.familyName}x` });
    await office.post('/staff/booking/families/search', { q: f.contactName });
    const onFile = (await profile(saved.clientId)).onFile;
    await put(office, `/staff/clients/${saved.clientId}/details`, { givenName: `${f.givenName}y`, familyName: f.familyName, dateOfBirth: '2018-11-24', version: onFile.version });
    await put(office, `/staff/guardians/${saved.guardianId}/contact`, { name: `${f.contactName}z`, phone: f.phone, version: (await contact(saved.guardianId)).version });
    const logs = server.logs.join('\n');
    assert.ok(logs.includes('/staff/families'), 'positive control: the route is in the request log');
    const secrets = [f.contactName, f.email, f.phone, f.phone.slice(3), f.givenName, f.familyName, '2018-11-23', '2018-11-24'];
    for (const secret of secrets) {
      assert.ok(!logs.includes(secret) && !logs.includes(encodeURIComponent(secret)), secret);
      const kept = await owner.query(
        'SELECT 1 FROM (SELECT to_jsonb(x)::text AS t FROM audit.access_log x UNION ALL SELECT to_jsonb(c)::text FROM audit.change_log c UNION ALL SELECT to_jsonb(k)::text FROM lfh.idempotency_key k) z WHERE position($1 IN z.t) > 0',
        [secret],
      );
      assert.equal(kept.rowCount, 0, secret);
    }
    const changes = await owner.query(
      'SELECT DISTINCT table_name, actor_user_id FROM audit.change_log WHERE row_id = ANY ($1::uuid[]) ORDER BY table_name',
      [[saved.clientId, saved.guardianId]],
    );
    assert.deepEqual(changes.rows, [{ table_name: 'client', actor_user_id: boss.id }, { table_name: 'guardian', actor_user_id: boss.id }], '§10: who changed which record');
  });
});
