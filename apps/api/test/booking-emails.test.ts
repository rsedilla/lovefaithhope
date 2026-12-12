import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import type pg from 'pg';
import { SmtpMailer } from '../src/mail/smtp-mailer.js';
import type { Mailer, OutgoingMail } from '../src/mail/mailer.js';
import {
  BOOKING_EMAIL_KINDS,
  type BookingFacts,
  GENERIC_PREVIEWS,
  bookingEmail,
} from '../src/notifications/booking-emails.js';
import { manilaRelativeDay, manilaTimeRange, periodWords } from '../src/notifications/manila-time.js';
import {
  OutboxWorker,
  type OutboxWorkerOptions,
  SENT_KINDS,
  familyAddress,
  familyHasAccount,
  stillCurrent,
} from '../src/notifications/outbox.worker.js';
import { type Browser } from './auth-kit.js';
import { type Family, type Json, type MadeType, makeFamily, makeTherapist, makeType, send } from './booking-kit.js';
import { type FakeSmtp, startFakeSmtp } from './fake-smtp.js';
import { ORIGIN, type TestServer, loginPool, ownerPool, startServer } from './helpers.js';
import { type CalendarStaff, at, manilaDate, setUsualLink, signedIn } from './schedule-kit.js';

// The booking emails (ADR 0046 step (a); design/booking-emails/spec.md E1-E75; SKILL.md §7.8-7.10, §8.1, §8.4,
// §8.6, §8.9-8.12; permission cases 3 (the email side), 12 and 14; PRD FR-36 to FR-39). Bookings are made through
// the real staff API; the outbox worker runs on the real lfh_worker login against a fake SMTP server on this
// machine (ADR 0038 Decision 8). Synthetic families, children, addresses and Zoom links only (§1.3).

const CLINIC_INBOX = 'clinic.inbox@example.invalid';
const MAIL_FROM = 'Love Faith Hope <notify@example.invalid>';
/** The therapist's usual Zoom link: distinctive, so a copy anywhere it must not be is easy to find. */
const LINK = 'https://example.invalid/meet/booking-emails-7731?pwd=SYNTHZOOMPWD7731';
const LINK_MARKER = 'SYNTHZOOMPWD7731';
const LISTED = 'staging.tester@example.invalid';

let server: TestServer;
let owner: pg.Pool;
let workerPool: pg.Pool;
let fake: FakeSmtp;
let plain: MadeType; // no payment, self-book: a staff booking starts confirmed
let paid: MadeType; // needs payment: starts pending (§5.23)
let staff: CalendarStaff;
let office: Browser;

/** Every email handed to the mailer, as the worker built it (subject, preview, text, HTML). */
const built: OutgoingMail[] = [];
/** Everything that must never reach a log, an outbox row or a subject (case 14). */
const usedAddresses: string[] = [];
const childNames: string[] = [];
const guardianNames: string[] = [];

function mailerTo(port: number): Mailer {
  const real = new SmtpMailer(
    { host: '127.0.0.1', port, user: 'synthetic-smtp-user', pass: 'synthetic-smtp-key' },
    MAIL_FROM,
    { ca: fake.cert, servername: 'localhost' },
  );
  return {
    async send(mail) {
      await real.send(mail);
      built.push(mail);
    },
  };
}

function options(allowlist: readonly string[] | null = null): OutboxWorkerOptions {
  return { replyTo: CLINIC_INBOX, publicOrigin: ORIGIN, allowlist };
}

let worker: OutboxWorker;

before(async () => {
  server = await startServer(); // MAIL_TRANSPORT=memory: the API's own worker does not run
  owner = ownerPool();
  workerPool = loginPool('lfh_worker');
  fake = await startFakeSmtp();
  worker = new OutboxWorker(workerPool, mailerTo(fake.port), options());
  plain = await makeType(owner);
  paid = await makeType(owner, { pay: true, mode: 'parent_request' });
  staff = await makeTherapist(owner, 'admin', [plain, paid]);
  await setUsualLink(owner, staff, LINK);
  office = await signedIn(server, staff);
});
after(async () => {
  await owner.query("UPDATE lfh.clinic_setting SET email_includes_meeting_link = true");
  await fake.close();
  await workerPool.end();
  await owner.end();
  await server.close();
});
beforeEach(async () => {
  fake.reset();
  fake.reply = {};
  built.length = 0;
  // Rows of every kind the worker sends that other test files left queued are ended, so each test sees only its own.
  await owner.query(
    `UPDATE lfh.notification SET status = 'cancelled', payload = NULL, locked_at = NULL
     WHERE kind = ANY($1::lfh.notification_kind[]) AND status IN ('pending', 'sending')`,
    [SENT_KINDS],
  );
});

// Each booking gets its own evening hour, days 45 to 70 ahead: staff may book outside working hours and the
// booking window (§5.14), and no other test file books there, so rooms and children never clash.
let slotNo = 0;
function nextSlot(): string {
  const n = slotNo;
  slotNo += 1;
  return at(manilaDate(45 + Math.floor(n / 3)), ['18:00', '19:00', '20:00'][n % 3]!);
}

async function family(opts: { account?: boolean; contact?: string | null } = {}): Promise<Family & { to: string | null }> {
  const f = await makeFamily(owner, { account: opts.account });
  childNames.push(f.firstName, f.familyName);
  guardianNames.push(f.guardianName);
  let to: string | null = f.parent?.email ?? null;
  if (f.parent === null && opts.contact !== null) {
    to = opts.contact ?? `family.${randomUUID().slice(0, 8)}@example.invalid`;
    await owner.query('UPDATE lfh.guardian SET contact_email = $2 WHERE id = $1', [f.guardianId, to]);
  }
  if (to !== null) {
    usedAddresses.push(to);
  }
  return { ...f, to };
}

async function book(f: Family, type: MadeType, extra: Json = {}, key: string = randomUUID()): Promise<Json> {
  const r = await send(
    office,
    '/staff/therapists/me/appointments',
    { clientId: f.clientId, guardianId: f.guardianId, bookingTypeId: type.id, mode: 'online', consentRecorded: true, start: nextSlot(), ...extra },
    key,
  );
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as Json;
}

interface Row {
  id: string;
  kind: string;
  status: string;
  revision: number;
  payload: unknown;
  last_error_code: string | null;
  attempts: number;
}

async function rows(appointmentId: string): Promise<Row[]> {
  const r = await owner.query<Row>(
    `SELECT id, kind::text AS kind, status::text AS status, appointment_revision AS revision, payload, last_error_code, attempts
     FROM lfh.notification WHERE appointment_id = $1 AND channel = 'email' ORDER BY id`,
    [appointmentId],
  );
  return r.rows;
}

async function rowOf(appointmentId: string, kind: string, revision?: number): Promise<Row> {
  const found = (await rows(appointmentId)).filter((r) => r.kind === kind && (revision === undefined || r.revision === revision));
  assert.equal(found.length, 1, `one ${kind} row`);
  return found[0]!;
}

/** Makes a reminder due now (instead of waiting days for its time). */
async function makeDue(id: string): Promise<void> {
  await owner.query('UPDATE lfh.notification SET not_before = now(), next_attempt_at = now() WHERE id = $1', [id]);
}

/** The raw message as the SMTP server got it, with quoted-printable soft breaks and `=3D` undone. */
function rawBody(index = 0): string {
  return fake.messages[index]!.raw.replace(/=\r?\n/g, '').replace(/=3D/gi, '=');
}

function header(raw: string, name: string): string {
  return new RegExp(`^${name}: (.*)$`, 'mi').exec(raw.replace(/\r/g, ''))?.[1] ?? '';
}

/** What every booking email keeps, whatever its kind (§7.8, §8.9, §8.10, §8.14). */
function assertGeneric(mail: OutgoingMail, f: Family): void {
  const preview = /display:none[^>]*>([^<]*)</.exec(mail.html)?.[1] ?? '';
  assert.ok(GENERIC_PREVIEWS.includes(preview), `the preview line is one of the generic ones: ${preview}`);
  assert.match(mail.subject, / - Love Faith Hope$/);
  for (const top of [mail.subject, preview]) {
    assert.ok(!top.includes(LINK_MARKER) && !top.includes('http'), 'no link in the subject or preview (§7.8)');
    assert.ok(!top.includes(f.firstName) && !top.includes(f.guardianName), 'no name in the subject or preview (§8.9)');
    assert.ok(!top.includes('Synthetic Service'), 'no service in the subject or preview (§8.9)');
  }
  for (const part of [mail.text, mail.html]) {
    assert.ok(!part.includes(f.firstName) && !part.includes(f.familyName), 'never the child’s name (§8.10, §8.12)');
  }
  assert.equal(mail.replyTo, CLINIC_INBOX);
  assert.doesNotMatch(mail.html, /<img|<script/i, 'no image, no tracking pixel, no script (§8.13)');
}

function hasLink(mail: OutgoingMail): boolean {
  return mail.text.includes(LINK) || mail.html.includes(LINK_MARKER) || mail.html.includes('Join on Zoom');
}

describe('booking email text without a database (design/booking-emails/spec.md)', () => {
  const base: BookingFacts = {
    kind: 'booking_confirmed',
    appointmentId: '00000000-0000-7000-8000-00000000e001',
    guardianName: 'Synthetic Guardian <b>&</b>',
    hasAccount: true,
    service: 'Synthetic Service',
    online: true,
    startsAt: new Date('2027-01-18T02:00:00Z'), // 10:00 AM Manila, a Monday
    endsAt: new Date('2027-01-18T03:00:00Z'),
    seatConfirmed: true,
    paymentRequired: false,
    cancellationReason: null,
    noticeMinutes: 24 * 60,
    linkSettingOn: true,
    zoomLink: LINK,
  };
  const site = { origin: ORIGIN, replyTo: CLINIC_INBOX };
  const now = new Date('2027-01-10T00:00:00Z');
  const email = (f: Partial<BookingFacts>): OutgoingMail => bookingEmail({ ...base, ...f }, 'family@example.invalid', site, now)!;

  it('formats dates and times in Manila time (spec §4, D5)', () => {
    assert.equal(manilaTimeRange(base.startsAt, base.endsAt), '10:00 to 11:00 AM');
    assert.equal(manilaTimeRange(new Date('2027-01-18T03:30:00Z'), new Date('2027-01-18T04:30:00Z')), '11:30 AM to 12:30 PM');
    assert.equal(manilaRelativeDay(base.startsAt, new Date('2027-01-17T23:00:00Z')), 'today', '7:00 AM Manila the same day');
    assert.equal(manilaRelativeDay(base.startsAt, new Date('2027-01-17T02:00:00Z')), 'tomorrow');
    assert.equal(manilaRelativeDay(base.startsAt, now), 'on Mon, January 18');
    assert.equal(periodWords(24 * 60), '24 hours');
    assert.equal(periodWords(48 * 60), '48 hours');
    assert.equal(periodWords(72 * 60), '3 days');
    assert.equal(periodWords(60), '1 hour');
    assert.equal(periodWords(90), '90 minutes');
    const m = email({});
    assert.match(m.text, /^Date: Monday, January 18, 2027$/m);
    assert.match(m.text, /^Time: 10:00 to 11:00 AM \(Philippine time\)$/m);
    assert.equal(m.subject, 'Your session is confirmed: Mon, January 18 - Love Faith Hope');
  });

  it('every variant: generic subject and preview, the same sentences in text and HTML, the name escaped, the tags visible', () => {
    const variants: Partial<BookingFacts>[] = [
      { kind: 'booking_received', seatConfirmed: false, paymentRequired: true, zoomLink: null },
      { kind: 'booking_received', seatConfirmed: false, paymentRequired: true, zoomLink: null, hasAccount: false },
      { kind: 'booking_received', seatConfirmed: false, zoomLink: null },
      { kind: 'booking_confirmed' },
      { kind: 'booking_confirmed', online: false, zoomLink: null, hasAccount: false },
      { kind: 'appointment_rescheduled' },
      { kind: 'appointment_rescheduled', seatConfirmed: false, paymentRequired: true, zoomLink: null },
      { kind: 'appointment_cancelled', cancellationReason: 'parent_request', zoomLink: null },
      { kind: 'appointment_cancelled', cancellationReason: 'clinic_declined', zoomLink: null, hasAccount: false },
      { kind: 'reminder' },
      { kind: 'reminder', online: false, zoomLink: null },
    ];
    for (const v of variants) {
      const m = email(v);
      const label = JSON.stringify(v);
      assert.match(m.subject, / - Love Faith Hope$/, label);
      assert.ok(!m.subject.includes('Synthetic') && !m.subject.includes('http'), label);
      const preview = /display:none[^>]*>([^<]*)</.exec(m.html)?.[1] ?? '';
      assert.ok(GENERIC_PREVIEWS.includes(preview), `${label}: preview`);
      // E1 with the name escaped in HTML, as typed in text (§7 notes: every value through escapeHtml).
      assert.match(m.text, /^Hello Synthetic Guardian <b>&<\/b>,$/m, label);
      assert.ok(m.html.includes('Hello Synthetic Guardian &lt;b&gt;&amp;&lt;/b&gt;,') && !m.html.includes('<b>&</b>'), label);
      // Same sentences, same order: every line of the text part, minus URLs and tags, is in the HTML part.
      let from = 0;
      for (const line of m.text.split('\n')) {
        const sentence = line.replace(/ \[NEEDS (CLINIC|SLP) APPROVAL\]/g, '').replace(/https?:\/\/\S+/g, '').replace(/^\d+\. /, '').trim();
        if (sentence.length < 12 || sentence.startsWith('Hello ') || /^(Service|Date|Time|How|Where|Open in portal):/.test(sentence)) {
          continue;
        }
        const piece = sentence.split(': ')[0]!.replace(/&/g, '&amp;').replace(/'/g, '&#39;');
        const at2 = m.html.indexOf(piece, from);
        assert.ok(at2 >= 0, `${label}: "${piece}" is in the HTML part, in the same order`);
        from = at2;
      }
      // Footer and sign-off on every email (E12, E15, E16, E17).
      assert.match(m.text, /Questions\? Reply to this email or message us on Messenger: https:\/\/m\.me\//, label);
      assert.match(m.text, /^Salamat po! \[NEEDS CLINIC APPROVAL\]$/m, label);
      assert.match(m.text, /You got this email because a session was booked for your family with Love Faith Hope\./, label);
      assert.ok(m.html.includes('[NEEDS CLINIC APPROVAL]'), `${label}: approval tags show in the HTML too`);
    }
  });

  it('the Zoom link: only when the caller passes one; otherwise E10a / E10b, never an empty link (spec D6)', () => {
    const withLink = email({});
    assert.ok(withLink.text.includes(`Your Zoom link:\n${LINK}`));
    assert.equal(withLink.html.split(`href="${LINK.replace(/&/g, '&amp;')}"`).length - 1, 2, 'the Join on Zoom button and the link as text, same URL');
    assert.ok(withLink.html.includes('underline">Open in portal</a>'), 'one button only: with Join on Zoom, Open in portal is a text link');
    assert.ok(email({ zoomLink: null }).html.includes('text-decoration:none">Open in portal</a>'), 'without it, Open in portal is the button');
    for (const hasAccount of [true, false]) {
      const none = email({ zoomLink: null, hasAccount });
      assert.ok(!none.text.includes('Your Zoom link') && !none.html.includes('Join on Zoom') && !/meet\//.test(none.text), 'no link block at all');
      assert.ok(
        none.text.includes(
          hasAccount
            ? 'Your Join button shows in the portal shortly before the session.'
            : "The clinic will send you the Zoom link before your session. If you don't have it by the day before, please reply to this email or message us. [NEEDS CLINIC APPROVAL]",
        ),
      );
    }
    // Received and cancelled emails never carry it, even if a link were passed by mistake.
    for (const kind of ['booking_received', 'appointment_cancelled'] as const) {
      const m = email({ kind, seatConfirmed: kind === 'booking_received' ? false : true, cancellationReason: 'other' });
      assert.ok(!hasLink(m), `${kind}: no link`);
    }
    const pending = email({ kind: 'appointment_rescheduled', seatConfirmed: false });
    assert.ok(!hasLink(pending), 'a pending seat’s changed-time email: no link (§7.9)');
    assert.ok(pending.text.includes('Once your session is confirmed, we email you the Zoom link.'));
  });

  it('a family without an account gets no portal link; with one it does (§8.10, spec D1)', () => {
    for (const kind of ['booking_received', 'booking_confirmed', 'appointment_rescheduled', 'appointment_cancelled', 'reminder'] as const) {
      const v = { kind, seatConfirmed: kind !== 'booking_received', cancellationReason: 'other' };
      const without = email({ ...v, hasAccount: false });
      assert.ok(!without.text.includes('/portal') && !without.html.includes('/portal') && !without.text.includes('Open in portal'), `${kind}: no portal`);
      const withAcc = email({ ...v, hasAccount: true });
      assert.ok(withAcc.text.includes(`${ORIGIN}/portal`), `${kind}: the portal link`);
    }
    assert.ok(email({ hasAccount: true }).text.includes(`Open in portal: ${ORIGIN}/portal/appointment?id=${base.appointmentId}`));
    const paidNoAccount = email({ kind: 'booking_received', seatConfirmed: false, paymentRequired: true, zoomLink: null, hasAccount: false });
    assert.ok(paidNoAccount.text.startsWith('Hello Synthetic Guardian <b>&</b>,\n\nThank you for reaching out to Love Faith Hope. We have booked this session for you.'), 'E23 first');
    assert.ok(paidNoAccount.text.includes('2. Send us a screenshot of your payment: reply to this email with it attached, or send it on Messenger. [NEEDS CLINIC APPROVAL]'));
    assert.ok(paidNoAccount.html.includes('<ol><li>'), 'the steps are a real list');
  });

  it('the cancelled lead follows the reason; every reason gets an email, E68 when none of the others fits (§8.1)', () => {
    const lead = (cancellationReason: string | null) => email({ kind: 'appointment_cancelled', cancellationReason, zoomLink: null }).text.split('\n\n')[1];
    assert.equal(lead('parent_request'), 'As you asked, this session is cancelled. Nothing else is needed from you.');
    assert.equal(lead('clinic_declined'), "We're sorry, the clinic could not confirm this booking, so it is cancelled. [NEEDS CLINIC APPROVAL]");
    assert.equal(lead('therapist_unavailable'), "We're sorry, the clinic had to cancel this session. [NEEDS CLINIC APPROVAL]");
    assert.equal(lead('other'), "We're sorry, the clinic had to cancel this session. [NEEDS CLINIC APPROVAL]");
    for (const reason of ['client_erased', 'class_below_minimum', 'some_future_reason', null]) {
      assert.equal(lead(reason), 'This session is cancelled.', `E68 for ${String(reason)}: neutral, says nothing about why`);
      const m = bookingEmail({ ...base, kind: 'appointment_cancelled', cancellationReason: reason, zoomLink: null }, 'x@example.invalid', site, now);
      assert.equal(m.subject, 'Your session was cancelled - Love Faith Hope');
      assert.ok(m.html.includes('<p>This session is cancelled.</p>'));
    }
  });

  it('the move / cancel notice period lines carry both tags, the clinic and the SLP (E13, E14, E73; §5.3)', () => {
    const both = '[NEEDS CLINIC APPROVAL] [NEEDS SLP APPROVAL]';
    assert.ok(email({}).text.includes(`You can do it in the portal up to 24 hours before the session. After that, please message or call us. ${both}`), 'E13');
    assert.ok(email({ hasAccount: false }).text.includes(`at least 24 hours before the session. ${both}`), 'E14');
    assert.ok(email({ kind: 'reminder' }).text.includes(`up to 24 hours before the session. ${both}`), 'E73 with an account');
    assert.ok(email({ kind: 'reminder', hasAccount: false }).text.includes(`as early as you can. ${both}`), 'E73 without one');
    assert.ok(email({}).html.includes('<span style="font-size:14px;font-weight:bold">[NEEDS SLP APPROVAL]</span>'), 'visible in the HTML part too');
    // Lines without the notice period keep the clinic tag only.
    assert.ok(!email({}).text.includes(`Salamat po! ${both}`));
  });

  it('which seat states each email still speaks of, where it goes, and "with an account"', () => {
    assert.equal(stillCurrent('booking_received', 'pending', 'pending'), true);
    assert.equal(stillCurrent('booking_received', 'confirmed', 'confirmed'), false, 'already confirmed: the confirmation says it');
    assert.equal(stillCurrent('booking_confirmed', 'confirmed', 'confirmed'), true);
    assert.equal(stillCurrent('booking_confirmed', 'cancelled', 'cancelled'), false);
    assert.equal(stillCurrent('reminder', 'confirmed', 'confirmed'), true);
    assert.equal(stillCurrent('reminder', 'confirmed', 'pending'), false);
    assert.equal(stillCurrent('appointment_rescheduled', 'pending', 'pending'), true);
    assert.equal(stillCurrent('appointment_rescheduled', 'cancelled', 'cancelled'), false);
    assert.equal(stillCurrent('appointment_cancelled', 'cancelled', 'cancelled'), true);
    assert.equal(stillCurrent('appointment_cancelled', 'confirmed', 'confirmed'), false);
    const addr = { has_login: true, account_email: 'a@example.invalid', account_status: 'active', contact_email: 'c@example.invalid' };
    assert.equal(familyAddress(addr), 'a@example.invalid', 'the account email first (DM 3.7)');
    assert.equal(familyAddress({ ...addr, account_status: 'erased' }), 'c@example.invalid');
    assert.equal(familyAddress({ ...addr, has_login: false, account_email: null }), 'c@example.invalid');
    assert.equal(familyAddress({ has_login: false, account_email: null, account_status: null, contact_email: null }), null);
    assert.equal(familyHasAccount({ has_login: true, account_role: 'parent', account_status: 'active' }), true);
    assert.equal(familyHasAccount({ has_login: true, account_role: 'parent', account_status: 'disabled' }), false);
    assert.equal(familyHasAccount({ has_login: false, account_role: null, account_status: null }), false);
  });
});

describe('booking emails through the staff API and the worker (ADR 0046 step (a))', () => {
  it('confirmed online, family with an account: one email to the account address, the Zoom link in the body only, "Open in portal"', async () => {
    const f = await family();
    const made = await book(f, plain);
    assert.deepEqual((await rows(made.id)).map((r) => [r.kind, r.status]), [
      ['booking_confirmed', 'pending'],
      ['reminder', 'pending'],
    ]);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assert.deepEqual(fake.messages[0]!.to, [f.to]);
    const mail = built[0]!;
    assertGeneric(mail, f);
    assert.equal(mail.subject.startsWith('Your session is confirmed: '), true);
    assert.ok(mail.text.includes(`Your Zoom link:\n${LINK}`), 'case 3: the link in the body');
    assert.ok(rawBody().includes(LINK), 'and in what reached the mail server');
    assert.ok(!header(fake.messages[0]!.raw, 'Subject').includes('example.invalid'), 'not in the subject header');
    assert.ok(mail.text.includes(`Hello ${f.guardianName},`), 'E1 greets the guardian by name');
    assert.ok(mail.text.includes(`Open in portal: ${ORIGIN}/portal/appointment?id=${made.id}`));
    assert.ok(mail.text.includes(`Service: ${plain.name}`));
    const r = await rowOf(made.id, 'booking_confirmed');
    assert.deepEqual([r.status, r.payload, r.attempts], ['sent', null, 1]);
    assert.equal((await rowOf(made.id, 'reminder')).status, 'pending', 'the reminder waits for its time');
  });

  it('confirmed online, family without an account: the email goes to the contact address, with the link and no portal', async () => {
    const f = await family({ account: false });
    const made = await book(f, plain);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assert.deepEqual(fake.messages[0]!.to, [f.to]);
    const mail = built[0]!;
    assertGeneric(mail, f);
    assert.ok(mail.text.includes(LINK), 'case 3: the link (ADR 0046 Decision 2: a family with no account has no portal)');
    assert.ok(!mail.text.includes('/portal') && !mail.html.includes('/portal'), 'no "Open in portal" (§8.10)');
    assert.ok(mail.text.includes('Need to move or cancel? Please reply to this email or message us at least 24 hours before the session. [NEEDS CLINIC APPROVAL] [NEEDS SLP APPROVAL]'), 'E14');
    assert.equal((await rowOf(made.id, 'booking_confirmed')).status, 'sent');
  });

  it('a family with no account and no email address: nothing sent, the row ends failed (no_address) for the clinic to see', async () => {
    const f = await family({ account: false, contact: null });
    const made = await book(f, plain);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    const r = await rowOf(made.id, 'booking_confirmed');
    assert.deepEqual([r.status, r.last_error_code, r.attempts], ['failed', 'no_address', 0]);
    assert.equal(fake.messages.length, 0);
  });

  it('the reminder (FR-36): sent when due, with the link; the timing comes from clinic_setting.reminder_offsets, not from code', async () => {
    const offsets = await owner.query<{ o: string }>("SELECT array_to_string(reminder_offsets, ',') AS o FROM lfh.clinic_setting");
    const f = await family();
    const made = await book(f, plain);
    const reminder = await owner.query<{ due: Date; start: Date; offset: string }>(
      `SELECT n.not_before AS due, lower(a.slot) AS start, n.reminder_offset::text AS offset
       FROM lfh.notification n JOIN lfh.appointment a ON a.id = n.appointment_id
       WHERE n.appointment_id = $1 AND n.kind = 'reminder' AND n.channel = 'email'`,
      [made.id],
    );
    assert.equal(reminder.rowCount, offsets.rows[0]!.o.split(',').length, 'one reminder per configured offset');
    assert.equal(reminder.rows[0]!.offset, offsets.rows[0]!.o.split(',')[0]);
    assert.equal(reminder.rows[0]!.start.getTime() - reminder.rows[0]!.due.getTime(), 24 * 3_600_000, 'due at start minus the offset (default 24 hours)');
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 }, 'only the confirmation now');
    built.length = 0;
    await makeDue((await rowOf(made.id, 'reminder')).id);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    const mail = built[0]!;
    assertGeneric(mail, f);
    assert.match(mail.subject, /^Reminder: your session on \w{3}, \w+ \d{1,2} at \d{1,2}:\d{2} PM - Love Faith Hope$/);
    assert.ok(mail.text.includes(LINK), 'case 3: the reminder of a confirmed online seat carries the link');
    assert.ok(mail.text.includes("Can't make it? Please tell us as early as you can. You can move or cancel in the portal up to 24 hours before the session. [NEEDS CLINIC APPROVAL] [NEEDS SLP APPROVAL]"));
  });

  it('case 12 / FR-39: a retried booking (same Idempotency-Key) queues one confirmation and one reminder; workers at once send each once', async () => {
    const f = await family();
    const key = randomUUID();
    const body = { clientId: f.clientId, guardianId: f.guardianId, bookingTypeId: plain.id, mode: 'online', consentRecorded: true, start: nextSlot() };
    const first = await send(office, '/staff/therapists/me/appointments', body, key);
    const again = await send(office, '/staff/therapists/me/appointments', body, key);
    assert.equal(first.status, 201);
    assert.equal(again.status, 201);
    const id = (first.body as Json).id;
    assert.equal((again.body as Json).id, id, 'one appointment');
    assert.deepEqual((await rows(id)).map((r) => r.kind).sort(), ['booking_confirmed', 'reminder'], 'one row of each (§8.3, §15.9)');
    await makeDue((await rowOf(id, 'reminder')).id);
    // Three workers on their own connections, at the same moment (§8.5: SKIP LOCKED).
    const pools = [loginPool('lfh_worker'), loginPool('lfh_worker'), loginPool('lfh_worker')];
    try {
      const results = await Promise.all(pools.map((pool) => new OutboxWorker(pool, mailerTo(fake.port), options()).runOnce()));
      assert.equal(results.reduce((n, r) => n + r.sent, 0), 2, 'the confirmation and the reminder, each once');
    } finally {
      await Promise.all(pools.map((p) => p.end()));
    }
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 0 }, 'a later pass sends nothing again');
    assert.equal(fake.messages.length, 2);
    assert.deepEqual(built.map((m) => m.subject.split(':')[0]).sort(), ['Reminder', 'Your session is confirmed']);
  });

  it('waiting for payment (§5.23): the "one step left" email, no link even with the setting on; no account: E23 and E25b', async () => {
    const f = await family({ account: false });
    const made = await book(f, paid);
    assert.deepEqual((await rows(made.id)).map((r) => r.kind), ['booking_received'], 'a pending seat gets no reminder');
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    const mail = built[0]!;
    assertGeneric(mail, f);
    assert.equal(mail.subject, 'One step left to confirm your booking - Love Faith Hope');
    assert.ok(!hasLink(mail) && !rawBody().includes(LINK_MARKER), 'case 3: never a link for a pending seat');
    assert.ok(mail.text.includes('Thank you for reaching out to Love Faith Hope. We have booked this session for you.'));
    assert.ok(mail.text.includes('Once your session is confirmed, we email you the Zoom link.'), 'E28a: setting on');
    assert.ok(!/₱|PHP \d/.test(mail.text), 'no fee amount (§14.5, §16.64)');
  });

  it('changed time (ADR 0046 amendment): a confirmed online seat gets the link again; the old reminder is replaced, not doubled', async () => {
    const f = await family();
    const made = await book(f, plain);
    await worker.runOnce();
    built.length = 0;
    fake.reset();
    const moved = await send(office, `/staff/appointments/${made.id}/move`, { start: nextSlot() });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    const all = await rows(made.id);
    assert.deepEqual(
      all.filter((r) => r.status !== 'sent').map((r) => [r.kind, r.revision, r.status]),
      [
        ['reminder', 1, 'cancelled'],
        ['appointment_rescheduled', 2, 'pending'],
        ['reminder', 2, 'pending'],
      ],
      'SKILL.md §8.4: the older revision’s reminder is cancelled and one new one queued',
    );
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    const mail = built[0]!;
    assertGeneric(mail, f);
    assert.equal(mail.subject, 'Your session has changed - Love Faith Hope');
    assert.ok(mail.text.includes('Your session is still confirmed.'));
    assert.ok(mail.text.includes(`Your Zoom link:\n${LINK}`), 'case 3: the changed-time email of a confirmed online seat carries the link');
  });

  it('changed time for a seat waiting for payment: no link, E54', async () => {
    const f = await family();
    const made = await book(f, paid);
    await worker.runOnce();
    built.length = 0;
    assert.equal((await send(office, `/staff/appointments/${made.id}/move`, { start: nextSlot() })).status, 200);
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    const mail = built[0]!;
    assert.ok(!hasLink(mail) && !rawBody().includes(LINK_MARKER), 'case 3: never for a pending seat');
    assert.ok(mail.text.includes('It is still waiting for your payment.'));
    assert.ok(!mail.text.includes('Need to move or cancel?'), 'no move / cancel line while pending');
  });

  it('cancelled: the cancellation email has no link; the pending reminder is cancelled and never sent', async () => {
    const f = await family();
    const made = await book(f, plain);
    await worker.runOnce();
    built.length = 0;
    fake.reset();
    assert.equal((await send(office, `/staff/appointments/${made.id}/cancel`, { reason: 'therapist_unavailable' })).status, 200);
    assert.equal((await rowOf(made.id, 'reminder')).status, 'cancelled');
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    const mail = built[0]!;
    assertGeneric(mail, f);
    assert.equal(mail.subject, 'Your session was cancelled - Love Faith Hope');
    assert.ok(!hasLink(mail) && !rawBody().includes(LINK_MARKER), 'case 3: never in a cancellation');
    assert.ok(mail.text.includes("We're sorry, the clinic had to cancel this session."));
    assert.ok(mail.text.includes(`Open in portal: ${ORIGIN}/portal`));
  });

  it('face-to-face: no link, the clinic address (flagged)', async () => {
    const f = await family();
    const made = await book(f, plain, { mode: 'face_to_face' });
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    const mail = built[0]!;
    assertGeneric(mail, f);
    assert.ok(!hasLink(mail), 'case 3: never for face-to-face');
    assert.match(mail.text, /^Where: .+ \[NEEDS CLINIC APPROVAL\]$/m);
    assert.match(mail.text, /^How: Face-to-face, at the clinic$/m);
    assert.equal((await rowOf(made.id, 'booking_confirmed')).status, 'sent');
  });

  it('with the setting off (§7.9) the confirmation carries no link: E10a with an account, E10b without', async () => {
    await owner.query('UPDATE lfh.clinic_setting SET email_includes_meeting_link = false');
    try {
      const withAccount = await family();
      const without = await family({ account: false });
      await book(withAccount, plain);
      await book(without, plain);
      assert.deepEqual(await worker.runOnce(), { sent: 2, failed: 0, retries: 0, cancelled: 0 });
      for (const mail of built) {
        assert.ok(!hasLink(mail), 'case 3: no link with the setting off');
      }
      assert.ok(fake.messages.every((m) => !m.raw.includes(LINK_MARKER)));
      const byTo = new Map(built.map((m) => [m.to, m]));
      assert.ok(byTo.get(withAccount.to!)!.text.includes('Your Join button shows in the portal shortly before the session.'));
      assert.ok(byTo.get(without.to!)!.text.includes('The clinic will send you the Zoom link before your session.'));
    } finally {
      await owner.query('UPDATE lfh.clinic_setting SET email_includes_meeting_link = true');
    }
  });

  it('a therapist with no Zoom link set: the setting is on but no link comes back, so E10a / E10b (spec D6)', async () => {
    await owner.query('DELETE FROM lfh.meeting_link WHERE therapist_id = $1', [staff.therapistId]);
    try {
      const f = await family({ account: false });
      await book(f, plain);
      assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
      assert.ok(!hasLink(built[0]!) && !built[0]!.text.includes('Your Zoom link'));
      assert.ok(built[0]!.text.includes("The clinic will send you the Zoom link before your session. If you don't have it by the day before"));
    } finally {
      await setUsualLink(owner, staff, LINK);
    }
  });

  it('an email whose state moved on, whose revision is old, that is a day late, or whose session began is not sent', async () => {
    const f = await family();
    const made = await book(f, plain);
    await worker.runOnce();
    built.length = 0;
    fake.reset();
    // A "received" email for a seat that is already confirmed (made on the owner login, as a stray trigger would).
    const stale = await owner.query<{ id: string }>(
      `INSERT INTO lfh.notification (kind, channel, recipient_guardian_id, appointment_id, appointment_revision, participant_id)
       SELECT 'booking_received', 'email', p.guardian_id, p.appointment_id, a.revision, p.id
       FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id WHERE p.appointment_id = $1 RETURNING id`,
      [made.id],
    );
    // The reminder, due more than 24 hours ago and never tried.
    const reminder = await rowOf(made.id, 'reminder');
    await owner.query(
      "UPDATE lfh.notification SET created_at = now() - interval '26 hours', not_before = now() - interval '25 hours', next_attempt_at = now() WHERE id = $1",
      [reminder.id],
    );
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 2 });
    assert.equal((await rows(made.id)).find((r) => r.id === stale.rows[0]!.id)!.status, 'cancelled');
    assert.equal((await rowOf(made.id, 'reminder')).status, 'cancelled', 'not sent a day late');

    // An old revision still pending (the trigger cancels them; a row reset by hand stands for a race): superseded.
    assert.equal((await send(office, `/staff/appointments/${made.id}/move`, { start: nextSlot() })).status, 200);
    await owner.query("UPDATE lfh.notification SET status = 'pending' WHERE id = $1", [reminder.id]);
    await owner.query("UPDATE lfh.notification SET not_before = now(), next_attempt_at = now() WHERE id = $1", [reminder.id]);
    const r = await worker.runOnce();
    assert.equal(r.cancelled, 1, 'the revision-1 reminder is skipped (§8.4)');
    assert.equal(r.sent, 1, 'the changed-time email goes');
    assert.equal(fake.messages.length, 1);
    assert.equal(built[0]!.subject, 'Your session has changed - Love Faith Hope');

    // The session has begun: a changed-time email queued for it is not sent.
    built.length = 0;
    await owner.query(
      `UPDATE lfh.appointment SET slot = tstzrange(date_trunc('minute', now()) - interval '5 minutes', date_trunc('minute', now()) + interval '55 minutes')
       WHERE id = $1`,
      [made.id],
    );
    const begun = await worker.runOnce();
    assert.deepEqual([begun.sent, begun.cancelled], [0, 1], 'too late: cancelled');
    assert.equal(built.length, 0);
  });

  it('every cancellation is emailed (§8.1): a reason with no lead of its own gets E68; an erased family has no address', async () => {
    // A family that can still be reached: the email goes, with the neutral lead.
    const f = await family();
    const made = await book(f, plain);
    await worker.runOnce();
    await owner.query(
      "UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'client_erased', cancelled_at = now() WHERE id = $1",
      [made.id],
    );
    built.length = 0;
    fake.reset();
    assert.deepEqual(await worker.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assert.equal((await rowOf(made.id, 'appointment_cancelled')).status, 'sent');
    assert.ok(built[0]!.text.includes('\n\nThis session is cancelled.\n\n'), 'E68');

    // An erased family (as lfh.anonymise_family() leaves it: no account, no contact email): nothing can be sent,
    // and the row ends failed with no_address. (anonymise_family() itself also cancels the family's pending rows.)
    const gone = await family({ account: false });
    const goneMade = await book(gone, plain);
    await worker.runOnce();
    await owner.query("UPDATE lfh.guardian SET contact_email = NULL, full_name = 'Erased guardian', anonymised_at = now() WHERE id = $1", [gone.guardianId]);
    await owner.query(
      "UPDATE lfh.appointment SET status = 'cancelled', cancellation_reason = 'client_erased', cancelled_at = now() WHERE id = $1",
      [goneMade.id],
    );
    fake.reset();
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    const r = await rowOf(goneMade.id, 'appointment_cancelled');
    assert.deepEqual([r.status, r.last_error_code, r.attempts], ['failed', 'no_address', 0]);
    assert.equal(fake.messages.length, 0);
  });

  it('§8.15: a confirmation, changed-time or cancellation email past its 24 hours ends failed (expired), tried or not; a reminder ends cancelled', async () => {
    const f = await family();
    const made = await book(f, plain);
    /** Due 25 hours ago and never tried. */
    const dayLate = (id: string) =>
      owner.query("UPDATE lfh.notification SET created_at = now() - interval '26 hours', not_before = now() - interval '25 hours', next_attempt_at = now() WHERE id = $1", [id]);
    await dayLate((await rowOf(made.id, 'booking_confirmed')).id);
    await dayLate((await rowOf(made.id, 'reminder')).id);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 1 });
    const confirmation = await rowOf(made.id, 'booking_confirmed');
    assert.deepEqual([confirmation.status, confirmation.last_error_code, confirmation.attempts], ['failed', 'expired', 0], 'never tried, still failed');
    assert.equal((await rowOf(made.id, 'reminder')).status, 'cancelled');

    assert.equal((await send(office, `/staff/appointments/${made.id}/move`, { start: nextSlot() })).status, 200);
    await dayLate((await rowOf(made.id, 'appointment_rescheduled')).id);
    await owner.query("UPDATE lfh.notification SET status = 'cancelled' WHERE appointment_id = $1 AND kind = 'reminder' AND status = 'pending'", [made.id]);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    assert.equal((await rowOf(made.id, 'appointment_rescheduled')).last_error_code, 'expired');

    assert.equal((await send(office, `/staff/appointments/${made.id}/cancel`, { reason: 'therapist_unavailable' })).status, 200);
    await dayLate((await rowOf(made.id, 'appointment_cancelled')).id);
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    const cancelRow = await rowOf(made.id, 'appointment_cancelled');
    assert.deepEqual([cancelRow.status, cancelRow.last_error_code], ['failed', 'expired']);
    assert.equal(fake.messages.length, 0);
  });

  it('an expired row that is no longer current (a "received" email for a seat now confirmed) ends cancelled, not on the failed list', async () => {
    const f = await family();
    const made = await book(f, plain);
    await worker.runOnce();
    const stale = await owner.query<{ id: string }>(
      `INSERT INTO lfh.notification (kind, channel, recipient_guardian_id, appointment_id, appointment_revision, participant_id,
                                     created_at, not_before, next_attempt_at)
       SELECT 'booking_received', 'email', p.guardian_id, p.appointment_id, a.revision, p.id,
              now() - interval '26 hours', now() - interval '26 hours', now()
       FROM lfh.appointment_participant p JOIN lfh.appointment a ON a.id = p.appointment_id WHERE p.appointment_id = $1 RETURNING id`,
      [made.id],
    );
    fake.reset();
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 1 });
    const r = (await rows(made.id)).find((x) => x.id === stale.rows[0]!.id)!;
    assert.deepEqual([r.status, r.last_error_code, r.attempts], ['cancelled', null, 0], 'out of date first: not failed, not expired');
    assert.equal(fake.messages.length, 0);
  });

  it('SMTP 4xx: retried on the §8.6 schedule; 5xx: failed at once, kept for the failed list', async () => {
    const f = await family();
    const made = await book(f, plain);
    fake.reply = { rcpt: '451 4.7.1 synthetic-reply-booking greylisted {to}' };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 0, retries: 1, cancelled: 0 });
    const r = await rowOf(made.id, 'booking_confirmed');
    assert.deepEqual([r.status, r.last_error_code, r.attempts], ['pending', 'smtp_451', 1]);
    await owner.query('UPDATE lfh.notification SET next_attempt_at = now() WHERE id = $1', [r.id]);
    fake.reply = { rcpt: '550 5.1.1 synthetic-reply-booking no such mailbox {to}' };
    assert.deepEqual(await worker.runOnce(), { sent: 0, failed: 1, retries: 0, cancelled: 0 });
    const failed = await rowOf(made.id, 'booking_confirmed');
    assert.deepEqual([failed.status, failed.last_error_code, failed.attempts], ['failed', 'smtp_550', 2]);
  });

  it('staging list (ADR 0043): an unlisted family is never emailed (cancelled); a listed address is sent', async () => {
    const listed = new OutboxWorker(workerPool, mailerTo(fake.port), options([LISTED]));
    const other = await family();
    const made = await book(other, plain);
    const logsFrom = server.logs.length;
    assert.deepEqual(await listed.runOnce(), { sent: 0, failed: 0, retries: 0, cancelled: 1 });
    assert.equal(fake.messages.length, 0, 'nothing reached the mail server');
    const r = await rowOf(made.id, 'booking_confirmed');
    assert.deepEqual([r.status, r.attempts], ['cancelled', 0]);
    assert.ok(server.logs.slice(logsFrom).some((l) => l.includes('"reason":"not_on_staging_list"')));

    const onList = await family({ account: false, contact: LISTED });
    await book(onList, plain);
    assert.deepEqual(await listed.runOnce(), { sent: 1, failed: 0, retries: 0, cancelled: 0 });
    assert.deepEqual(fake.messages[0]!.to, [LISTED]);
  });

  it('§8.7: the stats count due rows only and report reminders more than 30 minutes late', async () => {
    const f = await family();
    const made = await book(f, plain);
    const before = await worker.stats();
    assert.equal(before.unsent, 1, 'the confirmation is due; the reminder (days ahead) is not counted');
    await worker.runOnce();
    await owner.query(
      "UPDATE lfh.notification SET created_at = now() - interval '2 days', not_before = now() - interval '31 minutes' WHERE id = $1",
      [(await rowOf(made.id, 'reminder')).id],
    );
    const late = await worker.stats();
    assert.equal(late.lateReminders, 1);
    assert.ok(late.oldestUnsentSeconds >= 31 * 60, 'due 31 minutes ago, though queued two days ago');
    assert.ok(late.oldestUnsentSeconds < 2 * 86_400, 'counted from when it was due, not when it was queued');
  });
});

// Runs last in this file: it searches everything the tests above wrote.
describe('permission case 14 for booking emails', () => {
  it('no log line, outbox row, error code or subject holds an address, a name, a child, a service or the Zoom link', async () => {
    assert.ok(usedAddresses.length > 10 && childNames.length > 20, 'the tests above ran');
    const logText = server.logs.join('\n');
    assert.ok(logText.includes('"event":"outbox.sent"') && logText.includes('"event":"outbox.cancelled"'));
    const outbox = await owner.query<{ row: string }>(
      `SELECT to_jsonb(n)::text AS row FROM lfh.notification n WHERE kind = ANY($1::lfh.notification_kind[])`,
      [BOOKING_EMAIL_KINDS],
    );
    assert.ok(outbox.rowCount! > 20);
    const payloads = await owner.query(`SELECT 1 FROM lfh.notification WHERE kind = ANY($1::lfh.notification_kind[]) AND payload IS NOT NULL`, [BOOKING_EMAIL_KINDS]);
    assert.equal(payloads.rowCount, 0, 'no booking row ever holds a payload (§7.8, §8.8)');
    const errors = await owner.query<{ c: string }>(
      `SELECT DISTINCT last_error_code AS c FROM lfh.notification WHERE kind = ANY($1::lfh.notification_kind[]) AND last_error_code IS NOT NULL`,
      [BOOKING_EMAIL_KINDS],
    );
    for (const { c } of errors.rows) {
      assert.match(c, /^(smtp_\d{3}|no_address|expired)$/);
    }
    const changes = await owner.query<{ row: string }>(
      "SELECT coalesce(old_row::text, '') || coalesce(new_row::text, '') AS row FROM audit.change_log WHERE table_name IN ('notification', 'meeting_link')",
    );
    const places: [string, string][] = [
      ['API logs', logText],
      ['the outbox', outbox.rows.map((r) => r.row).join('\n')],
      ['the change log', changes.rows.map((r) => r.row).join('\n')],
    ];
    for (const [where, text] of places) {
      assert.ok(!text.includes(LINK_MARKER) && !text.includes('booking-emails-7731'), `${where} hold the Zoom link (§7.8)`);
      assert.ok(!text.includes('synthetic-reply-booking'), `${where} hold SMTP reply text`);
      for (const address of usedAddresses) {
        assert.ok(!text.includes(address), `${where} hold an address (${address.slice(0, 6)}…)`);
      }
      for (const name of [...childNames, ...guardianNames]) {
        assert.ok(!text.includes(name), `${where} hold a name`);
      }
    }
    assert.doesNotMatch(logText, /Synthetic Service/, 'no service name in the logs');
  });
});
