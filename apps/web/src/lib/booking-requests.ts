import type { components } from '@/api/schema';
import { clockOf, dateOf, shortDay, shortDayYear, time12 } from './schedule.ts';

// Words and answers of the clinic's Booking requests page (design/staff-dashboard/booking-requests/spec.md; ADR 0056;
// SKILL.md §5.35). Pure functions, so the rules of the page can be tested without a browser. Nothing here holds a
// booking rule: the API and the database decide what may be confirmed or declined.

export type BookingRequest = components['schemas']['BookingRequest'];
type Short = BookingRequest['child'];

/** "Yna S.": the short name staff lists use (BQ-07). */
export function shortOf(n: Short): string {
  return n.initial ? `${n.firstName} ${n.initial}.` : n.firstName;
}

/** Whole days from `today` to the session's day, both clinic dates: 0 today, 1 tomorrow, -1 yesterday. */
export function daysFromToday(start: string, today: string): number {
  const day = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));
  return Math.round((day(dateOf(start)) - day(today)) / 86_400_000);
}

/** "2:00 to 3:00 PM", "11:00 AM to 12:00 PM". */
export function timesTo(start: string, end: string): string {
  const a = clockOf(start);
  const b = clockOf(end);
  const otherHalf = Number(a.slice(0, 2)) < 12 !== Number(b.slice(0, 2)) < 12;
  return `${time12(a, otherHalf)} to ${time12(b)}`;
}

function dayWord(start: string, today: string): string {
  const n = daysFromToday(start, today);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : shortDay(dateOf(start));
}

/** BQ-05: "Today, 2:00 to 3:00 PM", "Tomorrow, …", "Fri 15 Jan, …". */
export function rowWhen(r: Pick<BookingRequest, 'start' | 'end'>, today: string): string {
  return `${dayWord(r.start, today)}, ${timesTo(r.start, r.end)}`;
}

/**
 * BQ-06, the line under the time. A row that already says "Today" or "Tomorrow" gets the full date; the others say how
 * far away the day is.
 */
export function rowDay(r: Pick<BookingRequest, 'start'>, today: string): string {
  const n = daysFromToday(r.start, today);
  if (n === 0 || n === 1) return shortDayYear(dateOf(r.start));
  if (n === -1) return 'Yesterday';
  return n > 0 ? `In ${n} days` : `${-n} days ago`;
}

/** "today, 3:00 PM", "Fri 15 Jan, 2:00 PM": the day and start time inside a button's name (BQ-11). */
export function whenSpoken(r: Pick<BookingRequest, 'start'>, today: string): string {
  const word = dayWord(r.start, today);
  return `${word === 'Today' || word === 'Tomorrow' ? word.toLowerCase() : word}, ${time12(clockOf(r.start))}`;
}

/** "Mon 18 Jan, 10:00 to 11:00 AM": a day and time range inside a sentence (BQ-34, BQ-52, BQ-65). */
export function whenFull(r: Pick<BookingRequest, 'start' | 'end'>): string {
  return `${shortDay(dateOf(r.start))}, ${timesTo(r.start, r.end)}`;
}

/** BQ-09: "Booked Mon 11 Jan" or "Booked today, 8:12 AM". */
export function bookedText(r: Pick<BookingRequest, 'bookedAt'>, today: string): string {
  return dateOf(r.bookedAt) === today ? `Booked today, ${time12(clockOf(r.bookedAt))}` : `Booked ${shortDay(dateOf(r.bookedAt))}`;
}

/** BQ-08: "Speech Therapy, online". */
export function serviceLine(r: Pick<BookingRequest, 'service' | 'mode'>): string {
  return `${r.service}, ${r.mode === 'online' ? 'online' : 'face-to-face'}`;
}

/** The two groups of the list (spec §2.1): the server's clock decides which a booking is in, never the phone's. */
export function groups<T extends Pick<BookingRequest, 'sessionEnded'>>(rows: readonly T[]): { waiting: T[]; passed: T[] } {
  return { waiting: rows.filter((r) => !r.sessionEnded), passed: rows.filter((r) => r.sessionEnded) };
}

/**
 * BQ-74: "this one" for one booking, "these" for more. It promises no email: whether a cancellation reaches the family
 * depends on the contact (an address, a link that hasn't ended, §8.25), and the Cancel page says which.
 */
export function passedNote(n: number): string {
  const which = n === 1 ? 'this one' : 'these';
  const it = n === 1 ? 'it' : 'them';
  return `Nobody answered ${which} before ${n === 1 ? 'its' : 'their'} session time. If the session happened, record ${it}: that confirms ${it}, and no email goes out. If it didn’t, cancel ${it}: the Cancel page says whether the family is emailed.`;
}

export const calendarDay = (start: string): string => `/staff/calendar?view=day&date=${dateOf(start)}`;
export const LIST = '/staff/booking-requests';
export const cantConfirm = (appointmentId: string): string => `${LIST}/cant-confirm?id=${appointmentId}`;

type People = Pick<BookingRequest, 'child' | 'parent'>;

/** BQ-75: the note on the row of a booking whose contact's link to the client has ended, where Confirm would be. */
export function endedRowNote(r: People): string {
  return `${shortOf(r.parent)}’s link to ${shortOf(r.child)} has ended, so this booking can’t be confirmed.`;
}

/** BQ-76, BQ-77: why it can't be confirmed and what to do instead. Never "try again": trying again can't help (§5.18). */
export function endedBody(r: People): string {
  const child = r.child.firstName;
  return `${r.parent.firstName}’s link to ${child} has ended, so the booking can’t be confirmed with them. Decline it. If the session should still happen, book it again with a contact who is linked to ${child}.`;
}

/**
 * BQ-55, BQ-72, BQ-77: what the "Would another time work?" box says, or null when Move isn't offered: moving can't
 * make a booking confirmable once the contact's link has ended. The box never promises an email the API didn't.
 */
export function moveNote(r: Pick<BookingRequest, 'parent' | 'willEmail' | 'contactLinked'>): string | null {
  if (!r.contactLinked) return null;
  return r.willEmail
    ? `Moving keeps the booking and emails ${r.parent.firstName} the new time. It still waits for your answer after the move.`
    : 'Moving keeps the booking. Nobody is emailed about the new time. It still waits for your answer after the move.';
}

/** BQ-78, and the last part of BQ-63: the contact's link has ended. It names no one to tell; the clinic decides. */
const ENDED_NO_EMAIL = 'No email goes out for this one. Decide who needs to know, then tell them yourself.';
const LINKED_NO_EMAIL = 'No email goes out for this one. Please tell the family yourself.';

/** BQ-62, BQ-63: the declined box, from the answer to Decline, never from what the page loaded. */
export function declinedNote(r: { readonly parent: string; readonly emailQueued: boolean; readonly linkEnded: boolean }): string {
  if (r.emailQueued) return `The time is free again. An email is on its way to ${r.parent}. It doesn’t say why.`;
  return `The time is free again. ${r.linkEnded ? ENDED_NO_EMAIL : LINKED_NO_EMAIL}`;
}

/** BQ-64: a contact whose link has ended gets no email, so none is mentioned. */
export function unsureDeclineNote(r: Pick<BookingRequest, 'parent' | 'contactLinked'>): string {
  return r.contactLinked
    ? `Check the connection, then try again. It won’t be declined twice, and ${r.parent.firstName} won’t get two emails.`
    : 'Check the connection, then try again. It won’t be declined twice.';
}

/** BQ-54, BQ-73, BQ-78: the numbered list of "What declining does". Item 3 only for a contact who can book in the portal. */
export function decliningDoes(r: Pick<BookingRequest, 'parent' | 'willEmail' | 'contactLinked' | 'contactCanBook'>): string[] {
  const parent = r.parent.firstName;
  return [
    'The booking is cancelled, and the time is free again.',
    !r.contactLinked
      ? ENDED_NO_EMAIL
      : r.willEmail
        ? `${parent} gets an email that the clinic could not confirm this booking. It doesn’t say why.`
        : LINKED_NO_EMAIL,
    ...(r.contactLinked && r.contactCanBook ? [`${parent} can book another time in the portal.`] : []),
  ];
}

/**
 * What the API said to Confirm or Decline (spec §3 and §4).
 * - `unsure`: no answer came back, or the server failed: the same key is sent again (§11.5).
 * - `working`: the first try is still running (409 request_in_progress): the same key again.
 * - `moved`: the family moved it (409 booking_changed): read the booking again.
 * - `ended`: the contact's link to the client has ended (409 link_ended, Confirm only): it can only be declined.
 * - `refused`: anything else. Nothing was changed.
 */
export type Answer = 'ok' | 'unsure' | 'working' | 'moved' | 'cancelled' | 'already' | 'payment' | 'over' | 'ended' | 'gone' | 'refused';

export function answerOf(status: number, code: string | undefined): Answer {
  if (status >= 200 && status < 300) return 'ok';
  switch (code) {
    case 'request_in_progress':
      return 'working';
    case 'booking_changed':
      return 'moved';
    case 'appointment_closed':
      return 'cancelled';
    case 'already_confirmed':
      return 'already';
    case 'payment_needed':
      return 'payment';
    case 'session_over':
      return 'over';
    case 'link_ended':
      return 'ended';
    case 'not_found':
      return 'gone';
    default:
      // A 4xx with a code is the API's definite "no"; anything else (no answer, a server error, a proxy's page) is unknown.
      return code && status >= 400 && status < 500 ? 'refused' : 'unsure';
  }
}

/** A definite answer: the next press is a new answer with a new key. After `unsure` and `working` the key is kept. */
export function settles(a: Answer): boolean {
  return a !== 'unsure' && a !== 'working';
}

/** The booking no longer waits in the list: the row is replaced by its box and the menu count drops (spec §3 rules). */
export function leavesList(a: Answer): boolean {
  return a === 'ok' || a === 'cancelled' || a === 'already';
}
