import { CLINIC, MESSENGER_URL } from '../clinic.js';
import type { FeeRow } from '../config/config.js';
import type { OutgoingMail } from '../mail/mailer.js';
import type { AssessmentRequestDto } from './assessment-request.dto.js';
import { AGES, MODES, SERVICES, WHO } from './options.js';

// The two Launch 1 emails (ADR 0005 §7, SKILL.md §8.16–8.17, §14.5).
// Wording is the draft in design/launch-1/mockup.html (#/email-preview), NEEDS CLINIC
// APPROVAL (§16.32). Values the clinic hasn't given yet (reply time, sender address) are
// left out rather than invented.

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function manilaTime(at: Date): string {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(at);
}

const STYLE = 'font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#315166';

/**
 * To the clinic inbox: the full request, with Reply-To set to the family's address so the
 * clinic can answer straight away (ADR 0005 §7). The subject carries no personal data.
 */
export function clinicEmail(
  req: AssessmentRequestDto,
  clinicInbox: string,
  receivedAt: Date,
): OutgoingMail {
  const rows: Array<readonly [string, string]> = [
    ['Who the help is for', WHO[req.who]],
    ['Age range', AGES[req.age]],
    ['Service', SERVICES[req.service]],
    ['Online or face-to-face', MODES[req.mode]],
    ['Name', req.name],
    ['Mobile number', req.phone],
    ['Email', req.email],
    ['Message', req.message && req.message.length > 0 ? req.message : '(none)'],
    ['Consent', 'Agreed to be contacted as explained in the Privacy notice'],
    ['Received', `${manilaTime(receivedAt)} (Manila time)`],
  ];
  const intro =
    'A family sent an assessment request on the website. Reply to this email to answer them: it goes to the address they typed.';
  const outro =
    'This request is not stored on the website. This email is the only copy, so keep or delete it as the clinic\'s records rules say.';

  const text = [
    intro,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    outro,
  ].join('\n');

  const html = `<div style="${STYLE}"><p>${escapeHtml(intro)}</p><table style="border-collapse:collapse">${rows
    .map(
      ([k, v]) =>
        `<tr><th style="text-align:left;vertical-align:top;padding:4px 12px 4px 0">${escapeHtml(k)}</th><td style="padding:4px 0;white-space:pre-wrap">${escapeHtml(v)}</td></tr>`,
    )
    .join('')}</table><p>${escapeHtml(outro)}</p></div>`;

  return {
    to: clinicInbox,
    replyTo: req.email,
    subject: 'New assessment request from the website',
    text,
    html,
  };
}

/**
 * To the family: generic, never repeats what they typed (§8.17), the same for everyone.
 * Carries the fee list only when the server setting holds one (§14.5, §16.64); otherwise it
 * says the clinic will reply with its fees. Reply-To is the clinic inbox (§8.14).
 */
export function familyConfirmationEmail(
  to: string,
  clinicInbox: string,
  feeList: readonly FeeRow[],
  publicOrigin: string,
): OutgoingMail {
  const hasFees = feeList.length > 0;
  const privacyUrl = `${publicOrigin}/privacy`;

  const textParts = [
    'Hello,',
    '',
    `Thank you for sending a request to ${CLINIC.shortName} Speech Therapy. We received it, and we'll get back to you by phone or email to agree a time for the first visit.`,
    '',
    'Our fees',
    ...(hasFees
      ? [
          'The same list goes to every family, for all our services.',
          ...feeList.map((row) => `- ${row.label}: ${row.amount}`),
        ]
      : ["We'll reply with our fees."]),
    '',
    'How to pay: GCash or bank transfer, after we agree a time. We\'ll tell you where to send it then. There is no cash payment.',
    'This website takes no payment.',
    '',
    `Questions? Call us at ${CLINIC.phoneDisplay} or message us on Facebook Messenger: ${MESSENGER_URL}`,
    '',
    CLINIC.name,
    CLINIC.address,
    '',
    "You're getting this email because this address was entered on our request form. If that wasn't you, you can ignore this email. We don't store requests on our website.",
    `Privacy notice: ${privacyUrl}`,
  ];

  const feesHtml = hasFees
    ? `<p style="margin:4px 0 8px">The same list goes to every family, for all our services.</p><table style="border-collapse:collapse;width:100%">${feeList
        .map(
          (row) =>
            `<tr><th style="text-align:left;font-weight:normal;padding:6px 12px 6px 0;border-top:1px solid #EAD9D5">${escapeHtml(row.label)}</th><td style="padding:6px 0;border-top:1px solid #EAD9D5;white-space:nowrap;font-weight:bold">${escapeHtml(row.amount)}</td></tr>`,
        )
        .join('')}</table>`
    : `<p style="margin:4px 0">We'll reply with our fees.</p>`;

  const html = `<div style="${STYLE};max-width:640px">
<p style="font-size:20px;font-weight:bold;margin:0 0 12px">${escapeHtml(CLINIC.shortName)}</p>
<p>Hello,</p>
<p>Thank you for sending a request to ${escapeHtml(CLINIC.shortName)} Speech Therapy. We received it, and we'll get back to you by phone or email to agree a time for the first visit.</p>
<div style="background:#FAF0EE;border-radius:12px;padding:14px 16px;margin:16px 0"><p style="font-size:18px;font-weight:bold;margin:0">Our fees</p>${feesHtml}</div>
<p><b>How to pay:</b> GCash or bank transfer, after we agree a time. We'll tell you where to send it then. There is no cash payment.</p>
<p>This website takes no payment.</p>
<p>Questions? Call us at <a href="tel:${CLINIC.phoneTel}">${escapeHtml(CLINIC.phoneDisplay)}</a> or <a href="${escapeHtml(MESSENGER_URL)}">message us on Facebook Messenger</a>.</p>
<p>${escapeHtml(CLINIC.name)}<br>${escapeHtml(CLINIC.address)}</p>
<p style="font-size:14px;color:#4F6573;border-top:1px solid #DDE4E3;padding-top:12px">You're getting this email because this address was entered on our request form. If that wasn't you, you can ignore this email. We don't store requests on our website. <a href="${escapeHtml(privacyUrl)}">Privacy notice</a></p>
</div>`;

  return {
    to,
    replyTo: clinicInbox,
    subject: `We received your request - ${CLINIC.shortName}`,
    text: textParts.join('\n'),
    html,
  };
}
