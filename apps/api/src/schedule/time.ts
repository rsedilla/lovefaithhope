// Pure date and link helpers for the schedule routes. No booking rule lives here (SKILL.md §5.13, §15.6): only
// calendar-date arithmetic for the views, the wire format of instants (§11.1) and the shape checks of a link
// (§7.2). The database turns dates into instants with 'Asia/Manila' (§6.5); this file never does.

export const CLINIC_TZ = 'Asia/Manila';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date written YYYY-MM-DD (so 2027-02-30 is refused). */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const m = DATE.exec(value);
  if (!m) {
    return false;
  }
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return y >= 2000 && y <= 2100 && t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function toUtc(date: string): Date {
  const m = DATE.exec(date)!;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function fromUtc(t: Date): string {
  return t.toISOString().slice(0, 10);
}

/** Calendar-date arithmetic, with no time zone involved. */
export function addDays(date: string, days: number): string {
  const t = toUtc(date);
  t.setUTCDate(t.getUTCDate() + days);
  return fromUtc(t);
}

export type CalendarView = 'day' | 'week' | 'month';

/**
 * The dates a view covers, both inclusive. A week runs Sunday to Saturday (design/therapist-calendar/notes.md,
 * assumption 1); a month is the calendar month.
 */
export function viewRange(view: CalendarView, date: string): { from: string; to: string } {
  if (view === 'day') {
    return { from: date, to: date };
  }
  const t = toUtc(date);
  if (view === 'week') {
    const from = addDays(date, -t.getUTCDay());
    return { from, to: addDays(from, 6) };
  }
  const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0));
  return { from: fromUtc(first), to: fromUtc(last) };
}

/** ISO 8601 with a numeric offset: 2027-01-25T09:00+08:00 or with seconds, or Z. No bare local times (§11.1). */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export function isInstant(value: unknown): value is string {
  return typeof value === 'string' && INSTANT.test(value) && isCalendarDate(value.slice(0, 10)) && !Number.isNaN(Date.parse(value));
}

/** An instant as the API sends it: clinic wall clock with its offset, e.g. 2027-01-25T09:00:00+08:00 (§11.1). */
export function clinicIso(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CLINIC_TZ,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  const offsetMin = Math.round((wall - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
  const sign = offsetMin < 0 ? '-' : '+';
  const abs = Math.abs(offsetMin);
  const two = (v: number): string => String(v).padStart(2, '0');
  return `${new Date(wall).toISOString().slice(0, 19)}${sign}${two(Math.floor(abs / 60))}:${two(abs % 60)}`;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isClockTime(value: unknown): value is string {
  return typeof value === 'string' && HHMM.test(value);
}

export interface HoursBlock {
  readonly start: string;
  readonly end: string;
  readonly online: boolean;
  readonly faceToFace: boolean;
}

/**
 * Why a day's blocks can't be saved, or null. The database refuses the same things (CHECKs and the exclusion
 * constraint, DM 1.5); this only gives the screen a field error before the write.
 */
export function blocksProblem(blocks: readonly HoursBlock[]): 'order' | 'mode' | 'overlap' | null {
  for (const b of blocks) {
    if (b.end <= b.start) {
      return 'order';
    }
    if (!b.online && !b.faceToFace) {
      return 'mode';
    }
  }
  const sorted = [...blocks].sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i]!.start < sorted[i - 1]!.end) {
      return 'overlap';
    }
  }
  return null;
}

export const LINK_MAX = 500;

export type LinkProblem = 'not_https' | 'too_long' | 'not_a_link';

/**
 * The host as the database reads it out of a saved link: the same pattern as the SQL in schedule.sql.ts and
 * the change log (migration 0002 audit.redact). Null when the text has no host there.
 */
export function shownHost(value: string): string | null {
  return /^https:\/\/([^/:?#]+)/.exec(value)?.[1] ?? null;
}

/**
 * Shape of a meeting link (SKILL.md §7.2, DM 1.8): https://, at most 500 characters, no spaces. The screens
 * show only the host, taken out by the database (shownHost above), so a link is also refused when a browser
 * would open a different host than the one shown:
 * - a backslash anywhere: browsers read "\" as "/", so "https://other.example\.zoom.us/" opens other.example;
 * - an "@" anywhere: "https://zoom.us@other.example/" opens other.example;
 * - any other form where the shown host is not, letter for letter, the host the URL parser finds (a host in
 *   percent-escapes, in non-ASCII letters, in brackets, or a number the parser rewrites).
 */
export function linkProblem(value: string): LinkProblem | null {
  if (value.length > LINK_MAX) {
    return 'too_long';
  }
  if (!value.startsWith('https://')) {
    return 'not_https';
  }
  if (/[\s\p{Cc}\\@]/u.test(value)) {
    return 'not_a_link';
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'not_a_link';
  }
  if (url.protocol !== 'https:' || url.hostname === '' || url.username !== '' || url.password !== '') {
    return 'not_a_link';
  }
  if (shownHost(value)?.toLowerCase() !== url.hostname) {
    return 'not_a_link';
  }
  return null;
}

/** True for zoom.us and its subdomains. Only for the screen's warning (§16.16): any https host may be saved. */
export function isZoomHost(host: string | null): boolean {
  if (!host) {
    return false;
  }
  const h = host.toLowerCase();
  return h === 'zoom.us' || h.endsWith('.zoom.us');
}
