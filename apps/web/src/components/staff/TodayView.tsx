'use client';

import { useRouter } from 'next/navigation';
import { Flag } from '../Flag';
import { Icon, type IconName } from '../Icon';
import { StatusChip } from '../StatusChip';
import { type DayInfo, MonthCalendar } from './MonthCalendar';

// The staff Today frame (design/emc-style/spec-option-b.md §5, pattern 2): 4 tiles, the month calendar, the next
// session card and today's schedule. Desktop: tiles across the top, the calendar left, next session and schedule
// right. Phone: next session, tiles (2 × 2, icons hidden), schedule, calendar. Real data for the queues comes in
// later increments; a count the API doesn't give yet is shown as "Comes in a later update", never as a made-up 0.
// Payments show counts only, never amounts (F3, SKILL.md §5.24, §14.5).

export interface SessionRow {
  readonly id: string;
  readonly time: string;
  readonly child: string;
  readonly service: string;
  readonly mode: 'online' | 'f2f';
  readonly status?: 'payment' | 'clinic' | 'cancelled';
  /** True for rows before the "Now" line. */
  readonly past?: boolean;
}

export interface NextSession {
  readonly when: string;
  readonly time: string;
  readonly child: string;
  readonly service: string;
  readonly mode: 'online' | 'f2f';
  /** Online only: when the Open Zoom button appears (the join window, SKILL.md §7). */
  readonly joinAt?: string;
}

export interface TodayData {
  readonly dateLabel: string;
  readonly today: DayInfo;
  readonly nowLabel: string;
  readonly sessions: readonly SessionRow[];
  readonly next: NextSession | null;
  /** "Your next session is Thu 14 Jan, 9:00 AM" when today has none. */
  readonly nextLater?: string;
  /** null = not available yet (the queue's screen comes in a later increment). */
  readonly counts: {
    readonly bookingRequests: number | null;
    readonly paymentProofs: number | null;
    readonly aac: number | null;
    readonly childLinks: number | null;
    readonly emailsNotSent: number | null;
  };
  readonly sessionDays: readonly string[];
}

const SOON = (page: string) => `/staff/soon?page=${page}`;

function modeText(mode: 'online' | 'f2f'): string {
  return mode === 'online' ? 'online' : 'face-to-face';
}

function dayKey(d: DayInfo): string {
  return `${d.year}-${String(d.month + 1).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

function Count({ n }: { n: number | null }) {
  if (n === null) {
    return (
      <>
        <span className="tv" aria-hidden="true">
          –
        </span>
        <span className="sr">Not available yet.</span>
      </>
    );
  }
  return <span className="tv">{n}</span>;
}

function Tile({
  href,
  icon,
  n,
  label,
  sub,
}: {
  href: string;
  icon: IconName;
  n: number | null;
  label: string;
  sub: string;
}) {
  return (
    <a className="tile" href={href}>
      <span className="tile-ic" aria-hidden="true">
        <Icon name={icon} />
      </span>
      <Count n={n} />
      <span className="eyebrow">{label}</span>
      <span className="tsub">{sub}</span>
    </a>
  );
}

function queueSub(n: number | null, waiting: string): string {
  if (n === null) return 'Comes in a later update';
  return n === 0 ? 'Nothing waiting' : waiting;
}

function smallCount(n: number | null): string {
  return n === null ? '–' : String(n);
}

export function TodayView({ data, sampleNote }: { data: TodayData; sampleNote?: string }) {
  const router = useRouter();
  const live = data.sessions.filter((s) => s.status !== 'cancelled');
  const waitingPay = live.filter((s) => s.status === 'payment').length;
  const pastCount = data.sessions.filter((s) => s.past).length;
  const days = new Set(data.sessionDays);
  const c = data.counts;

  return (
    <>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>
            <span className="grad">Today</span>
          </h1>
          <p>{data.dateLabel}</p>
          {sampleNote ? (
            <p>
              <Flag kind="sample" note={sampleNote} />
            </p>
          ) : null}
        </div>
        <a className="btn btn-tonal" href={SOON('book')}>
          <Icon name="plus" />
          Book for a family
        </a>
      </div>

      <div className="sgrid">
        <ul className="tiles" aria-label="Waiting for you">
          <li>
            <Tile
              href="#sched-h"
              icon="cal"
              n={live.length}
              label="Sessions today"
              sub={live.length === 0 ? 'No sessions today' : waitingPay > 0 ? `${waitingPay} waiting for payment` : 'All confirmed'}
            />
          </li>
          <li>
            <Tile href={SOON('breq')} icon="clock" n={c.bookingRequests} label="Booking requests" sub={queueSub(c.bookingRequests, 'Waiting for you')} />
          </li>
          <li>
            <Tile href={SOON('proofs')} icon="wallet" n={c.paymentProofs} label="Payment proofs" sub={queueSub(c.paymentProofs, 'To review')} />
          </li>
          <li>
            <div className="tile tile-multi">
              <span className="eyebrow" id="also-h">
                Also waiting
              </span>
              <ul aria-labelledby="also-h">
                <li>
                  <a href={SOON('aac')}>
                    AAC screening <b>{smallCount(c.aac)}</b>
                  </a>
                </li>
                <li>
                  <a href={SOON('links')}>
                    Child links <b>{smallCount(c.childLinks)}</b>
                  </a>
                </li>
                <li>
                  <a href={SOON('emails')}>
                    Emails not sent <b>{smallCount(c.emailsNotSent)}</b>
                  </a>
                </li>
              </ul>
            </div>
          </li>
        </ul>

        <MonthCalendar
          start={{ year: data.today.year, month: data.today.month }}
          today={data.today}
          hasSessions={(d) => days.has(dayKey(d))}
          onSelect={(d) => router.push(`/staff/calendar?view=day&date=${dayKey(d)}`)}
          openHref="/staff/calendar"
        />

        <section className="card next" aria-labelledby="next-h">
          {data.next ? (
            <>
              <h2 className="eyebrow" id="next-h">
                Next session, {data.next.when}
              </h2>
              <a className="next-link" href={SOON('appointment')}>
                <span className="nt">{data.next.time}</span>
                <span className="nn">{data.next.child}</span>
                <span className="ns">
                  {data.next.service}, {modeText(data.next.mode)}
                </span>
                <Icon name="chevr" />
              </a>
              {data.next.mode === 'online' && data.next.joinAt ? (
                <p className="small-line">
                  <Icon name="video" />
                  Open Zoom shows here at {data.next.joinAt}.
                </p>
              ) : null}
            </>
          ) : (
            <>
              <h2 className="eyebrow" id="next-h">
                Next session
              </h2>
              <p className="nn">{data.nextLater ?? 'No upcoming sessions'}</p>
            </>
          )}
        </section>

        <section className="card sched" aria-labelledby="sched-h">
          <div className="card-top">
            <h2 id="sched-h" tabIndex={-1}>
              Today&apos;s schedule
            </h2>
          </div>
          {data.sessions.length === 0 ? (
            <p className="empty-line">
              <Icon name="cal" />
              No sessions today
            </p>
          ) : (
            <>
              <ul className="srows">
                {data.sessions.map((s, i) => (
                  <ScheduleRow key={s.id} row={s} nowBefore={i === pastCount && pastCount > 0 ? data.nowLabel : null} />
                ))}
              </ul>
              <p className="sched-foot">
                {live.length} {live.length === 1 ? 'session' : 'sessions'}
                {waitingPay > 0 ? `, ${waitingPay} waiting for payment` : ''}. Nothing is cancelled automatically.{' '}
                <Flag kind="open" note="§16.58" />
              </p>
            </>
          )}
        </section>
      </div>
    </>
  );
}

function ScheduleRow({ row, nowBefore }: { row: SessionRow; nowBefore: string | null }) {
  return (
    <>
      {nowBefore ? (
        <li className="now">
          <span>{nowBefore}</span>
        </li>
      ) : null}
      <li>
        <a className={`srow${row.status === 'cancelled' ? ' cancelled' : ''}`} href={SOON('appointment')}>
          <span className="tm">{row.time}</span>
          <span>
            <span className="nm">{row.child}</span>
            <span className="sv">
              {row.service}, {modeText(row.mode)}
            </span>
            {row.status ? <StatusChip kind={row.status} /> : null}
          </span>
          <Icon name="chevr" />
        </a>
      </li>
    </>
  );
}
