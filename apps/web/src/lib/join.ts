import type { PortalAppointment, PortalSeatDetail } from './parent-booking.ts';
import { clockOf, dateOf, shortDay, time12 } from './schedule.ts';

// "Join on Zoom" for a parent: which state a session's Join zone is in, and what a tap's answer means
// (design/join-session/spec.md §4 and §5; ADR 0050; SKILL.md §7.4, §7.7). Pure functions: no browser APIs, no
// fetch and no clock of their own, so every row is unit-tested with a fake clock (scripts/join.test.mjs).
// The window in minutes and every time come from the API (§5.11). The screen only decides what to show: the API
// decides again on every tap (§7.4), and the link itself never passes through here (§7.8).

export type JoinPage = 'first' | 'appointment';

/** What the zone needs to know of a session (spec §2). */
export interface JoinSession {
  readonly id: string;
  readonly mode: PortalAppointment['mode'];
  readonly status: PortalAppointment['status'];
  readonly seat: PortalSeatDetail['state'];
  readonly start: string;
  readonly end: string;
  readonly joinWindowMinutes: number | null;
}

export function joinSession(
  a: Pick<PortalAppointment, 'id' | 'mode' | 'status' | 'start' | 'end' | 'joinWindowMinutes'>,
  seat: Pick<PortalSeatDetail, 'state'> | undefined,
): JoinSession {
  return {
    id: a.id,
    mode: a.mode,
    status: a.status,
    seat: seat?.state ?? 'waiting_for_clinic',
    start: a.start,
    end: a.end,
    joinWindowMinutes: a.joinWindowMinutes ?? null,
  };
}

/** The seats that have the link, as lfh.join_link() has them: also one the clinic recorded while the session runs (ADR 0053 Decision 9). */
const JOIN_SEATS: readonly PortalSeatDetail['state'][] = ['confirmed', 'attended', 'no_show'];
const mayJoin = (state: PortalSeatDetail['state']): boolean => JOIN_SEATS.includes(state);

/** The seat as the family sees it until the end: recorded while the session runs, it is still their confirmed one. */
export function seatUntilEnd<S extends Pick<PortalSeatDetail, 'state'>>(seat: S): S {
  return mayJoin(seat.state) ? { ...seat, state: 'confirmed' } : seat;
}

/** The seat the zone is about: a family with two children in one session gets in as soon as one seat may join (§7.4). */
export function joinSeat<S extends Pick<PortalSeatDetail, 'state'>>(seats: readonly S[]): S | undefined {
  return seats.find((s) => mayJoin(s.state)) ?? seats[0];
}

const ms = (instant: string): number => new Date(instant).getTime();

/** When the window opens: the start minus the clinic's setting, from the API. */
export function opensAt(s: Pick<JoinSession, 'start' | 'joinWindowMinutes'>): number {
  return ms(s.start) - (s.joinWindowMinutes ?? 0) * 60_000;
}

/** An instant as the API writes it: the clinic's wall clock with its offset, which has no daylight saving (§6.5). */
export function clinicInstant(at: number): string {
  return `${new Date(at + 8 * 3_600_000).toISOString().slice(0, 19)}+08:00`;
}

/** The window itself: from "join opens at" (included) to "ends at" (not included), for an online seat that may join. */
export function joinOpen(s: JoinSession, now: number): boolean {
  return s.mode === 'online' && s.status === 'confirmed' && mayJoin(s.seat) && now >= opensAt(s) && now < ms(s.end);
}

/**
 * The zone's state (spec §4), checked top to bottom: the first match wins. `none` = no zone. `also` (JZ-06) is the
 * first page only: open, not started, while an earlier session on the page also shows Join.
 */
export type JoinState = 'none' | 'after_confirm' | 'before' | 'open' | 'also' | 'started' | 'ended';

export interface JoinContext {
  readonly page: JoinPage;
  /** First page: an earlier session on the page is open too. */
  readonly earlierOpen?: boolean;
  /** Appointment page: "What happens next" shows, and already says when the button comes (PP-04). */
  readonly nextStepsShown?: boolean;
}

export function joinState(s: JoinSession, now: number, ctx: JoinContext): JoinState {
  if (s.status === 'cancelled' || s.seat === 'cancelled') return 'none'; // row 1
  if (s.mode !== 'online') return 'none'; // row 2
  if (s.status === 'completed' || now >= ms(s.end)) {
    // Row 3: only a session that was confirmed, and on the appointment page only on the day it ended.
    if (!mayJoin(s.seat) || (s.status !== 'confirmed' && s.status !== 'completed')) return 'none';
    return ctx.page === 'first' || dateOf(clinicInstant(now)) <= dateOf(s.end) ? 'ended' : 'none';
  }
  if (s.status !== 'confirmed' || !mayJoin(s.seat)) return ctx.nextStepsShown ? 'none' : 'after_confirm'; // row 4
  if (now < opensAt(s)) return 'before'; // row 5
  if (now >= ms(s.start)) return 'started'; // row 7
  return ctx.page === 'first' && ctx.earlierOpen ? 'also' : 'open'; // rows 8 and 9
}

/** The next moment a zone changes by itself: the opening, the start, the end, or midnight in the Philippines (spec §6). */
export function nextChange(sessions: readonly JoinSession[], now: number): number {
  const day = 86_400_000;
  const midnight = Math.floor((now + 8 * 3_600_000) / day) * day + day - 8 * 3_600_000;
  return Math.min(midnight, ...sessions.flatMap((s) => [opensAt(s), ms(s.start), ms(s.end)]).filter((t) => t > now));
}

// ---- words (spec §3) ----

export interface JoinLine {
  readonly id: string;
  readonly strong: string;
  readonly text: string;
}

const WAITING_ROOM = 'The therapist lets you in from Zoom’s waiting room.';

/** The line of a state: JZ-01 to JZ-06, JZ-14. Times in Philippine time, as the API sends them. */
export function joinLine(state: Exclude<JoinState, 'none'>, s: JoinSession, now: number): JoinLine {
  const end = time12(clockOf(s.end));
  switch (state) {
    case 'after_confirm':
      return { id: 'JZ-03', strong: '', text: 'After the clinic confirms this booking, you’ll see here when you can join on Zoom.' };
    case 'before': {
      const opens = clinicInstant(opensAt(s));
      const today = dateOf(opens) === dateOf(clinicInstant(now));
      const at = time12(clockOf(opens));
      return {
        id: today ? 'JZ-01' : 'JZ-02',
        strong: today ? `You can join from ${at}.` : `You can join from ${at} on ${shortDay(dateOf(opens))}.`,
        text: 'The button shows here by itself.',
      };
    }
    case 'open':
      return { id: 'JZ-04', strong: '', text: `You can join until ${end}. ${WAITING_ROOM}` };
    case 'started':
      return { id: 'JZ-05', strong: `Started at ${time12(clockOf(s.start))}.`, text: `You can still join until ${end}. ${WAITING_ROOM}` };
    case 'also':
      return { id: 'JZ-06', strong: `Starts at ${time12(clockOf(s.start))}.`, text: 'You can join now and wait in Zoom.' };
    case 'ended':
      return { id: 'JZ-14', strong: 'This session has ended.', text: 'Couldn’t get in? Message us and we’ll help.' };
  }
}

/** JZ-20 and JZ-22: the button's own words; the child's name comes after it. */
export const JOIN_LABEL = { tab: 'Join on Zoom', here: 'Open Zoom here' } as const;

/** "Mika", or "your child" when the name is missing (JZ-21, JZ-40, JZ-43). */
export const childOf = (firstName: string | null | undefined): string => firstName ?? 'your child';
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const SAY = {
  /** JZ-40 */
  open: (child: string) => `You can join ${child}’s session now.`,
  /** JZ-41 */
  opening: 'Opening Zoom. Please wait a moment.',
  /** JZ-42 */
  opened: 'Zoom should be open now.',
  /** JZ-43 */
  ended: (child: string) => `${capital(child)}’s session has ended.`,
} as const;

// ---- a tap and its answer (spec §5) ----

/** Screen choices, not clinic rules (spec §10): how long a tap waits, and when "Open Zoom here" says Zoom is open. */
export const ANSWER_LIMIT_MS = 20_000;
export const STILL_HERE_MS = 10_000;

/** What the API's answer means. No status (no reply, too slow) is a failure. */
export function answerOf(status: number | null, hasLink: boolean): 'link' | 'refused' | 'signed_out' | 'failed' {
  if (status === 401) return 'signed_out';
  if (status === 403 || status === 404) return 'refused';
  return status !== null && status >= 200 && status < 300 && hasLink ? 'link' : 'failed';
}

/**
 * What a result was about: the session's time, mode, status and seat. A result stands only while the session is still
 * this (spec §5 "When a result goes away"). The clinic's join window is not in it: JZ-12 tells the parent to check the
 * date, time and status, and another window changes none of them. Nor does a record while the session runs.
 */
export function fingerprint(s: JoinSession): string {
  return [s.start, s.end, s.mode, s.status, seatUntilEnd({ state: s.seat }).state].join('|');
}

/** The session read again after a refusal: `session` null = not found, or not in the list; `unread` = it didn't load. */
export type ReadAgain = { readonly kind: 'unread' } | { readonly kind: 'read'; readonly session: JoinSession | null };

/** What to show after a refusal (spec §5 "After a refusal"). `missing` is the appointment page's own PB-20. */
export function afterRefusal(before: string, again: ReadAgain, now: number, page: JoinPage): 'refused' | 'ended' | 'changed' | 'gone' | 'missing' {
  if (again.kind === 'unread') return 'refused';
  if (!again.session) return page === 'first' ? 'gone' : 'missing';
  if (joinState(again.session, now, { page }) === 'ended') return 'ended';
  return fingerprint(again.session) === before ? 'refused' : 'changed';
}

export type TapPhase = 'idle' | 'opening' | 'leaving' | 'opened' | 'blocked' | 'refused' | 'failed' | 'changed' | 'ended';

/** The last tap on one session. In memory only, and it never holds the link (§7.8, §9.9). */
export interface Tap {
  readonly phase: TapPhase;
  /** The browser blocked the new tab once: the button stays "Open Zoom here" until the page is loaded again. */
  readonly here: boolean;
  /** The session the result is about (`fingerprint`). */
  readonly about: string;
  /** When the result came, on the phone's clock. */
  readonly at: number;
  /** Changes with every result, so its message takes focus again. */
  readonly n: number;
}

export const NO_TAP: Tap = { phase: 'idle', here: false, about: '', at: 0, n: 0 };

export const isWaiting = (tap: Tap): boolean => tap.phase === 'opening' || tap.phase === 'leaving';

/** Everything one Join zone shows, or null for no zone. */
export interface ZoneView {
  readonly state: JoinState;
  readonly message: 'opened' | 'blocked' | 'refused' | 'failed' | 'changed' | null;
  readonly button: 'join' | 'here' | 'opening' | null;
  readonly line: JoinLine | null;
}

export function zoneView(s: JoinSession, now: number, tap: Tap, ctx: JoinContext): ZoneView | null {
  const state = joinState(s, now, ctx);
  // Never replace the zone while a tap waits for its answer (spec §6).
  if (isWaiting(tap)) return { state, message: null, button: 'opening', line: { id: 'JZ-07', strong: '', text: 'Please wait a moment.' } };
  const about = tap.about === fingerprint(s) ? tap.phase : 'idle';
  const changed = about === 'changed';
  // The clinic's window now opens later than this result: it must not come back, and take focus, at the new opening.
  const result = changed || tap.at >= opensAt(s) ? about : 'idle';
  if (state === 'none') return changed ? { state, message: 'changed', button: null, line: null } : null;
  const line = joinLine(state, s, now);
  if (state === 'after_confirm' || state === 'before' || state === 'ended') {
    return { state, message: changed ? 'changed' : null, button: null, line };
  }
  const button = tap.here ? 'here' : 'join';
  if (result === 'refused') return { state, message: 'refused', button: null, line: null };
  if (result === 'opened' || result === 'failed' || result === 'blocked') return { state, message: result, button, line: null };
  return { state, message: changed ? 'changed' : null, button, line };
}

// ---- the first page's list ----

/** The sessions whose window is open, soonest first. The first has the solid button; with two or more, every button shows its child's name (spec §7). */
export function openNow(sessions: readonly JoinSession[], now: number): string[] {
  return sessions.filter((s) => joinOpen(s, now)).map((s) => s.id);
}

/**
 * The list as read again, with the cards of taps still waiting left as they are (spec §6): such a card is neither
 * changed nor removed until its tap has its answer.
 */
export function keepWaiting<T extends { readonly id: string; readonly start: string }>(old: readonly T[], fresh: readonly T[], waiting: ReadonlySet<string>): T[] {
  const kept = old.filter((a) => waiting.has(a.id));
  if (kept.length === 0) return [...fresh];
  const out = [...fresh.filter((a) => !waiting.has(a.id)), ...kept];
  return out.sort((a, b) => ms(a.start) - ms(b.start) || a.id.localeCompare(b.id));
}
