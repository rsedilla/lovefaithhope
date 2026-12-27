'use client';

import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import { modeWord } from '@/lib/booking';
import {
  bookingCancelled,
  METHODS,
  type PaymentReview,
  type ProofSeat,
  REJECT_REASONS,
  parentReason,
  type RejectReason,
  type ReviewDecision,
  addedByText,
  approveRefusedWhy,
  approvingDoes,
  childFull,
  decisionBanner,
  endedReject,
  endedReview,
  firstNameOf,
  nextText,
  ordinalText,
  pictureAlt,
  proofStatusText,
  staffAddedLead,
  whenTo,
  dayTime,
} from '@/lib/payments';
import { dateOf } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { Dialog, LoadError, Skeleton, leaveIfSignedOut } from './ScheduleParts';

// The review step for payment proofs (design/payment-proof screens 15-21; design/staff-proof-upload s-review;
// SKILL.md §5.25, §5.26; ADR 0047 Decisions 4 and 5). A coordinator or admin opens one waiting proof, looks at the picture, and
// approves it (which confirms that seat and queues the confirmation) or rejects it with a reason from the list
// (the seat stays waiting for payment). The API and the database decide; this screen shows their answers.
// The picture is loaded straight from /api/v1 by an <img> (same origin, `img-src 'self'`); the API sends it with
// `no-store`, and nothing is copied to the device (§9.9). Every view is in the access log, which the screen says.

/** A heading that takes focus when it appears (results and refusals). */
export function FocusHeading({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <h2 tabIndex={-1} ref={ref} className={className}>
      {children}
    </h2>
  );
}

export function ModeChip({ mode }: { mode: ProofSeat['mode'] }) {
  return (
    <span className="chip-status chip-i">
      <Icon name={mode === 'online' ? 'video' : 'pin'} />
      {mode === 'online' ? 'Online' : 'Face-to-face'}
    </span>
  );
}

/**
 * SU-85, SU-96: the seat can't be confirmed, because its contact's link to the client has ended (§5.18). Not an alert
 * and it takes no focus: it is part of the page. `children` = more links beside "Open {child}'s session".
 */
export function SeatEndedBox({ seat, text, note, children }: { seat: ProofSeat; text: readonly string[]; note: string; children?: ReactNode }) {
  return (
    <div className="info-box pp-ended">
      <Icon name="info" />
      <div>
        <h2>This seat can’t be confirmed</h2>
        {text.map((t, i) => (
          <p key={t}>
            {t} {i === text.length - 1 ? <Flag kind="clinic" note={note} /> : null}
          </p>
        ))}
        <p className="row-actions">
          <a className="link-btn" href={sessionHref(seat)}>
            Open {seat.childFirstName}’s session
          </a>
          {children}
        </p>
      </div>
    </div>
  );
}

/** The day of the seat's session in the calendar. */
export const sessionHref = (seat: Pick<ProofSeat, 'start'>): string => `/staff/calendar?view=day&date=${dateOf(seat.start)}`;

/** The link that opens one proof on the review screen. */
export const reviewHref = (paymentId: string): string => `/staff/payments?proof=${paymentId}`;

/** The result of a decision, on the list after it (design screens 19-20). Takes focus so it is announced. */
export function DecisionBanner({ decision, onNext }: { decision: ReviewDecision; onNext: (paymentId: string) => void }) {
  const { title, text } = decisionBanner(decision);
  return (
    <div className="alert-box ok pp-result" role="status">
      <Icon name="check" />
      <div>
        <FocusHeading className="pp-done-h">{title}</FocusHeading>
        <p>
          {text} <Flag kind="clinic" note={decision.proof.status === 'approved' ? 'SU-88' : bookingCancelled(decision.proof) ? 'SU-101' : 'SU-92'} />
        </p>
        {decision.next ? (
          <p className="row-actions">
            <a
              className="link-btn"
              href={reviewHref(decision.next.paymentId)}
              onClick={(e) => {
                e.preventDefault();
                onNext(decision.next!.paymentId);
              }}
            >
              {nextText(decision.next)}
            </a>
          </p>
        ) : null}
      </div>
    </div>
  );
}

type Loaded<T> = T | 'loading' | 'error' | 'missing';
/** `linkEnded`: the contact's link to the client ended, so nobody is named to message (SU-89). */
type Refusal = { kind: 'refused'; why: string; linkEnded: boolean } | { kind: 'not_waiting' } | { kind: 'network' } | { kind: 'failed' } | { kind: 'reason' };

/** The picture, from the API only; Full size opens it in a dialog, Rotate turns it a quarter each press. */
function Picture({ proof, compact }: { proof: PaymentReview; compact?: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [full, setFull] = useState(false);
  const [turn, setTurn] = useState(0);
  if (!proof.imageKept) {
    return (
      <figure className="card panel pp-shot">
        <p className="pp-gone">
          <Icon name="image" />
          <span>The picture was deleted. The clinic keeps proof pictures only for a set time; the payment record stays.</span>
        </p>
      </figure>
    );
  }
  const src = `/api/v1/staff/payments/${proof.paymentId}/image${attempt ? `?try=${attempt}` : ''}`;
  const alt = pictureAlt(proof);
  return (
    <figure className={`card panel pp-shot${compact ? ' compact' : ''}`}>
      {failed ? (
        <div className="pp-gone" role="alert">
          <Icon name="wifioff" />
          <div>
            <p>The picture didn’t load. Check the connection, then try again.</p>
            <button
              className="btn btn-tonal btn-sm"
              type="button"
              onClick={() => {
                setFailed(false);
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </button>
          </div>
        </div>
      ) : (
        <div className="pp-frame">
          <img className={`pp-img turn-${turn}`} src={src} alt={alt} onError={() => setFailed(true)} />
        </div>
      )}
      {compact ? null : (
        <>
          <div className="pp-tools">
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setFull(true)} disabled={failed}>
              <Icon name="image" />
              Full size
            </button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setTurn((t) => (t + 1) % 4)} disabled={failed}>
              <Icon name="hist" />
              Rotate
            </button>
          </div>
          <figcaption>{ordinalText(proof)}</figcaption>
        </>
      )}
      {full ? (
        <Dialog title="Payment screenshot, full size" onClose={() => setFull(false)}>
          <div className="pp-full">
            <img className={`turn-${turn}`} src={src} alt={alt} />
          </div>
        </Dialog>
      ) : null}
    </figure>
  );
}

function StatusChip({ proof }: { proof: PaymentReview }) {
  const waiting = proof.status === 'submitted';
  return (
    <span className={`chip-status ${waiting ? 'chip-a' : 'chip-i'}`}>
      <Icon name={waiting ? 'wallet' : proof.status === 'approved' ? 'check' : 'info'} />
      {proofStatusText(proof)}
    </span>
  );
}

function AccessLogLine() {
  return (
    <p className="bk-note pp-logged">
      <Icon name="shield" />
      <span>Opening this proof is recorded in the access log.</span>
    </p>
  );
}

/** Design screen 21: the confirm was refused, so nothing was kept. */
function RefusedBox({ refusal, proof, onBack }: { refusal: Refusal; proof: PaymentReview; onBack: () => void }) {
  const parent = firstNameOf(proof.parentName);
  let title: string;
  let text: ReactNode;
  if (refusal.kind === 'refused') {
    title = 'Not approved: the seat couldn’t be confirmed';
    text = (
      <>
        <p>Nothing was changed. The proof is still waiting and no email was sent.</p>
        <p>
          Why: {refusal.why} {refusal.linkEnded ? <Flag kind="clinic" note="SU-89" /> : null}
        </p>
      </>
    );
  } else if (refusal.kind === 'not_waiting') {
    title = 'This proof isn’t waiting for review any more';
    text = (
      <p>
        Someone reviewed it a moment ago, the family removed it, or the booking changed. Nothing was changed by you. Its status is shown below.{' '}
        <Flag kind="clinic" note="SU-83" />
      </p>
    );
  } else if (refusal.kind === 'failed') {
    title = 'Your decision didn’t go through';
    text = <p>Something went wrong on our side, so nothing was changed. Try again in a moment; it won’t be done twice.</p>;
  } else {
    title = 'Your decision wasn’t sent';
    text = <p>The connection dropped. Nothing may have been saved. Check the signal or Wi-Fi, then press the button again: it won’t be done twice.</p>;
  }
  return (
    <div className="warn-box pp-alert" role="alert">
      <Icon name={refusal.kind === 'network' ? 'wifioff' : 'alert'} />
      <div>
        <FocusHeading>{title}</FocusHeading>
        {text}
        <p className="row-actions">
          {refusal.kind === 'refused' ? (
            <a className="link-btn" href={sessionHref(proof)}>
              Open {proof.childFirstName}’s session
            </a>
          ) : null}
          <button className="link-btn" type="button" onClick={onBack}>
            {refusal.kind === 'refused' ? `Back to the proof` : 'Close'}
          </button>
        </p>
        {refusal.kind === 'refused' && !refusal.linkEnded ? <p className="pp-small">You can also message or call {parent} about it.</p> : null}
      </div>
    </div>
  );
}

/**
 * One proof: /staff/payments?proof=<id>, and ?step=reject for the reason form. The Idempotency-Key of a
 * decision is kept while the screen is open, so pressing again after a dropped connection never decides twice
 * (§11.5); a different reason gets a different key.
 */
export function ReviewScreen({
  paymentId,
  step,
  onStep,
  onBack,
  onDecided,
}: {
  paymentId: string;
  step: 'view' | 'reject';
  onStep: (step: 'view' | 'reject') => void;
  onBack: () => void;
  onDecided: (d: ReviewDecision) => void;
}) {
  const [tick, setTick] = useState(0);
  const [got, setGot] = useState<{ key: string; data: Loaded<PaymentReview> } | null>(null);
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [approveKey] = useState(() => crypto.randomUUID());
  const [rejectKeys] = useState(() => new Map<RejectReason, string>());
  const key = `${paymentId}|${tick}`;

  useEffect(() => {
    let live = true;
    void api
      .GET('/api/v1/staff/payments/{paymentId}', { params: { path: { paymentId } } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setGot({ key, data: data ?? (response.status === 404 || response.status === 400 ? 'missing' : 'error') });
      })
      .catch(() => live && setGot({ key, data: 'error' }));
    return () => {
      live = false;
    };
  }, [paymentId, key]);

  const data: Loaded<PaymentReview> = got?.key === key ? got.data : 'loading';
  const proof = typeof data === 'object' ? data : null;

  // The tab title holds no name: browsers keep titles in history (SKILL.md §1.6; design/staff-proof-upload spec).
  // The child's name stays in the on-page heading only.
  const shown = proof !== null;
  useEffect(() => {
    if (!shown) return;
    const before = document.title;
    document.title = 'Payment proof, staff | Love Faith Hope';
    return () => {
      document.title = before;
    };
  }, [shown]);

  async function decide(kind: 'approve' | 'reject') {
    if (!proof || busy) return;
    if (kind === 'reject' && !reason) {
      setRefusal({ kind: 'reason' });
      return;
    }
    setBusy(kind);
    setRefusal(null);
    try {
      let idem = approveKey;
      if (kind === 'reject' && reason) {
        idem = rejectKeys.get(reason) ?? crypto.randomUUID();
        rejectKeys.set(reason, idem);
      }
      const answer =
        kind === 'approve'
          ? await api.POST('/api/v1/staff/payments/{paymentId}/approve', {
              params: { path: { paymentId }, header: { 'Idempotency-Key': idem } },
              // No body, but state-changing requests are JSON only (SKILL.md §3.12).
              headers: { 'Content-Type': 'application/json' },
            })
          : await api.POST('/api/v1/staff/payments/{paymentId}/reject', {
              params: { path: { paymentId }, header: { 'Idempotency-Key': idem } },
              body: { reason: reason! },
            });
      if (leaveIfSignedOut(answer.response.status)) return;
      if (answer.data) {
        onDecided(answer.data);
        return;
      }
      const p = problemOf(answer.error);
      if (answer.response.status === 404) {
        setGot({ key, data: 'missing' });
      } else if (p?.code === 'proof_not_waiting') {
        setRefusal({ kind: 'not_waiting' });
        setTick((t) => t + 1);
      } else if (answer.response.status === 409) {
        const linkEnded = p?.code === 'link_ended';
        setRefusal({ kind: 'refused', why: approveRefusedWhy(p?.code, proof), linkEnded });
        // The proof is read again, so the page under the box shows that it can't be approved (SU-85).
        if (linkEnded) setTick((t) => t + 1);
        if (step === 'reject') onStep('view');
      } else {
        setRefusal({ kind: 'failed' });
      }
    } catch {
      setRefusal({ kind: 'network' });
    } finally {
      setBusy(null);
    }
  }

  const back = (
    <button className="link-btn bk-back" type="button" onClick={step === 'reject' ? () => onStep('view') : onBack}>
      <Icon name="chevl" />
      {step === 'reject' ? 'Back to proof' : 'All proofs'}
    </button>
  );

  if (data === 'loading') {
    return (
      <>
        {back}
        <Skeleton label="Loading the payment proof…" />
      </>
    );
  }
  if (data === 'error') {
    return (
      <>
        {back}
        <LoadError title="The proof didn’t load" text="Nothing was changed. Check the connection, then try again." onRetry={() => setTick((t) => t + 1)} />
      </>
    );
  }
  if (data === 'missing' || !proof) {
    return (
      <>
        {back}
        <section className="card panel empty-card" aria-labelledby="pr-gone-h">
          <FocusHeading>We couldn’t find that proof</FocusHeading>
          <p>It may have been removed. Open it again from To review.</p>
          <p>
            <button className="btn btn-tonal" type="button" onClick={onBack}>
              Open To review
            </button>
          </p>
        </section>
      </>
    );
  }

  const parent = firstNameOf(proof.parentName);
  const child = proof.childFirstName;
  const waiting = proof.status === 'submitted';
  const lead = staffAddedLead(proof);
  const staffAdded = proof.addedBy.source === 'staff';
  const linkEnded = !proof.contactLinked;
  // Nothing of a cancelled booking's screenshot shows in the portal, so nobody "will see" the reason (SU-100).
  const cancelled = bookingCancelled(proof);
  const clinicOnly = staffAdded || linkEnded || cancelled;
  // A waiting proof that can't be approved because the link ended; a cancelled session comes first (SU-85).
  const cantConfirm = waiting && linkEnded && !proof.sessionCancelled;

  if (step === 'reject' && waiting) {
    const endedNote = linkEnded ? endedReject(proof) : null;
    const chosen = REJECT_REASONS.find((r) => r.id === reason) ?? null;
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void decide('reject');
    };
    return (
      <>
        {back}
        <div className="phead">
          <div>
            <h1 tabIndex={-1}>
              Reject {child}’s <span className="grad">proof</span>
            </h1>
            <p>
              {proof.service}, {dayTime(proof.start)}
            </p>
          </div>
        </div>
        <div className="pp-viewer">
          <Picture proof={proof} compact />
          <form className="card panel pp-facts" onSubmit={submit} noValidate>
            {refusal?.kind === 'network' || refusal?.kind === 'failed' ? <RefusedBox refusal={refusal} proof={proof} onBack={() => setRefusal(null)} /> : null}
            <fieldset className="field" aria-describedby={`pr-hint${refusal?.kind === 'reason' ? ' pr-err' : ''}`}>
              <legend className="pp-legend">Why can’t you accept it?</legend>
              <p className="hint" id="pr-hint">
                {clinicOnly
                  ? 'Only the clinic sees this reason.'
                  : `${parent} gets no email about it. The reason is kept with the screenshot.`}{' '}
                <Flag kind="clinic" note="reason list" />
              </p>
              {refusal?.kind === 'reason' ? (
                <p className="err" id="pr-err" role="alert">
                  <Icon name="alert" />
                  <span>Choose why you can’t accept it.</span>
                </p>
              ) : null}
              <div className="radios">
                {REJECT_REASONS.map((r) => (
                  <div className="radio" key={r.id}>
                    <input
                      type="radio"
                      id={`pr-${r.id}`}
                      name="reason"
                      value={r.id}
                      checked={reason === r.id}
                      onChange={() => {
                        setReason(r.id);
                        if (refusal?.kind === 'reason') setRefusal(null);
                      }}
                    />
                    <label htmlFor={`pr-${r.id}`}>{r.label}</label>
                  </div>
                ))}
              </div>
            </fieldset>
            {chosen && !clinicOnly ? (
              <div className="pp-preview-msg" aria-live="polite">
                <b>{parent} will see</b>
                <span>{parentReason(chosen.id, proof.moreAllowed > 0)}</span>
              </div>
            ) : null}
            {endedNote ? (
              <div className="info-box">
                <Icon name="info" />
                <p>
                  <b>{endedNote.lead}</b> {endedNote.text} <Flag kind="clinic" note="SU-90" />
                </p>
              </div>
            ) : staffAdded ? (
              <div className="info-box">
                <Icon name="info" />
                <p>
                  <b>No message goes to {parent}.</b> Tell them yourself by Messenger or phone, as you do for screenshots they send you.
                </p>
              </div>
            ) : null}
            <div className="pp-acts">
              <button className="btn btn-primary btn-block" type="submit" disabled={busy !== null}>
                {busy === 'reject' ? <span className="spinner" aria-hidden="true" /> : null}
                {clinicOnly ? 'Reject screenshot' : 'Reject and tell the family'}
              </button>
              <button className="btn btn-ghost btn-block" type="button" onClick={() => onStep('view')} disabled={busy !== null}>
                Back
              </button>
              <p className="pp-small">
                {cancelled ? (
                  <>
                    {child}’s booking was cancelled, so there is no seat to confirm. <Flag kind="clinic" note="SU-100" />
                  </>
                ) : (
                  `${child}’s seat stays waiting for payment. `
                )}
                {linkEnded || cancelled
                  ? null
                  : proof.moreAllowed > 0
                  ? `${staffAdded ? 'The seat' : parent} can take ${proof.moreAllowed === 1 ? '1 more screenshot' : `${proof.moreAllowed} more screenshots`}.`
                  : 'This was the last screenshot this seat can take.'}
              </p>
            </div>
          </form>
        </div>
      </>
    );
  }

  return (
    <>
      {back}
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>
            {child}’s payment <span className="grad">proof</span>
          </h1>
          <p>
            {proof.service}, {dayTime(proof.start)}
          </p>
        </div>
      </div>
      {refusal && refusal.kind !== 'reason' ? <RefusedBox refusal={refusal} proof={proof} onBack={() => setRefusal(null)} /> : null}
      <div className="pp-viewer">
        <Picture proof={proof} />
        <section className="card panel pp-facts" aria-labelledby="pr-booking-h">
          <h2 id="pr-booking-h">Booking</h2>
          <dl className="pp-dl">
            <dt>Client</dt>
            <dd>{childFull(proof)}</dd>
            <dt>Parent</dt>
            <dd>{proof.parentName}</dd>
            <dt>Service</dt>
            <dd>{proof.service}</dd>
            <dt>When</dt>
            <dd>{whenTo(proof.start, proof.end)}</dd>
            <dt>Mode</dt>
            <dd>{modeWord(proof.mode).replace(/^./, (c) => c.toUpperCase())}</dd>
            <dt>Status</dt>
            <dd>
              <StatusChip proof={proof} />
            </dd>
          </dl>
          <h2 className="pp-h2">{staffAdded ? 'What was sent' : 'What the parent sent'}</h2>
          <dl className="pp-dl">
            <dt>Method</dt>
            <dd>{METHODS.find((m) => m.id === proof.method)?.label ?? proof.method}</dd>
            <dt>Reference</dt>
            <dd>{proof.referenceNo ?? 'None given'}</dd>
            <dt>Added by</dt>
            <dd>{addedByText(proof)}</dd>
          </dl>
          {lead && !cantConfirm ? (
            <div className="info-box pp-lead">
              <Icon name="info" />
              <p>
                <b>{lead}</b> Before approving, find the payment in the clinic’s GCash or bank history, not only on the picture.
              </p>
            </div>
          ) : null}
          {cantConfirm ? (
            <>
              <SeatEndedBox seat={proof} text={endedReview(proof)} note="SU-85" />
              <div className="pp-acts">
                <button className="btn btn-ghost btn-block" type="button" onClick={() => onStep('reject')} disabled={busy !== null}>
                  Reject
                </button>
                <p className="pp-small">
                  You can still reject it if something is wrong with the screenshot itself. <Flag kind="clinic" note="SU-86" />
                </p>
              </div>
            </>
          ) : waiting ? (
            <>
              <div className="pp-check">
                <b>Check before you approve</b>
                <ul className="pp-checks">
                  <li>
                    <Icon name="tick" />
                    <span>Amount matches the {proof.service} fee</span>
                  </li>
                  <li>
                    <Icon name="tick" />
                    <span>Sent to the clinic’s account</span>
                  </li>
                  <li>
                    <Icon name="tick" />
                    <span>Payment is in the clinic’s GCash or bank history</span>
                  </li>
                </ul>
              </div>
              {proof.sessionCancelled ? (
                <p className="pp-small">The session was cancelled, so this proof can’t confirm a seat. You can still reject it.</p>
              ) : null}
              <div className="pp-acts">
                <button className="btn btn-primary btn-block" type="button" onClick={() => void decide('approve')} disabled={busy !== null || proof.sessionCancelled}>
                  {busy === 'approve' ? <span className="spinner" aria-hidden="true" /> : <Icon name="check" />}
                  Approve and confirm seat
                </button>
                <button className="btn btn-ghost btn-block" type="button" onClick={() => onStep('reject')} disabled={busy !== null}>
                  Reject
                </button>
                {proof.sessionCancelled ? null : (
                  <p className="pp-small" role="status">
                    {busy === 'approve' ? `Approving and confirming ${child}’s seat…` : approvingDoes(proof)}{' '}
                    {proof.willEmail || busy === 'approve' ? null : <Flag kind="clinic" note="SU-87" />}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="pp-small">
              {proof.status === 'withdrawn' ? (
                <>
                  The family removed this screenshot before it was reviewed, so there is nothing to approve or reject here. <Flag kind="clinic" note="SU-82" />
                </>
              ) : (
                'This proof was already reviewed, so there is nothing to approve or reject here.'
              )}
            </p>
          )}
          <AccessLogLine />
        </section>
      </div>
    </>
  );
}
