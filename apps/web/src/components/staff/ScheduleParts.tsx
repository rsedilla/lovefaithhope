'use client';

import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '@/api/client';
import { type SessionInfo, currentSession, homeFor } from '@/lib/auth';
import type { TherapistChoice } from '@/lib/schedule';
import { Icon } from '../Icon';

// Shared pieces of the staff schedule screens (availability, time off, Zoom links, calendar): the modal dialog,
// the choice of therapist for coordinators and admins, the URL state, and opening a Zoom link. Nothing here is
// stored on the device (SKILL.md §9.9): state lives in memory and, for view/date/therapist ID, in the URL.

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

// ---- URL state: ?view=…&date=…&therapist=… (never a name, design/therapist-calendar/notes.md) ----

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

// ---- whose schedule ----

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TherapistState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'none' }
  | { kind: 'ready'; id: string; choice: TherapistChoice; choices: readonly TherapistChoice[]; mine: boolean };

/**
 * Whose schedule the screen shows. A therapist gets their own (the API lists nothing else, §4.2). A coordinator
 * or admin picks from the clinic's therapists; the pick is kept in the URL as an ID.
 */
export function useTherapist(session: SessionInfo | null): { state: TherapistState; reload: () => void } {
  const [choices, setChoices] = useState<readonly TherapistChoice[] | 'loading' | 'error'>('loading');
  const [tick, setTick] = useState(0);
  const query = useQuery();
  useEffect(() => {
    if (!session) return;
    let live = true;
    void api
      .GET('/api/v1/staff/therapists')
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setChoices(data ? data.therapists : 'error');
      })
      .catch(() => live && setChoices('error'));
    return () => {
      live = false;
    };
  }, [session, tick]);
  const reload = useCallback(() => {
    setChoices('loading');
    setTick((t) => t + 1);
  }, []);
  if (choices === 'loading' || query === null) return { state: { kind: 'loading' }, reload };
  if (choices === 'error') return { state: { kind: 'error' }, reload };
  const wanted = query.get('therapist');
  const choice =
    (wanted && UUID.test(wanted) ? choices.find((c) => c.id === wanted) : undefined) ?? choices.find((c) => c.mine) ?? choices[0];
  if (!choice) return { state: { kind: 'none' }, reload };
  return { state: { kind: 'ready', id: choice.id, choice, choices, mine: choice.mine }, reload };
}

/** Shown only when there is more than one therapist to choose from (coordinators and admins). */
export function TherapistPicker({ state }: { state: Extract<TherapistState, { kind: 'ready' }> }) {
  if (state.choices.length < 2) return null;
  return (
    <div className="field who">
      <label htmlFor="who">Therapist</label>
      <select className="input" id="who" value={state.id} onChange={(e) => setQuery({ therapist: e.target.value })}>
        {state.choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.displayName}
            {c.mine ? ' (you)' : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

// ---- opening a Zoom link ----

export type OpenResult = 'opened' | 'blocked' | 'refused' | 'error';

/**
 * Opens a Zoom link in a new tab. The tab is opened at once, inside the click, so the browser allows it; the
 * link is asked from the API only then and goes straight into that tab. It is never kept in page state, the
 * URL, storage or a log (SKILL.md §7.8), and the new tab gets no handle on this page.
 */
export async function openLink(ask: () => Promise<{ url: string | null; status: number }>): Promise<OpenResult> {
  const tab = window.open('', '_blank');
  if (!tab) return 'blocked';
  try {
    tab.opener = null;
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
