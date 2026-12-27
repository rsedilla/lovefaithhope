import type { components } from '@/api/schema';

// Dates, times and words for the staff schedule screens (availability, time off, calendar). Pure functions: no
// API calls, nothing stored. The API sends every instant as clinic wall clock with its offset, for example
// 2027-01-25T09:00:00+08:00 (SKILL.md §11.1), so the date and the time are read straight from the text and no
// time-zone arithmetic happens in the browser. No booking rule lives here (§5.13).

type S = components['schemas'];
export type WeeklyHours = S['WeeklyHours'];
export type DayHours = S['DayHours'];
export type HoursBlock = S['HoursBlockDto'];
export type TimeOffItem = S['TimeOffItem'];
export type BookedSession = S['BookedSession'];
export type TherapistLink = S['TherapistLink'];
export type AppointmentLink = S['AppointmentLink'];
export type CalendarData = S['Calendar'];
export type CalendarAppointment = S['CalendarAppointment'];
export type CalendarBlock = S['CalendarBlock'];
export type CalendarSeat = S['CalendarSeat'];
export type CalendarView = 'day' | 'week' | 'month';
export type TimeOffKind = TimeOffItem['kind'];

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

export const KIND_LABEL: Record<TimeOffKind, string> = { leave: 'Leave', training: 'Training', holiday: 'Holiday', other: 'Other' };

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isYmd(value: string | null | undefined): value is string {
  if (!value) return false;
  const m = DATE.exec(value);
  if (!m) return false;
  const t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return t.toISOString().slice(0, 10) === value;
}

function utc(ymd: string): Date {
  const m = DATE.exec(ymd)!;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

export function addDays(ymd: string, days: number): string {
  const t = utc(ymd);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/** Same day in another month, kept inside that month (31 Jan + 1 month = 28 Feb). */
export function addMonths(ymd: string, months: number): string {
  const t = utc(ymd);
  const day = t.getUTCDate();
  t.setUTCDate(1);
  t.setUTCMonth(t.getUTCMonth() + months);
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
}

/** 0 = Sunday. */
export function dow(ymd: string): number {
  return utc(ymd).getUTCDay();
}

/** 1 = Monday … 7 = Sunday. */
export function isoWeekday(ymd: string): number {
  return dow(ymd) || 7;
}

/** The Sunday that starts the week (design/therapist-calendar/notes.md, assumption 1). */
export function weekStart(ymd: string): string {
  return addDays(ymd, -dow(ymd));
}

export function monthStart(ymd: string): string {
  return `${ymd.slice(0, 8)}01`;
}

export function daysInMonth(ymd: string): number {
  const t = utc(ymd);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
}

/** The first date on or after `from` that falls on an ISO weekday. */
export function nextWeekday(from: string, iso: number): string {
  let d = from;
  while (isoWeekday(d) !== iso) d = addDays(d, 1);
  return d;
}

/** Today's date in the clinic's time zone. */
export function manilaToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  return `${p('year')}-${p('month')}-${p('day')}`;
}

/** "Wed 13 Jan" */
export function shortDay(ymd: string): string {
  const t = utc(ymd);
  return `${DOW_SHORT[t.getUTCDay()]} ${t.getUTCDate()} ${MON_SHORT[t.getUTCMonth()]}`;
}

/** "Wed 13 Jan 2027" */
export function shortDayYear(ymd: string): string {
  return `${shortDay(ymd)} ${ymd.slice(0, 4)}`;
}

/** "Wednesday 13 January" */
export function longDay(ymd: string): string {
  const t = utc(ymd);
  return `${DOW_LONG[t.getUTCDay()]} ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`;
}

export function monthTitle(ymd: string): string {
  const t = utc(ymd);
  return `${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}`;
}

/** "10–16 January 2027", "31 Jan – 6 Feb 2027" */
export function weekTitle(ymd: string): string {
  const a = utc(weekStart(ymd));
  const b = utc(addDays(weekStart(ymd), 6));
  if (a.getUTCMonth() === b.getUTCMonth()) {
    return `${a.getUTCDate()}–${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
  }
  return `${a.getUTCDate()} ${MON_SHORT[a.getUTCMonth()]} – ${b.getUTCDate()} ${MON_SHORT[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
}

/** The date part of an instant the API sent (clinic wall clock). */
export function dateOf(instant: string): string {
  return instant.slice(0, 10);
}

/** The HH:MM part of an instant the API sent (clinic wall clock). */
export function clockOf(instant: string): string {
  return instant.slice(11, 16);
}

/** "9:00 AM" from "09:00" (12-hour clock, design/therapist-calendar/notes.md). */
export function time12(hhmm: string, withPeriod = true): string {
  const h = Number(hhmm.slice(0, 2));
  const m = hhmm.slice(3, 5);
  const text = `${h % 12 === 0 ? 12 : h % 12}:${m}`;
  return withPeriod ? `${text} ${h < 12 ? 'AM' : 'PM'}` : text;
}

/** "9:00 AM–12:00 PM", or "1:00–5:00 PM" when both are in the same half of the day. */
export function timeRange(start: string, end: string): string {
  const same = Number(start.slice(0, 2)) < 12 === Number(end.slice(0, 2)) < 12;
  return `${time12(start, !same)}–${time12(end)}`;
}

export function hourLabel(hour: number): string {
  return `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** "Mon 18 Jan, 2:00 PM" */
export function whenText(start: string): string {
  return `${shortDay(dateOf(start))}, ${time12(clockOf(start))}`;
}

/** "Mon 18 Jan, 1:00–2:00 PM" */
export function whenRange(start: string, end: string): string {
  return `${shortDay(dateOf(start))}, ${timeRange(clockOf(start), clockOf(end))}`;
}

/** An instant for the API: clinic wall clock with the Philippines' fixed offset (§11.1). */
export function instant(ymd: string, hhmm: string): string {
  return `${ymd}T${hhmm}:00+08:00`;
}

/** Half-hour steps for the time pickers. A step of the form, not a booking rule. */
export function clockOptions(): string[] {
  const out: string[] = [];
  for (let h = 0; h < 24; h += 1) {
    for (const m of ['00', '30']) out.push(`${String(h).padStart(2, '0')}:${m}`);
  }
  return out;
}

export function modesText(block: Pick<HoursBlock, 'online' | 'faceToFace'>): string {
  if (block.online && block.faceToFace) return 'Online and face-to-face';
  return block.online ? 'Online only' : 'Face-to-face only';
}

/** "Mon 25 Jan, all day", "Mon 25 – Wed 27 Jan, all day", "Fri 5 Feb, 1:00–6:00 PM". */
export function periodText(start: string, end: string): string {
  const [d1, t1, d2, t2] = [dateOf(start), clockOf(start), dateOf(end), clockOf(end)];
  if (t1 === '00:00' && t2 === '00:00') {
    const last = addDays(d2, -1);
    return last === d1 ? `${shortDay(d1)}, all day` : `${shortDay(d1)} – ${shortDay(last)}, all day`;
  }
  if (d1 === d2) return `${shortDay(d1)}, ${timeRange(t1, t2)}`;
  return `${shortDay(d1)}, ${time12(t1)} – ${shortDay(d2)}, ${time12(t2)}`;
}

/**
 * Why a link can't be saved, as the API will say too (§7.2; the same checks as apps/api/src/schedule/time.ts,
 * and the API checks again). A backslash or an "@" anywhere is refused, and so is any link whose host as the
 * screens show it is not the host a browser opens: "https://other.example\.zoom.us/" opens other.example.
 */
export function linkProblem(value: string): 'not_https' | 'too_long' | 'not_a_link' | null {
  if (value.length > 500) return 'too_long';
  if (!value.startsWith('https://')) return 'not_https';
  if (/[\s\p{Cc}\\@]/u.test(value)) return 'not_a_link';
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.hostname === '' || u.username !== '' || u.password !== '') return 'not_a_link';
    const shown = /^https:\/\/([^/:?#]+)/.exec(value)?.[1];
    if (shown?.toLowerCase() !== u.hostname) return 'not_a_link';
  } catch {
    return 'not_a_link';
  }
  return null;
}

/** False for a link that isn't on zoom.us: the screen warns, the link can still be saved (§16.16). */
export function looksLikeZoom(value: string): boolean {
  if (linkProblem(value) !== null) return false;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === 'zoom.us' || host.endsWith('.zoom.us');
  } catch {
    return false;
  }
}

export const LINK_ERRORS: Record<string, string> = {
  not_https: 'This link doesn’t start with https://. Copy the whole link from Zoom and paste it again.',
  too_long: 'This link is too long. Copy the link from Zoom and paste it again.',
  not_a_link: 'This doesn’t look like a meeting link. Copy the whole link from Zoom and paste it again.',
};

// ---- calendar ----

export type SessionKind = 'confirmed' | 'payment' | 'clinic' | 'cancelled';

export function sessionKind(a: CalendarAppointment): SessionKind {
  if (a.status === 'cancelled') return 'cancelled';
  if (a.unconfirmedSeats.some((s) => s.state === 'waiting_for_payment')) return 'payment';
  if (a.unconfirmedSeats.length > 0) return 'clinic';
  return 'confirmed';
}

const name = (s: CalendarSeat): string => s.firstName ?? 'Client';

/** "Mia", "Jun + Rafa", "4 children". Never a family name (the API sends first names only). */
export function sessionNames(a: CalendarAppointment): string {
  const live = [...a.confirmedSeats, ...a.unconfirmedSeats];
  const seats = live.length > 0 ? live : a.otherSeats;
  if (seats.length === 0) return 'No one booked';
  if (seats.length > 2) return `${seats.length} children`;
  return seats.map(name).join(' + ');
}

/** The status words for a session that isn't fully confirmed; null when it is. */
export function sessionStatusText(a: CalendarAppointment): string | null {
  const kind = sessionKind(a);
  if (kind === 'cancelled') return 'Cancelled';
  if (kind === 'confirmed') return null;
  const total = a.confirmedSeats.length + a.unconfirmedSeats.length;
  const pay = a.unconfirmedSeats.filter((s) => s.state === 'waiting_for_payment').length;
  const clinic = a.unconfirmedSeats.length - pay;
  const parts: string[] = [];
  if (pay > 0) parts.push(total > 1 ? `${pay} of ${total} waiting for payment` : 'Waiting for payment');
  if (clinic > 0) parts.push(total > 1 ? `${clinic} of ${total} waiting for clinic` : 'Waiting for clinic');
  return parts.join(', ');
}

export function modeLine(a: Pick<CalendarAppointment, 'mode' | 'room'>): string {
  if (a.mode === 'online') return 'Online';
  return a.room ? `Face-to-face, ${a.room}` : 'Face-to-face';
}

/** "2:00–3:00 PM, Jun + Rafa, Dyad session, online, 1 of 2 waiting for payment." */
export function sessionLabel(a: CalendarAppointment): string {
  const status = sessionStatusText(a);
  return `${timeRange(clockOf(a.start), clockOf(a.end))}, ${sessionNames(a)}, ${a.service}, ${modeLine(a).toLowerCase()}${status ? `, ${status.toLowerCase()}` : ''}. Open details.`;
}

/**
 * SU-102: a seat waiting for payment whose contact's link has ended, in the session panel. No contact is named: the
 * calendar doesn't hold the name. What to do only when it is the session's one seat, because it cancels the session.
 */
export function endedSeatText(firstName: string | null | undefined, only: boolean): string {
  const child = firstName ?? 'this client';
  const why = `The contact’s link to ${child} has ended, so this seat can’t be confirmed, even with a payment.`;
  return only ? `${why} Cancel the session. If it should still happen, book it again with a contact who is linked to ${child}.` : why;
}

export interface DaySummary {
  readonly sessions: number;
  readonly waiting: number;
  readonly cancelled: number;
  readonly off: boolean;
}

/** Whether a blocked period covers any part of a date. */
export function blockOnDay(b: Pick<CalendarBlock, 'start' | 'end'>, ymd: string): boolean {
  return b.start < instant(addDays(ymd, 1), '00:00') && b.end > instant(ymd, '00:00');
}

/** Whether a blocked period covers any part of the hour that starts at `hour` on a date. */
export function blockOnHour(b: Pick<CalendarBlock, 'start' | 'end'>, ymd: string, hour: number): boolean {
  const from = instant(ymd, `${String(hour).padStart(2, '0')}:00`);
  const to = hour === 23 ? instant(addDays(ymd, 1), '00:00') : instant(ymd, `${String(hour + 1).padStart(2, '0')}:00`);
  return b.start < to && b.end > from;
}

export function daySummary(data: Pick<CalendarData, 'appointments' | 'blocked'>, ymd: string): DaySummary {
  const mine = data.appointments.filter((a) => dateOf(a.start) === ymd);
  const live = mine.filter((a) => a.status !== 'cancelled');
  return {
    sessions: live.length,
    waiting: live.filter((a) => sessionKind(a) !== 'confirmed').length,
    cancelled: mine.length - live.length,
    off: data.blocked.some((b) => blockOnDay(b, ymd)),
  };
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The counts line under the toolbar. Cancelled sessions are not counted as sessions. */
export function summaryParts(data: Pick<CalendarData, 'appointments' | 'blocked'>): string[] {
  const live = data.appointments.filter((a) => a.status !== 'cancelled');
  const pay = live.filter((a) => sessionKind(a) === 'payment').length;
  const clinic = live.filter((a) => sessionKind(a) === 'clinic').length;
  const cancelled = data.appointments.length - live.length;
  const parts = [plural(live.length, 'session')];
  if (pay > 0) parts.push(`${pay} waiting for payment`);
  if (clinic > 0) parts.push(`${clinic} waiting for clinic`);
  if (cancelled > 0) parts.push(`${cancelled} cancelled`);
  if (data.blocked.length > 0) parts.push(plural(data.blocked.length, 'time blocked', 'times blocked'));
  return parts;
}

/** The hours a day or week view shows: the working day of the design (8 AM to 5 PM), wider when a session or blocked time needs it. */
export function hourSpan(data: Pick<CalendarData, 'appointments' | 'blocked'>, days: readonly string[]): number[] {
  let first = 8;
  let last = 17;
  for (const a of data.appointments) {
    if (!days.includes(dateOf(a.start))) continue;
    first = Math.min(first, Number(clockOf(a.start).slice(0, 2)));
    last = Math.max(last, Number(clockOf(a.start).slice(0, 2)));
  }
  for (const b of data.blocked) {
    for (const d of days) {
      if (dateOf(b.start) === d && clockOf(b.start) !== '00:00') {
        first = Math.min(first, Number(clockOf(b.start).slice(0, 2)));
        last = Math.max(last, Number(clockOf(b.start).slice(0, 2)));
      }
    }
  }
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

export function blockTitle(b: CalendarBlock): string {
  return b.kind === 'clinic_closed' ? `Clinic closed${b.label ? `: ${b.label}` : ''}` : 'Time off';
}

/** What a blocked period covers on one date: "all day" or "1:00–5:00 PM". */
export function blockTimeOnDay(b: Pick<CalendarBlock, 'start' | 'end'>, ymd: string): string {
  const from = dateOf(b.start) < ymd ? '00:00' : clockOf(b.start);
  const endsLater = b.end >= instant(addDays(ymd, 1), '00:00');
  if (from === '00:00' && endsLater) return 'all day';
  return endsLater ? `from ${time12(from)}` : timeRange(from, clockOf(b.end));
}
