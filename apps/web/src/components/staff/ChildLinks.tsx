'use client';

import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import {
  type ChildRecord,
  type FoundRecord,
  type LinkRequest,
  type LinkRequestDetail,
  type OfficeAnswer,
  REFUSE_REASONS,
  type RefuseReason,
  answerSoon,
  checkText,
  dayMonthYear,
  endReasonText,
  firstOf,
  fullName,
  officeAnswer,
  relationshipLabel,
  relationshipWord,
  sameText,
  shortChild,
  shortName,
} from '@/lib/children';
import { attemptKeys } from '@/lib/parent-booking';
import { clockOf, dateOf, shortDayYear, time12 } from '@/lib/schedule';
import { changedByParent } from '@/lib/account-details';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { StatusChip } from '../StatusChip';
import { AppShell, ShellLoading, isOffice } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { SendButton } from '../portal/ChildForm';
import { Notice } from '../portal/parts';
import { Skeleton, leaveIfSignedOut, setQuery, useQuery } from './ScheduleParts';

// Child link requests for the clinic office, screens 21 to 23 (design/staff-dashboard/child-links-spec.md; PRD FR-35;
// SKILL.md §3.22, §3.23, §4.23; ADR 0051, ADR 0023). 21 is the list; 22 is one request with no matching record; 23
// compares a request with a record. The API and the database decide: every answer names the version it was looked at,
// a link needs the confirmed identity check, and a match the office hasn't compared stops "Confirm". IDs travel in
// the query string (§2.4); no name is in an address, a tab title or storage. Matches, reasons and the check are
// never sent to the parent's side.

const PAGE = '/staff/child-links';
const TITLE = 'Child link requests, staff | Love Faith Hope';

const Words = ({ note = 'wording' }: { note?: string }) => <Flag kind="clinic" note={note} />;

type List = 'waiting' | 'not_approved';
type Loaded<T> = T | 'loading' | 'error';

/** The message above the list after an answer (CL-11 to CL-13). In memory only. */
interface Result {
  readonly kind: 'linked' | 'confirmed' | 'refused';
  readonly parent: string;
  readonly child: string;
}

export function StaffChildLinks() {
  const session = usePrivatePage('staff');
  const query = useQuery();
  const requestId = query?.get('request') ?? null;
  const recordId = query?.get('record') ?? null;
  const [result, setResult] = useState<Result | null>(null);
  const [waiting, setWaiting] = useState<number | undefined>(undefined);

  useEffect(() => {
    document.title = TITLE;
  }, []);

  if (!session || query === null) return <ShellLoading />;
  if (!isOffice(session)) {
    return (
      <AppShell kind="staff" active="" session={session}>
        <NotForThisAccount />
      </AppShell>
    );
  }

  const toList = () => {
    setResult(null);
    setQuery({ request: null, record: null, list: null });
  };
  return (
    <AppShell kind="staff" active="links" session={session} counts={waiting === undefined ? undefined : { links: waiting }}>
      {requestId ? (
        <Request
          key={requestId}
          requestId={requestId}
          recordId={recordId}
          onList={toList}
          onDone={(r) => {
            setResult(r);
            setQuery({ request: null, record: null, list: null }, true);
            window.scrollTo(0, 0);
          }}
        />
      ) : (
        <Requests
          list={query.get('list') === 'not_approved' ? 'not_approved' : 'waiting'}
          result={result}
          onWaiting={setWaiting}
          onLeave={() => setResult(null)}
        />
      )}
    </AppShell>
  );
}

/** The same words as the payment proofs page (staff-proof-upload SU-63). A therapist has no menu item either. */
function NotForThisAccount() {
  return (
    <section className="card panel empty-card" aria-labelledby="cl-no-h">
      <h1 id="cl-no-h" className="cl-small-h">
        You can’t do this
      </h1>
      <p>
        Child link requests are handled by the clinic office: the coordinator or the clinic admin. <Words />
      </p>
      <p>
        <a className="btn btn-tonal" href="/staff/calendar">
          Back to my calendar
        </a>
      </p>
    </section>
  );
}

// ---- screen 21: the list ----

const TABS: readonly { id: List; label: string }[] = [
  { id: 'waiting', label: 'Waiting' },
  { id: 'not_approved', label: 'Not approved' },
];

function Requests({ list, result, onWaiting, onLeave }: { list: List; result: Result | null; onWaiting: (n: number) => void; onLeave: () => void }) {
  const [tries, setTries] = useState(0);
  const [got, setGot] = useState<{ key: string; data: Loaded<readonly LinkRequest[]> } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const key = `${list}|${tries}`;
  // The clinic's setting (clinic_setting.link_refused_shown), from the list's own answer (CL-08, §3.23).
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    let on = true;
    void api
      .GET('/api/v1/staff/child-links', { params: { query: { list } } })
      .then(({ data, response }) => {
        if (!on || leaveIfSignedOut(response.status)) return;
        if (data) {
          onWaiting(data.waiting);
          setShown(data.refusedShownDays);
        }
        setGot({ key, data: data?.requests ?? 'error' });
      })
      .catch(() => on && setGot({ key, data: 'error' }));
    return () => {
      on = false;
    };
    // onWaiting is a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, key]);
  const focusTitle = !result;
  useEffect(() => {
    if (focusTitle) title.current?.focus();
    // Once, when the list opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = got?.key === key ? got.data : 'loading';
  return (
    <>
      <div className="phead">
        <div>
          <h1 tabIndex={-1} ref={title}>
            Child link requests
          </h1>
          <p>
            A parent added a child. Until you answer, the parent sees only what they sent. Oldest first. <Words />
          </p>
        </div>
      </div>
      {result ? <ResultBox result={result} /> : null}
      <nav className="cl-tabs" aria-label="Requests">
        {TABS.map((t) => (
          <a
            key={t.id}
            href={t.id === 'waiting' ? PAGE : `${PAGE}?list=${t.id}`}
            aria-current={list === t.id ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              onLeave();
              setQuery({ list: t.id === 'waiting' ? null : t.id });
            }}
          >
            {t.label}
          </a>
        ))}
      </nav>
      {list === 'not_approved' && shown !== null ? (
        <p className="cl-line">
          The parent sees “Not approved” for {shown === 1 ? '1 day' : `${shown} days`}, never the reason. To try again, the parent
          sends a new request. <Words />
        </p>
      ) : null}
      {data === 'loading' ? <Skeleton label="Loading the requests." /> : null}
      {data === 'error' ? <NotLoaded title="The list didn’t load" onRetry={() => setTries((n) => n + 1)} /> : null}
      {typeof data === 'object' && data.length === 0 ? (
        list === 'waiting' ? (
          <div className="info-box pb-box">
            <Icon name="check" />
            <div>
              <b>No requests waiting</b>
              <p>
                When a parent adds a child, the request shows here. <Words />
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
            No requests here. <Words />
          </p>
        )
      ) : null}
      {typeof data === 'object' && data.length > 0 ? (
        <ul className="cl-rows">
          {data.map((r) => (
            <Row key={r.requestId} r={r} />
          ))}
        </ul>
      ) : null}
    </>
  );
}

function Row({ r }: { r: LinkRequest }) {
  const soon = answerSoon(r);
  return (
    <li className="card" data-request={r.requestId}>
      <span>
        <b>{shortName(r.parentName)}</b>, {relationshipWord(r.relationship)}
      </span>
      <span>
        <b>{shortChild(r)}</b>, born {dayMonthYear(r.dateOfBirth)}
      </span>
      {r.answeredAt ? (
        <span>
          Answered {shortDayYear(dateOf(r.answeredAt))}. Reason: {r.reason ? endReasonText(r.reason) : 'Other'}
        </span>
      ) : (
        <>
          <span className="cl-when">
            <span>Sent {shortDayYear(dateOf(r.sentAt))}</span>
            {r.possibleMatch ? <StatusChip kind="match" /> : null}
            {soon ? (
              <span>
                Answer by {shortDayYear(soon)}. After that the request is deleted. <Words />
              </span>
            ) : null}
          </span>
          <a
            className="btn btn-primary btn-sm"
            href={`${PAGE}?request=${r.requestId}`}
            aria-label={`Check ${firstOf(r.parentName)}’s request for ${r.givenName}`}
            onClick={(e) => {
              e.preventDefault();
              setQuery({ request: r.requestId, record: null, list: null });
              window.scrollTo(0, 0);
            }}
          >
            Check
          </a>
        </>
      )}
    </li>
  );
}

function ResultBox({ result: { kind, parent, child } }: { result: Result }) {
  const refused = kind === 'refused';
  return (
    <div className="mc-result">
      <Notice kind="ok" title={refused ? 'Not approved' : `${child} is linked to ${parent}’s account`}>
        <p>
          {refused
            ? `We’ll email ${parent} to sign in for an update. The email doesn’t name ${child} or say what you decided.`
            : `${parent} can now see ${child}’s sessions and book. We’ll email ${parent}.${kind === 'linked' ? ` ${parent}’s own entry for ${child} is closed.` : ''}`}{' '}
          <Words />
        </p>
      </Notice>
    </div>
  );
}

/** CL-07 and CL-61. */
function NotLoaded({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div className="mc-narrow">
      <Notice kind="alert" title={title}>
        <p>
          Nothing was changed. Check the connection, then try again. <Words />
        </p>
        <p>
          <button className="btn btn-primary btn-sm" type="button" onClick={onRetry}>
            Try again
          </button>
        </p>
      </Notice>
    </div>
  );
}

// ---- one request: screens 22 and 23 ----

type Closed = 'withdrawn' | 'answered' | 'forbidden' | 'no_record' | 'error';
type Opened = { state: 'loading' } | { state: 'closed'; why: Closed } | { state: 'open'; request: LinkRequestDetail; record: ChildRecord | null };
/** Why the request is shown again: the parent changed it (CL-66), or the next record needs a look (CL-69). */
type Again = 'changed' | 'match';

function closedBy(a: OfficeAnswer): Closed {
  return a === 'withdrawn' || a === 'answered' || a === 'forbidden' || a === 'no_record' ? a : 'error';
}

async function open(requestId: string, recordId: string | null): Promise<Opened | 'left'> {
  const path = { requestId };
  const r = await api.GET('/api/v1/staff/child-links/{requestId}', { params: { path } });
  if (leaveIfSignedOut(r.response.status)) return 'left';
  if (!r.data) return { state: 'closed', why: closedBy(officeAnswer(r.response.status, problemOf(r.error)?.code)) };
  const known = recordId ? r.data.matches.find((m) => m.clientId === recordId) : undefined;
  if (!recordId || known) return { state: 'open', request: r.data, record: known ?? null };
  const c = await api.GET('/api/v1/staff/child-links/{requestId}/records/{clientId}', { params: { path: { requestId, clientId: recordId } } });
  if (leaveIfSignedOut(c.response.status)) return 'left';
  if (!c.data) return { state: 'closed', why: closedBy(officeAnswer(c.response.status, problemOf(c.error)?.code)) };
  return { state: 'open', request: r.data, record: c.data };
}

function Request({ requestId, recordId, onList, onDone }: { requestId: string; recordId: string | null; onList: () => void; onDone: (r: Result) => void }) {
  const [tries, setTries] = useState(0);
  const [again, setAgain] = useState<{ why: Again; key: string } | null>(null);
  const [got, setGot] = useState<{ key: string; opened: Opened } | null>(null);
  const [closed, setClosed] = useState<Closed | null>(null);
  // The records the office compared and said are another child, for the version it looked at (CL-53).
  const [different, setDifferent] = useState<readonly string[]>([]);
  const key = `${recordId}|${tries}`;

  useEffect(() => {
    let on = true;
    void open(requestId, recordId)
      .catch((): Opened => ({ state: 'closed', why: 'error' }))
      .then((opened) => {
        if (on && opened !== 'left') setGot({ key, opened });
      });
    return () => {
      on = false;
    };
  }, [requestId, recordId, key]);

  const opened: Opened = closed ? { state: 'closed', why: closed } : got?.key === key ? got.opened : { state: 'loading' };
  const parent = got?.opened.state === 'open' ? firstOf(got.opened.request.parentName) : null;
  const back = (
    <button className="link-btn bk-back" type="button" onClick={onList}>
      <Icon name="chevl" />
      All link requests
    </button>
  );
  function reload(why: Again | null) {
    setClosed(null);
    setAgain(why && { why, key: `${recordId}|${tries + 1}` });
    if (why === 'changed') setDifferent([]);
    setTries((n) => n + 1);
  }

  if (opened.state === 'loading') {
    return (
      <>
        {back}
        <Skeleton label="Loading the request." />
      </>
    );
  }
  if (opened.state === 'closed') {
    return (
      <>
        {back}
        <ClosedRequest why={opened.why} parent={parent} onList={onList} onRetry={() => reload(null)} />
      </>
    );
  }
  const { request } = opened;
  const left = request.matches.filter((m) => !different.includes(m.clientId));
  const shared = {
    request,
    again: again?.key === key ? again.why : null,
    onClosed: setClosed,
    onAgain: reload,
    onDone: (kind: Result['kind']) => onDone({ kind, parent: firstOf(request.parentName), child: request.givenName }),
  };
  const records = opened.record ? [opened.record] : left;
  return (
    <>
      {back}
      {records.length > 0 ? (
        <Compare
          key={`23|${key}|${records.map((r) => r.clientId).join()}`}
          {...shared}
          records={records}
          onDifferent={(id) => {
            setAgain(left.some((m) => m.clientId !== id) ? { why: 'match', key: `null|${tries}` } : null);
            setDifferent((d) => [...d, id]);
            if (recordId) setQuery({ record: null });
            window.scrollTo(0, 0);
          }}
        />
      ) : (
        <NoMatch key={`22|${key}`} {...shared} different={different} />
      )}
    </>
  );
}

/** CL-61, CL-67, CL-68: nothing can be answered here. `parent` is known only when the request was open before. */
function ClosedRequest({ why, parent, onList, onRetry }: { why: Closed; parent: string | null; onList: () => void; onRetry: () => void }) {
  if (why === 'forbidden') return <NotForThisAccount />;
  const all = (
    <p>
      <button className="btn btn-primary btn-sm" type="button" onClick={onList}>
        All link requests
      </button>
    </p>
  );
  return (
    <>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>Child link request</h1>
        </div>
      </div>
      {why === 'error' ? <NotLoaded title="The request didn’t load" onRetry={onRetry} /> : null}
      {why === 'withdrawn' ? (
        <div className="mc-narrow">
          <Notice kind="alert" icon="info" title={`${parent ?? 'The parent'} withdrew this request`}>
            <p>
              Nothing was linked, and there is nothing left to answer. <Words />
            </p>
            {all}
          </Notice>
        </div>
      ) : null}
      {why === 'no_record' ? (
        <div className="mc-narrow">
          <Notice kind="alert" icon="info" title="That record isn’t in your files">
            <p>
              <Words note="no wording in the spec yet" />
            </p>
            {all}
          </Notice>
        </div>
      ) : null}
      {why === 'answered' ? (
        <div className="mc-narrow">
          <Notice kind="alert" icon="info" title="This request already has an answer">
            <p>
              It was answered a moment ago, maybe in another tab. Nothing was changed just now. <Words />
            </p>
            {all}
          </Notice>
        </div>
      ) : null}
    </>
  );
}

interface AnswerProps {
  readonly request: LinkRequestDetail;
  readonly again: Again | null;
  readonly onClosed: (why: Closed) => void;
  readonly onAgain: (why: Again) => void;
  readonly onDone: (kind: Result['kind']) => void;
}

/** `focus`: the page opened, so its title takes focus; after an answer was refused the notice does instead. */
function Head({ request, match, focus }: { request: LinkRequestDetail; match: boolean; focus: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) title.current?.focus();
  }, [focus]);
  return (
    <div className="phead">
      <div>
        <h1 tabIndex={-1} ref={title}>
          {shortName(request.parentName)} asks to link {shortChild(request)}
        </h1>
        <div className="cl-sub">
          <span>Sent {shortDayYear(dateOf(request.sentAt))}</span>
          <StatusChip kind="you" />
          {match ? <StatusChip kind="match" /> : null}
        </div>
      </div>
    </div>
  );
}

/** CL-66: the parent changed the details after the office opened the request. */
function ChangedNotice({ parent, compare }: { parent: string; compare: boolean }) {
  return (
    <Notice kind="alert" icon="info" title={`${parent} changed the details`}>
      <p>
        {compare ? 'We’re showing the new ones. Compare them again, then tick the check again.' : 'We’re showing the new ones. Check them again.'} <Words />
      </p>
    </Notice>
  );
}

// ---- the three answers ----

type Act = 'confirm' | 'link' | 'refuse';
type Trouble = { act: Act; kind: 'unsure' | 'check' | 'linked_already'; n: number } | null;

interface Reply {
  readonly data?: unknown;
  readonly error?: unknown;
  readonly response: Response;
}

/**
 * Sends one answer. A retry after an unclear reply uses the same Idempotency-Key while the answer is unchanged
 * (spec §5). An answer given to old details is refused by the API and shown again, never applied to the new ones.
 */
function useAnswer({ onClosed, onAgain, onDone }: Pick<AnswerProps, 'onClosed' | 'onAgain' | 'onDone'>) {
  const [busy, setBusy] = useState<Act | null>(null);
  const [trouble, setTrouble] = useState<Trouble>(null);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const count = useRef(0);

  async function send(act: Act, body: unknown, call: (key: string) => Promise<Reply>): Promise<void> {
    if (busy) return;
    setBusy(act);
    setTrouble(null);
    const tell = (kind: 'unsure' | 'check' | 'linked_already') => {
      count.current += 1;
      setTrouble({ act, kind, n: count.current });
    };
    try {
      const { data, error, response } = await call(keys.keyFor(JSON.stringify([act, body])));
      if (leaveIfSignedOut(response.status)) return;
      if (data) return onDone(act === 'confirm' ? 'confirmed' : act === 'link' ? 'linked' : 'refused');
      const a = officeAnswer(response.status, problemOf(error)?.code);
      if (a !== 'unsure') keys.settle();
      if (a === 'changed' || a === 'match') onAgain(a);
      else if (a === 'unsure' || a === 'reused') tell('unsure');
      else if (a === 'check' || a === 'linked_already') tell(a);
      else onClosed(closedBy(a));
    } catch {
      tell('unsure');
    } finally {
      setBusy(null);
    }
  }
  return { busy, trouble, send, clear: () => setTrouble(null) };
}

type Answering = ReturnType<typeof useAnswer>;

/** CL-29, CL-30, CL-54, CL-65. No free text: custody details stay out of the system. */
function Refuse({ request, answering, heading }: { request: LinkRequestDetail; answering: Answering; heading: string }) {
  const parent = firstOf(request.parentName);
  const [reason, setReason] = useState<RefuseReason | null>(null);
  const [missing, setMissing] = useState(false);
  const { busy, trouble, send } = answering;
  const unsure = trouble?.act === 'refuse';

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!reason) {
      setMissing(true);
      document.getElementById(`cl-why-${REFUSE_REASONS[0]!.id}`)?.focus();
      return;
    }
    const body = { version: request.version, reason };
    void send('refuse', body, (key) =>
      api.POST('/api/v1/staff/child-links/{requestId}/refuse', {
        params: { path: { requestId: request.requestId }, header: { 'Idempotency-Key': key } },
        body,
      }),
    );
  }

  return (
    <form className="cl-stack" onSubmit={submit} noValidate>
      <h3>{heading}</h3>
      <fieldset className="cl-why" aria-describedby={missing ? 'cl-why-err' : undefined}>
        <legend>Why? Only the clinic sees this.</legend>
        {missing ? (
          <p className="err" id="cl-why-err">
            <Icon name="alert" />
            <span>Choose a reason.</span>
          </p>
        ) : null}
        {REFUSE_REASONS.map((r) => (
          <label key={r.id}>
            <input
              type="radio"
              name="cl-why"
              id={`cl-why-${r.id}`}
              checked={reason === r.id}
              onChange={() => {
                setReason(r.id);
                setMissing(false);
              }}
              aria-describedby={missing ? 'cl-why-err' : undefined}
            />
            {r.label}
          </label>
        ))}
      </fieldset>
      {unsure ? (
        <Notice kind="alert" title="We couldn’t tell if your answer was saved" focusKey={trouble.n}>
          <p>
            Check the connection, then try again. <Words />
          </p>
        </Notice>
      ) : null}
      <SendButton ghost label={unsure ? 'Try again' : 'Don’t approve'} busy={busy === 'refuse'} working={{ label: 'Saving…', spoken: 'Saving.' }} />
      <p>
        {parent} sees “Not approved”, never the reason. We email {parent} to sign in for an update. <Words note="reasons and wording" />
      </p>
    </form>
  );
}

/** CL-64, for "Confirm" and for "Link": both link the child. */
function UnsureLink({ request, n }: { request: LinkRequestDetail; n: number }) {
  return (
    <Notice kind="alert" title={`We couldn’t tell if ${request.givenName} was linked`} focusKey={n}>
      <p>
        The connection dropped or something went wrong on our side. Check the connection, then try again. {firstOf(request.parentName)} won’t be linked
        twice. <Words />
      </p>
    </Notice>
  );
}

// ---- screen 22: no match ----

function NoMatch({ request, again, different, ...on }: AnswerProps & { different: readonly string[] }) {
  const parent = firstOf(request.parentName);
  const child = request.givenName;
  const answering = useAnswer(on);
  const { busy, trouble, send } = answering;
  const unsure = trouble?.act === 'confirm';

  function confirm() {
    const body = { version: request.version, ...(different.length > 0 ? { differentFrom: [...different] } : {}) };
    void send('confirm', body, (key) =>
      api.POST('/api/v1/staff/child-links/{requestId}/confirm', {
        params: { path: { requestId: request.requestId }, header: { 'Idempotency-Key': key } },
        body,
      }),
    );
  }

  return (
    <>
      <Head request={request} match={false} focus={!again} />
      <div className="cl-stack">
        {again === 'changed' ? <ChangedNotice parent={parent} compare={false} /> : null}
        <div className="cl-two">
          <div className="cl-stack">
            <section className="card cl-card" aria-labelledby="cl-sent-h">
              <h2 id="cl-sent-h">What {parent} sent</h2>
              <dl className="cl-dl">
                <Fact term="Full name">{fullName(request)}</Fact>
                <Fact term="Nickname">{request.nickname ?? 'None'}</Fact>
                <Fact term="Birth date">{dayMonthYear(request.dateOfBirth)}</Fact>
                <Fact term={`${parent} is the child’s…`}>{relationshipLabel(request.relationship)}</Fact>
                <Fact term={`${parent}’s account`}>{account(request)}</Fact>
              </dl>
              <p>
                {different.length > 0 ? 'You said this is a different child from the one in your records.' : 'No record has this name and birth date.'} Opening
                this request is recorded. <Words />
              </p>
            </section>
            <FindRecord request={request} onClosed={on.onClosed} />
          </div>
          <section className="card cl-card" aria-labelledby="cl-answer-h">
            <h2 id="cl-answer-h">Your answer</h2>
            <div className="info-box pb-box">
              <Icon name="info" />
              <div>
                <b>
                  Check that {parent} is {child}’s parent or guardian
                </b>
                <p>
                  Whether you need proof first is still open. <Flag kind="open" note="§16.28" />
                </p>
              </div>
            </div>
            {unsure ? <UnsureLink request={request} n={trouble.n} /> : null}
            <SendButton
              label={unsure ? 'Try linking again' : `Confirm ${child}`}
              busy={busy === 'confirm'}
              working={{ label: 'Confirming…', spoken: 'Confirming.' }}
              onPress={confirm}
            />
            <p>
              {parent} can then see {child}’s sessions and book. We email {parent}. <Words />
            </p>
            <Refuse request={request} answering={answering} heading="Or don’t approve" />
          </section>
        </div>
      </div>
    </>
  );
}

const account = (r: LinkRequestDetail): string => `${r.accountEmail}${r.emailChecked ? ', email checked' : ''}`;

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

const MIN_SEARCH = 2;

/** CL-24 to CL-26. The name goes to the API only, never into the page's address. */
function FindRecord({ request, onClosed }: { request: LinkRequestDetail; onClosed: (why: Closed) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Loaded<readonly FoundRecord[]> | null>(null);

  async function find(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (name.trim().length < MIN_SEARCH) return setFound([]);
    setBusy(true);
    try {
      const { data, error, response } = await api.GET('/api/v1/staff/child-links/{requestId}/records', {
        params: { path: { requestId: request.requestId }, query: { name: name.trim() } },
      });
      if (leaveIfSignedOut(response.status)) return;
      const why = data ? null : closedBy(officeAnswer(response.status, problemOf(error)?.code));
      if (why === 'withdrawn' || why === 'answered' || why === 'forbidden') return onClosed(why);
      setFound(data?.records ?? 'error');
    } catch {
      setFound('error');
    } finally {
      setBusy(false);
    }
  }
  const list = typeof found === 'object' ? found : null;

  return (
    <section className="card cl-card" aria-labelledby="cl-find-h">
      <h2 id="cl-find-h">Know {request.givenName} under another spelling?</h2>
      <p>
        Find the record first, so you don’t make a second one. <Words />
      </p>
      <form className="cl-stack" onSubmit={(e) => void find(e)} noValidate autoComplete="off">
        <div className="field">
          <label htmlFor="cl-q">Name in your records</label>
          <input className="input" id="cl-q" type="text" maxLength={80} autoComplete="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <p>
          <button className="btn btn-ghost btn-sm" type="submit" aria-disabled={busy || undefined}>
            Find the record
          </button>
        </p>
      </form>
      <div aria-live="polite">
        {list && list.length === 0 ? (
          <p>
            No record has that name. Try the family name only. <Words />
          </p>
        ) : null}
        {list && list.length > 0 ? (
          <ul className="cl-found">
            {list.map((r) => (
              <li key={r.clientId}>
                <span>
                  <b>{fullName(r)}</b>
                  {r.dateOfBirth ? `, born ${dayMonthYear(r.dateOfBirth)}` : ''}
                </span>
                <a
                  className="btn btn-ghost btn-sm"
                  href={`${PAGE}?request=${request.requestId}&record=${r.clientId}`}
                  aria-label={`Compare ${fullName(r)}`}
                  onClick={(e) => {
                    e.preventDefault();
                    setQuery({ record: r.clientId });
                    window.scrollTo(0, 0);
                  }}
                >
                  Compare
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {found === 'error' ? <NotLoaded title="The list didn’t load" onRetry={() => void find()} /> : null}
    </section>
  );
}

// ---- screen 23: compare with a record ----

function Compare({
  request,
  again,
  records,
  onDifferent,
  ...on
}: AnswerProps & { records: readonly ChildRecord[]; onDifferent: (clientId: string) => void }) {
  const parent = firstOf(request.parentName);
  const child = request.givenName;
  const [chosen, setChosen] = useState<string | null>(records.length === 1 ? records[0]!.clientId : null);
  const record = records.find((r) => r.clientId === chosen) ?? null;
  const found = `${child} may already be in your records${records.length > 1 ? ', more than once' : ''}`;
  const foundText = (
    <p>
      Compare the two, and check who {parent} is before you link. {parent} hasn’t been told that you have a record. <Words />
    </p>
  );

  return (
    <>
      <Head request={request} match focus={!again} />
      <div className="cl-stack">
        {again === 'changed' ? <ChangedNotice parent={parent} compare /> : null}
        {again === 'match' ? (
          <Notice kind="alert" title={found}>
            {foundText}
          </Notice>
        ) : null}
        {again ? null : (
          <div className="alert-box cl-flat">
            <Icon name="alert" />
            <div>
              <b>{found}</b>
              {foundText}
            </div>
          </div>
        )}
        {records.length > 1 ? (
          <>
            <fieldset className="card cl-why cl-pick">
              <legend>Which record do you want to compare?</legend>
              {records.map((r) => (
                <label key={r.clientId}>
                  <input type="radio" name="cl-record" checked={chosen === r.clientId} onChange={() => setChosen(r.clientId)} />
                  <span>
                    {fullName(r)}
                    {r.dateOfBirth ? `, born ${dayMonthYear(r.dateOfBirth)}` : ''}.{r.parents.length > 0 ? ` Parent: ${r.parents.map((p) => p.name).join(', ')}` : ''}
                  </span>
                </label>
              ))}
            </fieldset>
            {record ? null : (
              <p>
                Choose a record to see it next to what {parent} sent. <Words />
              </p>
            )}
          </>
        ) : null}
        {record ? <CompareOne key={record.clientId} request={request} record={record} onDifferent={onDifferent} {...on} /> : null}
      </div>
    </>
  );
}

function CompareOne({
  request,
  record,
  onDifferent,
  ...on
}: Omit<AnswerProps, 'again'> & { record: ChildRecord; onDifferent: (clientId: string) => void }) {
  const parent = firstOf(request.parentName);
  const child = request.givenName;
  const answering = useAnswer(on);
  const { busy, trouble, send, clear } = answering;
  const [ticked, setTicked] = useState(false);
  const [untick, setUntick] = useState(false);
  const linkTrouble = trouble?.act === 'link' ? trouble : null;
  const unsure = linkTrouble?.kind === 'unsure';
  const needsTick = untick || linkTrouble?.kind === 'check';

  function link() {
    if (busy) return;
    if (!ticked) {
      setUntick(true);
      document.getElementById('cl-check')?.focus();
      return;
    }
    const body = { version: request.version, clientId: record.clientId, identityChecked: true };
    void send('link', body, (key) =>
      api.POST('/api/v1/staff/child-links/{requestId}/link', {
        params: { path: { requestId: request.requestId }, header: { 'Idempotency-Key': key } },
        body,
      }),
    );
  }

  return (
    <div className="cl-two">
      <div className="cl-stack">
        <section className="card cl-card" aria-labelledby="cl-compare-h">
          <h2 id="cl-compare-h">1. Compare</h2>
          <Table request={request} record={record} parent={parent} />
          <dl className="cl-dl">
            <Fact term={`${parent}’s account`}>{account(request)}</Fact>
            <Fact term={`${parent}’s earlier links to ${child}`}>
              {record.earlierLinks.length === 0 ? 'None' : record.earlierLinks.map((l) => `Ended ${shortDayYear(dateOf(l.endedAt))}`).join('. ')}
            </Fact>
            <Fact term="Sessions in your record">
              {record.sessionsDone} done.
              {record.nextSession ? ` Next: ${shortDayYear(dateOf(record.nextSession))}, ${time12(clockOf(record.nextSession))}` : ''}
            </Fact>
          </dl>
          {record.earlierLinks.length > 0 ? (
            <div className="alert-box cl-flat">
              <Icon name="alert" />
              <div>
                <b>
                  {parent}’s link to {child} was ended before
                </b>
                {record.earlierLinks.map((l) => (
                  <p key={l.endedAt}>
                    {shortDayYear(dateOf(l.endedAt))}. Reason: {endReasonText(l.reason)}.
                  </p>
                ))}
                <p>
                  Don’t link again unless you are sure this has changed. <Words />
                </p>
              </div>
            </div>
          ) : null}
        </section>
        <section className="card cl-card" aria-labelledby="cl-who-h">
          <h2 id="cl-who-h">2. Check who {parent} is</h2>
          <p>
            Use a number already in {child}’s record, not one {parent} gives you now. <Flag kind="open" note="§16.84: how the clinic checks" />
          </p>
          {record.parents.map((p) => (
            <Phone key={p.guardianId} guardianId={p.guardianId} name={p.name} />
          ))}
          <p>Looking at the number is recorded.</p>
        </section>
      </div>
      <section className="card cl-card" aria-labelledby="cl-answer-h">
        <h2 id="cl-answer-h">3. Your answer</h2>
        <div className="info-box pb-box">
          <Icon name="alert" />
          <div>
            <b>Not sure? Don’t link</b>
            <p>
              A wrong link shows {child}’s sessions to the wrong person. Leave the request waiting until you have checked. <Words />
            </p>
          </div>
        </div>
        {needsTick ? (
          <p className="err" id="cl-check-err">
            <Icon name="alert" />
            <span>Tick the box once you have checked. If you haven’t, leave the request waiting.</span>
          </p>
        ) : null}
        <label className="cl-tick" data-wrong={needsTick || undefined}>
          <input
            type="checkbox"
            id="cl-check"
            checked={ticked}
            onChange={(e) => {
              setTicked(e.target.checked);
              setUntick(false);
              clear();
            }}
            aria-invalid={needsTick || undefined}
            aria-describedby={needsTick ? 'cl-check-err' : undefined}
          />
          <span>{checkText(request.parentName, child, request.relationship)}</span>
        </label>
        <p>
          We keep your name, the time, and that you confirmed this. <Words />
        </p>
        {unsure ? <UnsureLink request={request} n={linkTrouble.n} /> : null}
        {linkTrouble?.kind === 'linked_already' ? (
          <Notice kind="alert" icon="info" title="This parent is already linked to that child." focusKey={linkTrouble.n}>
            <p>
              Nothing was changed. <Words note="no wording in the spec yet" />
            </p>
          </Notice>
        ) : null}
        <SendButton
          label={unsure ? 'Try linking again' : `Link ${child} to ${parent}’s account`}
          busy={busy === 'link'}
          working={{ label: 'Linking…', spoken: 'Linking.' }}
          onPress={link}
        />
        <p>
          {parent} will see {child}’s details and sessions from your record, past ones too, and can book. Our email doesn’t say you already had a record.{' '}
          <Words />
        </p>
        <details className="bk-details">
          <summary>Don’t link: other answers</summary>
          <div className="cl-stack">
            <div>
              <h3>It’s a different child</h3>
              <p>
                Same name and birth date, but not the same child. This makes a new record. <Words />
              </p>
              <button className="link-btn" type="button" onClick={() => onDifferent(record.clientId)}>
                Check as a new child
              </button>
            </div>
            <Refuse request={request} answering={answering} heading="Don’t approve" />
          </div>
        </details>
      </section>
    </div>
  );
}

/** CL-43. Exact text, ignoring capitals and extra spaces; "Family" has no verdict. */
function Table({ request, record, parent }: { request: LinkRequestDetail; record: ChildRecord; parent: string }) {
  const none = (s: string | null) => s ?? 'None';
  const row = (name: string, sent: ReactNode, held: ReactNode, same?: boolean) => (
    <tr role="row">
      <th scope="row" role="rowheader">
        {name}
        {same === undefined ? null : <StatusChip kind={same ? 'same' : 'different'} />}
      </th>
      <td role="cell">{sent}</td>
      <td role="cell">{held}</td>
    </tr>
  );
  return (
    <table className="cl-cmp" role="table" aria-labelledby="cl-compare-h">
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader">
            Detail
          </th>
          <th scope="col" role="columnheader">
            {parent} sent
          </th>
          <th scope="col" role="columnheader">
            Your record
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {row('Full name', fullName(request), fullName(record), sameText(fullName(request), fullName(record)))}
        {row('Nickname', none(request.nickname), none(record.nickname), sameText(request.nickname, record.nickname))}
        {row('Birth date', dayMonthYear(request.dateOfBirth), none(dayMonthYear(record.dateOfBirth)), request.dateOfBirth === record.dateOfBirth)}
        {row(
          'Family',
          `${request.parentName}, ${relationshipWord(request.relationship)}`,
          record.parents.length === 0
            ? 'None'
            : record.parents.map((p) => (
                <span className="cl-person" key={p.guardianId}>
                  {p.name}, {relationshipWord(p.relationship)}
                </span>
              )),
        )}
      </tbody>
    </table>
  );
}

/** CL-46: the number on the record, asked for on the press only. The API logs every look. */
function Phone({ guardianId, name }: { guardianId: string; name: string }) {
  const [state, setState] = useState<{ phone: string | null; phoneChangedAt: string | null } | 'busy' | 'error' | null>(null);
  const shown = useRef<HTMLParagraphElement>(null);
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
      setState(data ? { phone: data.phone, phoneChangedAt: data.phoneChangedAt ?? null } : 'error');
    } catch {
      setState('error');
    }
  }

  if (has) {
    return (
      <p className="cl-phone" tabIndex={-1} ref={shown}>
        {name}: <b>{state.phone ?? 'None'}</b>
        {state.phoneChangedAt ? (
          <>
            {' '}
            <span className="chip-status chip-a ad-chip">
              <Icon name="clock" />
              {changedByParent(state.phoneChangedAt)}
            </span>{' '}
            <Flag kind="open" note="§16.84, §16.90 K3" />
          </>
        ) : null}
      </p>
    );
  }
  return (
    <div className="cl-stack">
      {state === 'error' ? (
        <p className="err" role="alert">
          <Icon name="alert" />
          <span>Nothing was changed. Check the connection, then try again.</span>
        </p>
      ) : null}
      <p>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => void show()} aria-disabled={state === 'busy' || undefined}>
          <Icon name="phone" />
          Show {firstOf(name)}’s number
        </button>
      </p>
    </div>
  );
}
