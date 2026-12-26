'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import {
  MODE_LABEL,
  SAVING_PAUSE_MS,
  type PortalChild,
  type PortalServices,
  type Refusal,
  type SessionMode,
  type Slot,
  bookedCase,
  bookedLine,
  childLabel,
  dayTime,
  lastBookableDay,
  lengthOf,
  lengthText,
  modesOf,
  onlyMode,
  periodText,
  possessive,
  refusalOf,
  settles,
  tickStands,
  whenLong,
} from '@/lib/parent-booking';
import { CLINIC } from '@/content/clinic';
import { manilaToday } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { StatusChip } from '../StatusChip';
import { AppShell, ShellLoading } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { leaveIfSignedOut } from '../staff/ScheduleParts';
import { ContactButtons, FreeTimes, HelpLine, Notice, StillNotWorking, type TimesShown, Track, useOnline, useTitle } from './parts';
import { type Draft, store } from './store';

// S1 Book a session, S2 Check and book, S3 Booked (design/parent-booking/spec.md §3; PRD FR-23 to FR-26, FR-30a).
// Every rule is the API's and the database's (SKILL.md §5.11-5.16, §5.20, §5.23): which children and services,
// which free times, the lengths, the window, the notice period, whether consent is needed and what the booking
// starts as. The screens only ask and say the answer. Answers between S1 and S2 live in memory (store.ts).

type Load<T> = { state: 'loading' } | { state: 'error' } | { state: 'ready'; data: T };

function OfflineLine({ online }: { online: boolean }) {
  return (
    <p className="pb-offline" role="status">
      {online ? null : (
        <>
          <Icon name="wifioff" />
          You’re offline. Your choices are still here. Book when you’re back online.
        </>
      )}
    </p>
  );
}

// ---- S1 ----

type Missing = 'child' | 'service' | 'mode' | 'time';
const MISSING_TEXT: Record<Missing, string> = {
  child: 'Choose who the session is for.',
  service: 'Choose a service.',
  mode: 'Choose online or face-to-face.',
  time: 'Choose a time.',
};

export function BookStart() {
  const session = usePrivatePage('portal');
  const router = useRouter();
  useTitle('Book a session');
  const [children, setChildren] = useState<Load<PortalChild[]>>({ state: 'loading' });
  const [childId, setChildId] = useState<string | null>(null);
  const [svcAnswer, setSvcAnswer] = useState<{ key: string; data: PortalServices | null } | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [mode, setMode] = useState<SessionMode | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [missing, setMissing] = useState<Missing | null>(null);
  const [back] = useState(() => store.back());
  const [timesKey, setTimesKey] = useState(0);
  const [live, setLive] = useState('');
  const [tries, setTries] = useState(0);
  const [svcTries, setSvcTries] = useState(0);
  const online = useOnline();
  const restored = useRef(store.draft());
  // What the free-times block shows, and for which answers (design/parent-booking/leftovers.md item 3).
  const [times, setTimes] = useState<{ key: string; shown: TimesShown } | null>(null);

  useEffect(() => {
    store.setBack(null);
    // Opened any other way than through "Just taken": the consent must be ticked again on S2.
    if (back?.refusal !== 'taken') store.setTick(null);
  }, [back]);

  useEffect(() => {
    if (!session) return;
    let on = true;
    void api
      .GET('/api/v1/portal/children')
      .then(({ data, response }) => {
        if (!on || leaveIfSignedOut(response.status)) return;
        if (!data) return setChildren({ state: 'error' });
        setChildren({ state: 'ready', data: data.children });
        const bookable = data.children.filter((c) => c.link === 'confirmed');
        // "Book for {child}" on My children opens this page with ?child=: chosen only when linked to this parent;
        // for any other ID the page opens as normal, with no hint (spec S1; SKILL.md §1.1).
        const asked = new URLSearchParams(window.location.search).get('child') ?? restored.current?.child.clientId;
        const keep = bookable.find((c) => c.clientId === asked)?.clientId ?? null;
        setChildId(keep ?? (bookable.length === 1 ? bookable[0]!.clientId : null));
      })
      .catch(() => on && setChildren({ state: 'error' }));
    return () => {
      on = false;
    };
  }, [session, tries]);

  useEffect(() => {
    if (!childId) return;
    const key = `${childId}|${svcTries}`;
    let on = true;
    void api
      .GET('/api/v1/portal/clients/{clientId}/services', { params: { path: { clientId: childId } } })
      .then(({ data, response }) => {
        if (!on || leaveIfSignedOut(response.status)) return;
        setSvcAnswer({ key, data: data ?? null });
        if (!data) return;
        const r = restored.current;
        const keep = r && r.child.clientId === childId && data.services.some((s) => s.bookingTypeId === r.service.bookingTypeId) ? r.service.bookingTypeId : null;
        const id = keep ?? (data.services.length === 1 ? data.services[0]!.bookingTypeId : null);
        setServiceId(id);
        const s = data.services.find((x) => x.bookingTypeId === id);
        const allowed = s ? modesOf(s).filter((m) => m !== 'online' || data.consent) : [];
        if (keep && r && allowed.includes(r.mode) && back?.refusal !== 'online_closed') setMode(r.mode);
        else setMode(s ? onlyMode(s, !!data.consent) : null);
        restored.current = null;
      })
      .catch(() => on && setSvcAnswer({ key, data: null }));
    return () => {
      on = false;
    };
    // `back` is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childId, svcTries]);

  // The group S2 sent the parent back to takes focus (spec S2 "Change").
  useEffect(() => {
    if (!back?.focus || back.refusal) return;
    const t = window.setTimeout(() => document.getElementById(`pb-${back.focus}`)?.focus(), 50);
    return () => window.clearTimeout(t);
  }, [back, svcAnswer]);

  const svcNow = childId && svcAnswer?.key === `${childId}|${svcTries}` ? svcAnswer : null;
  const services: Load<PortalServices> | null = !childId
    ? null
    : !svcNow
      ? { state: 'loading' }
      : svcNow.data
        ? { state: 'ready', data: svcNow.data }
        : { state: 'error' };
  const list = children.state === 'ready' ? children.data : [];
  const bookable = list.filter((c) => c.link === 'confirmed');
  const waiting = list.filter((c) => c.link === 'pending');
  const child = bookable.find((c) => c.clientId === childId) ?? null;
  const svc = services?.state === 'ready' ? services.data : null;
  const service = svc?.services.find((s) => s.bookingTypeId === serviceId) ?? null;
  const allModes = service ? modesOf(service) : [];
  const onlineClosed = !!svc && !svc.consent;
  const modes = allModes.filter((m) => m !== 'online' || !onlineClosed);
  // Online is closed and only face-to-face is left to choose (PB-07, PB-16).
  const onlyF2f = modes.length === 1 && modes[0] === 'face_to_face';
  const today = manilaToday();
  // An online-only service while online booking is closed: nothing to choose, so it is not a question (leftovers.md item 2).
  const noWayOpen = !!service && onlineClosed && service.online && modes.length === 0;
  const timesFor = child && service && mode ? `${child.clientId}|${service.bookingTypeId}|${mode}|${timesKey}` : null;
  const timesShown: TimesShown | null = timesFor ? (times?.key === timesFor ? times.shown : 'loading') : null;
  // "Continue" shows only when a free time can be chosen (leftovers.md item 3, cases a to e): never greyed out instead.
  const nothingToContinue = (!!child && !!svc && svc.services.length === 0) || noWayOpen || (timesShown !== null && timesShown !== 'times');

  function change(what: 'child' | 'service' | 'mode') {
    setSlot(null);
    setMissing(null);
    if (what === 'child') {
      setServiceId(null);
      setMode(null);
    }
    if (what === 'service') setMode(null);
    setTimesKey((k) => k + 1);
    setLive('Free times updated. Choose a time.');
  }

  function next(e: FormEvent) {
    e.preventDefault();
    // No Continue button on the page: Enter in the form does nothing.
    if (nothingToContinue) return;
    const several = (svc?.services.length ?? 0) > 1;
    const gap: Missing | null = !child ? 'child' : !service && several ? 'service' : !service || !mode ? 'mode' : !slot ? 'time' : null;
    setMissing(gap);
    if (gap) {
      window.setTimeout(() => document.getElementById(`pb-${gap}`)?.focus(), 0);
      return;
    }
    store.setDraft({ child: child!, service: service!, mode: mode!, slot: slot!, consent: svc?.consent ?? null, modes: allModes });
    router.push('/portal/book/check');
  }

  if (!session) return <ShellLoading />;

  const loadTimes = (from: string, to: string) =>
    api
      .GET('/api/v1/portal/booking/slots', {
        params: { query: { clientId: child!.clientId, bookingTypeId: service!.bookingTypeId, mode: mode!, from, to } },
      })
      .then(({ data, response }) => ({ status: response.status, slots: data ? data.slots : null }));

  const length = service ? lengthOf(service, mode) : null;
  const missingId = missing ? `pb-miss-${missing}` : undefined;

  return (
    <AppShell kind="parent" active="book" session={session}>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>Book a session</h1>
          <p>Pick a free time. You check everything before it is booked.</p>
        </div>
      </div>
      <p className="sr" role="status" aria-live="polite">
        {children.state === 'loading' ? 'Loading.' : live}
      </p>
      <div className="bk-grid pb-grid">
        <form className="card pb-card" onSubmit={next} noValidate>
          {back?.refusal === 'taken' ? (
            <Notice kind="alert" title="Just taken, please choose another time">
              <p>
                {back.taken ? dayTime(back.taken.start) : 'That time'} is no longer free, so this booking wasn’t saved. Your other answers are kept.{' '}
                <Flag kind="clinic" note="error wording" /> <Flag kind="open" note="§16.19" />
              </p>
            </Notice>
          ) : null}
          {back?.refusal === 'child' ? (
            <Notice kind="alert" title={`${back.childName} already has a session at that time`}>
              <p>Choose another time, or open your appointments to move or cancel the other one. <Flag kind="open" note="§16.25" /></p>
              <p>
                <a className="link-btn" href="/portal">
                  See my appointments
                </a>
              </p>
            </Notice>
          ) : null}
          {back?.refusal === 'online_closed' ? (
            <Notice kind="alert" icon="clock" title="Online booking isn’t open yet">
              <p>
                This booking wasn’t saved. {back.faceToFace ? 'Choose face-to-face, or message us and we’ll help.' : 'Message us and we’ll help.'}{' '}
                <Flag kind="clinic" note="error wording" />
              </p>
            </Notice>
          ) : null}
          {back?.refusal === 'not_open' ? (
            <Notice kind="alert" title="This can’t be booked here">
              <p>
                This booking wasn’t saved. Choose again, or message us and we’ll help you book. <Flag kind="clinic" note="error wording" />
              </p>
            </Notice>
          ) : null}

          {children.state === 'loading' ? (
            <div className="skel-wrap" aria-hidden="true">
              <span className="skel" />
              <span className="skel" />
            </div>
          ) : null}
          {children.state === 'error' ? (
            <Notice kind="alert" title="We couldn’t load this page">
              <p>
                Check your signal or Wi-Fi, then try again. <Flag kind="clinic" note="error wording" />
              </p>
              <p>
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => {
                    setChildren({ state: 'loading' });
                    setTries((n) => n + 1);
                  }}
                >
                  Try again
                </button>
              </p>
            </Notice>
          ) : null}

          {children.state === 'ready' && bookable.length === 0 ? (
            <div className="info-box pb-box">
              <Icon name="users" />
              <div>
                <b>No child to book for yet</b>
                <p>You can book once the clinic confirms your child.</p>
                <p>
                  <a className="link-btn" href="/portal/children">
                    See my children
                  </a>
                </p>
                {waiting.map((c) => (
                  <p key={c.clientId} className="pb-waiting">
                    {c.firstName}’s link is waiting for the clinic to confirm. <StatusChip kind="clinic" />
                  </p>
                ))}
              </div>
            </div>
          ) : null}

          {bookable.length > 0 ? (
            <fieldset className="field pb-group" aria-describedby={missing === 'child' ? missingId : undefined}>
              <legend id="pb-child" tabIndex={-1}>
                Who is the session for?
              </legend>
              {missing === 'child' ? <MissingLine id={missingId!} text={MISSING_TEXT.child} /> : null}
              <div className="pb-chips">
                {bookable.map((c) => (
                  <div className="pb-chip" key={c.clientId}>
                    <input
                      type="radio"
                      name="pb-child"
                      id={`pb-c-${c.clientId}`}
                      checked={childId === c.clientId}
                      onChange={() => {
                        setChildId(c.clientId);
                        change('child');
                      }}
                    />
                    <label htmlFor={`pb-c-${c.clientId}`}>{childLabel(c)}</label>
                  </div>
                ))}
              </div>
              {waiting.map((c) => (
                <p key={c.clientId} className="pb-waiting">
                  {c.firstName}’s link is waiting for the clinic to confirm. <StatusChip kind="clinic" />
                </p>
              ))}
              <p>
                <a className="link-btn" href="/portal/children/add">
                  Add another child
                </a>
              </p>
            </fieldset>
          ) : null}

          {bookable.length > 1 && !child ? (
            <div className="info-box pb-box">
              <Icon name="users" />
              <p>Choose who the session is for to see what you can book.</p>
            </div>
          ) : null}

          {child && services?.state === 'loading' ? (
            <div className="skel-wrap" role="status">
              <span className="sr">Loading.</span>
              <span className="skel" aria-hidden="true" />
            </div>
          ) : null}
          {child && services?.state === 'error' ? (
            <Notice kind="alert" title="We couldn’t load what you can book">
              <p>
                Check your signal or Wi-Fi, then try again. Your answers so far are kept. <Flag kind="clinic" note="error wording" />
              </p>
              <p>
                <button className="btn btn-primary" type="button" onClick={() => setSvcTries((n) => n + 1)}>
                  Try again
                </button>
              </p>
            </Notice>
          ) : null}

          {child && svc && svc.services.length === 0 ? (
            <div className="info-box pb-box">
              <Icon name="info" />
              <div>
                <b>There is nothing to book for {child.firstName} on the website right now.</b>
                <p>
                  Message us and we’ll help. <Flag kind="clinic" note="PB-52" />
                </p>
                <ContactButtons />
              </div>
            </div>
          ) : null}

          {child && svc && svc.services.length > 0 ? (
            <div className="field pb-group">
              {svc.services.length === 1 && service ? (
                <>
                  <p className="pb-label">Service</p>
                  <p>
                    <b>{service.name}</b>
                    {lengthText(service, mode) ? `, ${lengthText(service, mode)}` : ''}.{service.initialAssessment ? ` It is ${possessive(child.firstName)} first visit.` : ''}
                  </p>
                </>
              ) : (
                <fieldset className="field" aria-describedby={missing === 'service' ? missingId : undefined}>
                  <legend id="pb-service" tabIndex={-1}>
                    Service
                  </legend>
                  {missing === 'service' ? <MissingLine id={missingId!} text={MISSING_TEXT.service} flag /> : null}
                  <div className="radios">
                    {svc.services.map((s) => (
                      <div className="radio" key={s.bookingTypeId}>
                        <input
                          type="radio"
                          name="pb-service"
                          id={`pb-s-${s.bookingTypeId}`}
                          checked={serviceId === s.bookingTypeId}
                          onChange={() => {
                            setServiceId(s.bookingTypeId);
                            change('service');
                            setMode(onlyMode(s, !onlineClosed));
                          }}
                        />
                        <label htmlFor={`pb-s-${s.bookingTypeId}`}>
                          <span>
                            {s.name}
                            <small>{lengthText(s, null)}</small>
                          </span>
                        </label>
                      </div>
                    ))}
                  </div>
                </fieldset>
              )}
              {service?.initialAssessment ? (
                <details className="bk-details">
                  <summary>What is the Initial Assessment?</summary>
                  <p>
                    The first visit is a chance for the therapist to get to know your child and hear your concerns. It is not a test your child can pass or
                    fail. Afterwards, the therapist will talk with you about which service fits best. <Flag kind="slp" note="booking rules §2.7" />
                  </p>
                  <div className="pb-blush">
                    <p>
                      If a child is losing words or skills they already had, please contact us or your pediatrician promptly. <Flag kind="slp" note="§14.8; C4: inside or outside this box" />
                    </p>
                  </div>
                </details>
              ) : null}
            </div>
          ) : null}

          {/* AR-02 (design/aac-requests/spec.md): whenever a child is chosen, even with nothing to book. */}
          {child && svc ? (
            <p className="pb-aac" data-line="aac">
              Asking about{' '}
              <a className="pb-inline" href="/learn/what-is-aac" aria-label="AAC, what it means">
                AAC
              </a>
              ?{' '}
              <a className="pb-inline" href="/portal/aac/request?from=book">
                Send an AAC screening request
              </a>{' '}
              instead. <Flag kind="clinic" note="wording (design/aac-requests/spec.md AR-02)" />
            </p>
          ) : null}

          {child && service && noWayOpen ? (
            <div className="field pb-group" data-block="how">
              <dl className="pb-how">
                <dt className="pb-label" id="pb-mode" tabIndex={-1}>
                  How
                </dt>
                <dd className="pb-one-mode">
                  <Icon name="video" />
                  Online only
                </dd>
              </dl>
              <div className="info-box pb-box">
                <Icon name="info" />
                <div>
                  <b>Online booking isn’t open yet</b>
                  <p>
                    {service.name} is an online service, so it can’t be booked here yet. Message us and we’ll help.{' '}
                    <Flag kind="clinic" note="PB-06b, PB-06c" /> <Flag kind="slp" note="consent wording (§5.20)" />
                  </p>
                  <ContactButtons />
                </div>
              </div>
            </div>
          ) : null}

          {child && service && !noWayOpen ? (
            <fieldset className="field pb-group" aria-describedby={missing === 'mode' ? missingId : undefined}>
              <legend id="pb-mode" tabIndex={-1}>
                Online or face-to-face?
              </legend>
              {missing === 'mode' ? <MissingLine id={missingId!} text={onlyF2f ? 'Choose face-to-face.' : MISSING_TEXT.mode} flag={onlyF2f} /> : null}
              {service.initialAssessment ? (
                <p className="hint">
                  <Flag kind="slp" note="both modes for the Initial Assessment (booking rules §1A)" />
                </p>
              ) : null}
              {allModes.length > 1 ? (
                <div className="pb-chips">
                  {modes.map((m) => (
                    <div className="pb-chip" key={m}>
                      <input
                        type="radio"
                        name="pb-mode"
                        id={`pb-m-${m}`}
                        checked={mode === m}
                        onChange={() => {
                          setMode(m);
                          change('mode');
                        }}
                      />
                      <label htmlFor={`pb-m-${m}`}>
                        <Icon name={m === 'online' ? 'video' : 'pin'} />
                        {MODE_LABEL[m]}
                      </label>
                    </div>
                  ))}
                </div>
              ) : modes.length === 1 ? (
                <p className="pb-one-mode">
                  <Icon name={modes[0] === 'online' ? 'video' : 'pin'} />
                  {MODE_LABEL[modes[0]!]}
                </p>
              ) : null}
              {onlineClosed && service.online ? (
                <p className="pb-note">
                  <Icon name="clock" />
                  <span>
                    Online booking isn’t open yet. Choose face-to-face, or message us and we’ll help.{' '}
                    <Flag kind="clinic" note="error wording" /> <Flag kind="slp" note="consent wording (§5.20)" />
                  </span>
                </p>
              ) : null}
            </fieldset>
          ) : null}

          {child && service && !mode && modes.length > 0 ? (
            <div className="info-box pb-box">
              <Icon name="cal" />
              <p>
                {onlyF2f ? 'Choose face-to-face to see the free times.' : 'Choose online or face-to-face to see the free times.'} <Flag kind="clinic" note="wording" />
              </p>
            </div>
          ) : null}

          {child && service && mode ? (
            <section className="pb-group" aria-labelledby="pb-times-h">
              <h2 id="pb-times-h">Choose a day and time</h2>
              <p>
                {length !== null ? `Each session is ${periodText(length)}. ` : ''}Times are Philippine time.{' '}
                {service.rulesApproved ? null : <Flag kind="slp" note="length (ADR 0032), start times and buffers (§16.30)" />}
              </p>
              <span id="pb-time" tabIndex={-1} />
              {missing === 'time' ? <MissingLine id={missingId!} text={MISSING_TEXT.time} /> : null}
              <FreeTimes
                id="pb-slots"
                load={loadTimes}
                lastDay={lastBookableDay(today, service.aheadMinutes)}
                chosen={slot?.start ?? null}
                onChoose={(s) => {
                  setSlot(s);
                  setMissing(null);
                }}
                reloadKey={timesFor!}
                onState={(key, shown) => setTimes({ key, shown })}
                error={null}
                windowText={`the next ${periodText(service.aheadMinutes)}`}
                samples={false}
              />
              <p className="hint">
                You can book from {periodText(service.leadMinutes)} ahead, up to {periodText(service.aheadMinutes)} ahead. <Flag kind="clinic" note="booking rules Q15" />
              </p>
            </section>
          ) : null}

          {bookable.length > 0 && !nothingToContinue ? (
            <>
              <OfflineLine online={online} />
              <p>
                <button className="btn btn-primary pb-primary" type="submit" aria-disabled={!online || undefined} disabled={!online}>
                  Continue with the time you chose
                </button>
              </p>
            </>
          ) : null}
        </form>
        <aside className="bk-aside">
          <div className="info-box pb-box">
            <Icon name="chat" />
            <p>
              Not sure what to pick? Message us on Messenger or call. We’ll help you book. <Flag kind="clinic" />
            </p>
          </div>
        </aside>
      </div>
      <HelpLine />
    </AppShell>
  );
}

/** `flag`: a text the spec marks NEEDS CLINIC APPROVAL (PB-16, PB-17). */
function MissingLine({ id, text, flag = false }: { id: string; text: string; flag?: boolean }) {
  return (
    <p className="err" id={id}>
      <Icon name="alert" />
      <span>
        {text} {flag ? <Flag kind="clinic" note="wording" /> : null}
      </span>
    </p>
  );
}

// ---- S2 ----

/** What the consent tick on S2 is about (§5.20). */
const tickFor = (d: Draft) => ({ clientId: d.child.clientId, bookingTypeId: d.service.bookingTypeId, version: d.consent?.version ?? null });

export function BookCheck() {
  const session = usePrivatePage('portal');
  const router = useRouter();
  useTitle('Check and book');
  const [draft] = useState(() => store.draft());
  // A tick given before "Just taken" still stands, unless the child, the service or the text version changed.
  const [agreed, setAgreed] = useState(() => !!draft && tickStands(store.tick(), tickFor(draft)));
  // Taken once: leaving this page and coming back by any way but "Just taken" shows the box unticked.
  useEffect(() => store.setTick(null), []);
  const [consentError, setConsentError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ kind: Refusal; n: number } | null>(null);
  const [failures, setFailures] = useState(0);
  const [paused, setPaused] = useState(false);
  const online = useOnline();

  useEffect(() => {
    if (!draft) router.replace('/portal/book');
  }, [draft, router]);

  if (!session || !draft) return <ShellLoading />;
  const { child, service, mode, slot, consent } = draft;
  const needsConsent = mode === 'online' && !service.consentOnFile;
  const length = lengthOf(service, mode);
  const canF2f = draft.modes.includes('face_to_face');
  // PB-12 and PB-15: pressing "Book this time" again could only repeat the same refusal (SKILL.md §11.5), so the
  // button, its offline line and the "Change" links are not shown; the box's own two ways on are the only ones
  // (design/parent-booking/leftovers.md item 1).
  const deadEnd = problem?.kind === 'reused' || problem?.kind === 'not_found';

  function toS1(focus: 'child' | 'mode' | 'time', refusal: 'taken' | 'child' | 'online_closed' | 'not_open' | null = null) {
    if (refusal === 'taken' && agreed && consent) store.setTick({ clientId: child.clientId, bookingTypeId: service.bookingTypeId, version: consent.version });
    store.setBack({ focus, refusal, taken: refusal === 'taken' ? slot : null, childName: child.firstName, faceToFace: canF2f });
    router.push('/portal/book');
  }

  function startAgain() {
    store.keys.settle();
    store.setDraft(null);
  }

  function tick(on: boolean) {
    setAgreed(on);
    if (on) setConsentError(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (deadEnd) return;
    if (busy || paused || !online) return;
    if (needsConsent && !agreed) {
      setConsentError(true);
      window.setTimeout(() => document.getElementById('pb-consent')?.focus(), 0);
      return;
    }
    const answers = JSON.stringify({ c: child.clientId, s: service.bookingTypeId, m: mode, t: slot.start, v: needsConsent ? consent?.version : null });
    const key = store.keys.keyFor(answers);
    setBusy(true);
    setProblem(null);
    try {
      const { data, error, response } = await api.POST('/api/v1/portal/appointments', {
        params: { header: { 'Idempotency-Key': key } },
        body: {
          clientId: child.clientId,
          bookingTypeId: service.bookingTypeId,
          mode,
          start: slot.start,
          ...(needsConsent && consent ? { consentVersion: consent.version } : {}),
        },
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        store.keys.settle();
        store.setDraft(null);
        store.setBooked({ appointment: data, childName: child.firstName });
        router.push('/portal/book/done');
        return;
      }
      const kind = refusalOf(response.status, problemOf(error)?.code);
      if (settles(kind)) store.keys.settle();
      if (kind === 'taken' || kind === 'child') return toS1('time', kind);
      if (kind === 'online_closed') return toS1('mode', 'online_closed');
      if (kind === 'not_open') return toS1('child', 'not_open');
      // The text on this page is not the current one, or the consent on file no longer counts (PB-10): never keep
      // the tick. Also when this page has no consent block at all.
      if (kind === 'consent') tick(false);
      if (kind === 'in_progress') {
        setPaused(true);
        window.setTimeout(() => setPaused(false), SAVING_PAUSE_MS);
      }
      if (kind === 'failed') setFailures((n) => n + 1);
      setProblem({ kind, n: Date.now() });
    } catch {
      setFailures((n) => n + 1);
      setProblem({ kind: 'failed', n: Date.now() });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell kind="parent" active="book" session={session}>
      <a className="link-btn bk-back" href="/portal/book" onClick={(e) => (e.preventDefault(), toS1('time'))}>
        <Icon name="chevl" />
        Back to the free times
      </a>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>Check and book</h1>
        </div>
      </div>
      <div className="bk-grid pb-grid">
        <form className="card pb-card" onSubmit={(e) => void submit(e)} noValidate>
          <section aria-labelledby="pb-sum-h">
            <h2 id="pb-sum-h">Check your booking</h2>
            <dl className="pb-sum">
              <div>
                <dt>Child</dt>
                <dd>
                  {child.firstName}
                  {deadEnd ? null : (
                    <a className="pb-change" href="/portal/book" aria-label="Change child" onClick={(e) => (e.preventDefault(), toS1('child'))}>
                      Change
                    </a>
                  )}
                </dd>
              </div>
              <div>
                <dt>Service</dt>
                <dd>
                  {service.name}
                  {length !== null ? `, ${periodText(length)}` : ''}
                </dd>
              </div>
              <div>
                <dt>How</dt>
                <dd>
                  {MODE_LABEL[mode]}
                  {deadEnd ? null : (
                    <a className="pb-change" href="/portal/book" aria-label="Change online or face-to-face" onClick={(e) => (e.preventDefault(), toS1('mode'))}>
                      Change
                    </a>
                  )}
                </dd>
              </div>
              <div>
                <dt>When</dt>
                <dd>
                  {whenLong(slot.start, slot.end)}
                  {deadEnd ? null : (
                    <a className="pb-change" href="/portal/book" aria-label="Change day and time" onClick={(e) => (e.preventDefault(), toS1('time'))}>
                      Change
                    </a>
                  )}
                </dd>
              </div>
              <div>
                <dt>With</dt>
                <dd>
                  The clinic’s therapist <Flag kind="clinic" note="therapist name and title (§14.2-14.3)" />
                </dd>
              </div>
              {/* Left out while PB-10 shows: the API has just said that this consent doesn't count (PB-13). */}
              {mode === 'online' && !needsConsent && problem?.kind !== 'consent' ? (
                <div>
                  <dt>Consent</dt>
                  <dd>
                    We already have the consent for {possessive(child.firstName)} online sessions. <Flag kind="clinic" note="wording" />
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>

          {needsConsent ? (
            <section aria-labelledby="pb-consent-h" className="pb-consent">
              <h2 id="pb-consent-h">Consent for online sessions</h2>
              <p>Please read this before {possessive(child.firstName)} first online session.</p>
              {consent ? <p className="bk-consent-text">{consent.text}</p> : null}
              <p className="hint">
                <Flag kind="slp" note="consent text (booking rules §6, Q23)" />
              </p>
              <label className="check wide">
                <input
                  type="checkbox"
                  id="pb-consent"
                  checked={agreed}
                  aria-invalid={consentError || undefined}
                  aria-describedby={consentError ? 'pb-consent-err' : undefined}
                  onChange={(e) => tick(e.target.checked)}
                />
                <span>I have read this and I agree to online sessions for {child.firstName}.</span>
              </label>
              {consentError ? (
                <p className="err" id="pb-consent-err">
                  <Icon name="alert" />
                  <span>
                    Tick the box to agree to online sessions.
                    {canF2f ? (
                      <>
                        {' Or '}
                        <a className="pb-inline" href="/portal/book" onClick={(e) => (e.preventDefault(), toS1('mode'))}>
                          go back and choose face-to-face
                        </a>
                        .
                      </>
                    ) : null}
                  </span>
                </p>
              ) : null}
              <p className="hint">
                We save that you agreed, which version you read, and the date and time. We ask again only if this text changes. <Flag kind="open" note="§16.26" />
              </p>
            </section>
          ) : null}

          {problem?.kind === 'failed' ? (
            <Notice kind="alert" title="We couldn’t tell if your booking went through" focusKey={problem.n}>
              <p>
                The connection dropped or something went wrong on our side. Your answers are still here. Check your signal or Wi-Fi, then try again. We won’t book
                it twice. <Flag kind="clinic" note="error wording" />
              </p>
              {failures >= 2 ? <StillNotWorking /> : null}
            </Notice>
          ) : null}
          {problem?.kind === 'consent' ? (
            <Notice kind="alert" title="Please read the consent again" focusKey={problem.n}>
              <p>
                We need your agreement to the current text, so this booking wasn’t saved. Go back to the free times and choose a time, then read it here.{' '}
                <Flag kind="clinic" note="error wording" />
              </p>
              <p>
                <a className="link-btn" href="/portal/book" onClick={(e) => (e.preventDefault(), toS1('time'))}>
                  Back to the free times
                </a>
              </p>
            </Notice>
          ) : null}
          {problem?.kind === 'in_progress' ? (
            <Notice kind="alert" icon="clock" title="We’re still saving this" focusKey={problem.n}>
              <p>
                Please wait a moment. Then check your appointments before you try again, so it isn’t booked twice. <Flag kind="clinic" note="error wording" />
              </p>
              <p>
                <a className="link-btn" href="/portal">
                  See my appointments
                </a>
              </p>
            </Notice>
          ) : null}
          {problem?.kind === 'not_found' ? (
            <Notice kind="alert" title="We can’t book this here" focusKey={problem.n}>
              <p>
                Check your appointments to see what is booked, or message us and we’ll help. <Flag kind="clinic" note="error wording" />
              </p>
              <AppointmentsOrStartAgain onStartAgain={startAgain} />
            </Notice>
          ) : null}
          {problem?.kind === 'reused' ? (
            <Notice kind="alert" title="We couldn’t tell if this was saved" focusKey={problem.n}>
              <p>
                Please check your appointments first. If the booking isn’t there, start again. <Flag kind="clinic" note="error wording" />
              </p>
              <AppointmentsOrStartAgain onStartAgain={startAgain} />
            </Notice>
          ) : null}
          {problem?.kind === 'too_late' ? (
            <Notice kind="alert" title="This time can’t be booked any more" focusKey={problem.n}>
              <p>
                Go back to the free times and choose another one. <Flag kind="clinic" note="error wording" />
              </p>
            </Notice>
          ) : null}

          {deadEnd ? null : <OfflineLine online={online} />}
          <div role="status" aria-live="polite" className="sr">
            {busy ? 'Booking your time.' : ''}
          </div>
          {deadEnd ? null : (
            <p>
              <button className="btn btn-primary pb-primary" type="submit" aria-disabled={busy || paused || !online || undefined}>
                {busy ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    Booking…
                  </>
                ) : problem?.kind === 'failed' ? (
                  'Try booking again'
                ) : (
                  'Book this time'
                )}
              </button>
            </p>
          )}
        </form>
        <aside className="bk-aside">
          {service.needsPayment ? (
            <div className="info-box pb-box">
              <Icon name="wallet" />
              <p>
                <b>After you book</b> We hold this time for {child.firstName}. To confirm it, pay the {service.name} fee by GCash or bank transfer, then upload a
                screenshot here. The clinic checks it and confirms. <Flag kind="clinic" note="fee amount (§16.64)" />
              </p>
            </div>
          ) : (
            <div className="info-box pb-box">
              <Icon name="clock" />
              <p>
                <b>After you book</b>{' '}
                {service.starts === 'confirmed' ? 'Your booking is confirmed straight away. We’ll email you.' : 'The clinic checks your booking and confirms it. We’ll email you.'}{' '}
                {service.starts === 'confirmed' ? <Flag kind="clinic" note="wording" /> : null} <Flag kind="open" note="§16.24" />
              </p>
            </div>
          )}
          <div className="info-box pb-box">
            <Icon name="clock" />
            <p>
              <b>Plans change?</b> You can move or cancel here up to {periodText(service.noticeMinutes)} before the session. <Flag kind="clinic" note="FR-27" />
            </p>
          </div>
        </aside>
      </div>
      <HelpLine />
    </AppShell>
  );
}

/** The two ways on from PB-12 and PB-15. "Start again" opens S1 with nothing chosen and a new key (spec §4). */
function AppointmentsOrStartAgain({ onStartAgain }: { onStartAgain: () => void }) {
  return (
    <p className="pb-actions">
      <a className="btn btn-primary" href="/portal">
        See my appointments
      </a>
      <a className="link-btn" href="/portal/book" onClick={onStartAgain}>
        Start again
      </a>
    </p>
  );
}

// ---- S3 ----

export function BookDone() {
  const session = usePrivatePage('portal');
  const router = useRouter();
  useTitle('Booked');
  const [booked] = useState(() => store.booked());

  useEffect(() => {
    if (!booked) router.replace('/portal');
  }, [booked, router]);

  if (!session || !booked) return <ShellLoading />;
  const a = booked.appointment;
  const seat = a.seats.find((s) => s.own) ?? a.seats[0]!;
  const name = seat.firstName ?? booked.childName;
  const which = bookedCase(seat);
  const emailed = seat.emailed.includes('booked') || seat.emailed.includes('confirmed');
  const line = `${bookedLine(name, a)}${emailed ? ' We emailed you the details.' : ''}`;
  const href = `/portal/appointment?id=${a.id}`;

  return (
    <AppShell kind="parent" active="appointments" session={session}>
      <div className="phead">
        <div>
          <h1>Booked</h1>
        </div>
      </div>
      <div className="pb-narrow">
        <Notice
          kind="ok"
          title={which === 'payment' ? 'Booked. Now waiting for payment.' : which === 'clinic' ? 'Booked. Now waiting for the clinic.' : 'Booked and confirmed.'}
        >
          <p>
            {line} <span lang="fil">Salamat po!</span> <Flag kind="clinic" note="Taglish line" />
          </p>
        </Notice>
        <section className="card pb-card" aria-label={`${possessive(name)} ${a.service}`}>
          <p className="pb-chips-row">
            <StatusChip kind={which === 'payment' ? 'payment' : which === 'clinic' ? 'clinic' : 'confirmed'} />
            <StatusChip kind={a.mode === 'online' ? 'online' : 'f2f'} />
          </p>
          {which === 'payment' ? (
            <>
              <Track
                steps={[
                  { label: 'Booked', state: 'done' },
                  { label: 'Send payment proof', state: 'now' },
                  { label: 'Confirmed', state: 'later' },
                ]}
              />
              <p>
                To confirm this booking, pay the {a.service} fee by GCash or bank transfer, then upload a screenshot of your payment.{' '}
                <Flag kind="clinic" note="fee amount (§16.64)" />
              </p>
              <p className="pb-actions">
                <a className="btn btn-primary" href={`${href}#upload`}>
                  <Icon name="image" />
                  Upload payment proof
                </a>
                <a className="link-btn" href={href}>
                  See this appointment
                </a>
              </p>
              <p>
                Please upload your proof before your session. <Flag kind="open" note="§16.58" />
              </p>
              {a.mode === 'online' ? <JoinLater /> : null}
            </>
          ) : which === 'clinic' ? (
            <>
              <Track
                steps={[
                  { label: 'Booked', state: 'done' },
                  { label: 'Clinic confirms', state: 'waiting' },
                  { label: 'Confirmed', state: 'later' },
                ]}
              />
              <p>
                The clinic checks your booking and confirms it. We’ll email you. <Flag kind="clinic" note="“(waiting)” on the step above, for screen readers" />{' '}
                <Flag kind="open" note="§16.24" />
              </p>
              <p className="pb-actions">
                <a className="btn btn-primary" href={href}>
                  See this appointment
                </a>
              </p>
              {a.mode === 'online' ? <JoinLater /> : null}
            </>
          ) : (
            <>
              {a.mode === 'online' ? (
                <p>
                  Join on Zoom shows on the Appointments page shortly before the session. <Flag kind="clinic" note="JZ-51" />
                </p>
              ) : (
                <FaceToFaceWhere />
              )}
              <p className="pb-actions">
                <a className="btn btn-primary" href={href}>
                  See this appointment
                </a>
              </p>
            </>
          )}
        </section>
      </div>
      <HelpLine text="Questions about your booking?" />
    </AppShell>
  );
}

/** S3, online and not confirmed yet (design/join-session/spec.md §3 "Booked page"). */
function JoinLater() {
  return (
    <p>
      After the clinic confirms, Join on Zoom shows on the Appointments page shortly before the session. <Flag kind="clinic" note="JZ-50" />
    </p>
  );
}

export function FaceToFaceWhere() {
  return (
    <p>
      At our Binondo clinic: {CLINIC.address}.{' '}
      <a className="pb-inline" href={CLINIC.mapsUrl} target="_blank" rel="noopener noreferrer">
        Get directions
      </a>
    </p>
  );
}
