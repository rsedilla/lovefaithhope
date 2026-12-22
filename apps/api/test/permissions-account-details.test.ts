import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import type pg from 'pg';
import type { Mailer, OutgoingMail } from '../src/mail/mailer.js';
import { OutboxWorker, SENT_KINDS } from '../src/notifications/outbox.worker.js';
import { detailsChangedNotice, previewLine } from '../src/notifications/code-emails.js';
import { type Account, type Answer, Browser, PASSWORD, createAccount } from './auth-kit.js';
import { type Family, type Json, type MadeType, NIL, giveConsent, makeFamily, makeTherapist, makeType, send } from './booking-kit.js';
import { ORIGIN, type TestServer, loginPool, ownerPool, startServer } from './helpers.js';
import { type CalendarStaff, at, manilaDate, setUsualLink, signedIn } from './schedule-kit.js';

// API permission test suite (CLAUDE.md), the cases ADR 0055 touches, through HTTP: a parent's own name and phone
// (SKILL.md §3.17-3.19), the office's link page, relationship correction and end (§3.24), and §8.25 (an ended link gets
// no email, push or Zoom link). Cases 1, 3, 9, 10, 12 and 14. The rules the database holds are tested against it
// directly in db/tests/42_account_details_links.sql and 43_end_link_concurrent.sh. Synthetic only (§1.3).

const LINK = 'https://example.invalid/meet/account-details-5521?pwd=SYNTHZOOMPWD5521';
const WRONG = 'synthetic wrong password 0000';

let server: TestServer;
let owner: pg.Pool;
let workerPool: pg.Pool;
let worker: OutboxWorker;
let plain: MadeType;
let boss: CalendarStaff; // admin
let office: Browser;
let coordinator: Browser;
let therapist: Browser;
const built: OutgoingMail[] = [];

const mailer: Mailer = {
  async send(mail) {
    built.push(mail);
  },
};

const codeOf = (r: Answer): string => `${r.status} ${r.status < 300 ? 'ok' : String(r.body?.code)}`;
const put = (b: Browser, path: string, body: unknown, key: string | null = randomUUID()): Promise<Answer> =>
  b.request('PUT', path, body, key === null ? {} : { 'Idempotency-Key': key });
const phone = (): string => `+639${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

async function parentOf(f: Family): Promise<Browser> {
  const b = new Browser(server);
  await b.signInFully(f.parent as Account);
  return b;
}
async function linkOf(f: Family): Promise<string> {
  return (await owner.query<{ id: string }>('SELECT id FROM lfh.guardian_client_link WHERE guardian_id = $1 AND client_id = $2', [f.guardianId, f.clientId]))
    .rows[0]!.id;
}
const notices = async (userId: string): Promise<number> =>
  Number(
    (await owner.query("SELECT count(*) AS n FROM lfh.notification WHERE kind = 'details_changed_notice' AND recipient_user_id = $1", [userId])).rows[0]!.n,
  );

let slotNo = 0;
function nextSlot(): string {
  const n = slotNo;
  slotNo += 1;
  return at(manilaDate(72 + Math.floor(n / 3)), ['18:00', '19:00', '20:00'][n % 3]!);
}
async function bookOnline(f: Family): Promise<string> {
  const r = await send(office, '/staff/therapists/me/appointments', {
    clientId: f.clientId,
    guardianId: f.guardianId,
    bookingTypeId: plain.id,
    mode: 'online',
    consentRecorded: true,
    start: nextSlot(),
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return (r.body as Json).appointmentId ?? (r.body as Json).id;
}

before(async () => {
  server = await startServer();
  owner = ownerPool();
  workerPool = loginPool('lfh_worker');
  worker = new OutboxWorker(workerPool, mailer, { replyTo: 'clinic.inbox@example.invalid', publicOrigin: ORIGIN, allowlist: null });
  plain = await makeType(owner, { maxAgeMonths: 120 });
  boss = await makeTherapist(owner, 'admin', [plain]);
  await setUsualLink(owner, boss, LINK);
  office = await signedIn(server, boss);
  coordinator = await signedIn(server, await createAccount(owner, 'coordinator', { recoveryCodes: 4 }));
  therapist = await signedIn(server, await makeTherapist(owner, 'therapist', [plain]));
});
after(async () => {
  await workerPool.end();
  await owner.end();
  await server.close();
});
beforeEach(async () => {
  built.length = 0;
  await owner.query(
    `UPDATE lfh.notification SET status = 'cancelled', payload = NULL, locked_at = NULL
     WHERE kind = ANY($1::lfh.notification_kind[]) AND status IN ('pending', 'sending')`,
    [SENT_KINDS],
  );
});

describe('a parent’s own name (ADR 0055 Decisions 3, 4, 13; SKILL.md §3.17)', () => {
  it('shows the details, changes the name on the account and the contact record together, and queues one notice', async () => {
    const f = await makeFamily(owner);
    const me = await parentOf(f);
    const shown = await me.get('/portal/account');
    assert.equal(shown.status, 200);
    assert.deepEqual(shown.body, { name: f.guardianName, phone: '+15550100777', email: f.parent!.email, ownContact: false, linked: true });
    const r = await put(me, '/portal/account/name', { fullName: '  Rosalind Newname (synthetic)  ' });
    assert.equal(codeOf(r), '200 ok');
    assert.equal((r.body as Json).name, 'Rosalind Newname (synthetic)');
    const rows = await owner.query('SELECT g.full_name, u.display_name FROM lfh.guardian g JOIN lfh.app_user u ON u.id = g.user_id WHERE g.id = $1', [f.guardianId]);
    assert.deepEqual(rows.rows[0], { full_name: 'Rosalind Newname (synthetic)', display_name: 'Rosalind Newname (synthetic)' });
    assert.equal(await notices(f.parent!.id), 1, 'one notice email');
  });

  it('case 12: a retry with the same Idempotency-Key changes once and queues one notice', async () => {
    const f = await makeFamily(owner);
    const me = await parentOf(f);
    const key = randomUUID();
    const one = await put(me, '/portal/account/name', { fullName: 'Retry Once (synthetic)' }, key);
    const two = await put(me, '/portal/account/name', { fullName: 'Retry Once (synthetic)' }, key);
    assert.deepEqual([codeOf(one), codeOf(two)], ['200 ok', '200 ok']);
    assert.equal(two.headers.get('idempotent-replayed'), 'true');
    assert.equal(await notices(f.parent!.id), 1);
    const changes = await owner.query("SELECT count(*)::int AS n FROM audit.change_log WHERE table_name = 'guardian' AND row_id = $1 AND operation = 'UPDATE'", [f.guardianId]);
    assert.equal(changes.rows[0].n, 1, 'one change-log row');
    const other = await put(me, '/portal/account/name', { fullName: 'Another Name (synthetic)' }, key);
    assert.equal(codeOf(other), '422 idempotency_key_reused');
    assert.equal(codeOf(await put(me, '/portal/account/name', { fullName: 'No Key' }, null)), '400 idempotency_key_required');
  });

  it('an adult who is their own contact can’t change the name here (Decision 13)', async () => {
    const f = await makeFamily(owner, { ageYears: 30 });
    await owner.query("UPDATE lfh.guardian_client_link SET relationship = 'self' WHERE guardian_id = $1", [f.guardianId]);
    const me = await parentOf(f);
    assert.equal((await me.get('/portal/account')).body?.ownContact, true);
    assert.equal(codeOf(await put(me, '/portal/account/name', { fullName: 'Someone Else' })), '409 own_contact');
  });

  it('nor can the office rename an own contact without an account on the contact alone; the phone yes (Decision 13)', async () => {
    const f = await makeFamily(owner, { ageYears: 30, account: false });
    await owner.query("UPDATE lfh.guardian_client_link SET relationship = 'self' WHERE guardian_id = $1", [f.guardianId]);
    const onFile = async (): Promise<Json> => (await office.get(`/staff/guardians/${f.guardianId}/contact`)).body as Json;
    const was = await onFile();
    assert.deepEqual([was.ownContact, was.hasAccount], [true, false], 'the dialog knows it is an own contact');
    const path = `/staff/guardians/${f.guardianId}/contact`;
    const newPhone = phone();
    assert.equal(codeOf(await put(office, path, { name: 'Someone Else', phone: was.phone, version: was.version })), '409 own_contact');
    assert.equal(codeOf(await put(office, path, { name: 'Someone Else', phone: newPhone, version: was.version })), '409 own_contact', 'nothing saved, not even the phone');
    assert.equal((await onFile()).phone, was.phone);
    assert.equal(codeOf(await put(office, path, { name: was.name, phone: newPhone, version: was.version })), '200 ok', 'the phone alone');
    assert.deepEqual([(await onFile()).name, (await onFile()).phone], [was.name, newPhone]);
    const other = await makeFamily(owner, { account: false });
    assert.equal((await office.get(`/staff/guardians/${other.guardianId}/contact`)).body?.ownContact, false, 'a parent of a child is no own contact');
  });

  it('refuses an empty name, a name with control characters, and one too long', async () => {
    const me = await parentOf(await makeFamily(owner));
    for (const fullName of ['', '   ', 'Bad\u0007Name', 'x'.repeat(121)]) {
      assert.equal(codeOf(await put(me, '/portal/account/name', { fullName })), '400 validation_failed', JSON.stringify(fullName));
    }
  });
});

describe('a parent’s own phone (ADR 0055 Decisions 2, 5, 10; SKILL.md §3.17-3.19)', () => {
  it('needs the current password; a wrong one changes nothing and counts toward the cool-down', async () => {
    const f = await makeFamily(owner);
    const me = await parentOf(f);
    const wrong = await put(me, '/portal/account/phone', { phone: '0917 555 0101', currentPassword: WRONG });
    assert.equal(codeOf(wrong), '400 password_wrong');
    assert.deepEqual(wrong.body?.errors, [{ field: 'currentPassword', code: 'password_wrong' }]);
    const g = await owner.query('SELECT mobile_phone, phone_changed_by_parent_at FROM lfh.guardian WHERE id = $1', [f.guardianId]);
    assert.deepEqual(g.rows[0], { mobile_phone: '+15550100777', phone_changed_by_parent_at: null });
    const failed = await owner.query("SELECT count(*)::int AS n FROM audit.auth_event WHERE user_id = $1 AND kind = 'recheck_failed'", [f.parent!.id]);
    assert.equal(failed.rows[0].n, 1, '§3.18: it counts');
    for (let i = 0; i < 3; i += 1) {
      await put(me, '/portal/account/phone', { phone: '0917 555 0101', currentPassword: WRONG });
    }
    const fifth = await put(me, '/portal/account/phone', { phone: '0917 555 0101', currentPassword: WRONG });
    assert.equal(codeOf(fifth), '429 too_many_attempts');
    assert.ok(Number(fifth.headers.get('retry-after')) > 0);
    const locked = await put(me, '/portal/account/phone', { phone: '0917 555 0101', currentPassword: PASSWORD });
    assert.equal(codeOf(locked), '429 too_many_attempts', 'even the right password waits');
    assert.equal(await notices(f.parent!.id), 0);
  });

  it('with the password: changed, the date kept for the clinic, one notice; never emptied', async () => {
    const f = await makeFamily(owner);
    const me = await parentOf(f);
    const n = phone();
    const r = await put(me, '/portal/account/phone', { phone: n.replace('+63', '0'), currentPassword: PASSWORD });
    assert.equal(codeOf(r), '200 ok');
    assert.equal((r.body as Json).phone, n);
    const g = await owner.query('SELECT mobile_phone, phone_changed_by_parent_at IS NOT NULL AS dated FROM lfh.guardian WHERE id = $1', [f.guardianId]);
    assert.deepEqual(g.rows[0], { mobile_phone: n, dated: true });
    assert.equal(await notices(f.parent!.id), 1);
    const contact = (await office.get(`/staff/guardians/${f.guardianId}/contact`)).body as Json;
    assert.match(contact.phoneChangedAt, /^\d{4}-\d{2}-\d{2}T/, 'the office sees the day (Decision 5)');
    const page = (await office.get(`/staff/links/${await linkOf(f)}`)).body as Json;
    assert.equal(page.phoneChangedAt, contact.phoneChangedAt);
    for (const bad of ['', '   ', 'call me', '12']) {
      assert.equal(codeOf(await put(me, '/portal/account/phone', { phone: bad, currentPassword: PASSWORD })), '400 validation_failed', JSON.stringify(bad));
    }
    assert.equal(codeOf(await put(me, '/portal/account/phone', { currentPassword: PASSWORD })), '400 validation_failed', 'no phone');
    assert.equal((await owner.query('SELECT mobile_phone FROM lfh.guardian WHERE id = $1', [f.guardianId])).rows[0].mobile_phone, n);
  });

  it('case 12: a retry with the same key changes once, and the password is not part of the stored request', async () => {
    const f = await makeFamily(owner);
    const me = await parentOf(f);
    const key = randomUUID();
    const n = phone();
    const one = await put(me, '/portal/account/phone', { phone: n, currentPassword: PASSWORD }, key);
    const two = await put(me, '/portal/account/phone', { phone: n, currentPassword: PASSWORD }, key);
    assert.deepEqual([codeOf(one), codeOf(two)], ['200 ok', '200 ok']);
    assert.equal(two.headers.get('idempotent-replayed'), 'true');
    assert.equal(await notices(f.parent!.id), 1);
  });
});

describe('cases 9 and 10: only the parent, only their own details', () => {
  it('no route takes a user or guardian ID; a body naming one is refused, and the other family is unchanged', async () => {
    const a = await makeFamily(owner);
    const b = await makeFamily(owner);
    const me = await parentOf(a);
    for (const extra of [{ guardianId: b.guardianId }, { userId: b.parent!.id }]) {
      assert.equal(codeOf(await put(me, '/portal/account/name', { fullName: 'Not Mine', ...extra })), '400 validation_failed');
      assert.equal(codeOf(await put(me, '/portal/account/phone', { phone: phone(), currentPassword: PASSWORD, ...extra })), '400 validation_failed');
    }
    const other = await owner.query('SELECT full_name, mobile_phone FROM lfh.guardian WHERE id = $1', [b.guardianId]);
    assert.deepEqual(other.rows[0], { full_name: b.guardianName, mobile_phone: '+15550100777' });
  });

  it('staff can’t use the parent routes, a parent and a therapist can’t use the link routes', async () => {
    const f = await makeFamily(owner);
    const me = await parentOf(f);
    const link = await linkOf(f);
    for (const staff of [office, coordinator, therapist]) {
      assert.equal((await staff.get('/portal/account')).status, 403);
      assert.equal((await put(staff, '/portal/account/name', { fullName: 'Staff Name' })).status, 403);
      assert.equal((await put(staff, '/portal/account/phone', { phone: phone(), currentPassword: PASSWORD })).status, 403);
    }
    for (const who of [me, therapist]) {
      assert.equal((await who.get(`/staff/links/${link}`)).status, 403);
      assert.equal((await put(who, `/staff/links/${link}/relationship`, { relationship: 'father', identityChecked: true })).status, 403);
      assert.equal((await send(who, `/staff/links/${link}/end`, { reason: 'entered_in_error' })).status, 403);
    }
    const signedOut = new Browser(server);
    assert.equal((await signedOut.get('/portal/account')).status, 401);
    assert.equal((await signedOut.get(`/staff/links/${link}`)).status, 401);
    const row = await owner.query('SELECT relationship::text, status::text FROM lfh.guardian_client_link WHERE id = $1', [link]);
    assert.deepEqual(row.rows[0], { relationship: 'mother', status: 'confirmed' });
  });
});

describe('the office corrects a relationship (ADR 0055 Decisions 7, 12; SKILL.md §3.24)', () => {
  it('needs the identity check again for an account holder, records it, and keeps the old value in the change log', async () => {
    const f = await makeFamily(owner);
    const link = await linkOf(f);
    const page = await office.get(`/staff/links/${link}`);
    assert.equal(page.status, 200);
    assert.deepEqual(
      [page.body?.contactName, page.body?.relationship, page.body?.hasAccount, page.body?.ended, page.body?.otherContacts],
      [f.guardianName, 'mother', true, false, 0],
    );
    const logged = await owner.query("SELECT outcome::text FROM audit.access_log WHERE resource = 'guardian_link' AND guardian_id = $1 AND client_id = $2", [f.guardianId, f.clientId]);
    assert.ok(logged.rows.some((r) => r.outcome === 'allowed'), '§10.5: the look is logged');
    assert.equal(codeOf(await put(coordinator, `/staff/links/${link}/relationship`, { relationship: 'grandparent' })), '409 check_required');
    assert.equal(codeOf(await put(coordinator, `/staff/links/${link}/relationship`, { relationship: 'grandparent', identityChecked: false })), '409 check_required');
    assert.equal(codeOf(await put(coordinator, `/staff/links/${link}/relationship`, { relationship: 'mother', identityChecked: true })), '409 nothing_changed');
    assert.equal(codeOf(await put(coordinator, `/staff/links/${link}/relationship`, { relationship: 'self', identityChecked: true })), '400 validation_failed');
    const key = randomUUID();
    const done = await put(coordinator, `/staff/links/${link}/relationship`, { relationship: 'grandparent', identityChecked: true }, key);
    assert.equal(codeOf(done), '200 ok');
    assert.equal((done.body as Json).relationship, 'grandparent');
    assert.match((done.body as Json).identityCheckedAt, /^\d{4}-/);
    const again = await put(coordinator, `/staff/links/${link}/relationship`, { relationship: 'grandparent', identityChecked: true }, key);
    assert.equal(again.headers.get('idempotent-replayed'), 'true', 'case 12');
    const log = await owner.query(
      "SELECT old_row->>'relationship' AS was, new_row->>'relationship' AS now FROM audit.change_log WHERE table_name = 'guardian_client_link' AND row_id = $1 AND operation = 'UPDATE'",
      [link],
    );
    assert.deepEqual(log.rows, [{ was: 'mother', now: 'grandparent' }], 'one change-log row with the old value');
  });

  it('a contact without an account needs no check; an own-contact link can’t be corrected; a waiting request is not here', async () => {
    const noAccount = await makeFamily(owner, { account: false });
    assert.equal(codeOf(await put(office, `/staff/links/${await linkOf(noAccount)}/relationship`, { relationship: 'father' })), '200 ok');
    const adult = await makeFamily(owner, { ageYears: 30 });
    await owner.query("UPDATE lfh.guardian_client_link SET relationship = 'self' WHERE guardian_id = $1", [adult.guardianId]);
    assert.equal(codeOf(await put(office, `/staff/links/${await linkOf(adult)}/relationship`, { relationship: 'mother', identityChecked: true })), '409 self_link');
    const waiting = await makeFamily(owner, { link: 'pending' });
    assert.equal((await office.get(`/staff/links/${await linkOf(waiting)}`)).status, 404);
    assert.equal((await office.get(`/staff/links/${NIL}`)).status, 404);
  });
});

describe('the office ends a link (ADR 0055 Decisions 6, 8, 9, 11, 14; SKILL.md §3.24, §8.25)', () => {
  it('needs a reason from the list; ends once, with who, when and why; a second end hears it already ended', async () => {
    const f = await makeFamily(owner);
    const link = await linkOf(f);
    for (const body of [{}, { reason: 'because' }, { reason: 'other', note: 'custody' }]) {
      assert.equal(codeOf(await send(office, `/staff/links/${link}/end`, body)), '400 validation_failed', JSON.stringify(body));
    }
    const key = randomUUID();
    const done = await send(coordinator, `/staff/links/${link}/end`, { reason: 'entered_in_error' }, key);
    assert.equal(codeOf(done), '200 ok');
    assert.deepEqual([(done.body as Json).ended, (done.body as Json).endReason, (done.body as Json).otherContacts], [true, 'entered_in_error', 0]);
    assert.ok((done.body as Json).endedBy, 'who ended it');
    const replay = await send(coordinator, `/staff/links/${link}/end`, { reason: 'entered_in_error' }, key);
    assert.deepEqual([codeOf(replay), replay.headers.get('idempotent-replayed')], ['200 ok', 'true'], 'case 12');
    assert.equal(codeOf(await send(office, `/staff/links/${link}/end`, { reason: 'other' })), '409 already_ended');
    assert.equal(codeOf(await put(office, `/staff/links/${link}/relationship`, { relationship: 'father', identityChecked: true })), '409 link_ended');
    const row = await owner.query('SELECT status::text, revoke_reason::text FROM lfh.guardian_client_link WHERE id = $1', [link]);
    assert.deepEqual(row.rows[0], { status: 'revoked', revoke_reason: 'entered_in_error' });
    const account = await owner.query('SELECT status::text FROM lfh.app_user WHERE id = $1', [f.parent!.id]);
    assert.equal(account.rows[0].status, 'active', 'ending never disables an account');
    const profile = (await office.get(`/staff/clients/${f.clientId}`)).body as Json;
    assert.deepEqual(profile.family, [], 'the last link may end (Decision 8)');
    assert.deepEqual(profile.endedLinks.map((l: Json) => [l.linkId, l.reason]), [[link, 'entered_in_error']]);
    const seen = (await therapist.get(`/staff/clients/${f.clientId}`));
    assert.ok(seen.status === 404 || seen.body?.endedLinks === null, 'a therapist never gets the ended links');
  });

  it('case 1: for the parent, a client whose link ended answers exactly as an unknown one', async () => {
    const f = await makeFamily(owner);
    const me = await parentOf(f);
    assert.equal((await me.get(`/portal/clients/${f.clientId}/services`)).status, 200, 'positive control: while linked');
    assert.equal(codeOf(await send(office, `/staff/links/${await linkOf(f)}/end`, { reason: 'guardian_request' })), '200 ok');
    for (const path of ['/portal/clients/{id}/services', '/portal/children/{id}']) {
      const ended = await me.get(path.replace('{id}', f.clientId));
      const unknown = await me.get(path.replace('{id}', randomUUID()));
      assert.deepEqual([ended.status, ended.body], [unknown.status, unknown.body], path);
    }
  });
});

describe('case 3 (§8.25): an ended link gets no email, push or Zoom link', () => {
  it('queued notices are cancelled, nothing is sent, the Zoom link is not given, and the session stays booked and flagged', async () => {
    const f = await makeFamily(owner);
    await giveConsent(owner, f, plain);
    await owner.query('INSERT INTO lfh.notification_preference (user_id, push_enabled) VALUES ($1, true) ON CONFLICT (user_id) DO UPDATE SET push_enabled = true', [f.parent!.id]);
    const appointmentId = await bookOnline(f);
    const queued = await owner.query<{ id: string; kind: string; channel: string }>(
      "SELECT id, kind::text, channel::text FROM lfh.notification WHERE appointment_id = $1 AND recipient_guardian_id = $2 AND status = 'pending' ORDER BY kind, channel",
      [appointmentId, f.guardianId],
    );
    assert.ok(queued.rows.some((r) => r.kind === 'booking_confirmed' && r.channel === 'email'), 'positive control: the confirmation is queued');
    assert.ok(queued.rows.some((r) => r.channel === 'push'), 'positive control: push rows are queued');
    // The confirmation is being sent at the moment the link ends: the database gives no Zoom link from then on.
    const confirmation = queued.rows.find((r) => r.kind === 'booking_confirmed' && r.channel === 'email')!.id;
    await owner.query("UPDATE lfh.notification SET status = 'sending', locked_at = now() WHERE id = $1", [confirmation]);
    const linkNow = async (): Promise<string | null> => (await workerPool.query('SELECT lfh.meeting_link_for_notification($1) AS url', [confirmation])).rows[0].url;
    assert.equal(await linkNow(), LINK, 'positive control: before the end the link is given');
    assert.equal(codeOf(await send(office, `/staff/links/${await linkOf(f)}/end`, { reason: 'entered_in_error' })), '200 ok');
    assert.equal(await linkNow(), null, 'meeting_link_for_notification() gives nothing to a person whose link ended');
    const left = await owner.query("SELECT count(*)::int AS n FROM lfh.notification WHERE recipient_guardian_id = $1 AND status = 'pending'", [f.guardianId]);
    assert.equal(left.rows[0].n, 0, 'every queued email and push about the client is cancelled');
    // The row being sent is put back as a worker would find it after a crash; the worker's send-time check stops it.
    await owner.query("UPDATE lfh.notification SET status = 'pending', locked_at = NULL, next_attempt_at = now() WHERE id = $1", [confirmation]);
    const counts = await worker.runOnce();
    assert.equal(counts.sent, 0);
    assert.ok(!built.some((m) => m.to === f.parent!.email), 'no email to the person');
    assert.equal((await owner.query('SELECT status::text FROM lfh.notification WHERE id = $1', [confirmation])).rows[0].status, 'cancelled');
    // The session stays booked, flagged for the office.
    const profile = (await office.get(`/staff/clients/${f.clientId}`)).body as Json;
    const s = profile.upcoming.find((x: Json) => x.appointmentId === appointmentId);
    assert.deepEqual([s.state, s.contactName, s.contactLinkEnded], ['confirmed', f.guardianName, true]);
    // A move queues nothing for them; nor does the cancellation, which the office makes next.
    const moved = await send(office, `/staff/appointments/${appointmentId}/move`, { start: nextSlot() });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    const cancelled = await send(office, `/staff/appointments/${appointmentId}/cancel`, { reason: 'other' });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    const after = await owner.query("SELECT count(*)::int AS n FROM lfh.notification WHERE recipient_guardian_id = $1 AND appointment_id = $2 AND status <> 'cancelled'", [f.guardianId, appointmentId]);
    assert.equal(after.rows[0].n, 0, 'no changed-time or cancellation email or push to the person');
    assert.equal((await worker.runOnce()).sent, 0);
    // And the parent no longer sees the session (case 1).
    const me = await parentOf(f);
    assert.equal((await me.get(`/portal/appointments/${appointmentId}`)).status, 404);
  });
});

describe('the notice email (ADR 0055 Decision 4; SKILL.md §8.9)', () => {
  it('says the day, never what; no link, no name, no number; the worker sends it to the account address', async () => {
    const mail = detailsChangedNotice('someone@example.test', new Date('2026-12-22T03:00:00Z'), 'clinic.inbox@example.invalid');
    assert.match(mail.text, /changed on/);
    assert.doesNotMatch(previewLine('details_changed_notice'), /\d/);
    for (const part of [mail.subject, mail.text, mail.html]) {
      assert.doesNotMatch(part, /https?:|href=/i);
      assert.ok(!part.includes('someone@example.test'));
    }
    const f = await makeFamily(owner);
    const me = await parentOf(f);
    const n = phone();
    assert.equal(codeOf(await put(me, '/portal/account/phone', { phone: n, currentPassword: PASSWORD })), '200 ok');
    const counts = await worker.runOnce();
    assert.ok(counts.sent >= 1);
    const sent = built.filter((m) => m.to === f.parent!.email);
    assert.equal(sent.length, 1);
    for (const part of [sent[0]!.subject, sent[0]!.text, sent[0]!.html]) {
      assert.ok(!part.includes(n) && !part.includes(n.slice(3)) && !part.includes('+15550100777') && !part.includes(f.guardianName), 'no old or new value');
    }
  });
});

describe('case 14: nothing personal in the logs (§10.8)', () => {
  it('no name, phone or password in the API log, the outbox, the idempotency table, the access log or a change-log value', async () => {
    const f = await makeFamily(owner);
    const me = await parentOf(f);
    const name = `Philippa Unlogged${randomUUID().slice(0, 6)}`;
    const n = phone();
    await put(me, '/portal/account/name', { fullName: name });
    await put(me, '/portal/account/phone', { phone: n, currentPassword: WRONG });
    await put(me, '/portal/account/phone', { phone: n, currentPassword: PASSWORD });
    await office.get(`/staff/links/${await linkOf(f)}`);
    await office.get(`/staff/guardians/${f.guardianId}/contact`);
    const logs = server.logs.join('\n');
    assert.ok(logs.includes('/portal/account'), 'positive control: the route is in the request log');
    for (const secret of [name, n, n.slice(3), PASSWORD, WRONG, f.guardianName]) {
      assert.ok(!logs.includes(secret) && !logs.includes(encodeURIComponent(secret)), `log: ${secret.slice(0, 4)}…`);
      const kept = await owner.query(
        `SELECT 1 FROM (SELECT to_jsonb(x)::text AS t FROM audit.access_log x UNION ALL SELECT to_jsonb(c)::text FROM audit.change_log c
                        UNION ALL SELECT to_jsonb(k)::text FROM lfh.idempotency_key k UNION ALL SELECT to_jsonb(o)::text FROM lfh.notification o
                        UNION ALL SELECT to_jsonb(e)::text FROM audit.auth_event e) z
         WHERE position($1 IN z.t) > 0`,
        [secret],
      );
      assert.equal(kept.rowCount, 0, `stored: ${secret.slice(0, 4)}…`);
    }
  });
});
