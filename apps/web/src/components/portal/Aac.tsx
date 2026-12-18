'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { type SessionInfo, currentSession, homeFor, problemOf } from '@/lib/auth';
import {
  type AacForm,
  type FieldError,
  type FieldId,
  type Form,
  LANGUAGES,
  METHODS,
  NOTE_MAX,
  PREFERRED,
  type ParentAnswer,
  type PortalAacScreening,
  type PortalAac,
  type PortalAacRequest,
  TOOL_MAX,
  aacPayState,
  bodyOf,
  checkForm,
  EMPTY_FORM,
  fieldOfApi,
  languagesOf,
  listOf,
  looksUnsure,
  parentAnswer,
  preferredLabel,
  screeningIsNext,
  summaryTitle,
  trackOf,
} from '@/lib/aac';
import { type PayState, attemptKeys, possessive, whenLong } from '@/lib/parent-booking';
import { rejectedHeading } from '@/lib/payments';
import { dateOf, shortDayYear } from '@/lib/schedule';
import { ADULT_911, REGRESSION } from '@/content/safety';
import { Flag } from '../Flag';
import { Icon, type IconName } from '../Icon';
import { MessengerLink } from '../Messenger';
import { AppShell, ShellLoading } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { leaveIfSignedOut, useQuery } from '../staff/ScheduleParts';
import { SendButton } from './ChildForm';
import { BackLink, ContactButtons, HelpLine, Notice, useOnline, useTitle } from './parts';

// AAC screening requests, option A, the parent's side (design/aac-requests/spec.md §2 to §8; PRD FR-29, J9; ADR 0052):
// the AAC section of a child's card, the request form and Withdraw. The API decides everything: who may ask, one open
// request per child, what the card shows. Nothing typed and no name is stored on the device or put in an address: an
// address holds an ID at most, and the tab titles name nobody (§1.6, §2.4, §9.9). A closed request never shows its
// reason or its date (§5.31): the API doesn't send them.

const LIST = '/portal/children';
const PUBLIC_FORM = '/request?service=aac';
const C = ({ note = 'wording' }: { note?: string }) => <Flag kind="clinic" note={note} />;
const SLP = ({ note }: { note: string }) => <Flag kind="slp" note={note} />;

/** The message above My children after an action here, in memory between two pages of the app only. Shown once. */
export type AacDone = { kind: 'aac_sent'; child: string } | { kind: 'aac_withdrawn' };
let done: AacDone | null = null;
export function takeAacDone(): AacDone | null {
  const d = done;
  done = null;
  return d;
}

/** AR-41, AR-72. */
export function AacResult({ result }: { result: AacDone }) {
  return (
    <div className="mc-result">
      {result.kind === 'aac_sent' ? (
        <Notice kind="ok" title="Sent to the clinic.">
          <p>
            The clinic will read your request for {result.child}, then call or message you to agree a time. We’ll email you when the screening is booked.{' '}
            <span lang="fil">Salamat po!</span> <C />
          </p>
        </Notice>
      ) : (
        <Notice kind="ok" title="Request withdrawn.">
          <p>
            The clinic won’t look at it any more. <C />
          </p>
        </Notice>
      )}
    </div>
  );
}

// ---- the card (spec §4) ----

const CHIP: Record<'waiting' | 'booked' | 'payment' | 'checking_own' | 'checking_clinic' | 'done' | 'closed', { icon: IconName; label: string; tone: 'a' | 'i' }> = {
  waiting: { icon: 'clock', label: 'Waiting for clinic', tone: 'i' },
  booked: { icon: 'cal', label: 'Screening booked', tone: 'i' },
  payment: { icon: 'wallet', label: 'Waiting for payment', tone: 'a' },
  checking_own: { icon: 'clock', label: 'Checking your proof', tone: 'i' },
  checking_clinic: { icon: 'clock', label: 'Checking your payment', tone: 'i' },
  done: { icon: 'check', label: 'Screening done', tone: 'i' },
  closed: { icon: 'info', label: 'Closed', tone: 'i' },
};

function Chip({ kind }: { kind: keyof typeof CHIP }) {
  const c = CHIP[kind];
  return (
    <span className={`chip-status chip-${c.tone}`}>
      <Icon name={c.icon} />
      {c.label}
    </span>
  );
}

/** AR-51: a real sequence, so numbered. "(this step now)" for the current one. */
function AacTrack({ state, sentAt }: { state: 'waiting' | 'booked'; sentAt: string | null }) {
  const steps = trackOf(state, sentAt ? shortDayYear(dateOf(sentAt)) : '');
  return (
    <ol className="aac-track" aria-label="Where this request is">
      {steps.map((s, i) => (
        <li key={s.label} className={`aac-step aac-${s.state}`} aria-current={s.state === 'now' ? 'step' : undefined}>
          <span className="aac-dot" aria-hidden="true">
            {s.state === 'done' ? <Icon name="tick" /> : i + 1}
          </span>
          <span>
            <b>{i === 0 ? 'Sent' : s.label}</b>
            {i === 0 && sentAt ? <small>{shortDayYear(dateOf(sentAt))}</small> : null}
            <span className="sr">{s.state === 'now' ? ' (this step now)' : s.state === 'done' ? ' (done)' : ' (not yet)'}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The AAC section at the end of a child's card (spec §4), or the "Ask" link (AR-01). `nextId` is the card's Next
 * session, so the date shows once (AR-53, AR-54).
 */
export function AacSection({
  clientId,
  name,
  aac,
  mayAsk,
  nextId,
}: {
  clientId: string;
  name: string;
  aac: PortalAac | null;
  mayAsk: boolean;
  nextId: string | null;
}) {
  if (!aac) {
    return mayAsk ? (
      <div className="aac-sec" data-aac="ask">
        <p>
          <a className="link-btn" href={`/portal/aac/request?child=${clientId}`}>
            Ask for an AAC screening for {name}
          </a>
        </p>
        <p>
          <a className="link-btn aac-small" href="/learn/what-is-aac">
            What is AAC?
          </a>{' '}
          <C />
        </p>
      </div>
    ) : null;
  }
  const s = aac.screening;
  const pay = aac.state === 'booked' && s ? aacPayState(s) : 'none';
  const chip =
    pay === 'checking_own' || pay === 'checking_clinic' ? pay : aac.state === 'booked' && s?.state === 'waiting_for_payment' ? 'payment' : aac.state;
  const head = `aac-h-${clientId}`;
  return (
    <section className="aac-sec" aria-labelledby={head} data-aac={aac.state}>
      <div className="aac-head">
        <h3 id={head}>AAC screening</h3>
        <Chip kind={chip} />
      </div>
      {aac.state === 'waiting' ? (
        <>
          {aac.didNotGoAhead ? (
            <p>
              The screening on {shortDayYear(dateOf(aac.didNotGoAhead))} didn’t go ahead. The clinic will call or message you to agree a new time.{' '}
              <C />
              <Flag kind="open" note="§16.87 (clinic Q79)" />
            </p>
          ) : null}
          <AacTrack state="waiting" sentAt={aac.sentAt} />
          <p>
            The clinic reads each request, then calls or messages you to agree a time for the screening. <C note="wording; no reply time is promised, clinic Q68" />
          </p>
          {aac.mine && aac.requestId ? (
            <>
              <SeeWhatYouSent requestId={aac.requestId} waiting adult={aac.adult} />
              <p>
                <a className="link-btn" href={`/portal/aac/withdraw?id=${aac.requestId}`} aria-describedby={head}>
                  Withdraw request
                </a>
              </p>
            </>
          ) : null}
        </>
      ) : null}
      {aac.state === 'booked' && s ? (
        <>
          <AacTrack state="booked" sentAt={aac.sentAt} />
          {screeningIsNext(aac, nextId) ? (
            <p>
              It’s {name}’s next session, shown above. <C />
            </p>
          ) : (
            <div className="mc-next">
              <p>
                <b>AAC Screening</b>
              </p>
              <p>{whenLong(s.start, s.end)}</p>
              <p>{s.mode === 'online' ? 'Online' : 'Face-to-face'}</p>
              <p>
                <a className="link-btn" href={`/portal/appointment?id=${s.appointmentId}`} aria-describedby={head}>
                  See this appointment
                </a>
              </p>
            </div>
          )}
          <AacPaymentState pay={pay} name={name} screening={s} headId={head} />
          {aac.mine && aac.requestId ? <SeeWhatYouSent requestId={aac.requestId} waiting={false} adult={aac.adult} /> : null}
        </>
      ) : null}
      {aac.state === 'done' ? (
        <p>
          {name}’s AAC screening is done. The therapist will talk with you about what comes next. <SLP note="AR-56 (clinic Q77)" />
          <Flag kind="open" note="§16.87 (asking again later)" />
        </p>
      ) : null}
      {aac.state === 'closed' ? (
        <>
          <p>
            This request is closed. If you’d still like an AAC screening for {name}, or have a question, message or call us. <C />
          </p>
          <ContactButtons />
        </>
      ) : null}
    </section>
  );
}

/**
 * AR-55 to AR-55e: the portal's own payment words for the screening's seat (PP-01 to PP-08b, PP-21 to PP-25). Nobody
 * is asked to pay or send a screenshot while one is being checked. Nothing for a seat of the child's other parent.
 */
function AacPaymentState({ pay, name, screening, headId }: { pay: PayState; name: string; screening: PortalAacScreening; headId: string }) {
  const page = `/portal/appointment?id=${screening.appointmentId}`;
  const s19 = <Flag kind="open" note="S19 (clinic Q41)" />;
  const upload = (
    <p>
      <a className="btn btn-primary btn-sm" href={page} aria-describedby={headId}>
        Upload payment proof
      </a>
    </p>
  );
  switch (pay) {
    case 'upload':
    case 'rejected_clinic':
      return (
        <>
          <p>
            To confirm this screening, please pay by GCash or bank transfer, then upload a screenshot of your payment. <C /> {s19}
          </p>
          {upload}
        </>
      );
    case 'checking_own':
      return (
        <p>
          We received your proof and the clinic is checking it. You don’t need to send it again. <C note="PP-21" /> {s19}
        </p>
      );
    case 'checking_clinic':
      return (
        <p>
          <b>The clinic received your payment screenshot and is checking it.</b> You sent it to us by Messenger or email, and we added it to{' '}
          {possessive(name)} booking. You don’t need to send it again. <C note="PP-03" /> {s19}
        </p>
      );
    case 'approved_own':
      return (
        <p>
          Payment approved. Your booking is confirmed. <C note="PP-23" /> {s19}
        </p>
      );
    case 'approved_clinic':
      return (
        <p>
          The clinic checked your payment. Your booking is confirmed. <C note="PP-06" /> {s19}
        </p>
      );
    case 'rejected_own': {
      const amount = screening.payment?.amountMismatch === true;
      return (
        <>
          <p>
            <b>{rejectedHeading(amount ? 'amount_mismatch' : null)}</b> <C note="PP-25" /> {s19}
          </p>
          {amount ? null : upload}
        </>
      );
    }
    case 'limit':
      return (
        <>
          <p>
            <b>This booking has {screening.payment?.proofs} screenshots.</b> That’s the most we can take for one booking, so the upload button is gone. Message
            us or call, and we’ll help you finish this booking. <C note="PP-08b" /> {s19}
          </p>
          <ContactButtons />
        </>
      );
    default:
      return null;
  }
}

/** AR-60 to AR-63: loads on the tap. `adult`: 18 since it was sent, so a new one can't be offered. */
function SeeWhatYouSent({ requestId, waiting, adult }: { requestId: string; waiting: boolean; adult: boolean }) {
  const [open, setOpen] = useState(false);
  const [tries, setTries] = useState(0);
  const [got, setGot] = useState<{ key: string; load: 'error' | PortalAacRequest } | null>(null);
  const key = `${requestId}|${tries}`;
  useEffect(() => {
    if (!open) return;
    let on = true;
    void api
      .GET('/api/v1/portal/aac-requests/{requestId}', { params: { path: { requestId } } })
      .then(({ data, response }) => {
        if (leaveIfSignedOut(response.status)) return;
        if (on) setGot({ key, load: data ?? 'error' });
      })
      .catch(() => on && setGot({ key, load: 'error' }));
    return () => {
      on = false;
    };
  }, [open, key, requestId]);
  const load = got?.key === key ? got.load : null;
  const region = `aac-sent-${requestId}`;
  return (
    <div>
      <button className="link-btn" type="button" aria-expanded={open} aria-controls={open ? region : undefined} onClick={() => setOpen((o) => !o)}>
        See what you sent
      </button>
      {open ? (
        <div id={region} className="mc-details">
          {load === null ? (
            <div role="status">
              <span className="sr">Loading what you sent.</span>
              <span className="skel" aria-hidden="true" />
              <span className="skel" aria-hidden="true" />
            </div>
          ) : null}
          {load === 'error' ? (
            <div role="alert">
              <p>
                We couldn’t load what you sent. <C />
              </p>
              <p>
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => setTries((n) => n + 1)}>
                  Try again
                </button>
              </p>
            </div>
          ) : null}
          {load !== null && load !== 'error' ? (
            <>
              <dl className="pb-sum">
                <div>
                  <dt>Sent</dt>
                  <dd>{shortDayYear(dateOf(load.sentAt))}</dd>
                </div>
                <div>
                  <dt>Communicates by</dt>
                  <dd>{listOf(load.communicationMethods, METHODS)}</dd>
                </div>
                <div>
                  <dt>Board, app or device</dt>
                  <dd>{load.usesAacTool ? `Yes${load.aacToolName ? `: ${load.aacToolName}` : ''}` : 'No'}</dd>
                </div>
                <div>
                  <dt>Online or face-to-face</dt>
                  <dd>{preferredLabel(load.preferredMode)}</dd>
                </div>
                <div>
                  <dt>Languages at home</dt>
                  <dd>{languagesOf(load.homeLanguages)}</dd>
                </div>
                <div>
                  <dt>Anything else</dt>
                  <dd className="aac-note">{load.note ?? 'None'}</dd>
                </div>
              </dl>
              {waiting ? (
                <p>
                  To change something, message us.{adult ? '' : ' Or withdraw this request and send a new one.'} <C />
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ---- shared page parts ----

/** AR-83: the same words, look and timing for every case (§4.4). Word for word MC-13. */
function NotThere() {
  return (
    <Notice kind="alert" icon="info" title="We couldn’t find that.">
      <p>
        It may have changed. See your list for the latest. <C />
      </p>
      <p>
        <a className="btn btn-primary btn-sm" href={LIST}>
          See my children
        </a>
      </p>
    </Notice>
  );
}

/** AR-16: always open, before anything loads. Word for word booking rules §5. Navy, no red (§13.7). */
function Safety() {
  return (
    <div className="aac-safety" role="note" aria-label="Safety information">
      <p>
        <Icon name="phone" />
        <b>{ADULT_911}</b>
      </p>
      <p>
        <Icon name="info" />
        <span>{REGRESSION}</span>
      </p>
      <p>
        <SLP note="AAC safety text, booking rules §5, SKILL.md §16.32" />
      </p>
    </div>
  );
}

function useTitleFocus(ready: boolean) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (ready) title.current?.focus();
  }, [ready]);
  return title;
}

/**
 * The sign-in check of the request page. AR-04: from the public AAC page, a visitor with no session (or a site whose
 * accounts are switched off, ADR 0042) goes on to the public request form, with `location.replace` so Back returns to
 * the AAC page; it never shows the sign-in page.
 */
function useRequestSession(): SessionInfo | null {
  const query = useQuery();
  const fromPublic = query?.get('from') === 'aac-page';
  const [session, setSession] = useState<SessionInfo | null>(null);
  const known = query !== null;
  useEffect(() => {
    if (!known) return;
    let live = true;
    void currentSession().then((r) => {
      if (!live) return;
      if (r.kind === 'signed_in' && r.session.stage === 'ready' && r.session.area === 'portal') {
        setSession(r.session);
        return;
      }
      if (fromPublic && r.kind !== 'signed_in') {
        window.location.replace(PUBLIC_FORM);
        return;
      }
      if (r.kind === 'signed_out') window.location.replace('/sign-in');
      else if (r.kind === 'error') window.location.replace('/offline');
      else window.location.replace(homeFor(r.session.stage, r.session.area));
    });
    return () => {
      live = false;
    };
  }, [known, fromPublic]);
  return session;
}

// ---- the request form (spec §3) ----

const FIELD_ID: Record<FieldId, string> = {
  who: 'aac-who-first',
  methods: `aac-m-${METHODS[0]!.id}`,
  tool: 'aac-tool-yes',
  toolName: 'aac-tool-name',
  mode: `aac-mode-${PREFERRED[0]!.id}`,
  languages: `aac-l-${LANGUAGES[0]!.id}`,
  note: 'aac-note',
};
const errId = (f: FieldId) => `aac-${f}-err`;

interface Press {
  readonly answer: ParentAnswer;
  readonly n: number;
}

export function AacRequestPage() {
  const query = useQuery();
  const session = useRequestSession();
  useTitle('AAC screening request');
  const fixed = query?.get('child') ?? null;
  const from = query?.get('from');
  const [tries, setTries] = useState(0);
  const [load, setLoad] = useState<{ key: number; data: AacForm | 'error' } | null>(null);
  useEffect(() => {
    if (!session) return;
    let on = true;
    void api
      .GET('/api/v1/portal/aac-requests/form')
      .then(({ data, response }) => {
        if (leaveIfSignedOut(response.status)) return;
        if (on) setLoad({ key: tries, data: data ?? 'error' });
      })
      .catch(() => on && setLoad({ key: tries, data: 'error' }));
    return () => {
      on = false;
    };
  }, [session, tries]);

  if (!session) {
    return (
      <div className="wrap" role="status">
        <p>Opening the request form…</p>
      </div>
    );
  }
  const data = load?.key === tries ? load.data : null;
  const back = fixed ? { href: LIST, label: 'My children' } : from === 'book' ? { href: '/portal/book', label: 'Book a session' } : { href: LIST, label: 'My children' };
  const child = data && data !== 'error' && fixed ? (data.children.find((c) => c.clientId === fixed) ?? null) : null;

  return (
    <AppShell kind="parent" active="children" session={session}>
      <BackLink href={back.href}>{back.label}</BackLink>
      <RequestBody fixed={fixed} data={data} child={child} onRetry={() => setTries((n) => n + 1)} />
    </AppShell>
  );
}

function RequestBody({
  fixed,
  data,
  child,
  onRetry,
}: {
  fixed: string | null;
  data: AacForm | 'error' | null;
  child: AacForm['children'][number] | null;
  onRetry: () => void;
}) {
  const missing = !!fixed && data !== null && data !== 'error' && (!child || !child.mayAsk);
  const title = useTitleFocus(true);
  return (
    <>
      <div className="phead mc-head">
        <div>
          <h1 tabIndex={-1} ref={title}>
            {child && !missing ? `AAC screening for ${child.firstName}` : 'AAC screening'}
          </h1>
          <p>
            AAC means ways to communicate besides speaking, like pictures, signs, or an app or device. The screening helps the clinic plan the right support. It
            is not a test to pass or fail. <SLP note="explanation of AAC and the screening (clinic Q75)" />
          </p>
        </div>
      </div>
      <div className="mc-narrow aac-page">
        {missing ? (
          <NotThere />
        ) : (
          <>
            <Safety />
            {data === null ? (
              <div className="card" role="status">
                <span className="sr">Loading the form.</span>
                <span className="skel" aria-hidden="true" />
                <span className="skel" aria-hidden="true" />
              </div>
            ) : null}
            {data === 'error' ? (
              <Notice kind="alert" title="We couldn’t load the form.">
                <p>
                  Check your signal or Wi-Fi, then try again. <C />
                </p>
                <p>
                  <button className="btn btn-primary btn-sm" type="button" onClick={onRetry}>
                    Try again
                  </button>
                </p>
              </Notice>
            ) : null}
            {data !== null && data !== 'error' ? <RequestForm data={data} fixed={child} /> : null}
          </>
        )}
        <HelpLine text="Need help?" />
      </div>
    </>
  );
}

function RequestForm({ data, fixed }: { data: AacForm; fixed: AacForm['children'][number] | null }) {
  const router = useRouter();
  const online = useOnline();
  const [form, setForm] = useState<Form>(() => (fixed ? { ...EMPTY_FORM, who: fixed.clientId } : EMPTY_FORM));
  const [errors, setErrors] = useState<{ n: number; list: FieldError[] }>({ n: 0, list: [] });
  const [busy, setBusy] = useState(false);
  const [press, setPress] = useState<Press | null>(null);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (errors.list.length > 0) summary.current?.focus();
  }, [errors]);

  const chosen = fixed ?? data.children.find((c) => c.clientId === form.who) ?? null;
  const name = chosen?.firstName ?? 'your child';
  // §5.32: someone of 18 or over is asked for by message, even when they have a request already (AR-14, not AR-13).
  const adult = !fixed && (form.who === 'adult' || chosen?.adult === true);
  const blocked = !fixed && !adult && chosen !== null && !chosen.mayAsk;
  const showRest = !!chosen && !blocked && !adult;
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const errorOf = (f: FieldId) => errors.list.find((e) => e.id === f) ?? null;
  const error = (f: FieldId) => {
    const e = errorOf(f);
    return e ? (
      <p className="err" id={errId(f)}>
        <Icon name="alert" />
        <span>{e.text}</span>
      </p>
    ) : null;
  };
  const toggle = <T extends string>(list: readonly T[], id: T): T[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !online) return;
    const list = checkForm(form, name, !fixed);
    if (adult || blocked) return;
    setErrors((c) => ({ n: c.n + 1, list }));
    if (list.length > 0 || !chosen) return;
    const body = bodyOf(form, chosen.clientId);
    setBusy(true);
    setPress(null);
    const show = (answer: ParentAnswer) => setPress((p) => ({ answer, n: (p?.n ?? 0) + 1 }));
    try {
      const { data: ok, error: err, response } = await api.POST('/api/v1/portal/aac-requests', {
        params: { header: { 'Idempotency-Key': keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      if (leaveIfSignedOut(response.status)) return;
      if (ok) {
        keys.settle();
        done = { kind: 'aac_sent', child: name };
        router.push(LIST);
        return;
      }
      const problem = problemOf(err);
      const answer = parentAnswer(response.status, problem?.code);
      if (answer !== 'unsure') keys.settle();
      const fields = (problem?.errors ?? [])
        .map((x) => fieldOfApi(x.field))
        .filter((x): x is FieldId => x !== null)
        .map((id): FieldError => ({ id, text: id === 'toolName' || id === 'note' ? `This is too long. Use ${id === 'note' ? NOTE_MAX : TOOL_MAX} letters or fewer.` : 'Please check this.' }));
      if (answer === 'field' && fields.length > 0) setErrors((c) => ({ n: c.n + 1, list: fields }));
      else show(answer);
    } catch {
      show('unsure');
    } finally {
      setBusy(false);
    }
  }

  if (press?.answer === 'not_found') return <NotThere />;

  let message: ReactNode = null;
  if (press?.answer === 'already') {
    message = (
      <Notice kind="alert" title={`${name} already has an AAC screening request.`} focusKey={press.n}>
        <p>
          You don’t need to send another. You can see it on {name}’s card. <C />
        </p>
        <p>
          <a className="btn btn-primary btn-sm" href={LIST}>
            See my children
          </a>
        </p>
      </Notice>
    );
  } else if (press && looksUnsure(press.answer)) {
    message = (
      <Notice kind="alert" title="We couldn’t tell if this was sent." focusKey={press.n}>
        <p>
          The connection dropped or something went wrong on our side. What you typed is still here. Check your signal or Wi-Fi, then try again. We won’t send
          it twice. <C />
        </p>
      </Notice>
    );
  } else if (press) {
    message = (
      <Notice kind="alert" title="This wasn’t sent." focusKey={press.n}>
        <p>
          What you typed is still here. Try again, or message us and we’ll help. <C />
        </p>
      </Notice>
    );
  }

  const tile = (type: 'checkbox' | 'radio', group: string, id: string, label: string, checked: boolean, onChange: () => void, small?: string, f?: FieldId) => (
    <div className="aac-tile" key={id}>
      <input
        type={type}
        name={group}
        id={`${group}-${id}`}
        checked={checked}
        onChange={onChange}
        aria-describedby={f && errorOf(f) ? errId(f) : undefined}
      />
      <label htmlFor={`${group}-${id}`}>
        <span>
          {label}
          {small ? <small>{small}</small> : null}
        </span>
      </label>
    </div>
  );

  return (
    <form className="card mc-form aac-form" onSubmit={submit} noValidate autoComplete="off">
      {errors.list.length > 0 ? (
        <div className="err-summary" role="alert" tabIndex={-1} ref={summary}>
          <h2>
            <Icon name="alert" />
            <span>{summaryTitle(errors.list.length)}</span>
          </h2>
          <ul>
            {errors.list.map((e) => (
              <li key={e.id}>
                <a
                  href={`#${FIELD_ID[e.id]}`}
                  onClick={(ev) => {
                    ev.preventDefault();
                    document.getElementById(FIELD_ID[e.id])?.focus();
                  }}
                >
                  {e.text}
                </a>
              </li>
            ))}
          </ul>
          <p>
            <C note="error wording" />
          </p>
        </div>
      ) : null}

      {fixed ? (
        <div className="aac-for">
          <span className="mc-ava" aria-hidden="true">
            {[...fixed.firstName][0]}
          </span>
          <p>
            Screening for <b>{`${fixed.firstName} ${fixed.initial}.`}</b>
          </p>
        </div>
      ) : (
        <fieldset className="field" aria-describedby={errorOf('who') ? errId('who') : undefined} aria-invalid={!!errorOf('who') || undefined}>
          <legend>Who is the screening for?</legend>
          {error('who')}
          {data.children.length === 0 ? (
            <p>
              To ask for a child, add the child on My children first.{' '}
              <a className="link-btn" href="/portal/children/add">
                Add a child
              </a>{' '}
              <C />
            </p>
          ) : null}
          <div className="radios">
            {data.children.map((c, i) => (
              <div className="radio" key={c.clientId}>
                <input
                  type="radio"
                  name="aac-who"
                  id={i === 0 ? 'aac-who-first' : `aac-who-${c.clientId}`}
                  checked={form.who === c.clientId}
                  onChange={() => set({ who: c.clientId })}
                />
                <label htmlFor={i === 0 ? 'aac-who-first' : `aac-who-${c.clientId}`}>
                  <span>
                    {`${c.firstName} ${c.initial}.`}
                    {c.link === 'pending' ? <small>Waiting for clinic</small> : null}
                  </span>
                </label>
              </div>
            ))}
            <div className="radio">
              <input
                type="radio"
                name="aac-who"
                id={data.children.length === 0 ? 'aac-who-first' : 'aac-who-adult'}
                checked={form.who === 'adult'}
                onChange={() => set({ who: 'adult' })}
              />
              <label htmlFor={data.children.length === 0 ? 'aac-who-first' : 'aac-who-adult'}>Me, or another adult</label>
            </div>
          </div>
          <div role="status" className="aac-chosen">
            {blocked ? (
              <div className="info-box pb-box">
                <Icon name="info" />
                <div>
                  <p>
                    {name} already has an AAC screening request, or one was answered recently. See it on {name}’s card. <C />
                  </p>
                  <p>
                    <a className="btn btn-primary btn-sm" href={LIST}>
                      See my children
                    </a>
                  </p>
                </div>
              </div>
            ) : null}
            {adult ? (
              <div className="info-box pb-box">
                <Icon name="info" />
                <div>
                  <b>For an adult, please message or call us.</b>
                  <p>
                    The clinic will set up the screening with you. <C />
                    <Flag kind="open" note="§16.35, §16.45" />
                  </p>
                  <ContactButtons messengerPrimary />
                  <p>
                    <a className="link-btn" href={PUBLIC_FORM}>
                      Or use our request form
                    </a>
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </fieldset>
      )}

      {showRest ? (
        <>
          <fieldset className="field" aria-describedby={['aac-methods-hint', errorOf('methods') ? errId('methods') : ''].join(' ').trim()} aria-invalid={!!errorOf('methods') || undefined}>
            <legend>How does {name} mostly communicate now?</legend>
            <p className="hint" id="aac-methods-hint">
              Tick all that apply.
            </p>
            {error('methods')}
            <div className="aac-tiles">
              {METHODS.map((m) => tile('checkbox', 'aac-m', m.id, m.label, form.methods.includes(m.id), () => set({ methods: toggle(form.methods, m.id) }), undefined, 'methods'))}
            </div>
            <p>
              <SLP note="choices (clinic Q74)" />
            </p>
          </fieldset>

          <fieldset className="field" aria-describedby={errorOf('tool') ? errId('tool') : undefined} aria-invalid={!!errorOf('tool') || undefined}>
            <legend>Does {name} use a communication board, app or device now?</legend>
            {error('tool')}
            <div className="aac-tiles">
              {tile('radio', 'aac-tool', 'yes', 'Yes', form.tool === 'yes', () => set({ tool: 'yes' }), undefined, 'tool')}
              {tile('radio', 'aac-tool', 'no', 'No', form.tool === 'no', () => set({ tool: 'no', toolName: '' }), undefined, 'tool')}
            </div>
            {form.tool === 'yes' ? (
              <div className="field aac-sub">
                <label htmlFor="aac-tool-name">
                  Which one? <span className="mc-opt">(optional)</span>
                </label>
                <p className="hint" id="aac-tool-hint">
                  For example, a picture board or the name of an app. The therapist may ask you to bring it.
                </p>
                {error('toolName')}
                <input
                  className="input"
                  id="aac-tool-name"
                  type="text"
                  maxLength={TOOL_MAX}
                  value={form.toolName}
                  onChange={(e) => set({ toolName: e.target.value })}
                  autoComplete="off"
                  aria-invalid={!!errorOf('toolName') || undefined}
                  aria-describedby={['aac-tool-hint', errorOf('toolName') ? errId('toolName') : ''].join(' ').trim()}
                />
              </div>
            ) : null}
            <p>
              <SLP note="question wording" />
            </p>
          </fieldset>

          <fieldset className="field" aria-describedby={errorOf('mode') ? errId('mode') : undefined} aria-invalid={!!errorOf('mode') || undefined}>
            <legend>Online or face-to-face?</legend>
            {error('mode')}
            <div className="aac-tiles">
              {PREFERRED.map((p) => tile('radio', 'aac-mode', p.id, p.label, form.mode === p.id, () => set({ mode: p.id }), p.small, 'mode'))}
            </div>
            <p>
              <SLP note="both modes for the AAC Screening, booking rules §1A" />
              <Flag kind="open" note="§16.87 (clinic Q78)" />
            </p>
          </fieldset>

          <fieldset className="field" aria-describedby={['aac-lang-hint', errorOf('languages') ? errId('languages') : ''].join(' ').trim()} aria-invalid={!!errorOf('languages') || undefined}>
            <legend>Languages used at home.</legend>
            <p className="hint" id="aac-lang-hint">
              Tick all that apply. Another language? You can name it in the note below.
            </p>
            {error('languages')}
            <div className="aac-tiles">
              {LANGUAGES.map((l) => tile('checkbox', 'aac-l', l.id, l.label, form.languages.includes(l.id), () => set({ languages: toggle(form.languages, l.id) }), undefined, 'languages'))}
            </div>
            <p>
              <SLP note="language list (clinic Q74)" />
            </p>
          </fieldset>

          <div className="field">
            <label htmlFor="aac-note">
              Anything else you’d like us to know? <span className="mc-opt">(optional)</span>
            </label>
            <p className="hint" id="aac-note-hint">
              For example, good days or times to call. Please don’t type a diagnosis or medical details here. The therapist asks about those later.
            </p>
            {error('note')}
            <textarea
              className="input"
              id="aac-note"
              rows={4}
              maxLength={NOTE_MAX}
              value={form.note}
              onChange={(e) => set({ note: e.target.value })}
              autoComplete="off"
              aria-invalid={!!errorOf('note') || undefined}
              aria-describedby={['aac-note-hint', 'aac-note-count', errorOf('note') ? errId('note') : ''].join(' ').trim()}
            />
            <p className="hint" id="aac-note-count">
              {form.note.length} of {NOTE_MAX} characters
            </p>
            <p>
              <SLP note="“don’t type medical details” line" />
            </p>
          </div>

          <div className="aac-contact">
            <Icon name="phone" />
            <div>
              <b>We’ll contact you</b>
              <p>{data.contact.name}</p>
              {data.contact.phone ? <p>{data.contact.phone}</p> : null}
              <p>{data.contact.email}</p>
              {data.contact.phone ? null : (
                <p>
                  No phone number on your account, so the clinic will email you. You can add a number. <C />
                </p>
              )}
              <p>
                <a className="link-btn" href="/portal/account">
                  Change my contact details
                </a>
              </p>
            </div>
          </div>

          <p>
            The clinic reads each request, then calls or messages you to agree a time for the screening. <C note="wording; no reply time is promised, clinic Q68" />
          </p>
          {message}
          <p className="pb-offline" role="status">
            {online ? null : (
              <>
                <Icon name="wifioff" />
                <span>
                  <b>You’re offline.</b> What you typed is still here. Send it when you’re back online. <C />
                </span>
              </>
            )}
          </p>
          <SendButton
            label={press && looksUnsure(press.answer) ? 'Try sending again' : 'Send to the clinic'}
            busy={busy}
            online={online}
            working={{ label: 'Sending…', spoken: 'Sending to the clinic.' }}
          />
          <p>We don’t save what you type until you send it. If you reload this page, you start again.</p>
        </>
      ) : null}
    </form>
  );
}

// ---- withdraw (spec §5) ----

export function AacWithdrawPage() {
  const session = usePrivatePage('portal');
  useTitle('Withdraw request');
  const query = useQuery();
  const id = query?.get('id') ?? null;
  const [tries, setTries] = useState(0);
  const [load, setLoad] = useState<{ key: number; state: 'error' | 'missing' | { name: string; adult: boolean } } | null>(null);
  useEffect(() => {
    if (!session || !id) return;
    let on = true;
    // The card list says whether this request waits and whose child it is (the request page has no name).
    void api
      .GET('/api/v1/portal/children')
      .then(({ data, response }) => {
        if (leaveIfSignedOut(response.status)) return;
        if (!on) return;
        if (!data) return setLoad({ key: tries, state: 'error' });
        const c = data.children.find((x) => x.aac?.requestId === id && x.aac.state === 'waiting' && x.aac.mine);
        setLoad({ key: tries, state: c ? { name: c.firstName, adult: c.aac?.adult === true } : 'missing' });
      })
      .catch(() => on && setLoad({ key: tries, state: 'error' }));
    return () => {
      on = false;
    };
  }, [session, id, tries]);
  if (!session) return <ShellLoading />;
  const state = query !== null && !id ? 'missing' : load?.key === tries ? load.state : null;
  return (
    <AppShell kind="parent" active="children" session={session}>
      <BackLink href={LIST}>My children</BackLink>
      {state !== null && typeof state === 'object' ? (
        <Withdraw requestId={id!} name={state.name} adult={state.adult} />
      ) : (
        <WithdrawState state={state} onRetry={() => setTries((n) => n + 1)} />
      )}
    </AppShell>
  );
}

function WithdrawState({ state, onRetry }: { state: 'error' | 'missing' | null; onRetry: () => void }) {
  const title = useTitleFocus(state === null);
  return (
    <>
      <div className="phead mc-head">
        <div>
          <h1 tabIndex={-1} ref={title}>
            Withdraw request
          </h1>
        </div>
      </div>
      <div className="mc-narrow">
        {state === null ? (
          <div className="card" role="status">
            <span className="sr">Loading.</span>
            <span className="skel" aria-hidden="true" />
          </div>
        ) : null}
        {state === 'missing' ? <NotThere /> : null}
        {state === 'error' ? (
          <Notice kind="alert" title="We couldn’t load the request.">
            <p>
              Check your signal or Wi-Fi, then try again. <C />
            </p>
            <p>
              <button className="btn btn-primary btn-sm" type="button" onClick={onRetry}>
                Try again
              </button>
            </p>
          </Notice>
        ) : null}
      </div>
    </>
  );
}

function Withdraw({ requestId, name, adult }: { requestId: string; name: string; adult: boolean }) {
  const router = useRouter();
  const title = useTitleFocus(true);
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [press, setPress] = useState<Press | null>(null);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));

  async function withdraw() {
    if (busy || !online) return;
    setBusy(true);
    setPress(null);
    const show = (answer: ParentAnswer) => setPress((p) => ({ answer, n: (p?.n ?? 0) + 1 }));
    try {
      const { data, error, response } = await api.POST('/api/v1/portal/aac-requests/{requestId}/withdraw', {
        params: { path: { requestId }, header: { 'Idempotency-Key': keys.keyFor(requestId) } },
        body: {},
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        keys.settle();
        done = { kind: 'aac_withdrawn' };
        router.push(LIST);
        return;
      }
      const answer = parentAnswer(response.status, problemOf(error)?.code);
      if (answer !== 'unsure') keys.settle();
      show(answer);
    } catch {
      show('unsure');
    } finally {
      setBusy(false);
    }
  }

  const unsure = !!press && looksUnsure(press.answer);
  return (
    <>
      <div className="phead mc-head">
        <div>
          <h1 tabIndex={-1} ref={title}>
            Withdraw the AAC screening request for {name}?
          </h1>
        </div>
      </div>
      <div className="mc-narrow">
        {press?.answer === 'answered' ? (
          <Notice kind="alert" icon="info" title="The clinic has already answered this request.">
            <p>
              So it can’t be withdrawn here. See {name}’s card for the latest, or message us. <C />
            </p>
            <p>
              <a className="btn btn-primary btn-sm" href={LIST}>
                See my children
              </a>
            </p>
          </Notice>
        ) : null}
        {press && press.answer !== 'answered' && !unsure ? <NotThere /> : null}
        {!press || unsure ? (
          <div className="card mc-card">
            <p>
              The clinic won’t look at it any more.{adult ? '' : ' You can ask again later.'} <C />
            </p>
            {unsure ? (
              <Notice kind="alert" title="We couldn’t tell if the request was withdrawn." focusKey={press!.n}>
                <p>
                  Check your signal or Wi-Fi, then try again. <C />
                </p>
              </Notice>
            ) : null}
            <p className="pb-offline" role="status">
              {online ? null : (
                <>
                  <Icon name="wifioff" />
                  <span>
                    <b>You’re offline.</b> You can withdraw this when you’re back online. <C />
                  </span>
                </>
              )}
            </p>
            <SendButton
              label={unsure ? 'Try withdrawing again' : 'Withdraw request'}
              busy={busy}
              online={online}
              working={{ label: 'Withdrawing…', spoken: 'Withdrawing the request.' }}
              onPress={() => void withdraw()}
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

/** Messenger for AR-14 when the contact buttons are not wanted. */
export function MessageUs() {
  return <MessengerLink className="link-btn">Message us on Messenger</MessengerLink>;
}
