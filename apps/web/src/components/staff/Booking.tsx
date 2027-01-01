'use client';

import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import {
  CANCEL_REASONS,
  type CancelReason,
  type ClientChoice,
  EXCEPTION_REASONS,
  type ExceptionReason,
  type ExceptionRule,
  type FamilyChoice,
  RULE_WORDS,
  type Reach,
  type SessionMode,
  type Slot,
  type StaffAppointment,
  type StaffService,
  type StaffServices,
  ageText,
  byEmail,
  cancelledNow,
  endedLine,
  firstWord,
  getEmail,
  groupCode,
  keyKeeper,
  listWords,
  modeWord,
  modesOf,
  possessive,
  reachOf,
  refusalText,
  seatStatusText,
  spellCode,
  unmetRules,
} from '@/lib/booking';
import { type Just, emailFirst, justOf, landing, noEmailNoCode } from '@/lib/families';
import { clockOf, clockOptions, dateOf, instant, isYmd, manilaToday, shortDay, time12, whenRange, whenText } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { AppShell, ShellLoading, isOffice } from '../account/AppShell';
import { FieldError } from '../account/Fields';
import { usePrivatePage } from '../account/PrivateGuard';
import { LoadError, NotATherapist, OWN, Skeleton, leaveIfSignedOut, useOnce, useOwnSchedule, useQuery } from './ScheduleParts';

// Book for a family, Move and Cancel (design/staff-dashboard screens 24, 24b-c, 25, 26, 27, 28; PRD FR-23-27,
// FR-30). The session goes into the signed-in account's own calendar: there is no therapist step (SKILL.md
// §4.23). Every rule is decided by the API and the database (§5, §6); this screen only asks and shows the
// answer. Nothing is stored on the device (§9.9), and an invite code lives in memory until the page is left.

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const TIMES = clockOptions();
const SAMPLE_TIMES = 'sample times: length, buffers and start times (§16.30, §16.31, §16.46)';

function newKeys() {
  return keyKeeper(() => crypto.randomUUID());
}

function calendarHref(start: string): string {
  return `/staff/calendar?view=day&date=${dateOf(start)}`;
}

/** A banner that takes focus when it appears, so a keyboard or screen-reader user lands on the news. */
export function Banner({ kind, title, children }: { kind: 'ok' | 'alert'; title: string; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [title]);
  return (
    <div className={`alert-box bk-banner${kind === 'ok' ? ' ok' : ''}`} role={kind === 'ok' ? 'status' : 'alert'} tabIndex={-1} ref={ref}>
      <Icon name={kind === 'ok' ? 'check' : 'alert'} />
      <div>
        <b>{title}</b>
        {children}
      </div>
    </div>
  );
}

function StepHead({ n, id, children }: { n: number; id: string; children: ReactNode }) {
  return (
    <h2 className="bk-step-h" id={id}>
      <span className="bk-n" aria-hidden="true">
        {n}
      </span>
      <span className="sr">Step {n}: </span>
      {children}
    </h2>
  );
}

// ---- day and time: the free times of one day, or another time (staff only, SKILL.md §5.14) ----

interface SlotAnswer {
  readonly key: string;
  readonly slots: readonly Slot[] | null;
  readonly approved: boolean;
}

export function TimeChoice({
  idp,
  bookingTypeId,
  mode,
  start,
  onStart,
  tick,
  firstDay,
  error,
  therapistId = OWN,
}: {
  idp: string;
  bookingTypeId: string;
  mode: SessionMode;
  start: string | null;
  onStart: (start: string | null) => void;
  /** Raised by the parent to ask for the free times again (after "just taken"). */
  tick: number;
  firstDay?: string;
  error: string | null;
  /** Whose free times: the signed-in account's own, or for a move the session's therapist. */
  therapistId?: string;
}) {
  const [today] = useState(() => manilaToday());
  const [day, setDay] = useState(firstDay && firstDay >= today ? firstDay : today);
  const [other, setOther] = useState(false);
  const [otherTime, setOtherTime] = useState('17:00');
  const [answer, setAnswer] = useState<SlotAnswer | null>(null);
  const [again, setAgain] = useState(0);
  const valid = isYmd(day);
  const key = `${therapistId}|${bookingTypeId}|${mode}|${day}|${tick}|${again}`;

  useEffect(() => {
    if (!valid) return;
    let live = true;
    void api
      .GET('/api/v1/staff/therapists/{therapistId}/free-slots', {
        params: { path: { therapistId }, query: { bookingTypeId, mode, from: day, to: day } },
      })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setAnswer({ key, slots: data ? data.slots : null, approved: data?.rulesApproved === true });
      })
      .catch(() => live && setAnswer({ key, slots: null, approved: false }));
    return () => {
      live = false;
    };
  }, [therapistId, bookingTypeId, mode, day, valid, key]);

  const current = answer?.key === key ? answer : null;
  const loading = valid && !current;
  const slots = current?.slots ?? [];
  const described = error ? `${idp}-err` : undefined;

  return (
    <div className="bk-time">
      <div className="field">
        <label htmlFor={`${idp}-day`}>Day</label>
        <input
          className="input bk-day"
          id={`${idp}-day`}
          type="date"
          min={today}
          value={day}
          aria-describedby={described}
          onChange={(e) => {
            const d = e.target.value;
            setDay(d);
            onStart(other && isYmd(d) ? instant(d, otherTime) : null);
          }}
        />
      </div>
      {!current || current.approved ? null : (
        <p className="hint">
          <Flag kind="slp" note={SAMPLE_TIMES} />
        </p>
      )}
      <fieldset className="field" aria-describedby={described}>
        <legend>{valid ? `Free times on ${shortDay(day)}` : 'Free times'}</legend>
        {loading ? <Skeleton label="Loading the free times…" /> : null}
        {valid && current && current.slots === null ? (
          <LoadError title="The free times didn’t load" text="Check the connection, then try again." onRetry={() => setAgain((n) => n + 1)} />
        ) : null}
        {valid && current && current.slots !== null && slots.length === 0 ? (
          <p className="bk-none">
            {therapistId === OWN
              ? 'No free times in your hours on this day. Choose another day, or book another time below.'
              : 'No free times on this day. Choose another day, or another time below.'}
          </p>
        ) : null}
        <div className="radios bk-slots">
          {slots.map((s) => (
            <div className="radio" key={s.start}>
              <input
                type="radio"
                name={`${idp}-slot`}
                id={`${idp}-${clockOf(s.start).replace(':', '')}`}
                checked={!other && start === s.start}
                onChange={() => {
                  setOther(false);
                  onStart(s.start);
                }}
              />
              <label htmlFor={`${idp}-${clockOf(s.start).replace(':', '')}`}>{time12(clockOf(s.start))}</label>
            </div>
          ))}
          <div className="radio">
            <input
              type="radio"
              name={`${idp}-slot`}
              id={`${idp}-other`}
              checked={other}
              disabled={!valid}
              onChange={() => {
                setOther(true);
                onStart(instant(day, otherTime));
              }}
            />
            <label htmlFor={`${idp}-other`}>Another time</label>
          </div>
        </div>
      </fieldset>
      {other ? (
        <div className="field">
          <label htmlFor={`${idp}-clock`}>Starts at</label>
          <select
            className="input bk-day"
            id={`${idp}-clock`}
            value={otherTime}
            aria-describedby={`${idp}-clock-hint`}
            onChange={(e) => {
              setOtherTime(e.target.value);
              if (valid) onStart(instant(day, e.target.value));
            }}
          >
            {TIMES.map((t) => (
              <option key={t} value={t}>
                {time12(t)}
              </option>
            ))}
          </select>
          <p className="hint" id={`${idp}-clock-hint`}>
            You can book outside your working hours. Families can’t. A time that is already taken is still refused.
          </p>
        </div>
      ) : null}
      <FieldError id={`${idp}-err`} text={error} />
    </div>
  );
}

// ---- screens 24, 24b-c, 25, 26: Book for a family ----

interface FamilyAnswer {
  readonly q: string;
  readonly families: readonly FamilyChoice[] | null;
}

interface ServicesAnswer {
  readonly key: string;
  readonly data: StaffServices | null;
}

type BookErrors = Partial<Record<'family' | 'client' | 'service' | 'exception' | 'mode' | 'consent' | 'time', string>>;

export function StaffBook() {
  const session = usePrivatePage('staff');
  const who = useOwnSchedule(session);
  const [done, setDone] = useState<StaffAppointment | null>(null);
  const [round, setRound] = useState(0);
  // ?client= from the client's page: the family and the client are chosen already (design/clients-history/spec.md §1).
  const query = useQuery();
  const client = query?.get('client') ?? null;
  // &guardian= chooses the contact too, and &just= shows once what was saved before (design/add-family/spec.md §1).
  const guardian = query?.get('guardian') ?? null;
  const just = justOf(useOnce('just'));
  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="staff" active="mycal" session={session}>
      {done ? null : (
        <a className="link-btn bk-back" href={client ? `/staff/clients/client?id=${client}` : '/staff/calendar'}>
          <Icon name="chevl" />
          Back
        </a>
      )}
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>Book for a family</h1>
          {done || who.state !== 'ready' ? null : <p>For a parent who called or messaged. Each step opens when the one before is done.</p>}
        </div>
      </div>
      {who.state === 'loading' ? <Skeleton label="Loading…" /> : null}
      {who.state === 'error' ? (
        <LoadError title="This page didn’t load" text="Check the connection, then try again. Nothing was changed." onRetry={who.reload} />
      ) : null}
      {who.state === 'none' ? (
        <NotATherapist text="A session is booked into a therapist’s own calendar. This account is not set up as a therapist, so it can’t book one." />
      ) : null}
      {who.state === 'ready' && !done ? (
        <BookForm
          key={round}
          clientId={round === 0 ? client : null}
          guardianId={round === 0 ? guardian : null}
          just={round === 0 ? just : null}
          office={isOffice(session)}
          onDone={setDone}
        />
      ) : null}
      {who.state === 'ready' && done ? (
        <Booked
          appointment={done}
          office={isOffice(session)}
          onAnother={() => {
            setDone(null);
            setRound((n) => n + 1);
          }}
        />
      ) : null}
    </AppShell>
  );
}

/** AF-04, AF-05: a family that isn't on record yet. Only the office can add one. */
function NoFamily({ searched, office }: { searched: boolean; office: boolean }) {
  return (
    <div className="bk-none-add">
      <p className="bk-none">{searched ? 'No family matches that name.' : 'No families on record yet.'}</p>
      {office ? (
        <a className="btn btn-primary" href="/staff/clients/new?from=book">
          Add a family
        </a>
      ) : null}
    </div>
  );
}

interface NoEmailProps {
  readonly title: string;
  readonly office: boolean;
  readonly clientId: string;
  readonly guardianId: string;
  /** The contact's first name, to also say why no invite code can be made (IE-01). */
  readonly noCodeFor?: string;
  readonly children: ReactNode;
}

/** "Add an email" opens the client's page with the email dialog (add-family spec §7). Only the office can add one. */
function NoEmailBox({ title, office, clientId, guardianId, noCodeFor, children }: NoEmailProps) {
  return (
    <div className="info-box bk-noemail">
      <Icon name="mail" />
      <div>
        <b>{title}</b>
        {noCodeFor ? (
          <>
            <p>{children}</p>
            <p>
              {emailFirst(noCodeFor)} <Flag kind="clinic" note="wording" />
            </p>
          </>
        ) : (
          <p>
            {children} <Flag kind="clinic" note="wording" />
          </p>
        )}
        {office ? (
          <a className="link-btn" href={landing('client', clientId, guardianId, 'email')}>
            Add an email
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** AF-60, AF-62, AF-63: what "Add a family" just did, on the booking page it opened. */
function Arrived({ just, family, client }: { just: Just; family: FamilyChoice | null; client: ClientChoice }) {
  const child = client.firstName;
  const contact = firstWord(family?.name);
  const open = (
    <p>
      <a className="link-btn" href={`/staff/clients/client?id=${client.clientId}`}>
        Open {possessive(child)} page
      </a>
    </p>
  );
  if (just === 'used') {
    return (
      <Banner kind="ok" title={`You’re using ${possessive(child)} record`}>
        <p>Nothing you typed was saved.</p>
        {open}
      </Banner>
    );
  }
  const title = just === 'own' ? `${child} is saved` : just === 'joined' ? `${contact} is added to ${possessive(child)} family` : `${contact} and ${child} are saved`;
  return (
    <Banner kind="ok" title={title}>
      <p>No email was sent. Now choose the service.</p>
      {open}
    </Banner>
  );
}

function BookForm({
  clientId,
  guardianId,
  just,
  office,
  onDone,
}: {
  clientId: string | null;
  guardianId: string | null;
  just: Just | null;
  office: boolean;
  onDone: (a: StaffAppointment) => void;
}) {
  /** Looking up the family of ?client=. When it isn't found, step 1 is the ordinary list. */
  const [looking, setLooking] = useState(clientId !== null);
  /** What was just saved, with the names it needs; gone once another family is chosen. */
  const [arrived, setArrived] = useState<{ family: FamilyChoice | null; client: ClientChoice } | null>(null);
  /** The contacts of ?client= when she must choose one herself (add-family spec §3.1). */
  const [contacts, setContacts] = useState<readonly FamilyChoice[] | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<FamilyAnswer | null>(null);
  const [familyTick, setFamilyTick] = useState(0);
  const [family, setFamily] = useState<FamilyChoice | null>(null);
  const [client, setClient] = useState<ClientChoice | null>(null);
  const [answer, setAnswer] = useState<ServicesAnswer | null>(null);
  const [servicesTick, setServicesTick] = useState(0);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [reason, setReason] = useState<ExceptionReason | null>(null);
  const [unmet, setUnmet] = useState<readonly ExceptionRule[]>([]);
  const [mode, setMode] = useState<SessionMode | null>(null);
  const [consent, setConsent] = useState(false);
  const [start, setStart] = useState<string | null>(null);
  const [slotTick, setSlotTick] = useState(0);
  const [errors, setErrors] = useState<BookErrors>({});
  const [banner, setBanner] = useState<{ title: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [keys] = useState(newKeys);
  // Where the keyboard goes when step 1 swaps the list for the chosen family, or back (WCAG 2.4.3).
  const pickedRef = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef<'picked' | 'search' | null>(null);
  useEffect(() => {
    if (focusNext.current === 'picked') pickedRef.current?.focus();
    if (focusNext.current === 'search') document.getElementById('bk-q')?.focus();
    focusNext.current = null;
  }, [family]);

  useEffect(() => {
    if (!clientId) return;
    let live = true;
    void api
      .POST('/api/v1/staff/booking/families/search', { body: { clientId } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        // Without guardian=, the person with a portal account comes first, so she books for someone who can see it;
        // "Change" is there. After "Use this client" with several contacts, she chooses (add-family spec §3.1).
        const all = data?.families ?? [];
        const ask = just === 'used' && guardianId === null && all.length > 1;
        const f = all.find((x) => x.guardianId === guardianId) ?? all[0];
        const c = f?.clients.find((x) => x.clientId === clientId);
        if (f && c) {
          if (ask) setContacts(all);
          else {
            setFamily(f);
            setClient(c);
          }
          if (just && just !== 'email') setArrived({ family: ask ? null : f, client: c });
        }
        setLooking(false);
      })
      .catch(() => live && setLooking(false));
    return () => {
      live = false;
    };
  }, [clientId, guardianId, just]);

  const term = q.trim().toLowerCase();
  useEffect(() => {
    if (family || looking || contacts) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void api
        .POST('/api/v1/staff/booking/families/search', { body: term ? { q: term } : {} })
        .then(({ data, response }) => {
          if (!live || leaveIfSignedOut(response.status)) return;
          setFound({ q: term, families: data ? data.families : null });
        })
        .catch(() => live && setFound({ q: term, families: null }));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [term, family, looking, contacts, familyTick]);

  const pairKey = family && client ? `${family.guardianId}|${client.clientId}|${servicesTick}` : null;
  useEffect(() => {
    if (!family || !client || !pairKey) return;
    let live = true;
    void api
      .GET('/api/v1/staff/therapists/{therapistId}/clients/{clientId}/services', {
        params: { path: { therapistId: OWN, clientId: client.clientId }, query: { guardianId: family.guardianId } },
      })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setAnswer({ key: pairKey, data: data ?? null });
      })
      .catch(() => live && setAnswer({ key: pairKey, data: null }));
    return () => {
      live = false;
    };
  }, [family, client, pairKey]);

  const loaded = pairKey && answer?.key === pairKey ? answer : null;
  const data = loaded?.data ?? null;
  const service: StaffService | null = data?.services.find((s) => s.bookingTypeId === serviceId) ?? null;
  const modes = service ? modesOf(service) : [];
  const needsException = service !== null && (!service.meetsRules || unmet.length > 0);
  const needsConsent = service !== null && mode === 'online' && !service.consentOnFile;
  const parentFirst = firstWord(family?.name);

  function clearFrom(step: 'family' | 'client' | 'service' | 'mode') {
    if (step === 'family') {
      setFamily(null);
      setClient(null);
      setContacts(null);
    }
    if (step === 'family' || step === 'client') setServiceId(null);
    if (step !== 'mode') {
      setReason(null);
      setUnmet([]);
      setMode(null);
    }
    setConsent(false);
    setStart(null);
    setErrors({});
    setBanner(null);
  }

  function pickFamily(f: FamilyChoice) {
    clearFrom('family');
    focusNext.current = 'picked';
    setFamily(f);
    setClient((contacts ? f.clients.find((c) => c.clientId === clientId) : undefined) ?? (f.clients.length === 1 ? f.clients[0]! : null));
  }

  function pickService(s: StaffService) {
    clearFrom('service');
    setServiceId(s.bookingTypeId);
    const m = modesOf(s);
    setMode(m.length === 1 ? m[0]! : null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    const problems: BookErrors = {};
    if (!family) problems.family = 'Choose the family first.';
    else if (!client) problems.client = 'Choose the client.';
    else if (!service) problems.service = 'Choose the service.';
    else {
      if (needsException && data?.office && !reason) problems.exception = 'Choose the reason for the exception.';
      if (!mode) problems.mode = 'Choose online or face-to-face.';
      if (needsConsent && data?.consent && data.office && !consent) {
        problems.consent = `Read the consent to ${parentFirst} and tick the box, or choose face-to-face.`;
      }
      if (mode && !start) problems.time = 'Choose a time.';
    }
    setErrors(problems);
    const first = Object.keys(problems)[0];
    if (first || !family || !client || !service || !mode || !start) {
      if (first) document.getElementById(`bk-${first}`)?.scrollIntoView({ block: 'center' });
      return;
    }
    const body = {
      clientId: client.clientId,
      guardianId: family.guardianId,
      bookingTypeId: service.bookingTypeId,
      mode,
      start,
      ...(needsConsent && consent ? { consentRecorded: true } : {}),
      ...(needsException && reason ? { exception: { reason } } : {}),
    };
    setBusy(true);
    try {
      const { data: booked, error: err, response } = await api.POST('/api/v1/staff/therapists/{therapistId}/appointments', {
        params: { path: { therapistId: OWN }, header: { 'Idempotency-Key': keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      keys.settle();
      if (leaveIfSignedOut(response.status)) return;
      if (booked) {
        onDone(booked);
        return;
      }
      const p = problemOf(err);
      if (p?.code === 'slot_taken' || p?.code === 'child_already_booked') {
        setBanner({
          title: p.code === 'slot_taken' ? 'Just taken, please choose another time' : `${client.firstName} already has a session at that time`,
          text:
            p.code === 'slot_taken'
              ? `Someone booked ${whenText(start)} a moment ago. Nothing was saved. Pick another time below.`
              : `Nothing was saved. Pick another time below.`,
        });
        setStart(null);
        setSlotTick((n) => n + 1);
      } else if (p?.code === 'rule_not_met') {
        const rules = unmetRules(p.errors);
        setUnmet(rules);
        setErrors({
          exception: data?.office
            ? 'A booking rule is not met. Choose a reason to book it as an exception, or choose another service.'
            : 'A booking rule is not met. Only the clinic office can book an exception.',
        });
        document.getElementById('bk-exception')?.scrollIntoView({ block: 'center' });
      } else if (p?.code === 'consent_required') {
        setErrors({ consent: `An online session needs ${possessive(parentFirst)} consent first.` });
      } else if (p?.errors?.[0]?.code === 'in_the_past') {
        setErrors({ time: 'That time is already over. Choose a later time.' });
      } else {
        setBanner({ title: 'The session wasn’t booked', text: refusalText(p?.code, p?.detail, 'booked') });
      }
    } catch {
      setBanner({ title: 'The session wasn’t booked', text: refusalText(undefined, undefined, 'booked') });
    } finally {
      setBusy(false);
    }
  }

  // The families to choose from: the contacts of one client, or what the search found.
  const list = contacts ?? found?.families ?? null;

  return (
    <>
      {arrived && just ? <Arrived just={just} family={arrived.family} client={arrived.client} /> : null}
      <div aria-live="assertive">
        {banner ? (
          <Banner kind="alert" title={banner.title}>
            {banner.text} <Flag kind="clinic" note="wording (§16.19)" />
          </Banner>
        ) : null}
      </div>
      <div className="bk-grid">
        <form className="card panel bk-form" onSubmit={(e) => void submit(e)} noValidate>
          {/* 1 Family */}
          <section className="bk-step" aria-labelledby="bk-family-h" id="bk-family">
            <StepHead n={1} id="bk-family-h">
              Family
            </StepHead>
            {family ? (
              <>
                <p className="bk-picked" tabIndex={-1} ref={pickedRef}>
                  <span>
                    <b>{family.name}</b>, {family.hasAccount ? 'has a portal account' : 'no portal account yet'}
                  </span>
                  <button
                    className="link-btn"
                    type="button"
                    onClick={() => {
                      focusNext.current = 'search';
                      clearFrom('family');
                      setArrived(null);
                    }}
                  >
                    Change<span className="sr"> the family</span>
                  </button>
                </p>
                {family.hasEmail ? null : (
                  <NoEmailBox title="No email on file" office={office} clientId={(client ?? family.clients[0]!).clientId} guardianId={family.guardianId}>
                    Tell this family about the booking yourself. For an online session, send them the Zoom link yourself, after the booking is confirmed.
                  </NoEmailBox>
                )}
              </>
            ) : looking ? (
              <Skeleton label="Loading the family…" />
            ) : (
              <>
                {contacts ? null : (
                  <div className="field">
                    <label htmlFor="bk-q">Parent’s or client’s name</label>
                    <input
                      className="input"
                      id="bk-q"
                      type="search"
                      autoComplete="off"
                      maxLength={80}
                      value={q}
                      aria-describedby="bk-q-hint"
                      onChange={(e) => setQ(e.target.value)}
                    />
                    <p className="hint" id="bk-q-hint">
                      Type part of a name. Only families with a client already on record are listed.
                    </p>
                  </div>
                )}
                <div aria-live="polite">
                  {found === null && !contacts ? <Skeleton label="Loading families…" /> : null}
                  {found && found.families === null && !contacts ? (
                    <LoadError title="The families didn’t load" text="Check the connection, then try again." onRetry={() => setFamilyTick((n) => n + 1)} />
                  ) : null}
                  {list && list.length === 0 ? <NoFamily searched={Boolean(found?.q)} office={office} /> : null}
                </div>
                {list && list.length > 0 ? (
                  // Each family has its own button: choosing closes the list, so it must be a press, never the
                  // arrow keys of a radio group (WCAG 3.2.2 On Input, 2.1.1 Keyboard; SKILL.md §13.1).
                  <ul className="bk-fams" aria-label="Families">
                    {list.map((f) => (
                      <li key={f.guardianId}>
                        <span className="bk-fam-who">
                          {f.name}
                          <small>
                            {f.hasAccount ? 'Has a portal account' : 'No portal account yet'}. {f.clients.length === 1 ? 'Client' : 'Clients'}:{' '}
                            {f.clients.map((c) => `${c.firstName} ${c.familyName}`).join(', ')}
                          </small>
                        </span>
                        <button className="btn btn-ghost btn-sm" type="button" onClick={() => pickFamily(f)}>
                          Choose<span className="sr"> {f.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
            <FieldError id="bk-family-err" text={errors.family ?? null} />
          </section>

          {/* 2 Client */}
          {family ? (
            <section className="bk-step" aria-labelledby="bk-client-h" id="bk-client">
              <StepHead n={2} id="bk-client-h">
                Client
              </StepHead>
              {client && family.clients.length === 1 ? (
                <p className="bk-picked">
                  <span>
                    <b>
                      {client.firstName} {client.familyName}
                    </b>
                    {ageText(client.ageMonths) ? `, ${ageText(client.ageMonths)}` : ''}
                  </span>
                </p>
              ) : (
                <fieldset className="field" aria-describedby={errors.client ? 'bk-client-err' : undefined}>
                  <legend className="sr">Client</legend>
                  <div className="radios">
                    {family.clients.map((c) => (
                      <div className="radio" key={c.clientId}>
                        <input
                          type="radio"
                          name="bk-client"
                          id={`bk-client-${c.clientId}`}
                          checked={client?.clientId === c.clientId}
                          onChange={() => {
                            clearFrom('client');
                            setClient(c);
                          }}
                        />
                        <label htmlFor={`bk-client-${c.clientId}`}>
                          <span>
                            {c.firstName} {c.familyName}
                            {ageText(c.ageMonths) ? <small>{ageText(c.ageMonths)}</small> : null}
                          </span>
                        </label>
                      </div>
                    ))}
                  </div>
                </fieldset>
              )}
              <FieldError id="bk-client-err" text={errors.client ?? null} />
            </section>
          ) : null}

          {/* 3 Service */}
          {family && client ? (
            <section className="bk-step" aria-labelledby="bk-service-h" id="bk-service">
              <StepHead n={3} id="bk-service-h">
                Service
              </StepHead>
              {!loaded ? <Skeleton label="Loading the services…" /> : null}
              {loaded && !data ? (
                <LoadError
                  title="The services didn’t load"
                  text="Check the connection, then try again. Nothing was changed."
                  onRetry={() => setServicesTick((n) => n + 1)}
                />
              ) : null}
              {data && data.services.length === 0 ? <p className="bk-none">You have no service set up that can be booked here.</p> : null}
              {data && data.services.length > 0 ? (
                <fieldset className="field" aria-describedby={errors.service ? 'bk-service-err' : undefined}>
                  <legend className="sr">Service</legend>
                  <div className="radios">
                    {data.services.map((s) => (
                      <div className="radio" key={s.bookingTypeId}>
                        <input
                          type="radio"
                          name="bk-service"
                          id={`bk-sv-${s.bookingTypeId}`}
                          checked={serviceId === s.bookingTypeId}
                          onChange={() => pickService(s)}
                        />
                        <label htmlFor={`bk-sv-${s.bookingTypeId}`}>
                          <span>
                            {s.name}
                            {s.needsPayment ? <small>Needs payment before it’s confirmed</small> : null}
                            {s.meetsRules ? null : <small>Needs an exception: a booking rule is not met for {client.firstName}</small>}
                          </span>
                        </label>
                      </div>
                    ))}
                  </div>
                  <p className="hint">
                    <Flag kind="clinic" note="which services need payment" />
                  </p>
                </fieldset>
              ) : null}
              <FieldError id="bk-service-err" text={errors.service ?? null} />

              {needsException && data ? (
                <div className="warn-box bk-over" role="group" aria-labelledby="bk-over-h" id="bk-exception">
                  <Icon name="alert" />
                  <div>
                    <h3 id="bk-over-h">{data.office ? 'Book anyway as an exception?' : 'This needs an exception'}</h3>
                    <p>
                      {unmet.length > 0 ? `Rule not met: ${listWords(unmet.map((r) => RULE_WORDS[r]))}. ` : `A booking rule is not met for ${client.firstName}. `}
                      {data.office
                        ? 'Use an exception only if the clinic agreed it, for example for a child who was already a client before the website.'
                        : 'Only the clinic office can book an exception. Choose another service, or ask the office.'}
                    </p>
                    {data.office ? (
                      <>
                        <fieldset className="field" aria-describedby={errors.exception ? 'bk-exception-err' : undefined}>
                          <legend>Reason for the exception</legend>
                          <div className="radios">
                            {EXCEPTION_REASONS.map((r) => (
                              <div className="radio" key={r.id}>
                                <input type="radio" name="bk-reason" id={`bk-reason-${r.id}`} checked={reason === r.id} onChange={() => setReason(r.id)} />
                                <label htmlFor={`bk-reason-${r.id}`}>
                                  <span>
                                    {r.label}
                                    {r.note ? <small>{r.note}</small> : null}
                                  </span>
                                </label>
                              </div>
                            ))}
                          </div>
                        </fieldset>
                        <p>
                          Saved with your name and the reason. <Flag kind="clinic" note="reason labels" />
                        </p>
                      </>
                    ) : null}
                    <FieldError id="bk-exception-err" text={errors.exception ?? null} />
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* 4 Mode and consent */}
          {service && data ? (
            <section className="bk-step" aria-labelledby="bk-mode-h" id="bk-mode">
              <StepHead n={4} id="bk-mode-h">
                Online or face-to-face
              </StepHead>
              <fieldset className="field" aria-describedby={errors.mode ? 'bk-mode-err' : undefined}>
                <legend className="sr">Online or face-to-face</legend>
                <div className="radios bk-modes">
                  {modes.map((m) => (
                    <div className="radio" key={m}>
                      <input
                        type="radio"
                        name="bk-mode"
                        id={`bk-mode-${m}`}
                        checked={mode === m}
                        onChange={() => {
                          clearFrom('mode');
                          setMode(m);
                        }}
                      />
                      <label htmlFor={`bk-mode-${m}`}>
                        <Icon name={m === 'online' ? 'video' : 'pin'} />
                        {m === 'online' ? 'Online' : 'Face-to-face'}
                      </label>
                    </div>
                  ))}
                </div>
              </fieldset>
              <FieldError id="bk-mode-err" text={errors.mode ?? null} />
              {mode === 'online' && service.consentOnFile ? (
                <p className="bk-note">
                  <Icon name="check" />
                  <span>The online-session consent is on file for {client?.firstName}.</span>
                </p>
              ) : null}
              {needsConsent && !data.consent ? (
                <p className="warn-line" id="bk-consent">
                  <Icon name="alert" />
                  <span>
                    Online sessions can’t be booked until the consent wording is approved. Choose face-to-face. <Flag kind="slp" note="consent wording" />
                  </span>
                </p>
              ) : null}
              {needsConsent && data.consent && !data.office ? (
                <p className="warn-line" id="bk-consent">
                  <Icon name="alert" />
                  <span>
                    {client?.firstName} has no online-session consent on file. Only the clinic office can record it for a parent; otherwise the parent
                    agrees in the portal.
                  </span>
                </p>
              ) : null}
              {needsConsent && data.consent && data.office ? (
                <div id="bk-consent" className="bk-consent">
                  <label className="check wide">
                    <input
                      type="checkbox"
                      checked={consent}
                      aria-describedby={errors.consent ? 'bk-consent-err' : undefined}
                      onChange={(e) => {
                        setConsent(e.target.checked);
                        if (errors.consent) setErrors({ ...errors, consent: undefined });
                      }}
                    />
                    <span>
                      I read the online-session consent to {parentFirst}, who agreed
                      <small>Saved as “recorded by staff”, version {data.consent.version}. Needed for every online booking.</small>
                    </span>
                  </label>
                  <details className="bk-details">
                    <summary>Read the consent text</summary>
                    <p className="bk-consent-text">{data.consent.text}</p>
                  </details>
                  <p className="hint">
                    <Flag kind="slp" note="consent wording" />
                  </p>
                </div>
              ) : null}
              <FieldError id="bk-consent-err" text={errors.consent ?? null} />
            </section>
          ) : null}

          {/* 5 Day and time */}
          {service && mode ? (
            <section className="bk-step" aria-labelledby="bk-time-h" id="bk-time">
              <StepHead n={5} id="bk-time-h">
                Day and time
              </StepHead>
              <TimeChoice
                key={`${service.bookingTypeId}|${mode}`}
                idp="bk-t"
                bookingTypeId={service.bookingTypeId}
                mode={mode}
                start={start}
                tick={slotTick}
                error={errors.time ?? null}
                onStart={(s) => {
                  setStart(s);
                  if (errors.time) setErrors({ ...errors, time: undefined });
                }}
              />
            </section>
          ) : null}

          {service?.needsPayment ? (
            <div className="info-box">
              <Icon name="wallet" />
              <p>
                <b>This session will wait for payment. </b>
                {family && !family.hasAccount ? (
                  <PayWithoutAccount contact={parentFirst} office={office} />
                ) : (
                  <>
                    {service.name} needs payment. After you book, {possessive(client?.firstName ?? 'the client')} session shows “Waiting for payment” until a
                    payment screenshot is added and approved. It can’t be confirmed any other way.
                  </>
                )}
              </p>
            </div>
          ) : null}

          <div className="bk-actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {service?.needsPayment ? 'Book, waiting for payment' : 'Book and confirm'}
            </button>
            <p className="hint">
              {family ? (family.hasEmail ? `${parentFirst} gets an email about this booking. ` : `No email goes out, because ${parentFirst} has none on file. `) : ''}
              The change log records that you booked it.
            </p>
          </div>
        </form>

        <aside className="bk-aside" aria-label="About booking for a family">
          <div className="card panel">
            <h2>These can’t be skipped, even with an exception</h2>
            <ul className="bk-never">
              <li>A time that is already taken in your calendar, a room or the client’s</li>
              <li>Consent for online sessions</li>
              <li>The parent–child link</li>
              <li>Payment, for services that need it</li>
            </ul>
          </div>
          <div className="info-box">
            <Icon name="wallet" />
            <p>
              <b>Payment. </b>
              {service?.needsPayment && family && !family.hasAccount ? (
                <PayWithoutAccount contact={parentFirst} office={office} />
              ) : (
                `If the service needs payment, the session waits until a payment screenshot is added and ${office ? 'you approve' : 'the clinic office approves'} it. The family can add it in the portal, or ${office ? 'you' : 'the office'} can add it for them. There is no way to confirm it without that.`
              )}
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}

// ---- screen 26: booked, with an invite code for a family that has no portal account ----

/** AF-103; AF-123 for a therapist, who can't add or approve a screenshot (SKILL.md §5.24, §5.25). */
function PayWithoutAccount({ contact, office }: { contact: string; office: boolean }) {
  if (!office) {
    return (
      <>
        This booking waits until a payment screenshot is added and the clinic office approves it. {contact} has no portal account, so the office asks for the
        screenshot and adds it. <Flag kind="clinic" note="wording" />
      </>
    );
  }
  return (
    <>
      This booking waits until a payment screenshot is added and you approve it. {contact} has no portal account, so ask for the screenshot, then add it
      yourself. <Flag kind="clinic" note="wording" />
    </>
  );
}

function Booked({ appointment: a, office, onAnother }: { appointment: StaffAppointment; office: boolean; onAnother: () => void }) {
  const seat = a.seats[0];
  const name = seat?.firstName ?? 'The client';
  const contact = firstWord(seat?.guardianName);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsEmail, setNeedsEmail] = useState(false);

  async function makeCode() {
    if (!seat) return;
    setBusy(true);
    setError(null);
    setNeedsEmail(false);
    try {
      const { data, error: err, response } = await api.POST('/api/v1/staff/guardians/{guardianId}/invite', {
        params: { path: { guardianId: seat.guardianId } },
        headers: JSON_HEADERS,
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) setCode(data);
      else {
        const p = problemOf(err);
        setNeedsEmail(p?.code === 'invite_needs_email');
        setError(
          p?.code === 'invite_needs_email'
            ? noEmailNoCode(contact)
            : p?.code === 'invite_not_possible'
              ? 'This family already has a portal account, so no code is needed.'
              : response.status === 403
                ? 'Only the clinic office can make an invite code.'
                : 'The code wasn’t made. Check your signal or Wi-Fi, then try again.',
        );
      }
    } catch {
      setError('The code wasn’t made. Check your signal or Wi-Fi, then try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bk-done">
      <Banner kind="ok" title={`Booked. ${possessive(name)} ${a.service}, ${whenText(a.start)}, ${modeWord(a.mode)}.`}>
        <p>
          Status: {seat ? seatStatusText(seat.state) : a.status}.{a.exceptions.length > 0 ? ' Booked as an exception; the reason is saved with your name.' : ''}
          {seat?.guardianHasEmail ? ` An email is on its way to ${contact}.` : ''}
        </p>
        <p className="row-actions">
          {office && seat?.state === 'waiting_for_payment' ? (
            <a className="link-btn" href={`/staff/payments/add?seat=${seat.seatId}`}>
              Add payment screenshot
            </a>
          ) : null}
          <a className="link-btn" href={calendarHref(a.start)}>
            See it in my calendar
          </a>
          <button className="link-btn" type="button" onClick={onAnother}>
            Book another
          </button>
        </p>
      </Banner>
      {seat?.guardianHasEmail === false ? (
        <NoEmailBox
          title={`${contact} has no email on file`}
          office={office}
          clientId={seat.clientId}
          guardianId={seat.guardianId}
          noCodeFor={office && !seat.guardianHasAccount ? contact : undefined}
        >
          Tell the family yourself: the day and time{seat.state === 'waiting_for_payment' ? ', and how to pay' : ''}. For an online session, send the Zoom
          link yourself, after the booking is confirmed.
        </NoEmailBox>
      ) : null}
      {/* No card without an email: no code can be made (ADR 0071). If the page can't tell (null), the server decides. */}
      {seat && !seat.guardianHasAccount && seat.guardianHasEmail !== false ? (
        <section className="card panel bk-invite" aria-labelledby="bk-invite-h">
          <h2 id="bk-invite-h">Family without a portal account?</h2>
          <p>
            {seat.guardianName ?? 'This family'} has no portal account yet. Give them an invite code so they can sign up and see this booking
            {seat.state === 'waiting_for_payment' ? ', and later upload their proof of payment' : ''}. The code works only with the email on{' '}
            {possessive(contact)} record. <Flag kind="clinic" note="wording" />
          </p>
          <div aria-live="polite">
            {code ? (
              <>
                <p className="bk-code" role="group" aria-label={`Invite code ${spellCode(code.code)}`}>
                  <span aria-hidden="true">{groupCode(code.code)}</span>
                </p>
                <p className="hint">
                  Shown only once: it is gone when you leave this page. It works until {whenText(code.expiresAt)} and stops after several wrong tries.
                  Read it out on the phone or send it on Messenger. <Flag kind="clinic" note="how codes are given out" />
                </p>
                <div className="info-box">
                  <Icon name="chat" />
                  <p>
                    <b>What to tell the family. </b>
                    “Sign up on our website with this code and the email you gave us. Then you can see your booking in the portal.” <Flag kind="clinic" note="wording" />
                  </p>
                </div>
              </>
            ) : (
              <p>
                <button className="btn btn-tonal" type="button" disabled={busy} onClick={() => void makeCode()}>
                  Make an invite code
                </button>
              </p>
            )}
          </div>
          {error ? (
            <p className="err" role="alert">
              <Icon name="alert" />
              <span>
                {error} {needsEmail ? <Flag kind="clinic" note="wording" /> : null}
              </span>
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

// ---- screens 27 and 28: move or cancel one session ----

type Loaded = StaffAppointment | 'loading' | 'missing' | 'error';

function useAppointment(ready: boolean): { id: string | null; data: Loaded; reload: () => void } {
  const query = useQuery();
  const id = query?.get('id') ?? null;
  const [got, setGot] = useState<{ key: string; data: Loaded } | null>(null);
  const [tick, setTick] = useState(0);
  const key = `${id}|${tick}`;
  useEffect(() => {
    if (!ready || !id) return;
    let live = true;
    void api
      .GET('/api/v1/staff/appointments/{appointmentId}', { params: { path: { appointmentId: id } } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setGot({ key, data: data ?? (response.status === 404 || response.status === 400 ? 'missing' : 'error') });
      })
      .catch(() => live && setGot({ key, data: 'error' }));
    return () => {
      live = false;
    };
  }, [ready, id, key]);
  const data: Loaded = query === null ? 'loading' : !id ? 'missing' : got?.key === key ? got.data : 'loading';
  return { id, data, reload: () => setTick((n) => n + 1) };
}

function sessionOwner(a: StaffAppointment): string {
  const names = a.seats.filter((s) => s.state !== 'cancelled' && s.firstName).map((s) => s.firstName!);
  return names.length > 0 ? `${possessive(listWords(names))} session` : 'this session';
}

/**
 * After the email line (spec §10.3): AF-134 for each contact and client whose link has ended, AF-105 or AF-108 for each
 * linked contact with no address, AF-129 once when the API doesn't say.
 */
function Unreached({ to, children }: { to: Reach; children: string }) {
  return (
    <>
      {to.ended.map((who) => (
        <p key={who.key} data-ended>
          {endedLine(who)} <Flag kind="clinic" note="wording" />
        </p>
      ))}
      {to.unreached.map((n) => (
        <p key={n}>
          {n} has no email on file. {children} <Flag kind="clinic" note="wording" />
        </p>
      ))}
      {to.unknown ? (
        <p>
          You can’t see whether an email reaches this family. Ask the clinic office to tell them. <Flag kind="clinic" note="wording" />
        </p>
      ) : null}
    </>
  );
}
const TELL_TIME = 'Tell the family the new time yourself.';
const TELL = 'Tell the family yourself.';

function ChangeFrame({
  title,
  sub,
  back,
  data,
  onRetry,
  children,
}: {
  title: string;
  sub: string | null;
  back: string;
  data: Loaded;
  onRetry: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <a className="link-btn bk-back" href={back}>
        <Icon name="chevl" />
        Back to the calendar
      </a>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>{title}</h1>
          {sub ? <p>{sub}</p> : null}
        </div>
      </div>
      {data === 'loading' ? <Skeleton label="Loading the session…" /> : null}
      {data === 'error' ? <LoadError title="The session didn’t load" text="Check the connection, then try again. Nothing was changed." onRetry={onRetry} /> : null}
      {data === 'missing' ? (
        <section className="card panel empty-card" aria-labelledby="gone-h">
          <h2 id="gone-h">We couldn’t find that session</h2>
          <p>Open it from your calendar and try again.</p>
          <p>
            <a className="btn btn-tonal" href="/staff/calendar">
              Open my calendar
            </a>
          </p>
        </section>
      ) : null}
      {children}
    </>
  );
}

function Closed({ a, verb }: { a: StaffAppointment; verb: 'moved' | 'cancelled' }) {
  return (
    <section className="card panel empty-card" aria-labelledby="closed-h">
      <h2 id="closed-h">This session can’t be {verb}</h2>
      <p>
        {a.status === 'cancelled'
          ? 'It is already cancelled.'
          : a.seats.some((s) => s.state === 'attended' || s.state === 'no_show')
            ? 'It is already recorded. If the record is wrong, change the record.'
            : 'It is already over.'}
      </p>
      <p>
        <a className="btn btn-tonal" href={calendarHref(a.start)}>
          See it in my calendar
        </a>
      </p>
    </section>
  );
}

export function StaffMove() {
  const session = usePrivatePage('staff');
  const { data, reload } = useAppointment(session !== null);
  const [moved, setMoved] = useState<StaffAppointment | null>(null);
  const a = typeof data === 'object' ? data : null;
  const to = byEmail((moved ?? a)?.seats ?? []);

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="staff" active="mycal" session={session}>
      <ChangeFrame
        title={a ? `Move ${sessionOwner(a)}` : 'Move a session'}
        sub={a && !moved ? `Now: ${whenRange(a.start, a.end)}, ${a.service}, ${modeWord(a.mode)}.` : null}
        back={a ? calendarHref((moved ?? a).start) : '/staff/calendar'}
        data={data}
        onRetry={reload}
      >
        {moved ? (
          <Banner kind="ok" title={`Moved. ${possessive(listWords(moved.seats.filter((s) => s.state !== 'cancelled').map((s) => s.firstName ?? 'The client')) || 'The client')} session is now ${whenRange(moved.start, moved.end)}.`}>
            {to.reached.length > 0 ? (
              <p>The status stays as it was. An email with the new time is on its way to {listWords(to.reached)}. Old reminders are cancelled.</p>
            ) : null}
            <Unreached to={to}>{TELL_TIME}</Unreached>
            <p className="row-actions">
              <a className="link-btn" href={calendarHref(moved.start)}>
                See it in my calendar
              </a>
            </p>
          </Banner>
        ) : null}
        {a && !moved && !a.canChange ? <Closed a={a} verb="moved" /> : null}
        {a && !moved && a.canChange ? <MoveForm a={a} onMoved={setMoved} /> : null}
      </ChangeFrame>
    </AppShell>
  );
}

function MoveForm({ a, onMoved }: { a: StaffAppointment; onMoved: (a: StaffAppointment) => void }) {
  const [start, setStart] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ title: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [keys] = useState(newKeys);
  const to = byEmail(a.seats);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    if (!start) {
      setError('Choose the new time.');
      return;
    }
    if (start === a.start) {
      setError('That is the time it has now. Choose another time.');
      return;
    }
    setError(null);
    setBusy(true);
    const body = { start };
    try {
      const { data, error: err, response } = await api.POST('/api/v1/staff/appointments/{appointmentId}/move', {
        params: { path: { appointmentId: a.id }, header: { 'Idempotency-Key': keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      keys.settle();
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        onMoved(data);
        return;
      }
      const p = problemOf(err);
      if (p?.code === 'slot_taken' || p?.code === 'child_already_booked') {
        setBanner({
          title: p.code === 'slot_taken' ? 'Just taken, please choose another time' : 'The client already has a session at that time',
          text: `Nothing was changed: the session is still on ${whenRange(a.start, a.end)}. Pick another time below.`,
        });
        setStart(null);
        setTick((n) => n + 1);
      } else if (p?.errors?.[0]?.code === 'in_the_past') {
        setError('That time is already over. Choose a later time.');
      } else {
        setBanner({ title: 'The session wasn’t moved', text: refusalText(p?.code, p?.detail, 'moved') });
      }
    } catch {
      setBanner({ title: 'The session wasn’t moved', text: refusalText(undefined, undefined, 'moved') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div aria-live="assertive">
        {banner ? (
          <Banner kind="alert" title={banner.title}>
            {banner.text}
          </Banner>
        ) : null}
      </div>
      <form className="card panel bk-form bk-narrow" onSubmit={(e) => void submit(e)} noValidate>
        <TimeChoice
          idp="mv-t"
          therapistId={a.therapistId}
          bookingTypeId={a.bookingTypeId}
          mode={a.mode}
          start={start}
          tick={tick}
          firstDay={dateOf(a.start)}
          error={error}
          onStart={(s) => {
            setStart(s);
            setError(null);
          }}
        />
        <div className="info-box">
          <Icon name="mail" />
          <div>
            {to.reached.length > 0 ? <p>{getEmail(to.reached)} with the new time. Old reminders are cancelled. The status stays as it is.</p> : null}
            <Unreached to={to}>{TELL_TIME}</Unreached>
          </div>
        </div>
        <div className="bk-actions row">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            Move the session
          </button>
          <a className="link-btn" href={calendarHref(a.start)}>
            Cancel<span className="sr"> the move and keep the time</span>
          </a>
        </div>
      </form>
    </>
  );
}

export function StaffCancel() {
  const session = usePrivatePage('staff');
  const { data, reload } = useAppointment(session !== null);
  const [cancelled, setCancelled] = useState<StaffAppointment | null>(null);
  const a = typeof data === 'object' ? data : null;
  // From the answer, not from what the page loaded: a link can end in between (spec §10.3).
  const to = reachOf(cancelled ? cancelledNow(a?.seats ?? [], cancelled.seats) : []);

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="staff" active="mycal" session={session}>
      <ChangeFrame
        title={a ? `Cancel ${sessionOwner(a)}` : 'Cancel a session'}
        sub={a ? `${whenRange(a.start, a.end)}, ${a.service}, ${modeWord(a.mode)}.` : null}
        back={a ? calendarHref(a.start) : '/staff/calendar'}
        data={data}
        onRetry={reload}
      >
        {cancelled ? (
          <Banner kind="ok" title="Cancelled. The time is free again.">
            {to.reached.length > 0 ? (
              <p>
                An email about this is on its way to {listWords(to.reached)}. It doesn’t give the reason. The change log records that you cancelled it, with
                the reason.
              </p>
            ) : null}
            <Unreached to={to}>{TELL}</Unreached>
            <p className="row-actions">
              <a className="link-btn" href={calendarHref(cancelled.start)}>
                Back to my calendar
              </a>
            </p>
          </Banner>
        ) : null}
        {a && !cancelled && !a.canChange ? <Closed a={a} verb="cancelled" /> : null}
        {a && !cancelled && a.canChange ? <CancelForm a={a} onCancelled={setCancelled} /> : null}
      </ChangeFrame>
    </AppShell>
  );
}

function CancelForm({ a, onCancelled }: { a: StaffAppointment; onCancelled: (a: StaffAppointment) => void }) {
  const to = byEmail(a.seats);
  const [reason, setReason] = useState<CancelReason>('parent_request');
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [keys] = useState(newKeys);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    setBusy(true);
    const body = { reason };
    try {
      const { data, error: err, response } = await api.POST('/api/v1/staff/appointments/{appointmentId}/cancel', {
        params: { path: { appointmentId: a.id }, header: { 'Idempotency-Key': keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      keys.settle();
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        onCancelled(data);
        return;
      }
      const p = problemOf(err);
      setBanner(refusalText(p?.code, p?.detail, 'cancelled'));
    } catch {
      setBanner(refusalText(undefined, undefined, 'cancelled'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div aria-live="assertive">{banner ? <Banner kind="alert" title="The session wasn’t cancelled">{banner}</Banner> : null}</div>
      <form className="card panel bk-form bk-narrow" onSubmit={(e) => void submit(e)} noValidate>
        <fieldset className="field">
          <legend>Reason</legend>
          <div className="radios">
            {CANCEL_REASONS.map((r) => (
              <div className="radio" key={r.id}>
                <input type="radio" name="cx-reason" id={`cx-${r.id}`} checked={reason === r.id} onChange={() => setReason(r.id)} />
                <label htmlFor={`cx-${r.id}`}>{r.label}</label>
              </div>
            ))}
          </div>
        </fieldset>
        <div className="info-box">
          <Icon name="mail" />
          <div>
            {to.reached.length > 0 ? (
              <p>
                {getEmail(to.reached)} about the cancellation. It doesn’t give the reason. <Flag kind="clinic" note="email wording" />
              </p>
            ) : null}
            <Unreached to={to}>{TELL}</Unreached>
          </div>
        </div>
        <div className="info-box">
          <Icon name="wallet" />
          <p>
            <b>Paid already? </b>
            Refunds happen outside the website. An approved payment can’t be undone here; cancelling the session is the fix for a mistaken approval.{' '}
            <Flag kind="open" note="§16.65" /> <Flag kind="clinic" note="refund policy" />
          </p>
        </div>
        <div className="bk-actions row">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            Cancel the session
          </button>
          <a className="link-btn" href={calendarHref(a.start)}>
            Keep it
          </a>
        </div>
      </form>
    </>
  );
}
