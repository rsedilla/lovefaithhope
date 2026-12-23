'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/api/client';
import { type SessionInfo, signOut } from '@/lib/auth';
import { Icon, type IconName } from '../Icon';

// The app shell for the signed-in areas (design/emc-style/spec-option-b.md §2 "App shell"): a deep-sage sidebar,
// 264 px, from 900 px; under 900 px a deep-sage top bar with a Menu button that opens a drawer. Counts sit at the
// right of an item, as text. One staff user, the clinic owner (SKILL.md §4.23, ADR 0018).
//
// The staff menu has no "Today" (ADR 0056): staff land on My calendar, and the logo goes there. A staff item whose
// screen doesn't exist yet ("Emails not sent") links to the "coming in a later update" page (/staff/soon), so the
// clinic owner sees the menu's final shape (design/staff-dashboard/booking-requests/options.md §2). Parent items whose screens don't exist yet are left out, so families
// never meet a dead end; they are added with their increments.

export type StaffItem =
  | 'mycal'
  | 'breq'
  | 'aac'
  | 'proofs'
  | 'links'
  | 'emails'
  | 'clients'
  | 'hist'
  | 'avail';

interface MenuItem {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
  readonly href: string;
}

export const STAFF_MENU: readonly MenuItem[] = [
  { id: 'mycal', icon: 'cal', label: 'My calendar', href: '/staff/calendar' },
  { id: 'breq', icon: 'clock', label: 'Booking requests', href: '/staff/booking-requests' },
  { id: 'aac', icon: 'chatq', label: 'AAC screening', href: '/staff/aac' },
  { id: 'proofs', icon: 'wallet', label: 'Payment proofs', href: '/staff/payments' },
  { id: 'links', icon: 'link', label: 'Child links', href: '/staff/child-links' },
  { id: 'emails', icon: 'mail', label: 'Emails not sent', href: '/staff/soon?page=emails' },
  { id: 'clients', icon: 'users', label: 'Clients', href: '/staff/clients' },
  { id: 'hist', icon: 'hist', label: 'Session history', href: '/staff/history' },
  { id: 'avail', icon: 'sun', label: 'Availability', href: '/staff/availability' },
];

const OFFICE_ONLY: ReadonlySet<string> = new Set(['breq', 'links', 'aac']);

const PARENT_MENU: readonly MenuItem[] = [
  { id: 'appointments', icon: 'cal', label: 'Appointments', href: '/portal' },
  { id: 'book', icon: 'plus', label: 'Book a session', href: '/portal/book' },
  { id: 'children', icon: 'users', label: 'My children', href: '/portal/children' },
  // Name, phone and email (ADR 0055 Decision 1). Not for the live site until §16.90 is answered.
  { id: 'account', icon: 'user', label: 'Account', href: '/portal/account' },
];

const ROLE_LABEL: Record<SessionInfo['role'], string> = {
  admin: 'Clinic admin',
  coordinator: 'Coordinator',
  therapist: 'Therapist',
  parent: 'Parent',
};

/** Child link requests belong to the clinic office (SKILL.md §4.23): a therapist has no such item. */
export function isOffice(session: SessionInfo): boolean {
  return session.role === 'coordinator' || session.role === 'admin';
}

/**
 * How many child link requests wait, for the menu of office accounts (child-links-spec §6). It names nobody. A
 * failed count just leaves the number out: the menu never waits for it or reports it.
 */
function useWaitingLinks(ask: boolean): number | undefined {
  return useWaiting(ask, () => api.GET('/api/v1/staff/child-links/count'));
}

/** How many bookings wait for the clinic's answer (booking-requests spec BQ-02). Office accounts only; names nobody. */
function useWaitingBookings(ask: boolean): number | undefined {
  return useWaiting(ask, () => api.GET('/api/v1/staff/booking-requests/count'));
}

/** How many AAC screening requests wait (design/aac-requests/spec.md AR-101). Office accounts only; names nobody. */
function useWaitingAac(ask: boolean): number | undefined {
  return useWaiting(ask, () => api.GET('/api/v1/staff/aac-requests/count'));
}

function useWaiting(ask: boolean, read: () => Promise<{ data?: { waiting: number } }>): number | undefined {
  const [waiting, setWaiting] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!ask) return;
    let live = true;
    void read()
      .then(({ data }) => live && setWaiting(data?.waiting))
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // `read` is fixed for each caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  return waiting;
}

function ShellLogo({ kind }: { kind: 'staff' | 'parent' }) {
  return (
    <Link className="side-logo" href={kind === 'staff' ? '/staff/calendar' : '/portal'}>
      <span className="logo-mark" aria-hidden="true">
        <img src="/images/logo.png" alt="" width={389} height={315} />
      </span>
      <span>
        <b>Love Faith Hope</b>
        <small>{kind === 'staff' ? 'Staff' : 'Family portal'}</small>
      </span>
    </Link>
  );
}

function MenuItems({
  items,
  active,
  counts,
}: {
  items: readonly MenuItem[];
  active: string;
  counts?: Readonly<Partial<Record<string, number>>>;
}) {
  return (
    <ul className="s-nav-list">
      {items.map((m) => {
        const n = counts?.[m.id];
        return (
          <li key={m.id}>
            <Link className="s-nav" href={m.href} aria-current={active === m.id ? 'page' : undefined}>
              <Icon name={m.icon} />
              {m.label}
              {n !== undefined && n > 0 ? (
                <span className="cnt">
                  {n}
                  <span className="sr"> waiting</span>
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Me({
  session,
  active,
  kind,
  onSignOut,
}: {
  session: SessionInfo;
  active: string;
  kind: 'staff' | 'parent';
  onSignOut: () => void;
}) {
  return (
    <div className="s-me">
      <p>
        Signed in as <b>{session.displayName}</b>
        <br />
        {ROLE_LABEL[session.role]}
      </p>
      {kind === 'staff' ? (
        // Staff only in this build (design/first-staff-sign-in/spec.md §3b). A full page load, so the leave
        // guard on the codes screen sees it like any other way out.
        <a className="s-nav" href="/staff/account" aria-current={active === 'account' ? 'page' : undefined}>
          <Icon name="key" />
          Sign-in settings
        </a>
      ) : null}
      <button className="s-nav" type="button" data-leave onClick={onSignOut}>
        <Icon name="out" />
        Sign out
      </button>
    </div>
  );
}

export function AppShell({
  kind,
  active,
  session,
  counts: known,
  children,
}: {
  kind: 'staff' | 'parent';
  active: string;
  session: SessionInfo;
  counts?: Readonly<Partial<Record<string, number>>>;
  children: ReactNode;
}) {
  const [drawer, setDrawer] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  const office = kind === 'staff' && isOffice(session);
  // Booking requests, child links and AAC requests belong to the clinic office (§4.23): a therapist has none of
  // these items (§4.2).
  const items = kind === 'parent' ? PARENT_MENU : office ? STAFF_MENU : STAFF_MENU.filter((m) => !OFFICE_ONLY.has(m.id));
  const waitingLinks = useWaitingLinks(office && known?.links === undefined);
  const waitingAac = useWaitingAac(office && known?.aac === undefined);
  const waitingBookings = useWaitingBookings(office && known?.breq === undefined);
  const counts = { breq: waitingBookings, links: waitingLinks, aac: waitingAac, ...known };
  const menuName = kind === 'staff' ? 'Staff menu' : 'Family menu';
  const drawerId = kind === 'staff' ? 'staff-drawer' : 'family-drawer';

  // The drawer is modal: the rest of the page is inert, Escape closes it, focus goes in and comes back to
  // the Menu button once the page is no longer inert.
  useEffect(() => {
    if (!drawer) {
      if (wasOpen.current) menuBtn.current?.focus();
      wasOpen.current = false;
      return;
    }
    wasOpen.current = true;
    drawerRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawer, closeDrawer]);

  const onSignOut = () => void signOut();

  return (
    <>
      <div className="shell" inert={drawer || undefined}>
        <header className="s-top">
          <ShellLogo kind={kind} />
          <button
            className="icon-btn"
            type="button"
            ref={menuBtn}
            aria-expanded={drawer}
            aria-controls={drawerId}
            onClick={() => setDrawer(true)}
          >
            <Icon name="menu" />
            Menu
          </button>
        </header>
        <nav className="s-side" aria-label={menuName}>
          <ShellLogo kind={kind} />
          <MenuItems items={items} active={active} counts={counts} />
          <Me session={session} active={active} kind={kind} onSignOut={onSignOut} />
        </nav>
        <main id="main" tabIndex={-1} className="s-main">
          {children}
        </main>
      </div>
      {drawer ? (
        <>
          <button className="shell-scrim" type="button" aria-label="Close menu" tabIndex={-1} onClick={closeDrawer} />
          <nav className="drawer" id={drawerId} aria-label={menuName} tabIndex={-1} ref={drawerRef}>
            <div className="drawer-head">
              <ShellLogo kind={kind} />
              <button className="icon-btn" type="button" aria-label="Close menu" onClick={closeDrawer}>
                <Icon name="x" />
              </button>
            </div>
            <MenuItems items={items} active={active} counts={counts} />
            <Me session={session} active={active} kind={kind} onSignOut={onSignOut} />
          </nav>
        </>
      ) : null}
    </>
  );
}

/** Shown while the private page asks the API who is signed in. Nothing personal, nothing cached. */
export function ShellLoading() {
  return (
    <main id="main" className="auth" aria-busy="true">
      <div className="auth-body">
        <p className="sub" role="status">
          Loading…
        </p>
      </div>
    </main>
  );
}
