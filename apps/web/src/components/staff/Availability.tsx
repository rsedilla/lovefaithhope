'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import {
  type BookedSession,
  type DayHours,
  type HoursBlock,
  KIND_LABEL,
  type TherapistLink,
  type TimeOffItem,
  type TimeOffKind,
  WEEKDAYS,
  type WeeklyHours,
  addDays,
  clockOf,
  clockOptions,
  dateOf,
  instant,
  isYmd,
  modesText,
  nextWeekday,
  periodText,
  shortDay,
  time12,
  timeRange,
} from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { AppShell, ShellLoading } from '../account/AppShell';
import { FieldError } from '../account/Fields';
import { usePrivatePage } from '../account/PrivateGuard';
import { LinkForm } from './LinkForm';
import {
  Dialog,
  LoadError,
  OPEN_MESSAGES,
  Skeleton,
  TherapistPicker,
  leaveIfSignedOut,
  openLink,
  useTherapist,
} from './ScheduleParts';

// Availability and time off, with the therapist's Zoom link (design/staff-dashboard screens 47, 47b–e, 48, 49,
// 50, 50b–c; PRD FR-33). The API decides who may see and change what (SKILL.md §4.2); this screen only shows its
// answers. The Zoom link itself is never shown or kept here: only the site name (§7.8).

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const TIMES = clockOptions();

interface Loaded {
  readonly hours: WeeklyHours;
  readonly timeOff: readonly TimeOffItem[];
  readonly link: TherapistLink;
}

type Open =
  | { kind: 'day'; day: DayHours }
  | { kind: 'timeOff' }
  | { kind: 'link' }
  | null;

export function Availability() {
  const session = usePrivatePage('staff');
  const who = useTherapist(session);
  const [data, setData] = useState<Loaded | 'loading' | 'error'>('loading');
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState<Open>(null);
  const [notice, setNotice] = useState<{ title: string; text?: string; testLink?: boolean } | null>(null);
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const therapistId = who.state.kind === 'ready' ? who.state.id : null;

  useEffect(() => {
    if (!therapistId) return;
    let live = true;
    const path = { params: { path: { therapistId } } };
    void Promise.all([
      api.GET('/api/v1/staff/therapists/{therapistId}/weekly-hours', path),
      api.GET('/api/v1/staff/therapists/{therapistId}/time-off', path),
      api.GET('/api/v1/staff/therapists/{therapistId}/zoom-link', path),
    ])
      .then(([h, t, z]) => {
        if (!live) return;
        if ([h, t, z].some((r) => leaveIfSignedOut(r.response.status))) return;
        setData(h.data && t.data && z.data ? { hours: h.data, timeOff: t.data.items, link: z.data } : 'error');
      })
      .catch(() => live && setData('error'));
    return () => {
      live = false;
    };
  }, [therapistId, tick]);

  const reload = useCallback((quiet = false) => {
    if (!quiet) setData('loading');
    setTick((t) => t + 1);
  }, []);

  if (!session) return <ShellLoading />;

  const mine = who.state.kind === 'ready' ? who.state.mine : true;
  const name = who.state.kind === 'ready' ? who.state.choice.displayName : '';

  async function testLink() {
    if (!therapistId) return;
    setLinkNote(null);
    const result = await openLink(async () => {
      const { data: d, response } = await api.POST('/api/v1/staff/therapists/{therapistId}/zoom-link/open', {
        params: { path: { therapistId } },
        headers: JSON_HEADERS,
      });
      return { url: d?.url ?? null, status: response.status };
    });
    if (result !== 'opened') setLinkNote(OPEN_MESSAGES[result]);
  }

  async function removeTimeOff(item: TimeOffItem) {
    if (!therapistId) return;
    setRemoving(item.id);
    setRemoveError(null);
    try {
      const { response } = await api.DELETE('/api/v1/staff/therapists/{therapistId}/time-off/{timeOffId}', {
        params: { path: { therapistId, timeOffId: item.id } },
        headers: JSON_HEADERS,
      });
      if (leaveIfSignedOut(response.status)) return;
      if (response.status === 204 || response.status === 404) {
        setNotice({ title: 'Time off removed.', text: `${periodText(item.start, item.end)} is open for booking again inside ${mine ? 'your' : 'the'} hours.` });
        reload(true);
      } else {
        setRemoveError('The time off wasn’t removed. Check your signal or Wi-Fi, then try again.');
      }
    } catch {
      setRemoveError('The time off wasn’t removed. Check your signal or Wi-Fi, then try again.');
    } finally {
      setRemoving(null);
    }
  }

  const ready = who.state.kind === 'ready' && typeof data === 'object' ? data : null;
  const loading = who.state.kind === 'loading' || (who.state.kind === 'ready' && data === 'loading');
  const failed = who.state.kind === 'error' || (who.state.kind === 'ready' && data === 'error');
  const noHours = ready ? ready.hours.days.every((d) => d.blocks.length === 0 && !d.next) : false;

  return (
    <AppShell kind="staff" active="avail" session={session}>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>Availability and time off</h1>
          <p>
            {mine
              ? 'Families can book only inside your hours. You can still book outside them.'
              : `Families can book only inside ${name}’s hours. The clinic can still book outside them.`}
          </p>
        </div>
        {who.state.kind === 'ready' ? <TherapistPicker state={who.state} /> : null}
      </div>

      <div aria-live="polite">
        {notice ? (
          <div className="alert-box ok" role="status">
            <Icon name="check" />
            <div>
              <b>{notice.title}</b>
              {notice.text}
              {notice.testLink ? (
                <p>
                  <button className="link-btn" type="button" onClick={() => void testLink()}>
                    Test link
                  </button>
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {loading ? <Skeleton label={mine ? 'Loading your hours…' : 'Loading the hours…'} /> : null}
      {failed ? (
        <LoadError
          title={mine ? 'Your hours didn’t load' : 'The hours didn’t load'}
          text="Check the connection, then try again. Nothing was changed. Families can still book the usual hours."
          onRetry={() => (who.state.kind === 'error' ? who.reload() : reload())}
        />
      ) : null}
      {who.state.kind === 'none' ? (
        <section className="card panel empty-card" aria-labelledby="none-h">
          <h2 id="none-h">No therapist is set up yet</h2>
          <p>Hours, time off and Zoom links belong to a therapist. This account is not a therapist, and the clinic has no therapist to choose yet.</p>
        </section>
      ) : null}

      {ready ? (
        <div className="avail">
          <section aria-labelledby="hours-h">
            <h2 className="sect-h" id="hours-h">
              Weekly hours
            </h2>
            {noHours ? (
              <div className="card panel empty-card">
                <span className="tile-ic" aria-hidden="true">
                  <Icon name="sun" />
                </span>
                <h3>{mine ? 'Set your weekly hours' : 'Set the weekly hours'}</h3>
                <p>Families can book only inside them. Start with one day.</p>
                <p>
                  <button className="btn btn-primary" type="button" onClick={() => setOpen({ kind: 'day', day: ready.hours.days[0]! })}>
                    Set Monday’s hours
                  </button>
                </p>
              </div>
            ) : (
              <div className="card panel hours">
                <ul className="hours-list">
                  {ready.hours.days.map((d) => (
                    <HoursRow key={d.isoWeekday} day={d} onChange={() => setOpen({ kind: 'day', day: d })} />
                  ))}
                </ul>
                <p className="foot-note">Changing a day never moves sessions already booked.</p>
              </div>
            )}
          </section>

          <section aria-labelledby="off-h">
            <div className="sect-top">
              <h2 className="sect-h" id="off-h">
                Time off
              </h2>
              <button className="btn btn-tonal btn-sm" type="button" onClick={() => setOpen({ kind: 'timeOff' })}>
                <Icon name="cal" />
                Add time off
              </button>
            </div>
            <div className="card panel">
              {ready.timeOff.length === 0 ? (
                <div className="empty-row">
                  <Icon name="cal" />
                  <p>
                    <b>No time off coming up.</b>
                    Add leave, training or a holiday when you know it.
                  </p>
                </div>
              ) : (
                <ul className="off-list">
                  {ready.timeOff.map((o) => (
                    <li key={o.id}>
                      <span className="off-when">{periodText(o.start, o.end)}</span>
                      <span className="off-kind">{KIND_LABEL[o.kind]}</span>
                      <button className="link-btn" type="button" disabled={removing === o.id} onClick={() => void removeTimeOff(o)}>
                        Remove
                        <span className="sr">
                          {' '}
                          time off, {periodText(o.start, o.end)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {removeError ? (
                <p className="err" role="alert">
                  <Icon name="alert" />
                  <span>{removeError}</span>
                </p>
              ) : null}
              <p className="foot-note">
                Families can’t book these times. Past time off is not listed. Public holidays: add them as time off of the kind
                “Holiday”.
              </p>
            </div>
          </section>

          <section aria-labelledby="zoom-h">
            <h2 className="sect-h" id="zoom-h">
              {mine ? 'Your Zoom link' : `${name}’s Zoom link`}
            </h2>
            <div className="card panel zoom-card">
              {ready.link.set ? (
                <>
                  <p className="zoom-host">
                    <Icon name="video" />
                    <b>{ready.link.host}</b>
                  </p>
                  <p>
                    Saved on {ready.link.savedAt ? `${shortDay(dateOf(ready.link.savedAt))}, ${time12(clockOf(ready.link.savedAt))}` : 'an earlier day'}. Only the
                    site name is shown.
                  </p>
                  {!ready.link.zoomHost ? (
                    <p className="warn-line">
                      <Icon name="alert" />
                      <span>This isn’t a zoom.us link. Check that it’s the right one.</span>
                    </p>
                  ) : null}
                  <div className="row-actions">
                    <button className="btn btn-tonal btn-sm" type="button" onClick={() => void testLink()}>
                      <Icon name="video" />
                      Test link
                    </button>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen({ kind: 'link' })}>
                      Change link
                    </button>
                  </div>
                  <p className="hint">Opening the link is recorded in the access log.</p>
                </>
              ) : (
                <div className="empty-card flat">
                  <h3>No Zoom link yet</h3>
                  <p>Families can’t join online sessions until you add one.</p>
                  <p>
                    <button className="btn btn-primary" type="button" onClick={() => setOpen({ kind: 'link' })}>
                      Add your Zoom link
                    </button>
                  </p>
                </div>
              )}
              {linkNote ? (
                <p className="err" role="alert">
                  <Icon name="alert" />
                  <span>{linkNote}</span>
                </p>
              ) : null}
              <div className="info-box">
                <Icon name="info" />
                <p>
                  Families get it only from the Join button in their portal, shortly before an online session until it ends. In Zoom,
                  keep the waiting room and passcode on. <Flag kind="open" note="§16.1: link in emails, off" />
                </p>
              </div>
              <p className="hint">A different link for one session is set in that session’s details, in the calendar.</p>
            </div>
          </section>
        </div>
      ) : null}

      {open?.kind === 'day' && therapistId && ready ? (
        <DayDialog
          therapistId={therapistId}
          day={open.day}
          today={ready.hours.today}
          onClose={() => setOpen(null)}
          onSaved={(hours, startingOn) => {
            setOpen(null);
            setData({ ...ready, hours });
            const dayName = WEEKDAYS[open.day.isoWeekday - 1];
            setNotice({
              title: `${dayName} hours saved.`,
              text: startingOn > ready.hours.today ? `They start on ${shortDay(startingOn)}. Sessions already booked stay as they are.` : 'Sessions already booked stay as they are.',
            });
          }}
        />
      ) : null}
      {open?.kind === 'timeOff' && therapistId && ready ? (
        <TimeOffDialog
          therapistId={therapistId}
          today={ready.hours.today}
          onClose={() => setOpen(null)}
          onSaved={(item, conflicts) => {
            setOpen(null);
            setNotice({
              title: 'Time off added.',
              text:
                conflicts > 0
                  ? `${periodText(item.start, item.end)}. ${conflicts} booked ${conflicts === 1 ? 'session is' : 'sessions are'} still in that time: time off doesn’t move or cancel them.`
                  : `${periodText(item.start, item.end)}. Families can’t book this time.`,
            });
            reload(true);
          }}
        />
      ) : null}
      {open?.kind === 'link' && therapistId && ready ? (
        <Dialog title={ready.link.set ? (mine ? 'Change your Zoom link' : 'Change the Zoom link') : mine ? 'Add your Zoom link' : 'Add the Zoom link'} onClose={() => setOpen(null)}>
          <LinkForm
            id="zurl"
            label="New Zoom link"
            hint={`Paste the whole link from Zoom. It starts with https://. ${ready.link.set ? (mine ? 'Your current link is not shown here.' : 'The current link is not shown here.') : ''}`}
            saveLabel="Save link"
            onCancel={() => setOpen(null)}
            save={async (url) => {
              const { data: d, error, response } = await api.PUT('/api/v1/staff/therapists/{therapistId}/zoom-link', {
                params: { path: { therapistId } },
                body: { url },
              });
              if (leaveIfSignedOut(response.status)) return { ok: false, code: 'signed_out' };
              if (!d) return { ok: false, code: problemOf(error)?.errors?.[0]?.code ?? 'failed' };
              setOpen(null);
              setData({ ...ready, link: d });
              setLinkNote(null);
              setNotice({
                title: 'Zoom link saved.',
                text: 'Online sessions use the new link from now on. Test it once before the next online session.',
                testLink: true,
              });
              return { ok: true };
            }}
          >
            <div className="info-box">
              <Icon name="info" />
              <p>In Zoom, keep the waiting room and passcode on for this link.</p>
            </div>
            <p className="hint">
              Saving changes the link for all {mine ? 'your' : 'this therapist’s'} online sessions, except a session that has its own link. The
              change log keeps only the site name and a fingerprint, never the whole link.
            </p>
          </LinkForm>
        </Dialog>
      ) : null}
    </AppShell>
  );
}

function blocksText(blocks: readonly HoursBlock[]): string {
  return blocks.length === 0 ? 'Not working' : blocks.map((b) => timeRange(b.start, b.end)).join(', ');
}

function HoursRow({ day, onChange }: { day: DayHours; onChange: () => void }) {
  const name = WEEKDAYS[day.isoWeekday - 1]!;
  const modes = [...new Set(day.blocks.map(modesText))];
  return (
    <li>
      <span className="h-day">{name}</span>
      <span className="h-hours">
        {blocksText(day.blocks)}
        {day.next ? (
          <span className="h-next">
            From {shortDay(day.next.startingOn)}: {blocksText(day.next.blocks).replace('Not working', 'not working')}
          </span>
        ) : null}
      </span>
      <span className="h-modes">{modes.length === 0 ? '' : modes.length === 1 ? modes[0] : 'Differs by block'}</span>
      <button className="link-btn" type="button" onClick={onChange}>
        Change
        <span className="sr"> {name} hours</span>
      </button>
    </li>
  );
}

// ---- screen 48: one day's hours ----

interface DraftBlock {
  start: string;
  end: string;
  online: boolean;
  faceToFace: boolean;
}

const BLOCK_NAMES = ['First block', 'Second block', 'Third block', 'Fourth block'];
const BLOCK_ERRORS: Record<string, string> = {
  order: 'Each block must end after it starts.',
  mode: 'Tick Online, Face-to-face or both for each block.',
  overlap: 'The blocks overlap. Change the times so one ends before the next starts.',
};

function draftProblem(blocks: readonly DraftBlock[]): string | null {
  if (blocks.some((b) => b.end <= b.start)) return 'order';
  if (blocks.some((b) => !b.online && !b.faceToFace)) return 'mode';
  const sorted = [...blocks].sort((a, b) => a.start.localeCompare(b.start));
  return sorted.some((b, i) => i > 0 && b.start < sorted[i - 1]!.end) ? 'overlap' : null;
}

function TimeSelect({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const options = TIMES.includes(value) ? TIMES : [...TIMES, value].sort();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select className="input" id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((t) => (
          <option key={t} value={t}>
            {time12(t)}
          </option>
        ))}
      </select>
    </div>
  );
}

function DayDialog({
  therapistId,
  day,
  today,
  onClose,
  onSaved,
}: {
  therapistId: string;
  day: DayHours;
  today: string;
  onClose: () => void;
  onSaved: (hours: WeeklyHours, startingOn: string) => void;
}) {
  const name = WEEKDAYS[day.isoWeekday - 1]!;
  const source = day.next ? day.next.blocks : day.blocks;
  const [blocks, setBlocks] = useState<DraftBlock[]>(
    source.length > 0 ? source.map((b) => ({ ...b })) : [{ start: '09:00', end: '17:00', online: true, faceToFace: true }],
  );
  const [off, setOff] = useState(source.length === 0 && (day.blocks.length > 0 || day.next !== null));
  const nextDay = nextWeekday(today, day.isoWeekday);
  const [when, setWhen] = useState<'next' | 'other'>('next');
  const [other, setOther] = useState(nextDay);
  const [error, setError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const change = (i: number, patch: Partial<DraftBlock>) => setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, ...patch } : b)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDateError(null);
    const startingOn = when === 'next' ? nextDay : other;
    if (!isYmd(startingOn) || startingOn < today) {
      setDateError('Choose today or a later date.');
      return;
    }
    const problem = off ? null : draftProblem(blocks);
    if (problem) {
      setError(BLOCK_ERRORS[problem]!);
      return;
    }
    setBusy(true);
    try {
      const { data, error: err, response } = await api.PUT('/api/v1/staff/therapists/{therapistId}/weekly-hours/{isoWeekday}', {
        params: { path: { therapistId, isoWeekday: day.isoWeekday } },
        body: { blocks: off ? [] : blocks, startingOn },
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        onSaved(data, startingOn);
        return;
      }
      const first = problemOf(err)?.errors?.[0];
      if (first?.field === 'startingOn') setDateError('Choose today or a later date.');
      else setError(BLOCK_ERRORS[first?.code ?? ''] ?? (response.status === 409 ? BLOCK_ERRORS.overlap! : 'The hours weren’t saved. Check your signal or Wi-Fi, then try again. Nothing was changed.'));
    } catch {
      setError('The hours weren’t saved. Check your signal or Wi-Fi, then try again. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={`${name} hours`} onClose={onClose}>
      <form className="dlg-form" onSubmit={(e) => void submit(e)} noValidate>
        {!off
          ? blocks.map((b, i) => (
              <fieldset className="hblock" key={i}>
                <legend>{BLOCK_NAMES[i]}</legend>
                <div className="pair">
                  <TimeSelect id={`b${i}-from`} label="From" value={b.start} onChange={(v) => change(i, { start: v })} />
                  <TimeSelect id={`b${i}-to`} label="To" value={b.end} onChange={(v) => change(i, { end: v })} />
                </div>
                <div className="checks" role="group" aria-label={`${BLOCK_NAMES[i]}: sessions`}>
                  <label className="check">
                    <input type="checkbox" checked={b.online} onChange={(e) => change(i, { online: e.target.checked })} />
                    <Icon name="video" />
                    Online
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={b.faceToFace} onChange={(e) => change(i, { faceToFace: e.target.checked })} />
                    <Icon name="pin" />
                    Face-to-face
                  </label>
                </div>
                {blocks.length > 1 ? (
                  <button className="link-btn" type="button" onClick={() => setBlocks((bs) => bs.filter((_, j) => j !== i))}>
                    Remove this block
                    <span className="sr"> ({BLOCK_NAMES[i]})</span>
                  </button>
                ) : null}
              </fieldset>
            ))
          : null}
        {!off && blocks.length < BLOCK_NAMES.length ? (
          <button
            className="link-btn"
            type="button"
            onClick={() => {
              const last = blocks[blocks.length - 1]!;
              const start = last.end < '23:00' ? last.end : '23:00';
              const end = start < '22:00' ? `${String(Number(start.slice(0, 2)) + 2).padStart(2, '0')}:${start.slice(3)}` : '23:30';
              setBlocks((bs) => [...bs, { start, end, online: last.online, faceToFace: last.faceToFace }]);
            }}
          >
            <Icon name="plus" />
            Add another block
          </button>
        ) : null}
        <label className="check wide">
          <input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} />I don’t work on {name}s
        </label>
        {error ? (
          <p className="err" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </p>
        ) : null}

        <fieldset className="field">
          <legend>Starting</legend>
          <div className="radios">
            <div className="radio">
              <input type="radio" name="when" id="when-next" checked={when === 'next'} onChange={() => setWhen('next')} />
              <label htmlFor="when-next">{nextDay === today ? `Today, ${shortDay(nextDay)}` : `Next ${name}, ${shortDay(nextDay).slice(4)}`}</label>
            </div>
            <div className="radio">
              <input type="radio" name="when" id="when-other" checked={when === 'other'} onChange={() => setWhen('other')} />
              <label htmlFor="when-other">Another date</label>
            </div>
          </div>
        </fieldset>
        {when === 'other' ? (
          <div className="field">
            <label htmlFor="when-date">Date the new hours start</label>
            <input
              className="input"
              id="when-date"
              type="date"
              min={today}
              value={other}
              aria-invalid={dateError ? true : undefined}
              aria-describedby={dateError ? 'when-date-err' : undefined}
              onChange={(e) => setOther(e.target.value)}
            />
            <FieldError id="when-date-err" text={dateError} />
          </div>
        ) : null}
        <p className="hint">Sessions already booked stay as they are, even if they fall outside the new hours.</p>
        <div className="dlg-actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            Save {name} hours
          </button>
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// ---- screen 49: add time off ----

const KINDS: readonly TimeOffKind[] = ['leave', 'training', 'holiday', 'other'];

function TimeOffDialog({
  therapistId,
  today,
  onClose,
  onSaved,
}: {
  therapistId: string;
  today: string;
  onClose: () => void;
  onSaved: (item: TimeOffItem, conflicts: number) => void;
}) {
  const [from, setFrom] = useState(addDays(today, 1));
  const [until, setUntil] = useState(addDays(today, 1));
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('17:00');
  const [kind, setKind] = useState<TimeOffKind>('leave');
  const [conflicts, setConflicts] = useState<readonly BookedSession[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const valid = isYmd(from) && isYmd(until);
  const start = valid ? instant(from, allDay ? '00:00' : startTime) : '';
  const end = valid ? (allDay ? instant(addDays(until, 1), '00:00') : instant(until, endTime)) : '';
  const ordered = valid && start < end;

  // The sessions already booked in the chosen time, so the warning shows before saving (SKILL.md §6.13).
  useEffect(() => {
    if (!ordered) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void api
        .GET('/api/v1/staff/therapists/{therapistId}/time-off/conflicts', { params: { path: { therapistId }, query: { start, end } } })
        .then(({ data }) => live && setConflicts(data?.conflicts ?? []))
        .catch(() => live && setConflicts([]));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [therapistId, start, end, ordered]);
  const shown = ordered ? conflicts : [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDateError(null);
    if (!valid) {
      setDateError('Choose the first and the last day.');
      return;
    }
    if (!ordered) {
      setDateError(allDay ? 'The last day can’t be before the first day.' : 'The end must be after the start.');
      return;
    }
    setBusy(true);
    try {
      const { data, error: err, response } = await api.POST('/api/v1/staff/therapists/{therapistId}/time-off', {
        params: { path: { therapistId } },
        body: { start, end, kind },
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) {
        onSaved(data, data.conflicts.length);
        return;
      }
      const p = problemOf(err);
      if (p?.code === 'time_off_overlaps') setDateError('There is already time off in that time. Remove it first, or choose other days.');
      else if (p?.errors?.[0]?.code === 'in_the_past') setDateError('That time is already over. Choose today or a later day.');
      else if (p?.errors?.[0]) setDateError('Check the days and times.');
      else setError('The time off wasn’t saved. Check your signal or Wi-Fi, then try again. Nothing was changed.');
    } catch {
      setError('The time off wasn’t saved. Check your signal or Wi-Fi, then try again. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Add time off" onClose={onClose}>
      <form className="dlg-form" onSubmit={(e) => void submit(e)} noValidate>
        <div className="pair dates">
          <div className="field">
            <label htmlFor="off-from">From</label>
            <input
              className="input"
              id="off-from"
              type="date"
              min={today}
              value={from}
              aria-invalid={dateError ? true : undefined}
              aria-describedby={dateError ? 'off-err' : undefined}
              onChange={(e) => {
                setFrom(e.target.value);
                if (isYmd(e.target.value) && (!isYmd(until) || until < e.target.value)) setUntil(e.target.value);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="off-until">Until</label>
            <input
              className="input"
              id="off-until"
              type="date"
              min={isYmd(from) ? from : today}
              value={until}
              aria-invalid={dateError ? true : undefined}
              aria-describedby={dateError ? 'off-err' : undefined}
              onChange={(e) => setUntil(e.target.value)}
            />
          </div>
        </div>
        <label className="check wide">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          <span>
            All day
            <small>Untick to pick start and end times.</small>
          </span>
        </label>
        {!allDay ? (
          <div className="pair">
            <TimeSelect id="off-start" label="Starts at" value={startTime} onChange={setStartTime} />
            <TimeSelect id="off-end" label="Ends at" value={endTime} onChange={setEndTime} />
          </div>
        ) : null}
        <FieldError id="off-err" text={dateError} />

        <fieldset className="field">
          <legend>What kind of time off?</legend>
          <div className="radios kinds">
            {KINDS.map((k) => (
              <div className="radio" key={k}>
                <input type="radio" name="kind" id={`kind-${k}`} checked={kind === k} onChange={() => setKind(k)} />
                <label htmlFor={`kind-${k}`}>{KIND_LABEL[k]}</label>
              </div>
            ))}
          </div>
          <p className="hint">No reason is needed. Families see only that the time isn’t free.</p>
        </fieldset>

        <div aria-live="polite">
          {shown.length > 0 ? (
            <div className="warn-box">
              <Icon name="alert" />
              <div>
                <b>
                  {shown.length} {shown.length === 1 ? 'session is' : 'sessions are'} already booked in that time
                </b>
                <p>You can still save. Time off doesn’t move or cancel them.</p>
                <ul className="conf-list">
                  {shown.map((c) => (
                    <li key={c.appointmentId}>
                      <a className="link-btn" href={`/staff/calendar?view=day&date=${dateOf(c.start)}${therapistId === 'me' ? '' : `&therapist=${therapistId}`}`}>
                        {shortDay(dateOf(c.start))}, {timeRange(clockOf(c.start), clockOf(c.end))}
                      </a>
                      <span>
                        {c.clients.length > 0 ? c.clients.join(' + ') : 'No one booked'}, {c.service}, {c.mode === 'online' ? 'online' : 'face-to-face'}
                      </span>
                    </li>
                  ))}
                </ul>
                <p>Moving or cancelling a session from here comes in a later update.</p>
              </div>
            </div>
          ) : null}
        </div>
        {error ? (
          <p className="err" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </p>
        ) : null}
        <div className="dlg-actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            Add time off
          </button>
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
