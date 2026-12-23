import type { components } from '@/api/schema';
import { addDays, clockOf, dateOf, shortDay, shortDayYear, time12 } from './schedule.ts';

// Words and small decisions of the parent booking screens S1-S6 and the parent payment states
// (design/parent-booking/spec.md; design/staff-proof-upload/spec.md PP-01 to PP-08b; design/payment-proof/notes.md).
// Pure functions: no browser APIs, no fetch, so they are unit-tested (scripts/parent-booking.test.mjs). No rule
// value lives here (SKILL.md §5.11): lengths, windows, the notice period, the cut-off instant and the number of
// screenshots a seat still takes all come from the API; these only put them into words.

type S = components['schemas'];
export type PortalChild = S['PortalChild'];
export type PortalService = S['PortalService'];
export type PortalServices = S['PortalServices'];
export type PortalAppointment = S['PortalAppointment'];
export type PortalAppointmentDetail = S['PortalAppointmentDetail'];
export type PortalSeatDetail = S['PortalSeatDetail'];
export type PortalSeatPayment = S['PortalSeatPayment'];
export type Slot = S['Slot'];
export type ConsentText = S['ConsentText'];
export type SessionMode = PortalAppointment['mode'];

/** A period from the API in minutes, as the booking emails say it: "24 hours", "3 days", "90 minutes". */
export function periodText(minutes: number): string {
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (minutes % 60 !== 0) return unit(minutes, 'minute');
  const hours = minutes / 60;
  if (hours >= 72 && hours % 24 === 0) return unit(hours / 24, 'day');
  return unit(hours, 'hour');
}

/** "10:00 to 11:00 AM", or "11:30 AM to 12:30 PM" across noon (spec §6). */
export function rangeTo(start: string, end: string): string {
  const a = clockOf(start);
  const b = clockOf(end);
  const same = Number(a.slice(0, 2)) < 12 === Number(b.slice(0, 2)) < 12;
  return `${time12(a, !same)} to ${time12(b)}`;
}

/** "Mon 18 Jan 2027, 10:00 to 11:00 AM" (spec §6: always Philippine time). */
export function whenLong(start: string, end: string): string {
  return `${shortDayYear(dateOf(start))}, ${rangeTo(start, end)}`;
}

/** "Mon 18 Jan, 9:00 AM": a time button's accessible name, and "[Day, time] is no longer free" (spec §5, PB-03). */
export function dayTime(at: string): string {
  return `${shortDay(dateOf(at))}, ${time12(clockOf(at))}`;
}

/** "Mon 18 Jan 2027, 9:00 AM": the cut-off instant on S4. */
export function dayTimeYear(at: string): string {
  return `${shortDayYear(dateOf(at))}, ${time12(clockOf(at))}`;
}

/** "Mika R." (spec S1). */
export function childLabel(c: Pick<PortalChild, 'firstName' | 'initial'>): string {
  return c.initial ? `${c.firstName} ${c.initial}.` : c.firstName;
}

export function lengthOf(s: Pick<PortalService, 'lengthOnlineMinutes' | 'lengthFaceToFaceMinutes'>, mode: SessionMode | null): number | null {
  if (mode === 'online') return s.lengthOnlineMinutes ?? null;
  if (mode === 'face_to_face') return s.lengthFaceToFaceMinutes ?? null;
  return s.lengthOnlineMinutes ?? s.lengthFaceToFaceMinutes ?? null;
}

/** "60 minutes", or "60 minutes online, 45 minutes face-to-face" when the two differ and no mode is chosen yet. */
export function lengthText(s: Pick<PortalService, 'lengthOnlineMinutes' | 'lengthFaceToFaceMinutes'>, mode: SessionMode | null): string {
  if (mode || s.lengthOnlineMinutes == null || s.lengthFaceToFaceMinutes == null || s.lengthOnlineMinutes === s.lengthFaceToFaceMinutes) {
    const m = lengthOf(s, mode);
    return m === null ? '' : periodText(m);
  }
  return `${periodText(s.lengthOnlineMinutes)} online, ${periodText(s.lengthFaceToFaceMinutes)} face-to-face`;
}

export function modesOf(s: Pick<PortalService, 'online' | 'faceToFace'>): SessionMode[] {
  const out: SessionMode[] = [];
  if (s.online) out.push('online');
  if (s.faceToFace) out.push('face_to_face');
  return out;
}

/**
 * The mode of a service that has only one, when it can be booked now: it is shown as text, so nobody can choose
 * it and S1 sets it itself (spec S1). Null when the service has two modes: never chosen for the parent, also when
 * online is closed and only face-to-face is left.
 */
export function onlyMode(s: Pick<PortalService, 'online' | 'faceToFace'>, onlineOpen: boolean): SessionMode | null {
  const all = modesOf(s);
  return all.length === 1 && (all[0] !== 'online' || onlineOpen) ? all[0]! : null;
}

export const MODE_LABEL: Record<SessionMode, string> = { online: 'Online by Zoom', face_to_face: 'Face-to-face in Binondo' };

/** Free times grouped by clinic day, soonest first, as the API sent them (spec S1 "Next free times"). */
export function byDay(slots: readonly Slot[]): { day: string; slots: Slot[] }[] {
  const out: { day: string; slots: Slot[] }[] = [];
  for (const s of slots) {
    const day = dateOf(s.start);
    const last = out[out.length - 1];
    if (last && last.day === day) last.slots.push(s);
    else out.push({ day, slots: [s] });
  }
  return out;
}

/** The days a parent may book in: from today to today + the booking window (whole days, clinic time). */
export function lastBookableDay(today: string, aheadMinutes: number): string {
  return addDays(today, Math.floor(aheadMinutes / (24 * 60)));
}

/**
 * The next window of days to ask for free times (D1): at most `span` days from `from`, never past `last`. Null
 * when nothing is left. The API takes up to 31 days per call (SKILL.md §6.14); the screen asks a week at a time.
 */
export function nextWindow(from: string, last: string, span = 7): { from: string; to: string } | null {
  if (from > last) return null;
  const to = addDays(from, span - 1);
  return { from, to: to > last ? last : to };
}

// ---- the booking attempt and its answers ----

export type Refusal =
  | 'taken'
  | 'child'
  | 'in_progress'
  | 'reused'
  | 'consent'
  | 'online_closed'
  | 'too_late'
  | 'not_open'
  | 'not_found'
  | 'failed';

/**
 * Which spec §4 state a refused booking, move or cancel is, from the HTTP status and the Problem code. Any 4xx
 * that carries a code is the API saying no, so nothing was saved: a code without a state of its own is `not_open`,
 * never `failed` (which says the answer was lost). scripts/problem-codes.test.mjs checks every code the API has.
 */
export function refusalOf(status: number, code: string | undefined): Refusal {
  switch (code) {
    case 'slot_taken':
      return 'taken';
    case 'child_already_booked':
      return 'child';
    case 'request_in_progress':
      return 'in_progress';
    case 'idempotency_key_reused':
      return 'reused';
    case 'consent_required':
      return 'consent';
    case 'online_closed':
      return 'online_closed';
    case 'too_late_to_change':
      return 'too_late';
    case 'not_open_for_booking':
    case 'mode_not_allowed':
    case 'outside_booking_window':
    case 'outside_working_hours':
    case 'rule_not_met':
    case 'service_not_offered':
    case 'contact_clinic':
    case 'first_session_by_clinic':
    case 'payment_needed':
    case 'appointment_full':
    case 'appointment_closed':
      return 'not_open';
    case 'not_found':
      return 'not_found';
    default:
      if (status === 404) return 'not_found';
      return code && status >= 400 && status < 500 ? 'not_open' : 'failed';
  }
}

/**
 * The Idempotency-Key rules of spec §4: one key per attempt (one set of answers); the same key on a retry while
 * the answers are unchanged; a new key only after an answer changes or a definite answer from the server.
 */
export function attemptKeys(newKey: () => string): { keyFor: (answers: string) => string; settle: () => void } {
  let last: { answers: string; key: string } | null = null;
  return {
    keyFor(answers) {
      if (!last || last.answers !== answers) last = { answers, key: newKey() };
      return last.key;
    },
    settle() {
      last = null;
    },
  };
}

/** A definite answer about the attempt: after it, the next press is a new attempt (spec §4). */
export function settles(r: Refusal | 'ok'): boolean {
  return r === 'ok' || r === 'taken' || r === 'child' || r === 'too_late' || r === 'not_open' || r === 'not_found' || r === 'consent' || r === 'online_closed';
}

/**
 * Whether the next press on S5 or S6 is a new attempt. As `settles`, and also after `reused` (422): that key can
 * never work again, so keeping it would repeat the 422 until a reload. A new key is safe there: moving to the time
 * the session already has changes nothing, and cancelling a cancelled session is refused. On S2 the parent
 * presses "Start again" instead, which drops the key (spec §4).
 */
export function settlesChange(r: Refusal | 'ok'): boolean {
  return r === 'reused' || settles(r);
}

/** The box S5 shows for each refusal. Every refusal has one, so a press never ends in silence (spec §4, §9). */
export const MOVE_BOX = {
  taken: 'taken',
  child: 'child',
  failed: 'failed',
  in_progress: 'in_progress',
  reused: 'unsure',
  not_found: 'missing',
  consent: 'refused',
  online_closed: 'refused',
  not_open: 'refused',
  too_late: 'too_late',
} as const satisfies Record<Refusal, string>;

/** The box S6 shows for each refusal. A cancel names no time, so `taken` and `child` are only a definite no. */
export const CANCEL_BOX = {
  ...MOVE_BOX,
  taken: 'refused',
  child: 'refused',
} as const satisfies Record<Refusal, string>;

/** How long the button waits after "We're still saving this" (spec §4 "a few seconds"). */
export const SAVING_PAUSE_MS = 5000;

/** What a tick on the consent box was about: this child, this service and this version of the text (§5.20). */
export interface ConsentTick {
  clientId: string;
  bookingTypeId: string;
  version: string;
}

/**
 * Whether a tick given earlier still stands when S2 opens again ("Just taken" keeps it, spec §4). Only for the
 * same child, service and text version: a new version must be read and ticked again.
 */
export function tickStands(tick: ConsentTick | null, now: { clientId: string; bookingTypeId: string; version: string | null }): boolean {
  return !!tick && now.version !== null && tick.clientId === now.clientId && tick.bookingTypeId === now.bookingTypeId && tick.version === now.version;
}

/** S5 and S6 for a session that is over or cancelled: PB-34, not "Too close to the session". */
export function sessionOver(a: Pick<PortalAppointmentDetail, 'status' | 'end'>, seat: Pick<PortalSeatDetail, 'state'>, now: number): boolean {
  return a.status === 'cancelled' || a.status === 'completed' || seat.state === 'cancelled' || new Date(a.end).getTime() <= now;
}

/**
 * What S4, S5 and S6 say about moving and cancelling (PB-34 to PB-36), from the answer as it was loaded at `at`.
 * `canChange` is the API's decision (§5.15); the time only picks the words when the answer is no: `too_late` past
 * `changeUntil`, else `not_here` (the website can't change this kind of session at all). Neither says why.
 */
export type ChangeState = 'open' | 'over' | 'too_late' | 'not_here';
export function changeState(
  a: Pick<PortalAppointmentDetail, 'status' | 'end' | 'canChange' | 'changeUntil'>,
  seat: Pick<PortalSeatDetail, 'state'>,
  at: number,
): ChangeState {
  if (sessionOver(a, seat, at)) return 'over';
  if (a.canChange) return 'open';
  return at > new Date(a.changeUntil).getTime() ? 'too_late' : 'not_here';
}

// ---- S3 and S4: the seat's state and the payment states ----

export type BookedCase = 'payment' | 'clinic' | 'confirmed';

/** Which S3 case the booking answer is (D6). */
export function bookedCase(seat: Pick<PortalSeatDetail, 'state'>): BookedCase {
  if (seat.state === 'waiting_for_payment') return 'payment';
  if (seat.state === 'confirmed') return 'confirmed';
  return 'clinic';
}

export type PayState =
  | 'none'
  | 'upload'
  | 'rejected_own'
  | 'rejected_clinic'
  | 'checking_own'
  | 'checking_clinic'
  | 'limit'
  | 'approved_own'
  | 'approved_clinic';

/**
 * Where the payment of the parent's own seat stands, from the newest screenshot on the seat (ADR 0047):
 * a portal upload after a staff one, or the other way round, is told by whichever is newest. A rejected
 * staff-added screenshot shows no reason (Decision 5, PP-07); a rejected portal upload shows its reason.
 */
export function payState(seat: Pick<PortalSeatDetail, 'state' | 'payment' | 'own'>): PayState {
  const p = seat.payment;
  if (!seat.own || !p || seat.state === 'cancelled') return 'none';
  if (seat.state === 'confirmed') {
    if (!p.latest || p.latest.status !== 'approved') return 'none';
    return p.latest.from === 'staff' ? 'approved_clinic' : 'approved_own';
  }
  if (seat.state !== 'waiting_for_payment') return 'none';
  if (!p.latest) return p.moreAllowed > 0 ? 'upload' : 'limit';
  if (p.latest.status === 'submitted') return p.latest.from === 'staff' ? 'checking_clinic' : 'checking_own';
  if (p.moreAllowed <= 0) return 'limit';
  if (p.latest.from === 'portal' && p.latest.status === 'rejected' && p.rejectReason) return 'rejected_own';
  return p.latest.from === 'staff' ? 'rejected_clinic' : 'upload';
}

/**
 * What "Remove your payment screenshot?" shows (design/parent-booking/withdraw-proof.md §4.5; ADR 0057; SKILL.md
 * §5.29), from the newest screenshot on the parent's own seat. Only `confirm` offers the button; the API and the
 * database decide again when it is pressed.
 */
export type RemoveState = 'confirm' | 'approved' | 'rejected' | 'removed' | 'clinic' | 'none';
export function removeState(seat: Pick<PortalSeatDetail, 'state' | 'payment' | 'own'>, over: boolean): RemoveState {
  const latest = seat.payment?.latest;
  if (over || !seat.own || !latest) return 'none';
  switch (latest.status) {
    case 'approved':
      return 'approved';
    case 'rejected':
      return 'rejected';
    case 'withdrawn':
      return 'removed';
    default:
      if (seat.state !== 'waiting_for_payment') return 'none';
      return latest.from === 'staff' ? 'clinic' : 'confirm';
  }
}

/**
 * What the API said to "Remove screenshot" (withdraw-proof.md §4.5, §4.6).
 * - `unsure` (PP-77) and `working` (PP-78): the same key is sent again (§11.5).
 * - `changed`: a definite "no": the page reads the appointment again and shows where the screenshot stands.
 * - `missing`: not the parent's own seat, or no such appointment: the "can't be found" page (§4.4).
 */
export type RemoveAnswer = 'ok' | 'unsure' | 'working' | 'wait' | 'changed' | 'missing';
export function removeAnswer(status: number, code: string | undefined): RemoveAnswer {
  if (status >= 200 && status < 300) return 'ok';
  if (code === 'request_in_progress') return 'working';
  if (status === 429) return 'wait';
  if (code === 'not_found') return 'missing';
  return code && status >= 400 && status < 500 ? 'changed' : 'unsure';
}

/** PP-64: "After you remove this one, you can send 2 more." */
export function removeMoreText(n: number): string {
  return `A booking can take 3 screenshots. After you remove this one, you can send ${n} more.`;
}

/** PP-08: "You can send 2 more screenshots for this booking." */
export function moreText(n: number): string {
  return `You can send ${n} more screenshot${n === 1 ? '' : 's'} for this booking.`;
}

/** Whether an "Already paid?" box belongs on S6: a proof was sent or approved for this seat (spec S6). */
export function paidSomething(seat: Pick<PortalSeatDetail, 'payment'>): boolean {
  const p = seat.payment;
  return !!p && p.proofs > 0 && !!p.latest && (p.latest.status === 'submitted' || p.latest.status === 'approved');
}

/** S3's sentence after the bold line: "Mika's Initial Assessment, Mon 18 Jan 2027, 10:00 to 11:00 AM, online." */
export function bookedLine(name: string, a: Pick<PortalAppointment, 'service' | 'start' | 'end' | 'mode'>): string {
  return `${name}’s ${a.service}, ${whenLong(a.start, a.end)}, ${a.mode === 'online' ? 'online' : 'at our Binondo clinic'}.`;
}

/** The status chip of a seat. */
export function chipOf(state: PortalSeatDetail['state']): 'payment' | 'clinic' | 'confirmed' | 'cancelled' | null {
  if (state === 'waiting_for_payment') return 'payment';
  if (state === 'waiting_for_clinic') return 'clinic';
  if (state === 'confirmed') return 'confirmed';
  if (state === 'cancelled') return 'cancelled';
  return null;
}

/** "Mika’s" */
export function possessive(name: string): string {
  return `${name}’s`;
}
