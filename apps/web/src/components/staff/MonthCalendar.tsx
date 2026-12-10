'use client';

import { useState } from 'react';
import { Icon } from '../Icon';

// Month calendar card for the staff home (design/emc-style/spec-option-b.md §5, pattern 2, F2 confirmed by the
// owner 2026-12-09). Days are buttons, at least 44 × 44 px down to a 360 px wide screen (6 px card padding and
// no gap on phones). Today is filled deep sage with aria-current="date". A dot means sessions that day, and the
// button's label says so too ("13 January, today, has sessions"). Tab moves day by day. Selecting a day opens
// My calendar on that day.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = [
  ['S', 'Sunday'],
  ['M', 'Monday'],
  ['T', 'Tuesday'],
  ['W', 'Wednesday'],
  ['T', 'Thursday'],
  ['F', 'Friday'],
  ['S', 'Saturday'],
] as const;

export interface MonthView {
  readonly year: number;
  /** 0 = January */
  readonly month: number;
}

export interface DayInfo {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export function MonthCalendar({
  start,
  today,
  hasSessions,
  onSelect,
  openHref,
}: {
  start: MonthView;
  today: DayInfo;
  /** Whether a day has sessions (a dot). */
  hasSessions: (d: DayInfo) => boolean;
  onSelect: (d: DayInfo) => void;
  openHref: string;
}) {
  const [view, setView] = useState<MonthView>(start);
  const first = new Date(Date.UTC(view.year, view.month, 1)).getUTCDay();
  const days = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate();
  const title = `${MONTHS[view.month]} ${view.year}`;

  function move(delta: number) {
    const m = view.month + delta;
    setView({ year: view.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 });
  }

  return (
    <section className="card cal" aria-labelledby="cal-h">
      <div className="cal-head">
        <h2 id="cal-h" aria-live="polite">
          {title}
        </h2>
        <div className="cal-nav">
          <button className="round-btn" type="button" aria-label="Previous month" onClick={() => move(-1)}>
            <Icon name="chevl" />
          </button>
          <button className="round-btn" type="button" aria-label="Next month" onClick={() => move(1)}>
            <Icon name="chevr" />
          </button>
          <a className="link-btn" href={openHref}>
            Open my calendar
          </a>
        </div>
      </div>
      <div className="cal-grid">
        {DOW.map(([d, full], i) => (
          <span key={`${full}-${i}`} className="dow" aria-hidden="true">
            {d}
          </span>
        ))}
        {Array.from({ length: first }, (_, i) => (
          <span key={`blank-${i}`} aria-hidden="true" />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const d: DayInfo = { year: view.year, month: view.month, day: i + 1 };
          const isToday = d.year === today.year && d.month === today.month && d.day === today.day;
          const dot = hasSessions(d);
          const label = `${d.day} ${MONTHS[d.month]}${isToday ? ', today' : ''}${dot ? ', has sessions' : ''}`;
          return (
            <button
              key={d.day}
              type="button"
              aria-label={label}
              aria-current={isToday ? 'date' : undefined}
              onClick={() => onSelect(d)}
            >
              <span aria-hidden="true">{d.day}</span>
              {dot ? <span className="cdot" aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>
      <p className="cal-key">
        <span className="cdot" aria-hidden="true" />A dot means you have sessions that day.
      </p>
    </section>
  );
}
