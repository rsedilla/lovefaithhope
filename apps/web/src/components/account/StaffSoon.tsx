'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { AppShell, STAFF_MENU, ShellLoading } from './AppShell';
import { usePrivatePage } from './PrivateGuard';

// One placeholder for staff menu items whose screens come in later increments (build plan, Launch 2). It names the
// page from ?page=…, says it is coming, and links back to Today. Private, never precached (SKILL.md §9.7).

const EXTRA: Record<string, string> = {
  appointment: 'Appointment details',
  book: 'Book for a family',
};

function subscribeNever(): () => void {
  return () => {};
}

export function StaffSoon() {
  const session = usePrivatePage('staff');
  const page = useSyncExternalStore(
    subscribeNever,
    () => new URLSearchParams(window.location.search).get('page') ?? '',
    () => '',
  );
  if (!session) return <ShellLoading />;
  const item = STAFF_MENU.find((m) => m.id === page);
  const title = item?.label ?? EXTRA[page] ?? 'This page';
  return (
    <AppShell kind="staff" active={item?.id ?? ''} session={session}>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>{title}</h1>
          <p>Comes in a later update.</p>
        </div>
      </div>
      <section className="card panel" aria-labelledby="soon-h">
        <h2 id="soon-h">Not built yet</h2>
        <p>This screen is added in a later step of the build. Everything you need today is on the Today page.</p>
        <p>
          <Link className="btn btn-tonal" href="/staff">
            Back to Today
          </Link>
        </p>
      </section>
    </AppShell>
  );
}
