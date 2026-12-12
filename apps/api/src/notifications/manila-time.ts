// One formatter for every email the API sends (design/booking-emails/spec.md §4, D5): Manila time, `en-PH`,
// 12-hour clock, so a date reads "January 18, 2027" and a time "10:00 AM" in every email. SKILL.md §11.1: the clinic
// time zone is Asia/Manila. Pure functions of their input; the caller passes "now" where it matters.

const ZONE = 'Asia/Manila';

const LONG_DATE = new Intl.DateTimeFormat('en-PH', { timeZone: ZONE, year: 'numeric', month: 'long', day: 'numeric' });
const WEEKDAY_DATE = new Intl.DateTimeFormat('en-PH', { timeZone: ZONE, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
const SHORT_DATE = new Intl.DateTimeFormat('en-PH', { timeZone: ZONE, weekday: 'short', month: 'long', day: 'numeric' });
const TIME = new Intl.DateTimeFormat('en-PH', { timeZone: ZONE, hour: 'numeric', minute: '2-digit', hour12: true });
const DAY_KEY = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** ICU may put a narrow or no-break space before AM/PM; emails use a plain space. */
function plain(text: string): string {
  return text.replace(/[\u202f\u00a0]/g, ' ');
}

/** {date} and {time} in Manila time (the recovery codes notice, W37). */
export function manilaDateTime(at: Date): { date: string; time: string } {
  return { date: plain(LONG_DATE.format(at)), time: manilaTime(at) };
}

/** "Monday, January 18, 2027" (booking emails, {date}). */
export function manilaWeekdayDate(at: Date): string {
  return plain(WEEKDAY_DATE.format(at));
}

/** "Mon, January 18" (booking email subjects, {short_date}). */
export function manilaShortDate(at: Date): string {
  return plain(SHORT_DATE.format(at));
}

/** "10:00 AM" ({start_time}). */
export function manilaTime(at: Date): string {
  return plain(TIME.format(at));
}

function timeAndPeriod(at: Date): { clock: string; period: string } {
  const parts = TIME.formatToParts(at);
  const period = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
  const clock = parts
    .filter((p) => p.type === 'hour' || p.type === 'minute' || (p.type === 'literal' && p.value === ':'))
    .map((p) => p.value)
    .join('');
  return { clock, period: period.toUpperCase() };
}

/** "10:00 to 11:00 AM" when both ends share AM/PM, else "11:30 AM to 12:30 PM" ({time_range}, spec §4). */
export function manilaTimeRange(start: Date, end: Date): string {
  const a = timeAndPeriod(start);
  const b = timeAndPeriod(end);
  return a.period === b.period ? `${a.clock} to ${b.clock} ${b.period}` : `${a.clock} ${a.period} to ${b.clock} ${b.period}`;
}

/** The Manila calendar day as a number of days, to compare two instants by date. */
function manilaDayNumber(at: Date): number {
  const [y, m, d] = DAY_KEY.format(at).split('-').map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / 86_400_000);
}

/** "today", "tomorrow" or "on Mon, January 18", by the Manila date of `at` seen from `now` ({relative_day}). */
export function manilaRelativeDay(at: Date, now: Date): string {
  const days = manilaDayNumber(at) - manilaDayNumber(now);
  if (days === 0) {
    return 'today';
  }
  if (days === 1) {
    return 'tomorrow';
  }
  return `on ${manilaShortDate(at)}`;
}

/**
 * A period in whole minutes as words, for {notice_period}: "24 hours", "2 days", "90 minutes". Days only from 3 days
 * up and when exact, so the usual windows ("24 hours", "48 hours") read as the clinic says them.
 */
export function periodWords(minutes: number): string {
  const unit = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (minutes % 60 !== 0) {
    return unit(minutes, 'minute');
  }
  const hours = minutes / 60;
  if (hours >= 72 && hours % 24 === 0) {
    return unit(hours / 24, 'day');
  }
  return unit(hours, 'hour');
}
