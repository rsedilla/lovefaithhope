'use client';

import { useRouter } from 'next/navigation';
import { type ChangeEvent, type FormEvent, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import { type ReadAgain, isWaiting, joinSeat, joinSession, seatUntilEnd, zoneView } from '@/lib/join';
import {
  CANCEL_BOX,
  MOVE_BOX,
  SAVING_PAUSE_MS,
  type PortalAppointmentDetail,
  type PortalSeatDetail,
  type Refusal,
  type Slot,
  attemptKeys,
  changeState,
  chipOf,
  dayTime,
  dayTimeYear,
  lastBookableDay,
  moreText,
  paidSomething,
  payState,
  periodText,
  possessive,
  refusalOf,
  removeAnswer,
  removeMoreText,
  removeState,
  sessionOver,
  settlesChange,
  whenLong,
} from '@/lib/parent-booking';
import {
  METHODS,
  type PaymentMethod,
  type PictureType,
  base64Of,
  checkPicture,
  parentReason,
  referenceOk,
  rejectedHeading,
  type UploadRefusal,
  refusalOf as uploadRefusalOf,
  uploadSettles,
  sizeText,
  typeWord,
} from '@/lib/payments';
import { manilaToday } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon, type IconName } from '../Icon';
import { MessengerLink } from '../Messenger';
import { StatusChip } from '../StatusChip';
import { AppShell, ShellLoading } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { leaveIfSignedOut, useQuery } from '../staff/ScheduleParts';
import { FaceToFaceWhere } from './Book';
import { JoinLive, JoinZone, useFocusRescue, useJoinClock, useJoinSpeech, useJoinTaps } from './JoinZone';
import { type Live, type Load, useLive } from './live';
import { SendButton } from './ChildForm';
import { BackLink, ContactButtons, FreeTimes, HelpLine, Notice, StillNotWorking, Track, useOnline, useTitle } from './parts';

// S4 Appointment, S5 Move, S6 Cancel (design/parent-booking/spec.md §3; PRD FR-27, FR-31) and the parent's
// payment states on S4 (design/payment-proof/ option A; design/staff-proof-upload/spec.md PP-01 to PP-08b;
// ADR 0047). Every rule is the API's (SKILL.md §5.15, §5.23-5.25): whether the session can still be changed and
// until when, the notice period, where the payment stands and how many screenshots the seat still takes. The
// appointment ID travels in the query string only (§2.3, §2.4). The tab title never names the child
// (design/staff-proof-upload/spec.md, accessibility). Nothing is stored on the device (§9.9).

/** A message for S4 after a move (spec S4), kept in memory between S5 and S4 only. */
let flash: { id: string; start: string; emailed: boolean } | null = null;

/** "Your screenshot is removed" on S4 (PP-70, PP-71), kept in memory between the confirm page and S4 only (§9.9). */
let removed: { id: string; more: boolean } | null = null;

const NO_JOIN: RefObject<ReadonlySet<string>> = { current: new Set<string>() };

/** `waiting`: the Join taps on this page without an answer (S4 only). */
function useAppointment(id: string | null, ready: boolean, waiting = NO_JOIN): Live<PortalAppointmentDetail> {
  const get = useCallback(async () => {
    const { data, response } = await api.GET('/api/v1/portal/appointments/{appointmentId}', { params: { path: { appointmentId: id ?? '' } } });
    return { data, status: response.status };
  }, [id]);
  const live = useLive(ready && id ? get : null, waiting);
  return id === '' ? { ...live, load: { state: 'missing' } } : live;
}

function seatOf(a: PortalAppointmentDetail): PortalSeatDetail {
  return a.seats.find((s) => s.own) ?? a.seats[0]!;
}

function nameOf(a: PortalAppointmentDetail): string {
  return seatOf(a).firstName ?? 'Your child';
}

function Frame({ load, onRetry, children }: { load: Load<PortalAppointmentDetail>; onRetry: () => void; children: (a: PortalAppointmentDetail, at: number) => React.ReactNode }) {
  if (load.state === 'loading') {
    return (
      <div className="skel-wrap" role="status">
        <span className="sr">Loading.</span>
        <span className="skel" aria-hidden="true" />
        <span className="skel" aria-hidden="true" />
      </div>
    );
  }
  if (load.state === 'missing') {
    return (
      <>
        <div className="phead">
          <div>
            <h1 tabIndex={-1} id="pb-missing-h">We couldn’t find this appointment</h1>
            <p>
              It may have been changed, or the link is not complete. <Flag kind="clinic" note="error wording" />
            </p>
          </div>
        </div>
        <p>
          <a className="btn btn-primary" href="/portal">
            See my appointments
          </a>
        </p>
      </>
    );
  }
  if (load.state === 'error') {
    return (
      <Notice kind="alert" title="We couldn’t load this appointment">
        <p>
          Check your signal or Wi-Fi, then try again. <Flag kind="clinic" note="error wording" />
        </p>
        <p>
          <button className="btn btn-primary" type="button" onClick={onRetry}>
            Try again
          </button>
        </p>
      </Notice>
    );
  }
  return <>{children(load.data, load.at)}</>;
}

/** The "Too close to the session to change it here" box (spec S4), with Messenger and Call. */
function TooLate({ a, alert, messengerPrimary, buttons = true }: { a: PortalAppointmentDetail; alert: boolean; messengerPrimary: boolean; buttons?: boolean }) {
  const body = (
    <>
      <p>
        Changes on the website close {periodText(a.noticeMinutes)} before the session. Message or call the clinic and we’ll help. <span lang="fil">Paki-message o tawagan po kami.</span> <Flag kind="clinic" note="FR-27, booking rules Q16; Taglish line" />
      </p>
      {buttons ? <ContactButtons messengerPrimary={messengerPrimary} /> : null}
    </>
  );
  return alert ? (
    <Notice kind="alert" icon="clock" title="Too close to the session to change it here">
      {body}
    </Notice>
  ) : (
    <div className="warn-box pb-box">
      <Icon name="clock" />
      <div>
        <b>Too close to the session to change it here</b>
        {body}
      </div>
    </div>
  );
}

/**
 * The website can't move or cancel this session at all (PB-36). It never says why, and gives no sign of anyone
 * else in the session (SKILL.md §4.4; CLAUDE.md case 2).
 */
function NotHere({ messengerPrimary, buttons = true }: { messengerPrimary: boolean; buttons?: boolean }) {
  // PB-36 is a plain fact, not a warning: the calm info box, told from PB-35 by its icon and words
  // (design/parent-booking/leftovers.md item 4; SKILL.md §13.6).
  return (
    <div className="info-box pb-box">
      <Icon name="info" />
      <div>
        <b>This session can’t be changed on the website</b>
        <p>
          To move or cancel it, message or call the clinic and we’ll help. <span lang="fil">Paki-message o tawagan po kami.</span>{' '}
          <Flag kind="clinic" note="wording and Taglish line" />
        </p>
        {buttons ? <ContactButtons messengerPrimary={messengerPrimary} /> : null}
      </div>
    </div>
  );
}

/** S5 and S6 opened for a session that is over or cancelled (PB-34), with Messenger and Call. */
function Over() {
  return (
    <div className="warn-box pb-box">
      <Icon name="clock" />
      <div>
        <b>This session can’t be changed</b>
        <p>
          It is over or was cancelled. You can book a new time, or message us and we’ll help. <Flag kind="clinic" note="error wording" />
        </p>
        <ContactButtons messengerPrimary />
      </div>
    </div>
  );
}

/** "We're still saving this" on S5 and S6: check the appointments first; the button waits a few seconds (spec §4). */
function StillSaving({ n, text }: { n: number; text: string }) {
  return (
    <Notice kind="alert" icon="clock" title="We’re still saving this" focusKey={n}>
      <p>
        {text} <Flag kind="clinic" note="error wording" />
      </p>
      <p>
        <a className="link-btn" href="/portal">
          See my appointments
        </a>
      </p>
    </Notice>
  );
}

/** The button that leads out of a refused move or cancel (PB-32, PB-33, PB-41, PB-42). */
function SeeAppointment({ id }: { id: string }) {
  return (
    <p>
      <a className="btn btn-primary" href={`/portal/appointment?id=${id}`}>
        See this appointment
      </a>
    </p>
  );
}

/** The way on when the session itself can't be opened any more (PB-37, PB-45). */
function SeeAppointments() {
  return (
    <p>
      <a className="btn btn-primary" href="/portal">
        See my appointments
      </a>
    </p>
  );
}

/** A refusal box with its own main button: the Move or Cancel button below it is then the outline one. */
const boxHasButton = (box: string | null) => box === 'refused' || box === 'unsure' || box === 'missing';

// ---- S4 ----

const onS4 = (el: Element) => !!el.closest('.pb-grid');
const s4Heading = () => document.querySelector<HTMLElement>('main h1, h1');

export function AppointmentPage() {
  const session = usePrivatePage('portal');
  const query = useQuery();
  const id = query === null ? null : (query.get('id') ?? '');
  const waiting = useRef(new Set<string>());
  const live = useRef<HTMLParagraphElement>(null);
  const { load, reload, set, again, refresh, settle } = useAppointment(id, !!session, waiting);
  const [moved] = useState(() => (flash && flash.id === id ? flash : null));
  const [proofRemoved] = useState(() => (removed && removed.id === id ? removed : null));
  // "Upload payment proof" on S3 opens the form straight away (#upload).
  const [uploadOpen, setUploadOpen] = useState(() => typeof window !== 'undefined' && window.location.hash === '#upload');
  const [sent, setSent] = useState(false);
  // A refused upload: the page reads the booking again and says why (M1; §5.24, §5.25).
  const [refused, setRefused] = useState<{ kind: ClosedUpload; n: number } | null>(null);
  useTitle('Appointment');

  useEffect(() => {
    flash = null;
    removed = null;
  }, []);

  // "Join on Zoom" (design/join-session/spec.md): the page follows the clock, and is read again on coming back.
  const readAgain = useCallback(async (): Promise<ReadAgain> => {
    const r = await again();
    if (r.kind === 'unread') return r;
    return { kind: 'read', session: r.kind === 'ready' ? joinSession(r.data, joinSeat(r.data.seats)) : null };
  }, [again]);
  const taps = useJoinTaps({ page: 'appointment', waiting, live, readAgain, onIdle: settle });
  const shown = load.state === 'ready' ? load.data : null;
  const joinable = shown ? { ...joinSession(shown, joinSeat(shown.seats)), firstName: joinSeat(shown.seats)?.firstName ?? null } : null;
  const now = useJoinClock(joinable ? [joinable] : [], refresh);
  useJoinSpeech(joinable ? [joinable] : null, now, 'appointment', taps);
  useFocusRescue(s4Heading, onS4);

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="parent" active="appointments" session={session}>
      <BackLink href="/portal">Appointments</BackLink>
      {/* Outside Frame: it stays, with focus, when the booking read again can't be found or doesn't load. */}
      {refused ? (
        <Notice kind="alert" title={REFUSED_TEXT[refused.kind].title} focusKey={refused.n}>
          <p>
            {REFUSED_TEXT[refused.kind].text} <Flag kind="clinic" note="upload refusal wording" />
          </p>
        </Notice>
      ) : null}
      <JoinLive line={live} />
      <Frame load={load} onRetry={reload}>
        {(a, at) => {
          const own = seatOf(a);
          const name = nameOf(a);
          // The end is checked with the clock; a tap still waiting for its answer is finished first (spec §6).
          const tap = taps.tapOf(a.id);
          const over = sessionOver(a, own, isWaiting(tap) ? at : now);
          const seat = over ? own : seatUntilEnd(own);
          const pay = payState(seat);
          const chip = chipOf(seat.state);
          const change = over ? 'over' : changeState(a, seat, at);
          const s = joinSession(a, joinSeat(a.seats));
          const view = zoneView(s, now, tap, { page: 'appointment', nextStepsShown: pay === 'checking_own' || pay === 'checking_clinic' });
          // One solid button (spec §7): while Join shows, or its message has Messenger, the boxes below have none.
          const joinShows = !!view && (view.button !== null || view.message === 'refused');
          const messengerPrimary = !joinShows && (pay === 'none' || pay.startsWith('approved'));
          const boxButtons = view?.message !== 'refused';
          return (
            <>
              {moved ? (
                <Notice kind="ok" title={`Moved to ${dayTime(moved.start)}.`}>
                  {moved.emailed ? <p>We emailed you the new time.</p> : null}
                </Notice>
              ) : null}
              {proofRemoved && !sent ? (
                <Notice kind="ok" title="Your screenshot is removed">
                  <p>
                    {proofRemoved.more
                      ? 'The clinic won’t check it. Upload the right picture when you’re ready.'
                      : 'The clinic won’t check it. This booking can’t take another screenshot here, so message or call us to finish it.'}{' '}
                    <Flag kind="clinic" note="PP-70, PP-71" />
                  </p>
                </Notice>
              ) : null}
              {sent ? (
                <Notice kind="ok" title="We received your proof">
                  <p>
                    <span lang="fil">Salamat po!</span> We’ll email you when your booking is confirmed. You can also check this page.{' '}
                    <Flag kind="clinic" note="wording and Taglish line" />
                  </p>
                </Notice>
              ) : null}
              <div className="phead">
                <div>
                  <h1 tabIndex={-1} id="pb-s4-h">
                    {possessive(name)} {a.service}
                  </h1>
                  {seat.firstName ? null : (
                    <p className="hint">
                      <Flag kind="clinic" note="“Your child” when the name is missing" />
                    </p>
                  )}
                </div>
              </div>
              <div className="bk-grid pb-grid">
                <div className="pb-col">
                  <section className="card pb-card" aria-label="When and how">
                    <p className="pb-chips-row">
                      <StatusChip kind={a.mode === 'online' ? 'online' : 'f2f'} />
                      {pay === 'checking_clinic' ? (
                        <span className="chip-status chip-i">
                          <Icon name="clock" />
                          Checking your payment
                        </span>
                      ) : pay === 'checking_own' ? (
                        <span className="chip-status chip-i">
                          <Icon name="clock" />
                          Checking your proof
                        </span>
                      ) : a.status === 'completed' ? (
                        <span className="chip-status chip-i">
                          <Icon name="check" />
                          Done
                        </span>
                      ) : chip ? (
                        <StatusChip kind={chip} />
                      ) : null}
                    </p>
                    <p className="pb-when" id="pb-s4-when">
                      {whenLong(a.start, a.end)}
                    </p>
                    <p>
                      With the clinic’s therapist. Philippine time. <Flag kind="clinic" note="therapist name and title (§14.2-14.3)" />
                    </p>
                    {view ? (
                      <JoinZone
                        session={s}
                        firstName={joinSeat(a.seats)?.firstName ?? null}
                        view={view}
                        tap={tap}
                        onTap={() => taps.tap(s)}
                        describedBy="pb-s4-h pb-s4-when"
                        primary
                        nameShown={false}
                      />
                    ) : null}
                    {a.mode === 'face_to_face' && !over ? <FaceToFaceWhere /> : null}
                  </section>

                  {!over && pay !== 'none' ? (
                    <PaymentPart
                      a={a}
                      seat={seat}
                      open={uploadOpen}
                      onOpen={() => setUploadOpen(true)}
                      onClose={() => setUploadOpen(false)}
                      onSent={(fresh) => {
                        // Only a 201 gets here: the screenshot was saved.
                        setUploadOpen(false);
                        setRefused(null);
                        setSent(true);
                        if (fresh) set(fresh);
                        else reload();
                      }}
                      onRefused={(kind) => {
                        // This try was refused: read the seat again and show where it really stands, with the reason.
                        setUploadOpen(false);
                        setSent(false);
                        setRefused({ kind, n: Date.now() });
                        reload();
                      }}
                    />
                  ) : null}

                  {over ? null : change === 'open' ? (
                    <section className="card pb-card" aria-labelledby="pb-change-h">
                      <h2 id="pb-change-h">Need to change it?</h2>
                      <p>
                        You can move or cancel here until {dayTimeYear(a.changeUntil)} ({periodText(a.noticeMinutes)} before). After that, please contact the clinic.{' '}
                        <Flag kind="clinic" note="FR-27, heading wording" />
                      </p>
                      <p className="pb-actions">
                        <a className="btn btn-ghost" href={`/portal/appointment/move?id=${a.id}`}>
                          Move this session
                        </a>
                        <a className="btn btn-ghost" href={`/portal/appointment/cancel?id=${a.id}`}>
                          Cancel this session
                        </a>
                      </p>
                    </section>
                  ) : change === 'too_late' ? (
                    <TooLate a={a} alert={false} messengerPrimary={messengerPrimary} buttons={boxButtons} />
                  ) : (
                    <NotHere messengerPrimary={messengerPrimary} buttons={boxButtons} />
                  )}
                </div>
              </div>
            </>
          );
        }}
      </Frame>
      <HelpLine text="Questions about this appointment?" />
    </AppShell>
  );
}

// ---- payment states on S4 ----

function PaymentPart({
  a,
  seat,
  open,
  onOpen,
  onClose,
  onSent,
  onRefused,
}: {
  a: PortalAppointmentDetail;
  seat: PortalSeatDetail;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSent: (fresh: PortalAppointmentDetail | null) => void;
  onRefused: (kind: ClosedUpload) => void;
}) {
  const pay = payState(seat);
  const p = seat.payment!;
  const name = seat.firstName ?? 'your child';
  const join = a.mode === 'online' && a.joinWindowMinutes ? ` ${periodText(a.joinWindowMinutes)}` : '';

  if (pay === 'approved_own' || pay === 'approved_clinic') {
    return (
      <section className="card pb-card" aria-labelledby="pb-pay-h">
        <h2 id="pb-pay-h">Payment</h2>
        <p>
          {pay === 'approved_clinic' ? 'The clinic checked your payment. Your booking is confirmed.' : 'Payment approved. Your booking is confirmed.'}{' '}
          <Flag kind="clinic" note="PP-06, PP-23" />
        </p>
      </section>
    );
  }

  if (pay === 'checking_clinic') {
    return (
      <section className="card pb-card" aria-labelledby="pb-pay-h">
        <h2 id="pb-pay-h">Payment</h2>
        <Track
          steps={[
            { label: 'Booked', state: 'done' },
            { label: 'Payment received', state: 'done' },
            { label: 'Clinic confirms', state: 'waiting' },
          ]}
        />
        <div className="info-box pb-box" role="status">
          <Icon name="check" />
          <p>
            <b>The clinic received your payment screenshot and is checking it.</b> You sent it to us by Messenger or email, and we added it to{' '}
            {possessive(name)} booking. You don’t need to send it again.
          </p>
        </div>
        <WhatNext join={join} online={a.mode === 'online'} />
        <p>
          Sent us the wrong picture? <MessengerLink className="pb-inline">Message us</MessengerLink> and we’ll sort it out.
        </p>
        <p className="hint">
          <Flag kind="clinic" note="PP-01 to PP-05" />
        </p>
      </section>
    );
  }

  if (pay === 'checking_own') {
    return (
      <section className="card pb-card" aria-labelledby="pb-pay-h">
        <h2 id="pb-pay-h">Payment</h2>
        <Track
          steps={[
            { label: 'Booked', state: 'done' },
            { label: 'Payment proof sent', state: 'done' },
            { label: 'Clinic confirms', state: 'waiting' },
          ]}
        />
        <p>
          We received your proof and the clinic is checking it. You don’t need to send it again. <Flag kind="clinic" note="wording" />
        </p>
        <WhatNext join={join} online={a.mode === 'online'} />
        <p>
          Sent the wrong picture?{' '}
          <a className="link-btn" href={`/portal/appointment/remove-proof?id=${a.id}`}>
            Remove this screenshot
          </a>{' '}
          <Flag kind="clinic" note="PP-60" />
        </p>
      </section>
    );
  }

  if (pay === 'limit') {
    const reason = p.latest?.from === 'portal' ? parentReason(p.rejectReason, false) : null;
    return (
      <section className="card pb-card" aria-labelledby="pb-pay-h">
        <h2 id="pb-pay-h">This booking has {p.proofs} screenshots</h2>
        <p className="pb-chips-row">
          <StatusChip kind="payment" />
        </p>
        <p>That’s the most we can take for one booking, so the upload button is gone. Message us or call, and we’ll help you finish this booking.</p>
        {reason ? (
          <div className="info-box pb-box">
            <Icon name="info" />
            <p>
              <b>Latest reason from the clinic</b> {reason} <Flag kind="clinic" note="reject reasons (O4)" />
            </p>
          </div>
        ) : null}
        <ContactButtons messengerPrimary />
        <p className="hint">
          <Flag kind="clinic" note="PP-08b" />
        </p>
      </section>
    );
  }

  // upload, rejected_own, rejected_clinic: waiting for payment, with the upload form.
  const reason = pay === 'rejected_own' ? parentReason(p.rejectReason, true) : null;
  return (
    <section className="card pb-card" aria-labelledby="pb-pay-h" id="upload">
      <h2 id="pb-pay-h">{pay === 'rejected_own' ? rejectedHeading(p.rejectReason) : 'Waiting for payment'}</h2>
      <Track
        steps={[
          { label: 'Booked', state: 'done' },
          { label: 'Send payment proof', state: 'now' },
          { label: 'Confirmed', state: 'later' },
        ]}
      />
      {reason ? (
        <div className="warn-box pb-box">
          <Icon name="info" />
          <div>
            <b>Why the clinic couldn’t accept it</b>
            <p>
              {reason} <Flag kind="clinic" note="heading and reject reasons (O4)" />
            </p>
          </div>
        </div>
      ) : null}
      <p>
        To confirm this booking, pay the {a.service} fee by GCash or bank transfer, then upload a screenshot of your payment.{' '}
        <Flag kind="clinic" note="fee amount (§16.64)" />
      </p>
      <div className="info-box pb-box">
        <Icon name="wallet" />
        <p>
          <b>How to pay</b> GCash or bank transfer. The clinic’s account details show here once the clinic gives them.{' '}
          <Flag kind="clinic" note="GCash number and bank account (payment-proof O2)" />
        </p>
      </div>
      {open ? (
        <UploadForm seat={seat} onSent={onSent} onRefused={onRefused} onCancel={onClose} />
      ) : (
        <p>
          <button className="btn btn-primary pb-primary" type="button" onClick={onOpen}>
            <Icon name="image" />
            Upload payment proof
          </button>
        </p>
      )}
      {p.proofs > 0 ? (
        <p>
          {moreText(p.moreAllowed)} <Flag kind="clinic" note="PP-08" />
        </p>
      ) : null}
      <p>
        Please upload your proof before your session. <Flag kind="open" note="§16.58" />
      </p>
    </section>
  );
}

function WhatNext({ join, online }: { join: string; online: boolean }) {
  return (
    <>
      <h3 className="pb-h3">What happens next</h3>
      <ol className="pb-next">
        <li>The clinic checks your payment.</li>
        <li>We email you when your booking is confirmed.</li>
        {online ? <li>The Join button appears here{join} before your session.</li> : null}
      </ol>
    </>
  );
}

// ---- the upload form (design/payment-proof option A) ----

/** Refusals after which the page reads the booking again: the seat's state may have moved on. */
type ClosedUpload = Extract<UploadRefusal, 'already_paid' | 'session_cancelled' | 'proof_waiting' | 'proof_limit' | 'seat_not_open' | 'not_found' | 'reused'>;

/**
 * Why this try added nothing (design/payment-proof/notes.md PP-30 to PP-34): the title speaks only about this
 * try, because an earlier one whose reply was lost may have been saved. The unsure 422 (PP-35) and the 404
 * (PP-36) claim nothing about what was saved. The seat's own state (limit PP-08b, checking, confirmed,
 * cancelled) shows below it, read again.
 */
const REFUSED_TEXT: Record<ClosedUpload, { title: string; text: string }> = {
  proof_limit: {
    title: 'This screenshot wasn’t added',
    text: 'This booking already has 3 screenshots, the most one booking can take. Message us or call, and we’ll help you finish this booking.',
  },
  proof_waiting: {
    title: 'This screenshot wasn’t added',
    text: 'The clinic is already checking a screenshot for this booking. You don’t need to send it again.',
  },
  already_paid: {
    title: 'This screenshot wasn’t added',
    text: 'This booking is already confirmed, so you don’t need to send a payment screenshot.',
  },
  session_cancelled: {
    title: 'This screenshot wasn’t added',
    text: 'This session was cancelled. If you already paid or have a question, please message us.',
  },
  seat_not_open: {
    title: 'This screenshot wasn’t added',
    text: 'This booking can’t take a screenshot now. Message us and we’ll help.',
  },
  not_found: {
    title: 'We can’t take a screenshot here',
    text: 'Check your appointments to see what is booked, or message us and we’ll help.',
  },
  reused: {
    title: 'We couldn’t tell if your screenshot was sent',
    text: 'Please check this booking below. If it says the clinic is checking your payment or proof, you don’t need to send it again. If it still says Waiting for payment, send your screenshot again.',
  },
};

/** PP-40: no reply, or a server error. Whether it arrived is unknown. */
const LOST = {
  title: 'We couldn’t tell if your screenshot arrived',
  text: 'The connection dropped or something went wrong on our side. Your picture and answers are still here. Check your signal or Wi-Fi, then tap Try again. We won’t save it twice.',
};

type FieldKey = 'method' | 'picture' | 'reference';
type Errors = Partial<Record<FieldKey, { summary: string; text: string }>>;
interface Picture {
  dataUrl: string;
  type: PictureType;
  size: number;
  /** Which choice of picture this is: a new choice is a changed answer, so a new Idempotency-Key. */
  pick: string;
}

const WRONG_TYPE = {
  summary: 'This file can’t be used',
  text: 'Please choose a picture (PNG, JPG or WebP). A PDF or other file won’t work. Tip: take a screenshot of the success screen and pick that.',
};
/** PP-45: the server found it too big although the browser's check passed, so no size is named. */
const SERVER_TOO_BIG = {
  summary: 'This picture is too big',
  text: 'We couldn’t take it at this size. Use a screenshot instead of a camera photo, or crop the picture first.',
};
const tooBig = (mb: string) => ({ summary: 'This picture is too big', text: `It is ${mb} MB and the limit is 5 MB. A screenshot is usually much smaller than a camera photo. You can also crop the picture first.` });

function UploadForm({
  seat,
  onSent,
  onRefused,
  onCancel,
}: {
  seat: PortalSeatDetail;
  onSent: (fresh: PortalAppointmentDetail | null) => void;
  onRefused: (kind: ClosedUpload) => void;
  onCancel: () => void;
}) {
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [pickError, setPickError] = useState<{ summary: string; text: string } | null>(null);
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [failed, setFailed] = useState<{ icon: IconName; title: string; text: string; n: number } | null>(null);
  const [busy, setBusy] = useState(false);
  // One Idempotency-Key per attempt (§11.5): a new key whenever an answer changes (the picture, the method or
  // the reference number), the same key for a retry with unchanged answers, as on S2 (attemptKeys).
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const summaryRef = useRef<HTMLDivElement>(null);
  // The error summary takes focus once it is on the page, also when the server found the error.
  const [summaryTurn, setSummaryTurn] = useState(0);
  useEffect(() => {
    if (summaryTurn > 0) summaryRef.current?.focus();
  }, [summaryTurn]);
  const failRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.getElementById('pp-m-gcash')?.focus();
  }, []);

  // The box above the form takes focus once it is on the page (spec §4 "Announced / focus").
  useEffect(() => {
    if (failed) failRef.current?.focus();
  }, [failed]);

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setFailed(null);
    setErrors((old) => ({ ...old, picture: undefined }));
    if (!file) return;
    const unreadable = { summary: 'The picture couldn’t be read', text: 'Choose it again, or choose another screenshot.' };
    // A phone may refuse to read the file here already (moved, or not downloaded from the cloud yet).
    const head = await file.slice(0, 12).arrayBuffer().catch(() => null);
    e.target.value = ''; // the input keeps no file and no file name (§5.27)
    if (!head) {
      setPicture(null);
      setPickError(unreadable);
      return;
    }
    const check = checkPicture(new Uint8Array(head), file.size);
    if (!check.ok) {
      setPicture(null);
      setPickError(check.problem === 'type' ? WRONG_TYPE : tooBig(check.mb));
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('read'));
      reader.readAsDataURL(file);
    }).catch(() => null);
    if (!dataUrl) {
      setPickError(unreadable);
      return;
    }
    setPickError(null);
    setPicture({ dataUrl, type: check.type, size: file.size, pick: crypto.randomUUID() });
  }

  function validate(): Errors {
    const out: Errors = {};
    if (!method) out.method = { summary: 'Choose how you paid', text: 'Choose how you paid: GCash or bank transfer.' };
    if (pickError) out.picture = pickError;
    else if (!picture) out.picture = { summary: 'Choose your payment screenshot', text: 'Pick it from your photos or files.' };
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
    setFailed(null);
    if (Object.keys(found).length > 0 || !picture || !method) {
      setSummaryTurn((n) => n + 1);
      return;
    }
    setBusy(true);
    const ref = reference.trim();
    const key = keys.keyFor(JSON.stringify({ p: picture.pick, m: method, r: ref }));
    const show = (f: { title: string; text: string }, icon: IconName = 'alert') => setFailed({ ...f, icon, n: Date.now() });
    try {
      const { data, error, response } = await api.POST('/api/v1/portal/seats/{participantId}/payment-proofs', {
        params: { path: { participantId: seat.participantId }, header: { 'Idempotency-Key': key } },
        body: { method, image: base64Of(picture.dataUrl), ...(ref ? { referenceNo: ref } : {}) },
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        keys.settle();
        setPicture(null); // drop the in-memory copy
        const fresh = await api
          .GET('/api/v1/portal/appointments/{appointmentId}', { params: { path: { appointmentId: data.appointmentId } } })
          .then((r) => r.data ?? null)
          .catch(() => null);
        onSent(fresh);
        return;
      }
      const p = problemOf(error);
      const kind = uploadRefusalOf(response.status, p?.code, p?.errors?.[0]?.code);
      if (uploadSettles(kind)) keys.settle();
      switch (kind) {
        case 'type':
        case 'size': {
          const why = kind === 'type' ? WRONG_TYPE : SERVER_TOO_BIG;
          setPicture(null);
          setPickError(why);
          setErrors({ picture: why });
          setSummaryTurn((n) => n + 1);
          return;
        }
        case 'already_paid':
        case 'session_cancelled':
        case 'proof_waiting':
        case 'proof_limit':
        case 'seat_not_open':
        case 'not_found':
        case 'reused':
          setPicture(null);
          onRefused(kind);
          return;
        case 'forbidden':
          // This account can't send one for the booking: read it again, with the PP-34 text.
          setPicture(null);
          onRefused('seat_not_open');
          return;
        case 'too_many_uploads':
          show({
            title: 'Too many uploads for now',
            text: 'Your picture is still here. Please wait a while, then tap Try again. If you need help now, message us.',
          });
          return;
        case 'busy':
          show({
            title: 'Please try again in a moment',
            text: 'Our system is busy right now. Your picture and answers are still here. Wait a moment, then tap Try again. We won’t save it twice.',
          });
          return;
        case 'in_progress':
          show({ title: 'We’re still saving your screenshot', text: 'Please wait a moment, then tap Try again. If it arrived, we won’t save it twice.' }, 'clock');
          return;
        case 'bad_request':
          show({
            title: 'Your screenshot wasn’t sent',
            text: 'Something in the form couldn’t be used. Check your answers, then send it again. Or message us and we’ll help.',
          });
          return;
        case 'network':
          show(LOST, 'wifioff');
          return;
      }
    } catch {
      show(LOST, 'wifioff');
    } finally {
      setBusy(false);
    }
  }

  const shown = Object.entries(errors).filter(([, v]) => v) as [FieldKey, { summary: string; text: string }][];
  const fieldIds: Record<FieldKey, string> = { method: 'pp-m-gcash', picture: 'pp-file', reference: 'pp-ref' };
  const pictureError = errors.picture ?? pickError;

  return (
    <form className="bk-form pp-parent" onSubmit={(e) => void submit(e)} noValidate>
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
      {failed ? (
        <div className="warn-box pb-box" role="alert" tabIndex={-1} ref={failRef}>
          <Icon name={failed.icon} />
          <div>
            <b>{failed.title}</b>
            <p>
              {failed.text} <Flag kind="clinic" note="upload error wording" />
            </p>
          </div>
        </div>
      ) : null}

      <fieldset className="field" aria-describedby={errors.method ? 'pp-m-err' : undefined}>
        <legend>How did you pay?</legend>
        {errors.method ? (
          <p className="err" id="pp-m-err">
            <Icon name="alert" />
            <span>
              {errors.method.text} <Flag kind="clinic" note="error wording" />
            </span>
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
        <label htmlFor="pp-file">Your payment screenshot</label>
        <p className="hint" id="pp-file-hint">
          PNG, JPG or WebP, up to 5 MB. A screenshot of the success screen in GCash or your bank app is enough.{' '}
          <span lang="fil">Screenshot lang po, okay na.</span> <Flag kind="clinic" note="Taglish line" />
        </p>
        {pictureError ? (
          <p className="err" id="pp-file-err">
            <Icon name="alert" />
            <span>
              <b>{pictureError.summary}.</b> {pictureError.text} <Flag kind="clinic" note="error wording" />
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
              <img className="pp-thumb pp-thumb-phone" src={picture.dataUrl} alt="The payment screenshot you chose" />
              <label className="btn btn-ghost btn-block pp-again" htmlFor="pp-file">
                <Icon name="image" />
                Choose a different picture
              </label>
            </div>
          ) : (
            <label className="pp-drop" htmlFor="pp-file">
              <Icon name="image" />
              <b>Choose from gallery</b>
              <span>Your photos or files</span>
            </label>
          )}
        </div>
      </div>

      <div className="field">
        <label htmlFor="pp-ref">
          Reference number <span className="opt">(optional)</span>
        </label>
        <p className="hint" id="pp-ref-hint">
          On your receipt. It helps us find your payment faster.
        </p>
        {errors.reference ? (
          <p className="err" id="pp-ref-err">
            <Icon name="alert" />
            <span>
              {errors.reference.text} <Flag kind="clinic" note="error wording" />
            </span>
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

      <p className="bk-note">
        <Icon name="lock" />
        <span>Only you and the clinic staff who check payments can see this screenshot. It is not saved on your phone by our site.</span>
      </p>

      <div role="status" aria-live="polite">
        {busy ? (
          <p className="pp-sending">
            <span className="spinner" aria-hidden="true" />
            <span>
              <b>Sending your screenshot</b> On slow data this can take up to a minute. Please keep this page open (<span lang="fil">huwag po munang isara</span>).
            </span>
          </p>
        ) : null}
      </div>

      <p className="pb-actions">
        <button className="btn btn-primary" type="submit" aria-disabled={busy || undefined}>
          {failed ? 'Try again' : 'Send proof'}
        </button>
        <button
          className="btn btn-ghost"
          type="button"
          onClick={() => {
            setPicture(null);
            onCancel();
          }}
          disabled={busy}
        >
          Not now
        </button>
        <Flag kind="clinic" note="“Not now” button wording" />
      </p>
    </form>
  );
}

// ---- S5 ----

const moveKeys = attemptKeys(() => crypto.randomUUID());

export function MovePage() {
  const session = usePrivatePage('portal');
  const router = useRouter();
  const query = useQuery();
  const id = query === null ? null : (query.get('id') ?? '');
  const { load, reload } = useAppointment(id, !!session);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ kind: Refusal; n: number; taken?: Slot } | null>(null);
  const [failures, setFailures] = useState(0);
  const [timesKey, setTimesKey] = useState(0);
  const [paused, setPaused] = useState(false);
  useTitle('Move a session');

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="parent" active="appointments" session={session}>
      <BackLink href={id ? `/portal/appointment?id=${id}` : '/portal'}>Back to the appointment</BackLink>
      <Frame load={load} onRetry={reload}>
        {(a, at) => {
          const seat = seatOf(a);
          const name = nameOf(a);
          const now = whenLong(a.start, a.end);
          const loadTimes = (from: string, to: string) =>
            api
              .GET('/api/v1/portal/appointments/{appointmentId}/free-slots', { params: { path: { appointmentId: a.id }, query: { from, to } } })
              .then(({ data, response }) => ({ status: response.status, slots: data ? data.slots : null }));
          const status =
            seat.state === 'waiting_for_payment' ? 'it still waits for payment' : seat.state === 'confirmed' ? 'it stays confirmed' : 'it still waits for the clinic';

          async function submit(e: FormEvent) {
            e.preventDefault();
            if (busy || paused) return;
            if (!slot) {
              setMissing(true);
              window.setTimeout(() => document.getElementById('pb-move-times')?.querySelector('input')?.focus(), 0);
              return;
            }
            const k = moveKeys.keyFor(`${a.id}|${slot.start}`);
            setBusy(true);
            setProblem(null);
            try {
              const { data, error, response } = await api.POST('/api/v1/portal/appointments/{appointmentId}/move', {
                params: { path: { appointmentId: a.id }, header: { 'Idempotency-Key': k } },
                body: { start: slot.start },
              });
              if (leaveIfSignedOut(response.status)) return;
              if (data) {
                moveKeys.settle();
                flash = { id: a.id, start: data.start, emailed: seatOf(data).emailed.includes('moved') };
                router.push(`/portal/appointment?id=${a.id}`);
                return;
              }
              const kind = refusalOf(response.status, problemOf(error)?.code);
              if (settlesChange(kind)) moveKeys.settle();
              if (kind === 'taken' || kind === 'child') {
                setProblem({ kind, n: Date.now(), taken: slot });
                setSlot(null);
                setTimesKey((t) => t + 1);
                return;
              }
              if (kind === 'failed') setFailures((n) => n + 1);
              if (kind === 'in_progress') {
                setPaused(true);
                window.setTimeout(() => setPaused(false), SAVING_PAUSE_MS);
              }
              setProblem({ kind, n: Date.now() });
            } catch {
              setFailures((n) => n + 1);
              setProblem({ kind: 'failed', n: Date.now() });
            } finally {
              setBusy(false);
            }
          }

          const change = changeState(a, seat, at);
          const box = problem ? MOVE_BOX[problem.kind] : null;
          if (change !== 'open' || box === 'too_late') {
            return (
              <>
                <div className="phead">
                  <div>
                    <h1 tabIndex={-1}>Move {possessive(name)} session</h1>
                    {/* A session that is over or cancelled has no "now" (PB-34). */}
                    <p>{change === 'over' ? `${now}.` : `Now: ${now}.`}</p>
                  </div>
                </div>
                {change === 'over' ? <Over /> : change === 'not_here' ? <NotHere messengerPrimary /> : <TooLate a={a} alert={box === 'too_late'} messengerPrimary />}
              </>
            );
          }

          return (
            <>
              <div className="phead">
                <div>
                  <h1 tabIndex={-1}>Move {possessive(name)} session</h1>
                  <p>
                    Now: {now}, {a.mode === 'online' ? 'online' : 'face-to-face'}.
                  </p>
                </div>
              </div>
              <form className="card pb-card pb-narrow" onSubmit={(e) => void submit(e)} noValidate>
                {problem && box === 'taken' ? (
                  <Notice kind="alert" title="Just taken, please choose another time" focusKey={problem.n}>
                    <p>
                      {problem.taken ? dayTime(problem.taken.start) : 'That time'} is no longer free, so your session wasn’t moved there.{' '}
                      <Flag kind="clinic" note="error wording" /> <Flag kind="open" note="§16.19" />
                    </p>
                  </Notice>
                ) : null}
                {problem && box === 'child' ? (
                  <Notice kind="alert" title={`${name} already has a session at that time`} focusKey={problem.n}>
                    <p>
                      Choose another time, or open your appointments to move or cancel the other one. <Flag kind="open" note="§16.25" />
                    </p>
                    <p>
                      <a className="link-btn" href="/portal">
                        See my appointments
                      </a>
                    </p>
                  </Notice>
                ) : null}
                {problem && box === 'failed' ? (
                  <Notice kind="alert" title="We couldn’t tell if your session was moved" focusKey={problem.n}>
                    <p>
                      The connection dropped or something went wrong on our side. Check your signal or Wi-Fi, then try again. We won’t move it twice.{' '}
                      <Flag kind="clinic" note="error wording" />
                    </p>
                    {failures >= 2 ? <StillNotWorking /> : null}
                  </Notice>
                ) : null}
                {problem && box === 'in_progress' ? (
                  <StillSaving n={problem.n} text="Please wait a moment. Then check your appointments before you try again, so it isn’t moved twice." />
                ) : null}
                {problem && box === 'refused' ? (
                  <Notice kind="alert" title="This session can’t be moved here" focusKey={problem.n}>
                    <p>
                      Your change wasn’t saved. Check the appointment, then choose another time, or message us and we’ll help. <Flag kind="clinic" note="error wording" />
                    </p>
                    <SeeAppointment id={a.id} />
                  </Notice>
                ) : null}
                {problem && box === 'missing' ? (
                  <Notice kind="alert" title="We couldn’t find this appointment" focusKey={problem.n}>
                    <p>
                      It may have been changed, so we can’t move it here. Check your appointments to see what is booked, or message us and we’ll help.{' '}
                      <Flag kind="clinic" note="error wording" />
                    </p>
                    <SeeAppointments />
                  </Notice>
                ) : null}
                {problem && box === 'unsure' ? (
                  <Notice kind="alert" title="We couldn’t tell if this was saved" focusKey={problem.n}>
                    <p>
                      Please check the appointment first. <Flag kind="clinic" note="error wording" />
                    </p>
                    <SeeAppointment id={a.id} />
                  </Notice>
                ) : null}

                <section aria-labelledby="pb-move-h">
                  <h2 id="pb-move-h">Choose a day and time</h2>
                  <p>Each session is {periodText(a.lengthMinutes)}. Times are Philippine time.</p>
                  {missing && !slot ? (
                    <p className="err" id="pb-move-miss">
                      <Icon name="alert" />
                      <span>Choose a time.</span>
                    </p>
                  ) : null}
                  <FreeTimes
                    id="pb-move-times"
                    load={loadTimes}
                    lastDay={lastBookableDay(manilaToday(), a.aheadMinutes)}
                    chosen={slot?.start ?? null}
                    onChoose={(s) => {
                      setSlot(s);
                      setMissing(false);
                    }}
                    reloadKey={`${a.id}|${timesKey}`}
                    error={null}
                    windowText={`the next ${periodText(a.aheadMinutes)}`}
                    samples={false}
                  />
                </section>
                <div className="info-box pb-box">
                  <Icon name="mail" />
                  <p>
                    We email you the new time. The booking keeps its status: {status}. The old time opens for other families.{' '}
                    <Flag kind="open" note="C5: moving a booking that waits for payment" />
                  </p>
                </div>
                <p>To change between online and face-to-face, please message the clinic.</p>
                <p className="pb-actions">
                  <button className={`btn ${boxHasButton(box) ? 'btn-ghost' : 'btn-primary'}`} type="submit" aria-disabled={busy || paused || undefined}>
                    {busy ? 'Moving…' : problem?.kind === 'failed' ? 'Try moving again' : slot ? `Move to ${dayTime(slot.start)}` : 'Move to the time you choose'}
                  </button>
                  <a className="link-btn" href={`/portal/appointment?id=${a.id}`}>
                    Keep the current time
                  </a>
                </p>
              </form>
            </>
          );
        }}
      </Frame>
      <HelpLine />
    </AppShell>
  );
}

// ---- S6 ----

const cancelKeys = attemptKeys(() => crypto.randomUUID());

export function CancelPage() {
  const session = usePrivatePage('portal');
  const query = useQuery();
  const id = query === null ? null : (query.get('id') ?? '');
  const { load, reload, set } = useAppointment(id, !!session);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<{ kind: Refusal; n: number } | null>(null);
  const [failures, setFailures] = useState(0);
  const [paused, setPaused] = useState(false);
  useTitle(done ? 'Session cancelled' : 'Cancel a session');

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="parent" active="appointments" session={session}>
      {done ? null : <BackLink href={id ? `/portal/appointment?id=${id}` : '/portal'}>Back to the appointment</BackLink>}
      <Frame load={load} onRetry={reload}>
        {(a, at) => {
          const seat = seatOf(a);
          const name = nameOf(a);
          const when = whenLong(a.start, a.end);

          if (done) {
            return (
              <>
                <div className="phead">
                  <div>
                    <h1>Session cancelled</h1>
                  </div>
                </div>
                <div className="pb-narrow">
                  <Notice kind="ok" title={`Cancelled: ${possessive(name)} ${a.service}, ${dayTime(a.start)}.`}>
                    <p>
                      {seat.emailed.includes('cancelled') ? 'We emailed you a note. ' : ''}
                      {seat.payment?.needed ? 'If you already paid, please message the clinic about your payment.' : 'Nothing else is needed from you.'}{' '}
                      <Flag kind="clinic" note="wording" />
                    </p>
                    {a.fromAacRequest ? (
                      <p>
                        Your AAC screening request goes back to the clinic, and they will call or message you to agree a new time.{' '}
                        <Flag kind="clinic" note="wording, AR-81" /> <Flag kind="open" note="§16.87 (clinic Q79)" />
                      </p>
                    ) : null}
                  </Notice>
                  <p className="pb-actions">
                    <a className="btn btn-primary" href="/portal/book">
                      Book a new time
                    </a>
                    <a className="link-btn" href="/portal">
                      See my appointments
                    </a>
                  </p>
                </div>
              </>
            );
          }

          async function submit(e: FormEvent) {
            e.preventDefault();
            if (busy || paused) return;
            const k = cancelKeys.keyFor(a.id);
            setBusy(true);
            setProblem(null);
            try {
              const { data, error, response } = await api.POST('/api/v1/portal/appointments/{appointmentId}/cancel', {
                params: { path: { appointmentId: a.id }, header: { 'Idempotency-Key': k } },
                body: {},
              });
              if (leaveIfSignedOut(response.status)) return;
              if (data) {
                cancelKeys.settle();
                set(data);
                setDone(true);
                return;
              }
              const kind = refusalOf(response.status, problemOf(error)?.code);
              if (settlesChange(kind)) cancelKeys.settle();
              if (kind === 'failed') setFailures((n) => n + 1);
              if (kind === 'in_progress') {
                setPaused(true);
                window.setTimeout(() => setPaused(false), SAVING_PAUSE_MS);
              }
              setProblem({ kind, n: Date.now() });
            } catch {
              setFailures((n) => n + 1);
              setProblem({ kind: 'failed', n: Date.now() });
            } finally {
              setBusy(false);
            }
          }

          const change = changeState(a, seat, at);
          const box = problem ? CANCEL_BOX[problem.kind] : null;
          if (change !== 'open' || box === 'too_late') {
            return (
              <>
                <div className="phead">
                  <div>
                    <h1 tabIndex={-1}>Cancel {possessive(name)} session?</h1>
                    <p>{when}.</p>
                  </div>
                </div>
                {change === 'over' ? <Over /> : change === 'not_here' ? <NotHere messengerPrimary /> : <TooLate a={a} alert={box === 'too_late'} messengerPrimary />}
              </>
            );
          }

          return (
            <>
              <div className="phead">
                <div>
                  <h1 tabIndex={-1}>Cancel {possessive(name)} session?</h1>
                  <p>
                    {when}. {a.service}, {a.mode === 'online' ? 'online' : 'face-to-face'}.
                  </p>
                </div>
              </div>
              <form className="card pb-card pb-narrow" onSubmit={(e) => void submit(e)} noValidate>
                {problem && box === 'failed' ? (
                  <Notice kind="alert" title="We couldn’t tell if your session was cancelled" focusKey={problem.n}>
                    <p>
                      The connection dropped or something went wrong on our side. Check your signal or Wi-Fi, then try again. It’s safe to try again.{' '}
                      <Flag kind="clinic" note="error wording" />
                    </p>
                    {failures >= 2 ? <StillNotWorking /> : null}
                  </Notice>
                ) : null}
                {problem && box === 'in_progress' ? (
                  <StillSaving n={problem.n} text="Please wait a moment. Then check your appointments before you try again." />
                ) : null}
                {problem && box === 'refused' ? (
                  <Notice kind="alert" title="This session can’t be cancelled here" focusKey={problem.n}>
                    <p>
                      It may already be over or cancelled. Check the appointment, or message us and we’ll help. <Flag kind="clinic" note="error wording" />
                    </p>
                    <SeeAppointment id={a.id} />
                  </Notice>
                ) : null}
                {problem && box === 'missing' ? (
                  <Notice kind="alert" title="We couldn’t find this appointment" focusKey={problem.n}>
                    <p>
                      It may have been changed, so we can’t cancel it here. Check your appointments to see what is booked, or message us and we’ll help.{' '}
                      <Flag kind="clinic" note="error wording" />
                    </p>
                    <SeeAppointments />
                  </Notice>
                ) : null}
                {problem && box === 'unsure' ? (
                  <Notice kind="alert" title="We couldn’t tell if this was saved" focusKey={problem.n}>
                    <p>
                      Please check the appointment first. <Flag kind="clinic" note="error wording" />
                    </p>
                    <SeeAppointment id={a.id} />
                  </Notice>
                ) : null}
                {a.fromAacRequest ? (
                  <p>
                    Your AAC screening request goes back to the clinic, and they will call or message you to agree a new time. If you no longer need the
                    screening, you can withdraw the request on {possessive(name)} card. <Flag kind="clinic" note="wording, AR-80" />{' '}
                    <Flag kind="open" note="§16.87 (clinic Q79)" />
                  </p>
                ) : null}
                <p>Cancelling frees this time for another family. To come back later, you book a new time.</p>
                <p>
                  Need a different time?{' '}
                  <a className="pb-inline" href={`/portal/appointment/move?id=${a.id}`}>
                    Move this session instead.
                  </a>
                </p>
                {paidSomething(seat) ? (
                  <div className="info-box pb-box">
                    <Icon name="wallet" />
                    <p>
                      <b>Already paid?</b> Please message the clinic about your payment. Refunds are handled by the clinic, outside this website.{' '}
                      <Flag kind="clinic" note="refund policy" />
                    </p>
                  </div>
                ) : null}
                <p className="pb-actions">
                  <button className={`btn ${boxHasButton(box) ? 'btn-ghost' : 'btn-primary'}`} type="submit" aria-disabled={busy || paused || undefined}>
                    {busy ? 'Cancelling…' : problem?.kind === 'failed' ? 'Try cancelling again' : 'Cancel this session'}
                  </button>
                  <a className="btn btn-ghost" href={`/portal/appointment?id=${a.id}`}>
                    Keep this session
                  </a>
                </p>
              </form>
            </>
          );
        }}
      </Frame>
      <HelpLine />
    </AppShell>
  );
}

// ---- Remove your payment screenshot (design/parent-booking/withdraw-proof.md; ADR 0057) ----

const removeKeys = attemptKeys(() => crypto.randomUUID());

/**
 * A parent takes back their own screenshot while the clinic has not decided on it (SKILL.md §5.29). The page shows
 * where the newest screenshot on the parent's own seat stands; the API and the database decide again, and only ever
 * remove the caller's own waiting upload. No picture, method or reference number is shown or fetched here (§5.26).
 */
export function RemoveProofPage() {
  const session = usePrivatePage('portal');
  const router = useRouter();
  const query = useQuery();
  const id = query === null ? null : (query.get('id') ?? '');
  const { load, reload, again } = useAppointment(id, !!session);
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [gone, setGone] = useState(false);
  const [problem, setProblem] = useState<{ kind: 'unsure' | 'working' | 'wait'; n: number } | null>(null);
  const [tried, setTried] = useState(false);
  useTitle('Remove payment screenshot');

  if (!session) return <ShellLoading />;
  const back = id ? `/portal/appointment?id=${id}` : '/portal';

  return (
    <AppShell kind="parent" active="appointments" session={session}>
      <BackLink href={back}>Back to the appointment</BackLink>
      <Frame load={gone ? { state: 'missing' } : load} onRetry={reload}>
        {(a, at) => {
          const seat = seatOf(a);
          const state = removeState(seat, sessionOver(a, seat, at));
          const more = seat.payment?.moreAllowed ?? 0;
          const child = seat.firstName ? possessive(seat.firstName) : 'your child’s';

          async function send() {
            if (busy || paused || !online) return;
            const key = removeKeys.keyFor(a.id);
            setBusy(true);
            setProblem(null);
            let status = 0;
            let code: string | undefined;
            try {
              const { error, response } = await api.POST('/api/v1/portal/seats/{participantId}/payment-proofs/withdraw', {
                params: { path: { participantId: seat.participantId }, header: { 'Idempotency-Key': key } },
                body: {},
              });
              status = response.status;
              code = problemOf(error)?.code;
            } catch {
              status = 0;
            }
            if (leaveIfSignedOut(status)) return;
            const answer = removeAnswer(status, code);
            if (answer !== 'unsure' && answer !== 'working') removeKeys.settle();
            if (answer === 'ok') {
              removed = { id: a.id, more: more > 0 };
              router.push(`/portal/appointment?id=${a.id}`);
              return;
            }
            if (answer === 'missing') {
              setGone(true);
            } else if (answer === 'changed') {
              // A definite "no": read the appointment again and show where the screenshot stands (spec §4.5).
              const fresh = await again();
              if (fresh.kind === 'unread') setProblem({ kind: 'unsure', n: Date.now() });
            } else {
              if (answer === 'working') {
                setPaused(true);
                window.setTimeout(() => setPaused(false), SAVING_PAUSE_MS);
              }
              if (answer === 'unsure') setTried(true);
              setProblem({ kind: answer, n: Date.now() });
            }
            setBusy(false);
          }

          const toAppointment = (
            <a className="btn btn-primary" href={back}>
              Back to the appointment
            </a>
          );

          return (
            <div className="rp">
              <div className="phead">
                <div>
                  <h1 tabIndex={-1} id="rp-h">
                    Remove your payment screenshot?
                  </h1>
                  <p>
                    For {child} {a.service}, {whenLong(a.start, a.end)}. <Flag kind="clinic" note="PP-61, PP-62" />
                  </p>
                </div>
              </div>
              {state === 'approved' ? (
                <Notice kind="ok" title="The clinic already approved it">
                  <p>
                    Your booking is confirmed, so there is nothing to remove. If the picture was wrong, message us and we’ll sort it out.{' '}
                    <Flag kind="clinic" note="PP-72" />
                  </p>
                  <p className="pb-actions">
                    {toAppointment}
                    <MessengerLink className="link-btn">Message us on Messenger</MessengerLink>
                  </p>
                </Notice>
              ) : null}
              {state === 'rejected' ? (
                <Notice kind="info" takeFocus title="The clinic already checked it">
                  <p>
                    It wasn’t accepted, so there is nothing to remove. Open the appointment to see why and to send another. <Flag kind="clinic" note="PP-73" />
                  </p>
                  <p className="pb-actions">{toAppointment}</p>
                </Notice>
              ) : null}
              {state === 'removed' ? (
                <Notice kind="info" takeFocus title="This screenshot was already removed">
                  <p>
                    There is nothing more to remove here. <Flag kind="clinic" note="PP-74" />
                  </p>
                  <p className="pb-actions">{toAppointment}</p>
                </Notice>
              ) : null}
              {state === 'clinic' ? (
                <Notice kind="info" takeFocus title="This one can’t be removed here">
                  <p>
                    The clinic added this screenshot to your booking from a message or email you sent. If it was the wrong picture, message us and we’ll sort
                    it out. <Flag kind="clinic" note="PP-75" />
                  </p>
                  <p className="pb-actions">
                    <MessengerLink className="btn btn-primary">Message us on Messenger</MessengerLink>
                    <a className="link-btn" href={back}>
                      Back to the appointment
                    </a>
                  </p>
                </Notice>
              ) : null}
              {state === 'none' ? (
                <Notice kind="info" takeFocus title="There is no screenshot to remove here">
                  <p>
                    Open the appointment to see where your booking stands. <Flag kind="clinic" note="PP-76" />
                  </p>
                  <p className="pb-actions">{toAppointment}</p>
                </Notice>
              ) : null}
              {state === 'confirm' ? (
                <>
                  {problem?.kind === 'unsure' ? (
                    <Notice kind="alert" icon="wifioff" title="We couldn’t tell if it was removed" focusKey={problem.n}>
                      <p>
                        Check your signal or Wi-Fi, then try again. It won’t be removed twice. <Flag kind="clinic" note="PP-77" />
                      </p>
                    </Notice>
                  ) : null}
                  {problem?.kind === 'working' ? (
                    <Notice kind="warn" icon="clock" takeFocus title="Still working on it" focusKey={problem.n}>
                      <p>
                        Please wait a moment, then press the button again. It won’t be removed twice. <Flag kind="clinic" note="PP-78" />
                      </p>
                    </Notice>
                  ) : null}
                  {problem?.kind === 'wait' ? (
                    <Notice kind="warn" icon="clock" takeFocus title="Please wait a few minutes" focusKey={problem.n}>
                      <p>
                        Then try again. Nothing was removed. <Flag kind="clinic" note="PP-79" />
                      </p>
                    </Notice>
                  ) : null}
                  <section className="card pb-card" aria-labelledby="rp-what-h">
                    <h2 id="rp-what-h">What happens</h2>
                    <ol className="rp-steps">
                      <li>The clinic stops checking this screenshot.</li>
                      <li>
                        Your booking stays. It goes back to <b>Waiting for payment</b>.
                      </li>
                      <li>You can upload the right picture straight after.</li>
                    </ol>
                    <p>
                      <Flag kind="clinic" note="PP-63" />
                    </p>
                  </section>
                  {more > 0 ? (
                    <Notice kind="info" title="This one still counts.">
                      <p>
                        {removeMoreText(more)} <Flag kind="clinic" note="PP-64" /> <Flag kind="open" note="§16.68" />
                      </p>
                    </Notice>
                  ) : (
                    <Notice kind="warn" title="This is the last screenshot this booking can take.">
                      <p>
                        If you remove it, you can’t upload another one here. You would need to message or call us to finish the booking.{' '}
                        <Flag kind="clinic" note="PP-65" /> <Flag kind="open" note="§16.68" />
                      </p>
                      <p>
                        <MessengerLink className="link-btn">Message us on Messenger</MessengerLink>
                      </p>
                    </Notice>
                  )}
                  <p className="rp-small">
                    The picture is deleted later, under the clinic’s rule for how long payment pictures are kept. <Flag kind="clinic" note="PP-66" />{' '}
                    <Flag kind="open" note="§16.59, clinic owner" />
                  </p>
                  {online ? null : (
                    <p className="ad-offline" role="status">
                      <Icon name="wifioff" />
                      <span>
                        <b>You’re offline.</b> You can remove it when you’re back online. <Flag kind="clinic" note="PP-80" />
                      </span>
                    </p>
                  )}
                  <div className="ad-actions">
                    <SendButton
                      label={tried ? 'Try removing again' : 'Remove screenshot'}
                      busy={busy}
                      online={online && !paused}
                      working={{ label: 'Removing…', spoken: 'Removing the screenshot.' }}
                      onPress={() => void send()}
                    />
                    <a className="btn btn-ghost" href={back} aria-disabled={busy || undefined} onClick={(e) => (busy ? e.preventDefault() : undefined)}>
                      Keep it
                    </a>
                  </div>
                </>
              ) : null}
            </div>
          );
        }}
      </Frame>
      <HelpLine />
    </AppShell>
  );
}
