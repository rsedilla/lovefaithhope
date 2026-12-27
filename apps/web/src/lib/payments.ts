import type { components } from '@/api/schema';
import { clockOf, dateOf, shortDay, time12 } from './schedule.ts';

// Words and small decisions of the staff payment screenshot screens (design/staff-proof-upload/spec.md, ADR
// 0047). Pure functions: no browser APIs, no fetch, so they are unit-tested (scripts/payments.test.mjs). The
// database decides every rule (one waiting, 3 per seat, never confirms); these only check the picture early
// and put the API's answers into the spec's words. No file name is read or kept anywhere (§5.27).

type S = components['schemas'];
export type ProofSeat = S['ProofSeat'];
export type NoProofList = S['NoProofList'];
export type PaymentSeat = S['PaymentSeat'];
export type AddedProof = S['AddedProof'];
export type ReviewProof = S['ReviewProof'];
export type PaymentMethod = S['StaffProofDto']['method'];

/** 5 MB, as the API and the database refuse above it (SKILL.md §5.24). */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

export const METHODS: readonly { id: PaymentMethod; label: string }[] = [
  { id: 'gcash', label: 'GCash' },
  { id: 'bank_transfer', label: 'Bank transfer' },
];

export type PictureType = 'image/png' | 'image/jpeg' | 'image/webp';
export type PictureCheck = { ok: true; type: PictureType } | { ok: false; problem: 'type'; kind: string | null } | { ok: false; problem: 'size'; mb: string };

const ascii = (b: Uint8Array, from: number, to: number): string => String.fromCharCode(...b.subarray(from, to));

/** The type from the first 12 bytes (spec §6.5); the server checks again. */
export function pictureType(head: Uint8Array): PictureType | null {
  if (head.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => head[i] === v)) return 'image/png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** A name for a file that isn't a usable picture, for SU-51; null when unknown. */
export function otherKind(head: Uint8Array): string | null {
  if (head.length >= 4 && ascii(head, 0, 4) === '%PDF') return 'PDF';
  if (head.length >= 4 && ascii(head, 0, 4) === 'GIF8') return 'GIF';
  if (head.length >= 12 && ascii(head, 4, 8) === 'ftyp' && /^(heic|heix|hevc|mif1|msf1)$/.test(ascii(head, 8, 12))) return 'HEIC photo';
  return null;
}

/** Megabytes with one decimal: "6.2". */
export function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

/** "640 KB", "2.4 MB" (SU-25: type and size, never the file name). */
export function sizeText(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${megabytes(bytes)} MB`;
}

export function typeWord(type: PictureType): string {
  return type === 'image/png' ? 'PNG' : type === 'image/jpeg' ? 'JPG' : 'WebP';
}

/** The browser's check before sending: type by first bytes, then size (spec §6.5). */
export function checkPicture(head: Uint8Array, size: number): PictureCheck {
  const type = pictureType(head);
  if (!type) return { ok: false, problem: 'type', kind: otherKind(head) };
  if (size > MAX_PICTURE_BYTES) return { ok: false, problem: 'size', mb: megabytes(size) };
  return { ok: true, type };
}

/**
 * Whether the clinic's email reaches the seat's contact (spec "Will the family be emailed?"), from the two facts the
 * API gives: `ended` when their link to the client isn't live (the seat can't be confirmed then, whatever address is
 * on file), else `emailed` or `no_email`.
 */
export type Reach = 'emailed' | 'no_email' | 'ended';
export function reachOf(s: Pick<PaymentSeat, 'willEmail' | 'contactLinked'>): Reach {
  return !s.contactLinked ? 'ended' : s.willEmail ? 'emailed' : 'no_email';
}

/** SU-51 field text; SU-99 when the contact's link has ended (nobody is asked for another picture). */
export function typeError(kind: string | null, ended = false): string {
  if (!kind) return 'This file isn’t a picture we can use. Choose a PNG, JPG or WebP picture.';
  const choose = `This file is a ${kind}. Choose a PNG, JPG or WebP picture.`;
  return ended ? choose : `${choose} If the family sent a ${kind}, ask them for a screenshot of the success screen.`;
}

/** SU-51 summary link. */
export function typeSummary(kind: string | null): string {
  return kind ? `The file is a ${kind}: choose a picture` : 'The file isn’t a picture: choose a PNG, JPG or WebP';
}

const cropIt = (ended: boolean): string =>
  ended ? 'Crop it, or choose a smaller picture.' : 'Crop it, or ask the family for a screenshot instead of a camera photo.';

/** SU-52 field text; SU-99 when the contact's link has ended. */
export function sizeError(mb: string, ended = false): string {
  return `This picture is ${mb} MB. The limit is 5 MB. ${cropIt(ended)}`;
}

/** SU-52b: the server found the picture too big although the browser's check passed; SU-99 when the link has ended. */
export function serverSize(ended = false): { summary: string; text: string } {
  return { summary: 'The picture is too big', text: `The system couldn’t take the picture at this size. ${cropIt(ended)}` };
}

/** SU-55: letters, digits, spaces and dashes, up to 40, or empty. Same pattern as the API. */
export function referenceOk(value: string): boolean {
  const v = value.trim();
  return v === '' || /^[A-Za-z0-9 -]{1,40}$/.test(v);
}

/** The base64 part of a data URL (the API takes plain base64). */
export function base64Of(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma < 0 ? '' : dataUrl.slice(comma + 1);
}

/** "Thu 14 Jan, 10:00 AM" */
export function dayTime(at: string): string {
  return `${shortDay(dateOf(at))}, ${time12(clockOf(at))}`;
}

/** "Thu 14 Jan, 10:00 to 11:00 AM" (SU-21 When). */
export function whenTo(start: string, end: string): string {
  return `${shortDay(dateOf(start))}, ${time12(clockOf(start), Number(clockOf(start).slice(0, 2)) < 12 !== Number(clockOf(end).slice(0, 2)) < 12)} to ${time12(clockOf(end))}`;
}

export function childFull(s: Pick<ProofSeat, 'childFirstName' | 'childFamilyName'>): string {
  return `${s.childFirstName} ${s.childFamilyName}`.trim();
}

/**
 * SU-05: the row's note. SU-80 and SU-81 (design/parent-booking/withdraw-proof.md §5): it also counts the screenshots
 * the family removed themselves, so the coordinator sees why the booking is back on this list.
 */
export function rowNote(s: Pick<ProofSeat, 'hasAccount' | 'notAccepted' | 'moreAllowed'> & { removedByFamily?: number }): string {
  const removed = s.removedByFamily ?? 0;
  const shots = (n: number) => (n === 1 ? '1 screenshot' : `${n} screenshots`);
  if (s.notAccepted > 0 && removed > 0) return `${s.notAccepted} not accepted, ${removed} removed by the family. ${s.moreAllowed} more allowed.`;
  if (removed > 0) return `${shots(removed)} removed by the family. ${s.moreAllowed} more allowed.`;
  if (s.notAccepted > 0) return `${shots(s.notAccepted)} not accepted. ${s.moreAllowed} more allowed.`;
  return s.hasAccount ? 'Has a portal account' : 'No portal account';
}

/** SU-06: the row button's accessible name. */
export function addLabel(s: ProofSeat): string {
  return `Add payment screenshot for ${childFull(s)}, ${shortDay(dateOf(s.start))}, ${time12(clockOf(s.start))}`;
}

/** Rows grouped by day, soonest first, as the API sent them. */
export function byDay<T extends { start: string }>(rows: readonly T[]): { day: string; rows: T[] }[] {
  const out: { day: string; rows: T[] }[] = [];
  for (const r of rows) {
    const day = dateOf(r.start);
    const last = out[out.length - 1];
    if (last && last.day === day) last.rows.push(r);
    else out.push({ day, rows: [r] });
  }
  return out;
}

/** SU-70: "You, from a message or email, Thu 14 Jan, 9:12 AM", "{name}, …", "{parent}, in the portal, …". */
export function addedByText(p: Pick<ReviewProof, 'addedBy' | 'addedAt'>): string {
  const when = dayTime(p.addedAt);
  if (p.addedBy.source === 'portal') return `${p.addedBy.name}, in the portal, ${when}`;
  return `${p.addedBy.you ? 'You' : p.addedBy.name}, from a message or email, ${when}`;
}

/** SU-71's lead, only for a staff-added proof. */
export function staffAddedLead(p: Pick<ReviewProof, 'addedBy'>): string | null {
  if (p.addedBy.source !== 'staff') return null;
  return p.addedBy.you ? 'You added this screenshot yourself.' : `${p.addedBy.name} added this screenshot.`;
}

export type UploadRefusal =
  | 'already_paid'
  | 'session_cancelled'
  | 'proof_waiting'
  | 'proof_limit'
  | 'seat_not_open'
  | 'too_many_uploads'
  | 'not_found'
  | 'type'
  | 'size'
  /** 409 request_in_progress: the same upload is still being saved (§11.5). */
  | 'in_progress'
  /** 422 idempotency_key_reused: the key went with other answers; whether anything was saved is unknown here. */
  | 'reused'
  /** 503 try_again: the server is busy for a moment; nothing was saved. */
  | 'busy'
  /** Any other 400: something in the request couldn't be used; a retry of the same request won't help. */
  | 'bad_request'
  /** 403: this account can't do this. Nothing was saved. */
  | 'forbidden'
  /** No answer at all, or a 5xx: whether it arrived is unknown, the same request may be sent again. */
  | 'network';

/**
 * Which spec error a failed upload is, from the HTTP status and the Problem code. Any 4xx that carries a code is
 * the API saying no, so it is never `network` (which says the answer was lost); scripts/problem-codes.test.mjs
 * checks every code the API has.
 */
export function refusalOf(status: number, code: string | undefined, fieldCode?: string): UploadRefusal {
  if (status === 409 && (code === 'already_paid' || code === 'session_cancelled' || code === 'proof_waiting' || code === 'proof_limit' || code === 'seat_not_open')) {
    return code;
  }
  if (status === 409 && code === 'request_in_progress') return 'in_progress';
  if (status === 422) return 'reused';
  if (status === 503) return 'busy';
  if (status === 429) return 'too_many_uploads';
  if (status === 404) return 'not_found';
  if (status === 413) return 'size';
  if (status === 400 && fieldCode === 'too_large') return 'size';
  if (status === 400 && fieldCode === 'not_an_image') return 'type';
  if (status === 400) return 'bad_request';
  if (status === 403) return 'forbidden';
  if (status === 409 && code) return 'seat_not_open';
  if (code && status > 400 && status < 500) return 'bad_request';
  return 'network';
}

/**
 * Whether an upload refusal is a definite answer, after which the next Send is a new attempt with a new
 * Idempotency-Key (§11.5). A dropped connection, a busy server, a request still running and too many uploads
 * keep the key, so a retry with unchanged answers can never save a second screenshot.
 */
export function uploadSettles(r: UploadRefusal | 'ok'): boolean {
  return r !== 'network' && r !== 'busy' && r !== 'in_progress' && r !== 'too_many_uploads';
}

export type SeatClosedReason = 'already_paid' | 'session_cancelled' | 'proof_waiting' | 'proof_limit' | 'seat_not_open';

/** Why a seat as read can't take a screenshot (SU-57 to SU-61), in the order the spec gives them. */
export function seatClosedReason(seat: Pick<PaymentSeat, 'approvedAt' | 'sessionCancelled' | 'waiting' | 'moreAllowed'>): SeatClosedReason {
  if (seat.approvedAt) return 'already_paid';
  if (seat.sessionCancelled) return 'session_cancelled';
  if (seat.waiting) return 'proof_waiting';
  if (seat.moreAllowed === 0) return 'proof_limit';
  return 'seat_not_open';
}

/**
 * After an unsure 422 on the staff add form, what the seat read again says (§13.10): `unchecked` when it could
 * not be read; the seat's closed state when it can no longer take a screenshot (a waiting one included); `open`
 * only when it is open with nothing waiting, which means the earlier attempt added nothing.
 */
export function afterUnsureUpload(
  seat: Pick<PaymentSeat, 'canAdd' | 'approvedAt' | 'sessionCancelled' | 'waiting' | 'moreAllowed'> | null,
): 'unchecked' | 'open' | SeatClosedReason {
  if (!seat) return 'unchecked';
  if (seat.canAdd && !seat.waiting) return 'open';
  return seatClosedReason(seat);
}

// ---- review: one proof, approve and reject (design/payment-proof screens 13-22; SKILL.md §5.25) ----

export type PaymentReview = S['PaymentReview'];
export type ReviewDecision = S['ReviewDecision'];
export type RejectReason = S['RejectDto']['reason'];

/**
 * The reject reasons: what staff pick and what the parent sees (design/payment-proof/notes.md, PP-26). The list
 * and all texts are NEEDS CLINIC APPROVAL (O4). The parent's text has two parts, `why` and `todo`; parentReason()
 * puts them together. A staff-added proof's rejection is told to the family by staff directly (ADR 0047 Decision 5).
 */
export const REJECT_REASONS: readonly { id: RejectReason; label: string; why: string; todo: string }[] = [
  {
    id: 'unclear',
    label: 'Screenshot is unclear or cut off',
    why: 'The screenshot is blurry or cut off, so we can’t read the amount or reference number.',
    todo: 'Send a clear screenshot that shows the whole success screen.',
  },
  {
    id: 'amount_mismatch',
    label: 'Amount doesn’t match the fee',
    why: 'The amount on the screenshot doesn’t match the fee for this session.',
    todo: 'Please message us so we can sort it out.',
  },
  {
    id: 'not_found',
    label: 'Payment not found in our account',
    why: 'We couldn’t find this payment in the clinic’s GCash or bank account yet.',
    todo: 'Check it went to the account under How to pay, or message us with the date and time you paid.',
  },
  {
    id: 'not_a_payment',
    label: 'Not a payment screenshot',
    why: 'This picture doesn’t show a payment.',
    todo: 'Send a screenshot of the success screen after you pay.',
  },
  {
    id: 'other_booking',
    label: 'Payment is for another booking',
    why: 'This payment seems to be for a different booking.',
    todo: 'Upload the screenshot for this booking, or message us.',
  },
];

/**
 * What the parent reads for a reject reason (PP-26): why and what to do while the seat still takes a screenshot;
 * only why at the limit (PP-08b), where sending another one is impossible and the box already says to message us.
 */
export function parentReason(id: RejectReason | null | undefined, canStillSend: boolean): string | null {
  const r = REJECT_REASONS.find((x) => x.id === id);
  if (!r) return null;
  return canStillSend ? `${r.why} ${r.todo}` : r.why;
}

/** PP-25: the heading when the parent's newest screenshot was not accepted. */
export function rejectedHeading(id: RejectReason | null | undefined): string {
  return id === 'amount_mismatch' ? 'Please message us about your payment' : 'New screenshot needed';
}

export function reasonLabel(id: RejectReason | null | undefined): string {
  return REJECT_REASONS.find((r) => r.id === id)?.label ?? '';
}

/** The parent's first name, for short sentences ("emails Ana"). */
export function firstNameOf(full: string): string {
  return full.trim().split(/\s+/)[0] || 'the family';
}

/** "Screenshot 2 of 3 for this seat" */
export function ordinalText(p: Pick<PaymentReview, 'number' | 'proofsSent'>): string {
  return `Screenshot ${p.number} of ${Math.max(p.number, p.proofsSent)} for this seat`;
}

/** The picture's text alternative: who sent it, never what it shows (staff read it visually). */
export function pictureAlt(p: Pick<PaymentReview, 'addedBy'>): string {
  return p.addedBy.source === 'portal' ? `Payment screenshot sent by ${p.addedBy.name}` : 'Payment screenshot added by staff from a message or email';
}

/** Where a proof stands, for the status row. */
export function proofStatusText(p: Pick<PaymentReview, 'status' | 'reviewedAt' | 'rejectReason' | 'sessionCancelled'>): string {
  if (p.status === 'submitted') return p.sessionCancelled ? 'Waiting for approval, but the session was cancelled' : 'Pending, waiting for approval';
  if (p.status === 'approved') return `Approved${p.reviewedAt ? ` ${dayTime(p.reviewedAt)}` : ''}`;
  if (p.status === 'rejected') return `Not accepted${p.rejectReason ? `: ${reasonLabel(p.rejectReason).toLowerCase()}` : ''}`;
  return 'Removed by the family';
}

type Names = Pick<ProofSeat, 'childFirstName' | 'parentName'>;

/** "Ana's link to Mika has ended": the reason of every ended-link text (SU-85, SU-89, SU-90, SU-96, SU-98). */
const linkEnded = (s: Names): string => `${firstNameOf(s.parentName)}’s link to ${s.childFirstName} has ended`;

const NO_EMAIL = 'No email goes out for this one. Please tell the family yourself.';
const TELL_WHO = 'Decide who needs to know, then tell them yourself.';

/** SU-87: the line under Approve. Not shown for an ended link or a cancelled session. */
export function approvingDoes(s: Names & Pick<PaymentSeat, 'willEmail'>): string {
  return s.willEmail
    ? `Approving confirms ${s.childFirstName}’s seat and emails ${firstNameOf(s.parentName)}.`
    : `Approving confirms ${s.childFirstName}’s seat. ${NO_EMAIL}`;
}

/** What to do with a session whose contact's link has ended (SU-85, SU-96, SU-98). */
export function endedTodo(s: Names): string {
  return `Cancel the session in your calendar. If it should still happen, book it again with a contact who is linked to ${s.childFirstName}.`;
}

/** SU-85: a waiting screenshot that can't be approved, one paragraph each. */
export function endedReview(s: Names): string[] {
  return [
    `${linkEnded(s)}, so this screenshot can’t be approved. ${endedTodo(s)}`,
    'If this payment was made, the clinic decides what happens with it. The website does nothing about it by itself.',
  ];
}

/** SU-96: above the open form, and after adding (then without "You can still add one"). */
export function endedAdd(s: Names, added: boolean): string[] {
  return [
    `${linkEnded(s)}, so a screenshot for this seat can’t be approved.${added ? '' : ' You can still add one to keep it on record.'}`,
    endedTodo(s),
    'If a payment was made, the clinic decides what happens with it. The website does nothing about it by itself.',
  ];
}

/** SU-60 and SU-98: 3 screenshots already. */
export function limitText(s: Names & Pick<PaymentSeat, 'contactLinked'>): string[] {
  const most = 'That is the most one seat can take, whoever sent them, so no more can be added here.';
  return s.contactLinked
    ? [`${most} Message or call ${firstNameOf(s.parentName)} directly to sort out the payment.`]
    : [`${most} ${linkEnded(s)}, so this seat can’t be confirmed.`, endedTodo(s)];
}

/** SU-28, SU-93: the note beside the form, after "Adding doesn't confirm the seat." */
export function addingNote(s: Names & Pick<PaymentSeat, 'willEmail' | 'contactLinked'>): string {
  const reach = reachOf(s);
  if (reach === 'ended') return 'The screenshot waits in To review, but it can’t be approved.';
  const step = `The screenshot waits in To review. Approving it is a separate step, and only that confirms ${s.childFirstName}’s seat`;
  return reach === 'emailed'
    ? `${step} and emails ${firstNameOf(s.parentName)}.`
    : `${step}. No email goes out when you approve it, so please tell the family yourself then.`;
}

/** SU-42, SU-94: under "Screenshot added". */
export function addedNote(s: Names & Pick<PaymentSeat, 'willEmail' | 'contactLinked'>): string {
  const still = `${s.childFirstName}’s seat is still waiting for payment. Nothing is confirmed yet, and`;
  return reachOf(s) === 'emailed' ? `${still} ${firstNameOf(s.parentName)} hasn’t been emailed.` : `${still} no email was sent.`;
}

/** SU-44, SU-95: item 2 of "Next" after adding. An ended link has no "Next". */
export function addedNext(s: Names & Pick<PaymentSeat, 'willEmail'>): string {
  return s.willEmail
    ? `Approving it confirms ${s.childFirstName}’s seat and emails ${firstNameOf(s.parentName)}.`
    : `Approving it confirms ${s.childFirstName}’s seat. No email goes out, so please tell the family yourself then.`;
}

/** SU-90: the box on the reject step of an ended link; the first part is bold. */
export function endedReject(s: Names): { lead: string; text: string } {
  return { lead: `${firstNameOf(s.parentName)} isn’t told about this,`, text: `because ${linkEnded(s)}. ${TELL_WHO}` };
}

/** Why the seat couldn't be confirmed (design screen 21; SU-89 for `link_ended`), from the API's Problem code. */
export function approveRefusedWhy(code: string | undefined, seat: Names): string {
  const child = seat.childFirstName;
  switch (code) {
    case 'link_ended':
      return `${linkEnded(seat)}.`;
    case 'consent_required':
      return `${child} needs the online-session consent first. Ask the family to give it, then approve again.`;
    case 'slot_taken':
    case 'child_already_booked':
      return `${child} or the therapist already has another session at that time. Open the session to move it first.`;
    case 'appointment_full':
      return 'The session has no free seat for this client.';
    case 'rule_not_met':
      return `A booking rule for this service isn’t met for ${child} (for example age or a step not done yet). Open the session to check it.`;
    case 'mode_not_allowed':
    case 'service_not_offered':
      return 'This service isn’t offered this way any more. Open the session to check it.';
    case 'appointment_closed':
      return 'The session is over or cancelled.';
    default:
      return 'Something about the booking changed. Open the session to check it.';
  }
}

/** "Next: Sofia, Mon 7 Dec, 2:00 PM" */
export function nextText(next: NonNullable<ReviewDecision['next']>): string {
  return `Next: ${next.childFirstName}, ${dayTime(next.start)}`;
}

/** The session, or this seat of it, was cancelled: nothing waits for a payment any more. */
export function bookingCancelled(p: Pick<PaymentReview, 'sessionCancelled' | 'state'>): boolean {
  return p.sessionCancelled || p.state === 'cancelled';
}

/** The banner after a decision, from its answer (design screens 19-20; SU-88, SU-92; ADR 0047 Decision 5 for a staff-added rejection). */
export function decisionBanner(d: ReviewDecision): { title: string; text: string } {
  const p = d.proof;
  const parent = firstNameOf(p.parentName);
  if (p.status === 'approved') {
    const emailed = d.confirmationQueued ? `An email is on its way to ${parent}.` : NO_EMAIL;
    const join =
      p.mode === 'online' && p.hasAccount && d.joinWindowMinutes !== null
        ? ` The Join button shows in the portal ${d.joinWindowMinutes} minutes before the session.`
        : '';
    return { title: `Approved. ${p.childFirstName}’s seat is confirmed.`, text: `${emailed}${join}` };
  }
  const cancelled = bookingCancelled(p);
  const title = cancelled
    ? `Not accepted. ${p.childFirstName}’s booking was cancelled.` // SU-101
    : `Not accepted. ${p.childFirstName}’s seat is still waiting for payment.`;
  // No count of screenshots left: none could be approved.
  if (!p.contactLinked) return { title, text: `No message went to anyone. ${TELL_WHO}` };
  const more = p.moreAllowed === 1 ? '1 more screenshot' : `${p.moreAllowed} more screenshots`;
  const tell =
    p.addedBy.source === 'staff'
      ? `No message went to ${parent}. Tell them yourself by Messenger or phone.`
      : `No email went to ${parent}. The reason is kept with the screenshot.`;
  if (cancelled) return { title, text: tell }; // a cancelled booking takes no more screenshots
  return {
    title,
    text: `${tell} ${p.moreAllowed > 0 ? `This seat can take ${more}.` : 'This seat can’t take more screenshots.'}`,
  };
}
