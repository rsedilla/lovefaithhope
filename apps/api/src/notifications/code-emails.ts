import { EMAIL_CODE_MINUTES } from '../auth/limits.js';
import { CLINIC } from '../clinic.js';
import type { OutgoingMail } from '../mail/mailer.js';
import { manilaDateTime } from './manila-time.js';

export { manilaDateTime };

// The five code and change-of-email emails (ADR 0038 Decision 2; SKILL.md §3.5, §3.17, §8.9, §8.14), and the
// recovery codes notice (ADR 0045; part 4), whose wording is W37 below.
//
// WORDING NOT APPROVED: every sentence here is a plain first draft written by the developer, because no text
// exists in design/ or content/ yet (design/first-staff-sign-in/notes.md Q11). NEEDS CLINIC / SLP APPROVAL
// (SKILL.md §16.32) before any production release (infra/README.md section 3). The designer writes the text;
// the clinic / SLP approves it.
//
// Rules the text keeps whatever the wording becomes:
//   - the subject and the preview line are generic and never hold the code (§8.9);
//   - a code email holds the code and no link (§3.5); none of the five has a link;
//   - no name, no child, no health detail (§8.10, §15.7): the greeting is the same for everyone;
//   - Reply-To is the clinic inbox (§8.14).

export const CODE_EMAIL_KINDS = [
  'verify_email_code',
  'reset_password_code',
  'set_password_code',
  'change_email_code',
  'change_email_notice',
  'recovery_codes_notice',
  'details_changed_notice',
] as const;

export type CodeEmailKind = (typeof CODE_EMAIL_KINDS)[number];

/** The three notices: no code, the whole §8.6 schedule (24 hours), never replaced by a newer row (DM 3.7). */
export const NOTICE_KINDS = ['change_email_notice', 'recovery_codes_notice', 'details_changed_notice'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/** The four kinds that carry a code. The notices carry none. */
export type CodeKind = Exclude<CodeEmailKind, NoticeKind>;

export function isNoticeKind(kind: CodeEmailKind): kind is NoticeKind {
  return (NOTICE_KINDS as readonly string[]).includes(kind);
}

export function isCodeEmailKind(kind: string): kind is CodeEmailKind {
  return (CODE_EMAIL_KINDS as readonly string[]).includes(kind);
}

interface CodeWording {
  readonly subject: string;
  readonly preview: string;
  readonly lead: string;
}

const CODE_WORDING: Readonly<Record<CodeKind, CodeWording>> = {
  verify_email_code: {
    subject: `Confirm your email - ${CLINIC.shortName}`,
    preview: 'Here is the code to confirm your email address.',
    lead: 'Your code to confirm your email address is:',
  },
  reset_password_code: {
    subject: `Your password code - ${CLINIC.shortName}`,
    preview: 'Here is the code to choose a new password.',
    lead: 'Your code to choose a new password is:',
  },
  set_password_code: {
    subject: `Your password code - ${CLINIC.shortName}`,
    preview: 'Here is the code to set your password.',
    lead: 'Your code to set your password is:',
  },
  change_email_code: {
    subject: `Confirm your new email - ${CLINIC.shortName}`,
    preview: 'Here is the code to confirm your new email address.',
    lead: 'Your code to confirm this new email address is:',
  },
};

const GREETING = 'Hello,';
const CODE_HOW = `Type it on the ${CLINIC.shortName} website. It works for ${EMAIL_CODE_MINUTES} minutes from when you asked for it, and can be used once.`;
const CODE_KEEP = 'Do not share this code with anyone.';
const CODE_NOT_YOU = 'If you did not ask for this code, you can ignore this email.';

const NOTICE_SUBJECT = `Your email address was changed - ${CLINIC.shortName}`;
const NOTICE_PREVIEW = 'The email address for your account was changed.';
// The body proposed in design/account-details-and-links/email-change-review.md, finding 9: NEEDS CLINIC APPROVAL
// (ADR 0055, question K5), like the draft it replaces; not shipped as approved (SKILL.md §14).
const NOTICE_DONT = 'If you did this, you don’t need to do anything.';
const NOTICE_NOT_YOU = `If you didn’t, call the clinic at ${CLINIC.phoneDisplay} or reply to this email straight away.`;

export const STYLE = 'font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#315166';
// The preview line as its own hidden first element, so an inbox shows it and not the start of the body (DM 1.9).
export const PREVIEW_STYLE = 'display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px';
const CODE_STYLE = 'font-size:28px;font-weight:bold;letter-spacing:4px;margin:8px 0';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function page(preview: string, paragraphs: readonly string[]): string {
  return `<div style="${STYLE};max-width:640px"><div style="${PREVIEW_STYLE}">${escapeHtml(preview)}</div>${paragraphs.join('')}<p>${escapeHtml(CLINIC.name)}</p></div>`;
}

const p = (text: string): string => `<p>${escapeHtml(text)}</p>`;

/**
 * A code email. The code appears in the body only, once in the text part and once in the HTML part. The preview
 * line is the hidden first element of the HTML part.
 */
export function codeEmail(kind: CodeKind, to: string, code: string, replyTo: string): OutgoingMail {
  const w = CODE_WORDING[kind];
  const text = [GREETING, '', w.lead, '', code, '', CODE_HOW, CODE_KEEP, '', CODE_NOT_YOU, '', CLINIC.name].join('\n');
  const html = page(w.preview, [
    p(GREETING),
    p(w.lead),
    `<p style="${CODE_STYLE}">${escapeHtml(code)}</p>`,
    p(CODE_HOW),
    p(CODE_KEEP),
    p(CODE_NOT_YOU),
  ]);
  return { to, replyTo, subject: w.subject, text, html };
}

/**
 * The notice to the old address after a change of email (§3.17). It never names the new address. `changedAt` is when
 * the notice was queued, which is when the change was made; only its day is said.
 */
export function emailChangedNotice(to: string, changedAt: Date, replyTo: string): OutgoingMail {
  const { date } = manilaDateTime(changedAt);
  const what = `The email address for your ${CLINIC.shortName} account was changed on ${date}. This address is no longer used to sign in, and the clinic’s emails now go to the new address.`;
  const text = [GREETING, '', what, '', NOTICE_DONT, '', NOTICE_NOT_YOU, '', CLINIC.name].join('\n');
  const html = page(NOTICE_PREVIEW, [p(GREETING), p(what), p(NOTICE_DONT), p(NOTICE_NOT_YOU)]);
  return { to, replyTo, subject: NOTICE_SUBJECT, text, html };
}

// ---- the recovery codes notice (ADR 0045 Decision 1; SKILL.md §3.13, §8.9) --------------------------------
// W37 from design/first-staff-sign-in/notes.md §5, word for word. NEEDS CLINIC APPROVAL (ADR 0045 Decision 5):
// an email the clinic sends, naming the project owner as the contact. Not shipped as approved (SKILL.md §14).
// It holds no code, no number of codes, no IP address, no device and no link: the row has no payload (CHECK
// notification_recovery_notice), and the worker can't read recovery codes or sessions (permission case 14).
const RECOVERY_SUBJECT = 'A change to your Love Faith Hope sign-in';
const RECOVERY_PREVIEW = 'Please check that this was you.';
const RECOVERY_DONT = 'If this was you, you don’t need to do anything.';
const RECOVERY_NOT_YOU = 'If it wasn’t you, contact the project owner straight away.';
const RECOVERY_NEVER = 'We will never ask you for your password, your recovery codes or the 6-digit code from your app.';

/** Sent when new recovery codes replaced a set (not for the first set). To the account email, read at send time. */
export function recoveryCodesNotice(to: string, madeAt: Date, replyTo: string): OutgoingMail {
  const { date, time } = manilaDateTime(madeAt);
  const what = `New recovery codes were made for your Love Faith Hope staff account on ${date} at ${time} (Manila time). The codes you had before no longer work.`;
  const text = [GREETING, '', what, '', RECOVERY_DONT, '', RECOVERY_NOT_YOU, '', RECOVERY_NEVER, '', CLINIC.name].join('\n');
  const html = page(RECOVERY_PREVIEW, [p(GREETING), p(what), p(RECOVERY_DONT), p(RECOVERY_NOT_YOU), p(RECOVERY_NEVER)]);
  return { to, replyTo, subject: RECOVERY_SUBJECT, text, html };
}

// ---- the details changed notice (ADR 0055 Decision 4; SKILL.md §3.17, §8.9) ---------------------------------
// The draft from design/account-details-and-links/options.md, email (C). NEEDS CLINIC APPROVAL (ADR 0055 Decision 4;
// K5): not shipped as approved (SKILL.md §14). It holds no old or new name or phone (the row has no payload, CHECK
// notification_details_notice, case 14), no link and no code; the address is the account email read at send time.
const DETAILS_SUBJECT = `A change to your ${CLINIC.shortName} account`;
const DETAILS_PREVIEW = 'Please check that this was you.';
const DETAILS_DONT = 'If you did this, you don’t need to do anything.';
const DETAILS_NOT_YOU = `If you didn’t, call the clinic at ${CLINIC.phoneDisplay}.`;

/** Sent when the account holder changed their own name or phone number in the portal. Says which day, never what. */
export function detailsChangedNotice(to: string, changedAt: Date, replyTo: string): OutgoingMail {
  const { date } = manilaDateTime(changedAt);
  const what = `The name or phone number on your ${CLINIC.shortName} account was changed on ${date}.`;
  const text = [GREETING, '', what, '', DETAILS_DONT, '', DETAILS_NOT_YOU, '', CLINIC.name].join('\n');
  const html = page(DETAILS_PREVIEW, [p(GREETING), p(what), p(DETAILS_DONT), p(DETAILS_NOT_YOU)]);
  return { to, replyTo, subject: DETAILS_SUBJECT, text, html };
}

/** The preview line of a kind, for tests that check it is generic (§8.9). */
export function previewLine(kind: CodeEmailKind): string {
  if (kind === 'details_changed_notice') {
    return DETAILS_PREVIEW;
  }
  if (kind === 'change_email_notice') {
    return NOTICE_PREVIEW;
  }
  if (kind === 'recovery_codes_notice') {
    return RECOVERY_PREVIEW;
  }
  return CODE_WORDING[kind].preview;
}
