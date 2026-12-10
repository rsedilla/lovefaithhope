'use client';

import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { currentSession, homeFor } from '@/lib/auth';
import { Icon } from '../Icon';
import { type TodayData, TodayView } from '../staff/TodayView';
import { AppShell, ShellLoading } from './AppShell';
import { usePrivatePage } from './PrivateGuard';

// The staff home, Today (design/emc-style/spec-option-b.md §5, pattern 2), inside the staff app shell. The API's
// /staff/today has no sessions or queue counts yet (they come with later increments), so the frame shows the
// honest empty state: 0 sessions today, the queues "Comes in a later update", the calendar of this month with
// today marked. Nothing synthetic here; the staging-only /staff/preview shows the frame with sample data.

const TZ = 'Asia/Manila';

/** Today's date in the clinic's time zone. */
export function manilaToday(now = new Date()): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: n('year'), month: n('month') - 1, day: n('day') };
}

function emptyToday(): TodayData {
  const now = new Date();
  return {
    dateLabel: now.toLocaleDateString('en-PH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }),
    today: manilaToday(now),
    nowLabel: '',
    sessions: [],
    next: null,
    counts: { bookingRequests: null, paymentProofs: null, aac: null, childLinks: null, emailsNotSent: null },
    sessionDays: [],
  };
}

export function StaffToday() {
  const session = usePrivatePage('staff');
  const [today, setToday] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!session) return;
    let live = true;
    void api
      .GET('/api/v1/staff/today')
      .then(({ data, response }) => {
        if (!live) return;
        if (response.status === 401) {
          void currentSession().then((r) =>
            window.location.replace(r.kind === 'signed_in' ? homeFor(r.session.stage, r.session.area) : '/sign-in'),
          );
          return;
        }
        setToday(data ? 'ready' : 'error');
      })
      .catch(() => live && setToday('error'));
    return () => {
      live = false;
    };
  }, [session]);

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="staff" active="today" session={session}>
      {today === 'loading' ? (
        <div className="skel-wrap" role="status">
          <span className="sr">Loading your day…</span>
          <span className="skel" aria-hidden="true" />
          <span className="skel" aria-hidden="true" />
        </div>
      ) : null}
      {today === 'error' ? (
        <div className="alert-box" role="alert">
          <Icon name="alert" />
          <div>Today didn’t load. Check your connection and refresh the page.</div>
        </div>
      ) : null}
      {today === 'ready' ? <TodayView data={emptyToday()} /> : null}
    </AppShell>
  );
}
