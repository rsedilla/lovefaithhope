'use client';

import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import { groupCode, listWords, modeWord, possessive, spellCode } from '@/lib/booking';
import { dayMonthYear, relationshipLabel, under18 } from '@/lib/children';
import {
  type ClientCard,
  type ClientProfile,
  type ClientSession,
  type FamilyContact,
  type FamilyMember,
  aacCardLine,
  cardLine,
  isRecorded,
  looksLikeEmail,
  beforeAssessmentLine,
  nameOf,
  numberText,
  peopleLines,
  whenRow,
  whenYear,
  unpaidLine,
} from '@/lib/clients';
import { type Just, emailFirst, everydayPhone, justOf, noEmailNoCode, outsideAgeText, stillWaitingText } from '@/lib/families';
import { changedByParent, endedLine, firstWord as firstOfName, lastLinkLine } from '@/lib/account-details';
import { attemptKeys } from '@/lib/parent-booking';
import { dateOf, manilaToday, whenText } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { type ChipKind, StatusChip } from '../StatusChip';
import { AppShell, ShellLoading, isOffice } from '../account/AppShell';
import { FieldError } from '../account/Fields';
import { usePrivatePage } from '../account/PrivateGuard';
import { SendButton } from '../portal/ChildForm';
import { BackLink, useOnline } from '../portal/parts';
import { AacStatusChip } from './Aac';
import { Banner } from './Booking';
import { ClientDialog, ContactDialog, type CorrectedClient } from './CorrectDetails';
import { DialogBox, OfflineBox, RecordDialog, type SavedRecord, SavedBox } from './RecordSession';
import { BookForFamily, Dialog, LoadError, Skeleton, leaveIfSignedOut, setQuery, useOnce, useQuery } from './ScheduleParts';

// Clients and one client (design/clients-history/spec.md §2, §3, §7; PRD FR-30b, FR-35; ADR 0053, ADR 0025). Any staff
// account may open them; the API shows a therapist only their own clients and sessions (SKILL.md §4.2) and keeps the
// family's contact details and the choice of services for the office. The search words stay in memory and in a request
// body: never in the address, storage or a log. No notes, diagnosis or concern is shown or asked (§10.10).

const LIST = '/staff/clients';
const ADD = `${LIST}/new`;
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const NOT_LOADED = 'Nothing was changed. Check the connection, then try again.';
const SAVING = { label: 'Saving…', spoken: 'Saving.' };
const UNSURE = { title: 'We couldn’t tell if it was saved', text: 'Check the connection, then try again. It won’t be saved twice.' };

/** The chip of a session that isn't simply confirmed, or null. */
export function sessionChip(state: ClientSession['state']): ChipKind | null {
  switch (state) {
    case 'waiting_for_payment':
      return 'payment';
    case 'waiting_for_clinic':
      return 'clinic';
    case 'attended':
      return 'attended';
    case 'no_show':
      return 'noshow';
    default:
      return null;
  }
}

/** "Not in your files", the same for a wrong link, an old one and someone else's client (CH-09, SKILL.md §4.4). */
export function ClientNotFound() {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <>
      <div className="phead">
        <h1 tabIndex={-1} ref={title}>
          Client not found
        </h1>
      </div>
      <section className="card panel empty-card" aria-labelledby="ch-none-h">
        <h2 id="ch-none-h">That record isn’t in your files</h2>
        <p>The link may be old. Look for the client by name.</p>
        <p>
          <a className="btn btn-tonal" href={LIST}>
            All clients
          </a>
        </p>
      </section>
    </>
  );
}

/** Add, or review, the payment screenshot of a seat that waits for one (CH-13, CH-32). Office only: the API sends no seat otherwise. */
function PaymentLink({ s }: { s: ClientSession }) {
  if (!s.seatId) return null;
  const what = (
    <span className="sr">
      {' '}
      for {s.firstName}, {whenYear(s.start)}
    </span>
  );
  return s.proofWaiting ? (
    <a className="link-btn" href="/staff/payments?tab=review">
      Review the payment{what}
    </a>
  ) : (
    <a className="link-btn" href={`/staff/payments/add?seat=${s.seatId}`}>
      Add payment screenshot{what}
    </a>
  );
}

// ---- the list ----

const PAUSE_MS = 350;

export function StaffClientsPage() {
  const session = usePrivatePage('staff');
  if (!session) return <ShellLoading />;
  return (
    <AppShell kind="staff" active="clients" session={session}>
      <ClientList office={isOffice(session)} />
    </AppShell>
  );
}

interface Found {
  readonly key: string;
  readonly words: string;
  readonly total: number;
  readonly clients: readonly ClientCard[];
}

function ClientList({ office }: { office: boolean }) {
  const query = useQuery();
  const list = query?.get('list') === 'inactive' ? 'inactive' : 'active';
  const [text, setText] = useState('');
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [more, setMore] = useState<'idle' | 'busy' | 'error'>('idle');
  const focusCard = useRef<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const key = `${list}|${words}|${tick}`;
  const ready = query !== null;

  useEffect(() => title.current?.focus(), []);
  useEffect(() => {
    const timer = window.setTimeout(() => setWords(text.trim()), PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    void api
      .POST('/api/v1/staff/clients/search', { body: { list, q: words, skip: 0 } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        if (data) {
          setFound({ key, words, ...data });
          setFailed(null);
          setMore('idle');
        } else setFailed(key);
      })
      .catch(() => live && setFailed(key));
    return () => {
      live = false;
    };
  }, [ready, list, words, key]);
  useEffect(() => {
    if (focusCard.current) document.getElementById(focusCard.current)?.focus();
    focusCard.current = null;
  }, [found]);

  async function showMore() {
    if (!found || more === 'busy') return;
    setMore('busy');
    try {
      const { data, response } = await api.POST('/api/v1/staff/clients/search', { body: { list, q: found.words, skip: found.clients.length } });
      if (leaveIfSignedOut(response.status)) return;
      if (!data) {
        setMore('error');
        return;
      }
      const fresh = data.clients.filter((c) => !found.clients.some((x) => x.clientId === c.clientId));
      if (fresh[0]) focusCard.current = `ch-open-${fresh[0].clientId}`;
      // Only while the same search still shows: otherwise a new one already replaced these cards.
      setFound((f) => (f?.key === found.key ? { ...f, total: fresh.length ? data.total : f.clients.length, clients: [...f.clients, ...fresh] } : f));
      setMore('idle');
    } catch {
      setMore('error');
    }
  }

  const go = (to: 'active' | 'inactive') => setQuery({ list: to === 'inactive' ? 'inactive' : null });
  const clear = () => {
    setText('');
    setWords('');
    document.getElementById('ch-q')?.focus();
  };
  const current = found?.key === key ? found : null;
  const isError = failed === key;
  const other = list === 'active' ? 'inactive' : 'active';
  const today = manilaToday();

  return (
    <>
      <div className="phead">
        <h1 tabIndex={-1} ref={title}>
          Clients
        </h1>
        {office ? (
          <div className="phead-acts">
            <BookForFamily />
            <a className="btn btn-primary" href={`${ADD}?from=clients`}>
              Add a family
            </a>
          </div>
        ) : null}
      </div>
      <form className="field ch-search" role="search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="ch-q">Search by name</label>
        <input
          className="input"
          id="ch-q"
          type="search"
          autoComplete="off"
          maxLength={80}
          value={text}
          aria-describedby="ch-q-hint"
          onChange={(e) => setText(e.target.value)}
        />
        <p className="hint" id="ch-q-hint">
          The client’s name or a parent’s name.
        </p>
      </form>
      <nav className="cl-tabs" aria-label="Clients">
        {(['active', 'inactive'] as const).map((t) => (
          <a
            key={t}
            href={t === 'active' ? LIST : `${LIST}?list=inactive`}
            aria-current={list === t ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              go(t);
            }}
          >
            {t === 'active' ? 'Active' : 'Inactive'}
          </a>
        ))}
      </nav>
      {list === 'inactive' ? (
        <p className="cl-line">
          Clients who are no longer coming. Their sessions are kept. <Flag kind="clinic" note="§16.72" />
        </p>
      ) : null}
      <p className="sr" role="status">
        {current ? `${current.total} ${current.total === 1 ? 'client' : 'clients'}${current.words ? ' found' : ''}.` : ''}
      </p>
      {isError ? <LoadError title="Clients didn’t load" text={NOT_LOADED} onRetry={() => setTick((t) => t + 1)} /> : null}
      {!current && !isError ? <div className="card ch-load"><Skeleton label="Loading clients." /></div> : null}
      {current && current.clients.length === 0 ? (
        <section className="card panel empty-card" aria-labelledby="ch-empty-h">
          {current.words ? (
            <>
              <h2 id="ch-empty-h">No clients match “{current.words}”</h2>
              <p>Check the spelling, or search a parent’s name. This looks in {list} clients only.</p>
              <p className="row-actions">
                {office && list === 'active' ? (
                  <a className="btn btn-tonal" href={`${ADD}?from=clients`}>
                    Add a family
                  </a>
                ) : (
                  <button className="btn btn-tonal" type="button" onClick={clear}>
                    Clear the search
                  </button>
                )}
                <button className="btn btn-ghost" type="button" onClick={() => go(other)}>
                  Look in {other}
                </button>
              </p>
            </>
          ) : list === 'active' && office ? (
            <>
              <h2 id="ch-empty-h">No clients yet</h2>
              <p>They show here once you add a family.</p>
              <p>
                <a className="btn btn-tonal" href={`${ADD}?from=clients`}>
                  Add a family
                </a>
              </p>
            </>
          ) : list === 'active' ? (
            <>
              <h2 id="ch-empty-h">No clients yet</h2>
              <p>Families appear here after their first booking.</p>
              <p>
                <a className="btn btn-tonal" href="/staff/book">
                  Book a session
                </a>
              </p>
            </>
          ) : (
            <>
              <h2 id="ch-empty-h">No inactive clients</h2>
              <p>
                Clients who are no longer coming will show here. <Flag kind="clinic" note="§16.72" />
              </p>
            </>
          )}
        </section>
      ) : null}
      {current && current.clients.length > 0 ? (
        <>
          <ul className="ch-cards">
            {current.clients.map((c) => (
              <li key={c.clientId} className="card">
                <p className="ch-eyebrow">{cardLine(c.last)}</p>
                <h2>{nameOf(c)}</h2>
                {typeof c.ageYears === 'number' ? <p>{years(c.ageYears)}</p> : null}
                {peopleLines(c.people).map((line) => (
                  <p key={line}>{line}</p>
                ))}
                <p>Next: {c.next ? whenRow(c.next.start, today) : 'nothing booked'}</p>
                {c.next && sessionChip(c.next.state) ? (
                  <p>
                    <StatusChip kind={sessionChip(c.next.state)!} />
                  </p>
                ) : null}
                <a className="link-btn" id={`ch-open-${c.clientId}`} href={`${LIST}/client?id=${c.clientId}`}>
                  Open<span className="sr"> {nameOf(c)}</span>
                </a>
              </li>
            ))}
          </ul>
          {more === 'error' ? <FieldError id="ch-more-err" text={`The next clients didn’t load. ${NOT_LOADED}`} /> : null}
          {current.clients.length < current.total ? (
            <button className="link-btn" type="button" aria-disabled={more === 'busy' || undefined} onClick={() => void showMore()}>
              Show more<span className="sr"> clients</span>
            </button>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function years(n: number): string {
  return `${n} ${n === 1 ? 'year' : 'years'} old`;
}

// ---- one client ----

type Box =
  | { kind: 'record'; saved: SavedRecord }
  | { kind: 'services'; names: readonly string[] }
  /** `first`: there was no email before, so an invite code can be made now (ADR 0071). */
  | { kind: 'email'; parent: string; guardianId: string; first: boolean }
  | { kind: 'arrived'; just: Exclude<Just, 'email'>; guardianId: string | null }
  | { kind: 'client'; saved: CorrectedClient }
  | { kind: 'contact'; name: string }
  | null;
type Open =
  | { kind: 'record'; s: ClientSession }
  | { kind: 'services' }
  | { kind: 'email'; g: FamilyMember }
  | { kind: 'client' }
  | { kind: 'contact'; g: FamilyMember }
  | null;

export function StaffClientPage() {
  const session = usePrivatePage('staff');
  const query = useQuery();
  // Where she came from: a family just saved, or "Add an email" on a booking page (design/add-family/spec.md §1, §7).
  const just = justOf(useOnce('just'));
  const guardian = useOnce('guardian');
  // The link that just ended on its own page (ADR 0055): its ID only, never a name (§2.4).
  const ended = useOnce('ended');
  if (!session) return <ShellLoading />;
  const id = query?.get('id') ?? null;
  return (
    <AppShell kind="staff" active="clients" session={session}>
      {query === null ? <div className="card ch-load"><Skeleton label="Loading the client." /></div> : id ? <OneClient key={id} id={id} just={just} guardianId={guardian} endedLink={ended} /> : <ClientNotFound />}
    </AppShell>
  );
}

function OneClient({ id, just, guardianId, endedLink }: { id: string; just: Just | null; guardianId: string | null; endedLink: string | null }) {
  const [data, setData] = useState<ClientProfile | 'loading' | 'missing' | 'error'>('loading');
  const [tick, setTick] = useState(0);
  const [box, setBox] = useState<Box>(just && just !== 'email' ? { kind: 'arrived', just, guardianId } : null);
  const [open, setOpen] = useState<Open>(null);
  /** Raised when a contact is corrected, so a number already on screen never stays the old one. */
  const [corrected, setCorrected] = useState(0);
  const [marks, setMarks] = useState<Readonly<Record<string, EmailMark>>>({});
  const markOf = (guardianId: string): EmailMark => marks[guardianId] ?? NO_MARK;
  /** The contact whose email may have changed without an answer: the focus goes there if its place is gone. */
  const [unknown, setUnknown] = useState<{ guardianId: string } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const arrived = useRef(just);
  const loaded = typeof data === 'object';

  useEffect(() => {
    let live = true;
    void api
      .GET('/api/v1/staff/clients/{clientId}', { params: { path: { clientId: id } } })
      .then(({ data: d, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        const gone = response.status === 404 || response.status === 400;
        // A reload after a save that fails leaves the page as it was; the box already says it was saved.
        setData((old) => d ?? (gone ? 'missing' : typeof old === 'object' ? old : 'error'));
        if (d && arrived.current === 'email') {
          const g = d.office ? d.family.find((x) => x.guardianId === guardianId && !x.hasAccount) : undefined;
          if (g) setOpen({ kind: 'email', g });
          arrived.current = null;
        }
      })
      .catch(() => live && setData((old) => (typeof old === 'object' ? old : 'error')));
    return () => {
      live = false;
    };
  }, [id, tick, guardianId]);
  useEffect(() => {
    if (!loaded || arrived.current || endedLink) return; // the box about what was just saved takes focus itself
    const target = window.location.hash === '#family-can-book' ? document.getElementById('ch-book-h') : null;
    (target ?? title.current)?.focus();
    target?.scrollIntoView({ block: 'center' });
  }, [loaded, endedLink]);

  // For an answer that comes after its dialog was closed: what the page shows then, not when the save started.
  const now = useRef({ open, marks });
  useEffect(() => {
    now.current = { open, marks };
  });
  useEffect(() => {
    if (unknown && document.activeElement === document.body) document.getElementById(contactId(unknown.guardianId))?.focus();
  }, [unknown]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const mark = (guardianId: string, change: (old: EmailMark) => Partial<EmailMark>) =>
    setMarks((m) => {
      const old = m[guardianId] ?? NO_MARK;
      return { ...m, [guardianId]: { ...old, ...change(old) } };
    });
  const emailSaved = (g: FamilyMember, email: string, first: boolean) => {
    mark(g.guardianId, (old) => ({ round: old.round + 1, email }));
    setBox({ kind: 'email', parent: firstName(g.name), guardianId: g.guardianId, first });
    refresh();
  };
  /** Nobody knows which email is on file now: nothing about it stays on screen, and the page asks the server again. */
  const emailUnknown = (guardianId: string) => {
    mark(guardianId, (old) => ({ round: old.round + 1, reloads: old.reloads + 1, email: null }));
    setBox((b) => (b?.kind === 'email' && b.guardianId === guardianId ? null : b));
    setUnknown({ guardianId });
    refresh();
  };
  const close = (stale: boolean) => {
    setOpen(null);
    if (stale) refresh();
    // A dialog opened by the address has no button to go back to.
    window.setTimeout(() => {
      if (document.activeElement === document.body) title.current?.focus();
    }, 0);
  };

  if (data === 'missing') return <ClientNotFound />;
  const back = <BackLink href={LIST}>All clients</BackLink>;
  const boxMark = box?.kind === 'email' ? markOf(box.guardianId) : NO_MARK;
  /** A code was made after the email in the box was saved, and is on screen. */
  const coded = boxMark.codedIn === boxMark.round;
  if (typeof data === 'string') {
    return (
      <>
        {back}
        <div className="phead">
          <h1 tabIndex={-1}>Client</h1>
        </div>
        {data === 'loading' ? (
          <div className="card ch-load"><Skeleton label="Loading the client." /></div>
        ) : (
          <LoadError
            title="This client didn’t load"
            text={NOT_LOADED}
            onRetry={() => {
              setData('loading');
              refresh();
            }}
          />
        )}
      </>
    );
  }

  const c = data;
  const born = dayMonthYear(c.dateOfBirth ?? null);
  const self = c.family.find((g) => g.relationship === 'self');
  // AF-89: their own contact, and under 18 since a corrected birth date. Shown until someone else is added.
  const alone = c.office && self !== undefined && c.family.length === 1 && typeof c.dateOfBirth === 'string' && under18(c.dateOfBirth, manilaToday());
  return (
    <>
      {back}
      <div className="phead">
        <div>
          <h1 tabIndex={-1} ref={title}>
            {nameOf(c)}
          </h1>
          <p>
            {typeof c.ageYears === 'number' ? `${years(c.ageYears)}${born ? `, born ${born}` : ''}. ` : ''}
            {c.status === 'active' ? 'Active client.' : 'Inactive client.'}
          </p>
          {c.onFile ? (
            <button className="link-btn ch-edit" type="button" onClick={() => setOpen({ kind: 'client' })}>
              Edit name and birth date
            </button>
          ) : null}
        </div>
        <a className="btn btn-primary" href={`/staff/book?client=${c.clientId}`}>
          Book a session
        </a>
      </div>
      {box?.kind === 'arrived' ? <Arrived c={c} just={box.just} guardianId={box.guardianId} /> : null}
      {endedLink && !box ? <LinkJustEnded c={c} linkId={endedLink} /> : null}
      {box?.kind === 'client' ? (
        <Banner key={`${box.saved.first}|${box.saved.outside}`} kind="ok" title={`${possessive(box.saved.first)} details are saved.`}>
          {box.saved.outside > 0 ? (
            <p>
              {outsideAgeText(box.saved.outside, box.saved.first)} <Flag kind="slp" note="wording" />
            </p>
          ) : null}
          {box.saved.nameChanged && self ? (
            // ADR 0055 Decision 13: an adult who is their own contact is one person, so the contact's name follows.
            <p>
              {box.saved.first} is also the contact, so that name changed too. <Flag kind="clinic" note="wording" />
            </p>
          ) : null}
        </Banner>
      ) : null}
      {box?.kind === 'contact' ? <Banner kind="ok" title={`${possessive(firstName(box.name))} details are saved.`} /> : null}
      {box?.kind === 'record' ? (
        <SavedBox
          saved={box.saved}
          office={c.office}
          onChange={() => setOpen({ kind: 'record', s: box.saved.after })}
          onChoose={() => setOpen({ kind: 'services' })}
        />
      ) : null}
      {box?.kind === 'services' ? (
        <Banner key={box.names.join()} kind="ok" title="Saved">
          <p>
            {possessive(c.firstName)} family {box.names.length ? `can now book ${listWords(box.names)}` : 'can’t book these now'}. No email was sent.{' '}
            <Flag kind="slp" note="§16.88" />
          </p>
        </Banner>
      ) : null}
      {box?.kind === 'email' && box.first ? (
        // IE-03: the way on to the code. No link once a code is made, or if the parent signed up meanwhile (spec invite-needs-email §4).
        <Banner key={`${box.guardianId}-${boxMark.round}`} kind="ok" title={`${possessive(box.parent)} email is saved`}>
          <p>
            You can now create an invite code for {box.parent}. The code works only with this email. <Flag kind="clinic" note="wording" />
          </p>
          {!coded && c.family.some((g) => g.guardianId === box.guardianId && !g.hasAccount) ? (
            <p>
              <button className="link-btn" type="button" onClick={() => goToInvite(box.guardianId)}>
                Go to “Create an invite code”<span className="sr"> for {box.parent}</span>
              </button>
            </p>
          ) : null}
        </Banner>
      ) : null}
      {box?.kind === 'email' && !box.first ? (
        <Banner key={`${box.guardianId}-${boxMark.round}`} kind="ok" title={`${possessive(box.parent)} email is saved`}>
          <p>
            An invite code made before no longer works.{coded ? '' : ' Create a new one.'} <Flag kind="clinic" note="wording" />
          </p>
        </Banner>
      ) : null}

      {alone ? (
        <div className="warn-box ch-alone">
          <Icon name="alert" />
          <div>
            <p>
              {c.firstName} is under 18 and has no parent or guardian on record. <Flag kind="clinic" note="wording" />
            </p>
            <p>
              <a className="btn btn-tonal btn-sm" href={`${ADD}?client=${c.clientId}`}>
                Add another parent or guardian
              </a>
            </p>
          </div>
        </div>
      ) : null}

      <div className="cl-two">
        <div className="cl-stack">
          <section className="card cl-card" aria-labelledby="ch-up-h">
            <h2 id="ch-up-h">Upcoming sessions</h2>
            {c.upcoming.length === 0 ? (
              <p>Nothing booked.</p>
            ) : (
              <ul className="ch-list">
                {c.upcoming.map((s) => (
                  <SessionItem key={s.appointmentId} s={s} office={c.office}>
                    {s.canRecord ? <RecordButton s={s} onOpen={() => setOpen({ kind: 'record', s })} /> : null}
                    <PaymentLink s={s} />
                    <a className="link-btn" href={`/staff/calendar?view=day&date=${dateOf(s.start)}`}>
                      Open in calendar<span className="sr">, {whenYear(s.start)}</span>
                    </a>
                    {s.canChange ? <MoveCancel s={s} /> : null}
                  </SessionItem>
                ))}
              </ul>
            )}
          </section>
          <section className="card cl-card" aria-labelledby="ch-past-h">
            <h2 id="ch-past-h">Past sessions</h2>
            {c.last?.sessionNumber ? (
              <p>
                Last recorded: {numberText(c.last.sessionNumber, c.last.programLength).toLowerCase()}, {c.last.service}.{' '}
                <Flag kind="slp" note="session numbers, §16.46" />
              </p>
            ) : null}
            {c.past.length === 0 ? (
              <p>No sessions yet. They show here after the first one is recorded.</p>
            ) : (
              <ul className="ch-list">
                {c.past.map((s) => (
                  <SessionItem key={s.appointmentId} s={s} office={c.office}>
                    <PastActions s={s} onOpen={() => setOpen({ kind: 'record', s })} />
                  </SessionItem>
                ))}
              </ul>
            )}
            {c.pastTotal > c.past.length ? (
              <p>
                <a className="link-btn" href={`/staff/history?client=${c.clientId}`}>
                  See all {c.pastTotal} sessions
                </a>
              </p>
            ) : null}
          </section>
        </div>

        <div className="cl-stack">
          <Family
            key={corrected}
            c={c}
            markOf={markOf}
            onEdit={(g) => setOpen({ kind: 'email', g })}
            onCorrect={(g) => setOpen({ kind: 'contact', g })}
            onCode={(guardianId, round) => mark(guardianId, () => ({ codedIn: round }))}
            onNoEmail={(guardianId) => {
              mark(guardianId, () => ({ email: null }));
              setBox((b) => (b?.kind === 'email' && b.guardianId === guardianId ? null : b)); // "You can now create an invite code" is no longer true
              refresh();
            }}
          />
          {c.services ? <BookCard c={c} onChoose={() => setOpen({ kind: 'services' })} /> : null}
          {c.aac ? <AacCard aac={c.aac} office={c.office} /> : null}
          <div className="info-box">
            <Icon name="info" />
            <div>
              <b>No notes are kept here</b>
              <p>
                Only sessions and dates. Keep therapy notes where you keep them today. The site logs each time this page is opened.{' '}
                <Flag kind="clinic" note="§16.49" />
              </p>
            </div>
          </div>
        </div>
      </div>

      {open?.kind === 'record' ? (
        <RecordDialog
          seed={open.s}
          office={c.office}
          onClose={close}
          onSaved={(saved) => {
            setOpen(null);
            setBox({ kind: 'record', saved });
            refresh();
          }}
        />
      ) : null}
      {open?.kind === 'services' && c.services?.some((s) => s.stepDone) ? (
        <ServicesDialog
          c={c}
          onClose={close}
          onSaved={(next) => {
            setOpen(null);
            setData(next);
            setBox({ kind: 'services', names: (next.services ?? []).filter((s) => s.open && s.stepDone).map((s) => s.name) });
          }}
        />
      ) : null}
      {open?.kind === 'client' ? (
        <ClientDialog
          client={c}
          onClose={close}
          onSaved={(saved) => {
            setOpen(null);
            setBox({ kind: 'client', saved });
            refresh();
          }}
        />
      ) : null}
      {open?.kind === 'contact' ? (
        <ContactDialog
          g={open.g}
          onClose={close}
          onSaved={(name) => {
            setOpen(null);
            setCorrected((n) => n + 1);
            setBox({ kind: 'contact', name });
            refresh();
          }}
        />
      ) : null}
      {open?.kind === 'email' ? (
        <EmailDialog
          g={open.g}
          reloads={markOf(open.g.guardianId).reloads}
          onClose={(stale, unsure) => {
            if (unsure) emailUnknown(open.g.guardianId);
            close(stale);
          }}
          onSaved={(email) => {
            emailSaved(open.g, email, !open.g.hasEmail && markOf(open.g.guardianId).email === null);
            setOpen(null);
          }}
          onLate={(email) => {
            const id = open.g.guardianId;
            // Said as usual, unless staff are in another dialog or this email was changed again since.
            const undisturbed = now.current.open === null && (now.current.marks[id] ?? NO_MARK).round === markOf(id).round + 1;
            if (email !== null && undisturbed) emailSaved(open.g, email, !open.g.hasEmail && markOf(id).email === null);
            else emailUnknown(id);
          }}
        />
      ) : null}
    </>
  );
}

/** AF-61 to AF-63: what was just saved, on the page that opens after it. */
function Arrived({ c, just, guardianId }: { c: ClientProfile; just: Exclude<Just, 'email'>; guardianId: string | null }) {
  const g = c.family.find((x) => x.guardianId === guardianId);
  if (just === 'used') {
    return (
      <Banner kind="ok" title={`You’re using ${possessive(c.firstName)} record`}>
        <p>Nothing you typed was saved.</p>
      </Banner>
    );
  }
  if (just === 'joined' && g) {
    return (
      <Banner kind="ok" title={`${firstName(g.name)} is added to ${possessive(c.firstName)} family`}>
        <p>No email was sent.</p>
      </Banner>
    );
  }
  return (
    <Banner kind="ok" title={just === 'saved' && g ? `${firstName(g.name)} and ${c.firstName} are saved` : `${c.firstName} is saved`}>
      <p>No email was sent. Book the first session when you’re ready.</p>
    </Banner>
  );
}

const firstName = (full: string): string => full.trim().split(/\s+/)[0] ?? full;

function Whose({ s }: { s: ClientSession }) {
  return (
    <span className="sr">
      {' '}
      {nameOf(s)}, {whenYear(s.start)}
    </span>
  );
}

function RecordButton({ s, onOpen }: { s: ClientSession; onOpen: () => void }) {
  return (
    <button className="btn btn-primary btn-sm" type="button" onClick={onOpen}>
      Record
      <Whose s={s} />
    </button>
  );
}

function MoveCancel({ s }: { s: ClientSession }) {
  return (
    <>
      <a className="link-btn" href={`/staff/move?id=${s.appointmentId}`}>
        Move
        <Whose s={s} />
      </a>
      <a className="link-btn" href={`/staff/cancel?id=${s.appointmentId}`}>
        Cancel
        <Whose s={s} />
      </a>
    </>
  );
}

/** Record, Change, or what an unpaid session still needs (spec §4). Shared with Session history. */
export function PastActions({ s, onOpen }: { s: ClientSession; onOpen: () => void }) {
  if (isRecorded(s)) {
    return (
      <button className="link-btn" type="button" onClick={onOpen}>
        Change
        <Whose s={s} />
      </button>
    );
  }
  if (s.canRecord) return <RecordButton s={s} onOpen={onOpen} />;
  return (
    <>
      <PaymentLink s={s} />
      {s.canChange ? (
        <a className="link-btn" href={`/staff/cancel?id=${s.appointmentId}`}>
          Cancel session
          <Whose s={s} />
        </a>
      ) : null}
    </>
  );
}

/** The number and attendance of a session, or why it can't be recorded (CH-32, a therapist's CH-65). */
export function SessionState({ s, office }: { s: ClientSession; office: boolean }) {
  const [now] = useState(() => Date.now());
  const chip = sessionChip(s.state);
  if (!chip && !s.sessionNumber) return null;
  return (
    <div className="ch-state">
      {s.sessionNumber ? <span>{numberText(s.sessionNumber, s.programLength)}</span> : null}
      {chip ? <StatusChip kind={chip} /> : null}
      {s.state === 'waiting_for_payment' && new Date(s.start).getTime() <= now ? <p>{unpaidLine(office)}</p> : null}
    </div>
  );
}

function SessionItem({ s, office, children }: { s: ClientSession; office: boolean; children: ReactNode }) {
  return (
    <li>
      <b>{whenYear(s.start)}</b>
      <span>
        {s.service}, {modeWord(s.mode)}
      </span>
      {office && s.contactName ? <span>Contact: {s.contactName}.</span> : null}
      <SessionState s={s} office={office} />
      {office && s.contactLinkEnded ? (
        <div className="ch-state">
          <StatusChip kind="linkended" />
          <p>
            {firstOfName(s.contactName ?? '')} no longer sees this session, and nothing more is sent to them about it. Cancel it, or book it again with the right contact.{' '}
            <Flag kind="clinic" note="wording" />
          </p>
        </div>
      ) : null}
      {s.outsideAge ? (
        <div className="ch-state">
          <StatusChip kind="outsideage" />
          <p>
            {possessive(s.firstName)} age that day is outside the ages set for this service.{stillWaitingText(s.state) ? null : AGE_FLAG}
          </p>
          {stillWaitingText(s.state) ? (
            <p>
              {stillWaitingText(s.state)}
              {AGE_FLAG}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="ch-acts">{children}</div>
    </li>
  );
}

// ---- the family: contact details on the press only, each look logged (§10.5) ----

/** What happened to one contact's email on this page. A code belongs to the round it was made in (ADR 0071). */
interface EmailMark {
  /** Raised when the email was changed here, or may have been. */
  readonly round: number;
  /** Raised when it isn't known whether it changed: what was loaded about the contact is dropped. */
  readonly reloads: number;
  /** The email saved here last; null when none was, or nobody knows. */
  readonly email: string | null;
  /** The round the last code was made in. */
  readonly codedIn: number | null;
}
const NO_MARK: EmailMark = { round: 0, reloads: 0, email: null, codedIn: null };
const contactId = (guardianId: string): string => `contact-${guardianId}`;

/** One approval flag, after the last of AF-82 and AF-83. */
const AGE_FLAG = (
  <>
    {' '}
    <Flag kind="slp" note="wording" />
  </>
);
const ADULT = 18;

function Family({
  c,
  markOf,
  onEdit,
  onCorrect,
  onCode,
  onNoEmail,
}: {
  c: ClientProfile;
  markOf: (guardianId: string) => EmailMark;
  onEdit: (g: FamilyMember) => void;
  onCorrect: (g: FamilyMember) => void;
  onCode: (guardianId: string, round: number) => void;
  onNoEmail: (guardianId: string) => void;
}) {
  const adult = (c.ageYears ?? 0) >= ADULT;
  return (
    <section className="card cl-card" aria-labelledby="ch-fam-h">
      <h2 id="ch-fam-h">Family</h2>
      {c.family.length === 0 ? (
        c.office && (c.endedLinks?.length ?? 0) > 0 ? (
          <p>
            <b>{lastLinkLine(c.firstName)}</b> <Flag kind="clinic" note="wording" />
          </p>
        ) : (
          <p>No parent linked</p>
        )
      ) : (
        <ul className="ch-list">
          {c.family.map((g) => (
            <li key={g.guardianId}>
              <h3 id={contactId(g.guardianId)} tabIndex={-1}>
                {g.name}
              </h3>
              <p>
                {g.relationship === 'self' ? 'The client' : relationshipLabel(g.relationship)}.{' '}
                {g.hasAccount ? `Has a portal account${g.accountEmail ? `: ${g.accountEmail}` : '.'}` : 'No portal account yet.'}
              </p>
              {c.office ? (
                <Contact
                  key={`${g.hasAccount}-${markOf(g.guardianId).reloads}`}
                  g={g}
                  newEmail={markOf(g.guardianId).email}
                  round={markOf(g.guardianId).round}
                  onEdit={() => onEdit(g)}
                  onCorrect={() => onCorrect(g)}
                  onCode={(round) => onCode(g.guardianId, round)}
                  onNoEmail={() => onNoEmail(g.guardianId)}
                />
              ) : null}
              {c.office && g.linkId ? (
                <a className="btn btn-ghost btn-sm" href={`/staff/clients/link?id=${g.linkId}`}>
                  Manage link<span className="sr"> for {g.name}</span>
                </a>
              ) : null}
              {c.office ? (
                <a className="link-btn" href={`${ADD}?guardian=${g.guardianId}&from=${c.clientId}`}>
                  {g.relationship === 'self' ? 'Add a child for' : 'Add another child for'} {firstName(g.name)}
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {c.office && c.endedLinks && c.endedLinks.length > 0 ? <EndedLinks c={c} /> : null}
      {c.office && c.family.length > 0 ? <p>Opening a number or an email is recorded.</p> : null}
      {c.office ? (
        <a className="btn btn-ghost btn-sm" href={`${ADD}?client=${c.clientId}`}>
          {adult ? 'Add another contact' : 'Add another parent or guardian'}
        </a>
      ) : null}
    </section>
  );
}

/** Ended links stay on the client's page with who, when and why; nothing is deleted (ADR 0055 Decision 11; §4.20). */
function EndedLinks({ c }: { c: ClientProfile }) {
  const list = c.endedLinks ?? [];
  return (
    <details className="ch-ended">
      <summary>Ended links ({list.length})</summary>
      <ul>
        {list.map((l) => (
          <li key={l.linkId}>
            <h3>{l.name}</h3>
            <StatusChip kind="ended" />
            <p>{endedLine(l)}</p>
            <p>Past sessions and payments stay in {possessive(c.firstName)} history.</p>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Mockup b_s_ended: the status after a link ended on its own page. */
function LinkJustEnded({ c, linkId }: { c: ClientProfile; linkId: string }) {
  const l = c.endedLinks?.find((x) => x.linkId === linkId);
  if (!l) return null;
  const first = firstOfName(l.name);
  const flagged = c.upcoming.filter((s) => s.contactLinkEnded && s.contactName === l.name).length;
  return (
    <Banner kind="ok" title={`${possessive(l.name)} link to ${c.firstName} has ended`}>
      <p>
        {first} no longer sees {c.firstName}.
        {flagged === 1 ? ` One session booked with ${first} needs your choice, below.` : flagged > 1 ? ` ${flagged} sessions booked with ${first} need your choice, below.` : ''}
        {c.family.length === 0 ? ` ${lastLinkLine(c.firstName)}` : ''} <Flag kind="clinic" note="wording" />
      </p>
    </Banner>
  );
}

const inviteId = (guardianId: string): string => `invite-${guardianId}`;

/** To the code button, in the middle of the screen so the sticky bar doesn't cover it. It makes no code. */
function goToInvite(guardianId: string): void {
  const button = document.getElementById(inviteId(guardianId));
  button?.focus({ preventScroll: true });
  button?.scrollIntoView({ block: 'center' });
}

interface ContactProps {
  readonly g: FamilyMember;
  /** Just saved here, so an address already on screen never stays the old one, and a first one counts before the reload. */
  readonly newEmail: string | null;
  /** A code and an error show only in the round they were made in: a changed email ends the code (ADR 0071). */
  readonly round: number;
  readonly onEdit: () => void;
  readonly onCorrect: () => void;
  /** A code was made, in this round. */
  readonly onCode: (round: number) => void;
  /** The server found no email after all: the page is out of date. */
  readonly onNoEmail: () => void;
}

function Contact({ g, newEmail, round, onEdit, onCorrect, onCode, onNoEmail }: ContactProps) {
  const [state, setState] = useState<FamilyContact | 'busy' | 'error' | null>(null);
  const [made, setMade] = useState<{ code: string; expiresAt: string; round: number } | null>(null);
  const [failure, setFailure] = useState<{ text: string; flag?: boolean; round: number } | null>(null);
  const [making, setMaking] = useState(false);
  const code = made?.round === round ? made : null;
  const error = failure?.round === round ? failure : null;
  const hasEmail = g.hasEmail || newEmail !== null;
  const shown = useRef<HTMLDivElement>(null);
  const codeBox = useRef<HTMLDivElement>(null);
  const has = typeof state === 'object' && state !== null;
  useEffect(() => {
    if (has) shown.current?.focus();
  }, [has]);
  useEffect(() => {
    if (code) codeBox.current?.focus();
  }, [code]);
  const name = firstName(g.name);

  async function show() {
    if (state === 'busy') return;
    setState('busy');
    try {
      const { data, response } = await api.GET('/api/v1/staff/guardians/{guardianId}/contact', { params: { path: { guardianId: g.guardianId } } });
      if (leaveIfSignedOut(response.status)) return;
      setState(data ?? 'error');
    } catch {
      setState('error');
    }
  }

  /** The same endpoint, values and words as the Booked page's panel (CH-19). The code lives in memory only. */
  async function invite() {
    if (making) return;
    setMaking(true);
    setFailure(null);
    const failed = 'The code wasn’t made. Check your signal or Wi-Fi, then try again.';
    try {
      const { data, error: err, response } = await api.POST('/api/v1/staff/guardians/{guardianId}/invite', {
        params: { path: { guardianId: g.guardianId } },
        headers: JSON_HEADERS,
      });
      if (leaveIfSignedOut(response.status)) return;
      const why = problemOf(err)?.code;
      if (data) {
        setMade({ ...data, round });
        onCode(round);
      } else if (why === 'invite_needs_email') {
        setFailure({ text: noEmailNoCode(name), flag: true, round });
        onNoEmail();
      } else setFailure({ text: why === 'invite_not_possible' ? 'This family already has a portal account, so no code is needed.' : failed, round });
    } catch {
      setFailure({ text: failed, round });
    } finally {
      setMaking(false);
    }
  }

  return (
    <div className="ch-contact">
      {hasEmail || g.hasAccount ? null : (
        <div className="info-box bk-noemail">
          <Icon name="mail" />
          <div>
            <b>No email on file</b>
            <p>
              Tell this family about bookings yourself. Send the Zoom link yourself, after a booking is confirmed.
            </p>
            <p>
              {emailFirst(name)} <Flag kind="clinic" note="wording" />
            </p>
            <button className="link-btn" type="button" onClick={onEdit}>
              Add an email<span className="sr"> for {g.name}</span>
            </button>
          </div>
        </div>
      )}
      {has ? (
        <div className="ch-shown" tabIndex={-1} ref={shown}>
          <b>{state.phone ? everydayPhone(state.phone) : 'No number on file.'}</b>
          {state.phoneChangedAt ? (
            <span className="chip-status chip-a ad-chip">
              <Icon name="clock" />
              {changedByParent(state.phoneChangedAt)}
            </span>
          ) : null}
          {g.hasAccount ? null : <b>{newEmail ?? state.email ?? 'No email on file.'}</b>}
        </div>
      ) : (
        <>
          {state === 'error' ? (
            <p className="err" role="alert">
              <Icon name="alert" />
              <span>The number didn’t load. Try again.</span>
            </p>
          ) : null}
          <button className="link-btn" type="button" onClick={() => void show()} aria-disabled={state === 'busy' || undefined}>
            <Icon name="phone" />
            <span>
              {g.hasAccount ? 'Show phone number' : hasEmail ? 'Show phone and email' : 'Show phone'}
              <span className="sr"> of {g.name}</span>
            </span>
          </button>
        </>
      )}
      {g.hasAccount ? (
        <p>
          {possessive(name)} name, phone and email can’t be changed here, because {name} has an account. <Flag kind="clinic" note="wording" />
        </p>
      ) : (
        <>
          {code ? (
            <div className="alert-box ok ch-box" role="status" tabIndex={-1} ref={codeBox}>
              <Icon name="check" />
              <div>
                <b>Invite code for {name}</b>
                <p>Shown once. Copy it now.</p>
                <p className="ch-code" role="group" aria-label={`Invite code ${spellCode(code.code)}`}>
                  <span aria-hidden="true">{groupCode(code.code)}</span>
                </p>
                <p>
                  It works until {whenText(code.expiresAt)} and stops after several wrong tries. It works only with the email on file, so tell {name} which email to
                  use. <Flag kind="clinic" note="how codes are given out" />
                </p>
              </div>
            </div>
          ) : null}
          {error ? (
            <p className="err" role="alert">
              <Icon name="alert" />
              <span>
                {error.text} {error.flag ? <Flag kind="clinic" note="wording" /> : null}
              </span>
            </p>
          ) : null}
          {hasEmail && !code ? (
            <p>
              An invite code works only with the email on file. Check that email with {name} first. <Flag kind="clinic" note="wording" />
            </p>
          ) : null}
          <div className="ch-acts">
            {code || !hasEmail ? null : (
              <button className="link-btn" type="button" id={inviteId(g.guardianId)} onClick={() => void invite()} aria-disabled={making || undefined}>
                Create an invite code<span className="sr"> for {g.name}</span>
              </button>
            )}
            <button className="link-btn" type="button" onClick={onCorrect}>
              Edit name and phone<span className="sr"> of {g.name}</span>
            </button>
            {hasEmail ? (
              <button className="link-btn" type="button" onClick={onEdit}>
                Edit email<span className="sr"> of {g.name}</span>
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

const SAME = 'This is already the email on file.';
const FULL = 'Enter a full email address, like name@example.com.';

interface EmailDialogProps {
  readonly g: FamilyMember;
  /** Raised by a late answer about this contact: the email on file is asked for again. */
  readonly reloads: number;
  /** `unsure`: a save got no answer, or not yet, so the email may have changed. */
  readonly onClose: (stale: boolean, unsure: boolean) => void;
  readonly onSaved: (email: string) => void;
  /** The answer to a save that was still running at the close: the new email, or null if it isn't known to be saved. */
  readonly onLate: (email: string | null) => void;
}

function EmailDialog({ g, reloads, onClose, onSaved, onLate }: EmailDialogProps) {
  const name = firstName(g.name);
  const [file, setFile] = useState<FamilyContact | 'loading' | 'error'>('loading');
  const [tick, setTick] = useState(0);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<'unsure' | 'refused' | null>(null);
  const [account, setAccount] = useState(false);
  const unsureOnce = useRef(false);
  const closed = useRef(false);
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const online = useOnline();

  useEffect(() => {
    let live = true;
    // A reload that fails keeps the form, with what was typed in it.
    const failed = () => setFile((old) => (typeof old === 'object' ? old : 'error'));
    void api
      .GET('/api/v1/staff/guardians/{guardianId}/contact', { params: { path: { guardianId: g.guardianId } } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        if (data) setFile(data);
        else failed();
        if (data?.hasAccount) setAccount(true);
      })
      .catch(() => live && failed());
    return () => {
      live = false;
    };
  }, [g.guardianId, tick, reloads]);

  function wrong(text: string) {
    setError(text);
    document.getElementById('ch-email')?.focus();
  }

  async function save() {
    if (busy || !online || typeof file !== 'object') return;
    setProblem(null);
    setError(null);
    const value = email.trim().toLowerCase();
    if (!looksLikeEmail(value)) {
      wrong(FULL);
      return;
    }
    // No check against the email on file here: it may be out of date, and only the server knows ("same").
    setBusy(true);
    try {
      const { data, error: err, response } = await api.PUT('/api/v1/staff/guardians/{guardianId}/email', {
        params: { path: { guardianId: g.guardianId }, header: { 'Idempotency-Key': keys.keyFor(value) } },
        body: { email: value },
      });
      if (leaveIfSignedOut(response.status)) return;
      if (closed.current) {
        onLate(data ? value : null);
        return;
      }
      const p = problemOf(err);
      const unsure = !data && (response.status >= 500 || !p || p.code === 'request_in_progress');
      const same = p?.code === 'validation_failed' && p.errors?.[0]?.code === 'same';
      if (!unsure) keys.settle();
      if (unsure || (same && value !== file.email)) {
        unsureOnce.current = true; // the email on file isn't the one shown here
        setTick((t) => t + 1);
      }
      if (data) onSaved(value);
      else if (p?.code === 'has_account') setAccount(true);
      else if (p?.code === 'validation_failed') wrong(same ? SAME : FULL);
      else setProblem(unsure ? 'unsure' : 'refused');
    } catch {
      if (closed.current) {
        onLate(null);
        return;
      }
      unsureOnce.current = true;
      setTick((t) => t + 1);
      setProblem('unsure');
    } finally {
      setBusy(false);
    }
  }

  const close = () => {
    closed.current = true;
    onClose(account, busy || unsureOnce.current);
  };
  return (
    <Dialog title={`Edit ${possessive(name)} email`} onClose={close}>
      {account ? (
        <>
          <DialogBox icon="info" title={`${name} now has a portal account`}>
            <p>{name} changes the email in the account. Nothing was changed just now.</p>
          </DialogBox>
          <div className="dlg-actions">
            <button className="btn btn-ghost" type="button" onClick={close}>
              Close
            </button>
          </div>
        </>
      ) : null}
      {!account && file === 'loading' ? <Skeleton label="Loading the email." /> : null}
      {!account && file === 'error' ? (
        <LoadError
          title="The email didn’t load"
          text={NOT_LOADED}
          onRetry={() => {
            setFile('loading');
            setTick((t) => t + 1);
          }}
        />
      ) : null}
      {!account && typeof file === 'object' ? (
        <form
          className="dlg-form"
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void save();
          }}
        >
          <p>
            Email on file: <b>{file.email ?? 'none'}</b>
          </p>
          <div className="field">
            <label htmlFor="ch-email">New email</label>
            <input
              className="input"
              id="ch-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              maxLength={254}
              value={email}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'ch-email-err ch-email-hint' : 'ch-email-hint'}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
            />
            <FieldError id="ch-email-err" text={error} />
            <p className="hint" id="ch-email-hint">
              {file.email
                ? `Booking emails for this family go to the new address. If you already gave ${name} an invite code, it stops working when you save. Create a new one after that.`
                : 'Booking emails for this family go to this address, and an invite code works only with it. Read it back to the family.'}{' '}
              The change log keeps your name and the time. <Flag kind="clinic" note="wording" />
            </p>
          </div>
          {online ? null : <OfflineBox />}
          {problem ? <SaveProblem kind={problem} busy={busy || !online} onRetry={() => void save()} /> : null}
          <div className="dlg-actions">
            <SendButton label="Save email" busy={busy} online={online} working={SAVING} />
            <button className="btn btn-ghost" type="button" onClick={close}>
              Close
            </button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}

function SaveProblem({ kind, busy, onRetry }: { kind: 'unsure' | 'refused'; busy: boolean; onRetry: () => void }) {
  if (kind === 'refused') {
    return (
      <DialogBox title="It wasn’t saved">
        <p>Nothing was changed. Close this, then open it again.</p>
      </DialogBox>
    );
  }
  return (
    <DialogBox title={UNSURE.title}>
      <p>{UNSURE.text}</p>
      <p>
        <button className="btn btn-tonal btn-sm" type="button" aria-disabled={busy || undefined} onClick={onRetry}>
          Try again
        </button>
      </p>
    </DialogBox>
  );
}

// ---- what the family can book (§5.33, ADR 0053) ----

function BookCard({ c, onChoose }: { c: ClientProfile; onChoose: () => void }) {
  const services = c.services ?? [];
  return (
    <section className="card cl-card" aria-labelledby="ch-book-h">
      <h2 id="ch-book-h" tabIndex={-1}>
        What the family can book
      </h2>
      {services.some((s) => s.stepDone) ? (
        <>
          <ul className="ch-list">
            {services.map((s) => (
              <li key={s.bookingTypeId}>
                <b>{s.name}</b>
                <StatusChip kind={s.open && s.stepDone ? 'open' : 'notopen'} />
              </li>
            ))}
          </ul>
          {c.office ? (
            <button className="btn btn-ghost btn-sm btn-block" type="button" onClick={onChoose}>
              Choose services
            </button>
          ) : null}
        </>
      ) : (
        <p>{beforeAssessmentLine(c.firstName, c.office)}</p>
      )}
      <p>
        <Flag kind="slp" note="§16.88" />
      </p>
    </section>
  );
}

function ServicesDialog({ c, onClose, onSaved }: { c: ClientProfile; onClose: (stale: boolean) => void; onSaved: (next: ClientProfile) => void }) {
  const services = (c.services ?? []).filter((s) => s.stepDone);
  const [ticked, setTicked] = useState<readonly string[]>(() => services.filter((s) => s.open).map((s) => s.bookingTypeId));
  const [problem, setProblem] = useState<'unsure' | 'refused' | 'step' | null>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const online = useOnline();

  async function save() {
    if (busy || !online) return;
    setProblem(null);
    // A service already open whose first step no longer counts isn't offered here and stays as it is (spec §6).
    const kept = (c.services ?? []).filter((s) => s.open && !s.stepDone).map((s) => s.bookingTypeId);
    const body = { bookingTypeIds: [...ticked, ...kept].sort() };
    setBusy(true);
    try {
      const { data, error, response } = await api.PUT('/api/v1/staff/clients/{clientId}/services', {
        params: { path: { clientId: c.clientId }, header: { 'Idempotency-Key': keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      if (leaveIfSignedOut(response.status)) return;
      const p = problemOf(error);
      const unsure = !data && (response.status >= 500 || !p || p.code === 'request_in_progress');
      if (!unsure) keys.settle();
      if (data) {
        onSaved(data);
        return;
      }
      setStale(true);
      setProblem(p?.code === 'step_not_done' ? 'step' : unsure ? 'unsure' : 'refused');
    } catch {
      setStale(true);
      setProblem('unsure');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={`What can ${possessive(c.firstName)} family book?`} onClose={() => onClose(stale)}>
      <form
        className="dlg-form"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save();
        }}
      >
        <p id="ch-sv-hint">
          Tick the services that are open to them. They can then book these from their account. If you untick one, sessions already booked stay. No email is
          sent. <Flag kind="slp" note="§16.88" />
        </p>
        {c.family.some((g) => g.hasAccount) ? null : (
          <p>
            They can book these once they have an account. <Flag kind="slp" />
          </p>
        )}
        <fieldset className="field" aria-describedby="ch-sv-hint">
          <legend>Services</legend>
          <div className="ch-ticks">
            {services.map((s) => (
              <label className="check wide" key={s.bookingTypeId}>
                <input
                  type="checkbox"
                  checked={ticked.includes(s.bookingTypeId)}
                  onChange={(e) => {
                    setTicked(e.target.checked ? [...ticked, s.bookingTypeId] : ticked.filter((x) => x !== s.bookingTypeId));
                    setProblem(null);
                  }}
                />
                <span>{s.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {online ? null : <OfflineBox />}
        {problem === 'step' ? (
          <DialogBox title="The assessment no longer counts as done">
            <p>It was changed a moment ago. Nothing was saved. Close this to see the latest.</p>
          </DialogBox>
        ) : null}
        {problem && problem !== 'step' ? <SaveProblem kind={problem} busy={busy || !online} onRetry={() => void save()} /> : null}
        <div className="dlg-actions">
          <SendButton label="Save" busy={busy} online={online} working={SAVING} />
          <button className="btn btn-ghost" type="button" onClick={() => onClose(stale)}>
            Close
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function AacCard({ aac: a, office }: { aac: NonNullable<ClientProfile['aac']>; office: boolean }) {
  return (
    <section className="card cl-card" aria-labelledby="ch-aac-h">
      <h2 id="ch-aac-h">AAC</h2>
      <p>{a.screeningDone ? <StatusChip kind="screened" /> : a.chip ? <AacStatusChip chip={a.chip} /> : 'The screening isn’t done yet.'}</p>
      {a.screeningDone ? <p>{aacCardLine(office)}</p> : null}
      {a.requestId ? (
        <a className="link-btn" href={`/staff/aac/request?id=${a.requestId}`}>
          Open the screening request
        </a>
      ) : null}
      <p>
        <Flag kind="slp" note="§16.88" />
      </p>
    </section>
  );
}
