'use client';

import { type KeyboardEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import { possessive } from '@/lib/booking';
import {
  endedSeatText,
  type AppointmentLink,
  type CalendarAppointment,
  type CalendarBlock,
  type CalendarData,
  type CalendarSeat,
  type CalendarView,
  KIND_LABEL,
  addDays,
  addMonths,
  blockOnDay,
  blockOnHour,
  blockTimeOnDay,
  blockTitle,
  clockOf,
  dateOf,
  daySummary,
  daysInMonth,
  dow,
  hourLabel,
  hourSpan,
  isYmd,
  longDay,
  manilaToday,
  modeLine,
  monthStart,
  monthTitle,
  periodText,
  sessionKind,
  sessionLabel,
  sessionNames,
  sessionStatusText,
  shortDay,
  shortDayYear,
  summaryParts,
  time12,
  timeRange,
  weekStart,
  weekTitle,
} from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon, type IconName } from '../Icon';
import { type ChipKind, StatusChip } from '../StatusChip';
import { AppShell, ShellLoading } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { FromScreeningRequest } from './Aac';
import { RecordDialog, type SavedRecord, SavedBox } from './RecordSession';
import { LinkForm } from './LinkForm';
import {
  BookForFamily,
  Dialog,
  LoadError,
  NotATherapist,
  OPEN_MESSAGES,
  OWN,
  Skeleton,
  leaveIfSignedOut,
  openLink,
  setQuery,
  useOwnSchedule,
  useQuery,
} from './ScheduleParts';

// The staff calendar: day, week and month of the signed-in therapist, and nobody else's (SKILL.md §4.23;
// design/therapist-calendar, month option A chosen by the owner 2026-12-05; PRD FR-34). The API sends only what
// this person may see (§4.2): first names,
// seat states, time off. No fee, note, contact detail or payment image, and never a Zoom link: "Open Zoom" asks
// the API at the moment of the click (§7.4, §7.8). Nothing is cached or stored on the device (§9.9).

const JSON_HEADERS = { 'Content-Type': 'application/json' };
/** The code of the AAC Screening service. Its name can be edited, so nothing here depends on it. */
const AAC_SCREENING = 'aac_screening';
const VIEWS: readonly CalendarView[] = ['day', 'week', 'month'];
const VIEW_LABEL: Record<CalendarView, string> = { day: 'Day', week: 'Week', month: 'Month' };
const DOW = [
  ['S', 'Sunday'],
  ['M', 'Monday'],
  ['T', 'Tuesday'],
  ['W', 'Wednesday'],
  ['T', 'Thursday'],
  ['F', 'Friday'],
  ['S', 'Saturday'],
] as const;

function subscribeWide(notify: () => void): () => void {
  const q = window.matchMedia('(min-width: 900px)');
  q.addEventListener('change', notify);
  return () => q.removeEventListener('change', notify);
}

/** True from 900 px, where the week is a time grid; under it the week is a day-by-day list. */
function useWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia('(min-width: 900px)').matches,
    () => false,
  );
}

type Selected = { kind: 'session'; id: string } | { kind: 'block'; block: CalendarBlock; day: string } | null;

export function StaffCalendar() {
  const session = usePrivatePage('staff');
  const who = useOwnSchedule(session);
  const query = useQuery();
  const wide = useWide();
  const [data, setData] = useState<{ key: string; value: CalendarData } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [selected, setSelected] = useState<Selected>(null);
  const [recorded, setRecorded] = useState<SavedRecord | null>(null);
  const [again, setAgain] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const viewParam = query?.get('view');
  const view: CalendarView = VIEWS.includes(viewParam as CalendarView) ? (viewParam as CalendarView) : 'day';
  const dateParam = query?.get('date');
  const date = isYmd(dateParam) ? dateParam : manilaToday();
  const therapistId = who.state === 'ready' ? OWN : null;
  const key = `${therapistId}|${view}|${date}`;

  useEffect(() => {
    if (!therapistId) return;
    let live = true;
    void api
      .GET('/api/v1/staff/therapists/{therapistId}/calendar', { params: { path: { therapistId }, query: { view, date } } })
      .then(({ data: d, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        if (d) {
          setData({ key, value: d });
          setFailed(null);
        } else {
          setFailed(key);
        }
      })
      .catch(() => live && setFailed(key));
    return () => {
      live = false;
    };
  }, [therapistId, view, date, key, tick]);

  const retry = useCallback(() => {
    setFailed(null);
    setTick((t) => t + 1);
  }, []);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  if (!session) return <ShellLoading />;

  const current = data && data.key === key ? data.value : null;
  const isError = who.state === 'error' || failed === key;
  const loading = !isError && who.state !== 'none' && !current;
  const today = current?.today ?? manilaToday();

  const go = (values: { view?: CalendarView; date?: string }) => {
    setSelected(null);
    setRecorded(null);
    setQuery({ view: values.view ?? view, date: values.date ?? date });
  };
  const step = (dir: 1 | -1) => go({ date: view === 'day' ? addDays(date, dir) : view === 'week' ? addDays(date, 7 * dir) : addMonths(date, dir) });
  const openDay = (d: string) => {
    go({ view: 'day', date: d });
    window.setTimeout(() => titleRef.current?.focus(), 0);
  };

  const title = view === 'day' ? `${shortDay(date)}${date === today ? ', today' : ''}` : view === 'week' ? weekTitle(date) : monthTitle(date);
  const unit = view === 'day' ? 'day' : view;
  const office = session.role === 'coordinator' || session.role === 'admin';
  const onRecorded = (saved: SavedRecord) => {
    setSelected(null);
    setAgain(false);
    setRecorded(saved);
    refresh();
  };
  const selectedSession = selected?.kind === 'session' && current ? current.appointments.find((a) => a.id === selected.id) : undefined;

  return (
    <AppShell kind="staff" active="mycal" session={session}>
      <div className="phead cal-phead">
        <div>
          <h1 tabIndex={-1}>My calendar</h1>
          {who.state === 'none' ? null : <p>You see only your own sessions.</p>}
        </div>
        {/* Also for an office account with no calendar of its own, so this page is never a dead end (ADR 0056 Decision 16). */}
        {office ? <BookForFamily /> : null}
      </div>

      {who.state === 'none' ? (
        <NotATherapist text="A calendar belongs to a therapist. This account is not set up as a therapist, so there is no calendar to show here." />
      ) : (
        <>
          {recorded ? <SavedBox saved={recorded} office={office} onChange={() => setAgain(true)} /> : null}
          <div className="cal-bar">
            <div className="cal-move">
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => go({ date: manilaToday() })}>
                Today
              </button>
              <button className="round-btn" type="button" aria-label={`Previous ${unit}`} onClick={() => step(-1)}>
                <Icon name="chevl" />
              </button>
              <button className="round-btn" type="button" aria-label={`Next ${unit}`} onClick={() => step(1)}>
                <Icon name="chevr" />
              </button>
              <h2 className="cal-title" aria-live="polite" tabIndex={-1} ref={titleRef}>
                {title}
              </h2>
            </div>
            <div className="seg" role="group" aria-label="Calendar view">
              {VIEWS.map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => go({ view: v })}>
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>
          </div>

          {loading ? <Skeleton label="Loading your calendar…" /> : null}
          {isError ? (
            <LoadError
              title="Your calendar didn’t load"
              text="Check your signal or Wi-Fi, then try again. Nothing was changed."
              onRetry={() => (who.state === 'error' ? who.reload() : retry())}
            />
          ) : null}

          {current && !isError ? (
            <>
              <p className="cal-sum">
                {summaryParts(current).map((part, i) => (
                  <span key={i}>{part}</span>
                ))}
              </p>
              <Legend month={view === 'month'} />
              {view === 'month' ? <MonthGrid data={current} date={date} today={today} onOpenDay={openDay} /> : null}
              {view === 'week' && wide ? <WeekGrid data={current} date={date} today={today} onSelect={setSelected} onOpenDay={openDay} /> : null}
              {view === 'week' && !wide ? <WeekList data={current} date={date} today={today} onSelect={setSelected} onOpenDay={openDay} /> : null}
              {view === 'day' ? <DayList data={current} date={date} today={today} onSelect={setSelected} /> : null}
              {view === 'month' && current.appointments.every((a) => a.status === 'cancelled') ? (
                <div className="card panel empty-card">
                  <h3>No sessions in {monthTitle(date).split(' ')[0]} yet</h3>
                  <p>Families can book the times opened in Availability. New bookings show up here.</p>
                  <p>
                    <a className="btn btn-tonal btn-sm" href="/staff/availability">
                      Open Availability
                    </a>
                  </p>
                </div>
              ) : null}
            </>
          ) : null}
        </>
      )}

      {selectedSession && therapistId ? (
        <SessionDialog
          appointment={selectedSession}
          office={office}
          now={current?.now ?? null}
          onClose={() => setSelected(null)}
          onChanged={refresh}
          onRecorded={onRecorded}
        />
      ) : null}
      {again && recorded ? (
        <RecordDialog
          office={office}
          seed={recorded.after}
          onClose={(stale) => {
            setAgain(false);
            if (stale) refresh();
          }}
          onSaved={onRecorded}
        />
      ) : null}
      {selected?.kind === 'block' ? <BlockDialog block={selected.block} onClose={() => setSelected(null)} /> : null}
    </AppShell>
  );
}

// ---- legend ----

function Legend({ month }: { month: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="legend">
      <button className="legend-btn" type="button" aria-expanded={open} aria-controls="legend-list" onClick={() => setOpen((o) => !o)}>
        What the colours and icons mean
        <Icon name="chev" />
      </button>
      <ul className={`legend-list${open ? ' open' : ''}`} id="legend-list">
        {month ? (
          <>
            <li>
              <span className="mdot" aria-hidden="true" />
              Confirmed session
            </li>
            <li>
              <span className="mdot ring" aria-hidden="true" />
              Not confirmed yet
            </li>
          </>
        ) : (
          <>
            <li>
              <span className="swatch k-confirmed" aria-hidden="true" />
              Confirmed
            </li>
            <li>
              <span className="swatch k-payment" aria-hidden="true">
                <Icon name="wallet" />
              </span>
              Waiting for payment
            </li>
            <li>
              <span className="swatch k-clinic" aria-hidden="true">
                <Icon name="clock" />
              </span>
              Waiting for clinic
            </li>
            <li>
              <span className="swatch k-cancelled" aria-hidden="true">
                <Icon name="x" />
              </span>
              Cancelled
            </li>
          </>
        )}
        <li>
          <span className="swatch k-off" aria-hidden="true" />
          Time off (no bookings)
        </li>
        <li>
          <Icon name="video" />
          Online
        </li>
        <li>
          <Icon name="pin" />
          Face-to-face
        </li>
      </ul>
    </div>
  );
}

// ---- session and blocked-time buttons ----

const KIND_ICON: Record<'payment' | 'clinic' | 'cancelled', IconName> = { payment: 'wallet', clinic: 'clock', cancelled: 'x' };

function SessionButton({ a, compact, onSelect }: { a: CalendarAppointment; compact?: boolean; onSelect: (s: Selected) => void }) {
  const kind = sessionKind(a);
  const status = sessionStatusText(a);
  return (
    <button className={`sess k-${kind}${compact ? ' compact' : ''}`} type="button" aria-label={sessionLabel(a)} onClick={() => onSelect({ kind: 'session', id: a.id })}>
      <span className="sess-top" aria-hidden="true">
        <b>{time12(clockOf(a.start), !compact)}</b>
        <span className="sess-name">{sessionNames(a)}</span>
        {kind !== 'confirmed' ? <Icon name={KIND_ICON[kind]} /> : null}
      </span>
      <span className="sess-sub" aria-hidden="true">
        <Icon name={a.mode === 'online' ? 'video' : 'pin'} />
        <span>{compact ? a.service : `${a.service}, ${modeLine(a)}`}</span>
      </span>
      {status && !compact ? (
        <span className="sess-status" aria-hidden="true">
          {status}
        </span>
      ) : null}
    </button>
  );
}

function BlockButton({ b, day, compact, onSelect }: { b: CalendarBlock; day: string; compact?: boolean; onSelect: (s: Selected) => void }) {
  const when = blockTimeOnDay(b, day);
  return (
    <button className={`sess k-off${compact ? ' compact' : ''}`} type="button" aria-label={`${blockTitle(b)}, ${when}. Open details.`} onClick={() => onSelect({ kind: 'block', block: b, day })}>
      <span className="sess-top" aria-hidden="true">
        <b>{blockTitle(b)}</b>
      </span>
      <span className="sess-sub" aria-hidden="true">
        <Icon name="clock" />
        <span>{when}</span>
      </span>
    </button>
  );
}

const hourOf = (instantText: string): number => Number(clockOf(instantText).slice(0, 2));

/** The blocked periods to list in an hour row of a day: each one once, in the first hour it covers there. */
function blocksStartingAt(data: CalendarData, day: string, hour: number, firstHour: number): CalendarBlock[] {
  return data.blocked.filter((b) => {
    if (!blockOnDay(b, day)) return false;
    const starts = dateOf(b.start) < day ? 0 : hourOf(b.start);
    return Math.max(starts, firstHour) === hour;
  });
}

// ---- day ----

function DayList({
  data,
  date,
  today,
  onSelect,
}: {
  data: CalendarData;
  date: string;
  today: string;
  onSelect: (s: Selected) => void;
}) {
  const sessions = data.appointments.filter((a) => dateOf(a.start) === date);
  const hours = hourSpan(data, [date]);
  const nowHour = date === today ? hourOf(data.now) : null;
  const empty = sessions.length === 0;
  return (
    <>
      {empty ? (
        <div className="card panel empty-card">
          <h3>Nothing booked on {longDay(date)}</h3>
          <p>Families can book the times you opened in Availability.</p>
        </div>
      ) : null}
      <ol className="card day-grid" aria-label={`Sessions on ${longDay(date)}`}>
        {hours.map((h) => {
          const mineHere = sessions.filter((a) => hourOf(a.start) === h);
          const blocks = blocksStartingAt(data, date, h, hours[0]!);
          const off = data.blocked.some((b) => blockOnHour(b, date, h));
          return (
            <li key={h} className={`${off ? 'is-off' : ''}${nowHour === h ? ' is-now' : ''}`}>
              <span className="hr">
                {hourLabel(h)}
                {nowHour === h ? <span className="now-tag">Now</span> : null}
              </span>
              <div className="hr-items">
                {blocks.map((b) => (
                  <BlockButton key={b.id} b={b} day={date} onSelect={onSelect} />
                ))}
                {mineHere.map((a) => (
                  <SessionButton key={a.id} a={a} onSelect={onSelect} />
                ))}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

// ---- week ----

function weekDays(date: string): string[] {
  const start = weekStart(date);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

function dayWords(data: CalendarData, d: string): string {
  const s = daySummary(data, d);
  return `${s.sessions === 0 ? 'No sessions' : `${s.sessions} ${s.sessions === 1 ? 'session' : 'sessions'}`}${s.waiting > 0 ? `, ${s.waiting} not confirmed yet` : ''}${s.off ? ', time off' : ''}`;
}

function WeekList({
  data,
  date,
  today,
  onSelect,
  onOpenDay,
}: {
  data: CalendarData;
  date: string;
  today: string;
  onSelect: (s: Selected) => void;
  onOpenDay: (d: string) => void;
}) {
  return (
    <ol className="week-list">
      {weekDays(date).map((d) => {
        const sessions = data.appointments.filter((a) => dateOf(a.start) === d);
        const blocks = data.blocked.filter((b) => blockOnDay(b, d));
        return (
          <li key={d} className="card">
            <div className="wk-head">
              <h3>
                {shortDay(d)}
                {d === today ? ', today' : ''}
              </h3>
              <button className="link-btn" type="button" onClick={() => onOpenDay(d)}>
                Open day
                <span className="sr"> {longDay(d)}</span>
              </button>
            </div>
            <p className="wk-sum">{dayWords(data, d)}</p>
            {blocks.map((b) => (
              <BlockButton key={b.id} b={b} day={d} onSelect={onSelect} />
            ))}
            {sessions.map((a) => (
              <SessionButton key={a.id} a={a} onSelect={onSelect} />
            ))}
          </li>
        );
      })}
    </ol>
  );
}

function WeekGrid({
  data,
  date,
  today,
  onSelect,
  onOpenDay,
}: {
  data: CalendarData;
  date: string;
  today: string;
  onSelect: (s: Selected) => void;
  onOpenDay: (d: string) => void;
}) {
  const days = weekDays(date);
  const hours = hourSpan(data, days);
  return (
    <div className="card week-wrap">
      <table className="week-grid">
        <caption className="sr">Sessions in the week of {weekTitle(date)}</caption>
        <thead>
          <tr>
            <td />
            {days.map((d) => (
              <th key={d} scope="col" className={d === today ? 'is-today' : undefined}>
                <button className="wk-day" type="button" aria-label={`${longDay(d)}${d === today ? ', today' : ''}. ${dayWords(data, d)}. Open day.`} aria-current={d === today ? 'date' : undefined} onClick={() => onOpenDay(d)}>
                  <span aria-hidden="true">{shortDay(d).slice(0, 3)}</span>
                  <span className="num" aria-hidden="true">
                    {Number(d.slice(8))}
                  </span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {hours.map((h) => (
            <tr key={h}>
              <th scope="row">{hourLabel(h)}</th>
              {days.map((d) => {
                const off = data.blocked.some((b) => blockOnHour(b, d, h));
                return (
                  <td key={d} className={`${off ? 'is-off' : ''}${d === today ? ' is-today' : ''}`}>
                    {blocksStartingAt(data, d, h, hours[0]!).map((b) => (
                      <BlockButton key={b.id} b={b} day={d} compact onSelect={onSelect} />
                    ))}
                    {data.appointments
                      .filter((a) => dateOf(a.start) === d && hourOf(a.start) === h)
                      .map((a) => (
                        <SessionButton key={a.id} a={a} compact onSelect={onSelect} />
                      ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- month, option A: one dot per session; filled = confirmed, ring = not confirmed yet ----

const MAX_DOTS = 8;

function MonthGrid({ data, date, today, onOpenDay }: { data: CalendarData; date: string; today: string; onOpenDay: (d: string) => void }) {
  const first = monthStart(date);
  const count = daysInMonth(date);
  const lead = dow(first);
  const days = Array.from({ length: count }, (_, i) => addDays(first, i));
  const startFocus = days.includes(today) ? today : days.includes(date) ? date : first;
  const [focusDay, setFocusDay] = useState(startFocus);
  const active = days.includes(focusDay) ? focusDay : startFocus;
  const grid = useRef<HTMLDivElement>(null);

  // One tab stop: Tab lands on one day, the arrow keys move by day or week, Home and End go to the ends of the week.
  function onKey(e: KeyboardEvent<HTMLButtonElement>, d: string) {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -dow(d), End: 6 - dow(d) };
    const delta = moves[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    const index = Math.min(count - 1, Math.max(0, days.indexOf(d) + delta));
    const next = days[index]!;
    setFocusDay(next);
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus();
  }

  return (
    <div className="card month">
      <div className="month-grid" ref={grid}>
        {DOW.map(([short, full], i) => (
          <span key={`${full}-${i}`} className="dow" aria-hidden="true">
            {short}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} className="mcell blank" aria-hidden="true" />
        ))}
        {days.map((d) => {
          const s = daySummary(data, d);
          const sessions = data.appointments.filter((a) => dateOf(a.start) === d && a.status !== 'cancelled');
          const dots = sessions.slice(0, MAX_DOTS);
          const label = `${longDay(d)}${d === today ? ', today' : ''}. ${dayWords(data, d)}. Open day.`;
          return (
            <button
              key={d}
              type="button"
              className={`mcell${s.off ? ' is-off' : ''}`}
              data-day={d}
              tabIndex={d === active ? 0 : -1}
              aria-label={label}
              aria-current={d === today ? 'date' : undefined}
              onKeyDown={(e) => onKey(e, d)}
              onFocus={() => setFocusDay(d)}
              onClick={() => onOpenDay(d)}
            >
              <span className="num" aria-hidden="true">
                {Number(d.slice(8))}
              </span>
              <span className="mdots" aria-hidden="true">
                {dots.map((a) => (
                  <span key={a.id} className={`mdot${sessionKind(a) === 'confirmed' ? '' : ' ring'}`} />
                ))}
                {sessions.length > MAX_DOTS ? <span className="more">+{sessions.length - MAX_DOTS}</span> : null}
              </span>
              {s.off ? (
                <span className="off-tag" aria-hidden="true">
                  Off
                </span>
              ) : null}
            </button>
          );
        })}
        {Array.from({ length: (7 - ((lead + count) % 7)) % 7 }, (_, i) => (
          <span key={`tail-${i}`} className="mcell blank" aria-hidden="true" />
        ))}
      </div>
      <p className="cal-key">One dot per session: filled = confirmed, ring = not confirmed yet. Cancelled sessions are not counted.</p>
    </div>
  );
}

// ---- details ----

const SEAT_CHIP: Record<CalendarSeat['state'], ChipKind> = {
  confirmed: 'confirmed',
  waiting_for_payment: 'payment',
  waiting_for_clinic: 'clinic',
  waitlisted: 'waitlisted',
  cancelled: 'cancelled',
  attended: 'attended',
  no_show: 'noshow',
};

function Seats({ title, seats }: { title: string; seats: readonly CalendarSeat[] }) {
  if (seats.length === 0) return null;
  return (
    <>
      <h3 className="dlg-sub">{title}</h3>
      <ul className="seat-list">
        {seats.map((s, i) => (
          <li key={i}>
            <span className="avatar" aria-hidden="true">
              {(s.firstName ?? '?').slice(0, 1).toUpperCase()}
            </span>
            <b>{s.firstName ?? 'Client (name not shown)'}</b>
            <StatusChip kind={SEAT_CHIP[s.state]} />
          </li>
        ))}
      </ul>
    </>
  );
}

function SessionDialog({
  appointment: a,
  office,
  now,
  onClose,
  onChanged,
  onRecorded,
}: {
  appointment: CalendarAppointment;
  /** The API's clock when the calendar was read. */
  now: string | null;
  /** A coordinator or admin: may add a family's payment screenshot (ADR 0047; the API decides). */
  office: boolean;
  onClose: () => void;
  onChanged: () => void;
  onRecorded: (saved: SavedRecord) => void;
}) {
  const [pane, setPane] = useState<'details' | 'link' | { record: CalendarSeat & { clientId: string } }>('details');
  // From its start time (§5.33); the API and the database check it again.
  const [started] = useState(() => Math.max(Date.now(), now ? new Date(now).getTime() : 0) >= new Date(a.start).getTime());
  const [note, setNote] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const day = dateOf(a.start);
  const when = `${shortDayYear(day)}, ${timeRange(clockOf(a.start), clockOf(a.end))}`;
  const live = [...a.confirmedSeats, ...a.unconfirmedSeats];
  const waitingPay = a.unconfirmedSeats.filter((s) => s.state === 'waiting_for_payment');
  // An ended link: no payment can confirm the seat, so nobody can join for it (SU-102).
  const payable = waitingPay.filter((s) => s.linkEnded !== true);
  const ended = waitingPay.filter((s) => s.linkEnded === true);
  const cancelled = a.status === 'cancelled';
  const online = a.mode === 'online';
  const canOpen = online && a.status === 'confirmed';

  async function openZoom() {
    setNote(null);
    const result = await openLink(async () => {
      const { data, response } = await api.POST('/api/v1/staff/appointments/{appointmentId}/zoom-link/open', {
        params: { path: { appointmentId: a.id } },
        headers: JSON_HEADERS,
      });
      return { url: data?.url ?? null, status: response.status };
    });
    if (result !== 'opened') setNote(OPEN_MESSAGES[result]);
  }

  if (pane === 'link') {
    return (
      <SessionLinkDialog
        appointmentId={a.id}
        names={sessionNames(a)}
        contactsEnded={live.length > 0 && live.every((s) => s.linkEnded === true)}
        onClose={onClose}
        onBack={() => setPane('details')}
        onSaved={(text) => {
          setSaved(text);
          setPane('details');
          onChanged();
        }}
      />
    );
  }

  if (typeof pane === 'object') {
    const s = pane.record;
    return (
      <RecordDialog
        office={office}
        seed={{ appointmentId: a.id, clientId: s.clientId, firstName: s.firstName ?? 'This client', initial: '', start: a.start, service: a.service, mode: a.mode, state: s.state }}
        onClose={(stale) => {
          setPane('details');
          if (stale) onChanged();
        }}
        onSaved={onRecorded}
      />
    );
  }

  const seats = live.filter((s): s is CalendarSeat & { clientId: string } => typeof s.clientId === 'string');
  const hasRecord = live.some((s) => s.state === 'attended' || s.state === 'no_show');
  const toRecord = cancelled || !started ? [] : seats.filter((s) => s.state !== 'waiting_for_payment');

  return (
    <Dialog title={a.service} onClose={onClose}>
      <p className="dlg-when">
        <Icon name="clock" />
        {when}
      </p>
      <p className="chips">
        <StatusChip kind={online ? 'online' : 'f2f'} />
        {a.room ? <span className="chip-status chip-i">{a.room}</span> : null}
        {live.length > 1 ? (
          <span className="chip-status chip-i">
            <Icon name="users" />
            {live.length} seats
          </span>
        ) : null}
        {cancelled ? <StatusChip kind="cancelled" /> : null}
      </p>
      <div aria-live="polite">
        {saved ? (
          <p className="status-line">
            <Icon name="check" />
            {saved}
          </p>
        ) : null}
      </div>

      <Seats title={live.length === 1 ? 'Seat' : 'Seats'} seats={live} />
      <Seats title="Not in this session" seats={a.otherSeats} />
      {/* AR-170: the answers of the AAC request this screening was booked from. Chosen by the
          service's code, never its name; the API answers "not found" for any other session anyway. */}
      {a.serviceCode === AAC_SCREENING ? <FromScreeningRequest appointmentId={a.id} /> : null}

      {waitingPay.length > 0 && !cancelled ? (
        <div className="warn-box">
          <Icon name="wallet" />
          <div>
            {payable.length > 0 ? (
              <p>
                {live.length > 1 ? 'Each seat is confirmed on its own. ' : ''}
                {payable.map((s) => s.firstName ?? 'This client').join(' and ')}’s family {online ? 'gets no Join button' : 'is not confirmed'} until the
                clinic approves their payment. <Flag kind="clinic" note="which services need payment" />
              </p>
            ) : null}
            {ended.map((s, i) => (
              <p key={i} data-ended>
                {endedSeatText(s.firstName, live.length === 1)} <Flag kind="clinic" note="SU-102" />
              </p>
            ))}
            {office ? (
              <p className="row-actions">
                {waitingPay.map((s) => (
                  <a
                    key={s.id}
                    className="btn btn-tonal btn-sm"
                    href={`/staff/payments/add?seat=${s.id}&from=session`}
                    aria-label={`Add payment screenshot for ${s.firstName ?? 'this client'}, ${when}`}
                  >
                    <Icon name="image" />
                    {waitingPay.length > 1 ? `Add ${s.firstName ?? 'this client'}’s payment screenshot` : 'Add payment screenshot'}
                  </a>
                ))}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {online && !cancelled ? (
        <div className="dlg-zoom">
          {canOpen ? (
            <>
              <button className="btn btn-primary btn-block" type="button" onClick={() => void openZoom()}>
                <Icon name="video" />
                Open Zoom
              </button>
              <p className="hint center">Opens your Zoom meeting for this session. Opening it is recorded in the access log.</p>
            </>
          ) : (
            <p className="hint">Open Zoom shows here once the session is confirmed.</p>
          )}
          {note ? (
            <p className="err" role="alert">
              <Icon name="alert" />
              <span>{note}</span>
            </p>
          ) : null}
          <p className="hint">{a.ownLink ? 'This session has its own Zoom link.' : 'This session uses your usual Zoom link.'}</p>
          <button className="link-btn" type="button" onClick={() => setPane('link')}>
            {a.ownLink ? 'Change this session’s link' : 'Use a different link for this session'}
          </button>
        </div>
      ) : null}
      <div className="dlg-actions">
        {toRecord.map((s) => {
          const done = s.state === 'attended' || s.state === 'no_show';
          return (
            <button key={s.clientId} className={`btn ${done ? 'btn-ghost' : 'btn-primary'}`} type="button" onClick={() => setPane({ record: s })}>
              {done ? 'Change this record' : 'Record this session'}
              {live.length > 1 ? ` for ${s.firstName}` : ''}
            </button>
          );
        })}
        {cancelled || a.status === 'completed' || hasRecord ? null : (
          <>
            <a className="btn btn-tonal" href={`/staff/move?id=${a.id}`}>
              Move
            </a>
            <a className="btn btn-ghost" href={`/staff/cancel?id=${a.id}`}>
              Cancel session
            </a>
          </>
        )}
        <button className="btn btn-ghost" type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {seats.length > 0 ? (
        <p className="ch-acts">
          {seats.map((s) => (
            <a key={s.clientId} className="link-btn" href={`/staff/clients/client?id=${s.clientId}`}>
              Open {possessive(s.firstName ?? 'the client')} page
            </a>
          ))}
        </p>
      ) : null}
    </Dialog>
  );
}

// ---- screen 54: a different Zoom link for one session ----

function SessionLinkDialog({
  appointmentId,
  names,
  contactsEnded,
  onClose,
  onBack,
  onSaved,
}: {
  appointmentId: string;
  names: string;
  /** Every seat's contact has an ended link. Another linked parent may still join a confirmed seat (§7.4; SU-103). */
  contactsEnded: boolean;
  onClose: () => void;
  onBack: () => void;
  onSaved: (text: string) => void;
}) {
  const [info, setInfo] = useState<AppointmentLink | 'loading' | 'error'>('loading');
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void api
      .GET('/api/v1/staff/appointments/{appointmentId}/zoom-link', { params: { path: { appointmentId } } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setInfo(data ?? 'error');
      })
      .catch(() => live && setInfo('error'));
    return () => {
      live = false;
    };
  }, [appointmentId, tick]);

  async function backToUsual() {
    setBusy(true);
    setError(null);
    try {
      const { data, response } = await api.DELETE('/api/v1/staff/appointments/{appointmentId}/zoom-link', {
        params: { path: { appointmentId } },
        headers: JSON_HEADERS,
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) onSaved('This session uses your usual link again.');
      else setError('The link wasn’t changed. Check your signal or Wi-Fi, then try again.');
    } catch {
      setError('The link wasn’t changed. Check your signal or Wi-Fi, then try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Zoom link for ${names}’s session`} onClose={onClose}>
      {info === 'loading' ? (
        <div className="skel-wrap" role="status">
          <span className="sr">Loading the link details…</span>
          <span className="skel" aria-hidden="true" />
          <span className="skel" aria-hidden="true" />
        </div>
      ) : null}
      {info === 'error' ? (
        <LoadError
          title="The link details didn’t load"
          text="Check your signal or Wi-Fi, then try again. Nothing was changed."
          onRetry={() => {
            setInfo('loading');
            setTick((t) => t + 1);
          }}
        />
      ) : null}
      {typeof info === 'object' ? (
        <>
          <p className="dlg-when">
            <Icon name="clock" />
            {shortDayYear(dateOf(info.start))}, {timeRange(clockOf(info.start), clockOf(info.end))}. {info.service}, online.
          </p>
          <p className="zoom-host">
            <Icon name="video" />
            <b>{info.set ? info.host : 'No link yet'}</b>
          </p>
          <p>
            {info.source === 'own'
              ? 'This session has its own link. Only the site name is shown.'
              : info.source === 'usual'
                ? 'Uses your usual link. Only the site name is shown.'
                : 'No Zoom link is saved yet. Add your usual link in Availability, or give this session its own.'}
          </p>
          {info.canChange ? (
            <LinkForm
              id="sz-in"
              label="Use a different link for this session"
              hint={`Paste the whole link from Zoom. It starts with https://. ${info.set ? 'The current link is not shown here.' : ''}`}
              saveLabel="Save link for this session"
              onCancel={onBack}
              extra={
                info.source === 'own' ? (
                  <button className="btn btn-tonal" type="button" disabled={busy} onClick={() => void backToUsual()}>
                    Use your usual link again
                  </button>
                ) : null
              }
              save={async (url) => {
                const { data, error: err, response } = await api.PUT('/api/v1/staff/appointments/{appointmentId}/zoom-link', {
                  params: { path: { appointmentId } },
                  body: { url },
                });
                if (leaveIfSignedOut(response.status)) return { ok: false, code: 'signed_out' };
                if (!data) {
                  const p = problemOf(err);
                  return { ok: false, code: p?.errors?.[0]?.code ?? p?.code ?? 'failed' };
                }
                onSaved('This session has its own Zoom link now.');
                return { ok: true };
              }}
            >
              <div className="info-box">
                <Icon name="info" />
                <p>
                  {contactsEnded ? (
                    <>
                      For this one session, this link is used instead of your usual link. A contact who is no longer linked to the client can’t join
                      from the portal. Another parent who is linked and has an account can, once the session is confirmed. <Flag kind="clinic" note="SU-103" />
                    </>
                  ) : (
                    'For this one session, the family’s Join button opens this link instead of your usual link.'
                  )}{' '}
                  If the session changes to face-to-face, this link is removed. In Zoom, keep the waiting room and passcode on.
                </p>
              </div>
              {error ? (
                <p className="err" role="alert">
                  <Icon name="alert" />
                  <span>{error}</span>
                </p>
              ) : null}
            </LinkForm>
          ) : (
            <>
              <p className="hint">This session is over, cancelled or not online, so its link can’t be changed.</p>
              <div className="dlg-actions">
                <button className="btn btn-ghost" type="button" onClick={onBack}>
                  Back
                </button>
              </div>
            </>
          )}
        </>
      ) : null}
    </Dialog>
  );
}

function BlockDialog({ block, onClose }: { block: CalendarBlock; onClose: () => void }) {
  const closure = block.kind === 'clinic_closed';
  return (
    <Dialog title={closure ? 'Clinic closed' : 'Time off'} onClose={onClose}>
      <p className="dlg-when">
        <Icon name="clock" />
        {periodText(block.start, block.end)}
      </p>
      {closure ? <p>{block.label}</p> : null}
      {!closure && block.timeOffKind ? (
        <p className="chips">
          <span className="chip-status chip-i">{KIND_LABEL[block.timeOffKind]}</span>
        </p>
      ) : null}
      <p>Families can’t book this time. Sessions already booked in it stay as they are.</p>
      <div className="dlg-actions">
        {!closure ? (
          <a className="btn btn-tonal" href="/staff/availability">
            Change in Availability
          </a>
        ) : null}
        <button className="btn btn-ghost" type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}
