'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { answersHeld, onAnswersHeld } from '@/lib/unsent-answers';

// Registers /sw.js (SKILL.md §9.3) and shows "A new version is ready. Refresh." when a new
// worker is waiting (§9.12). The worker never skips waiting by itself; the Refresh button
// asks it to. Refresh reloads the page, so the bar waits while a form holds answers. No personal data is involved.

export function SwRegister() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const held = useSyncExternalStore(onAnswersHeld, answersHeld, () => false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const next = reg.installing;
          if (!next) return;
          next.addEventListener('statechange', () => {
            if (next.state === 'installed' && navigator.serviceWorker.controller) setWaiting(next);
          });
        });
      })
      .catch(() => {
        // No worker (for example in `next dev`): the site works without it.
      });
  }, []);

  if (!waiting || held) return null;
  return (
    <div className="update-bar" role="status">
      <span>A new version is ready.</span>
      <button
        className="btn"
        type="button"
        onClick={() => {
          navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
          waiting.postMessage({ type: 'SKIP_WAITING' });
        }}
      >
        Refresh
      </button>
    </div>
  );
}

/** Moves focus to the page heading after client-side navigation, as the design does. */
export function RouteFocus() {
  const path = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [path]);
  return null;
}
