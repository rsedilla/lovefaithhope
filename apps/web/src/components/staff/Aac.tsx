'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import {
  type AacChip,
  CLOSE_REASONS,
  type CloseReason,
  METHODS,
  type OfficeAnswer,
  type StaffAacRequest,
  type StaffAacRow,
  ageWords,
  chipLabel,
  closeReasonLabel,
  languagesOf,
  linkCase,
  listOf,
  looksUnsure,
  officeAnswer,
  preferredLabel,
  preselectedMode,
} from '@/lib/aac';
import { relationshipWord } from '@/lib/children';
import { attemptKeys } from '@/lib/parent-booking';
import { type SessionMode, modeWord } from '@/lib/booking';
import { clockOf, dateOf, shortDayYear, time12, whenRange } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon, type IconName } from '../Icon';
import { AppShell, ShellLoading, isOffice } from '../account/AppShell';
import { FieldError } from '../account/Fields';
import { usePrivatePage } from '../account/PrivateGuard';
import { SendButton } from '../portal/ChildForm';
import { BackLink } from '../portal/parts';
import { Banner, TimeChoice } from './Booking';
import { LoadError, Skeleton, leaveIfSignedOut, setQuery, useQuery } from './ScheduleParts';

// AAC screening requests for the clinic office, screens 15 to 17 (design/aac-requests/spec.md §9; PRD FR-29;
// ADR 0052, ADR 0023). The API and the database decide: who may see a request (coordinator or admin, §4.2), one open
// request per child, the request's version on every action, and the booking with the request's move in one
// transaction. IDs travel in the query string (§2.4); no name is in an address, a tab title or storage. The close
// reason is shown here only; the parent never gets it (§5.31).

const LIST = '/staff/aac';
const C = ({ note = 'wording' }: { note?: string }) => <Flag kind="clinic" note={note} />;

type Tab = 'waiting' | 'booked' | 'past';
type Loaded<T> = T | 'loading' | 'error';

/** The message above the list after an answer (AR-149, AR-161, AR-161a). In memory between two pages of the app only. */
type Result =
  | { kind: 'booked'; child: string; parent: string; when: string; mode: SessionMode; payment: boolean }
  | { kind: 'closed'; child: string; parent: string; reason: CloseReason; parentSees: boolean };
let done: Result | null = null;
function takeDone(): Result | null {
  const d = done;
  done = null;
  return d;
}

const childOf = (r: Pick<StaffAacRow, 'childName' | 'childInitial'>) => `${r.childName} ${r.childInitial}.`;
const firstOf = (name: string) => name.trim().split(/\s+/)[0] ?? name;

const CHIP_ICON: Record<AacChip, IconName> = {
  new: 'info',
  contacted: 'phone',
  again: 'clock',
  booked: 'cal',
  waiting_for_payment: 'wallet',
  done: 'check',
  closed: 'info',
};

export function AacStatusChip({ chip }: { chip: AacChip }) {
  return (
    <span className={`chip-status ${chip === 'waiting_for_payment' || chip === 'again' ? 'chip-a' : 'chip-i'}`}>
      <Icon name={CHIP_ICON[chip]} />
      {chipLabel(chip)}
    </span>
  );
}

function useOfficePage(): ReturnType<typeof usePrivatePage> | 'not_office' {
  const session = usePrivatePage('staff');
  if (session && !isOffice(session)) return 'not_office';
  return session;
}

/** A therapist account has no menu item and the API refuses it (§4.2). Same words as the other office pages. */
function NotForThisAccount() {
  return (
    <section className="card panel empty-card" aria-labelledby="aac-no-h">
      <h1 id="aac-no-h" className="cl-small-h">
        You can’t do this
      </h1>
      <p>
        AAC screening requests are handled by the clinic office: the coordinator or the clinic admin. <C />
      </p>
      <p>
        <a className="btn btn-tonal" href="/staff/calendar">
          Back to my calendar
        </a>
      </p>
    </section>
  );
}

function Shell({ active = 'aac', waiting, children }: { active?: string; waiting?: number; children: (session: NonNullable<ReturnType<typeof usePrivatePage>>) => ReactNode }) {
  const session = useOfficePage();
  if (session === null) return <ShellLoading />;
  if (session === 'not_office') return <NotOffice />;
  return (
    <AppShell kind="staff" active={active} session={session} counts={waiting === undefined ? undefined : { aac: waiting }}>
      {children(session)}
    </AppShell>
  );
}

function NotOffice() {
  const session = usePrivatePage('staff');
  if (!session) return <ShellLoading />;
  return (
    <AppShell kind="staff" active="" session={session}>
      <NotForThisAccount />
    </AppShell>
  );
}

function useTitleFocus(ready: boolean) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (ready) title.current?.focus();
  }, [ready]);
  return title;
}

// ---- screen 15: the list ----

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'waiting', label: 'Waiting' },
  { id: 'booked', label: 'Booked' },
  { id: 'past', label: 'Past' },
];

export function StaffAacList() {
  const query = useQuery();
  const [waiting, setWaiting] = useState<number | undefined>(undefined);
  const [result, setResult] = useState<Result | null>(takeDone);
  const raw = query?.get('list');
  const tab: Tab = raw === 'booked' || raw === 'past' ? raw : 'waiting';
  return (
    <Shell waiting={waiting}>
      {() => (query === null ? <Skeleton label="Loading the requests." /> : <Requests tab={tab} result={result} onWaiting={setWaiting} onLeave={() => setResult(null)} />)}
    </Shell>
  );
}

function Requests({ tab, result, onWaiting, onLeave }: { tab: Tab; result: Result | null; onWaiting: (n: number) => void; onLeave: () => void }) {
  const [tries, setTries] = useState(0);
  const [got, setGot] = useState<{ key: string; data: Loaded<readonly StaffAacRow[]> } | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const title = useTitleFocus(!result);
  const key = `${tab}|${tries}`;
  useEffect(() => {
    let on = true;
    void api
      .GET('/api/v1/staff/aac-requests', { params: { query: { list: tab } } })
      .then(({ data, response }) => {
        if (!on || leaveIfSignedOut(response.status)) return;
        if (data) {
          onWaiting(data.waiting);
          setCount(data.waiting);
        }
        setGot({ key, data: data?.requests ?? 'error' });
      })
      .catch(() => on && setGot({ key, data: 'error' }));
    return () => {
      on = false;
    };
    // onWaiting is a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, key]);
  const data = got?.key === key ? got.data : 'loading';
  return (
    <>
      <div className="phead">
        <div>
          <h1 tabIndex={-1} ref={title}>
            AAC screening requests
          </h1>
          <p>
            Families asking for an AAC screening. Call or message the family, then book the screening or close the request.{tab === 'waiting' ? ' Oldest first.' : ''} <C />
          </p>
        </div>
      </div>
      {result ? <ResultBox result={result} /> : null}
      <nav className="cl-tabs" aria-label="Requests">
        {TABS.map((t) => (
          <a
            key={t.id}
            href={t.id === 'waiting' ? LIST : `${LIST}?list=${t.id}`}
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              onLeave();
              setQuery({ list: t.id === 'waiting' ? null : t.id });
            }}
          >
            {t.label}
            {t.id === 'waiting' && count ? ` ${count}` : ''}
          </a>
        ))}
      </nav>
      {data === 'loading' ? <Skeleton label="Loading the requests." /> : null}
      {data === 'error' ? <LoadError title="The list didn’t load." text=" Nothing was changed. Check the connection, then try again." onRetry={() => setTries((n) => n + 1)} /> : null}
      {typeof data === 'object' && data.length === 0 ? (
        tab === 'waiting' ? (
          <div className="info-box pb-box">
            <Icon name="check" />
            <div>
              <b>No requests waiting.</b>
              <p>
                When a family asks for an AAC screening, it shows here. <C />
              </p>
              <p>
                <a className="link-btn" href="/staff/calendar">
                  Back to my calendar
                </a>
              </p>
            </div>
          </div>
        ) : (
          <p>
            No requests here. <C />
          </p>
        )
      ) : null}
      {typeof data === 'object' && data.length > 0 ? (
        <ul className="cl-rows aac-rows">
          {data.map((r) => (
            <Row key={r.requestId} r={r} tab={tab} />
          ))}
        </ul>
      ) : null}
    </>
  );
}

function ResultBox({ result }: { result: Result }) {
  if (result.kind === 'booked') {
    return (
      <Banner kind="ok" title={`Screening booked for ${result.child}.`}>
        <p>
          {result.when}, {modeWord(result.mode)}. {result.payment ? `We’ll email ${result.parent} to pay and upload a screenshot.` : `We’ll email ${result.parent} the booking.`}{' '}
          <C />
        </p>
      </Banner>
    );
  }
  return (
    <Banner kind="ok" title="Request closed.">
      <p>
        Reason kept: {closeReasonLabel(result.reason)}.{' '}
        {result.parentSees
          ? `We’ll email ${result.parent} to sign in for an update. The email doesn’t name ${result.child} or give the reason.`
          : `${result.parent} can’t see this request, so we don’t email them.`}{' '}
        <C />
      </p>
    </Banner>
  );
}

/** AR-107: the parent no longer sees the child (case C of spec 9.1): nothing to book from here. */
function ParentCantSee() {
  return (
    <>
      The parent can’t see this request now, so it can’t be booked from here. Please close it. If the parent is now linked to another record for this
      child, book the screening for that record. <C /> <Flag kind="open" note="§16.86" />
    </>
  );
}

/** AR-125: the parent sees the child, and the link waits for the clinic (case B of spec 9.1). */
function LinkFirst({ r }: { r: Pick<StaffAacRequest, 'childName' | 'linkRequestId'> }) {
  return (
    <>
      <p>
        {r.childName} isn’t linked yet. Confirm the child link first, then book. <C />
      </p>
      {r.linkRequestId ? (
        <p>
          <a className="btn btn-primary" href={`/staff/child-links?request=${r.linkRequestId}`}>
            Open the child link
          </a>
        </p>
      ) : null}
    </>
  );
}

function Row({ r, tab }: { r: StaffAacRow; tab: Tab }) {
  const child = childOf(r);
  const parent = `${firstOf(r.parentName)}${r.relationship ? ` (${relationshipWord(r.relationship)})` : ''}`;
  return (
    <li className="card" data-request={r.requestId}>
      <span className="cl-when">
        <span>
          <b>{child}</b>
          {tab === 'waiting' ? `, ${ageWords(r)}` : ''}
        </span>
        {tab === 'waiting' && linkCase(r) === 'waiting' ? (
          <span className="aac-row-note">
            <Icon name="link" />
            <span>
              Child not linked yet. Check the child link first. <C />
            </span>
          </span>
        ) : null}
        {tab === 'waiting' && linkCase(r) === 'gone' ? (
          <span className="aac-row-note">
            <Icon name="info" />
            <span>
              <ParentCantSee />
            </span>
          </span>
        ) : null}
      </span>
      <span className="cl-when">
        <span>{parent}</span>
        {tab === 'waiting' ? (
          <span>
            Sent {shortDayYear(dateOf(r.sentAt))} · Prefers {preferredLabel(r.preferredMode).toLowerCase()}
          </span>
        ) : null}
        {tab === 'booked' && r.screening ? (
          <span>
            Screening {whenRange(r.screening.start, r.screening.end)}, {modeWord(r.screening.mode)}
          </span>
        ) : null}
      </span>
      <span className="cl-when">
        <AacStatusChip chip={r.chip} />
        {tab === 'waiting' && r.chip === 'again' && r.previousScreening ? <small>Screening {shortDayYear(dateOf(r.previousScreening))}</small> : null}
        {tab === 'past' ? <span>{r.closedAt ? shortDayYear(dateOf(r.closedAt)) : r.screening ? shortDayYear(dateOf(r.screening.start)) : ''}</span> : null}
        {tab === 'past' && r.chip === 'closed' && r.closeReason ? <span>Reason: {closeReasonLabel(r.closeReason)}</span> : null}
      </span>
      <a className="btn btn-tonal btn-sm" href={`${LIST}/request?id=${r.requestId}`} aria-label={`Open the request for ${child}`}>
        Open
      </a>
    </li>
  );
}

// ---- screen 16: one request ----

function useRequest(id: string | null): { data: Loaded<StaffAacRequest | 'missing'>; reload: () => void } {
  const [tries, setTries] = useState(0);
  const [got, setGot] = useState<{ key: string; data: Loaded<StaffAacRequest | 'missing'> } | null>(null);
  const key = `${id}|${tries}`;
  useEffect(() => {
    if (!id) return;
    let on = true;
    void api
      .GET('/api/v1/staff/aac-requests/{requestId}', { params: { path: { requestId: id } } })
      .then(({ data, error, response }) => {
        if (!on || leaveIfSignedOut(response.status)) return;
        const code = problemOf(error)?.code;
        setGot({ key, data: data ?? (response.status === 404 ? 'missing' : code === 'request_withdrawn' ? 'missing' : 'error') });
      })
      .catch(() => on && setGot({ key, data: 'error' }));
    return () => {
      on = false;
    };
  }, [id, key]);
  if (!id) return { data: 'missing', reload: () => setTries((n) => n + 1) };
  return { data: got?.key === key ? got.data : 'loading', reload: () => setTries((n) => n + 1) };
}

export function StaffAacRequestPage() {
  const query = useQuery();
  const id = query === null ? null : query.get('id');
  return <Shell>{() => (query === null ? <Skeleton label="Loading the request." /> : <RequestView id={id} />)}</Shell>;
}

/** How a request the clinic had open ended meanwhile (AR-162, AR-163). `link_ended`: withdrawn by the database when the
 * parent's link to the child ended (ADR 0055 Decision 14), not by the parent. */
type EndedKind = 'withdrawn' | 'link_ended' | 'answered';

/**
 * AR-162, AR-163, and a request that isn't there. Title AAC screening request. The `link_ended` heading ("Withdrawn when
 * {parent}'s link ended.") is new wording: NEEDS CLINIC APPROVAL (ADR 0055 Decision 14).
 */
function Ended({ kind, parent }: { kind: EndedKind | 'missing'; parent?: string }) {
  const title = useTitleFocus(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const head =
    kind === 'withdrawn'
      ? `${parent ?? 'The parent'} withdrew this request.`
      : kind === 'link_ended'
        ? `Withdrawn when ${parent ? `${parent}’s` : 'the parent’s'} link ended.`
        : kind === 'answered'
          ? 'This request already has an answer.'
          : 'We couldn’t find that request.';
  const line =
    kind === 'withdrawn' || kind === 'link_ended'
      ? 'Nothing was booked or closed, and there is nothing left to do.'
      : kind === 'answered'
        ? 'Nothing was changed just now.'
        : 'It may have been withdrawn. See the list for the latest.';
  return (
    <>
      <BackLink href={LIST}>All AAC requests</BackLink>
      <div className="phead">
        <div>
          <h1 tabIndex={-1} ref={title}>
            AAC screening request
          </h1>
        </div>
      </div>
      <div className="alert-box bk-banner" role="alert" tabIndex={-1} ref={ref}>
        <Icon name="info" />
        <div>
          <b>{head}</b>
          <p>
            {line} <C />
          </p>
          <p>
            <a className="btn btn-primary btn-sm" href={LIST}>
              All AAC requests
            </a>
          </p>
        </div>
      </div>
    </>
  );
}

function RequestView({ id }: { id: string | null }) {
  const { data, reload } = useRequest(id);
  const [ended, setEnded] = useState<EndedKind | null>(null);
  if (ended && typeof data === 'object') return <Ended kind={ended} parent={firstOf(data.parentName)} />;
  if (data === 'missing') return <Ended kind="missing" />;
  if (data === 'loading')
    return (
      <>
        <BackLink href={LIST}>All AAC requests</BackLink>
        <Skeleton label="Loading the request." />
      </>
    );
  if (data === 'error')
    return (
      <>
        <BackLink href={LIST}>All AAC requests</BackLink>
        <LoadError title="The request didn’t load." text=" Nothing was changed. Check the connection, then try again." onRetry={reload} />
      </>
    );
  return <RequestBody r={data} onEnded={setEnded} reload={reload} />;
}

type AnswersShown = Omit<StaffAacRequest['answers'], 'preferredMode'> & { preferredMode?: StaffAacRequest['answers']['preferredMode'] };

function Answers({ a }: { a: AnswersShown }) {
  return (
    <dl className="cl-dl">
      <div>
        <dt>Communicates by</dt>
        <dd>{listOf(a.communicationMethods, METHODS)}</dd>
      </div>
      <div>
        <dt>Uses a board, app or device</dt>
        <dd>{a.usesAacTool ? `Yes${a.aacToolName ? `: ${a.aacToolName}` : ''}` : 'No'}</dd>
      </div>
      {a.preferredMode ? (
        <div>
          <dt>Prefers</dt>
          <dd>{preferredLabel(a.preferredMode)}</dd>
        </div>
      ) : null}
      <div>
        <dt>Languages at home</dt>
        <dd>{languagesOf(a.homeLanguages)}</dd>
      </div>
      <div>
        <dt>Anything else</dt>
        <dd className="aac-note">{a.note ?? 'None'}</dd>
      </div>
    </dl>
  );
}

function RequestBody({ r, onEnded, reload }: { r: StaffAacRequest; onEnded: (k: EndedKind) => void; reload: () => void }) {
  const router = useRouter();
  const title = useTitleFocus(true);
  const child = childOf(r);
  const parent = firstOf(r.parentName);
  const waiting = r.status === 'submitted' || r.status === 'under_review';
  const link = linkCase(r);
  const sent = `${shortDayYear(dateOf(r.sentAt))}, ${time12(clockOf(r.sentAt))}`;
  const [chip, setChip] = useState<AacChip>(r.chip);
  const [marked, setMarked] = useState(false);
  const [problem, setProblem] = useState<{ text: 'unsure'; n: number } | null>(null);
  const [markBusy, setMarkBusy] = useState(false);
  const [reason, setReason] = useState<CloseReason | null>(null);
  const [reasonError, setReasonError] = useState(false);
  const [closeBusy, setCloseBusy] = useState(false);
  const [keys] = useState(() => ({ mark: attemptKeys(() => crypto.randomUUID()), close: attemptKeys(() => crypto.randomUUID()) }));
  const unsureRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (problem) unsureRef.current?.focus();
  }, [problem]);

  function settle(a: OfficeAnswer): boolean {
    if (a === 'withdrawn' || a === 'withdrawn_link_ended') {
      onEnded(a === 'withdrawn' ? 'withdrawn' : 'link_ended');
      return true;
    }
    if (a === 'answered') {
      onEnded('answered');
      return true;
    }
    if (a === 'not_found') {
      reload();
      return true;
    }
    setProblem((p) => ({ text: 'unsure', n: (p?.n ?? 0) + 1 }));
    return false;
  }

  async function markContacted() {
    if (markBusy) return;
    setMarkBusy(true);
    setProblem(null);
    try {
      const { data, error, response } = await api.POST('/api/v1/staff/aac-requests/{requestId}/contacted', {
        params: { path: { requestId: r.requestId }, header: { 'Idempotency-Key': keys.mark.keyFor(String(r.version)) } },
        body: { version: r.version },
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        keys.mark.settle();
        setChip('contacted');
        setMarked(true);
        return;
      }
      const a = officeAnswer(response.status, problemOf(error)?.code);
      if (a !== 'unsure') keys.mark.settle();
      settle(a);
    } catch {
      settle('unsure');
    } finally {
      setMarkBusy(false);
    }
  }

  async function close(e: FormEvent) {
    e.preventDefault();
    if (closeBusy) return;
    if (!reason) {
      setReasonError(true);
      document.getElementById(`aac-r-${CLOSE_REASONS[0]!.id}`)?.focus();
      return;
    }
    setCloseBusy(true);
    setProblem(null);
    try {
      const { data, error, response } = await api.POST('/api/v1/staff/aac-requests/{requestId}/close', {
        params: { path: { requestId: r.requestId }, header: { 'Idempotency-Key': keys.close.keyFor(`${r.version}|${reason}`) } },
        body: { version: r.version, reason },
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        keys.close.settle();
        done = { kind: 'closed', child: r.childName, parent, reason, parentSees: r.parentSees };
        router.push(LIST);
        return;
      }
      const a = officeAnswer(response.status, problemOf(error)?.code);
      if (a !== 'unsure') keys.close.settle();
      settle(a);
    } catch {
      settle('unsure');
    } finally {
      setCloseBusy(false);
    }
  }

  return (
    <>
      <BackLink href={LIST}>All AAC requests</BackLink>
      <div className="phead">
        <div>
          <h1 tabIndex={-1} ref={title}>
            AAC screening for {child}
          </h1>
          <p>
            Sent {sent} by {parent}
            {r.relationship ? ` (${relationshipWord(r.relationship)})` : ''} <AacStatusChip chip={chip} />
          </p>
          <div aria-live="polite" className="sr">
            {marked ? 'Marked as contacted.' : ''}
          </div>
        </div>
      </div>
      {problem ? (
        <div className="alert-box bk-banner" role="alert" tabIndex={-1} ref={unsureRef}>
          <Icon name="alert" />
          <div>
            <b>We couldn’t tell if your answer was saved.</b>
            <p>
              Check the connection, then try again. <C />
            </p>
          </div>
        </div>
      ) : null}
      <div className="cl-two aac-two">
        <div className="cl-stack">
          <section className="card cl-card" aria-labelledby="aac-told-h">
            <h2 id="aac-told-h">What the family told us</h2>
            <dl className="cl-dl">
              <div>
                <dt>Screening for</dt>
                <dd>
                  {r.childName}
                  {r.ageYears === null ? '' : `, age ${r.ageYears}`}, {r.ageGroup}
                </dd>
              </div>
            </dl>
            <Answers a={r.answers} />
            <p className="hint">Opening this request is recorded.</p>
            <div className="aac-safety" role="note" aria-label="If the note describes a sudden change">
              <p>
                <Icon name="alert" />
                <span>
                  <b>If the note describes a sudden change.</b> If it suggests an adult suddenly can’t speak, has slurred speech, a drooping face or arm
                  weakness, call the family now and tell them to call 911 or go to the nearest emergency room. If a child is losing words or skills they
                  already had, ask the family to contact their pediatrician promptly. <Flag kind="slp" note="AR-122" />
                </span>
              </p>
            </div>
          </section>
          <section className="card cl-card" aria-labelledby="aac-contact-h">
            <h2 id="aac-contact-h">Contact</h2>
            <dl className="cl-dl">
              <div>
                <dt>Name</dt>
                <dd>{r.parentName}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{r.email}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>
                  <Phone guardianId={r.guardianId} />
                </dd>
              </div>
            </dl>
            <p className="hint">Showing the number is recorded.</p>
          </section>
        </div>
        <div className="cl-stack">
          <section className="card cl-card" aria-labelledby="aac-act-h">
            <h2 id="aac-act-h">{waiting ? 'Answer the request' : 'This request'}</h2>
            {waiting && link === 'gone' ? (
              <p>
                <ParentCantSee />
              </p>
            ) : null}
            {waiting && link === 'waiting' ? <LinkFirst r={r} /> : null}
            {waiting && link === 'linked' ? (
              <>
                <p>
                  <a className="btn btn-primary" href={`${LIST}/book?id=${r.requestId}`}>
                    Book the screening
                  </a>
                </p>
                <p>
                  Call or message the family first to agree a time. <C />
                </p>
              </>
            ) : null}
            {waiting && chip === 'new' ? (
              <p>
                <button className="link-btn" type="button" onClick={() => void markContacted()} aria-disabled={markBusy || undefined}>
                  Mark as contacted
                </button>
              </p>
            ) : null}
            {r.status === 'scheduled' && r.screening ? (
              <>
                <p>
                  Booked for {whenRange(r.screening.start, r.screening.end)}, {modeWord(r.screening.mode)}. <C />
                </p>
                <p>
                  <a className="btn btn-tonal" href={`/staff/calendar?view=day&date=${dateOf(r.screening.start)}`}>
                    Open the appointment
                  </a>
                </p>
                <p>
                  To close this request, cancel the appointment first. The request then comes back here as waiting. <C />
                </p>
              </>
            ) : null}
            {r.status === 'completed' ? (
              <p>
                Done{r.screening ? ` ${shortDayYear(dateOf(r.screening.start))}` : ''}. <C />
              </p>
            ) : null}
            {r.status === 'declined' ? (
              <p>
                Closed {r.closedAt ? shortDayYear(dateOf(r.closedAt)) : ''}. Reason: {closeReasonLabel(r.closeReason)}. <C />
              </p>
            ) : null}
          </section>
          {waiting ? (
            <form className="card cl-card" onSubmit={close} noValidate aria-labelledby="aac-close-h">
              <h2 id="aac-close-h">Or close it, with a reason</h2>
              <fieldset className="field" aria-describedby={reasonError ? 'aac-reason-err' : undefined}>
                <legend className="sr">Reason</legend>
                <FieldError id="aac-reason-err" text={reasonError ? 'Choose a reason.' : null} />
                <div className="radios">
                  {CLOSE_REASONS.map((x) => (
                    <div className="radio" key={x.id}>
                      <input
                        type="radio"
                        name="aac-reason"
                        id={`aac-r-${x.id}`}
                        checked={reason === x.id}
                        onChange={() => {
                          setReason(x.id);
                          setReasonError(false);
                        }}
                      />
                      <label htmlFor={`aac-r-${x.id}`}>{x.label}</label>
                    </div>
                  ))}
                </div>
                <p>
                  <Flag kind="slp" note="the list, ADR 0023" />
                </p>
              </fieldset>
              <p>
                {r.parentSees
                  ? `${parent} sees only that the request is closed, never the reason. We email ${parent} to sign in for an update.`
                  : `${parent} can’t see this request, so we don’t email them. The reason stays with the clinic.`}{' '}
                <C />
              </p>
              <SendButton label="Close request" ghost busy={closeBusy} working={{ label: 'Closing…', spoken: 'Closing the request.' }} />
            </form>
          ) : null}
        </div>
      </div>
    </>
  );
}

/** AR-123: the number on the record, asked for on the press only. The API logs every look. */
function Phone({ guardianId }: { guardianId: string }) {
  const [state, setState] = useState<{ phone: string | null } | 'busy' | 'error' | null>(null);
  const shown = useRef<HTMLSpanElement>(null);
  const has = typeof state === 'object' && state !== null;
  useEffect(() => {
    if (has) shown.current?.focus();
  }, [has]);
  async function show() {
    if (state === 'busy') return;
    setState('busy');
    try {
      const { data, response } = await api.GET('/api/v1/staff/guardians/{guardianId}/phone', { params: { path: { guardianId } } });
      if (leaveIfSignedOut(response.status)) return;
      setState(data ? { phone: data.phone } : 'error');
    } catch {
      setState('error');
    }
  }
  if (has) {
    return (
      <span tabIndex={-1} ref={shown}>
        {state.phone ?? 'None'}
      </span>
    );
  }
  return (
    <span className="cl-stack">
      {state === 'error' ? (
        <span className="err" role="alert">
          <Icon name="alert" />
          <span>Nothing was changed. Check the connection, then try again.</span>
        </span>
      ) : null}
      <button className="btn btn-ghost btn-sm" type="button" onClick={() => void show()} aria-disabled={state === 'busy' || undefined}>
        <Icon name="phone" />
        Show phone number
      </button>
    </span>
  );
}

// ---- screen 17: book the screening ----

export function StaffAacBookPage() {
  const query = useQuery();
  const id = query === null ? null : query.get('id');
  return <Shell>{() => (query === null ? <Skeleton label="Loading the request." /> : <BookView id={id} />)}</Shell>;
}

function BookView({ id }: { id: string | null }) {
  const { data, reload } = useRequest(id);
  const [ended, setEnded] = useState<EndedKind | null>(null);
  if (ended && typeof data === 'object') return <Ended kind={ended} parent={firstOf(data.parentName)} />;
  if (data === 'missing') return <Ended kind="missing" />;
  if (data === 'loading') return <Skeleton label="Loading the request." />;
  if (data === 'error') return <LoadError title="The request didn’t load." text=" Nothing was changed. Check the connection, then try again." onRetry={reload} />;
  const waiting = data.status === 'submitted' || data.status === 'under_review';
  if (!waiting) return <Ended kind="answered" />;
  if (linkCase(data) !== 'linked' || !data.booking) return <CantBook r={data} />;
  return <BookForm r={data} onEnded={setEnded} onNotLinked={reload} />;
}

/** AR-154 and AR-155: the booking page of a waiting request that can't be booked now. No form. */
function CantBook({ r }: { r: StaffAacRequest }) {
  const title = useTitleFocus(true);
  const link = linkCase(r);
  return (
    <>
      <BackLink href={`${LIST}/request?id=${r.requestId}`}>{`${childOf(r)}’s request`}</BackLink>
      <div className="phead">
        <div>
          <h1 tabIndex={-1} ref={title}>
            Book {r.childName}’s AAC screening
          </h1>
        </div>
      </div>
      <section className="card cl-card" aria-label="Why it can’t be booked now">
        {link === 'gone' ? (
          <p>
            <ParentCantSee />
          </p>
        ) : link === 'waiting' ? (
          <LinkFirst r={r} />
        ) : (
          <p>
            The AAC Screening service is switched off, so this can’t be booked now. <C note="wording (AR-155)" />
          </p>
        )}
      </section>
    </>
  );
}

type BookField = 'mode' | 'time' | 'consent';
const BOOK_ID: Record<BookField, string> = { mode: 'aac-bk-mode-first', time: 'aac-bk-day', consent: 'aac-bk-consent' };

function BookForm({ r, onEnded, onNotLinked }: { r: StaffAacRequest; onEnded: (k: EndedKind) => void; onNotLinked: () => void }) {
  const router = useRouter();
  const b = r.booking!;
  const title = useTitleFocus(true);
  const child = childOf(r);
  const parent = firstOf(r.parentName);
  const onlineOpen = b.online && (b.consentOnFile || b.consent !== null);
  const modes: SessionMode[] = [...(b.online ? (['online'] as const) : []), ...(b.faceToFace ? (['face_to_face'] as const) : [])];
  const [mode, setMode] = useState<SessionMode | null>(() => {
    const m = preselectedMode(r.preferredMode, onlineOpen, b.faceToFace);
    return m ?? (modes.length === 1 && (modes[0] !== 'online' || onlineOpen) ? modes[0]! : null);
  });
  const [start, setStart] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<{ n: number; list: { id: BookField; text: string }[] }>({ n: 0, list: [] });
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ a: OfficeAnswer; n: number } | null>(null);
  const [tick, setTick] = useState(0);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (errors.n > 0) summary.current?.focus();
    // Only a press of Book moves focus; an error that goes when its field is answered doesn't.
  }, [errors.n]);
  /** An answered field loses its error, here and in the summary. */
  const answered = (...fields: BookField[]) => setErrors((c) => ({ ...c, list: c.list.filter((e) => !fields.includes(e.id)) }));
  const needsConsent = mode === 'online' && !b.consentOnFile;
  const minutes = mode === 'online' ? b.minutesOnline : mode === 'face_to_face' ? b.minutesFaceToFace : (b.minutesFaceToFace ?? b.minutesOnline);
  const length = minutes === 60 ? '1 hour' : minutes ? `${minutes} minutes` : '';
  const errorOf = (f: BookField) => errors.list.find((e) => e.id === f)?.text ?? null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const list: { id: BookField; text: string }[] = [];
    if (!mode) list.push({ id: 'mode', text: 'Choose online or face-to-face.' });
    if (!start) list.push({ id: 'time', text: 'Choose a day and time.' });
    if (needsConsent && !consent) list.push({ id: 'consent', text: `Tick the box once ${parent} has agreed. If they haven’t, choose face-to-face or book later.` });
    setErrors((c) => ({ n: c.n + 1, list }));
    if (list.length > 0 || !mode || !start) return;
    const body = { version: r.version, mode, start, ...(needsConsent && consent ? { consentRecorded: true } : {}) };
    setBusy(true);
    setAnswer(null);
    const show = (a: OfficeAnswer) => setAnswer((p) => ({ a, n: (p?.n ?? 0) + 1 }));
    try {
      const { data, error, response } = await api.POST('/api/v1/staff/aac-requests/{requestId}/book', {
        params: { path: { requestId: r.requestId }, header: { 'Idempotency-Key': keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        keys.settle();
        const s = data.screening;
        done = { kind: 'booked', child, parent, when: whenRange(s.start, s.end), mode: s.mode, payment: s.state === 'waiting_for_payment' };
        router.push(LIST);
        return;
      }
      const a = officeAnswer(response.status, problemOf(error)?.code);
      if (a !== 'unsure') keys.settle();
      if (a === 'withdrawn' || a === 'answered') return onEnded(a);
      if (a === 'withdrawn_link_ended') return onEnded('link_ended');
      if (a === 'not_linked') return onNotLinked(); // the link ended meanwhile: AR-154
      if (a === 'slot_taken') {
        setStart(null);
        setTick((n) => n + 1);
      }
      show(a);
    } catch {
      show('unsure');
    } finally {
      setBusy(false);
    }
  }

  let message: ReactNode = null;
  if (answer) {
    const [head, line] =
      answer.a === 'slot_taken'
        ? ['That time was just taken.', 'Choose another time. Nothing was booked.']
        : answer.a === 'child_busy'
          ? [`${r.childName} already has a session at that time.`, 'Choose another time. Nothing was booked.']
          : answer.a === 'consent'
            ? [`An online session needs ${parent}’s consent first.`, 'Tick the box once they have agreed, or choose face-to-face.']
            : answer.a === 'online_closed'
              ? ['Online booking isn’t open yet.', 'There is no approved consent text. Book face-to-face, or wait.']
              : looksUnsure(answer.a)
                ? ['We couldn’t tell if the screening was booked.', 'Check the connection, then try again. It won’t be booked twice.']
                : ['This wasn’t booked.', 'Nothing was booked. Check the answers, or try again.'];
    message = (
      <Banner kind="alert" title={head} key={answer.n}>
        <p>
          {line} <C />
        </p>
      </Banner>
    );
  }

  return (
    <>
      <BackLink href={`${LIST}/request?id=${r.requestId}`}>{`${child}’s request`}</BackLink>
      <div className="phead">
        <div>
          <h1 tabIndex={-1} ref={title}>
            Book {r.childName}’s AAC screening
          </h1>
          <p>
            For {parent}’s child {child}, from the request sent {shortDayYear(dateOf(r.sentAt))}. {length ? `${length}.` : ''}{' '}
            <Flag kind="slp" note="length, booking rules §1B" />
          </p>
        </div>
      </div>
      <form className="aac-book" onSubmit={submit} noValidate autoComplete="off">
        <div className="cl-stack">
          {errors.list.length > 0 ? (
            <div className="err-summary" role="alert" tabIndex={-1} ref={summary}>
              <h2>
                <Icon name="alert" />
                <span>{errors.list.length === 1 ? 'Please check 1 thing' : `Please check ${errors.list.length} things`}</span>
              </h2>
              <ul>
                {errors.list.map((e) => (
                  <li key={e.id}>
                    <a
                      href={`#${BOOK_ID[e.id]}`}
                      onClick={(ev) => {
                        ev.preventDefault();
                        document.getElementById(BOOK_ID[e.id])?.focus();
                      }}
                    >
                      {e.text}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {message}
          <div className="card cl-card">
            <fieldset className="field" aria-describedby={['aac-bk-mode-hint', errorOf('mode') ? 'aac-bk-mode-err' : ''].join(' ').trim()}>
              <legend>Online or face-to-face?</legend>
              <p className="hint" id="aac-bk-mode-hint">
                {parent} prefers {preferredLabel(r.preferredMode).toLowerCase()}.
              </p>
              <FieldError id="aac-bk-mode-err" text={errorOf('mode')} />
              <div className="radios">
                {modes.map((m, i) => {
                  const closed = m === 'online' && !onlineOpen;
                  return (
                    <div className="radio" key={m}>
                      <input
                        type="radio"
                        name="aac-bk-mode"
                        id={i === 0 ? 'aac-bk-mode-first' : `aac-bk-mode-${m}`}
                        checked={mode === m}
                        disabled={closed}
                        onChange={() => {
                          setMode(m);
                          setStart(null);
                          // Face-to-face needs no online consent, so that error goes too.
                          answered('mode', ...(m === 'face_to_face' ? (['consent'] as const) : []));
                        }}
                      />
                      <label htmlFor={i === 0 ? 'aac-bk-mode-first' : `aac-bk-mode-${m}`}>{m === 'online' ? 'Online' : 'Face-to-face'}</label>
                    </div>
                  );
                })}
              </div>
              {b.online && !onlineOpen ? (
                <p className="warn-line">
                  <Icon name="alert" />
                  <span>
                    Online booking isn’t open yet: there is no approved consent text. Book face-to-face, or wait. <Flag kind="slp" note="consent wording" />
                  </span>
                </p>
              ) : null}
            </fieldset>
            {mode ? (
              <fieldset className="field" aria-describedby={errorOf('time') ? 'aac-bk-err' : undefined}>
                <legend>Day and time</legend>
                <TimeChoice
                  key={mode}
                  idp="aac-bk"
                  bookingTypeId={b.bookingTypeId}
                  mode={mode}
                  start={start}
                  onStart={(t) => {
                    setStart(t);
                    if (t) answered('time');
                  }}
                  tick={tick}
                  error={errorOf('time')}
                />
              </fieldset>
            ) : null}
            {needsConsent && b.consent ? (
              <div className="bk-consent">
                <label className="check wide">
                  <input
                    type="checkbox"
                    id="aac-bk-consent"
                    checked={consent}
                    aria-describedby={errorOf('consent') ? 'aac-bk-consent-err' : undefined}
                    onChange={(e) => {
                      setConsent(e.target.checked);
                      if (e.target.checked) answered('consent');
                    }}
                  />
                  <span>
                    I read the online-session consent to {parent} and they agreed.
                    <small>Saved as recorded by staff, version {b.consent.version}.</small>
                  </span>
                </label>
                <FieldError id="aac-bk-consent-err" text={errorOf('consent')} />
                <details className="bk-details">
                  <summary>Read the consent text</summary>
                  <p className="bk-consent-text">{b.consent.text}</p>
                </details>
                <p className="hint">
                  <Flag kind="slp" note="consent wording" />
                </p>
              </div>
            ) : null}
          </div>
          <p className="cl-line">
            {b.needsPayment
              ? `Payment: needed. ${parent} is asked to pay and upload a screenshot. The screening is confirmed once you approve it.`
              : 'Payment: not needed for the AAC Screening (clinic setting).'}{' '}
            <C /> {b.needsPayment ? <Flag kind="open" note="S19" /> : null}
          </p>
        </div>
        <aside className="card cl-card aac-check" aria-labelledby="aac-check-h">
          <h2 id="aac-check-h">Check and book</h2>
          <dl className="cl-dl">
            <div>
              <dt>Client</dt>
              <dd>{child}</dd>
            </div>
            <div>
              <dt>Service</dt>
              <dd>AAC Screening</dd>
            </div>
            <div>
              <dt>When</dt>
              <dd>{start ? `${shortDayYear(dateOf(start))}, ${time12(clockOf(start))}` : 'Not chosen yet'}</dd>
            </div>
            <div>
              <dt>Mode</dt>
              <dd>{mode ? (mode === 'online' ? 'Online' : 'Face-to-face') : 'Not chosen yet'}</dd>
            </div>
          </dl>
          <SendButton label={answer && looksUnsure(answer.a) ? 'Try booking again' : 'Book and email the family'} busy={busy} working={{ label: 'Booking…', spoken: 'Booking the screening.' }} />
          <p>
            The request moves to Booked. {parent} gets the usual booking email and sees the screening on {r.childName}’s card. <C />
          </p>
        </aside>
      </form>
    </>
  );
}

// ---- AR-170: the request's answers on the screening appointment ----

/** Shown on the session panel of an AAC Screening. The API answers only for the signed-in therapist's own screening. */
export function FromScreeningRequest({ appointmentId }: { appointmentId: string }) {
  const [got, setGot] = useState<{ id: string; data: Loaded<(AnswersShown & { requestId?: string | null }) | 'none'> } | null>(null);
  useEffect(() => {
    let on = true;
    void api
      .GET('/api/v1/staff/appointments/{appointmentId}/aac-request', { params: { path: { appointmentId } } })
      .then(({ data, response }) => {
        if (!on || leaveIfSignedOut(response.status)) return;
        setGot({ id: appointmentId, data: data ?? (response.status === 404 ? 'none' : 'error') });
      })
      .catch(() => on && setGot({ id: appointmentId, data: 'error' }));
    return () => {
      on = false;
    };
  }, [appointmentId]);
  const data = got?.id === appointmentId ? got.data : 'loading';
  if (data === 'none') return null;
  return (
    <details className="aac-from" open>
      <summary>From the screening request</summary>
      {data === 'loading' ? <Skeleton label="Loading the request." /> : null}
      {data === 'error' ? <p>The request didn’t load. Close this and open it again.</p> : null}
      {typeof data === 'object' ? <Answers a={data} /> : null}
      {typeof data === 'object' && data.requestId ? (
        <a className="link-btn" href={`/staff/aac/request?id=${data.requestId}`}>
          Open the screening request
        </a>
      ) : null}
      <p className="hint">
        Marking it attended completes the screening. No result is recorded. <Flag kind="slp" />
      </p>
    </details>
  );
}
