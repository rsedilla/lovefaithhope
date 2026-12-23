'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { CLINIC } from '@/content/clinic';
import { type Slot, byDay, nextWindow } from '@/lib/parent-booking';
import { addDays, clockOf, manilaToday, shortDay, time12 } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon, type IconName } from '../Icon';
import { MessengerLink } from '../Messenger';
import { leaveIfSignedOut } from '../staff/ScheduleParts';

// Shared parts of the parent booking screens S1-S6 (design/parent-booking/spec.md §2, §4, §5). Nothing here is
// stored on the device (SKILL.md §1.6, §9.9): answers live in memory only.

/** The tab title. Never a name: browsers keep titles in history (SKILL.md §1.6). */
export function useTitle(text: string) {
  useEffect(() => {
    document.title = `${text} | Love Faith Hope`;
  }, [text]);
}

/** Offline: the line above the primary button, and the button waits (spec §4 "Offline"). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** A message that takes focus when it appears (spec §4 "Announced / focus"): an alert, or a success status. */
export function Notice({
  kind,
  icon,
  title,
  children,
  focusKey,
  takeFocus = false,
}: {
  kind: 'alert' | 'ok' | 'warn' | 'info';
  icon?: IconName;
  title: string;
  children?: ReactNode;
  /** Changes when the same box should take focus again. */
  focusKey?: string | number;
  /** An info or warning box that is the page's answer takes focus too, and is announced. */
  takeFocus?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const focus = takeFocus || kind === 'alert' || kind === 'ok';
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [title, focusKey, focus]);
  const cls = kind === 'ok' ? 'alert-box ok bk-banner' : kind === 'alert' ? 'alert-box bk-banner' : kind === 'warn' ? 'warn-box pb-box' : 'info-box pb-box';
  return (
    <div className={cls} role={kind === 'alert' ? 'alert' : kind === 'ok' || takeFocus ? 'status' : undefined} tabIndex={focus ? -1 : undefined} ref={ref}>
      <Icon name={icon ?? (kind === 'ok' ? 'check' : kind === 'info' ? 'info' : 'alert')} />
      <div>
        <b>{title}</b>
        {children}
      </div>
    </div>
  );
}

/** PB-09: added to the box after two failures on S2, S5 and S6. */
export function StillNotWorking() {
  return (
    <p>
      Still not working? Check your appointments before you change anything, or message us or call the clinic. <Flag kind="clinic" note="wording" />
    </p>
  );
}

/** Messenger and Call as buttons (spec §4 "No free times", S4 "Too close"). */
export function ContactButtons({ messengerPrimary = false }: { messengerPrimary?: boolean }) {
  return (
    <p className="pb-actions">
      <MessengerLink className={`btn ${messengerPrimary ? 'btn-primary' : 'btn-ghost'}`}>
        <Icon name="chat" />
        Message us on Messenger
      </MessengerLink>
      <a className="btn btn-ghost" href={CLINIC.phoneTel}>
        <Icon name="phone" />
        Call the clinic
      </a>
      <Flag kind="clinic" note="clinic phone and Messenger link" />
    </p>
  );
}

/** The help line at the foot of every screen (spec §2). */
export function HelpLine({ text = 'Need help booking?' }: { text?: string }) {
  return (
    <p className="pb-help">
      {text}{' '}
      <MessengerLink className="pb-inline">Message us on Messenger</MessengerLink> or{' '}
      <a className="pb-inline" href={CLINIC.phoneTel}>
        call the clinic
      </a>
      . <Flag kind="clinic" note="help line wording, phone and Messenger link" />
    </p>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="link-btn bk-back" href={href}>
      <Icon name="chevl" />
      {children}
    </a>
  );
}

/**
 * The progress track: an ordered list with hidden words for each step's state (spec §5). `waiting` is a current
 * step where the parent has nothing to do: the clinic does it (PB-63).
 */
export function Track({ steps }: { steps: readonly { label: string; state: 'done' | 'now' | 'waiting' | 'later' }[] }) {
  const hidden = { done: ' (done)', now: ' (to do now)', waiting: ' (waiting)', later: ' (not yet)' } as const;
  const isNow = (s: { state: string }) => s.state === 'now' || s.state === 'waiting';
  return (
    <ol className="pb-track">
      {steps.map((s) => (
        <li key={s.label} className={`pb-step ${isNow(s) ? 'now' : s.state}`} aria-current={isNow(s) ? 'step' : undefined}>
          <span className="pb-dot" aria-hidden="true">
            {s.state === 'done' ? <Icon name="tick" /> : null}
          </span>
          {s.label}
          <span className="sr">{hidden[s.state]}</span>
        </li>
      ))}
    </ol>
  );
}

// ---- free times (S1 and S5): "Next free times" a week at a time, one radio group across all days ----

export type Loader = (from: string, to: string) => Promise<{ status: number; slots: Slot[] | null }>;

interface Loaded {
  readonly key: string;
  readonly days: { day: string; slots: Slot[] }[];
  readonly next: string | null;
  readonly failed: boolean;
}

function nextDay(ymd: string): string {
  return addDays(ymd, 1);
}

/** Asks a week at a time from `from` until `wantDays` new days with times are found or the window ends (D1). */
async function walk(load: Loader, from: string, last: string, have: { day: string; slots: Slot[] }[], wantDays: number): Promise<Omit<Loaded, 'key'> & { signedOut: boolean }> {
  let days = have;
  let cursor: string | null = from;
  for (let i = 0; i < 8 && cursor; i += 1) {
    const span = nextWindow(cursor, last);
    if (!span) {
      cursor = null;
      break;
    }
    const r = await load(span.from, span.to).catch(() => ({ status: 0, slots: null }));
    if (leaveIfSignedOut(r.status)) return { days, next: null, failed: false, signedOut: true };
    if (!r.slots) return { days, next: cursor, failed: true, signedOut: false };
    days = [...days, ...byDay(r.slots)];
    const after = nextDay(span.to);
    cursor = after > last ? null : after;
    if (days.length - have.length >= wantDays) break;
  }
  return { days, next: cursor, failed: false, signedOut: false };
}

/**
 * The free times, a week of days at a time (D1): the first load fills up to three days with times, asking on
 * while a week has none; "Show later days" adds the next days. Days with no time are not listed. The window's
 * end comes from the API (`lastDay`); nothing about the window is typed here (§5.11).
 */
/** What the free-times block shows: still loading, the load failed, no free time, or times to choose from. */
export type TimesShown = 'loading' | 'failed' | 'empty' | 'times';

export function FreeTimes({
  id,
  load,
  lastDay,
  chosen,
  onChoose,
  reloadKey,
  error,
  windowText,
  samples,
  onState,
}: {
  id: string;
  load: Loader;
  /** The last day the window allows (today + the API's booking window). */
  lastDay: string;
  chosen: string | null;
  onChoose: (slot: Slot) => void;
  /** A new value asks for the list again (a changed answer, "Just taken", Try again). */
  reloadKey: string;
  error: string | null;
  /** "the next 28 days": the window in words, for the no-times box. */
  windowText: string;
  samples: boolean;
  /** Tells the page what shows for `reloadKey`, so it offers "Continue" only when a time can be chosen (leftovers.md item 3). */
  onState?: (reloadKey: string, shown: TimesShown) => void;
}) {
  const [state, setState] = useState<Loaded | null>(null);
  const [busyMore, setBusyMore] = useState(false);
  const [tries, setTries] = useState(0);
  const [moreLive, setMoreLive] = useState<{ key: string; text: string } | null>(null);
  const firstNew = useRef<HTMLHeadingElement>(null);
  const [focusDay, setFocusDay] = useState<string | null>(null);
  const key = `${reloadKey}|${tries}`;

  useEffect(() => {
    let on = true;
    void walk(load, manilaToday(), lastDay, [], 3).then((out) => {
      if (!on || out.signedOut) return;
      setState({ key, days: out.days, next: out.next, failed: out.failed });
    });
    return () => {
      on = false;
    };
    // The loader and the last day belong to the key: a changed answer changes `reloadKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (focusDay) firstNew.current?.focus();
  }, [focusDay]);

  async function showMore() {
    if (!state?.next || busyMore) return;
    const before = state.days.length;
    setBusyMore(true);
    setMoreLive({ key, text: 'Finding free times…' });
    const out = await walk(load, state.next, lastDay, state.days, 3);
    setBusyMore(false);
    if (out.signedOut) return;
    setState({ key, days: out.days, next: out.next, failed: out.failed });
    const added = out.days[before]?.day ?? null;
    setMoreLive({ key, text: added ? 'More days added.' : out.failed ? '' : 'These are all the free times for now.' });
    setFocusDay(added);
  }

  const current = state?.key === key ? state : null;
  const shown: TimesShown = !current ? 'loading' : current.days.length > 0 ? 'times' : current.failed ? 'failed' : 'empty';
  const tell = useRef(onState);
  useEffect(() => {
    tell.current = onState;
  });
  useEffect(() => {
    tell.current?.(reloadKey, shown);
  }, [reloadKey, shown]);
  const live = !current ? 'Finding free times…' : moreLive?.key === key ? moreLive.text : current.failed ? '' : 'Free times loaded.';
  const none = current && !current.failed && current.days.length === 0;
  const described = error ? `${id}-err` : undefined;

  return (
    <div className="pb-times" id={id}>
      <p className="sr" role="status" aria-live="polite">
        {live}
      </p>
      {!current ? (
        <div className="skel-wrap pb-skel">
          <p className="hint">Finding free times…</p>
          <span className="skel" aria-hidden="true" />
          <span className="skel" aria-hidden="true" />
          <span className="skel" aria-hidden="true" />
        </div>
      ) : null}
      {current?.failed && current.days.length === 0 ? (
        <Notice kind="alert" title="We couldn’t load the free times" focusKey={key}>
          <p>Check your signal or Wi-Fi, then try again. Your answers so far are kept.</p>
          <p>
            <button className="btn btn-primary" type="button" onClick={() => setTries((n) => n + 1)}>
              Try again
            </button>
          </p>
        </Notice>
      ) : null}
      {none ? (
        <div className="info-box pb-box">
          <Icon name="cal" />
          <div>
            <b>No free times in {windowText}</b>
            <p>
              We don’t have a free time to show you right now. Message us and we’ll help you find one. <span lang="fil">Puwede rin pong tumawag.</span>{' '}
              <Flag kind="clinic" note="wording, window value and Taglish line" />
            </p>
            <ContactButtons />
          </div>
        </div>
      ) : null}
      {current && current.days.length > 0 ? (
        <fieldset className="field pb-slots-group" aria-describedby={described}>
          <legend>Next free times</legend>
          {samples ? (
            <p className="hint">
              <Flag kind="slp" note="session length, start times and buffers (ADR 0032, §16.30)" />
            </p>
          ) : null}
          {error ? (
            <p className="err" id={`${id}-err`}>
              <Icon name="alert" />
              <span>{error}</span>
            </p>
          ) : null}
          {current.days.map((d) => (
            <div className="pb-day" key={d.day}>
              <h3 tabIndex={-1} ref={d.day === focusDay ? firstNew : undefined}>
                {shortDay(d.day)}
              </h3>
              <div className="pb-slots">
                {d.slots.map((s) => {
                  const sid = `${id}-${s.start.replace(/[^0-9]/g, '').slice(0, 12)}`;
                  return (
                    <div className="pb-slot" key={s.start}>
                      <input type="radio" name={`${id}-slot`} id={sid} checked={chosen === s.start} onChange={() => onChoose(s)} />
                      <label htmlFor={sid}>
                        {chosen === s.start ? <Icon name="tick" /> : null}
                        <span className="sr">{shortDay(d.day)}, </span>
                        {time12(clockOf(s.start))}
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {current.next ? (
            <p>
              <button className="btn btn-ghost" type="button" onClick={() => void showMore()} aria-disabled={busyMore || undefined}>
                {busyMore ? 'Finding free times…' : 'Show later days'}
              </button>
            </p>
          ) : (
            <p className="hint">These are all the free times for now.</p>
          )}
          {current.failed ? (
            <Notice kind="alert" title="We couldn’t load more free times" focusKey={`${key}-more`}>
              <p>
                Check your signal or Wi-Fi, then press Show later days again. <Flag kind="clinic" note="error wording" />
              </p>
            </Notice>
          ) : null}
        </fieldset>
      ) : null}
    </div>
  );
}
