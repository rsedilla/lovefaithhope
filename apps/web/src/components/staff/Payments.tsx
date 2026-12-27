'use client';

import { type ChangeEvent, type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { type SessionInfo, problemOf } from '@/lib/auth';
import { modeWord } from '@/lib/booking';
import { attemptKeys } from '@/lib/parent-booking';
import {
  METHODS,
  type NoProofList,
  type PaymentMethod,
  type PaymentSeat,
  type PictureType,
  type ReviewDecision,
  type ReviewProof,
  type UploadRefusal,
  addLabel,
  addedByText,
  addedNext,
  addedNote,
  addingNote,
  base64Of,
  byDay,
  checkPicture,
  childFull,
  dayTime,
  endedAdd,
  limitText,
  reachOf,
  referenceOk,
  refusalOf,
  rowNote,
  uploadSettles,
  type SeatClosedReason,
  afterUnsureUpload,
  seatClosedReason,
  serverSize,
  sizeError,
  sizeText,
  staffAddedLead,
  typeError,
  typeSummary,
  typeWord,
  whenTo,
} from '@/lib/payments';
import { dateOf, longDay, manilaToday, shortDay, time12, clockOf } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { AppShell, ShellLoading } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { DecisionBanner, FocusHeading, ModeChip, ReviewScreen, SeatEndedBox, reviewHref, sessionHref } from './PaymentReview';
import { LoadError, Skeleton, leaveIfSignedOut, setQuery, useQuery } from './ScheduleParts';

// Payment proofs for the clinic office (design/staff-proof-upload/spec.md, Option B with Option A's button; ADR
// 0046 Decision 3, ADR 0047). Office staff add, to one family's seat, the screenshot the family sent by Messenger or
// email. Adding never confirms the seat: approving stays its own step (SKILL.md §5.25). The API and the database
// decide every rule; this screen checks the picture early and shows their answers in the spec's words.
// Nothing is stored on the device (§9.9): the chosen picture lives in memory as a data URL until the page is
// left, the form is cancelled or the upload succeeds. No file name is read, shown or sent (§5.27). Strings are
// the spec's SU-xx (all DRAFT; SU-07 OPEN §16.58, SU-32 NEEDS CLINIC APPROVAL §16.79). Opening one proof
// (?proof=<id>) shows the review screen (PaymentReview.tsx): approve or reject (SKILL.md §5.25).

const OFFICE: readonly SessionInfo['role'][] = ['coordinator', 'admin'];
const isOffice = (s: SessionInfo) => OFFICE.includes(s.role);

type Loaded<T> = T | 'loading' | 'error' | 'missing';

/** SU-63. `focus`: it replaced the form after a refused upload, so the heading takes focus. */
function NotForThisAccount({ focus = false }: { focus?: boolean }) {
  return (
    <section className="card panel empty-card" aria-label="You can’t do this">
      {focus ? <FocusHeading>You can’t do this</FocusHeading> : <h2>You can’t do this</h2>}
      <p>Payment proofs are handled by the clinic office: the coordinator or the clinic admin.</p>
      <p>
        <a className="btn btn-tonal" href="/staff/calendar">
          Back to my calendar
        </a>
      </p>
    </section>
  );
}

// ---- the list page: To review and No proof yet ----

type Tab = 'review' | 'none';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'review', label: 'To review' },
  { id: 'none', label: 'No proof yet' },
];

/** Reloads when the window gets focus again (spec §6.11), and on demand. */
function useFocusTick(): [number, () => void] {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const onFocus = () => setTick((t) => t + 1);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
  return [tick, () => setTick((t) => t + 1)];
}

export function StaffPayments() {
  const session = usePrivatePage('staff');
  const query = useQuery();
  const tab: Tab = query?.get('tab') === 'review' ? 'review' : 'none';
  const proofId = query?.get('proof') ?? null;
  const step = query?.get('step') === 'reject' ? 'reject' : 'view';
  const [decided, setDecided] = useState<ReviewDecision | null>(null);
  const [q, setQ] = useState('');
  const [sent, setSent] = useState('');
  const [tick, reload] = useFocusTick();
  const [list, setList] = useState<{ key: string; data: Loaded<NoProofList> } | null>(null);
  const [review, setReview] = useState<{ key: string; data: Loaded<readonly ReviewProof[]> } | null>(null);
  const office = session !== null && isOffice(session);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ review: null, none: null });

  // Search as you type, a moment after the last key.
  useEffect(() => {
    const t = window.setTimeout(() => setSent(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const listKey = `${sent}|${tick}`;
  useEffect(() => {
    if (!office) return;
    let live = true;
    void api
      .GET('/api/v1/staff/payments/no-proof', { params: { query: sent ? { q: sent } : {} } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setList({ key: listKey, data: data ?? 'error' });
      })
      .catch(() => live && setList({ key: listKey, data: 'error' }));
    return () => {
      live = false;
    };
  }, [office, sent, listKey]);

  const reviewKey = String(tick);
  useEffect(() => {
    if (!office) return;
    let live = true;
    void api
      .GET('/api/v1/staff/payments/to-review')
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setReview({ key: reviewKey, data: data ? data.proofs : 'error' });
      })
      .catch(() => live && setReview({ key: reviewKey, data: 'error' }));
    return () => {
      live = false;
    };
  }, [office, reviewKey]);

  if (!session) return <ShellLoading />;
  const noProof: Loaded<NoProofList> = list?.key === listKey ? list.data : 'loading';
  const toReview: Loaded<readonly ReviewProof[]> = review?.key === reviewKey ? review.data : 'loading';
  const reviewCount = typeof toReview === 'object' ? toReview.length : null;
  const waitingCount = typeof noProof === 'object' ? noProof.total : null;
  const counts: Record<Tab, number | null> = { review: reviewCount, none: waitingCount };

  function choose(next: Tab, focus = false) {
    setDecided(null);
    setQuery({ tab: next === 'none' ? null : next }, true);
    if (focus) tabRefs.current[next]?.focus();
  }
  function open(paymentId: string) {
    setDecided(null);
    setQuery({ proof: paymentId, step: null, tab: null });
    window.scrollTo(0, 0);
  }
  function toList() {
    setQuery({ proof: null, step: null, tab: 'review' });
  }

  if (office && proofId) {
    return (
      <AppShell kind="staff" active="proofs" session={session} counts={reviewCount ? { proofs: reviewCount } : undefined}>
        <ReviewScreen
          key={proofId}
          paymentId={proofId}
          step={step}
          onStep={(s) => setQuery({ step: s === 'reject' ? 'reject' : null })}
          onBack={toList}
          onDecided={(d) => {
            setDecided(d);
            setQuery({ proof: null, step: null, tab: 'review' }, true);
            reload();
            window.scrollTo(0, 0);
          }}
        />
      </AppShell>
    );
  }
  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, at: number) {
    const keys: Record<string, number> = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 };
    const to = keys[e.key];
    if (to === undefined) return;
    e.preventDefault();
    choose(TABS[(to + TABS.length) % TABS.length]!.id, true);
  }

  return (
    <AppShell kind="staff" active="proofs" session={session} counts={reviewCount ? { proofs: reviewCount } : undefined}>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>
            Payment <span className="grad">proofs</span>
          </h1>
          <p>Soonest appointment first. Today is {longDay(manilaToday())}.</p>
        </div>
      </div>
      {!office ? (
        <NotForThisAccount />
      ) : (
        <>
          {decided ? <DecisionBanner decision={decided} onNext={open} /> : null}
          <ul className="tiles pp-tiles">
            <li>
              <a className={`tile${tab === 'review' ? ' on' : ''}`} href="?tab=review" onClick={(e) => (e.preventDefault(), choose('review'))}>
                <span className="tile-ic">
                  <Icon name="clock" />
                </span>
                <span className="tv">{reviewCount ?? '–'}</span>
                <span className="tsub">
                  <b>To review</b> Proofs waiting for you
                </span>
              </a>
            </li>
            <li>
              <a className={`tile${tab === 'none' ? ' on' : ''}`} href="?tab=none" onClick={(e) => (e.preventDefault(), choose('none'))}>
                <span className="tile-ic">
                  <Icon name="wallet" />
                </span>
                <span className="tv">{waitingCount ?? '–'}</span>
                <span className="tsub">
                  <b>Waiting for payment</b> Booked, no proof sent yet
                </span>
              </a>
            </li>
          </ul>
          <div className="pp-tabs" role="tablist" aria-label="Payment proofs">
            {TABS.map((t, i) => (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                id={`tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                onClick={() => choose(t.id)}
                onKeyDown={(e) => onTabKey(e, i)}
              >
                {t.label}
                {counts[t.id] !== null ? <span className="pp-cnt">{counts[t.id]}</span> : null}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} tabIndex={0} className="pp-panel">
            {tab === 'none' ? (
              <NoProofPanel q={q} onQ={setQ} sent={sent} data={noProof} onRetry={reload} onReview={() => choose('review', true)} reviewCount={reviewCount} />
            ) : (
              <ReviewPanel data={toReview} onRetry={reload} onOpen={open} />
            )}
          </div>
        </>
      )}
    </AppShell>
  );
}

function NoProofPanel({
  q,
  onQ,
  sent,
  data,
  onRetry,
  onReview,
  reviewCount,
}: {
  q: string;
  onQ: (q: string) => void;
  sent: string;
  data: Loaded<NoProofList>;
  onRetry: () => void;
  onReview: () => void;
  reviewCount: number | null;
}) {
  return (
    <>
      <div className="pp-search">
        <label className="sr" htmlFor="pp-q">
          Find a family
        </label>
        <input
          id="pp-q"
          className="input"
          type="search"
          placeholder="Child’s or parent’s name"
          autoComplete="off"
          maxLength={80}
          value={q}
          onChange={(e) => onQ(e.target.value)}
        />
      </div>
      {data === 'loading' ? <Skeleton label="Loading bookings waiting for payment…" /> : null}
      {data === 'error' || data === 'missing' ? (
        <LoadError title="The list didn’t load" text="Nothing was changed. Check the connection, then try again." onRetry={onRetry} />
      ) : null}
      {typeof data === 'object' && data.seats.length === 0 && sent ? (
        <p className="card panel pp-none" role="status">
          No booking waiting for payment matches “{sent}”. Check the spelling, or look in To review if the family already sent one.
        </p>
      ) : null}
      {typeof data === 'object' && data.seats.length === 0 && !sent ? (
        <section className="card panel empty-card" aria-labelledby="pp-empty-h">
          <h2 id="pp-empty-h">Every booking that needs payment has a screenshot</h2>
          <p>New bookings that need payment show here until a screenshot comes in.</p>
          <p>
            <button className="btn btn-tonal" type="button" onClick={onReview}>
              See To review{reviewCount !== null ? ` (${reviewCount})` : ''}
            </button>
          </p>
        </section>
      ) : null}
      {typeof data === 'object' && data.seats.length > 0 ? (
        <div className="card pp-list">
          {byDay(data.seats).map((g) => (
            <section key={g.day} aria-labelledby={`d-${g.day}`}>
              <h2 className="pp-day" id={`d-${g.day}`}>
                {shortDay(g.day)}
              </h2>
              <ul>
                {g.rows.map((s) => (
                  <li key={s.participantId} className="pp-row">
                    <span className="pp-time">{time12(clockOf(s.start))}</span>
                    <span className="pp-who">
                      <b>{childFull(s)}</b>
                      <small>Parent: {s.parentName}</small>
                    </span>
                    <span className="pp-svc">
                      <Icon name={s.mode === 'online' ? 'video' : 'pin'} />
                      <span>
                        {s.service}, {modeWord(s.mode)}
                      </span>
                    </span>
                    <span className="pp-note">{rowNote(s)}</span>
                    <a className="btn btn-primary btn-sm pp-add" href={`/staff/payments/add?seat=${s.participantId}&from=list`} aria-label={addLabel(s)}>
                      <Icon name="image" />
                      Add screenshot
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
      <p className="bk-note pp-foot">
        <Icon name="info" />
        <span>
          Only bookings that need payment and have no screenshot waiting are listed. Nothing is cancelled automatically if a proof doesn’t come.{' '}
          <Flag kind="open" note="§16.58" />
        </span>
      </p>
    </>
  );
}

function ReviewPanel({ data, onRetry, onOpen }: { data: Loaded<readonly ReviewProof[]>; onRetry: () => void; onOpen: (paymentId: string) => void }) {
  if (data === 'loading') return <Skeleton label="Loading proofs waiting for review…" />;
  if (data === 'error' || data === 'missing') {
    return <LoadError title="The list didn’t load" text="Nothing was changed. Check the connection, then try again." onRetry={onRetry} />;
  }
  return (
    <>
      {data.length === 0 ? (
        <section className="card panel empty-card" aria-labelledby="pp-rev-empty">
          <h2 id="pp-rev-empty">No proofs waiting for review</h2>
          <p>Screenshots a family sends in the portal, or that you add from a message or email, show here.</p>
        </section>
      ) : (
        <ul className="pp-review">
          {data.map((p) => {
            // SU-71 isn't drawn for an ended link: nothing can be approved (spec "Will the family be emailed?").
            const lead = p.contactLinked ? staffAddedLead(p) : null;
            return (
              <li key={p.paymentId} className="card panel">
                <h2>
                  {childFull(p)} <small>Parent: {p.parentName}</small>
                </h2>
                <dl className="pp-dl">
                  <dt>Session</dt>
                  <dd>
                    {p.service}, {whenTo(p.start, p.end)}
                  </dd>
                  <dt>Method</dt>
                  <dd>{METHODS.find((m) => m.id === p.method)?.label ?? p.method}</dd>
                  <dt>Added by</dt>
                  <dd>{addedByText(p)}</dd>
                </dl>
                {lead ? (
                  <div className="info-box">
                    <Icon name="info" />
                    <p>
                      <b>{lead}</b> Before approving, find the payment in the clinic’s GCash or bank history, not only on the picture.
                    </p>
                  </div>
                ) : null}
                <p className="row-actions">
                  <a
                    className="btn btn-primary"
                    href={reviewHref(p.paymentId)}
                    aria-label={`Review ${p.childFirstName}’s proof`}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpen(p.paymentId);
                    }}
                  >
                    Review
                  </a>
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

// ---- the add page: /staff/payments/add?seat=…&from=list|session ----

interface Picture {
  readonly dataUrl: string;
  readonly type: PictureType;
  readonly size: number;
  /** Which choice of picture this is: a new choice is a changed answer, so a new Idempotency-Key (§11.5). */
  readonly pick: string;
}

/** The states above the form that stays open (SU-56, SU-62, SU-64 to SU-69). All NEEDS CLINIC APPROVAL. */
const STAFF_TRY_AGAIN: Partial<Record<UploadRefusal | 'network_unchecked', { id: string; title: string; text: string }>> = {
  network: {
    id: 'SU-56',
    title: 'We couldn’t tell if the screenshot was added',
    text: 'The connection dropped or something went wrong on our side. The picture and your answers are still here. Check the signal or Wi-Fi, then press Add again. It won’t be added twice.',
  },
  too_many_uploads: {
    id: 'SU-62',
    title: 'Too many uploads for now',
    text: 'The picture and your answers are still here. Wait a while, then press Add again.',
  },
  // Never "nothing was added": an earlier try may have been saved and its reply lost.
  not_found: {
    id: 'SU-69',
    title: 'We couldn’t find that booking',
    text: 'Look in To review first. If the screenshot isn’t there, open the booking from No proof yet and add it again.',
  },
  in_progress: {
    id: 'SU-64',
    title: 'The screenshot is still being saved',
    text: 'Wait a moment, then press Add again. If it arrived, it won’t be added twice.',
  },
  busy: {
    id: 'SU-65',
    title: 'Please try again in a moment',
    text: 'The system is busy right now. The picture and your answers are still here. Wait a moment, then press Add again. It won’t be added twice.',
  },
  bad_request: {
    id: 'SU-66',
    title: 'The screenshot wasn’t added',
    text: 'Something in the form couldn’t be used. Check the answers, then press Add again.',
  },
  // An unsure 422 whose seat could not be read again.
  network_unchecked: {
    id: 'SU-67',
    title: 'We couldn’t tell if the screenshot was added',
    text: 'Look in To review first. If the screenshot isn’t there, open the seat from No proof yet and add it again.',
  },
  reused: {
    id: 'SU-68',
    title: 'We couldn’t tell if the screenshot was added',
    text: 'We checked this seat again and no screenshot is waiting on it. Choose the picture again, check the answers, then press Add.',
  },
};

type FieldKey = 'method' | 'picture' | 'reference';
type Errors = Partial<Record<FieldKey, { summary: string; text: string; flag?: string }>>;

function SeatCard({ seat, label, chip }: { seat: PaymentSeat; label: string; chip: 'waiting' | 'review' }) {
  return (
    <section className="pp-seat" aria-label={label}>
      <p className="pp-eyebrow">{label}</p>
      <p className="pp-child">{childFull(seat)}</p>
      <p className="pp-parent">Parent: {seat.parentName}</p>
      <dl className="pp-dl">
        <dt>Session</dt>
        <dd>{seat.service}</dd>
        <dt>When</dt>
        <dd>{whenTo(seat.start, seat.end)}</dd>
      </dl>
      <p className="chips">
        <ModeChip mode={seat.mode} />
        {chip === 'waiting' ? (
          <span className="chip-status chip-a">
            <Icon name="wallet" />
            Waiting for payment
          </span>
        ) : (
          <span className="chip-status chip-i">
            <Icon name="clock" />
            Proof waiting for review
          </span>
        )}
      </p>
    </section>
  );
}

function backOf(from: string | null, seat: PaymentSeat | null): { href: string; label: string } {
  if (from === 'session' && seat) return { href: sessionHref(seat), label: 'Back to the session' };
  return { href: '/staff/payments', label: 'No proof yet' };
}

type ClosedReason = SeatClosedReason;

/** Why the seat as read can't take a screenshot. */
const closedReason = seatClosedReason;

/** Why a seat can't take a screenshot, in the spec's words (SU-57 to SU-61; SU-98 at the limit when the link has ended). */
function Closed({ seat, reason, back }: { seat: PaymentSeat; reason: ClosedReason; back: { href: string; label: string } }) {
  let title: string;
  let text: string;
  let more: string | null = null;
  let extra: ReactNode = null;
  // All five are NEEDS CLINIC APPROVAL. They describe the seat only, never whether this try was added: after an
  // unsure 422 the earlier try may have arrived.
  let flag: string;
  if (reason === 'already_paid') {
    title = `${seat.childFirstName}’s seat is already paid`;
    text = `A screenshot for this seat was approved${seat.approvedAt ? ` on ${dayTime(seat.approvedAt)}` : ''}. It doesn’t need another one.`;
    flag = 'SU-57';
  } else if (reason === 'session_cancelled') {
    title = 'This session was cancelled';
    text = `${seat.childFirstName}’s ${shortDay(dateOf(seat.start))} session was cancelled, so this seat can’t take a screenshot now.`;
    flag = 'SU-58';
  } else if (reason === 'proof_waiting') {
    title = 'A screenshot is already waiting for review';
    const who = seat.waiting ? ` (${seat.waiting.source === 'portal' ? 'sent by the family in the portal' : 'added by staff'}, ${dayTime(seat.waiting.addedAt)})` : '';
    text = `This seat already has one screenshot waiting${who}. Review that one first. You can add another only if you reject it.`;
    flag = 'SU-59';
    extra = (
      <a className="btn btn-tonal" href={seat.waiting ? reviewHref(seat.waiting.paymentId) : '/staff/payments?tab=review'}>
        Review the waiting one
      </a>
    );
  } else if (reason === 'proof_limit') {
    title = 'This seat already has 3 screenshots';
    const [first, then] = limitText(seat);
    text = first ?? '';
    more = then ?? null;
    flag = seat.contactLinked ? 'SU-60' : 'SU-98';
    if (!seat.contactLinked) {
      extra = (
        <a className="link-btn" href={sessionHref(seat)}>
          Open {seat.childFirstName}’s session
        </a>
      );
    }
  } else {
    title = 'This seat can’t take a screenshot now';
    text = 'It isn’t waiting for a payment screenshot. Open the session to see why.';
    flag = 'SU-61';
  }
  return (
    <div className="warn-box pp-alert" role="alert">
      <Icon name="alert" />
      <div>
        <FocusHeading>{title}</FocusHeading>
        <p>
          {text} {more ? null : <Flag kind="clinic" note={`wording (${flag})`} />}
        </p>
        {more ? (
          <p>
            {more} <Flag kind="clinic" note={`wording (${flag})`} />
          </p>
        ) : null}
        <p className="row-actions">
          {extra}
          <a className="link-btn" href={back.href}>
            {back.label === 'No proof yet' ? 'Back to No proof yet' : back.label}
          </a>
        </p>
      </div>
    </div>
  );
}

export function StaffAddProof() {
  const session = usePrivatePage('staff');
  const query = useQuery();
  const seatId = query?.get('seat') ?? null;
  const from = query?.get('from') ?? null;
  const [tick, setTick] = useState(0);
  const [got, setGot] = useState<{ key: string; data: Loaded<PaymentSeat> } | null>(null);
  const [added, setAdded] = useState<PaymentSeat | null>(null);
  const office = session !== null && isOffice(session);
  const key = `${seatId}|${tick}`;

  useEffect(() => {
    if (!office || !seatId) return;
    let live = true;
    void api
      .GET('/api/v1/staff/seats/{participantId}/payment', { params: { path: { participantId: seatId } } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setGot({ key, data: data ?? (response.status === 404 || response.status === 400 ? 'missing' : 'error') });
      })
      .catch(() => live && setGot({ key, data: 'error' }));
    return () => {
      live = false;
    };
  }, [office, seatId, key]);

  // No name in the tab title (browser history keeps it, SKILL.md §1.6); the heading below names the child.
  const isAdded = added !== null;
  useEffect(() => {
    if (!isAdded) return;
    const before = document.title;
    document.title = 'Screenshot added, staff | Love Faith Hope';
    return () => {
      document.title = before;
    };
  }, [isAdded]);

  if (!session) return <ShellLoading />;
  const data: Loaded<PaymentSeat> = query === null ? 'loading' : !seatId ? 'missing' : got?.key === key ? got.data : 'loading';
  const seat = typeof data === 'object' ? data : null;
  const back = backOf(from, seat);

  return (
    <AppShell kind="staff" active={from === 'session' ? 'mycal' : 'proofs'} session={session}>
      <a className="link-btn bk-back" href={back.href}>
        <Icon name="chevl" />
        {back.label}
      </a>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>
            Add payment <span className="grad">screenshot</span>
          </h1>
        </div>
      </div>
      {!office ? <NotForThisAccount /> : null}
      {office && data === 'loading' ? <Skeleton label="Loading the booking…" /> : null}
      {office && data === 'error' ? (
        <LoadError title="The booking didn’t load" text="Nothing was changed. Check the connection, then try again." onRetry={() => setTick((t) => t + 1)} />
      ) : null}
      {office && (data === 'loading' || data === 'error') ? (
        <p className="hint">
          <Flag kind="clinic" note="loading and error wording (SU-69b)" />
        </p>
      ) : null}
      {office && data === 'missing' ? (
        <section className="card panel empty-card" aria-labelledby="gone-h">
          <h2 id="gone-h">We couldn’t find that booking</h2>
          <p>
            Open it from the No proof yet list and try again. <Flag kind="clinic" note="wording (SU-69)" />
          </p>
          <p>
            <a className="btn btn-tonal" href="/staff/payments">
              Open No proof yet
            </a>
          </p>
        </section>
      ) : null}
      {seat && added ? <Added seat={added} from={from} /> : null}
      {seat && !added && !seat.canAdd ? <Closed seat={seat} reason={closedReason(seat)} back={back} /> : null}
      {seat && !added && seat.canAdd ? <AddForm seat={seat} back={back} onAdded={setAdded} /> : null}
    </AppShell>
  );
}

/** After adding, from the seat in the answer: the link may have ended while the form was open (SU-94 to SU-96). */
function Added({ seat, from }: { seat: PaymentSeat; from: string | null }) {
  const reach = reachOf(seat);
  const back = from === 'session' ? { href: sessionHref(seat), label: 'Back to the session' } : { href: '/staff/payments', label: 'Back to No proof yet' };
  return (
    <div className="bk-done pp-done">
      <div className="alert-box ok" role="status">
        <Icon name="check" />
        <div>
          <FocusHeading className="pp-done-h">Screenshot added to {seat.childFirstName}’s seat</FocusHeading>
          <p>
            {addedNote(seat)} {reach === 'emailed' ? null : <Flag kind="clinic" note="SU-94" />}
          </p>
        </div>
      </div>
      <div className="card panel">
        <SeatCard seat={seat} label="Added to" chip="review" />
      </div>
      {reach === 'ended' ? (
        <SeatEndedBox seat={seat} text={endedAdd(seat, true)} note="SU-96">
          <a className="link-btn" href={back.href}>
            {back.label}
          </a>
        </SeatEndedBox>
      ) : (
        <section className="card panel" aria-labelledby="next-h">
          <h2 id="next-h">Next</h2>
          <ol className="pp-next">
            <li>Review the screenshot: check the payment is in the clinic’s GCash or bank history.</li>
            <li>
              {addedNext(seat)} {reach === 'emailed' ? null : <Flag kind="clinic" note="SU-95" />}
            </li>
          </ol>
          <p className="row-actions">
            <a className="btn btn-primary" href={seat.waiting ? reviewHref(seat.waiting.paymentId) : '/staff/payments?tab=review'}>
              Review now
            </a>
            <a className="btn btn-ghost" href={back.href}>
              {back.label}
            </a>
          </p>
        </section>
      )}
    </div>
  );
}

function AddForm({ seat: opened, back, onAdded }: { seat: PaymentSeat; back: { href: string; label: string }; onAdded: (s: PaymentSeat) => void }) {
  // The seat as last read: after some refusals it is read again, and the contact's link may have ended meanwhile.
  const [seat, setSeat] = useState(opened);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [pickError, setPickError] = useState<{ summary: string; text: string; flag?: string } | null>(null);
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [refusal, setRefusal] = useState<{ kind: UploadRefusal; seat: PaymentSeat | null; n: number } | null>(null);
  const [busy, setBusy] = useState(false);
  // One Idempotency-Key per attempt (§11.5): a new key whenever the picture, the method or the reference number
  // changes; the same key for a retry with unchanged answers; dropped after a definite answer (uploadSettles).
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const summaryRef = useRef<HTMLDivElement>(null);
  // The error summary takes focus once it is on the page, also when the server found the error.
  const [summaryTurn, setSummaryTurn] = useState(0);
  useEffect(() => {
    if (summaryTurn > 0) summaryRef.current?.focus();
  }, [summaryTurn]);
  const parent = seat.parentName.split(/\s+/)[0] ?? 'the family';
  const child = seat.childFirstName;
  const reach = reachOf(seat);
  const ended = reach === 'ended';

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setRefusal(null);
    setErrors((old) => ({ ...old, picture: undefined }));
    if (!file) return;
    const unreadable = { summary: 'The picture couldn’t be read', text: 'This picture couldn’t be read. Choose it again.', flag: 'SU-54b' };
    // A device may refuse to read the file here already (moved, or not downloaded from the cloud yet).
    const head = await file.slice(0, 12).arrayBuffer().catch(() => null);
    if (!head) {
      e.target.value = '';
      setPicture(null);
      setPickError(unreadable);
      return;
    }
    const check = checkPicture(new Uint8Array(head), file.size);
    if (!check.ok) {
      setPicture(null);
      setPickError(
        check.problem === 'type'
          ? { summary: typeSummary(check.kind), text: typeError(check.kind, ended), flag: ended ? 'SU-99' : undefined }
          : { summary: 'The picture is larger than 5 MB', text: sizeError(check.mb, ended), flag: ended ? 'SU-99' : undefined },
      );
      e.target.value = '';
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('read'));
      reader.readAsDataURL(file);
    }).catch(() => null);
    e.target.value = ''; // the input keeps no file (and no file name) once read
    if (!dataUrl) {
      setPickError(unreadable);
      return;
    }
    setPickError(null);
    setPicture({ dataUrl, type: check.type, size: file.size, pick: crypto.randomUUID() });
  }

  function validate(): Errors {
    const out: Errors = {};
    if (!method) out.method = { summary: 'Choose how the family paid', text: 'Choose how the family paid: GCash or bank transfer.' };
    if (pickError) out.picture = pickError;
    else if (!picture) out.picture = { summary: 'Choose the screenshot', text: 'Choose the screenshot the family sent.' };
    if (!referenceOk(reference)) {
      out.reference = { summary: 'Check the reference number', text: 'Use only letters, numbers, spaces and dashes, up to 40. Or leave it empty.' };
    }
    return out;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const found = validate();
    setErrors(found);
    setRefusal(null);
    if (Object.keys(found).length > 0 || !picture || !method) {
      setSummaryTurn((n) => n + 1);
      return;
    }
    setBusy(true);
    const ref = reference.trim();
    const idemKey = keys.keyFor(JSON.stringify({ p: picture.pick, m: method, r: ref }));
    try {
      const { data, error: err, response } = await api.POST('/api/v1/staff/seats/{participantId}/payment-proofs', {
        params: { path: { participantId: seat.participantId }, header: { 'Idempotency-Key': idemKey } },
        body: { method, image: base64Of(picture.dataUrl), ...(ref ? { referenceNo: ref } : {}) },
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        keys.settle();
        setPicture(null); // drop the in-memory copy (spec §6.9)
        onAdded(data.seat);
        return;
      }
      const p = problemOf(err);
      const kind = refusalOf(response.status, p?.code, p?.errors?.[0]?.code);
      if (uploadSettles(kind)) keys.settle();
      if (kind === 'type' || kind === 'size') {
        // The server's own check disagreed with the browser's: the picture can't be used (SU-51, SU-52b).
        const why = kind === 'type' ? { summary: typeSummary(null), text: typeError(null) } : { ...serverSize(ended), flag: ended ? 'SU-99' : 'SU-52b' };
        setPicture(null);
        setPickError(why);
        setErrors({ picture: why });
        setSummaryTurn((n) => n + 1);
        return;
      }
      let fresh: PaymentSeat | null = null;
      if (kind === 'already_paid' || kind === 'session_cancelled' || kind === 'proof_waiting' || kind === 'proof_limit' || kind === 'seat_not_open' || kind === 'reused') {
        // Read the seat again: it shows where the seat stands (and, after an unsure 422, whether it was added).
        const again = await api.GET('/api/v1/staff/seats/{participantId}/payment', { params: { path: { participantId: seat.participantId } } }).catch(() => null);
        fresh = again?.data ?? null;
        if (fresh) setSeat(fresh);
      }
      if (kind === 'reused') setPicture(null); // a new attempt starts from a new choice of picture
      setRefusal({ kind, seat: fresh, n: Date.now() });
    } catch {
      setRefusal({ kind: 'network', seat: null, n: Date.now() });
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setPicture(null);
    window.location.assign(back.href);
  }

  const shown = Object.entries(errors).filter(([, v]) => v) as [FieldKey, { summary: string; text: string }][];
  const fieldIds: Record<FieldKey, string> = { method: 'pp-m-gcash', picture: 'pp-file', reference: 'pp-ref' };
  const pictureError = errors.picture ?? pickError;

  if (
    refusal &&
    (refusal.kind === 'already_paid' ||
      refusal.kind === 'session_cancelled' ||
      refusal.kind === 'proof_waiting' ||
      refusal.kind === 'proof_limit' ||
      refusal.kind === 'seat_not_open')
  ) {
    return <Closed seat={refusal.seat ?? seat} reason={refusal.kind} back={back} />;
  }
  // 403: this account can't add screenshots (SU-63); the seat is no longer shown.
  if (refusal?.kind === 'forbidden') return <NotForThisAccount focus />;
  // An unsure 422: the seat read again decides. Closed (a screenshot waiting, approved, cancelled, at the limit):
  // its closed state. Not readable: say so. Open with nothing waiting: SU-68 (STAFF_TRY_AGAIN.reused).
  const unsure = refusal?.kind === 'reused' ? afterUnsureUpload(refusal.seat) : null;
  if (refusal?.seat && unsure && unsure !== 'open' && unsure !== 'unchecked') {
    return <Closed seat={refusal.seat} reason={unsure} back={back} />;
  }
  const tryAgain = refusal ? STAFF_TRY_AGAIN[unsure === 'unchecked' ? 'network_unchecked' : refusal.kind] : undefined;

  return (
    <div className="bk-grid pp-grid">
      <form className="bk-form" onSubmit={(e) => void submit(e)} noValidate aria-describedby="pp-note">
        {ended ? <SeatEndedBox seat={seat} text={endedAdd(seat, false)} note="SU-96" /> : null}
        {shown.length > 0 ? (
          <div className="err-summary" role="alert" tabIndex={-1} ref={summaryRef}>
            <h2>
              <Icon name="alert" />
              There is a problem
            </h2>
            <ul>
              {shown.map(([k, v]) => (
                <li key={k}>
                  <a href={`#${fieldIds[k]}`}>{v.summary}</a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {refusal && tryAgain ? (
          <div className="warn-box pp-alert" role="alert" key={refusal.n}>
            {/* wifioff for a dropped connection, clock for "still being saved" (SU-64), alert for the rest (leftovers.md item 5). */}
            <Icon name={refusal.kind === 'network' ? 'wifioff' : refusal.kind === 'in_progress' ? 'clock' : 'alert'} />
            <div>
              <FocusHeading>{tryAgain.title}</FocusHeading>
              <p>
                {tryAgain.text} <Flag kind="clinic" note={`upload error wording (${tryAgain.id})`} />
              </p>
            </div>
          </div>
        ) : null}

        <div className="card panel">
          <SeatCard seat={seat} label="This screenshot goes to" chip="waiting" />
        </div>

        <fieldset className="field" aria-describedby={errors.method ? 'pp-m-err' : undefined}>
          <legend>How did the family pay?</legend>
          {errors.method ? (
            <p className="err" id="pp-m-err">
              <Icon name="alert" />
              <span>{errors.method.text}</span>
            </p>
          ) : null}
          <div className="radios pp-methods">
            {METHODS.map((m) => (
              <div className="radio" key={m.id}>
                <input
                  type="radio"
                  id={m.id === 'gcash' ? 'pp-m-gcash' : 'pp-m-bank'}
                  name="method"
                  value={m.id}
                  checked={method === m.id}
                  onChange={() => {
                    setMethod(m.id);
                    setErrors((old) => ({ ...old, method: undefined }));
                  }}
                />
                <label htmlFor={m.id === 'gcash' ? 'pp-m-gcash' : 'pp-m-bank'}>{m.label}</label>
              </div>
            ))}
          </div>
        </fieldset>

        <div className="field">
          <label htmlFor="pp-file">The screenshot</label>
          <p className="hint" id="pp-file-hint">
            The picture the family sent you by Messenger or email. PNG, JPG or WebP, up to 5 MB.
          </p>
          {pictureError ? (
            <p className="err" id="pp-file-err">
              <Icon name="alert" />
              <span>
                {pictureError.text} {pictureError.flag ? <Flag kind="clinic" note={`wording (${pictureError.flag})`} /> : null}
              </span>
            </p>
          ) : null}
          <div className={`pp-pick${picture ? ' chosen' : ''}`}>
            <input
              id="pp-file"
              className="pp-file"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void onPick(e)}
              aria-describedby={`pp-file-hint${pictureError ? ' pp-file-err' : ''}`}
              aria-invalid={pictureError ? true : undefined}
            />
            {picture ? (
              <div className="pp-chosen">
                <p>
                  <b>
                    {typeWord(picture.type)} picture, {sizeText(picture.size)}
                  </b>
                </p>
                <img className="pp-thumb pp-thumb-phone" src={picture.dataUrl} alt="Payment screenshot you chose" />
                <p>Before you add it, check:</p>
                <ul className="pp-checks">
                  <li>
                    <Icon name="tick" />
                    <span>It is from {parent}’s family (the name or number on it).</span>
                  </li>
                  <li>
                    <Icon name="tick" />
                    <span>The whole success screen shows.</span>
                  </li>
                </ul>
                <label className="btn btn-ghost btn-block pp-again" htmlFor="pp-file">
                  <Icon name="image" />
                  Choose a different picture
                </label>
              </div>
            ) : (
              <label className="pp-drop" htmlFor="pp-file">
                <Icon name="image" />
                <b>Choose the picture</b>
                <span>From this device’s photos or files</span>
              </label>
            )}
          </div>
        </div>

        <div className="field">
          <label htmlFor="pp-ref">
            Reference number <span className="opt">(optional)</span>
          </label>
          <p className="hint" id="pp-ref-hint">
            If you can read it on the screenshot. Letters, numbers, spaces and dashes only.
          </p>
          {errors.reference ? (
            <p className="err" id="pp-ref-err">
              <Icon name="alert" />
              <span>{errors.reference.text}</span>
            </p>
          ) : null}
          <input
            id="pp-ref"
            className="input"
            type="text"
            inputMode="text"
            autoComplete="off"
            maxLength={40}
            value={reference}
            onChange={(e) => {
              setReference(e.target.value);
              if (errors.reference && referenceOk(e.target.value)) setErrors((old) => ({ ...old, reference: undefined }));
            }}
            aria-describedby={`pp-ref-hint${errors.reference ? ' pp-ref-err' : ''}`}
            aria-invalid={errors.reference ? true : undefined}
          />
        </div>

        <div className="info-box" id="pp-note">
          <Icon name="info" />
          <p>
            <b>Adding doesn’t confirm the seat.</b> {addingNote(seat)} {reach === 'emailed' ? null : <Flag kind="clinic" note="SU-93" />}
          </p>
        </div>

        <div role="status" aria-live="polite">
          {busy ? (
            <p className="pp-sending">
              <span className="spinner" aria-hidden="true" />
              <span>
                <b>Adding the screenshot to {child}’s seat</b> On slow data this can take up to a minute. Keep this page open.
              </span>
            </p>
          ) : null}
        </div>

        <p className="bk-actions row">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            <Icon name="chevr" />
            Add to {child}’s seat
          </button>
          <button className="btn btn-ghost" type="button" onClick={cancel} disabled={busy}>
            Cancel
          </button>
        </p>
        <p className="bk-note">
          <Icon name="book" />
          <span>
            The change log keeps who added it, when, and the method. Never the picture or the reference number. {parent} isn’t emailed when you add it.
          </span>
        </p>
      </form>

      <aside className="bk-aside">
        {picture ? (
          <section className="card panel pp-preview" aria-labelledby="pp-prev-h">
            <h2 id="pp-prev-h">The picture you chose</h2>
            <img className="pp-thumb" src={picture.dataUrl} alt="Payment screenshot you chose" />
            <p className="bk-note">
              <Icon name="lock" />
              <span>Shown from this device only. Nothing is sent until you press Add.</span>
            </p>
          </section>
        ) : (
          <section className="card panel" aria-labelledby="pp-from-h">
            <h2 id="pp-from-h">Where this comes from</h2>
            <p>Save the picture the family sent on Messenger or by email to this device, then choose it here.</p>
            <p>
              After adding it, delete the copy from this device’s photos or downloads. <Flag kind="clinic" note="§16.79" />
            </p>
          </section>
        )}
      </aside>
    </div>
  );
}
