'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { type SessionInfo, currentSession, homeFor, signOut } from '@/lib/auth';
import { Icon, type IconName } from '../Icon';
import { usePrivatePage } from './PrivateGuard';

// The staff app shell with Menu A (design/staff-dashboard, chosen by the owner 2026-12-08; one staff account,
// ADR 0018): sidebar from 960 px, top bar with a Menu button and a drawer on phones. In Increment 1 only Today
// exists, and it is empty; the other menu items are shown as "later" so the menu keeps its final shape.

interface MenuItem {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
  readonly href?: string;
}

const MENU: readonly MenuItem[] = [
  { id: 'today', icon: 'today', label: 'Today', href: '/staff' },
  { id: 'mycal', icon: 'cal', label: 'My calendar' },
  { id: 'breq', icon: 'clock', label: 'Booking requests' },
  { id: 'aac', icon: 'chatq', label: 'AAC screening' },
  { id: 'proofs', icon: 'wallet', label: 'Payment proofs' },
  { id: 'links', icon: 'link', label: 'Child links' },
  { id: 'clients', icon: 'users', label: 'Clients' },
  { id: 'hist', icon: 'hist', label: 'Session history' },
  { id: 'avail', icon: 'sun', label: 'Availability and time off' },
];

const ROLE_LABEL: Record<SessionInfo['role'], string> = {
  admin: 'Clinic admin',
  coordinator: 'Coordinator',
  therapist: 'Therapist',
  parent: 'Parent',
};

function ShellLogo() {
  return (
    <Link className="auth-logo" href="/staff">
      <span className="logo-mark" aria-hidden="true">
        <img src="/images/logo.png" alt="" width={389} height={315} />
      </span>
      <span>
        <b>Love Faith Hope</b>
        <small>Staff</small>
      </span>
    </Link>
  );
}

function MenuItems({ active }: { active: string }) {
  return (
    <>
      {MENU.map((m) =>
        m.href ? (
          <Link key={m.id} className="s-nav" href={m.href} aria-current={active === m.id ? 'page' : undefined}>
            <Icon name={m.icon} />
            {m.label}
          </Link>
        ) : (
          <span key={m.id} className="s-nav later">
            <Icon name={m.icon} />
            {m.label}
            <span className="soon">Later</span>
          </span>
        ),
      )}
    </>
  );
}

function Me({ session, onSignOut }: { session: SessionInfo; onSignOut: () => void }) {
  return (
    <div className="s-me">
      <p>
        Signed in as <b>{session.displayName}</b>
        <br />
        {ROLE_LABEL[session.role]}
      </p>
      <button className="s-nav" type="button" onClick={onSignOut}>
        <Icon name="out" />
        Sign out
      </button>
    </div>
  );
}

export function StaffToday() {
  const session = usePrivatePage('staff');
  const [today, setToday] = useState<'loading' | 'ready' | 'error'>('loading');
  const [drawer, setDrawer] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);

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

  const wasOpen = useRef(false);
  const closeDrawer = useCallback(() => setDrawer(false), []);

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

  if (!session) {
    return (
      <main id="main" className="auth" aria-busy="true">
        <p className="sub" role="status">
          Loading…
        </p>
      </main>
    );
  }

  const onSignOut = () => void signOut();

  return (
    <>
      <div className="s-wrap" ref={shellRef} inert={drawer || undefined}>
        <header className="s-top">
          <ShellLogo />
          <button
            className="icon-btn"
            type="button"
            ref={menuBtn}
            aria-expanded={drawer}
            aria-controls="staff-drawer"
            onClick={() => setDrawer(true)}
          >
            <Icon name="menu" />
            Menu
          </button>
        </header>
        <nav className="s-side" aria-label="Staff menu">
          <ShellLogo />
          <MenuItems active="today" />
          <Me session={session} onSignOut={onSignOut} />
        </nav>
        <main id="main" tabIndex={-1} className="s-main">
          <div className="s-head">
            <h1>Today</h1>
            <p>{new Date().toLocaleDateString('en-PH', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'Asia/Manila' })}</p>
          </div>
          {today === 'loading' ? (
            <p className="note-muted" role="status">
              Loading your day…
            </p>
          ) : null}
          {today === 'error' ? (
            <div className="alert-box" role="alert">
              <Icon name="alert" />
              <div>Today didn’t load. Check your connection and refresh the page.</div>
            </div>
          ) : null}
          {today === 'ready' ? (
            <section className="panel" aria-labelledby="today-empty">
              <h2 id="today-empty">Coming in the next increment</h2>
              <p>Your sessions, booking requests and payment proofs will show here.</p>
            </section>
          ) : null}
        </main>
      </div>
      {drawer ? (
        <>
          <button className="scrim" type="button" aria-label="Close menu" tabIndex={-1} onClick={closeDrawer} />
          <nav className="drawer" id="staff-drawer" aria-label="Staff menu" tabIndex={-1} ref={drawerRef}>
            <div className="drawer-head">
              <ShellLogo />
              <button className="icon-btn" type="button" aria-label="Close menu" onClick={closeDrawer}>
                <Icon name="x" />
              </button>
            </div>
            <MenuItems active="today" />
            <Me session={session} onSignOut={onSignOut} />
          </nav>
        </>
      ) : null}
    </>
  );
}
