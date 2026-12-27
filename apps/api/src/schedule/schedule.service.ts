import { Injectable } from '@nestjs/common';
import { OFFICE_ROLES, type Principal } from '../common/access.js';
import { ProblemException } from '../common/problem.js';
import { AppDb } from '../db/app-db.js';
import { type Queryable, sqlState } from '../db/pool.js';
import type {
  AppointmentLink,
  BookedSession,
  Calendar,
  CalendarAppointment,
  CalendarBlock,
  CalendarSeat,
  DayHours,
  HoursBlockDto,
  LinkInfo,
  SeatState,
  SessionMode,
  TherapistChoice,
  TherapistLink,
  TherapistRef,
  TimeOffAdded,
  TimeOffItem,
  TimeOffKind,
  TimeOffList,
  WeeklyHours,
} from './schedule.dto.js';
import * as SQL from './schedule.sql.js';
import { type CalendarView, blocksProblem, clinicIso, isZoomHost, linkProblem, viewRange } from './time.js';

// Availability, time off, Zoom links and the staff calendar (build plan Increment 2; PRD FR-33, FR-34).
// Every method runs in one transaction as the signed-in actor (SKILL.md §4.11, §11.10). The service checks the
// scope first (own therapist row, or office: §4.2) and row-level security checks it again. "Not allowed" and
// "not found" give the same 404 (§4.4), so an ID never shows whether another therapist's row exists. A route
// that answers with sessions (children's first names) writes one audit.access_log row per call, also when it
// refuses: that 404 is thrown after the transaction commits, so the row stays (§10.5).

const notFound = (): ProblemException => new ProblemException(404, 'not_found', 'We couldn’t find that.');

function fieldProblem(field: string, code: string, detail: string): ProblemException {
  return new ProblemException(400, 'validation_failed', detail, [{ field, code }]);
}

/** The constraint a pg error names, if any. */
function constraintOf(error: unknown): string | undefined {
  const c = (error as { constraint?: unknown } | null)?.constraint;
  return typeof c === 'string' ? c : undefined;
}

/**
 * Database refusals as caller-facing answers (§11.4). The database is the rule (§6.4, DM 1.5, 1.8); these are
 * only its words for the screen. Anything not listed stays a 500 with no detail (§11.3).
 */
function fromDatabase(error: unknown): unknown {
  const state = sqlState(error);
  const constraint = constraintOf(error);
  if (state === '23P01' && constraint === 'time_off_no_overlap') {
    return new ProblemException(409, 'time_off_overlaps', 'You already have time off in that time.');
  }
  if (state === '23P01' && constraint === 'weekly_hours_no_overlap') {
    return new ProblemException(409, 'hours_overlap', 'Those hours overlap. Check the times and try again.');
  }
  if (state === '42501') {
    return notFound(); // row-level security refused: the same answer as "not found" (§4.4)
  }
  if (state === 'LF002') {
    return new ProblemException(409, 'appointment_not_online', 'Only an online session has a Zoom link.');
  }
  if (state === '23514' && constraint === 'meeting_link_url') {
    return fieldProblem('url', 'not_a_link', 'That doesn’t look like a meeting link.');
  }
  return error;
}

interface TherapistRow {
  id: string;
  display_name: string;
}

interface PeriodRow {
  id: string;
  start_at: Date;
  end_at: Date;
}

interface BookedRow extends PeriodRow {
  mode: SessionMode;
  service: string;
  clients: string[];
}

interface HoursRow {
  iso_weekday: number;
  start: string;
  end: string;
  allows_online: boolean;
  allows_face_to_face: boolean;
  valid_from: string;
  valid_to: string | null;
  ends_before: string | null;
  in_force: boolean;
}

interface LinkRow {
  host: string | null;
  updated_at: Date;
}

interface SeatRow {
  id: string;
  clientId: string | null;
  firstName: string | null;
  status: 'pending' | 'confirmed' | 'waitlisted' | 'cancelled' | 'attended' | 'no_show';
  paymentRequired: boolean;
  linkEnded: boolean | null;
}

function booked(row: BookedRow): BookedSession {
  return {
    appointmentId: row.id,
    start: clinicIso(row.start_at),
    end: clinicIso(row.end_at),
    service: row.service,
    mode: row.mode,
    clients: row.clients,
  };
}

function linkInfo(row: LinkRow | undefined): LinkInfo {
  if (!row) {
    return { set: false, host: null, savedAt: null, zoomHost: false };
  }
  return { set: true, host: row.host, savedAt: clinicIso(row.updated_at), zoomHost: isZoomHost(row.host) };
}

/**
 * How a seat shows on the calendar. A pending seat waits for payment when the seat itself needs one (the copy
 * taken at booking, §5.23, §16.67), else for the clinic. No payment row is read for this (§5.26).
 */
export function seatState(status: SeatRow['status'], paymentRequired: boolean): SeatState {
  if (status === 'pending') {
    return paymentRequired ? 'waiting_for_payment' : 'waiting_for_clinic';
  }
  return status;
}

/** The link as given, after its shape check (§7.2). Throws a field error the screen ties to the input. */
function checkedLink(url: string): string {
  const problem = linkProblem(url);
  if (problem === 'not_https') {
    throw fieldProblem('url', 'not_https', 'The link must start with https://');
  }
  if (problem === 'too_long') {
    throw fieldProblem('url', 'too_long', 'The link is too long (500 characters at most).');
  }
  if (problem) {
    throw fieldProblem('url', 'not_a_link', 'That doesn’t look like a meeting link.');
  }
  return url;
}

@Injectable()
export class ScheduleService {
  constructor(private readonly db: AppDb) {}

  private async run<T>(principal: Principal, reqId: string, fn: (c: Queryable) => Promise<T>): Promise<T> {
    try {
      return await this.db.asActor(principal, reqId, fn);
    } catch (error) {
      throw fromDatabase(error);
    }
  }

  /** The therapist the route names, if the actor may act for them (§4.2). `me` = the actor's own row. */
  private async therapist(c: Queryable, therapistId: string): Promise<TherapistRef | null> {
    const r = await c.query<TherapistRow>(SQL.THERAPIST_IN_SCOPE, [therapistId === 'me' ? null : therapistId]);
    const row = r.rows[0];
    return row ? { id: row.id, displayName: row.display_name } : null;
  }

  /** The 404 for a therapist the actor can't act for. By ID it is the same for "not yours" and "no such row" (§4.4). */
  private noTherapist(therapistId: string): ProblemException {
    return therapistId === 'me' ? new ProblemException(404, 'not_on_calendar', 'This account has no calendar.') : notFound();
  }

  private async therapistOr404(c: Queryable, therapistId: string): Promise<TherapistRef> {
    const t = await this.therapist(c, therapistId);
    if (!t) {
      throw this.noTherapist(therapistId);
    }
    return t;
  }

  /**
   * A refused look at sessions, which carry children's first names: one access-log row (§10.5). The caller then
   * returns null so the transaction commits and the row stays, and throws its 404 outside run(), as
   * openUsualLink does. The actor's scope can't tell "not yours" from "no such row" (row-level security hides
   * both), so both are written as `denied`; an account with no calendar asking for "me" is `not_found`. The
   * appointment ID is the one asked for, as lfh.join_link() writes it.
   */
  private async logRefused(
    c: Queryable,
    action: 'view' | 'list',
    appointmentId: string | null,
    outcome: 'denied' | 'not_found' = 'denied',
  ): Promise<null> {
    await c.query(SQL.ACCESS_LOG, [action, 'appointment', appointmentId, outcome]);
    return null;
  }

  /** The therapist for a read or write that answers with sessions; null after the refusal is logged. */
  private async therapistForSessions(c: Queryable, therapistId: string): Promise<TherapistRef | null> {
    const t = await this.therapist(c, therapistId);
    return t ?? this.logRefused(c, 'list', null, therapistId === 'me' ? 'not_found' : 'denied');
  }

  /** Whose schedule the actor may open (§4.2): the own row for a therapist, every active therapist for the office. */
  therapists(principal: Principal, reqId: string): Promise<TherapistChoice[]> {
    return this.run(principal, reqId, async (c) => {
      const r = await c.query<TherapistRow & { mine: boolean }>(SQL.THERAPISTS_IN_SCOPE);
      return r.rows.map((t) => ({ id: t.id, displayName: t.display_name, mine: t.mine }));
    });
  }

  // ---- weekly hours ----

  weeklyHours(principal: Principal, reqId: string, therapistId: string): Promise<WeeklyHours> {
    return this.run(principal, reqId, async (c) => {
      const therapist = await this.therapistOr404(c, therapistId);
      const now = await c.query<{ today: string }>(SQL.CLINIC_NOW);
      const rows = (await c.query<HoursRow>(SQL.HOURS_FROM_TODAY, [therapist.id])).rows;
      const block = (h: HoursRow): HoursBlockDto => ({
        start: h.start,
        end: h.end,
        online: h.allows_online,
        faceToFace: h.allows_face_to_face,
      });
      const days: DayHours[] = [];
      for (let day = 1; day <= 7; day += 1) {
        const mine = rows.filter((h) => h.iso_weekday === day);
        const current = mine.filter((h) => h.in_force);
        const later = mine.filter((h) => !h.in_force);
        let next: DayHours['next'] = null;
        const firstLater = later[0];
        const ending = current.find((h) => h.ends_before !== null);
        if (ending?.ends_before && (!firstLater || ending.ends_before < firstLater.valid_from)) {
          // The hours in force stop before any later ones begin: from that date she isn't working.
          next = { startingOn: ending.ends_before, blocks: [] };
        } else if (firstLater) {
          next = {
            startingOn: firstLater.valid_from,
            blocks: later.filter((h) => h.valid_from === firstLater.valid_from).map(block),
          };
        }
        days.push({ isoWeekday: day, blocks: current.map(block), next });
      }
      return { therapist, today: now.rows[0]!.today, days };
    });
  }

  /**
   * Replaces one weekday's hours from a date on: later-dated rows for that day are removed, the rows in force
   * end the day before, and the new blocks start on the date. Sessions already booked are not touched. Saving
   * the same thing twice leaves the same rows.
   */
  replaceDay(
    principal: Principal,
    reqId: string,
    therapistId: string,
    isoWeekday: number,
    blocks: readonly HoursBlockDto[],
    startingOn: string,
  ): Promise<WeeklyHours> {
    const problem = blocksProblem(blocks);
    if (problem) {
      throw fieldProblem('blocks', problem, 'Check the times of each block.');
    }
    return this.run(principal, reqId, async (c) => {
      const therapist = await this.therapistOr404(c, therapistId);
      const ok = await c.query<{ ok: boolean }>(SQL.DATE_NOT_PAST, [startingOn]);
      if (!ok.rows[0]?.ok) {
        throw fieldProblem('startingOn', 'in_the_past', 'Choose today or a later date.');
      }
      await c.query(SQL.HOURS_LOCK, [therapist.id]);
      await c.query(SQL.HOURS_DROP_LATER, [therapist.id, isoWeekday, startingOn]);
      await c.query(SQL.HOURS_END_CURRENT, [therapist.id, isoWeekday, startingOn]);
      if (blocks.length > 0) {
        await c.query(SQL.HOURS_INSERT, [
          therapist.id,
          isoWeekday,
          startingOn,
          blocks.map((b) => b.start),
          blocks.map((b) => b.end),
          blocks.map((b) => b.online),
          blocks.map((b) => b.faceToFace),
        ]);
      }
    }).then(() => this.weeklyHours(principal, reqId, therapistId));
  }

  // ---- time off ----

  timeOff(principal: Principal, reqId: string, therapistId: string): Promise<TimeOffList> {
    return this.run(principal, reqId, async (c) => {
      const therapist = await this.therapistOr404(c, therapistId);
      const r = await c.query<PeriodRow & { kind: TimeOffKind }>(SQL.TIME_OFF_UPCOMING, [therapist.id]);
      return { therapist, items: r.rows.map((o) => this.timeOffItem(o)) };
    });
  }

  private timeOffItem(o: PeriodRow & { kind: TimeOffKind }): TimeOffItem {
    return { id: o.id, start: clinicIso(o.start_at), end: clinicIso(o.end_at), kind: o.kind };
  }

  private async period(c: Queryable, start: string, end: string, mustNotBeOver: boolean): Promise<void> {
    const r = await c.query<{ ordered: boolean; not_over: boolean }>(SQL.PERIOD_OK, [start, end]);
    if (!r.rows[0]?.ordered) {
      throw fieldProblem('end', 'not_after_start', 'The end must be after the start.');
    }
    if (mustNotBeOver && !r.rows[0].not_over) {
      throw fieldProblem('end', 'in_the_past', 'That time is already over.');
    }
  }

  private async bookedIn(c: Queryable, therapistId: string, start: string, end: string): Promise<BookedSession[]> {
    const r = await c.query<BookedRow>(SQL.BOOKED_IN_PERIOD, [therapistId, start, end]);
    // The list holds children's first names: one access-log row per look (§10.5).
    await c.query(SQL.ACCESS_LOG, ['list', 'appointment', null, 'allowed']);
    return r.rows.map(booked);
  }

  /** The booked sessions a period would cover, for the warning before saving (§6.13). */
  async conflicts(principal: Principal, reqId: string, therapistId: string, start: string, end: string): Promise<BookedSession[]> {
    const found = await this.run(principal, reqId, async (c) => {
      const therapist = await this.therapistForSessions(c, therapistId);
      if (!therapist) {
        return null;
      }
      await this.period(c, start, end, false);
      return this.bookedIn(c, therapist.id, start, end);
    });
    if (!found) {
      throw this.noTherapist(therapistId);
    }
    return found;
  }

  /**
   * Adds time off. It may cover booked sessions: the answer lists them and nothing is moved or cancelled
   * (§6.13). A repeat of the same request meets the no-overlap key and gets 409, so it never adds a second row.
   */
  async addTimeOff(
    principal: Principal,
    reqId: string,
    therapistId: string,
    start: string,
    end: string,
    kind: TimeOffKind,
  ): Promise<TimeOffAdded> {
    const added = await this.run(principal, reqId, async (c) => {
      const therapist = await this.therapistForSessions(c, therapistId);
      if (!therapist) {
        return null;
      }
      await this.period(c, start, end, true);
      const r = await c.query<PeriodRow & { kind: TimeOffKind }>(SQL.TIME_OFF_INSERT, [therapist.id, start, end, kind]);
      const conflicts = await this.bookedIn(c, therapist.id, start, end);
      return { ...this.timeOffItem(r.rows[0]!), conflicts };
    });
    if (!added) {
      throw this.noTherapist(therapistId);
    }
    return added;
  }

  removeTimeOff(principal: Principal, reqId: string, therapistId: string, timeOffId: string): Promise<void> {
    return this.run(principal, reqId, async (c) => {
      const therapist = await this.therapistOr404(c, therapistId);
      const r = await c.query(SQL.TIME_OFF_DELETE, [therapist.id, timeOffId]);
      if (r.rowCount !== 1) {
        throw notFound();
      }
    });
  }

  // ---- the therapist's usual Zoom link ----

  usualLink(principal: Principal, reqId: string, therapistId: string): Promise<TherapistLink> {
    return this.run(principal, reqId, async (c) => {
      const therapist = await this.therapistOr404(c, therapistId);
      const r = await c.query<LinkRow>(SQL.LINK_DEFAULT_INFO, [therapist.id]);
      return { therapist, ...linkInfo(r.rows[0]) };
    });
  }

  saveUsualLink(principal: Principal, reqId: string, therapistId: string, url: string): Promise<TherapistLink> {
    const link = checkedLink(url);
    return this.run(principal, reqId, async (c) => {
      const therapist = await this.therapistOr404(c, therapistId);
      const r = await c.query<LinkRow>(SQL.LINK_DEFAULT_SAVE, [therapist.id, link]);
      return { therapist, ...linkInfo(r.rows[0]) };
    });
  }

  /**
   * The therapist's usual link in full, to open it ("Test link"). Every call writes an access-log row, also a
   * refused one, and the transaction commits either way so the row stays (DM 1.11). Null = answer 404.
   */
  openUsualLink(principal: Principal, reqId: string, therapistId: string): Promise<string | null> {
    return this.run(principal, reqId, async (c) => {
      const therapist = await this.therapist(c, therapistId);
      const url = therapist ? (await c.query<{ url: string }>(SQL.LINK_URL, [therapist.id])).rows[0]?.url ?? null : null;
      await c.query(SQL.ACCESS_LOG, ['view', 'meeting_url', null, url ? 'allowed' : therapist ? 'not_found' : 'denied']);
      return url;
    });
  }

  // ---- one session's own link ----

  private async appointmentLinkIn(c: Queryable, appointmentId: string): Promise<AppointmentLink | null> {
    const r = await c.query<
      BookedRow & {
        status: AppointmentLink['status'];
        can_change: boolean;
        own_host: string | null;
        own_saved: Date | null;
        usual_host: string | null;
        usual_saved: Date | null;
      }
    >(SQL.APPOINTMENT_LINK_INFO, [appointmentId]);
    const a = r.rows[0];
    if (!a) {
      return null;
    }
    const online = a.mode === 'online';
    const own = online && a.own_saved ? { host: a.own_host, updated_at: a.own_saved } : undefined;
    const usual = online && a.usual_saved ? { host: a.usual_host, updated_at: a.usual_saved } : undefined;
    return {
      ...linkInfo(own ?? usual),
      appointmentId: a.id,
      start: clinicIso(a.start_at),
      end: clinicIso(a.end_at),
      service: a.service,
      mode: a.mode,
      status: a.status,
      clients: a.clients,
      source: own ? 'own' : usual ? 'usual' : 'none',
      canChange: a.can_change,
    };
  }

  async appointmentLink(principal: Principal, reqId: string, appointmentId: string): Promise<AppointmentLink> {
    const found = await this.run(principal, reqId, async (c) => {
      const info = await this.appointmentLinkIn(c, appointmentId);
      if (!info) {
        return this.logRefused(c, 'view', appointmentId);
      }
      // The answer names the child in the session: one access-log row (§10.5).
      await c.query(SQL.ACCESS_LOG, ['view', 'appointment', appointmentId, 'allowed']);
      return info;
    });
    if (!found) {
      throw notFound();
    }
    return found;
  }

  /**
   * `url` null = "use your usual link again": the session's own link is removed (§7.6). The answer names the
   * child in the session, so a save or a removal writes one access-log row like a read does, also when the
   * session is not the actor's (§10.5). A refused save (409) answers with no session and writes none.
   */
  async setAppointmentLink(principal: Principal, reqId: string, appointmentId: string, url: string | null): Promise<AppointmentLink> {
    const link = url === null ? null : checkedLink(url);
    const saved = await this.run(principal, reqId, async (c) => {
      const before = await this.appointmentLinkIn(c, appointmentId);
      if (!before) {
        return this.logRefused(c, 'view', appointmentId);
      }
      if (link === null) {
        await c.query(SQL.LINK_OVERRIDE_DELETE, [appointmentId]);
      } else {
        if (before.mode !== 'online') {
          throw new ProblemException(409, 'appointment_not_online', 'Only an online session has a Zoom link.');
        }
        if (!before.canChange) {
          throw new ProblemException(409, 'appointment_closed', 'This session is over or cancelled.');
        }
        await c.query(SQL.LINK_OVERRIDE_SAVE, [appointmentId, link]);
      }
      await c.query(SQL.ACCESS_LOG, ['view', 'appointment', appointmentId, 'allowed']);
      return (await this.appointmentLinkIn(c, appointmentId))!;
    });
    if (!saved) {
      throw notFound();
    }
    return saved;
  }

  /**
   * The link of one session, to open it. lfh.join_link() decides and logs every call, also a refused one, and
   * returns NULL on deny; the transaction commits so the log row stays (§7.5). Null = answer 404.
   */
  openAppointmentLink(principal: Principal, reqId: string, appointmentId: string): Promise<string | null> {
    return this.run(principal, reqId, async (c) => {
      const r = await c.query<{ url: string | null }>(SQL.JOIN_LINK, [appointmentId]);
      return r.rows[0]?.url ?? null;
    });
  }

  // ---- calendar ----

  async calendar(principal: Principal, reqId: string, therapistId: string, view: CalendarView, date: string): Promise<Calendar> {
    const { from, to } = viewRange(view, date);
    const office = OFFICE_ROLES.includes(principal.role);
    const found = await this.run(principal, reqId, async (c): Promise<Calendar | null> => {
      const therapist = await this.therapistForSessions(c, therapistId);
      if (!therapist) {
        return null;
      }
      const clock = (await c.query<{ today: string; now: Date }>(SQL.CLINIC_NOW)).rows[0]!;
      const range = (await c.query<{ from_ts: Date; to_ts: Date }>(SQL.RANGE_INSTANTS, [from, to])).rows[0]!;
      const span = [range.from_ts, range.to_ts];
      const appts = await c.query<
        PeriodRow & {
          mode: SessionMode;
          status: CalendarAppointment['status'];
          service: string;
          service_code: string;
          room: string | null;
          own_link: boolean;
          seats: SeatRow[];
        }
      >(SQL.CALENDAR_APPOINTMENTS, [therapist.id, ...span]);
      const off = await c.query<PeriodRow & { kind: TimeOffKind }>(SQL.CALENDAR_TIME_OFF, [therapist.id, ...span]);
      const closed = await c.query<PeriodRow & { label: string }>(SQL.CALENDAR_CLOSURES, span);
      // The sessions carry children's first names: one access-log row per read (§10.5).
      await c.query(SQL.ACCESS_LOG, ['list', 'appointment', null, 'allowed']);

      const appointments: CalendarAppointment[] = appts.rows.map((a) => {
        // Seat IDs go to the office only: a therapist has no use for them and must not collect IDs of seats it
        // can't open, `otherSeats` included (§4.4; the office adds payment screenshots with them, ADR 0047).
        const seats: CalendarSeat[] = a.seats.map((s) => ({
          ...(office ? { id: s.id } : {}),
          clientId: s.clientId,
          firstName: s.firstName,
          state: seatState(s.status, s.paymentRequired),
          linkEnded: s.linkEnded,
        }));
        const is = (...states: SeatState[]) => seats.filter((s) => states.includes(s.state));
        return {
          id: a.id,
          start: clinicIso(a.start_at),
          end: clinicIso(a.end_at),
          service: a.service,
          serviceCode: a.service_code,
          mode: a.mode,
          room: a.room,
          status: a.status,
          confirmedSeats: is('confirmed', 'attended', 'no_show'),
          unconfirmedSeats: is('waiting_for_payment', 'waiting_for_clinic'),
          otherSeats: is('waitlisted', 'cancelled'),
          ownLink: a.own_link,
        };
      });
      const blocked: CalendarBlock[] = [
        ...off.rows.map((o) => ({
          id: o.id,
          kind: 'time_off' as const,
          start: clinicIso(o.start_at),
          end: clinicIso(o.end_at),
          timeOffKind: o.kind,
          label: null,
        })),
        ...closed.rows.map((o) => ({
          id: o.id,
          kind: 'clinic_closed' as const,
          start: clinicIso(o.start_at),
          end: clinicIso(o.end_at),
          timeOffKind: null,
          label: o.label,
        })),
      ].sort((x, y) => x.start.localeCompare(y.start));
      return { therapist, view, from, to, today: clock.today, now: clinicIso(clock.now), appointments, blocked };
    });
    if (!found) {
      throw this.noTherapist(therapistId);
    }
    return found;
  }
}
