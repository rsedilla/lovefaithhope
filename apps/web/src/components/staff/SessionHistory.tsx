'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { modeWord, possessive } from '@/lib/booking';
import { type ClientSession, type SessionHistory, nameOf, whenRow } from '@/lib/clients';
import { manilaToday, monthTitle } from '@/lib/schedule';
import { Flag } from '../Flag';
import { AppShell, ShellLoading, isOffice } from '../account/AppShell';
import { FieldError } from '../account/Fields';
import { usePrivatePage } from '../account/PrivateGuard';
import { ClientNotFound, PastActions, SessionState } from './Clients';
import { RecordDialog, type SavedRecord, SavedBox } from './RecordSession';
import { LoadError, Skeleton, leaveIfSignedOut, useQuery } from './ScheduleParts';

// Session history (design/clients-history/spec.md §4; PRD FR-34, FR-35; ADR 0053): sessions to record first, then one
// card per month, newest first; or one client's sessions (?client=). The API shows a therapist only their own sessions
// (SKILL.md §4.2) and leaves cancelled ones out. The client's name never reaches the address or the tab title.

const NOT_LOADED = 'Nothing was changed. Check the connection, then try again.';

export function StaffHistoryPage() {
  const session = usePrivatePage('staff');
  const query = useQuery();
  if (!session) return <ShellLoading />;
  const client = query?.get('client') ?? null;
  return (
    <AppShell kind="staff" active="hist" session={session}>
      {query === null ? <div className="card ch-load"><Skeleton label="Loading sessions." /></div> : <History key={client ?? ''} clientId={client} office={isOffice(session)} />}
    </AppShell>
  );
}

interface Month {
  readonly month: string;
  readonly sessions: readonly ClientSession[];
}
interface Loaded {
  readonly base: SessionHistory;
  readonly months: readonly Month[];
  readonly older: string | null;
}

const ask = (clientId: string | null, month?: string) =>
  api.GET('/api/v1/staff/session-history', { params: { query: { ...(clientId ? { clientId } : {}), ...(month ? { month } : {}) } } });

function History({ clientId, office }: { clientId: string | null; office: boolean }) {
  const [data, setData] = useState<Loaded | 'loading' | 'missing' | 'error'>('loading');
  const [tick, setTick] = useState(0);
  const [more, setMore] = useState<'idle' | 'busy' | 'error'>('idle');
  const [open, setOpen] = useState<ClientSession | null>(null);
  const [saved, setSaved] = useState<SavedRecord | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const focusMonth = useRef<string | null>(null);
  /** The oldest month on screen: a reload after a save brings back as many months as she had opened. */
  const oldest = useRef<string | null>(null);
  const loaded = typeof data === 'object';

  useEffect(() => {
    let live = true;
    async function load(): Promise<Loaded | 'missing' | 'error' | null> {
      const { data: base, response } = await ask(clientId);
      if (leaveIfSignedOut(response.status)) return null;
      if (!base) return response.status === 404 || response.status === 400 ? 'missing' : 'error';
      const months: Month[] = base.month ? [{ month: base.month, sessions: base.sessions }] : [];
      let older = base.olderMonth ?? null;
      while (live && older && oldest.current && older >= oldest.current) {
        const next = await ask(clientId, older);
        if (!next.data) break;
        months.push({ month: older, sessions: next.data.sessions });
        older = next.data.olderMonth ?? null;
      }
      return { base, months, older };
    }
    load()
      .then((next) => {
        if (!live || next === null) return;
        // A reload after a save that fails leaves the page as it was.
        setData((old) => (next === 'error' && typeof old === 'object' ? old : next));
      })
      .catch(() => live && setData((old) => (typeof old === 'object' ? old : 'error')));
    return () => {
      live = false;
    };
  }, [clientId, tick]);
  useEffect(() => {
    if (loaded) title.current?.focus();
  }, [loaded]);
  useEffect(() => {
    if (typeof data === 'object') oldest.current = data.months.at(-1)?.month ?? null;
    if (focusMonth.current) document.getElementById(`ch-m-${focusMonth.current}`)?.focus();
    focusMonth.current = null;
  }, [data]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  async function showOlder(month: string) {
    if (more === 'busy') return;
    setMore('busy');
    try {
      const { data: d, response } = await ask(clientId, month);
      if (leaveIfSignedOut(response.status)) return;
      if (!d) {
        setMore('error');
        return;
      }
      focusMonth.current = month;
      setData((old) =>
        typeof old === 'object' && old.older === month
          ? { ...old, months: [...old.months, { month, sessions: d.sessions }], older: d.olderMonth ?? null }
          : old,
      );
      setMore('idle');
    } catch {
      setMore('error');
    }
  }

  if (data === 'missing') return <ClientNotFound />;
  const base = typeof data === 'object' ? data.base : null;
  const client = base?.client ?? null;
  const today = manilaToday();
  const row = (s: ClientSession) => <Row key={`${s.appointmentId}|${s.clientId}`} s={s} today={today} named={!client} office={office} onOpen={() => setOpen(s)} />;

  return (
    <>
      <div className="phead">
        <div>
          <h1 tabIndex={-1} ref={title}>
            {client ? `${nameOf(client)}: all sessions` : clientId ? 'All sessions' : 'Session history'}
          </h1>
          {client && base ? (
            <>
              <p>{base.pastTotal === 1 ? '1 past session' : `${base.pastTotal} past sessions`}</p>
              <div className="ch-acts">
                <a className="link-btn" href={`/staff/clients/client?id=${client.clientId}`}>
                  {possessive(client.firstName)} page
                </a>
                <a className="link-btn" href="/staff/history">
                  See every client
                </a>
              </div>
            </>
          ) : clientId ? null : (
            <p>Record each session here. Newest first.</p>
          )}
        </div>
      </div>
      {saved ? <SavedBox saved={saved} office={office} onChange={() => setOpen(saved.after)} /> : null}
      {data === 'loading' ? <div className="card ch-load"><Skeleton label="Loading sessions." /></div> : null}
      {data === 'error' ? (
        <LoadError
          title="Session history didn’t load"
          text={NOT_LOADED}
          onRetry={() => {
            setData('loading');
            refresh();
          }}
        />
      ) : null}
      {base && typeof data === 'object' ? (
        base.pastTotal === 0 && base.toRecord.length === 0 ? (
          <section className="card panel empty-card" aria-labelledby="ch-none-h">
            <h2 id="ch-none-h">No past sessions yet</h2>
            <p>After a session ends, it shows here for you to record.</p>
            <p>
              <a className="btn btn-tonal" href="/staff/calendar">
                Open my calendar
              </a>
            </p>
          </section>
        ) : (
          <div className="cl-stack">
            <section className="card cl-card" aria-labelledby="ch-todo-h">
              <h2 id="ch-todo-h">To record</h2>
              {base.toRecord.length === 0 ? <p>Nothing to record. Every past session is done.</p> : <ul className="ch-list ch-hist">{base.toRecord.map(row)}</ul>}
              {base.toRecord.some((s) => s.state === 'waiting_for_payment') ? (
                <p>
                  Nothing is cancelled automatically. <Flag kind="clinic" note="§16.58" />
                </p>
              ) : null}
            </section>
            {data.months.map((m) => (
              <section key={m.month} className="card cl-card" aria-labelledby={`ch-m-${m.month}`}>
                <h2 id={`ch-m-${m.month}`} tabIndex={-1}>
                  {monthTitle(`${m.month}-01`)}
                </h2>
                <ul className="ch-list ch-hist">{m.sessions.map(row)}</ul>
              </section>
            ))}
            {more === 'error' ? <FieldError id="ch-more-err" text={`That month didn’t load. ${NOT_LOADED}`} /> : null}
            {data.older ? (
              <p>
                <button className="btn btn-ghost" type="button" aria-disabled={more === 'busy' || undefined} onClick={() => void showOlder(data.older!)}>
                  Show {monthTitle(`${data.older}-01`)}
                </button>
              </p>
            ) : null}
            <p>Cancelled sessions are not listed.</p>
          </div>
        )
      ) : null}

      {open ? (
        <RecordDialog
          seed={open}
          office={office}
          onClose={(stale) => {
            setOpen(null);
            if (stale) refresh();
          }}
          onSaved={(s) => {
            setOpen(null);
            setSaved(s);
            refresh();
          }}
        />
      ) : null}
    </>
  );
}

function Row({ s, today, named, office, onOpen }: { s: ClientSession; today: string; named: boolean; office: boolean; onOpen: () => void }) {
  return (
    <li>
      <b>{whenRow(s.start, today)}</b>
      <div className="ch-what">
        {named ? <b>{nameOf(s)}</b> : null}
        <span>
          {s.service}, {modeWord(s.mode)}
        </span>
      </div>
      <SessionState s={s} office={office} />
      <div className="ch-acts">
        <PastActions s={s} onOpen={onOpen} />
      </div>
    </li>
  );
}
