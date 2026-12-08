'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from './Icon';

// Install help (SKILL.md §9.13, §9.14, PRD FR-13).
// - iPhone/iPad Safari, not installed: the footer item opens the Add to Home Screen guide.
// - Browsers with `beforeinstallprompt` (Android Chrome): the item appears only after a few
//   pages in this visit, never as a first-visit pop-up, and opens the browser's own prompt.
// - Anywhere else, or once installed: nothing is shown.
// Storage holds a page counter only, a non-personal UI flag (§9.9).

const PAGES_BEFORE_ANDROID_BUTTON = 3;
const COUNTER_KEY = 'lfh.pagesSeen';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  // Other iOS browsers (Chrome CriOS, Firefox FxiOS, Edge EdgiOS) cannot add to Home Screen the same way.
  const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
  return ios && !otherBrowser && /Safari/.test(ua);
}

function pagesSeen(): number {
  try {
    return Number(sessionStorage.getItem(COUNTER_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

/** Browser facts that don't change while the page is open: nothing to subscribe to. */
function subscribeNever(): () => void {
  return () => {};
}

export function InstallLink() {
  const path = usePathname();
  // The static HTML never shows the item; after hydration iOS Safari (not installed) does.
  const ios = useSyncExternalStore(subscribeNever, () => !isStandalone() && isIosSafari(), () => false);
  const [android, setAndroid] = useState(false);
  const mode: 'none' | 'ios' | 'android' = ios ? 'ios' : android ? 'android' : 'none';
  const [sheetOpen, setSheetOpen] = useState(false);
  const deferred = useRef<BeforeInstallPromptEvent | null>(null);
  const opener = useRef<HTMLButtonElement>(null);

  // Count pages seen in this visit.
  useEffect(() => {
    try {
      sessionStorage.setItem(COUNTER_KEY, String(pagesSeen() + 1));
    } catch {
      // Storage blocked: the Android button simply never shows.
    }
    if (deferred.current && pagesSeen() >= PAGES_BEFORE_ANDROID_BUTTON) setAndroid(true);
  }, [path]);

  useEffect(() => {
    if (isStandalone() || isIosSafari()) return;
    function onPrompt(e: Event) {
      e.preventDefault();
      deferred.current = e as BeforeInstallPromptEvent;
      if (pagesSeen() >= PAGES_BEFORE_ANDROID_BUTTON) setAndroid(true);
    }
    function onInstalled() {
      deferred.current = null;
      setAndroid(false);
    }
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function onClick() {
    if (mode === 'ios') {
      setSheetOpen(true);
      return;
    }
    const ev = deferred.current;
    if (!ev) return;
    await ev.prompt();
    await ev.userChoice;
    deferred.current = null;
    setAndroid(false);
  }

  if (mode === 'none') return null;
  return (
    <li>
      <button ref={opener} type="button" onClick={() => void onClick()}>
        Add to Home Screen
      </button>
      {sheetOpen ? (
        <IosSheet
          onClose={() => {
            setSheetOpen(false);
            opener.current?.focus();
          }}
        />
      ) : null}
    </li>
  );
}

function IosSheet({ onClose }: { onClose: () => void }) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    closeBtn.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && sheet.current) {
        // Keep focus inside the dialog.
        const items = sheet.current.querySelectorAll<HTMLElement>('button');
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" ref={sheet} role="dialog" aria-modal="true" aria-labelledby="ios-h">
        <button ref={closeBtn} className="icon-btn close" type="button" aria-label="Close" onClick={onClose}>
          <Icon name="x" />
        </button>
        <h2 id="ios-h">Add Love Faith Hope to your Home Screen</h2>
        <p className="note-muted mt-1.5">
          It opens like an app, with no app store needed.
        </p>
        <ol>
          <li>
            <span>
              Tap the Share button <Icon name="share" /> at the bottom of Safari.
            </span>
          </li>
          <li>
            <span>
              Scroll down and tap <b>Add to Home Screen</b> <Icon name="plus" />.
            </span>
          </li>
          <li>
            <span>
              Tap <b>Add</b> at the top right.
            </span>
          </li>
        </ol>
        <p className="note">
          Later, when the parent portal opens, this also lets your iPhone show appointment reminders (iOS 16.4 or
          later).
        </p>
        <button className="btn btn-ghost btn-block" type="button" onClick={onClose}>
          Not now
        </button>
      </div>
    </div>
  );
}
