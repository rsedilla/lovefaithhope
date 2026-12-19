'use client';

import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import { listWords, modeWord, possessive } from '@/lib/booking';
import {
  AAC_SCREENING,
  type ClientSession,
  type SessionRecord,
  aacDoneLine,
  chooseLine,
  correctionEffects,
  isRecorded,
  nameOf,
  readNumber,
  recordLine,
  saveAnswer,
  savedTitle,
  unpaidLine,
  whenYear,
} from '@/lib/clients';
import { attemptKeys } from '@/lib/parent-booking';
import { clockOf, dateOf, shortDayYear, time12 } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon, type IconName } from '../Icon';
import { FieldError } from '../account/Fields';
import { SendButton } from '../portal/ChildForm';
import { useOnline } from '../portal/parts';
import { Banner } from './Booking';
import { Dialog, LoadError, Skeleton, leaveIfSignedOut } from './ScheduleParts';

// Recording a session and correcting a record (design/clients-history/spec.md §5, §6; PRD FR-34; ADR 0053; SKILL.md
// §5.33). One dialog, opened from the client page, Session history and the calendar's session details. The API and the
// database decide whether it may be saved and what it changes; this dialog shows the answer. The answers live in memory
// only (§9.9), so they survive being offline but never a closed page. The session number is NEEDS SLP APPROVAL (§16.46).

/** What the dialog shows before its data arrives. */
export type RecordSeed = Pick<ClientSession, 'appointmentId' | 'clientId' | 'firstName' | 'initial' | 'start' | 'service' | 'mode' | 'state'>;

export interface SavedRecord {
  readonly before: SessionRecord;
  readonly after: SessionRecord;
}

type Pane = 'form' | 'recorded' | 'changed';

/** A message box inside a dialog that takes focus when it appears (spec §11 "Errors"). */
export function DialogBox({ icon = 'alert', title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [title]);
  return (
    <div className="alert-box ch-box" role="alert" tabIndex={-1} ref={ref}>
      <Icon name={icon} />
      <div>
        <b>{title}</b>
        {children}
      </div>
    </div>
  );
}

/** CH-62. Not focused: it can appear while she is typing. */
export function OfflineBox() {
  return (
    <div className="warn-box" role="status">
      <Icon name="wifioff" />
      <div>
        <b>You’re offline</b>
        <p>Nothing is saved yet. Keep this open, and save when you’re back online.</p>
      </div>
    </div>
  );
}

const SAVING = { label: 'Saving…', spoken: 'Saving.' };

export function RecordDialog({
  seed,
  office,
  onClose,
  onSaved,
}: {
  seed: RecordSeed;
  /** An admin or coordinator. A therapist's sentences name the clinic office instead (spec §8). */
  office: boolean;
  /** `stale` = the page behind may show an old state: a save was refused or its answer was lost. */
  onClose: (stale: boolean) => void;
  onSaved: (saved: SavedRecord) => void;
}) {
  const { appointmentId, clientId } = seed;
  const [r, setR] = useState<SessionRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [pane, setPane] = useState<Pane>('form');
  const [stale, setStale] = useState(false);
  const [attended, setAttended] = useState<boolean | null>(null);
  const [number, setNumber] = useState('');
  const [errors, setErrors] = useState<{ answer?: string; number?: string; form?: string }>({});
  const [problem, setProblem] = useState<{ title: string; text: string; retry?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const online = useOnline();
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    let live = true;
    void api
      .GET('/api/v1/staff/appointments/{appointmentId}/clients/{clientId}/record', { params: { path: { appointmentId, clientId } } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        if (data) {
          setR(data);
          setAttended(isRecorded(data) ? data.state === 'attended' : null);
          setNumber(isRecorded(data) ? String(data.sessionNumber ?? '') : String(data.program?.suggested ?? ''));
        } else if (response.status === 404 || response.status === 409) {
          setPane('changed');
          setStale(true);
        } else setFailed(true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [appointmentId, clientId, tick]);

  function load() {
    setFailed(false);
    setR(null);
    setTick((t) => t + 1);
  }

  const shown = r ?? seed;
  const child = shown.firstName;
  const recorded = isRecorded(shown);
  const n = readNumber(number);
  const close = () => onClose(stale);

  async function save() {
    if (!r || busy || !online) return;
    const wrong: typeof errors = {};
    if (attended === null) wrong.answer = 'Choose Attended or Didn’t attend.';
    if (r.program && n === undefined) wrong.number = 'Use a whole number, 1 or higher. Or leave it empty.';
    const sessionNumber = r.program ? (n ?? null) : null;
    if (!wrong.answer && !wrong.number && recorded && (r.state === 'attended') === attended && r.sessionNumber === sessionNumber) {
      wrong.form = 'Nothing is different yet. Change something, or close.';
    }
    setErrors(wrong);
    setProblem(null);
    if (wrong.answer || wrong.form) form.current?.querySelector<HTMLInputElement>('input[name="ch-did"]:checked, input[name="ch-did"]')?.focus();
    else if (wrong.number) document.getElementById('ch-no')?.focus();
    if (attended === null || Object.keys(wrong).length > 0) return;
    const body = { attended, sessionNumber, version: r.version };
    setBusy(true);
    try {
      const { data, error, response } = await api.PUT('/api/v1/staff/appointments/{appointmentId}/clients/{clientId}/record', {
        params: { path: { appointmentId, clientId }, header: { 'Idempotency-Key': keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        keys.settle();
        onSaved({ before: r, after: data });
        return;
      }
      const answer = saveAnswer(response.status, problemOf(error)?.code);
      if (answer !== 'unsure') keys.settle();
      setStale(true);
      switch (answer) {
        case 'recorded':
          setPane('recorded');
          load();
          break;
        case 'changed':
          setPane('changed');
          break;
        case 'too_early':
          setProblem({ title: 'This session hasn’t started yet', text: `You can record it from ${fromWhen(r.start)}.` });
          break;
        case 'unpaid':
          setProblem({ title: 'Waiting for payment', text: unpaidLine(office) });
          break;
        case 'same':
          setErrors({ form: 'Nothing is different yet. Change something, or close.' });
          break;
        case 'number':
          setErrors({ number: 'Use a whole number, 1 or higher. Or leave it empty.' });
          document.getElementById('ch-no')?.focus();
          break;
        case 'forbidden':
        case 'refused':
          setProblem({ title: 'It wasn’t saved', text: 'Nothing was changed. Close this, open the session again and try once more.' });
          break;
        default:
          unsure();
      }
    } catch {
      setStale(true);
      unsure();
    } finally {
      setBusy(false);
    }
  }
  function unsure() {
    setProblem({ title: 'We couldn’t tell if it was saved', text: 'Check the connection, then try again. It won’t be saved twice.', retry: true });
  }

  const title = pane === 'recorded' || !recorded ? 'Record a session' : 'Change this record';
  const tooEarly = r !== null && !recorded && !r.canRecord && r.state !== 'waiting_for_payment';
  const flipped = r !== null && recorded && attended !== null && (r.state === 'attended') !== attended;
  const numberChanged = r !== null && recorded && r.program !== null && n !== undefined && n !== r.sessionNumber;
  const used = r?.program && typeof n === 'number' ? r.program.used.find((u) => u.number === n) : undefined;

  return (
    <Dialog key={title} title={title} onClose={close}>
      <div className="ch-who">
        <b>{nameOf(shown)}</b>
        <span>{whenYear(shown.start)}</span>
        <span>
          {shown.service}, {modeWord(shown.mode)}
        </span>
      </div>

      {pane === 'changed' ? (
        <>
          <DialogBox title="This session changed">
            <p>It was moved or cancelled a moment ago. Nothing was recorded.</p>
          </DialogBox>
          <CloseRow onClose={close} />
        </>
      ) : null}

      {pane !== 'changed' && failed ? (
        <>
          <LoadError title="The session didn’t load" text="Nothing was changed. Check the connection, then try again." onRetry={load} />
          <CloseRow onClose={close} />
        </>
      ) : null}
      {pane !== 'changed' && !failed && !r ? (
        <>
          <Skeleton label="Loading the record." />
          <div className="dlg-actions">
            <button className="btn btn-primary" type="button" aria-disabled="true">
              Save
            </button>
            <button className="btn btn-ghost" type="button" onClick={close}>
              Close
            </button>
          </div>
        </>
      ) : null}

      {pane === 'recorded' && r ? (
        <>
          <DialogBox title="This session is already recorded">
            <p>
              It was saved a moment ago, maybe in another tab: {r.state === 'attended' ? 'attended' : 'didn’t attend'}
              {r.sessionNumber ? `, session ${r.sessionNumber}` : ''}. Nothing was changed just now.
            </p>
          </DialogBox>
          <div className="dlg-actions">
            <button className="btn btn-primary" type="button" onClick={() => setPane('form')}>
              Change the record
            </button>
            <button className="btn btn-ghost" type="button" onClick={close}>
              Close
            </button>
          </div>
        </>
      ) : null}

      {pane === 'form' && r && tooEarly ? (
        <>
          <div className="info-box">
            <Icon name="clock" />
            <p>This session hasn’t started yet. You can record it from {fromWhen(r.start)}.</p>
          </div>
          <CloseRow onClose={close} />
        </>
      ) : null}

      {pane === 'form' && r && !tooEarly ? (
        <form
          className="dlg-form"
          ref={form}
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void save();
          }}
        >
          {recorded ? (
            <p>
              Now: <b>{r.state === 'attended' ? 'Attended' : 'Didn’t attend'}</b>
              {r.sessionNumber ? `, session ${r.sessionNumber}${r.programLength ? ` of ${r.programLength}` : ''}` : ''}.
              {r.recordedBy ? ` Recorded by ${r.recordedBy}${r.recordedAt ? `, ${shortDayYear(dateOf(r.recordedAt))}` : ''}.` : ''}
              {r.program ? ' Other sessions keep their numbers.' : ''}
            </p>
          ) : null}
          <fieldset className="field ch-did" aria-describedby={errors.answer || errors.form ? 'ch-did-err' : undefined}>
            <legend>Did {child} attend?</legend>
            <div className="radios">
              {(
                [
                  [true, 'Attended', 'check'],
                  [false, 'Didn’t attend', 'x'],
                ] as const
              ).map(([value, label, icon]) => (
                <div className="radio" key={label}>
                  <input
                    type="radio"
                    name="ch-did"
                    id={`ch-did-${value ? 'yes' : 'no'}`}
                    checked={attended === value}
                    onChange={() => {
                      setAttended(value);
                      setErrors((x) => ({ number: x.number }));
                      setProblem(null);
                    }}
                  />
                  <label htmlFor={`ch-did-${value ? 'yes' : 'no'}`}>
                    <Icon name={icon} />
                    {label}
                  </label>
                </div>
              ))}
            </div>
            <FieldError id="ch-did-err" text={errors.answer ?? errors.form ?? null} />
          </fieldset>

          {r.program ? (
            <div className="field">
              <label htmlFor="ch-no">Session number</label>
              <div className="ch-num">
                <input
                  className="input"
                  id="ch-no"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  value={number}
                  aria-invalid={errors.number ? true : undefined}
                  aria-describedby={`${errors.number ? 'ch-no-err ' : ''}ch-no-of ch-no-hint`}
                  onChange={(e) => {
                    setNumber(e.target.value);
                    setErrors((x) => ({ answer: x.answer }));
                  }}
                />
                <span id="ch-no-of">of {r.program.length}</span>
              </div>
              <FieldError id="ch-no-err" text={errors.number ?? null} />
              <p className="hint" id="ch-no-hint">
                {recorded
                  ? 'Change it, or leave it empty.'
                  : r.program.lastRecorded === null
                    ? 'Suggested: 1, the first recorded. Change it, or leave it empty.'
                    : `Suggested: one more than the last recorded (${r.program.lastRecorded}). Change it, or leave it empty.`}{' '}
                <Flag kind="slp" note="session numbers, §16.46" />
              </p>
              <div aria-live="polite" className="ch-notes">
                {used ? (
                  <div className="info-box">
                    <Icon name="info" />
                    <p>
                      <b>
                        {child} already has a session {used.number}.
                      </b>{' '}
                      {whenYear(used.start)}. You can still save it if that’s right. <Flag kind="slp" />
                    </p>
                  </div>
                ) : null}
                {typeof n === 'number' && n > r.program.length ? (
                  <div className="info-box">
                    <Icon name="info" />
                    <p>
                      <b>This is past session {r.program.length}.</b> What happens after the last session isn’t decided yet. You can still record it.{' '}
                      <Flag kind="slp" note="§16.46" />
                    </p>
                  </div>
                ) : null}
                {attended === false ? (
                  <p className="hint">
                    A missed session keeps the number here. Whether it counts as one of the {r.program.length} isn’t decided yet. <Flag kind="slp" />
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <div aria-live="polite" className="ch-notes">
            {!recorded && attended ? <Completes r={r} office={office} /> : null}
            {flipped || numberChanged ? (
              <div className="info-box ch-effects">
                <Icon name="info" />
                <div>
                  <b>What this changes</b>
                  <ul>
                    {correctionEffects(r, attended!, office).map((x) => (
                      <li key={x.text}>
                        {x.text}
                        {x.flag ? (
                          <>
                            {' '}
                            <Flag kind={x.flag} />
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}
          </div>

          {online ? null : <OfflineBox />}
          {problem ? (
            <DialogBox title={problem.title}>
              <p>{problem.text}</p>
              {problem.retry ? (
                <p>
                  <button className="btn btn-tonal btn-sm" type="button" aria-disabled={busy || !online || undefined} onClick={() => void save()}>
                    Try again
                  </button>
                </p>
              ) : null}
            </DialogBox>
          ) : null}
          <div className="dlg-actions">
            <SendButton label={recorded ? 'Save the change' : 'Save'} busy={busy} online={online} working={SAVING} />
            <button className="btn btn-ghost" type="button" onClick={close}>
              Close
            </button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}

function fromWhen(start: string): string {
  return `${time12(clockOf(start))}, ${shortDayYear(dateOf(start))}`;
}

function CloseRow({ onClose }: { onClose: () => void }) {
  return (
    <div className="dlg-actions">
      <button className="btn btn-ghost" type="button" onClick={onClose}>
        Close
      </button>
    </div>
  );
}

/** CH-41, CH-42, CH-81: what "attended" completes. Only for a service others need first. */
function Completes({ r, office }: { r: SessionRecord; office: boolean }) {
  const aac = r.serviceCode === AAC_SCREENING;
  if (!aac && r.effects.services.length === 0) return null;
  return (
    <div className="info-box">
      <Icon name="info" />
      <p>
        <b>Marking it attended completes the {aac ? 'screening' : r.service}.</b>{' '}
        {aac
          ? `${listWords(r.effects.services) || 'AAC Intervention'} can then be booked for ${r.firstName}.`
          : chooseLine(r.firstName, office)}{' '}
        No result is recorded. <Flag kind="slp" />
      </p>
    </div>
  );
}

/** CH-46 to CH-48 and CH-56: the box on the page she came from. It takes focus. */
export function SavedBox({
  saved,
  office,
  onChange,
  onChoose,
}: {
  saved: SavedRecord;
  /** Only the office chooses what a family can book (§5.33). */
  office: boolean;
  onChange: () => void;
  /** On the client's own page the dialog opens there; elsewhere the box links to the page. */
  onChoose?: () => void;
}) {
  const { before, after } = saved;
  const child = after.firstName;
  const fresh = after.state === 'attended' && before.state !== 'attended';
  const aac = fresh && after.serviceCode === AAC_SCREENING;
  const step = fresh && !aac && after.effects.services.length > 0;
  const choose = `Choose for ${child}`;
  return (
    <Banner key={after.version} kind="ok" title={savedTitle(before, after)}>
      <p>
        {recordLine(after)}{' '}
        {step ? (
          <>
            The {after.service} is done. {office ? `Next, choose what ${possessive(child)} family can book. ` : ''}
          </>
        ) : null}
        {aac ? `${aacDoneLine(after.effects.services, office)} ` : null}
        No email was sent.
        {step || aac ? (
          <>
            {' '}
            <Flag kind="slp" />
          </>
        ) : null}
      </p>
      <p className="row-actions">
        {step && office ? (
          onChoose ? (
            <button className="btn btn-tonal btn-sm" type="button" onClick={onChoose}>
              {choose}
            </button>
          ) : (
            <a className="btn btn-tonal btn-sm" href={`/staff/clients/client?id=${after.clientId}#family-can-book`}>
              {choose}
            </a>
          )
        ) : null}
        {aac && office ? (
          <a className="btn btn-tonal btn-sm" href={`/staff/book?client=${after.clientId}`}>
            Book a session<span className="sr"> for {child}</span>
          </a>
        ) : null}
        <button className="link-btn" type="button" onClick={onChange}>
          Change this record
        </button>
      </p>
    </Banner>
  );
}
