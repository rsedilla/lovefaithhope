'use client';

import { useRouter } from 'next/navigation';
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import {
  type PortalAppointmentDetail,
  type PortalSeatDetail,
  type Refusal,
  type Slot,
  attemptKeys,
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
  settles,
  whenLong,
} from '@/lib/parent-booking';
import {
  METHODS,
  type PaymentMethod,
  type PictureType,
  REJECT_REASONS,
  base64Of,
  checkPicture,
  megabytes,
  referenceOk,
  type UploadRefusal,
  refusalOf as uploadRefusalOf,
  uploadSettles,
  sizeText,
  typeWord,
} from '@/lib/payments';
import { manilaToday } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { MessengerLink } from '../Messenger';
import { StatusChip } from '../StatusChip';
import { AppShell, ShellLoading } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { leaveIfSignedOut, useQuery } from '../staff/ScheduleParts';
import { FaceToFaceWhere } from './Book';
import { BackLink, ContactButtons, FreeTimes, HelpLine, Notice, Track } from './parts';

// S4 Appointment, S5 Move, S6 Cancel (design/parent-booking/spec.md §3; PRD FR-27, FR-31) and the parent's
// payment states on S4 (design/payment-proof/ option A; design/staff-proof-upload/spec.md PP-01 to PP-08b;
// ADR 0047). Every rule is the API's (SKILL.md §5.15, §5.23-5.25): whether the session can still be changed and
// until when, the notice period, where the payment stands and how many screenshots the seat still takes. The
// appointment ID travels in the query string only (§2.3, §2.4). The tab title never names the child
// (design/staff-proof-upload/spec.md, accessibility). Nothing is stored on the device (§9.9).

type Load = { state: 'loading' } | { state: 'error' } | { state: 'missing' } | { state: 'ready'; data: PortalAppointmentDetail };

/** A message for S4 after a move (spec S4), kept in memory between S5 and S4 only. */
let flash: { id: string; start: string; emailed: boolean } | null = null;

function useTitle(text: string) {
  useEffect(() => {
    document.title = `${text} | Love Faith Hope`;
  }, [text]);
}

function useAppointment(id: string | null, ready: boolean): { load: Load; reload: () => void; set: (d: PortalAppointmentDetail) => void } {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!ready || !id) return;
    let on = true;
    void api
      .GET('/api/v1/portal/appointments/{appointmentId}', { params: { path: { appointmentId: id } } })
      .then(({ data, response }) => {
        if (!on || leaveIfSignedOut(response.status)) return;
        if (data) setLoad({ state: 'ready', data });
        else setLoad({ state: response.status === 404 || response.status === 400 ? 'missing' : 'error' });
      })
      .catch(() => on && setLoad({ state: 'error' }));
    return () => {
      on = false;
    };
  }, [id, ready, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const set = useCallback((d: PortalAppointmentDetail) => setLoad({ state: 'ready', data: d }), []);
  return { load: id === '' ? { state: 'missing' } : load, reload, set };
}

function seatOf(a: PortalAppointmentDetail): PortalSeatDetail {
  return a.seats.find((s) => s.own) ?? a.seats[0]!;
}

function nameOf(a: PortalAppointmentDetail): string {
  return seatOf(a).firstName ?? 'Your child';
}

function Frame({ load, onRetry, children }: { load: Load; onRetry: () => void; children: (a: PortalAppointmentDetail) => React.ReactNode }) {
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
            <h1 tabIndex={-1}>We couldn’t find this appointment</h1>
            <p>It may have been changed, or the link is not complete.</p>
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
        <p>Check your signal or Wi-Fi, then try again.</p>
        <p>
          <button className="btn btn-primary" type="button" onClick={onRetry}>
            Try again
          </button>
        </p>
      </Notice>
    );
  }
  return <>{children(load.data)}</>;
}

/** The "Too close to the session to change it here" box (spec S4), with Messenger and Call. */
function TooLate({ a, alert, messengerPrimary }: { a: PortalAppointmentDetail; alert: boolean; messengerPrimary: boolean }) {
  const body = (
    <>
      <p>
        It is less than {periodText(a.noticeMinutes)} before the session, so it can’t be moved or cancelled on the website. Message or call the clinic and we’ll
        help. <span lang="fil">Paki-message o tawagan po kami.</span> <Flag kind="clinic" note="FR-27, booking rules Q16; Taglish line" />
      </p>
      <ContactButtons messengerPrimary={messengerPrimary} />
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

// ---- S4 ----

export function AppointmentPage() {
  const session = usePrivatePage('portal');
  const query = useQuery();
  const id = query === null ? null : (query.get('id') ?? '');
  const { load, reload, set } = useAppointment(id, !!session);
  const [moved] = useState(() => (flash && flash.id === id ? flash : null));
  // "Upload payment proof" on S3 opens the form straight away (#upload).
  const [uploadOpen, setUploadOpen] = useState(() => typeof window !== 'undefined' && window.location.hash === '#upload');
  const [now] = useState(() => Date.now());
  const [sent, setSent] = useState(false);
  // A refused upload: the page reads the booking again and says why nothing was saved (M1; §5.24, §5.25).
  const [refused, setRefused] = useState<{ kind: ClosedUpload; n: number } | null>(null);
  useTitle('Appointment');

  useEffect(() => {
    flash = null;
  }, []);

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="parent" active="appointments" session={session}>
      <BackLink href="/portal">Appointments</BackLink>
      <Frame load={load} onRetry={reload}>
        {(a) => {
          const seat = seatOf(a);
          const name = nameOf(a);
          const chip = chipOf(seat.state);
          const pay = payState(seat);
          const over = a.status === 'cancelled' || a.status === 'completed' || seat.state === 'cancelled' || new Date(a.end).getTime() < now;
          return (
            <>
              {moved ? (
                <Notice kind="ok" title={`Moved to ${dayTime(moved.start)}.`}>
                  {moved.emailed ? <p>We emailed you the new time.</p> : null}
                </Notice>
              ) : null}
              {refused ? (
                <Notice kind="alert" title={REFUSED_TEXT[refused.kind].title} focusKey={refused.n}>
                  <p>
                    {REFUSED_TEXT[refused.kind].text} <Flag kind="clinic" note="upload refusal wording" />
                  </p>
                </Notice>
              ) : null}
              {sent ? (
                <Notice kind="ok" title="We received your proof, we’ll confirm soon.">
                  <p>
                    <span lang="fil">Salamat po!</span> We’ll email you once the clinic has checked it. <Flag kind="clinic" note="Taglish line" />
                  </p>
                </Notice>
              ) : null}
              <div className="phead">
                <div>
                  <h1 tabIndex={-1}>
                    {possessive(name)} {a.service}
                  </h1>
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
                    <p className="pb-when">{whenLong(a.start, a.end)}</p>
                    <p>
                      With the clinic’s therapist. Philippine time. <Flag kind="clinic" note="therapist name and title (§14.2-14.3)" />
                    </p>
                    {a.mode === 'face_to_face' && !over ? <FaceToFaceWhere /> : null}
                    {a.mode === 'online' && seat.state === 'confirmed' && !over ? (
                      <p>
                        The Join button for Zoom shows here{a.joinWindowMinutes ? ` ${periodText(a.joinWindowMinutes)}` : ''} before the session.
                      </p>
                    ) : null}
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
                        // Nothing was saved: read the seat again and show where it really stands, with the reason.
                        setUploadOpen(false);
                        setSent(false);
                        setRefused({ kind, n: Date.now() });
                        reload();
                      }}
                    />
                  ) : null}

                  {over ? null : a.canChange ? (
                    <section className="card pb-card" aria-labelledby="pb-change-h">
                      <h2 id="pb-change-h">Need to change it?</h2>
                      <p>
                        You can move or cancel here until {dayTimeYear(a.changeUntil)} ({periodText(a.noticeMinutes)} before). After that, please contact the clinic.{' '}
                        <Flag kind="clinic" note="FR-27" />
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
                  ) : (
                    <TooLate a={a} alert={false} messengerPrimary={pay === 'none' || pay.startsWith('approved')} />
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
          <Flag kind="clinic" note="PP-06" />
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
            { label: 'Clinic confirms', state: 'now' },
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
            { label: 'Clinic confirms', state: 'now' },
          ]}
        />
        <p>We received your proof. The clinic checks it and confirms your booking.</p>
        <WhatNext join={join} online={a.mode === 'online'} />
        <p>
          Sent the wrong picture? <MessengerLink className="pb-inline">Message us</MessengerLink> and we’ll sort it out. <Flag kind="clinic" />
        </p>
      </section>
    );
  }

  if (pay === 'limit') {
    const reason = p.latest?.from === 'portal' && p.rejectReason ? REJECT_REASONS.find((r) => r.id === p.rejectReason) : null;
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
              <b>Latest reason from the clinic</b> {reason.parentText} <Flag kind="clinic" note="reject reasons (O4)" />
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
  const reason = pay === 'rejected_own' ? REJECT_REASONS.find((r) => r.id === p.rejectReason) : null;
  return (
    <section className="card pb-card" aria-labelledby="pb-pay-h" id="upload">
      <h2 id="pb-pay-h">{pay === 'rejected_own' ? 'New screenshot needed' : 'Waiting for payment'}</h2>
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
              {reason.parentText} <Flag kind="clinic" note="reject reasons (O4)" />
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

/** Refusals after which the page reads the booking again: nothing was saved, and the seat's state may have moved on. */
type ClosedUpload = Extract<UploadRefusal, 'already_paid' | 'session_cancelled' | 'proof_waiting' | 'proof_limit' | 'seat_not_open' | 'reused'>;

/**
 * Why nothing was saved, in the API's words for each code (payments.service.ts closedSeat and uploadRefusal),
 * said to the parent. The seat's own state (limit PP-08b, checking, confirmed, cancelled) shows below it, read
 * again. 422: like the booking spec's "We couldn't tell if this was saved" (spec §4), check the booking first.
 */
const REFUSED_TEXT: Record<ClosedUpload, { title: string; text: string }> = {
  proof_limit: {
    title: 'Your screenshot wasn’t sent',
    text: 'This booking already has 3 screenshots, the most one booking can take. Nothing was added. Message us or call, and we’ll help you finish this booking.',
  },
  proof_waiting: {
    title: 'Your screenshot wasn’t sent',
    text: 'A screenshot for this booking is already waiting for the clinic to check it. Nothing was added.',
  },
  already_paid: {
    title: 'Your screenshot wasn’t sent',
    text: 'The payment for this booking was already approved, so the booking is confirmed. Nothing was added.',
  },
  session_cancelled: {
    title: 'Your screenshot wasn’t sent',
    text: 'This session was cancelled, so the screenshot wasn’t added. Nothing was saved.',
  },
  seat_not_open: {
    title: 'Your screenshot wasn’t sent',
    text: 'This booking can’t take a screenshot now. Nothing was added. Message us and we’ll help.',
  },
  reused: {
    title: 'We couldn’t tell if your screenshot was sent',
    text: 'We loaded this booking again. Please check it first: if it says the clinic is checking your proof, you don’t need to send it again.',
  },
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
  const [failed, setFailed] = useState<{ title: string; text: string; n: number; flag?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // One Idempotency-Key per attempt (§11.5): a new key whenever an answer changes (the picture, the method or
  // the reference number), the same key for a retry with unchanged answers, as on S2 (attemptKeys).
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const summaryRef = useRef<HTMLDivElement>(null);
  const failRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.getElementById('pp-m-gcash')?.focus();
  }, []);

  // The "wasn't sent" box takes focus once it is on the page (spec §4 "Announced / focus").
  useEffect(() => {
    if (failed) failRef.current?.focus();
  }, [failed]);

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setFailed(null);
    setErrors((old) => ({ ...old, picture: undefined }));
    if (!file) return;
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const check = checkPicture(head, file.size);
    e.target.value = ''; // the input keeps no file and no file name (§5.27)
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
      setPickError({ summary: 'The picture couldn’t be read', text: 'This picture couldn’t be read. Choose it again.' });
      return;
    }
    setPickError(null);
    setPicture({ dataUrl, type: check.type, size: file.size, pick: crypto.randomUUID() });
  }

  function validate(): Errors {
    const out: Errors = {};
    if (!method) out.method = { summary: 'Choose how you paid', text: 'Choose how you paid: GCash or bank transfer.' };
    if (pickError) out.picture = pickError;
    else if (!picture) out.picture = { summary: 'Choose your payment screenshot', text: 'Choose the screenshot of your payment.' };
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
      window.setTimeout(() => summaryRef.current?.focus(), 0);
      return;
    }
    setBusy(true);
    const ref = reference.trim();
    const key = keys.keyFor(JSON.stringify({ p: picture.pick, m: method, r: ref }));
    const show = (f: { title: string; text: string; flag?: boolean }) => setFailed({ ...f, n: Date.now() });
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
          const why = kind === 'type' ? WRONG_TYPE : tooBig(megabytes(picture.size));
          setPicture(null);
          setPickError(why);
          setErrors({ picture: why });
          window.setTimeout(() => summaryRef.current?.focus(), 0);
          return;
        }
        case 'already_paid':
        case 'session_cancelled':
        case 'proof_waiting':
        case 'proof_limit':
        case 'seat_not_open':
        case 'reused':
          setPicture(null);
          onRefused(kind);
          return;
        case 'not_found':
          // The booking is no longer the family's to see: read it again (the page says it couldn't find it).
          setPicture(null);
          onRefused('seat_not_open');
          return;
        case 'too_many_uploads':
          show({ title: 'Your screenshot wasn’t sent', text: 'Too many uploads in a short time. Wait a minute, then tap Try again. Your picture is still here.' });
          return;
        case 'busy':
          show({
            title: 'Your screenshot wasn’t sent',
            text: 'Our system is busy for a moment. Nothing was saved. Your picture and answers are still here. Wait a moment, then tap Try again.',
            flag: true,
          });
          return;
        case 'in_progress':
          show({
            title: 'We’re still saving your screenshot',
            text: 'Please wait a moment, then tap Try again. If it arrived, we won’t save it twice.',
            flag: true,
          });
          return;
        case 'bad_request':
          show({
            title: 'Your screenshot wasn’t sent',
            text: 'Something in the form couldn’t be used. Check your answers, then send it again. Or message us and we’ll help.',
            flag: true,
          });
          return;
        case 'network':
          show({
            title: 'Your screenshot wasn’t sent',
            text: 'The connection dropped while sending. Your picture and answers are still here. Check your signal or Wi-Fi, then tap Try again.',
          });
          return;
      }
    } catch {
      show({
        title: 'Your screenshot wasn’t sent',
        text: 'The connection dropped while sending. Your picture and answers are still here. Check your signal or Wi-Fi, then tap Try again.',
      });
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
          <Icon name="wifioff" />
          <div>
            <b>{failed.title}</b>
            <p>
              {failed.text}
              {failed.flag ? (
                <>
                  {' '}
                  <Flag kind="clinic" note="upload error wording" />
                </>
              ) : null}
            </p>
          </div>
        </div>
      ) : null}

      <fieldset className="field" aria-describedby={errors.method ? 'pp-m-err' : undefined}>
        <legend>How did you pay?</legend>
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
        <label htmlFor="pp-file">Your payment screenshot</label>
        <p className="hint" id="pp-file-hint">
          PNG, JPG or WebP, up to 5 MB. A screenshot of the success screen in GCash or your bank app is enough.{' '}
          <span lang="fil">Screenshot lang po, okay na.</span> <Flag kind="clinic" note="Taglish line" />
        </p>
        {pictureError ? (
          <p className="err" id="pp-file-err">
            <Icon name="alert" />
            <span>
              <b>{pictureError.summary}.</b> {pictureError.text}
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
  useTitle('Move a session');

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="parent" active="appointments" session={session}>
      <BackLink href={id ? `/portal/appointment?id=${id}` : '/portal'}>Back to the appointment</BackLink>
      <Frame load={load} onRetry={reload}>
        {(a) => {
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
            if (busy) return;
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
              if (settles(kind)) moveKeys.settle();
              if (kind === 'taken' || kind === 'child') {
                setProblem({ kind, n: Date.now(), taken: slot });
                setSlot(null);
                setTimesKey((t) => t + 1);
                return;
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

          if (!a.canChange || problem?.kind === 'too_late') {
            return (
              <>
                <div className="phead">
                  <div>
                    <h1 tabIndex={-1}>Move {possessive(name)} session</h1>
                    <p>Now: {now}.</p>
                  </div>
                </div>
                <TooLate a={a} alert={problem?.kind === 'too_late'} messengerPrimary />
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
                {problem?.kind === 'taken' ? (
                  <Notice kind="alert" title="Just taken, please choose another time" focusKey={problem.n}>
                    <p>
                      Someone booked {problem.taken ? dayTime(problem.taken.start) : 'that time'} a moment ago. Nothing was moved. Your session is still at {now}.{' '}
                      <Flag kind="open" note="§16.19" />
                    </p>
                  </Notice>
                ) : null}
                {problem?.kind === 'child' ? (
                  <Notice kind="alert" title={`${name} already has a session at that time`} focusKey={problem.n}>
                    <p>
                      Choose another time, or open your appointments to move or cancel the other one. <Flag kind="open" note="§16.25" />
                    </p>
                  </Notice>
                ) : null}
                {problem?.kind === 'failed' ? (
                  <Notice kind="alert" title="Your session wasn’t moved" focusKey={problem.n}>
                    <p>The connection dropped or something went wrong on our side. Nothing was moved. Your session is still at {now}. Check your signal or Wi-Fi, then try again.</p>
                    {failures >= 2 ? <p>Still not working? Message us or call the clinic.</p> : null}
                  </Notice>
                ) : null}
                {problem?.kind === 'in_progress' ? (
                  <Notice kind="alert" icon="clock" title="We’re still saving this" focusKey={problem.n}>
                    <p>Please wait a moment. Then check My appointments before you try again, so it isn’t moved twice.</p>
                  </Notice>
                ) : null}
                {problem?.kind === 'reused' || problem?.kind === 'not_found' || problem?.kind === 'not_open' ? (
                  <Notice kind="alert" title="We couldn’t tell if this was saved" focusKey={problem.n}>
                    <p>Please check the appointment first.</p>
                    <p>
                      <a className="btn btn-primary" href={`/portal/appointment?id=${a.id}`}>
                        See this appointment
                      </a>
                    </p>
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
                  <button className="btn btn-primary" type="submit" aria-disabled={busy || undefined}>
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
  useTitle(done ? 'Session cancelled' : 'Cancel a session');

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="parent" active="appointments" session={session}>
      {done ? null : <BackLink href={id ? `/portal/appointment?id=${id}` : '/portal'}>Back to the appointment</BackLink>}
      <Frame load={load} onRetry={reload}>
        {(a) => {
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
                    <p>{seat.emailed.includes('cancelled') ? 'We emailed you a note. ' : ''}Nothing else is needed from you.</p>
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
            if (busy) return;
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
              if (settles(kind)) cancelKeys.settle();
              if (kind === 'failed') setFailures((n) => n + 1);
              setProblem({ kind, n: Date.now() });
            } catch {
              setFailures((n) => n + 1);
              setProblem({ kind: 'failed', n: Date.now() });
            } finally {
              setBusy(false);
            }
          }

          if (!a.canChange || problem?.kind === 'too_late') {
            return (
              <>
                <div className="phead">
                  <div>
                    <h1 tabIndex={-1}>Cancel {possessive(name)} session?</h1>
                    <p>{when}.</p>
                  </div>
                </div>
                <TooLate a={a} alert={problem?.kind === 'too_late'} messengerPrimary />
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
                {problem?.kind === 'failed' ? (
                  <Notice kind="alert" title="Your session wasn’t cancelled" focusKey={problem.n}>
                    <p>The connection dropped or something went wrong on our side. Check your signal or Wi-Fi, then try again.</p>
                    {failures >= 2 ? <p>Still not working? Message us or call the clinic.</p> : null}
                  </Notice>
                ) : null}
                {problem?.kind === 'in_progress' ? (
                  <Notice kind="alert" icon="clock" title="We’re still saving this" focusKey={problem.n}>
                    <p>Please wait a moment. Then check My appointments before you try again.</p>
                  </Notice>
                ) : null}
                {problem?.kind === 'reused' || problem?.kind === 'not_found' || problem?.kind === 'not_open' ? (
                  <Notice kind="alert" title="We couldn’t tell if this was saved" focusKey={problem.n}>
                    <p>Please check the appointment first.</p>
                  </Notice>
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
                  <button className="btn btn-primary" type="submit" aria-disabled={busy || undefined}>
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

