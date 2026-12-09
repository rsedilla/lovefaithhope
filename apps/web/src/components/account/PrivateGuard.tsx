'use client';

import { useEffect, useState } from 'react';
import { type Area, type SessionInfo, currentSession, homeFor } from '@/lib/auth';

// Every private page asks the API who is signed in before it shows anything (the API decides, SKILL.md §4).
// Signed out: to /sign-in. Signed in elsewhere (staff on /portal, a parent on /staff, staff before the second
// step): to where the person belongs. A page shown again from the browser's back-forward memory after
// sign-out is reloaded, so the server check runs again (§9.11).
export function usePrivatePage(area: Area): SessionInfo | null {
  const [session, setSession] = useState<SessionInfo | null>(null);

  useEffect(() => {
    let live = true;
    void currentSession().then((r) => {
      if (!live) return;
      if (r.kind === 'signed_out') {
        window.location.replace('/sign-in');
        return;
      }
      if (r.kind === 'error') {
        window.location.replace('/offline');
        return;
      }
      if (r.session.stage !== 'ready' || r.session.area !== area) {
        window.location.replace(homeFor(r.session.stage, r.session.area));
        return;
      }
      setSession(r.session);
    });
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', onShow);
    return () => {
      live = false;
      window.removeEventListener('pageshow', onShow);
    };
  }, [area]);

  return session;
}
