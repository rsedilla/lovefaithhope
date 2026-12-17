'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { CLINIC } from '@/content/clinic';
import {
  ANSWER_LIMIT_MS,
  JOIN_LABEL,
  type JoinPage,
  type JoinSession,
  NO_TAP,
  type ReadAgain,
  SAY,
  STILL_HERE_MS,
  type Tap,
  type TapPhase,
  type ZoneView,
  afterRefusal,
  answerOf,
  childOf,
  fingerprint,
  isWaiting,
  joinOpen,
  joinState,
  nextChange,
} from '@/lib/join';
import { Flag, type FlagKind } from '../Flag';
import { Icon } from '../Icon';
import { MessengerLink } from '../Messenger';
import { leaveIfSignedOut, openLink } from '../staff/ScheduleParts';
import { ContactButtons, Notice } from './parts';

// "Join on Zoom" on the portal's first page and the appointment page (design/join-session/spec.md; ADR 0050;
// PRD FR-32). Both pages use these same pieces: the clock, the taps and the Join zone. Which state shows is decided
// in lib/join.ts; whether the parent gets the link is the API's decision on every tap (SKILL.md §7.4).
// The link goes from the API's answer straight into the tab. It is never in page state, the page, an address of
// ours, storage or a log (§7.8, §9.9).

// ---- time ----

/** At least this often the page looks at the clock, also when no change is due (a phone's timers can drift). */
const CLOCK_MS = 30_000;

/**
 * The phone's clock for the Join zones (spec §6): it moves at every change that is due and at least twice a minute.
 * Coming back into view corrects it at once, then `onBack` reads the page's data again quietly.
 */
export function useJoinClock(sessions: readonly JoinSession[], onBack: () => void): number {
  const [clock, setClock] = useState(() => ({ now: Date.now() }));
  const due = nextChange(sessions, clock.now);
  useEffect(() => {
    const timer = window.setTimeout(() => setClock({ now: Date.now() }), Math.min(CLOCK_MS, Math.max(10, due - Date.now())));
    return () => window.clearTimeout(timer);
  }, [clock, due]);
  useEffect(() => {
    const seen = () => {
      if (document.visibilityState !== 'visible') return;
      setClock({ now: Date.now() });
      onBack();
    };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [onBack]);
  return clock.now;
}

// ---- taps ----

const OPENING = 'Opening Zoom…';

/** The page shown in the new tab while the API answers (JZ-30). Nothing to download; styles set from here, as the site's policy allows. */
function writeWaitingPage(tab: Window): void {
  try {
    const d = tab.document;
    const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    d.title = OPENING;
    d.documentElement.lang = 'en';
    const viewport = d.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1';
    d.head.append(viewport);
    Object.assign(d.body.style, {
      margin: '0',
      padding: '24px',
      background: colour('--color-cream'),
      color: colour('--color-navy'),
      font: '18px/1.5 system-ui, sans-serif',
    });
    const first = d.createElement('p');
    first.textContent = OPENING;
    Object.assign(first.style, { margin: '0 0 8px', fontWeight: '700' });
    const second = d.createElement('p');
    second.textContent = 'Please wait a moment. If nothing happens, close this tab and go back to the clinic’s page.';
    second.style.margin = '0';
    d.body.append(first, second);
  } catch {
    // Words only: a browser that gives no access to the empty tab still opens Zoom in it.
  }
}

async function askForLink(appointmentId: string, signal: AbortSignal): Promise<{ url: string | null; status: number }> {
  const { data, response } = await api.POST('/api/v1/portal/appointments/{appointmentId}/zoom-link/open', {
    params: { path: { appointmentId } },
    body: {},
    signal,
  });
  return { url: data?.url ?? null, status: response.status };
}

/** The promise, or null when it takes longer than the limit. */
function within<T>(work: Promise<T>, limitMs: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => resolve(null), limitMs);
    work.then(resolve, reject).finally(() => window.clearTimeout(timer));
  });
}

export interface JoinTaps {
  readonly tapOf: (id: string) => Tap;
  readonly tap: (s: JoinSession) => void;
  /** The polite live region's words, set without a render. */
  readonly say: (text: string) => void;
}

/**
 * The taps on this page's Join buttons (spec §5). Each session has its own state. `readAgain` reads the session
 * (or the list) again after a refusal and puts what it read on the page; `waiting` gets the sessions whose tap has
 * no answer yet, and `onIdle` runs when the last of them has its answer.
 */
export function useJoinTaps(opts: {
  page: JoinPage;
  waiting: React.RefObject<Set<string>>;
  /** The element of `JoinLive`. */
  live: React.RefObject<HTMLParagraphElement | null>;
  readAgain: (id: string) => Promise<ReadAgain>;
  onTap?: () => void;
  onGone?: (id: string) => void;
  onIdle: () => void;
}): JoinTaps {
  const { waiting, live } = opts;
  const [taps, setTaps] = useState<Readonly<Record<string, Tap>>>({});
  const turn = useRef(0);

  const say = useCallback((text: string) => {
    live.current?.replaceChildren(text);
  }, [live]);

  // "Open Zoom here" on a phone that opens the app over our page: coming back to it means Zoom was opened (spec §5).
  useEffect(() => {
    const seen = () => {
      if (document.visibilityState !== 'visible') return;
      setTaps((all) => Object.fromEntries(Object.entries(all).map(([id, t]) => [id, t.phase === 'leaving' ? { ...t, phase: 'opened' as const } : t])));
    };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);

  function put(id: string, about: string, phase: TapPhase, here: boolean): void {
    turn.current += 1;
    const n = turn.current;
    setTaps((all) => ({ ...all, [id]: { phase, here, about, at: Date.now(), n } }));
  }

  async function run(s: JoinSession): Promise<void> {
    const { id } = s;
    const about = fingerprint(s);
    let here = (taps[id] ?? NO_TAP).here;
    let status: number | null = null;
    let closed = false;
    const limit = new AbortController();
    let stop = window.setTimeout(() => limit.abort(), ANSWER_LIMIT_MS);
    const ask = async () => {
      const answer = await askForLink(id, limit.signal);
      status = answer.status;
      return answer;
    };
    const opening = () => {
      put(id, about, 'opening', here);
      say(SAY.opening);
    };

    let outcome: ReturnType<typeof answerOf>;
    if (here) {
      opening();
      try {
        const answer = await ask();
        outcome = answerOf(answer.status, !!answer.url);
        if (outcome === 'signed_out') leaveIfSignedOut(answer.status);
        if (outcome === 'link' && answer.url) window.location.assign(answer.url);
      } catch {
        outcome = 'failed';
      }
    } else {
      let tab: Window | null = null;
      let watch = 0;
      const result = await openLink(ask, (opened) => {
        tab = opened;
        writeWaitingPage(opened);
        opening();
        // The parent may close the tab while it waits: then nothing was asked for any more.
        watch = window.setInterval(() => {
          if (!opened.closed) return;
          closed = true;
          limit.abort();
        }, 400);
      });
      window.clearInterval(watch);
      if (result === 'blocked') {
        window.clearTimeout(stop);
        here = true;
        put(id, about, 'blocked', here);
        say('');
        return;
      }
      closed ||= result === 'opened' && (tab as Window | null)?.closed === true;
      outcome = result === 'opened' ? 'link' : answerOf(status, false);
    }
    window.clearTimeout(stop);

    if (closed) {
      put(id, about, 'idle', here);
      say('');
      return;
    }
    if (outcome === 'signed_out') return; // the page is on its way to sign-in
    if (outcome === 'link') {
      if (here) {
        put(id, about, 'leaving', here);
        const mine = turn.current;
        stop = window.setTimeout(() => {
          setTaps((all) => (all[id]?.n === mine && all[id].phase === 'leaving' ? { ...all, [id]: { ...all[id], phase: 'opened' } } : all));
          if (turn.current === mine) say(SAY.opened);
        }, STILL_HERE_MS);
      } else {
        put(id, about, 'opened', here);
        say(SAY.opened);
      }
      return;
    }
    if (outcome === 'failed') {
      put(id, about, 'failed', here);
      say('');
      return;
    }
    // Refused: the waiting state stays while the session is read again, then the page says what is true now.
    const again = (await within(opts.readAgain(id), ANSWER_LIMIT_MS).catch(() => null)) ?? { kind: 'unread' as const };
    const next = afterRefusal(about, again, Date.now(), opts.page);
    say('');
    if (next === 'gone') opts.onGone?.(id);
    if (next === 'gone' || next === 'missing') put(id, about, 'idle', here);
    else put(id, next === 'changed' && again.kind === 'read' && again.session ? fingerprint(again.session) : about, next, here);
  }

  const tap = (s: JoinSession) => {
    if (waiting.current.has(s.id) || isWaiting(taps[s.id] ?? NO_TAP)) return;
    waiting.current.add(s.id);
    opts.onTap?.();
    void run(s).finally(() => {
      waiting.current.delete(s.id);
      if (waiting.current.size === 0) opts.onIdle();
    });
  };

  return { tapOf: (id) => taps[id] ?? NO_TAP, tap, say };
}

// ---- what is said (spec §8) ----

/**
 * Says once for each session that it can be joined (JZ-40) and that it has ended (JZ-43): not for what was already
 * so when the page opened, and not while the page is out of view (then on coming back). `sessions` is null until loaded.
 */
export function useJoinSpeech(
  sessions: readonly (JoinSession & { readonly firstName: string | null })[] | null,
  now: number,
  page: JoinPage,
  taps: Pick<JoinTaps, 'tapOf' | 'say'>,
): void {
  const heard = useRef<{ open: Set<string>; ended: Set<string>; seen: Set<string> } | null>(null);
  useEffect(() => {
    if (!sessions) return;
    const ended = (s: JoinSession) => joinState(s, now, { page }) === 'ended';
    if (!heard.current) {
      heard.current = {
        open: new Set(sessions.filter((s) => joinOpen(s, now)).map((s) => s.id)),
        ended: new Set(sessions.filter(ended).map((s) => s.id)),
        seen: new Set(sessions.map((s) => s.id)),
      };
      return;
    }
    if (document.visibilityState !== 'visible') return;
    const h = heard.current;
    const lines: string[] = [];
    for (const s of sessions) {
      const tap = taps.tapOf(s.id);
      if (isWaiting(tap)) continue; // its zone has not changed yet
      if (ended(s) && !h.ended.has(s.id)) {
        h.ended.add(s.id);
        // A refused tap moves focus to the line itself, so it is not said twice.
        if (h.seen.has(s.id) && tap.phase !== 'ended') lines.push(SAY.ended(childOf(s.firstName)));
      }
      if (joinOpen(s, now) && !h.open.has(s.id)) {
        h.open.add(s.id);
        lines.push(SAY.open(childOf(s.firstName)));
      }
      h.seen.add(s.id);
    }
    if (lines.length > 0) taps.say(lines.join(' '));
  });
}

/** The polite live region, on the page from the start and empty until there is something to say. */
export function JoinLive({ line }: { line: React.RefObject<HTMLParagraphElement | null> }) {
  return <p className="sr" role="status" aria-live="polite" ref={line} data-join-live />;
}

// ---- focus (spec §8 "The part with focus goes away") ----

/**
 * When the element that had focus is taken off the page by something other than the parent's own press, focus goes to
 * `heading` instead of nowhere. `lost` names the session card it was in. Runs after the messages took their focus.
 */
export function useFocusRescue(heading: (lost: string | null) => HTMLElement | null, applies: (el: Element) => boolean): void {
  const last = useRef<{ el: Element; session: string | null; applies: boolean } | null>(null);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      last.current = el ? { el, session: el.closest<HTMLElement>('[data-session]')?.dataset.session ?? null, applies: applies(el) } : null;
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [applies]);
  useEffect(() => {
    const was = last.current;
    if (!was || was.el.isConnected) return;
    last.current = null;
    if (was.applies && (!document.activeElement || document.activeElement === document.body)) heading(was.session)?.focus();
  });
}

// ---- the zone ----

const C: FlagKind = 'clinic';

function Tags({ kinds, note }: { kinds: readonly FlagKind[]; note: string }) {
  return (
    <>
      {kinds.map((k) => (
        <span key={k}>
          {' '}
          <Flag kind={k} note={k === 'slp' ? '§16.83' : note} />
        </span>
      ))}
    </>
  );
}

const LINE_TAGS: Record<string, { kinds: readonly FlagKind[]; note: string }> = {
  'JZ-01': { kinds: [C], note: 'JZ-01, JZ-40' },
  'JZ-02': { kinds: [C], note: 'JZ-02' },
  'JZ-03': { kinds: [C], note: 'JZ-03' },
  'JZ-04': { kinds: [C, 'slp'], note: 'JZ-04, JZ-21, JZ-40, JZ-43' },
  'JZ-05': { kinds: [C, 'slp'], note: 'JZ-05, JZ-21, JZ-40, JZ-43' },
  'JZ-06': { kinds: [C, 'slp'], note: 'JZ-06, JZ-21, JZ-40, JZ-43' },
  'JZ-07': { kinds: [C], note: 'JZ-07, JZ-23, JZ-30, JZ-41' },
  'JZ-14': { kinds: [C], note: 'JZ-14, JZ-43' },
};

/**
 * One session's Join zone: message, then button, then line. `primary` = this card may have the page's one solid
 * button (spec §7); `nameShown` = two or more Join buttons are on the page, so each shows its child's name.
 */
export function JoinZone({
  session,
  firstName,
  view,
  tap,
  onTap,
  describedBy,
  primary,
  nameShown,
}: {
  session: JoinSession;
  firstName: string | null;
  view: ZoneView;
  tap: Tap;
  onTap: () => void;
  describedBy: string;
  primary: boolean;
  nameShown: boolean;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const opening = view.button === 'opening';
  const ended = view.state === 'ended' && tap.phase === 'ended';

  // "Try again" is gone once the tap waits: focus goes on to the button that shows "Opening Zoom…".
  useEffect(() => {
    if (opening && (!document.activeElement || document.activeElement === document.body)) button.current?.focus();
  }, [opening]);
  useEffect(() => {
    if (ended) line.current?.focus();
  }, [ended]);

  const label = tap.here ? JOIN_LABEL.here : JOIN_LABEL.tab;
  return (
    <div className="jz">
      {view.message ? <Message key={`${view.message}-${tap.n}`} kind={view.message} label={label} n={tap.n} primary={primary} onTap={onTap} /> : null}
      {view.button ? (
        <button
          key="button"
          ref={button}
          className={`btn btn-block ${primary && !opening ? 'btn-primary' : 'btn-ghost'}`}
          type="button"
          onClick={onTap}
          aria-disabled={opening || undefined}
          aria-describedby={describedBy}
        >
          {opening ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Opening Zoom…
            </>
          ) : (
            <>
              <Icon name="video" />
              <span>
                {label}
                <span className={nameShown ? undefined : 'sr'}> for {childOf(firstName)}</span>
              </span>
            </>
          )}
        </button>
      ) : null}
      {view.line ? (
        <p key="line" className={view.button ? undefined : 'pb-note'} ref={line} tabIndex={ended ? -1 : undefined} data-line={session.id}>
          {view.button ? null : <Icon name="clock" />}
          <span>
            {view.line.strong ? (
              <>
                <b>{view.line.strong}</b>{' '}
              </>
            ) : null}
            {view.line.id === 'JZ-14' ? (
              <>
                Couldn’t get in? <MessengerLink className="pb-inline">Message us</MessengerLink> and we’ll help.
              </>
            ) : (
              view.line.text
            )}
            <Tags {...(LINE_TAGS[view.line.id] ?? { kinds: [C], note: view.line.id })} />
          </span>
        </p>
      ) : null}
    </div>
  );
}

function Message({ kind, label, n, primary, onTap }: { kind: NonNullable<ZoneView['message']>; label: string; n: number; primary: boolean; onTap: () => void }) {
  switch (kind) {
    case 'opened':
      return (
        <Notice kind="info" icon="video" title={SAY.opened}>
          <p>
            Please wait there. The therapist lets you in from Zoom’s waiting room. Not open? Tap {label} again.
            <Tags kinds={[C, 'slp']} note="JZ-08, JZ-42" />
          </p>
        </Notice>
      );
    case 'blocked':
      return (
        <Notice kind="alert" title="Zoom didn’t open" focusKey={n}>
          <p>
            Your browser stopped it from opening. Tap the button to open Zoom on this page.
            <Tags kinds={[C]} note="JZ-09" />
          </p>
        </Notice>
      );
    case 'refused':
      return (
        <Notice kind="alert" title="We couldn’t open Zoom for this session" focusKey={n}>
          <p>
            Please check the date and time above. If it’s time for your session, message or call the clinic and we’ll help.{' '}
            <span lang="fil">Paki-message o tawagan po kami.</span>
            <Tags kinds={[C]} note="JZ-10, JZ-24" />
          </p>
          <ContactButtons messengerPrimary={primary} />
          <p className="pb-actions">
            <button className="btn btn-ghost" type="button" onClick={onTap}>
              Try again
            </button>
          </p>
        </Notice>
      );
    case 'failed':
      return (
        <Notice kind="alert" icon="wifioff" title="We couldn’t open Zoom" focusKey={n}>
          <p>
            The connection dropped or something went wrong on our side. Check your signal or Wi-Fi, then tap {label} again. Our latest email about this
            session may also have the Zoom link.
            <Tags kinds={[C]} note="JZ-11" />
          </p>
        </Notice>
      );
    case 'changed':
      return (
        <Notice kind="alert" title="This session has changed" focusKey={n}>
          <p>
            Please check the date, time and status above. Questions? <MessengerLink className="pb-inline">Message us</MessengerLink> or{' '}
            <a className="pb-inline" href={CLINIC.phoneTel}>
              call the clinic
            </a>
            .
            <Tags kinds={[C]} note="JZ-12" />
          </p>
        </Notice>
      );
  }
}

/** JZ-13, above the first page's list: a refused tap, and the session is not in the list any more. */
export function SessionGone({ n }: { n: number }) {
  return (
    <Notice kind="alert" title="This session is no longer in your appointments" focusKey={n}>
      <p>
        It may have ended or been cancelled. Questions? Message us or call the clinic.
        <Tags kinds={[C]} note="JZ-13" />
      </p>
      <ContactButtons />
    </Notice>
  );
}
