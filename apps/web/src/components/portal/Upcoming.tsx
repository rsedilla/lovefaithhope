'use client';

import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { type PortalAppointment, chipOf, possessive, whenLong } from '@/lib/parent-booking';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { StatusChip } from '../StatusChip';
import { leaveIfSignedOut } from '../staff/ScheduleParts';

// The parent's upcoming appointments on the portal home (PRD FR-31; design/emc-style/spec-option-b.md §4, kept
// minimal for build step (c)): each opens its appointment page (S4), where the payment, Move and Cancel are. The
// Join button is a later step. Loading shows skeletons, an error offers Try again; nothing is kept on the device.

type Answer = { tick: number; list: PortalAppointment[] | null };

export function Upcoming() {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let on = true;
    void api
      .GET('/api/v1/portal/appointments')
      .then(({ data, response }) => {
        if (!on || leaveIfSignedOut(response.status)) return;
        setAnswer({ tick, list: data ? data.appointments : null });
      })
      .catch(() => on && setAnswer({ tick, list: null }));
    return () => {
      on = false;
    };
  }, [tick]);

  const current = answer?.tick === tick ? answer : null;
  const load = !current ? { state: 'loading' as const } : current.list ? { state: 'ready' as const, list: current.list } : { state: 'error' as const };

  return (
    <section className="pb-upcoming" aria-labelledby="pb-up-h">
      <h2 id="pb-up-h">Your appointments</h2>
      {load.state === 'loading' ? (
        <div className="skel-wrap" role="status">
          <span className="sr">Loading your appointments.</span>
          <span className="skel" aria-hidden="true" />
          <span className="skel" aria-hidden="true" />
          <Flag kind="clinic" note="loading wording for screen readers" />
        </div>
      ) : null}
      {load.state === 'error' ? (
        <div className="alert-box" role="alert">
          <Icon name="alert" />
          <div>
            <b>We couldn’t load your appointments.</b>
            Check your connection and try again.
            <p>
              <button className="btn btn-primary btn-sm" type="button" onClick={() => setTick((t) => t + 1)}>
                Try again
              </button>
            </p>
          </div>
        </div>
      ) : null}
      {load.state === 'ready' && load.list.length === 0 ? (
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
      {load.state === 'ready' && load.list.length > 0 ? (
        <ul className="pb-list">
          {load.list.map((a) => {
            const seat = a.seats[0];
            const chip = seat ? chipOf(seat.state) : null;
            const name = seat?.firstName ?? 'Your child';
            return (
              <li className="card pb-card" key={a.id}>
                <h3 id={`pb-up-${a.id}`}>
                  {possessive(name)} {a.service}
                </h3>
                <p className="pb-chips-row">
                  <StatusChip kind={a.mode === 'online' ? 'online' : 'f2f'} />
                  {chip ? <StatusChip kind={chip} /> : null}
                </p>
                <p className="pb-when">{whenLong(a.start, a.end)}</p>
                {seat?.firstName ? null : (
                  <p className="hint">
                    <Flag kind="clinic" note="“Your child” when the name is missing" />
                  </p>
                )}
                <p>
                  <a className="btn btn-ghost btn-sm" href={`/portal/appointment?id=${a.id}`} aria-describedby={`pb-up-${a.id}`}>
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
