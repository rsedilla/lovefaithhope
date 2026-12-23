'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import {
  type Answer,
  type BookingRequest,
  LIST,
  answerOf,
  bookedText,
  calendarDay,
  cantConfirm,
  decliningDoes,
  endedBody,
  endedRowNote,
  groups,
  leavesList,
  moveNote,
  passedNote,
  rowDay,
  rowWhen,
  serviceLine,
  settles,
  shortOf,
  whenFull,
  whenSpoken,
} from '@/lib/booking-requests';
import { manilaToday } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon, type IconName } from '../Icon';
import { AppShell, ShellLoading, isOffice } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { leaveIfSignedOut, useQuery } from './ScheduleParts';

// The clinic's "Booking requests" (design/staff-dashboard/booking-requests/spec.md, Option B; ADR 0056; SKILL.md
// §5.35): the bookings that wait for the clinic's answer and need no payment. The list confirms in one tap; "Can't
// confirm" is a page of its own with Decline, Move and Keep it waiting. Office accounts only (§4.23). The API and the
// database decide everything: each answer names the version the page showed, and the page shows what the API said,
// never an email it wasn't told about (§8.2, §8.25). A booking whose contact's link to the client has ended can't be
// confirmed (§5.18): its row has no Confirm, and the page says to decline it (BQ-75 to BQ-77). Result boxes live in memory only; only the booking's ID is ever in an
// address (§2.4), and nothing is stored on the device (§9.9).

const TITLE = 'Booking requests, staff | Love Faith Hope';
const CANT_TITLE = 'Can’t confirm a booking, staff | Love Faith Hope';

const Words = () => <Flag kind="clinic" note="wording" />;

/** A declined booking, shown once at the top of the list (BQ-62, BQ-63). In memory only. */
let declined: { child: string; parent: string; emailQueued: boolean } | null = null;

type Tone = 'ok' | 'info' | 'warn' | 'alert';

/**
 * A result box that takes focus when it appears and is announced: `status` for good news, `alert` for the rest
 * (spec §6). `again` changes when the same box should take focus once more.
 */
function Box({ tone, icon, title, again, children }: { tone: Tone; icon: IconName; title: string; again?: number; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [title, again]);
  const cls = tone === 'ok' ? 'alert-box ok' : tone === 'alert' ? 'alert-box' : tone === 'warn' ? 'warn-box' : 'info-box';
  return (
    <div className={`${cls} bq-box`} role={tone === 'ok' ? 'status' : 'alert'} tabIndex={-1} ref={ref}>
      <Icon name={icon} />
      <div>
        <b>{title}</b>
        {children}
      </div>
    </div>
  );
}

/** BQ-23: the built "You can't do this" card. */
function NotForThisAccount() {
  return (
    <section className="card panel empty-card" aria-labelledby="bq-no-h">
      <h1 id="bq-no-h" className="cl-small-h" tabIndex={-1}>
        You can’t do this
      </h1>
      <p>
        Booking requests are answered by the clinic office: the coordinator or the clinic admin. <Words />
      </p>
      <p>
        <a className="btn btn-tonal" href="/staff/calendar">
          Back to my calendar
        </a>
      </p>
    </section>
  );
}

/** BQ-18, BQ-19. */
function PaymentNote() {
  return (
    <div className="info-box bq-note">
      <Icon name="info" />
      <div>
        <p>
          Bookings that need payment aren’t listed here. They are confirmed when you approve the payment proof. <Words />
        </p>
        <p>
          <a className="link-btn" href="/staff/payments">
            Open Payment proofs
          </a>
        </p>
      </div>
    </div>
  );
}

function CardSkeleton({ label, cards = 2 }: { label: string; cards?: number }) {
  return (
    <div role="status">
      <span className="sr">{label}</span>
      {Array.from({ length: cards }, (_, i) => (
        <div className="card bq-skel" aria-hidden="true" key={i}>
          <span className="skel" />
          <span className="skel" />
          <span className="skel" />
        </div>
      ))}
    </div>
  );
}

/** What the page shows for one booking after an answer. `n` grows with each answer, so a repeated box is focused again. */
interface Mark {
  readonly kind: 'busy' | Answer;
  readonly emailQueued?: boolean;
  readonly n: number;
}

type Loaded = readonly BookingRequest[] | 'loading' | 'error' | 'forbidden';

interface Reply {
  readonly status: number;
  readonly code: string | undefined;
  readonly emailQueued: boolean;
}

async function sendAnswer(what: 'confirm' | 'decline', r: Pick<BookingRequest, 'appointmentId' | 'version'>, key: string): Promise<Reply> {
  try {
    const init = { params: { path: { appointmentId: r.appointmentId }, header: { 'Idempotency-Key': key } }, body: { version: r.version } };
    const { data, error, response } =
      what === 'confirm'
        ? await api.POST('/api/v1/staff/booking-requests/{appointmentId}/confirm', init)
        : await api.POST('/api/v1/staff/booking-requests/{appointmentId}/decline', init);
    return { status: response.status, code: problemOf(error)?.code, emailQueued: data?.emailQueued === true };
  } catch {
    return { status: 0, code: undefined, emailQueued: false };
  }
}

/** The booking as it is now, or null when it no longer waits here. */
async function readAgain(appointmentId: string): Promise<BookingRequest | null | 'error'> {
  try {
    const { data, response } = await api.GET('/api/v1/staff/booking-requests/{appointmentId}', { params: { path: { appointmentId } } });
    if (leaveIfSignedOut(response.status)) return 'error';
    // An ID that isn't one (400) looks the same as a booking that isn't there (§4.4).
    return data ?? (response.status === 404 || response.status === 400 ? null : 'error');
  } catch {
    return 'error';
  }
}

// ---- the list ----

export function StaffBookingRequests() {
  const session = usePrivatePage('staff');
  const [rows, setRows] = useState<Loaded>('loading');
  // Rows replaced by a result box (BQ-31, BQ-32, BQ-35, BQ-36): kept until the page is left or loaded again by hand.
  const [kept, setKept] = useState<readonly BookingRequest[]>([]);
  const [marks, setMarks] = useState<Readonly<Record<string, Mark>>>({});
  const [over, setOver] = useState(0);
  const [banner] = useState(() => {
    const d = declined;
    declined = null;
    return d;
  });
  const [tick, setTick] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const keys = useRef(new Map<string, string>());
  const answers = useRef(0);
  const office = session ? isOffice(session) : false;

  useEffect(() => {
    document.title = TITLE;
  }, []);

  // The list loads again when the window gets focus back, as Payment proofs does (spec §2.1).
  useEffect(() => {
    const onFocus = () => setTick((t) => t + 1);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    if (!office) return;
    let on = true;
    void api
      .GET('/api/v1/staff/booking-requests')
      .then(({ data, response }) => {
        if (!on || leaveIfSignedOut(response.status)) return;
        setRows(data ? data.requests : response.status === 403 ? 'forbidden' : (was) => (typeof was === 'object' ? was : 'error'));
      })
      .catch(() => on && setRows((was) => (typeof was === 'object' ? was : 'error')));
    return () => {
      on = false;
    };
  }, [office, tick]);

  const ready = typeof rows === 'object';
  const signedIn = session !== null;
  useEffect(() => {
    // Once, when the page opens; after a decline the box at the top takes focus instead (BQ-62).
    if (signedIn && !banner) title.current?.focus();
  }, [signedIn, banner]);

  const mark = useCallback((id: string, m: Omit<Mark, 'n'> | null) => {
    answers.current += 1;
    const n = answers.current;
    setMarks((was) => {
      const next = { ...was };
      if (m) next[id] = { ...m, n };
      else delete next[id];
      return next;
    });
  }, []);

  async function confirm(r: BookingRequest) {
    if (marks[r.appointmentId]?.kind === 'busy') return;
    const slot = `${r.appointmentId}|${r.version}`;
    const key = keys.current.get(slot) ?? crypto.randomUUID();
    keys.current.set(slot, key);
    mark(r.appointmentId, { kind: 'busy' });
    const reply = await sendAnswer('confirm', r, key);
    if (leaveIfSignedOut(reply.status)) return;
    const a = answerOf(reply.status, reply.code);
    if (settles(a)) keys.current.delete(slot);
    if (leavesList(a)) setKept((was) => (was.some((k) => k.appointmentId === r.appointmentId) ? was : [...was, r]));
    if (a === 'moved') {
      // BQ-34: read the booking as it now is, so the row shows the new time and Confirm names the new version.
      const now = await readAgain(r.appointmentId);
      if (now && now !== 'error') {
        setRows((was) => (typeof was === 'object' ? was.map((x) => (x.appointmentId === r.appointmentId ? now : x)) : was));
        mark(r.appointmentId, { kind: 'moved' });
      } else {
        mark(r.appointmentId, { kind: 'refused' });
      }
      return;
    }
    if (a === 'over') {
      // BQ-38: the box sits above the list, which loads again; the booking then shows under "Time has passed".
      mark(r.appointmentId, null);
      setOver((n) => n + 1);
      setTick((t) => t + 1);
      return;
    }
    mark(r.appointmentId, { kind: a, emailQueued: reply.emailQueued });
  }

  if (!session) return <ShellLoading />;
  if (!office || rows === 'forbidden') {
    return (
      <AppShell kind="staff" active="" session={session}>
        <NotForThisAccount />
      </AppShell>
    );
  }

  const today = manilaToday();
  const live = ready ? rows : [];
  const shown = [...live, ...kept.filter((k) => !live.some((r) => r.appointmentId === k.appointmentId))].sort(
    (a, b) => a.start.localeCompare(b.start) || a.appointmentId.localeCompare(b.appointmentId),
  );
  const answered = (r: BookingRequest) => {
    const k = marks[r.appointmentId]?.kind;
    return k !== undefined && k !== 'busy' && leavesList(k);
  };
  // The menu count drops by one with each row that became a box (spec §3 rules).
  const count = ready ? shown.filter((r) => !answered(r)).length : undefined;
  const { waiting, passed } = groups(shown);

  return (
    <AppShell kind="staff" active="breq" session={session} counts={count === undefined ? undefined : { breq: count }}>
      <div className="bq">
        <div className="phead">
          <div>
            <h1 tabIndex={-1} ref={title}>
              Booking requests
            </h1>
            <p>
              Bookings that wait for your answer. Soonest session first. <Words />
            </p>
          </div>
        </div>
        {banner ? (
          <Box tone="ok" icon="check" title={`${banner.child}’s booking is declined`}>
            <p>
              {banner.emailQueued
                ? `The time is free again. An email is on its way to ${banner.parent}. It doesn’t say why.`
                : 'The time is free again. No email goes out for this one. Please tell the family yourself.'}{' '}
              <Words />
            </p>
          </Box>
        ) : null}
        {over > 0 ? (
          <Box tone="info" icon="info" title="This session’s time has passed" again={over}>
            <p>
              Nothing was confirmed. Record it or cancel it below. <Words />
            </p>
          </Box>
        ) : null}
        {rows === 'loading' ? <CardSkeleton label="Loading the bookings." /> : null}
        {rows === 'error' ? (
          <Box tone="alert" icon="alert" title="The list didn’t load" again={tick}>
            <p>
              Nothing was changed. Check the connection, then try again. <Words />
            </p>
            <p>
              <button className="btn btn-primary btn-sm" type="button" onClick={() => (setRows('loading'), setTick((t) => t + 1))}>
                Try again
              </button>
            </p>
          </Box>
        ) : null}
        {ready && shown.length === 0 ? (
          <div className="info-box bq-empty">
            <Icon name="check" />
            <div>
              <b>No bookings waiting</b>
              <p>
                When a family books in the portal, the booking shows here until you answer. <Words />
              </p>
              <p>
                <a className="link-btn" href="/staff/calendar">
                  Back to my calendar
                </a>
              </p>
            </div>
          </div>
        ) : null}
        {waiting.length > 0 ? (
          <ul className="bq-rows">
            {waiting.map((r) => (
              <Row key={r.appointmentId} r={r} today={today} mark={marks[r.appointmentId]} onConfirm={() => void confirm(r)} />
            ))}
          </ul>
        ) : null}
        {passed.length > 0 ? (
          <section aria-labelledby="bq-passed-h" className="bq-passed">
            <h2 id="bq-passed-h">Time has passed</h2>
            <p>
              {passedNote(passed.length)} <Words />
            </p>
            <ul className="bq-rows">
              {passed.map((r) => (
                <PassedRow key={r.appointmentId} r={r} today={today} />
              ))}
            </ul>
          </section>
        ) : null}
        {ready ? <PaymentNote /> : null}
      </div>
    </AppShell>
  );
}

function RowFacts({ r, today }: { r: BookingRequest; today: string }) {
  return (
    <>
      <div className="bq-when">
        <b>{rowWhen(r, today)}</b>
        <span>{rowDay(r, today)}</span>
      </div>
      <div className="bq-who">
        <b>{shortOf(r.child)}</b>
        <span>Parent: {shortOf(r.parent)}</span>
      </div>
      <div className="bq-what">
        <span className="bq-svc">
          <Icon name={r.mode === 'online' ? 'video' : 'pin'} />
          {serviceLine(r)}
        </span>
        <span>{bookedText(r, today)}</span>
      </div>
    </>
  );
}

function Row({ r, today, mark, onConfirm }: { r: BookingRequest; today: string; mark: Mark | undefined; onConfirm: () => void }) {
  const child = r.child.firstName;
  const parent = r.parent.firstName;
  const kind = mark?.kind;
  const busy = kind === 'busy';
  // BQ-75, BQ-76: the list said the link has ended, or a Confirm was just refused for it. No Confirm either way.
  const ended = !r.contactLinked || kind === 'ended';

  // The row is replaced by a box (BQ-31, BQ-32, BQ-35, BQ-36): focus goes to the box, never to a control that is gone.
  if (kind === 'ok') {
    return (
      <li>
        <Box tone="ok" icon="check" title={`${child}’s booking is confirmed`}>
          <p>
            {mark?.emailQueued ? `An email with the session details is on its way to ${parent}.` : 'No email goes out for this one. Please tell the family yourself.'}{' '}
            <Words />
          </p>
          <p>
            <a className="link-btn" href={calendarDay(r.start)}>
              Open that day in my calendar
            </a>
          </p>
        </Box>
      </li>
    );
  }
  if (kind === 'cancelled') {
    return (
      <li>
        <Box tone="info" icon="info" title={`${child}’s booking was cancelled`}>
          <p>
            It was cancelled before you answered, so there is nothing to confirm. Nothing was changed just now. <Words />
          </p>
        </Box>
      </li>
    );
  }
  if (kind === 'already') {
    return (
      <li>
        <Box tone="ok" icon="check" title={`${child}’s booking is already confirmed`}>
          <p>
            Nothing was changed just now. <Words />
          </p>
          <p>
            <a className="link-btn" href={calendarDay(r.start)}>
              Open that day in my calendar
            </a>
          </p>
        </Box>
      </li>
    );
  }

  return (
    <li>
      {kind === 'unsure' ? (
        <Box tone="alert" icon="wifioff" title={`We couldn’t tell if ${child}’s booking was confirmed`} again={mark?.n}>
          <p>
            Check the connection, then try again. It won’t be confirmed twice, and {parent} won’t get two emails. <Words />
          </p>
        </Box>
      ) : null}
      {kind === 'moved' ? (
        <Box tone="info" icon="info" title={`${parent} moved this booking`} again={mark?.n}>
          <p>
            It is now {whenFull(r)}. Nothing was confirmed. Check the new time, then confirm. <Words />
          </p>
        </Box>
      ) : null}
      {kind === 'payment' ? (
        <Box tone="info" icon="info" title="This booking needs payment first" again={mark?.n}>
          <p>
            It is confirmed when you approve the payment proof. Nothing was changed. <Words />
          </p>
          <p>
            <a className="link-btn" href="/staff/payments">
              Open Payment proofs
            </a>
          </p>
        </Box>
      ) : null}
      {kind === 'working' ? (
        <Box tone="warn" icon="clock" title="Still working on it" again={mark?.n}>
          <p>
            Wait a moment, then press Confirm again. It won’t be confirmed twice. <Words />
          </p>
        </Box>
      ) : null}
      {kind === 'ended' ? (
        <Box tone="info" icon="info" title="This booking can’t be confirmed" again={mark?.n}>
          <p>
            {endedBody(r)} <Words />
          </p>
        </Box>
      ) : null}
      {kind === 'refused' || kind === 'gone' ? (
        <Box tone="alert" icon="alert" title="We couldn’t confirm this booking" again={mark?.n}>
          <p>
            Nothing was changed. Try again, or open it in your calendar. <Words />
          </p>
          <p>
            <a className="link-btn" href={calendarDay(r.start)}>
              Open that day in my calendar
            </a>
          </p>
        </Box>
      ) : null}
      <div className="card bq-row" data-booking={r.appointmentId}>
        <RowFacts r={r} today={today} />
        <div className="bq-acts">
          {ended ? (
            <p className="bq-ended">
              <Icon name="info" />
              <span>
                {endedRowNote(r)} <Words />
              </span>
            </p>
          ) : (
            <button
              className="btn btn-primary btn-sm"
              type="button"
              aria-label={busy ? undefined : `${kind === 'unsure' ? 'Try confirming again' : 'Confirm'} ${child}’s booking, ${whenSpoken(r, today)}`}
              aria-disabled={busy || undefined}
              onClick={onConfirm}
            >
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              {busy ? 'Confirming…' : kind === 'unsure' ? 'Try confirming again' : 'Confirm'}
            </button>
          )}
          <a className="link-btn" href={cantConfirm(r.appointmentId)} aria-label={`Can’t confirm ${child}’s booking`}>
            Can’t confirm
          </a>
          <span className="sr" role="status">
            {busy ? 'Confirming.' : ''}
          </span>
        </div>
      </div>
    </li>
  );
}

function PassedRow({ r, today }: { r: BookingRequest; today: string }) {
  const child = r.child.firstName;
  return (
    <li>
      <div className="card bq-row" data-booking={r.appointmentId}>
        <RowFacts r={r} today={today} />
        <div className="bq-acts">
          <a className="btn btn-ghost btn-sm" href={`/staff/history?client=${r.clientId}`} aria-label={`Record ${child}’s session in Session history`}>
            Record it
          </a>
          <a className="link-btn" href={`/staff/cancel?id=${r.appointmentId}`} aria-label={`Cancel ${child}’s session`}>
            Cancel it
          </a>
        </div>
      </div>
    </li>
  );
}

// ---- the "Can't confirm" page ----

type One = BookingRequest | 'loading' | 'missing' | 'error';
type Closed = 'already' | 'cancelled' | 'over';

export function StaffCantConfirm() {
  const session = usePrivatePage('staff');
  const router = useRouter();
  const query = useQuery();
  const id = query?.get('id') ?? null;
  const [got, setGot] = useState<{ key: string; data: One } | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<{ kind: 'unsure' | 'moved' | 'refused'; n: number } | null>(null);
  const [closed, setClosed] = useState<{ why: Closed; start: string } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const keys = useRef(new Map<string, string>());
  const answers = useRef(0);
  const office = session ? isOffice(session) : false;
  const key = `${id}|${tick}`;

  useEffect(() => {
    document.title = CANT_TITLE;
  }, []);

  useEffect(() => {
    if (!office || !id) return;
    let on = true;
    void readAgain(id).then((data) => on && setGot({ key, data: data === null ? 'missing' : data }));
    return () => {
      on = false;
    };
  }, [office, id, key]);

  const data: One = query === null ? 'loading' : !id ? 'missing' : got?.key === key ? got.data : (got?.data ?? 'loading');
  const loaded = typeof data === 'object';
  const signedIn = session !== null;
  useEffect(() => {
    // When the page opens, and again when the booking's name arrives in the heading.
    title.current?.focus();
  }, [loaded, signedIn]);

  async function decline(r: BookingRequest) {
    if (busy) return;
    const slot = `${r.appointmentId}|${r.version}`;
    const k = keys.current.get(slot) ?? crypto.randomUUID();
    keys.current.set(slot, k);
    setBusy(true);
    setTrouble(null);
    const reply = await sendAnswer('decline', r, k);
    if (leaveIfSignedOut(reply.status)) return;
    const a = answerOf(reply.status, reply.code);
    if (settles(a)) keys.current.delete(slot);
    answers.current += 1;
    const n = answers.current;
    if (a === 'ok') {
      // BQ-62, BQ-63: back on the list, with the box at the top. The message travels in memory only.
      declined = { child: r.child.firstName, parent: r.parent.firstName, emailQueued: reply.emailQueued };
      router.push(LIST);
      return;
    }
    setBusy(false);
    if (a === 'already' || a === 'cancelled' || a === 'over') {
      setClosed({ why: a, start: r.start });
    } else if (a === 'moved') {
      // BQ-65: read it again so the page shows the new time and the next answer names the new version.
      const now = await readAgain(r.appointmentId);
      if (now && now !== 'error') {
        setGot({ key, data: now });
        setTrouble({ kind: 'moved', n });
      } else {
        setGot({ key, data: now === null ? 'missing' : 'error' });
      }
    } else if (a === 'gone') {
      setGot({ key, data: 'missing' });
    } else {
      // "Still running" has no text of its own on this page: it is the same "try again, never twice" as BQ-64.
      setTrouble({ kind: a === 'unsure' || a === 'working' ? 'unsure' : 'refused', n });
    }
  }

  if (!session || query === null) return <ShellLoading />;
  if (!office) {
    return (
      <AppShell kind="staff" active="" session={session}>
        <NotForThisAccount />
      </AppShell>
    );
  }

  const back = (
    <a className="link-btn bk-back" href={LIST}>
      <Icon name="chevl" />
      All booking requests
    </a>
  );
  const toList = (
    <a className="btn btn-primary" href={LIST}>
      All booking requests
    </a>
  );

  if (data === 'missing') {
    // BQ-68: the same page for a booking that doesn't exist and one that doesn't wait here (§4.4).
    return (
      <AppShell kind="staff" active="breq" session={session}>
        <div className="bq bq-narrow">
          {back}
          <section className="card panel empty-card" aria-labelledby="bq-missing-h">
            <h1 id="bq-missing-h" className="cl-small-h" tabIndex={-1} ref={title}>
              We couldn’t find that booking
            </h1>
            <p>
              Open it from the list and try again. <Words />
            </p>
            <p>{toList}</p>
          </section>
        </div>
      </AppShell>
    );
  }

  const r = loaded ? data : null;
  const child = r?.child.firstName;
  const parent = r?.parent.firstName;
  const move = r ? moveNote(r) : null;

  return (
    <AppShell kind="staff" active="breq" session={session}>
      <div className="bq bq-narrow">
        {back}
        <div className="phead">
          <div>
            <h1 tabIndex={-1} ref={title}>
              {closed ? 'Can’t confirm this booking?' : child ? `Can’t confirm ${child}’s booking?` : 'Can’t confirm this booking?'}
            </h1>
            {r && !closed ? (
              <p>
                {serviceLine(r)}. {whenFull(r)}. Parent: {shortOf(r.parent)}
              </p>
            ) : null}
          </div>
        </div>
        {data === 'loading' ? <CardSkeleton label="Loading the booking." cards={1} /> : null}
        {data === 'error' ? (
          <Box tone="alert" icon="alert" title="This page didn’t load" again={tick}>
            <p>
              Nothing was changed. Check the connection, then try again. <Words />
            </p>
            <p>
              <button className="btn btn-primary btn-sm" type="button" onClick={() => (setGot(null), setTick((t) => t + 1))}>
                Try again
              </button>
            </p>
          </Box>
        ) : null}
        {closed?.why === 'already' ? (
          <Box tone="info" icon="info" title="This booking is already confirmed">
            <p>
              It was confirmed a moment ago, maybe in another tab. Nothing was changed just now. To cancel a confirmed session, open it in your calendar.{' '}
              <Words />
            </p>
            <p className="bq-page-acts">
              {toList}
              <a className="link-btn" href={calendarDay(closed.start)}>
                Open that day in my calendar
              </a>
            </p>
          </Box>
        ) : null}
        {closed?.why === 'cancelled' ? (
          <Box tone="info" icon="info" title="This booking was already cancelled">
            <p>
              There is nothing left to answer. Nothing was changed just now. <Words />
            </p>
            <p className="bq-page-acts">{toList}</p>
          </Box>
        ) : null}
        {closed?.why === 'over' || (r && !closed && r.sessionEnded) ? (
          <Box tone="info" icon="info" title="This session’s time has passed">
            <p>
              Nothing was declined. Record it or cancel it from the list. <Words />
            </p>
            <p className="bq-page-acts">{toList}</p>
          </Box>
        ) : null}
        {r && !closed && !r.sessionEnded ? (
          <>
            {trouble?.kind === 'unsure' ? (
              <Box tone="alert" icon="wifioff" title={`We couldn’t tell if ${child}’s booking was declined`} again={trouble.n}>
                <p>
                  Check the connection, then try again. It won’t be declined twice, and {parent} won’t get two emails. <Words />
                </p>
              </Box>
            ) : null}
            {trouble?.kind === 'moved' ? (
              <Box tone="info" icon="info" title={`${parent} moved this booking`} again={trouble.n}>
                <p>
                  It is now {whenFull(r)}. Nothing was declined. Check the new time before you answer. <Words />
                </p>
              </Box>
            ) : null}
            {trouble?.kind === 'refused' ? (
              <Box tone="alert" icon="alert" title="We couldn’t decline this booking" again={trouble.n}>
                <p>
                  Nothing was changed. Try again, or open it in your calendar. <Words />
                </p>
                <p>
                  <a className="link-btn" href={calendarDay(r.start)}>
                    Open that day in my calendar
                  </a>
                </p>
              </Box>
            ) : null}
            {!r.contactLinked ? (
              // BQ-77: said before she answers; the heading keeps the focus the page gave it.
              <div className="info-box bq-note" data-ended>
                <Icon name="info" />
                <div>
                  <b>This booking can’t be confirmed</b>
                  <p>
                    {endedBody(r)} <Words />
                  </p>
                </div>
              </div>
            ) : null}
            <section className="card panel" aria-labelledby="bq-what-h">
              <h2 id="bq-what-h">What declining does</h2>
              <ol className="bq-steps">
                {decliningDoes(r).map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p>
                <Words />
              </p>
            </section>
            {move ? (
              <div className="info-box bq-note">
                <Icon name="cal" />
                <div>
                  <b>Would another time work?</b>
                  <p>
                    {move} <Words />
                  </p>
                </div>
              </div>
            ) : null}
            <div className="bq-page-acts">
              <button className="btn btn-primary" type="button" aria-disabled={busy || undefined} onClick={() => void decline(r)}>
                {busy ? <span className="spinner" aria-hidden="true" /> : null}
                {busy ? 'Declining…' : trouble?.kind === 'unsure' ? 'Try declining again' : 'Decline this booking'}
              </button>
              {move ? (
                <a className="btn btn-ghost" href={`/staff/move?id=${r.appointmentId}`}>
                  Move to another time
                </a>
              ) : null}
              <a className="link-btn" href={LIST}>
                Keep it waiting
              </a>
              <span className="sr" role="status">
                {busy ? 'Declining.' : ''}
              </span>
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
