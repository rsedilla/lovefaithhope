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

/** BQ-15: "this one" for one booking, "these" for more. */
export function passedNote(n: number): string {
  const which = n === 1 ? 'this one' : 'these';
  const it = n === 1 ? 'it' : 'them';
  return `Nobody answered ${which} before ${n === 1 ? 'its' : 'their'} session time. If the session happened, record ${it}: that confirms ${it}, and no email goes out. If it didn’t, cancel ${it}: the family gets the cancellation email.`;
}

export const calendarDay = (start: string): string => `/staff/calendar?view=day&date=${dateOf(start)}`;
export const LIST = '/staff/booking-requests';
export const cantConfirm = (appointmentId: string): string => `${LIST}/cant-confirm?id=${appointmentId}`;

/**
 * What the API said to Confirm or Decline (spec §3 and §4).
 * - `unsure`: no answer came back, or the server failed: the same key is sent again (§11.5).
 * - `working`: the first try is still running (409 request_in_progress): the same key again.
 * - `moved`: the family moved it (409 booking_changed): read the booking again.
 * - `refused`: anything else. Nothing was changed.
 */
export type Answer = 'ok' | 'unsure' | 'working' | 'moved' | 'cancelled' | 'already' | 'payment' | 'over' | 'gone' | 'refused';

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
