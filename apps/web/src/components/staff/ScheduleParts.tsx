'use client';

import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '@/api/client';
import { type SessionInfo, currentSession, homeFor } from '@/lib/auth';
import { Flag } from '../Flag';
import { Icon } from '../Icon';

// Shared pieces of the staff schedule screens (availability, time off, Zoom links, calendar): the modal dialog,
// whether the account has a schedule of its own, the URL state, and opening a Zoom link. Nothing here is stored
// on the device (SKILL.md §9.9): state lives in memory and, for the calendar's view and date, in the URL.

/** The session ended or lost its second step: send the person where they belong (the API decides, §4). */
export function leaveIfSignedOut(status: number): boolean {
  if (status !== 401) return false;
  void currentSession().then((r) =>
    window.location.replace(r.kind === 'signed_in' ? homeFor(r.session.stage, r.session.area) : '/sign-in'),
  );
  return true;
}

/**
 * A modal dialog on the browser's own <dialog>: the page behind is inert, Tab stays inside, Esc closes, and
 * focus returns to the control that opened it. Focus starts on the title. A bottom sheet on phones.
 */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  // A layout effect, so the dialog closes while it is still in the page and the browser can hand focus back.
  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!d.open) d.showModal();
    heading.current?.focus();
    return () => {
      if (d.open) d.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="dlg"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dlg-head">
        <h2 id={id} tabIndex={-1} ref={heading}>
          {title}
        </h2>
        <button className="round-btn" type="button" aria-label="Close" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

// ---- URL state: ?view=…&date=… (design/therapist-calendar/notes.md) ----

function subscribeUrl(notify: () => void): () => void {
  window.addEventListener('popstate', notify);
  window.addEventListener('lfh:url', notify);
  return () => {
    window.removeEventListener('popstate', notify);
    window.removeEventListener('lfh:url', notify);
  };
}

/** The page's query string, kept in step with Back, Forward and setQuery. Null until the page runs in a browser. */
export function useQuery(): URLSearchParams | null {
  const search = useSyncExternalStore(
    subscribeUrl,
    () => window.location.search,
    () => null,
  );
  return search === null ? null : new URLSearchParams(search);
}

export function setQuery(values: Record<string, string | null>, replace = false): void {
  const q = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(values)) {
    if (v === null) q.delete(k);
    else q.set(k, v);
  }
  const text = q.toString();
  const url = `${window.location.pathname}${text ? `?${text}` : ''}`;
  if (replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
  window.dispatchEvent(new Event('lfh:url'));
}

/**
 * A value the address carries once, such as `just=saved` after a family is added: kept in memory and taken out of the
 * address at once, so a reload or a shared link doesn't show it again (design/add-family/spec.md §1).
 */
export function useOnce(name: string): string | null {
  const value = useQuery()?.get(name) ?? null;
  const [kept, setKept] = useState<string | null>(null);
  if (value !== null && value !== kept) setKept(value);
  useEffect(() => {
    if (value !== null) setQuery({ [name]: null }, true);
  }, [name, value]);
  return value ?? kept;
}

// ---- the account's own schedule ----

/** The API's name for the signed-in person's own therapist row. These screens ask for no other (SKILL.md §4.23). */
export const OWN = 'me';

export type OwnScheduleState = 'loading' | 'error' | 'none' | 'ready';

/**
 * Whether the signed-in account is on the calendar. These screens show a therapist's own schedule only: no
 * choice of therapist is built until the multi-therapist feature (SKILL.md §4.23). An account with no therapist
 * row (`none`) gets an empty state.
 */
export function useOwnSchedule(session: SessionInfo | null): { state: OwnScheduleState; reload: () => void } {
  const [state, setState] = useState<OwnScheduleState>('loading');
  const [tick, setTick] = useState(0);
  const query = useQuery();
  useEffect(() => {
    if (!session) return;
    let live = true;
    void api
      .GET('/api/v1/staff/therapists')
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setState(!data ? 'error' : data.therapists.some((t) => t.mine) ? 'ready' : 'none');
      })
      .catch(() => live && setState('error'));
    return () => {
      live = false;
    };
  }, [session, tick]);
  const reload = useCallback(() => {
    setState('loading');
    setTick((t) => t + 1);
  }, []);
  return { state: query === null ? 'loading' : state, reload };
}

/**
 * "Book for a family": where a booking for a family that called or messaged starts, at the top of My calendar and of
 * Clients (ADR 0056 Amendment 2, Decision 16). The caller shows it to coordinators and admins only; the menu has no
 * item for it. The API decides who may book (SKILL.md §4); this is only the way in.
 */
export function BookForFamily() {
  return (
    <span className="book-family">
      <a className="btn btn-tonal" href="/staff/book">
        <Icon name="plus" />
        Book for a family
      </a>
      <Flag kind="clinic" note="wording" />
    </span>
  );
}

/** Shown to a signed-in account that has no therapist row. It offers no way to open someone else's schedule. */
export function NotATherapist({ text }: { text: string }) {
  return (
    <section className="card panel empty-card" aria-labelledby="none-h">
      <h2 id="none-h">This page is for a therapist’s own schedule</h2>
      <p>{text}</p>
    </section>
  );
}

// ---- opening a Zoom link ----

export type OpenResult = 'opened' | 'blocked' | 'refused' | 'error';

/**
 * Opens a Zoom link in a new tab. The tab is opened at once, inside the click, so the browser allows it; the
 * link is asked from the API only then and goes straight into that tab. It is never kept in page state, the
 * URL, storage or a log (SKILL.md §7.8), and the new tab gets no handle on this page. `onTab` gets the empty tab
 * before the API is asked (the parent's "Join on Zoom" writes a waiting line into it).
 */
export async function openLink(
  ask: () => Promise<{ url: string | null; status: number }>,
  onTab?: (tab: Window) => void,
): Promise<OpenResult> {
  const tab = window.open('', '_blank');
  // Some browsers give back a closed window, or this page itself, instead of null.
  if (!tab || tab.closed || tab === window) return 'blocked';
  try {
    tab.opener = null;
    onTab?.(tab);
    const { url, status } = await ask();
    if (leaveIfSignedOut(status)) {
      tab.close();
      return 'error';
    }
    if (!url) {
      tab.close();
      return status === 404 ? 'refused' : 'error';
    }
    tab.location.replace(url);
    return 'opened';
  } catch {
    tab.close();
    return 'error';
  }
}

export const OPEN_MESSAGES: Record<Exclude<OpenResult, 'opened'>, string> = {
  blocked: 'Your browser stopped the new tab. Allow pop-ups for this site, then try again.',
  refused: 'There is no Zoom link to open for this yet.',
  error: 'The link didn’t open. Check your signal or Wi-Fi, then try again.',
};

/** The loading lines shown while a screen waits for the API. */
export function Skeleton({ label }: { label: string }) {
  return (
    <div className="skel-wrap" role="status">
      <span className="sr">{label}</span>
      <span className="skel" aria-hidden="true" />
      <span className="skel" aria-hidden="true" />
      <span className="skel" aria-hidden="true" />
    </div>
  );
}

export function LoadError({ title, text, onRetry }: { title: string; text: string; onRetry: () => void }) {
  return (
    <div className="alert-box" role="alert">
      <Icon name="alert" />
      <div>
        <b>{title}</b>
        {text}
        <p>
          <button className="btn btn-tonal btn-sm" type="button" onClick={onRetry}>
            Try again
          </button>
        </p>
      </div>
    </div>
  );
}
