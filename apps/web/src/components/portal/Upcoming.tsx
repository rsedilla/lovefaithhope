'use client';

import { useCallback, useRef, useState } from 'react';
import { api } from '@/api/client';
import { type ReadAgain, joinSeat, joinSession, keepWaiting, openNow, seatUntilEnd, zoneView } from '@/lib/join';
import { type PortalAppointment, chipOf, possessive, whenLong } from '@/lib/parent-booking';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { StatusChip } from '../StatusChip';
import { JoinLive, JoinZone, SessionGone, useFocusRescue, useJoinClock, useJoinSpeech, useJoinTaps } from './JoinZone';
import { useLive } from './live';

// The parent's upcoming appointments on the portal home (PRD FR-31, FR-32; design/emc-style/spec-option-b.md §4):
// each opens its appointment page (S4), where the payment, Move and Cancel are, and an online session has its Join
// zone here too (design/join-session/spec.md; ADR 0050). Loading shows skeletons, an error offers Try again;
// nothing is kept on the device.

async function getList(): Promise<{ data?: PortalAppointment[]; status: number }> {
  const { data, response } = await api.GET('/api/v1/portal/appointments');
  return { data: data?.appointments, status: response.status };
}

const sessionOf = (a: PortalAppointment) => joinSession(a, joinSeat(a.seats));
const inHere = (el: Element) => !!el.closest('.pb-upcoming');
const headingFor = (id: string | null) => document.getElementById(`pb-up-${id}`) ?? document.getElementById('pb-up-h');

export function Upcoming() {
  const waiting = useRef(new Set<string>());
  const live = useRef<HTMLParagraphElement>(null);
  const { load, reload, again, refresh, settle } = useLive(getList, waiting);
  // JZ-13: a refused tap on a session that is no longer in the list.
  const [gone, setGone] = useState<{ id: string; n: number } | null>(null);

  const readAgain = useCallback(
    async (id: string): Promise<ReadAgain> => {
      const others = new Set([...waiting.current].filter((w) => w !== id));
      const r = await again((shown, fresh) => keepWaiting(shown, fresh, others));
      if (r.kind !== 'ready') return { kind: 'unread' };
      const found = r.data.find((a) => a.id === id);
      return { kind: 'read', session: found ? sessionOf(found) : null };
    },
    [again],
  );
  const taps = useJoinTaps({
    page: 'first',
    waiting,
    live,
    readAgain,
    onTap: () => setGone(null),
    onGone: (id) => setGone((g) => ({ id, n: (g?.n ?? 0) + 1 })),
    onIdle: settle,
  });

  const list = load.state === 'ready' ? load.data : [];
  const sessions = list.map((a) => ({ ...sessionOf(a), firstName: joinSeat(a.seats)?.firstName ?? null }));
  const now = useJoinClock(sessions, refresh);
  const open = openNow(sessions, now);
  useJoinSpeech(load.state === 'ready' ? sessions : null, now, 'first', taps);
  useFocusRescue(headingFor, inHere);

  return (
    <section className="pb-upcoming" aria-labelledby="pb-up-h">
      <h2 id="pb-up-h" tabIndex={-1}>
        Your appointments
      </h2>
      <JoinLive line={live} />
      {gone && !list.some((a) => a.id === gone.id) ? <SessionGone n={gone.n} /> : null}
      {load.state === 'loading' ? (
        <div className="skel-wrap" role="status">
          <span className="sr">Loading your appointments.</span>
          <span className="skel" aria-hidden="true" />
          <span className="skel" aria-hidden="true" />
          <Flag kind="clinic" note="loading wording for screen readers" />
        </div>
      ) : null}
      {load.state === 'error' || load.state === 'missing' ? (
        <div className="alert-box" role="alert">
          <Icon name="alert" />
          <div>
            <b>We couldn’t load your appointments.</b>
            Check your connection and try again.
            <p>
              <button className="btn btn-primary btn-sm" type="button" onClick={() => reload(true)}>
                Try again
              </button>
            </p>
          </div>
        </div>
      ) : null}
      {load.state === 'ready' && list.length === 0 ? (
        <div className="card pb-card">
          <h3>No upcoming appointments</h3>
          <p className="hint">
            <Flag kind="clinic" note="wording" />
          </p>
          <p>
            <a className="btn btn-primary" href="/portal/book">
              Book a session
            </a>
          </p>
        </div>
      ) : null}
      {list.length > 0 ? (
        <ul className="pb-list">
          {list.map((a, i) => {
            const seat = a.seats[0];
            const chip = seat ? chipOf(seatUntilEnd(seat).state) : null;
            const name = seat?.firstName ?? 'Your child';
            const s = sessions[i]!;
            const tap = taps.tapOf(a.id);
            const view = zoneView(s, now, tap, { page: 'first', earlierOpen: open.indexOf(a.id) > 0 });
            return (
              <li className="card pb-card" key={a.id} data-session={a.id}>
                <h3 id={`pb-up-${a.id}`} tabIndex={-1}>
                  {possessive(name)} {a.service}
                </h3>
                <p className="pb-chips-row">
                  <StatusChip kind={a.mode === 'online' ? 'online' : 'f2f'} />
                  {chip ? <StatusChip kind={chip} /> : null}
                </p>
                <p className="pb-when" id={`pb-when-${a.id}`}>
                  {whenLong(a.start, a.end)}
                </p>
                {seat?.firstName ? null : (
                  <p className="hint">
                    <Flag kind="clinic" note="“Your child” when the name is missing" />
                  </p>
                )}
                {view ? (
                  <JoinZone
                    session={s}
                    firstName={s.firstName}
                    view={view}
                    tap={tap}
                    onTap={() => taps.tap(s)}
                    describedBy={`pb-up-${a.id} pb-when-${a.id}`}
                    primary={open[0] === a.id}
                    nameShown={open.length > 1}
                  />
                ) : null}
                <p>
                  <a className="link-btn" href={`/portal/appointment?id=${a.id}`} aria-describedby={`pb-up-${a.id}`}>
                    See this appointment
                  </a>
                </p>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
