import { CLINIC, MESSENGER_URL } from '../clinic.js';
import type { OutgoingMail } from '../mail/mailer.js';
import { PREVIEW_STYLE, STYLE, escapeHtml } from './code-emails.js';
import { manilaRelativeDay, manilaShortDate, manilaTime, manilaTimeRange, manilaWeekdayDate, periodWords } from './manila-time.js';

// The booking emails (ADR 0046 Decision 4 step (a); SKILL.md §7.8-7.10, §8.1, §8.9, §8.10, §8.12, §8.14).
// Wording: design/booking-emails/spec.md, strings E1-E75, word for word. Every string waits for the clinic's
// wording approval (SKILL.md §16.32); nothing here is approved. Strings the spec tags `NEEDS CLINIC APPROVAL` or
// `NEEDS SLP APPROVAL` carry the tag in the email itself, after the sentence, so a draft can never be mistaken
// for approved text (SKILL.md §14.1; CLAUDE.md Definition of Done). The tag is removed string by string when the
// clinic approves it.
//
// Rules the text keeps whatever the wording becomes:
//   - the subject and the preview line are generic: a date or time at most, never the child, the service, the
//     therapist or the Zoom link (§7.8, §8.9);
//   - no child's name and no health detail anywhere (§8.10): the worker can't read a child at all (DM 1.9, 4.6);
//   - the Zoom link only in the body, only when the caller passes one, which the worker gets at send time from
//     lfh.meeting_link_for_notification() and never stores (§7.9, §7.10); otherwise E10a / E10b, never an empty
//     link (spec D6);
//   - "Open in portal" only for a family with an account (§8.10);
//   - Reply-To is the clinic inbox (§8.14); no image, no tracking pixel (§8.13).
// Values the clinic has not given (directions, arrival note, what to bring, fees, payment details) are left out
// rather than invented (spec §3: optional lines are left out when empty; E24a until §16.64).

/** The booking kinds this build sends: the ones the database queues for a single-client booking (migration 0006). */
export const BOOKING_EMAIL_KINDS = [
  'booking_received',
  'booking_confirmed',
  'appointment_rescheduled',
  'appointment_cancelled',
  'reminder',
] as const;

export type BookingEmailKind = (typeof BOOKING_EMAIL_KINDS)[number];

export function isBookingEmailKind(kind: string): kind is BookingEmailKind {
  return (BOOKING_EMAIL_KINDS as readonly string[]).includes(kind);
}

/** The kinds whose email may carry the Zoom link (§7.9; ADR 0046 amendment). The database decides per row. */
export const LINK_KINDS: readonly BookingEmailKind[] = ['booking_confirmed', 'reminder', 'appointment_rescheduled'];

/** What the worker read at send time for one outbox row (only columns it is granted, DM 4.6). */
export interface BookingFacts {
  readonly kind: BookingEmailKind;
  readonly appointmentId: string;
  /** The guardian's name, for the greeting only (§16.15); null or blank gives "Hello,". */
  readonly guardianName: string | null;
  /** The guardian is linked to an active parent account (spec D1). */
  readonly hasAccount: boolean;
  /** The booking type's display name ({service}). */
  readonly service: string;
  readonly online: boolean;
  readonly startsAt: Date;
  readonly endsAt: Date;
  /** The seat's status now. */
  readonly seatConfirmed: boolean;
  readonly paymentRequired: boolean;
  readonly cancellationReason: string | null;
  /** booking_type.cancel_window in whole minutes ({notice_period}). */
  readonly noticeMinutes: number;
  /** clinic_setting.email_includes_meeting_link, read now. */
  readonly linkSettingOn: boolean;
  /** From lfh.meeting_link_for_notification() at send time; null when it gave none. Never stored. */
  readonly zoomLink: string | null;
  /**
   * A cancelled AAC Screening whose request went back to waiting (E67a; ADR 0052 O9). Read from the request's ID,
   * status and earlier appointment only (DM 1.7). Left out = false.
   */
  readonly aacRebook?: boolean;
}

export interface BookingSite {
  /** PUBLIC_ORIGIN, e.g. https://example.test, for the portal and "how to prepare" links. */
  readonly origin: string;
  /** The clinic inbox (§8.14). */
  readonly replyTo: string;
}

// ---- the building blocks: each renders the same words, in the same order, as text and as HTML (spec §7) ------

type Flag = 'NEEDS CLINIC APPROVAL' | 'NEEDS SLP APPROVAL';
const CLINIC_OK: Flag = 'NEEDS CLINIC APPROVAL';

interface Line {
  readonly text: string;
  readonly flag?: Flag;
  /** A second tag on the same sentence (the notice period also needs the SLP, SKILL.md §5.3). */
  readonly also?: Flag;
}

export type Block =
  | { readonly t: 'p'; readonly lines: readonly Line[] }
  | { readonly t: 'details'; readonly heading?: string; readonly rows: readonly (readonly [string, string, Flag?])[] }
  | { readonly t: 'zoom'; readonly url: string }
  | { readonly t: 'link'; readonly before: string; readonly label: string; readonly url: string; readonly after?: string }
  | { readonly t: 'portal'; readonly lead: string; readonly url: string; readonly button: boolean }
  | { readonly t: 'button'; readonly label: string; readonly url: string; readonly flag?: Flag }
  | { readonly t: 'steps'; readonly intro: string; readonly items: readonly Line[] };

export const para = (...lines: (string | Line)[]): Block => ({ t: 'p', lines: lines.map((l) => (typeof l === 'string' ? { text: l } : l)) });
export const flagged = (text: string, flag: Flag = CLINIC_OK): Line => ({ text, flag });
/** A line that shows the move / cancel notice period (E13, E14, E73): the clinic and the SLP approve it (§5.3). */
const noticeFlagged = (text: string): Line => ({ text, flag: CLINIC_OK, also: 'NEEDS SLP APPROVAL' });

const BUTTON_STYLE =
  'display:block;max-width:320px;background:#4A6463;color:#ffffff;font-size:16px;font-weight:bold;line-height:20px;padding:14px 24px;border-radius:8px;text-align:center;text-decoration:none';
const DETAILS_STYLE = 'background:#C7D8DA;color:#315166;border-radius:8px;padding:16px;margin:16px 0;width:100%;border-collapse:separate';
const TH_STYLE = 'text-align:left;vertical-align:top;padding:2px 12px 2px 0;font-weight:bold';
const LINK_STYLE = 'color:#315166;text-decoration:underline';
const FLAG_STYLE = 'font-size:14px;font-weight:bold';

function tagsOf(line: Line): Flag[] {
  return [line.flag, line.also].filter((f): f is Flag => f !== undefined);
}

function lineText(line: Line): string {
  return [line.text, ...tagsOf(line).map((f) => `[${f}]`)].join(' ');
}

function lineHtml(line: Line): string {
  return [escapeHtml(line.text), ...tagsOf(line).map((f) => `<span style="${FLAG_STYLE}">[${f}]</span>`)].join(' ');
}

function anchor(url: string, label: string, style = LINK_STYLE): string {
  return `<a href="${escapeHtml(url)}" style="${style}">${escapeHtml(label)}</a>`;
}

function blockText(b: Block): string {
  switch (b.t) {
    case 'p':
      return b.lines.map(lineText).join('\n');
    case 'details': {
      const rows = b.rows.map(([label, value, flag]) => `${label} ${flag ? `${value} [${flag}]` : value}`);
      return (b.heading ? [b.heading, ...rows] : rows).join('\n');
    }
    case 'zoom':
      return `Your Zoom link:\n${b.url}`;
    case 'link':
      return `${b.before}${b.url}${b.after ?? ''}`;
    case 'portal':
      return `${b.lead}\nOpen in portal: ${b.url}`;
    case 'button':
      return lineText({ text: `${b.label}: ${b.url}`, flag: b.flag });
    case 'steps':
      return [b.intro, ...b.items.map((item, i) => `${i + 1}. ${lineText(item)}`)].join('\n');
  }
}

function blockHtml(b: Block): string {
  switch (b.t) {
    case 'p':
      return `<p>${b.lines.map(lineHtml).join('<br>')}</p>`;
    case 'details': {
      const rows = b.rows
        .map(([label, value, flag]) => `<tr><th scope="row" style="${TH_STYLE}">${escapeHtml(label)}</th><td>${lineHtml({ text: value, flag })}</td></tr>`)
        .join('');
      const heading = b.heading ? `<p style="margin-bottom:0">${escapeHtml(b.heading)}</p>` : '';
      return `${heading}<table role="presentation" style="${DETAILS_STYLE}">${rows}</table>`;
    }
    case 'zoom':
      // The button and the full link as text under it, same URL, so it can be copied if a mail app strips the
      // button's styles (spec §7). No wrapped or shortened link (§16.39).
      return (
        `<p>Your Zoom link:</p><p>${anchor(b.url, 'Join on Zoom', BUTTON_STYLE)}</p>` +
        `<p style="word-break:break-all">${anchor(b.url, b.url)}</p>`
      );
    case 'link':
      return `<p>${escapeHtml(b.before)}${anchor(b.url, b.label)}${escapeHtml(b.after ?? '')}</p>`;
    case 'portal':
      return b.button
        ? `<p>${escapeHtml(b.lead)}</p><p>${anchor(b.url, 'Open in portal', BUTTON_STYLE)}</p>`
        : `<p>${escapeHtml(b.lead)} ${anchor(b.url, 'Open in portal')}</p>`;
    case 'button':
      return `<p>${anchor(b.url, b.label, BUTTON_STYLE)}</p>${b.flag ? `<p><span style="${FLAG_STYLE}">[${b.flag}]</span></p>` : ''}`;
    case 'steps':
      return `<p style="margin-bottom:0">${escapeHtml(b.intro)}</p><ol>${b.items.map((item) => `<li>${lineHtml(item)}</li>`).join('')}</ol>`;
  }
}

export function assemble(to: string, site: BookingSite, subject: string, preview: string, blocks: readonly Block[]): OutgoingMail {
  const text = blocks.map(blockText).join('\n\n');
  const html = `<div style="${STYLE};max-width:640px"><div style="${PREVIEW_STYLE}">${escapeHtml(preview)}</div>${blocks.map(blockHtml).join('')}</div>`;
  return { to, replyTo: site.replyTo, subject, text, html };
}

// ---- the strings (spec §5 and §6) ---------------------------------------------------------------------------

export const SUFFIX = ` - ${CLINIC.shortName}`;

/** E1. */
export function greeting(name: string | null): Block {
  const clean = (name ?? '').replace(/\p{Cc}+/gu, ' ').trim();
  return para(clean.length > 0 ? `Hello ${clean},` : 'Hello,');
}

/** E2 (+E3/E4, E5): the details block. `withPlace` false for a cancelled session (E65). */
function details(f: BookingFacts, opts: { heading?: string; withPlace: boolean }): Block {
  const rows: (readonly [string, string, Flag?])[] = [
    ['Service:', f.service],
    ['Date:', manilaWeekdayDate(f.startsAt)],
    ['Time:', `${manilaTimeRange(f.startsAt, f.endsAt)} (Philippine time)`],
    ['How:', f.online ? 'Online, by Zoom' : 'Face-to-face, at the clinic'],
  ];
  if (!f.online && opts.withPlace) {
    // E5: {directions_note} is left out: no such setting exists yet (spec §3, "line left out when empty").
    rows.push(['Where:', CLINIC.address, CLINIC_OK]);
  }
  return { t: 'details', heading: opts.heading, rows };
}

/** E9. */
function prepare(site: BookingSite): Block {
  return { t: 'link', before: 'First time online with us? See how to get ready: ', label: 'How to prepare for an online session', url: `${site.origin}/prepare-online` };
}

/** E10a / E10b: the session is confirmed and online, but no link was returned (setting off, or no link set). */
function noLink(f: BookingFacts): Block {
  return f.hasAccount
    ? para('Your Join button shows in the portal shortly before the session.')
    : para(flagged("The clinic will send you the Zoom link before your session. If you don't have it by the day before, please reply to this email or message us."));
}

/** E46 / E56a / E56b / E74: the online block of a confirmed seat. */
function confirmedOnline(f: BookingFacts, site: BookingSite): Block[] {
  if (f.zoomLink !== null) {
    return [
      { t: 'zoom', url: f.zoomLink },
      para(
        flagged(`Open the link a few minutes before ${manilaTime(f.startsAt)}. The therapist will let you in from the Zoom waiting room.`),
        flagged("Please keep this link within your family. Don't post or forward it."),
      ),
      prepare(site),
    ];
  }
  return [noLink(f), prepare(site)];
}

/** E28a / E28b (and E33's "Once it is confirmed" wording): the online block of a pending seat. Never a link. */
function pendingOnline(f: BookingFacts, site: BookingSite, it: 'your session' | 'it'): Block[] {
  const subject = it === 'it' ? 'it is' : 'your session is';
  let line: Block;
  if (f.linkSettingOn) {
    line = para(`Once ${subject} confirmed, we email you the Zoom link.`);
  } else if (f.hasAccount) {
    line = para(`Once ${subject} confirmed, your Join button shows in the portal shortly before the session.`);
  } else {
    line = noLink(f);
  }
  return [line, prepare(site)];
}

/** E11: "Open in portal" for a family with an account; a text link when the email already has a Join on Zoom button. */
function portal(f: BookingFacts, site: BookingSite): Block[] {
  if (!f.hasAccount) {
    return [];
  }
  return [
    {
      t: 'portal',
      lead: 'You can see this session in your portal.',
      url: `${site.origin}/portal/appointment?id=${encodeURIComponent(f.appointmentId)}`,
      button: f.zoomLink === null,
    },
  ];
}

/** E13 / E14. */
function moveOrCancel(f: BookingFacts): Block {
  const period = noticeWords(f);
  return f.hasAccount
    ? para(noticeFlagged(`Need to move or cancel? You can do it in the portal up to ${period} before the session. After that, please message or call us.`))
    : para(noticeFlagged(`Need to move or cancel? Please reply to this email or message us at least ${period} before the session.`));
}

const WHY_BOOKING = para(
  `You got this email because a session was booked for your family with ${CLINIC.shortName}. If you don't know about this booking, please reply and tell us.`,
);

/** E12, E15, E16 and the last line: E17 for a booking email, E84 for a child link email. */
export function ending(why: Block = WHY_BOOKING): Block[] {
  return [
    { t: 'link', before: 'Questions? Reply to this email or message us on Messenger: ', label: 'Message us on Messenger', url: MESSENGER_URL },
    para(flagged('Salamat po!'), CLINIC.name),
    para(CLINIC.name, flagged(CLINIC.address), flagged(`Call: ${CLINIC.phoneDisplay}`), flagged(`Messenger: ${MESSENGER_URL}`)),
    why,
  ];
}

/** {notice_period}: the booking type's move / cancel window as words (FR-27; NEEDS CLINIC APPROVAL and NEEDS SLP APPROVAL, §5.3). */
function noticeWords(f: BookingFacts): string {
  return periodWords(f.noticeMinutes);
}

/** E23: the first line for a family with no account, whom the clinic booked (ADR 0046 Decision 1). */
function bookedForYou(f: BookingFacts): Block[] {
  return f.hasAccount ? [] : [para(`Thank you for reaching out to ${CLINIC.shortName}. We have booked this session for you.`)];
}

// ---- the emails -------------------------------------------------------------------------------------------------

/** 6.1 Waiting for payment (`booking_received`, `payment_required`). */
function waitingForPayment(f: BookingFacts, to: string, site: BookingSite): OutgoingMail {
  const blocks: Block[] = [
    greeting(f.guardianName),
    ...bookedForYou(f),
    para('Your session is booked, but it is not confirmed yet. It is waiting for your payment.'),
    details(f, { withPlace: true }),
    {
      t: 'steps',
      intro: 'To confirm it:',
      items: [
        // E24 with E24a ({payment_how} until §16.64: no amount and no account details, §14.5).
        flagged(`Pay the ${f.service} fee by GCash or bank transfer. The clinic will send you the amount and how to pay.`),
        f.hasAccount
          ? { text: 'Upload a screenshot of your payment in the portal.' }
          : flagged('Send us a screenshot of your payment: reply to this email with it attached, or send it on Messenger.'),
        flagged('We check your payment and email you when your session is confirmed.'),
      ],
    },
    para(
      flagged('Please send it before your session.'),
      flagged('We will only ask you for the payment screenshot. Never send anyone your GCash PIN or the one-time code (OTP) sent to your phone.'),
    ),
    ...(f.online ? pendingOnline(f, site, 'your session') : []),
    ...portal(f, site),
    ...ending(),
  ];
  return assemble(to, site, `One step left to confirm your booking${SUFFIX}`, 'Send us your payment screenshot to confirm your session.', blocks);
}

/** 6.2 Booking received, waiting for the clinic (`booking_received`, no payment). */
function waitingForClinic(f: BookingFacts, to: string, site: BookingSite): OutgoingMail {
  const blocks: Block[] = [
    greeting(f.guardianName),
    ...bookedForYou(f),
    para(flagged('Thank you, we got your booking. It is not confirmed yet: the clinic checks it and emails you when it is confirmed.')),
    details(f, { withPlace: true }),
    ...(f.online ? pendingOnline(f, site, 'it') : []),
    ...portal(f, site),
    ...ending(),
  ];
  return assemble(to, site, `We got your booking${SUFFIX}`, 'The clinic will check it and confirm by email.', blocks);
}

/** 6.3 Confirmed (`booking_confirmed`). */
function confirmed(f: BookingFacts, to: string, site: BookingSite): OutgoingMail {
  const blocks: Block[] = [
    greeting(f.guardianName),
    para('Your session is confirmed. Here are the details.', ...(f.paymentRequired ? [flagged('We received your payment. Thank you!')] : [])),
    details(f, { withPlace: true }),
    // Face-to-face: E44 {arrival_note} and E45 {assessment_bring_note} are left out until the clinic and the SLP
    // write them (spec C5; E45 NEEDS SLP APPROVAL).
    ...(f.online ? confirmedOnline(f, site) : []),
    ...portal(f, site),
    moveOrCancel(f),
    ...ending(),
  ];
  const preview = f.online ? 'Here are the date, time and how to join.' : 'Here are the date, time and place.';
  return assemble(to, site, `Your session is confirmed: ${manilaShortDate(f.startsAt)}${SUFFIX}`, preview, blocks);
}

/** 6.4 Changed (`appointment_rescheduled`): the current details only (the worker never reads the old ones). */
function changed(f: BookingFacts, to: string, site: BookingSite): OutgoingMail {
  let status: Block;
  if (f.seatConfirmed) {
    status = para('Your session is still confirmed.');
  } else if (f.paymentRequired) {
    status = para(flagged('It is still waiting for your payment. Please send your payment screenshot before the session, as in our earlier email.'));
  } else {
    status = para(flagged("It is still waiting for the clinic to confirm it. We'll email you when it is confirmed."));
  }
  let online: Block[] = [];
  if (f.online) {
    online = f.seatConfirmed ? confirmedOnline(f, site) : pendingOnline(f, site, 'your session');
  }
  const blocks: Block[] = [
    greeting(f.guardianName),
    para('Your session has changed. Here are the new details. Please use these from now on.'),
    status,
    details(f, { withPlace: true }),
    ...online,
    ...portal(f, site),
    ...(f.seatConfirmed ? [moveOrCancel(f)] : []),
    ...ending(),
  ];
  return assemble(to, site, `Your session has changed${SUFFIX}`, 'Here are the new details of your session.', blocks);
}

/** 6.5 Cancelled (`appointment_cancelled`). Never a link. */
function cancelled(f: BookingFacts, to: string, site: BookingSite): OutgoingMail {
  let lead: Block;
  if (f.cancellationReason === 'parent_request') {
    lead = para('As you asked, this session is cancelled. Nothing else is needed from you.');
  } else if (f.cancellationReason === 'clinic_declined') {
    lead = para(flagged("We're sorry, the clinic could not confirm this booking, so it is cancelled."));
  } else if (f.cancellationReason === 'therapist_unavailable' || f.cancellationReason === 'other') {
    lead = para(flagged("We're sorry, the clinic had to cancel this session."));
  } else {
    // E68: client_erased, class_below_minimum, or any reason not listed. Neutral: says nothing about why.
    lead = para('This session is cancelled.');
  }
  const next: Block[] =
    f.hasAccount && f.aacRebook === true
      ? [
          // E67a, in place of E67: the screening request waits again (no ID in the address).
          para(
            flagged(
              'The clinic will call or message you to agree a new time for the screening. If you no longer need it, you can withdraw the request in your portal.',
            ),
          ),
          { t: 'button', label: 'Open in portal', url: `${site.origin}/portal/children` },
        ]
      : f.hasAccount
        ? [{ t: 'portal', lead: 'To book another time, open the portal or message us.', url: `${site.origin}/portal`, button: true }]
        : [para("To book another time, reply to this email or message us. We'll help you find one.")];
  const blocks: Block[] = [
    greeting(f.guardianName),
    lead,
    details(f, { heading: 'Cancelled session:', withPlace: false }),
    ...(f.paymentRequired
      ? [para(flagged('If you already paid for this session, please message us about your payment. Refunds are handled by the clinic.'))]
      : []),
    ...next,
    ...ending(),
  ];
  return assemble(to, site, `Your session was cancelled${SUFFIX}`, 'Here are the details and what to do next.', blocks);
}

/** 6.6 Reminder (`reminder`). */
function reminder(f: BookingFacts, to: string, site: BookingSite, now: Date): OutgoingMail {
  const relative = manilaRelativeDay(f.startsAt, now);
  const period = noticeWords(f);
  const cantMakeIt = f.hasAccount
    ? para(noticeFlagged(`Can't make it? Please tell us as early as you can. You can move or cancel in the portal up to ${period} before the session.`))
    : para(noticeFlagged("Can't make it? Please reply to this email or message us as early as you can."));
  const blocks: Block[] = [
    greeting(f.guardianName),
    para(`This is a reminder of your session ${relative}.`),
    details(f, { withPlace: true }),
    // Face-to-face: E75 is E44 {arrival_note}, left out until the clinic writes it.
    ...(f.online ? confirmedOnline(f, site) : []),
    ...portal(f, site),
    cantMakeIt,
    ...ending(),
  ];
  const preview = f.online ? 'Here are the details and how to join.' : 'Here are the details and where to go.';
  return assemble(to, site, `Reminder: your session ${relative} at ${manilaTime(f.startsAt)}${SUFFIX}`, preview, blocks);
}

/**
 * The email for one booking outbox row. Every cancellation is emailed, whatever the reason (§8.1). `now` is the send time
 * ({relative_day}). The caller has already checked that the row is current and the seat is in the right state.
 */
export function bookingEmail(f: BookingFacts, to: string, site: BookingSite, now: Date): OutgoingMail {
  switch (f.kind) {
    case 'booking_received':
      return f.paymentRequired ? waitingForPayment(f, to, site) : waitingForClinic(f, to, site);
    case 'booking_confirmed':
      return confirmed(f, to, site);
    case 'appointment_rescheduled':
      return changed(f, to, site);
    case 'appointment_cancelled':
      return cancelled(f, to, site);
    case 'reminder':
      return reminder(f, to, site, now);
  }
}

/** Subject and preview lines of every variant, for tests that check they stay generic (§7.8, §8.9). */
export const GENERIC_PREVIEWS: readonly string[] = [
  'Send us your payment screenshot to confirm your session.',
  'The clinic will check it and confirm by email.',
  'Here are the date, time and how to join.',
  'Here are the date, time and place.',
  'Here are the new details of your session.',
  'Here are the details and what to do next.',
  'Here are the details and how to join.',
  'Here are the details and where to go.',
];
