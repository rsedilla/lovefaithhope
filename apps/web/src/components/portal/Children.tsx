'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf, retryAt } from '@/lib/auth';
import {
  type ChildDetails,
  type ChildForm as Form,
  EMPTY_FORM,
  type MyChild,
  type MyChildren,
  type ParentAnswer,
  againAt,
  childBody,
  dayMonthYear,
  errorsFromApi,
  formFrom,
  fullName,
  parentAnswer,
  relationshipLabel,
  settlesAnswer,
  shownName,
} from '@/lib/children';
import { attemptKeys, childLabel, whenLong } from '@/lib/parent-booking';
import { dateOf, shortDayYear } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { MessengerLink } from '../Messenger';
import { StatusChip } from '../StatusChip';
import { AppShell, ShellLoading } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { leaveIfSignedOut, useQuery } from '../staff/ScheduleParts';
import { AacResult, AacSection, takeAacDone } from './Aac';
import { ChildForm, type Found, SendButton } from './ChildForm';
import { BackLink, ContactButtons, HelpLine, Notice, useOnline, useTitle } from './parts';

// My children, option A (design/my-children/spec.md; PRD FR-21; SKILL.md §3.21-3.23; ADR 0051): the list, Add a
// child, Edit a waiting request and Withdraw it. The API decides everything: who is linked, what waits, the daily
// limit, whether the clinic has answered. Nothing typed and no name is stored on the device or put in an address:
// an address holds an ID at most, and the tab titles name nobody (§1.6, §2.4, §9.9).

const LIST = '/portal/children';

/** The message above the list after an action, in memory between two pages of the app only. Shown once. */
type Done = { kind: 'sent'; child: string } | { kind: 'saved' } | { kind: 'withdrawn' };
let done: Done | null = null;

type Load<T> = { state: 'loading' } | { state: 'error' } | { state: 'missing' } | { state: 'ready'; data: T };
type Answered<T> = Load<T> | 'left';

const Words = ({ note = 'wording' }: { note?: string }) => <Flag kind="clinic" note={note} />;

/** "A page opens: focus goes to the page title" (spec §5), unless a message of its own takes it. */
function useTitleFocus(ready: boolean): RefObject<HTMLHeadingElement | null> {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (ready) title.current?.focus();
  }, [ready]);
  return title;
}

/** Reads one thing from the API, again on `retry`. Nothing is kept between pages. */
function useLoad<T>(key: string | null, read: () => Promise<Answered<T>>): { load: Load<T>; retry: () => void } {
  const [tries, setTries] = useState(0);
  const [got, setGot] = useState<{ key: string; load: Load<T> } | null>(null);
  const now = key === null ? null : `${key}|${tries}`;
  useEffect(() => {
    if (now === null) return;
    let on = true;
    void read()
      .catch((): Load<T> => ({ state: 'error' }))
      .then((load) => {
        if (on && load !== 'left') setGot({ key: now, load });
      });
    return () => {
      on = false;
    };
    // `read` belongs to the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);
  return { load: now !== null && got?.key === now ? got.load : { state: 'loading' }, retry: () => setTries((n) => n + 1) };
}

async function readChildren(): Promise<Answered<MyChildren>> {
  const { data, response } = await api.GET('/api/v1/portal/children');
  if (leaveIfSignedOut(response.status)) return 'left';
  return data ? { state: 'ready', data } : { state: 'error' };
}

async function readDetails(clientId: string): Promise<Answered<ChildDetails>> {
  const { data, response } = await api.GET('/api/v1/portal/children/{clientId}', { params: { path: { clientId } } });
  if (leaveIfSignedOut(response.status)) return 'left';
  if (data) return { state: 'ready', data };
  return { state: response.status === 404 || response.status === 400 ? 'missing' : 'error' };
}

// ---- small parts ----

function Loading({ text }: { text: string }) {
  return (
    <div className="mc-kids">
      <p className="sr" role="status">
        {text}
      </p>
      <div className="card" aria-hidden="true">
        <span className="skel" />
        <span className="skel" />
        <span className="skel" />
      </div>
    </div>
  );
}

function SeeChildren({ onPress }: { onPress?: () => void }) {
  return (
    <p>
      {onPress ? (
        <button className="btn btn-primary btn-sm" type="button" onClick={onPress}>
          See my children
        </button>
      ) : (
        <a className="btn btn-primary btn-sm" href={LIST}>
          See my children
        </a>
      )}
    </p>
  );
}

/** MC-13: the same for an ID that never existed, for one that is not waiting, and for another family's (§4.4). */
function NotThere({ onList }: { onList?: () => void }) {
  return (
    <Notice kind="alert" icon="info" title="We couldn’t find that.">
      <p>
        It may have changed. See your list for the latest. <Words />
      </p>
      <SeeChildren onPress={onList} />
    </Notice>
  );
}

/** MC-05. No "Add a child" beside it: adding first would stop the invite code from working. */
function NotLinked() {
  return (
    <section className="card mc-card mc-narrow" aria-labelledby="mc-nolink-h">
      <h2 id="mc-nolink-h">Your account isn’t linked yet</h2>
      <p>
        Type the invite code from the clinic first. It links your account to your family’s record, and your child shows here. <Words />
      </p>
      <p>
        <a className="btn btn-primary" href="/portal">
          Type my invite code
        </a>
      </p>
    </section>
  );
}

/** MC-04. */
function ListError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mc-narrow">
      <Notice kind="alert" title="We couldn’t load your children">
        <p>
          Check your signal or Wi-Fi, then try again. <Words />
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

// ---- the list ----

export function ChildrenList() {
  const session = usePrivatePage('portal');
  useTitle('My children');
  const [result] = useState(() => done);
  // AR-41, AR-72: the AAC request pages leave their message the same way.
  const [aacResult] = useState(takeAacDone);
  useEffect(() => {
    done = null;
  }, []);
  const { load, retry } = useLoad(session ? 'list' : null, readChildren);
  const title = useTitleFocus(!!session && !result && !aacResult);

  if (!session) return <ShellLoading />;
  const data = load.state === 'ready' ? load.data : null;
  const empty = !!data && data.children.length === 0 && data.notApproved.length === 0;

  return (
    <AppShell kind="parent" active="children" session={session}>
      <div className="phead mc-head">
        <div>
          <h1 tabIndex={-1} ref={title}>
            My children
          </h1>
          <p>Children linked to your account, and any waiting for the clinic.</p>
        </div>
        {data?.accountLinked && !empty ? <AddLink /> : null}
      </div>
      {result ? <Result result={result} /> : null}
      {aacResult ? <AacResult result={aacResult} /> : null}
      {load.state === 'loading' ? <Loading text="Loading your children." /> : null}
      {load.state === 'error' ? <ListError onRetry={retry} /> : null}
      {data && !data.accountLinked ? <NotLinked /> : null}
      {data?.accountLinked ? (
        <div className="mc-body">
          {data.linkEnded ? <LinkEnded /> : null}
          {empty ? (
            <section className="card mc-card mc-narrow" aria-labelledby="mc-none-h">
              <h2 id="mc-none-h">No children on your list</h2>
              <p>
                Add a child you care for. The clinic checks each request before you can book. <Words />
              </p>
              <p>
                <AddLink />
              </p>
            </section>
          ) : (
            <ul className="mc-kids">
              {data.children.map((c) => (
                <li className="card mc-card" key={c.clientId} data-child={c.clientId}>
                  <CardTop id={c.clientId} name={childLabel(c)} chip={c.link === 'confirmed' ? 'linked' : 'clinic'} />
                  {c.link === 'confirmed' ? <LinkedCard child={c} onGone={retry} /> : <WaitingCard child={c} />}
                  <AacSection clientId={c.clientId} name={c.firstName} aac={c.aac} mayAsk={c.mayAskAac} nextId={c.nextSession?.appointmentId ?? null} />
                </li>
              ))}
              {data.notApproved.map((r) => (
                <li className="card mc-card" key={r.requestId}>
                  <CardTop id={r.requestId} name={r.firstName} chip="refused" />
                  <p>
                    The clinic didn’t approve your request to add {r.firstName}. If you have a question, message or call us. <Words />
                  </p>
                  <ContactButtons />
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      <HelpLine text="Need help?" />
    </AppShell>
  );
}

function AddLink() {
  return (
    <a className="btn btn-primary" href="/portal/children/add">
      <Icon name="plus" />
      Add a child
    </a>
  );
}

/** MC-52, MC-59, MC-72. The same for every child, whether or not the clinic holds a record (SKILL.md §3.22). */
function Result({ result }: { result: Done }) {
  let title: string;
  let text: ReactNode;
  if (result.kind === 'sent') {
    title = 'Sent to the clinic';
    text = (
      <>
        The clinic will check the details you sent for {result.child}. You can book once the clinic confirms, and we’ll email you then. We may call or message
        you first. <span lang="fil">Salamat po!</span>
      </>
    );
  } else if (result.kind === 'saved') {
    title = 'Changes saved';
    text = 'The clinic will check the new details.';
  } else {
    title = 'Request withdrawn';
    text = 'The clinic won’t check it any more, and the child is off your list.';
  }
  return (
    <div className="mc-result">
      <Notice kind="ok" title={title}>
        <p>
          {text} <Words />
        </p>
      </Notice>
    </div>
  );
}

/** MC-14. It never says which child: after a link ends the account may see nothing about that child (§1.1). */
function LinkEnded() {
  return (
    <div className="info-box pb-box" data-box="link-ended">
      <Icon name="info" />
      <div>
        <b>A child is no longer linked to your account</b>
        <p>
          You can’t see or book their sessions here now. If you have a question, message or call the clinic. <Words />{' '}
          <Flag kind="counsel" note="what is shown, and for how long" />
        </p>
        <ContactButtons />
      </div>
    </div>
  );
}

function CardTop({ id, name, chip }: { id: string; name: string; chip: 'linked' | 'clinic' | 'refused' }) {
  return (
    <div className="mc-top">
      <span className="mc-ava" aria-hidden="true">
        {[...name][0]}
      </span>
      <h2 id={`mc-${id}`}>{name}</h2>
      <StatusChip kind={chip} />
    </div>
  );
}

function LinkedCard({ child, onGone }: { child: MyChild; onGone: () => void }) {
  const next = child.nextSession;
  return (
    <>
      <div className="mc-next">
        <p>Next session</p>
        {next ? (
          <>
            <p>
              <b>{whenLong(next.start, next.end)}</b>
            </p>
            <p>
              {next.service}, {next.mode === 'online' ? 'online' : 'face-to-face'}
            </p>
            <p>
              <a className="link-btn" href={`/portal/appointment?id=${next.appointmentId}`} aria-describedby={`mc-${child.clientId}`}>
                See this appointment
              </a>
            </p>
          </>
        ) : (
          <p>
            <b>None booked.</b>
          </p>
        )}
      </div>
      <p>
        <a className="btn btn-ghost btn-block" href={`/portal/book?child=${child.clientId}`}>
          Book for {child.firstName}
        </a>
      </p>
      <Details clientId={child.clientId} name={child.firstName} onGone={onGone} />
    </>
  );
}

/** MC-08, MC-09, MC-15: the details load on the tap, not with the list. Every look is in the access log (§10.5). */
function Details({ clientId, name, onGone }: { clientId: string; name: string; onGone: () => void }) {
  const [open, setOpen] = useState(false);
  const { load, retry } = useLoad(open ? clientId : null, () => readDetails(clientId));
  const region = `mc-details-${clientId}`;
  return (
    <div>
      <button className="link-btn" type="button" aria-expanded={open} aria-controls={open ? region : undefined} onClick={() => setOpen((o) => !o)}>
        {name}’s details
      </button>
      {open ? (
        <div id={region} className="mc-details">
          {load.state === 'loading' ? (
            <div role="status">
              <span className="sr">Loading.</span>
              <span className="skel" aria-hidden="true" />
              <span className="skel" aria-hidden="true" />
            </div>
          ) : null}
          {load.state === 'error' ? (
            <div role="alert">
              <p>
                We couldn’t load the details. <Words />
              </p>
              <p>
                <button className="btn btn-ghost btn-sm" type="button" onClick={retry}>
                  Try again
                </button>
              </p>
            </div>
          ) : null}
          {load.state === 'missing' ? <NotThere onList={onGone} /> : null}
          {load.state === 'ready' ? (
            <>
              <dl className="pb-sum">
                <div>
                  <dt>Full name</dt>
                  <dd>{fullName(load.data)}</dd>
                </div>
                {load.data.nickname ? (
                  <div>
                    <dt>Called</dt>
                    <dd>{load.data.nickname}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Birth date</dt>
                  <dd>{dayMonthYear(load.data.dateOfBirth)}</dd>
                </div>
                <div>
                  <dt>You are the child’s…</dt>
                  <dd>{relationshipLabel(load.data.relationship)}</dd>
                </div>
              </dl>
              <p>
                Something not right? Message us and we’ll correct it. <Words note="who corrects a linked child’s details" />
              </p>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function WaitingCard({ child }: { child: MyChild }) {
  const name = child.firstName;
  return (
    <>
      <p>
        {child.sentAt ? `Sent ${shortDayYear(dateOf(child.sentAt))}. ` : ''}The clinic checks each request. You can book for {name} once the clinic confirms,
        and we’ll email you then. <Words />
      </p>
      <p className="pb-actions">
        <a className="btn btn-ghost btn-sm" href={`/portal/children/edit?id=${child.clientId}`}>
          Edit {name}’s details
        </a>
        <a className="link-btn" href={`/portal/children/withdraw?id=${child.clientId}`} aria-describedby={`mc-${child.clientId}`}>
          Withdraw request
        </a>
      </p>
    </>
  );
}

// ---- one press of Send, Save or Withdraw ----

interface Press {
  readonly answer: ParentAnswer;
  readonly n: number;
  /** MC-54. */
  readonly again: Date | null;
}

const isUnsure = (p: Press | null) => p?.answer === 'unsure' || p?.answer === 'reused';

interface Reply {
  readonly data?: unknown;
  readonly error?: unknown;
  readonly response: Response;
}

/**
 * Sends one answer. The Idempotency-Key stays the same while the answers are unchanged and the reply is unclear, and
 * is new after a change or a clear reply (parent-booking spec §4). A second press while it runs is ignored.
 */
function usePress(onSaved: () => void) {
  const [busy, setBusy] = useState(false);
  const [press, setPress] = useState<Press | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));

  async function send(answers: string, call: (key: string) => Promise<Reply>, form: Form | null): Promise<void> {
    if (busy) return;
    setBusy(true);
    setPress(null);
    const show = (answer: ParentAnswer, again: Date | null = null) => setPress((p) => ({ answer, again, n: (p?.n ?? 0) + 1 }));
    try {
      const { data, error, response } = await call(keys.keyFor(answers));
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        keys.settle();
        onSaved();
        return;
      }
      const problem = problemOf(error);
      const answer = parentAnswer(response.status, problem?.code);
      if (settlesAnswer(answer)) keys.settle();
      const list = answer === 'field' && form ? errorsFromApi(problem?.errors ?? [], form) : [];
      if (list.length > 0) setFound((f) => ({ n: (f?.n ?? 0) + 1, list }));
      else show(answer, retryAt(response));
    } catch {
      show('unsure');
    } finally {
      setBusy(false);
    }
  }
  return { busy, press, found, send };
}

/** MC-53. Only about children this parent sees now as linked or waiting. */
function AlreadyListed({ child, n }: { child: string; n: number }) {
  return (
    <Notice kind="alert" title={`${child} is already on your list`} focusKey={n}>
      <p>
        You don’t need to send this again. If these are two different children, message us and we’ll help. <Words />
      </p>
      <SeeChildren />
    </Notice>
  );
}

/** MC-58. */
function Refused({ title, n }: { title: string; n: number }) {
  return (
    <Notice kind="alert" title={title} focusKey={n}>
      <p>
        What you typed is still here. Try again, or message us and we’ll help. <Words />
      </p>
    </Notice>
  );
}

// ---- add ----

export function ChildAdd() {
  const session = usePrivatePage('portal');
  const router = useRouter();
  useTitle('Add a child');
  const { load, retry } = useLoad(session ? 'list' : null, readChildren);
  const title = useTitleFocus(!!session);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const online = useOnline();
  const child = shownName(childBody(form));
  const { busy, press, found, send } = usePress(() => {
    done = { kind: 'sent', child };
    router.push(LIST);
  });

  if (!session) return <ShellLoading />;
  const linked = load.state === 'ready' && load.data.accountLinked && press?.answer !== 'not_linked';

  function onSend() {
    if (form.relationship === '') return;
    const body = { ...childBody(form), relationship: form.relationship };
    void send(JSON.stringify(body), (key) => api.POST('/api/v1/portal/children', { params: { header: { 'Idempotency-Key': key } }, body }), form);
  }

  return (
    <AppShell kind="parent" active="children" session={session}>
      <BackLink href={LIST}>My children</BackLink>
      <div className="phead mc-head">
        <div>
          <h1 tabIndex={-1} ref={title}>
            Add a child
          </h1>
          <p>A brother, a sister or another child you care for.</p>
        </div>
      </div>
      {load.state === 'loading' ? <Loading text="Loading." /> : null}
      {load.state === 'error' ? <ListError onRetry={retry} /> : null}
      {load.state === 'ready' && !linked ? <NotLinked /> : null}
      {linked ? (
        <ChildForm
          form={form}
          onChange={setForm}
          edit={false}
          found={found}
          note={
            <p>
              The clinic checks each request. You can book for this child once the clinic confirms. <Words />
            </p>
          }
          message={press ? <AddMessage press={press} child={child} /> : null}
          online={online}
          busy={busy}
          button={isUnsure(press) ? 'Try sending again' : 'Send to the clinic'}
          working={{ label: 'Sending…', spoken: 'Sending to the clinic.' }}
          onSend={onSend}
          after={<p>We don’t save what you type until you send it. If you reload this page, you start again.</p>}
        />
      ) : null}
    </AppShell>
  );
}

function AddMessage({ press, child }: { press: Press; child: string }) {
  if (press.answer === 'listed') return <AlreadyListed n={press.n} child={child} />;
  if (press.answer === 'limit') {
    return (
      <Notice kind="alert" icon="clock" title="Please wait before you send another" focusKey={press.n}>
        <p>
          You’ve sent several requests today. {press.again ? `You can send this one after ${againAt(press.again)}. ` : ''}What you typed is still here.{' '}
          <Words note="wording and the limit" />
        </p>
        <p>
          <MessengerLink className="link-btn">Message us on Messenger</MessengerLink>
        </p>
      </Notice>
    );
  }
  if (isUnsure(press)) {
    return (
      <Notice kind="alert" title="We couldn’t tell if this was sent" focusKey={press.n}>
        <p>
          The connection dropped or something went wrong on our side. What you typed is still here. Check your signal or Wi-Fi, then try again. We won’t add{' '}
          {child} twice. <Words />
        </p>
      </Notice>
    );
  }
  return <Refused title="This wasn’t sent" n={press.n} />;
}

// ---- one waiting request: edit and withdraw ----

/** The waiting request in ?id=. Anything else, a linked child included, is `missing` (MC-13). */
function useRequest(ready: boolean): { load: Load<ChildDetails>; retry: () => void } {
  const query = useQuery();
  const id = query?.get('id') ?? null;
  const { load, retry } = useLoad(ready && id ? id : null, async (): Promise<Answered<ChildDetails>> => {
    const l = await readDetails(id!);
    return l !== 'left' && l.state === 'ready' && l.data.link !== 'pending' ? { state: 'missing' } : l;
  });
  return { load: query !== null && !id ? { state: 'missing' } : load, retry };
}

/** The page while its request loads, when it can't load, and when it isn't there. Its title holds no name. */
function RequestState({ load, retry, title }: { load: Load<ChildDetails>; retry: () => void; title: string }) {
  const heading = useTitleFocus(load.state === 'loading'); // a message takes focus itself
  return (
    <>
      <div className="phead mc-head">
        <div>
          <h1 tabIndex={-1} ref={heading}>
            {title}
          </h1>
        </div>
      </div>
      <div className="mc-narrow">
        {load.state === 'loading' ? <Loading text="Loading." /> : null}
        {load.state === 'missing' ? <NotThere /> : null}
        {load.state === 'error' ? (
          <Notice kind="alert" title="We couldn’t load the details">
            <p>
              <button className="btn btn-primary btn-sm" type="button" onClick={retry}>
                Try again
              </button>
            </p>
            <p>
              <Words />
            </p>
          </Notice>
        ) : null}
      </div>
    </>
  );
}

/** MC-60 and MC-73: the clinic was faster. */
function AlreadyChecked({ text }: { text: string }) {
  return (
    <Notice kind="alert" icon="info" title="The clinic has already checked this request">
      <p>
        {text} <Words />
      </p>
      <SeeChildren />
    </Notice>
  );
}

const EDIT_TITLE = 'Edit a child’s details';
const WITHDRAW_TITLE = 'Withdraw a request';

export function ChildEdit() {
  const session = usePrivatePage('portal');
  useTitle(EDIT_TITLE);
  const { load, retry } = useRequest(!!session);
  if (!session) return <ShellLoading />;
  return (
    <AppShell kind="parent" active="children" session={session}>
      <BackLink href={LIST}>My children</BackLink>
      {load.state === 'ready' ? <Edit request={load.data} /> : <RequestState load={load} retry={retry} title={EDIT_TITLE} />}
    </AppShell>
  );
}

function Edit({ request }: { request: ChildDetails }) {
  const router = useRouter();
  const title = useTitleFocus(true);
  const [form, setForm] = useState<Form>(() => formFrom(request));
  const online = useOnline();
  const { busy, press, found, send } = usePress(() => {
    done = { kind: 'saved' };
    router.push(LIST);
  });

  function onSend() {
    const body = childBody(form);
    const params = (key: string) => ({ path: { clientId: request.clientId }, header: { 'Idempotency-Key': key } });
    void send(JSON.stringify(body), (key) => api.PUT('/api/v1/portal/children/{clientId}', { params: params(key), body }), form);
  }

  let message: ReactNode = null;
  if (press?.answer === 'listed') message = <AlreadyListed n={press.n} child={shownName(childBody(form))} />;
  else if (isUnsure(press)) {
    message = (
      <Notice kind="alert" title="We couldn’t tell if your changes were saved" focusKey={press!.n}>
        <p>
          What you typed is still here. Check your signal or Wi-Fi, then try again. <Words />
        </p>
      </Notice>
    );
  } else if (press) message = <Refused title="Your changes weren’t saved" n={press.n} />;

  const closed = press?.answer === 'not_found' || press?.answer === 'answered';
  return (
    <>
      <div className="phead mc-head">
        <div>
          <h1 tabIndex={-1} ref={title}>
            Edit {shownName(request)}’s details
          </h1>
          {closed ? null : <p>You can change these until the clinic checks your request.</p>}
        </div>
      </div>
      {closed ? (
        <div className="mc-narrow">
          {press.answer === 'answered' ? (
            <AlreadyChecked text="So your changes weren’t saved. See your list for the answer, or message us if a detail is wrong." />
          ) : (
            <NotThere />
          )}
        </div>
      ) : (
        <ChildForm
          form={form}
          onChange={setForm}
          edit
          found={found}
          relationship={
            <p>
              You are the child’s: <b>{relationshipLabel(request.relationship)}</b>. To change this, withdraw the request and send a new one. <Words />
            </p>
          }
          message={message}
          online={online}
          busy={busy}
          button={isUnsure(press) ? 'Try saving again' : 'Save changes'}
          working={{ label: 'Saving…', spoken: 'Saving your changes.' }}
          onSend={onSend}
        />
      )}
    </>
  );
}

export function ChildWithdraw() {
  const session = usePrivatePage('portal');
  useTitle(WITHDRAW_TITLE);
  const { load, retry } = useRequest(!!session);
  if (!session) return <ShellLoading />;
  return (
    <AppShell kind="parent" active="children" session={session}>
      <BackLink href={LIST}>My children</BackLink>
      {load.state === 'ready' ? <Withdraw request={load.data} /> : <RequestState load={load} retry={retry} title={WITHDRAW_TITLE} />}
    </AppShell>
  );
}

function Withdraw({ request }: { request: ChildDetails }) {
  const router = useRouter();
  const name = shownName(request);
  const title = useTitleFocus(true);
  const online = useOnline();
  const { busy, press, send } = usePress(() => {
    done = { kind: 'withdrawn' };
    router.push(LIST);
  });
  const aacOpen = useOpenAacRequest(request.clientId);

  function withdraw() {
    if (busy || !online) return;
    const params = (key: string) => ({ path: { clientId: request.clientId }, header: { 'Idempotency-Key': key } });
    void send(request.clientId, (key) => api.POST('/api/v1/portal/children/{clientId}/withdraw', { params: params(key), body: {} }), null);
  }

  return (
    <>
      <div className="phead mc-head">
        <div>
          <h1 tabIndex={-1} ref={title}>
            Withdraw the request for {name}?
          </h1>
        </div>
      </div>
      <div className="mc-narrow">
        {press?.answer === 'answered' ? <AlreadyChecked text="So it can’t be withdrawn here. See your list for the answer, or message us." /> : null}
        {press && press.answer !== 'answered' && !isUnsure(press) ? <NotThere /> : null}
        {!press || isUnsure(press) ? (
          <div className="card mc-card">
            <p>
              The clinic won’t check it any more, and {name} will be off your list. You can add {name} again later. <Words />
            </p>
            {aacOpen ? (
              <p>
                Your AAC screening request for {name} will be withdrawn too. <Words />
              </p>
            ) : null}
            {press ? (
              <Notice kind="alert" title="We couldn’t tell if the request was withdrawn" focusKey={press.n}>
                <p>
                  Check your signal or Wi-Fi, then try again. <Words />
                </p>
              </Notice>
            ) : null}
            <p className="pb-offline" role="status">
              {online ? null : (
                <>
                  <Icon name="wifioff" />
                  <span>
                    <b>You’re offline.</b> You can withdraw this when you’re back online. <Words />
                  </span>
                </>
              )}
            </p>
            <SendButton
              label={press ? 'Try withdrawing again' : 'Withdraw request'}
              busy={busy}
              online={online}
              working={{ label: 'Withdrawing…', spoken: 'Withdrawing the request.' }}
              onPress={withdraw}
            />
            <p className="mc-send">
              <a className="btn btn-ghost" href={LIST}>
                Keep the request
              </a>
            </p>
          </div>
        ) : null}
      </div>
    </>
  );
}

/**
 * MC-70 (design/aac-requests/spec.md §11 item 2): whether the child has an open AAC screening request, which the
 * withdraw takes with it (ADR 0052 Decision 13). Read from the list answer; no answer shows no line.
 */
function useOpenAacRequest(clientId: string): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let on = true;
    void api
      .GET('/api/v1/portal/children')
      .then(({ data }) => {
        const aac = data?.children.find((c) => c.clientId === clientId)?.aac;
        if (on) setOpen(aac?.state === 'waiting' || aac?.state === 'booked');
      })
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [clientId]);
  return open;
}
