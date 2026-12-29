'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { type SessionInfo, problemOf } from '@/lib/auth';
import {
  type CorrectableRelationship,
  END_REASONS,
  type EndReason,
  type LinkAnswer,
  type LinkPage,
  changedByParent,
  dayOf,
  endReasonLabel,
  firstWord,
  identityLine,
  lastLinkLine,
  linkAnswer,
  linkedLine,
  relationshipName,
  summaryTitle,
} from '@/lib/account-details';
import { modeWord, possessive } from '@/lib/booking';
import { RELATIONSHIPS, relationshipWord } from '@/lib/children';
import { whenYear } from '@/lib/clients';
import { everydayPhone } from '@/lib/families';
import { attemptKeys } from '@/lib/parent-booking';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { AppShell, ShellLoading, isOffice } from '../account/AppShell';
import { usePrivatePage } from '../account/PrivateGuard';
import { SendButton } from '../portal/ChildForm';
import { BackLink, useOnline, useTitle } from '../portal/parts';
import { Banner } from './Booking';
import { OfflineBox } from './RecordSession';
import { LoadError, Skeleton, leaveIfSignedOut, useQuery } from './ScheduleParts';

// A contact link's own page, the relationship fix and the end (design/account-details-and-links/mockup.html b_s_*; ADR
// 0055 Decisions 1, 6-9, 11, 12, 14; SKILL.md §3.24, §8.25). Office only (§4.23): a therapist gets "You can't do this"
// and the API answers 403 to anyone else. The link's ID is in the query string only (§2.4); the tab titles name nobody.
// Not for the live site until §16.90 is answered (the flag on each page).

const CLIENT = '/staff/clients/client';
const LINK = '/staff/clients/link';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const SAVING = { label: 'Saving…', spoken: 'Saving.' };
const ENDING = { label: 'Ending the link…', spoken: 'Ending the link.' };

const Words = ({ note = 'wording' }: { note?: string }) => <Flag kind="clinic" note={note} />;
const NotLive = () => <Flag kind="open" note="§16.90" />;

/** The message on the link page after a fix, in memory between two pages of the app only. Shown once. */
let saved: { linkId: string; was: string } | null = null;

type Load = { state: 'loading' } | { state: 'missing' } | { state: 'error' } | { state: 'ready'; data: LinkPage };

function useLink(id: string | null): { load: Load; retry: () => void } {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void api
      .GET('/api/v1/staff/links/{linkId}', { params: { path: { linkId: id } } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setLoad(data ? { state: 'ready', data } : response.status === 404 || response.status === 400 ? { state: 'missing' } : { state: 'error' });
      })
      .catch(() => live && setLoad({ state: 'error' }));
    return () => {
      live = false;
    };
  }, [id, tries]);
  return {
    load,
    retry: () => {
      setLoad({ state: 'loading' });
      setTries((n) => n + 1);
    },
  };
}

/** Every page here: the shell, the office check, the link from the address. */
function LinkShell({ title, children }: { title: string; children: (session: SessionInfo, id: string | null) => ReactNode }) {
  const session = usePrivatePage('staff');
  useTitle(title);
  const query = useQuery();
  if (!session || query === null) return <ShellLoading />;
  return (
    <AppShell kind="staff" active="clients" session={session}>
      {isOffice(session) ? children(session, query.get('id')) : <NotAllowed />}
    </AppShell>
  );
}

/** Mockup b_s_no: a therapist. The API would answer 403 anyway; nothing is asked of it. */
export function NotAllowed() {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <>
      <div className="phead">
        <h1 tabIndex={-1} ref={ref}>
          You can’t do this
        </h1>
      </div>
      <div className="cl-stack ad-narrow">
        <div className="info-box">
          <Icon name="info" />
          <div>
            <b>Contact links are handled by the clinic office</b>
            <p>
              The coordinator or the clinic admin can do it. <Words />
            </p>
            <p>
              <a className="btn btn-tonal btn-sm" href="/staff/calendar">
                Back to my calendar
              </a>
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

function Heading({ text, lead, focus = true }: { text: string; lead?: ReactNode; focus?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  return (
    <div className="phead">
      <div>
        <h1 tabIndex={-1} ref={ref}>
          {text}
        </h1>
        {lead ? <p>{lead}</p> : null}
      </div>
    </div>
  );
}

function Missing() {
  return (
    <>
      <BackLink href="/staff/clients">All clients</BackLink>
      <Heading text="We couldn’t find that link" />
      <div className="cl-stack ad-narrow">
        <div className="info-box">
          <Icon name="info" />
          <div>
            <p>It may have changed. Open the client’s page for the latest.</p>
            <p>
              <a className="btn btn-tonal btn-sm" href="/staff/clients">
                All clients
              </a>
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

function Loading({ back, title }: { back?: ReactNode; title: string }) {
  return (
    <>
      {back}
      <Heading text={title} focus={false} />
      <div className="card cl-card ad-narrow">
        <Skeleton label="Loading the link." />
      </div>
    </>
  );
}

const nameOf = (p: LinkPage): string => `${p.clientFirstName} ${p.clientInitial}.`;
const clientHref = (p: LinkPage): string => `${CLIENT}?id=${p.clientId}`;

/** "Show {name}'s number": a logged read (§10.5), as on the client's page. */
function PhoneRow({ p }: { p: LinkPage }) {
  const [phone, setPhone] = useState<string | null | 'busy' | 'error' | undefined>(undefined);
  const first = firstWord(p.contactName);
  async function show() {
    if (phone === 'busy') return;
    setPhone('busy');
    try {
      const { data, response } = await api.GET('/api/v1/staff/guardians/{guardianId}/contact', { params: { path: { guardianId: p.guardianId } } });
      if (leaveIfSignedOut(response.status)) return;
      setPhone(data ? (data.phone ?? null) : 'error');
    } catch {
      setPhone('error');
    }
  }
  return (
    <>
      {typeof phone === 'string' && phone !== 'busy' && phone !== 'error' ? <b>{everydayPhone(phone)}</b> : null}
      {phone === null ? <span>No number on file.</span> : null}
      {phone === undefined || phone === 'busy' || phone === 'error' ? (
        <button className="link-btn" type="button" aria-disabled={phone === 'busy' || undefined} onClick={() => void show()}>
          <Icon name="phone" />
          <span>Show {possessive(first)} number</span>
        </button>
      ) : null}
      {phone === 'error' ? (
        <p className="err" role="alert">
          <Icon name="alert" />
          <span>The number didn’t load. Try again.</span>
        </p>
      ) : null}
      {p.phoneChangedAt ? (
        <span className="chip-status chip-a ad-chip">
          <Icon name="clock" />
          {changedByParent(p.phoneChangedAt)}
        </span>
      ) : null}
    </>
  );
}

/** K3 (§16.90): a phone the parent changed is not relied on until the clinic checks it another way. */
function PhoneChangedBox({ p }: { p: LinkPage }) {
  if (!p.phoneChangedAt) return null;
  const first = firstWord(p.contactName);
  return (
    <div className="warn-box">
      <Icon name="clock" />
      <div>
        <b>{changedByParent(p.phoneChangedAt)}</b>
        <p>
          Before you use it to check who {first} is, use another way you already trust. <Words note="K3" /> <Flag kind="open" note="§16.84, §16.90" />
        </p>
      </div>
    </div>
  );
}

// ---- the link page (b_s_link) ----

export function StaffLinkPage() {
  return <LinkShell title="Contact link, staff">{(_s, id) => (id ? <OneLink id={id} /> : <Missing />)}</LinkShell>;
}

function OneLink({ id }: { id: string }) {
  const { load, retry } = useLink(id);
  const [just] = useState(() => {
    const s = saved?.linkId === id ? saved : null;
    saved = null;
    return s;
  });
  if (load.state === 'missing') return <Missing />;
  if (load.state === 'loading') return <Loading title="Contact link" />;
  if (load.state === 'error') {
    return (
      <>
        <BackLink href="/staff/clients">All clients</BackLink>
        <Heading text="Contact link" />
        <LoadError title="This link didn’t load" text="Nothing was changed. Check the connection, then try again." onRetry={retry} />
      </>
    );
  }
  const p = load.data;
  const first = firstWord(p.contactName);
  const self = p.relationship === 'self';
  const client = p.clientFirstName;
  return (
    <>
      <BackLink href={clientHref(p)}>{nameOf(p)}</BackLink>
      <Heading text={`${possessive(p.contactName)} link to ${client}`} lead={`Who ${first} is to ${client}, and what ${first} can see.`} focus={!just} />
      <div className="cl-stack ad-narrow">
        {just ? (
          <Banner kind="ok" title={`Saved. ${first} is now recorded as ${possessive(client)} ${relationshipWord(p.relationship)}.`}>
            <p>The change log keeps “{just.was}”, your name and the time.</p>
          </Banner>
        ) : null}
        {p.ended ? (
          <div className="info-box">
            <Icon name="link" />
            <div>
              <b>This link has ended</b>
              <p>
                Ended {p.endedAt ? dayOf(p.endedAt) : ''}
                {p.endedBy ? ` by ${p.endedBy}` : ''}. Reason: {p.endReason ? endReasonLabel(p.endReason) : 'not recorded'}. It stays in {possessive(client)} history.
              </p>
            </div>
          </div>
        ) : null}
        <PhoneChangedBox p={p} />
        <section className="card cl-card" aria-label="About this link">
          <dl className="cl-dl ad-dl">
            <div>
              <dt>Relationship</dt>
              <dd>{self ? `The client. ${client} is an adult and is their own contact.` : relationshipName(p.relationship)}</dd>
            </div>
            <div>
              <dt>Portal account</dt>
              <dd>{p.hasAccount ? (p.ended ? 'Yes.' : `Yes. ${first} sees ${possessive(client)} sessions and can book for ${self ? 'themself' : client}.`) : 'No portal account yet.'}</dd>
            </div>
            <div>
              <dt>Linked</dt>
              <dd>{linkedLine(p.linkedAt, p.linkedBy)}</dd>
            </div>
            <div>
              <dt>Identity check</dt>
              <dd>
                {identityLine(p)} <Flag kind="open" note="§16.84" />
              </dd>
            </div>
            <div>
              <dt>Phone on record</dt>
              <dd className="ad-phone">
                <PhoneRow p={p} />
              </dd>
            </div>
            <div>
              <dt>Booked with {first} as the contact</dt>
              <dd>
                {p.bookedWith.length === 0 ? (
                  'None'
                ) : (
                  <ul className="ad-plain">
                    {p.bookedWith.map((s) => (
                      <li key={s.appointmentId}>
                        {whenYear(s.start)}, {s.service}, {modeWord(s.mode)}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          </dl>
        </section>
        {p.ended ? null : (
          <section className="card cl-card" aria-labelledby="ad-fix-h">
            <h2 id="ad-fix-h">Fix this link</h2>
            <ul className="ch-list">
              {self ? (
                <li>
                  <p>
                    An adult who is their own contact stays “The client”. If someone else should be the contact, use “Add another contact” on {possessive(client)} page.
                  </p>
                </li>
              ) : (
                <li>
                  <a className="btn btn-tonal btn-sm" href={`${LINK}/relationship?id=${p.linkId}`}>
                    Correct the relationship
                  </a>
                  <p>
                    For a wrong choice, like Grandparent instead of Mother. {first} stays linked.
                  </p>
                </li>
              )}
              <li>
                <a className="btn btn-end btn-sm" href={`${LINK}/end?id=${p.linkId}`}>
                  <Icon name="link" />
                  End this link
                </a>
                <p>
                  For a person linked to the wrong {self ? 'client' : 'child'}, or who should no longer see {client}.
                </p>
              </li>
            </ul>
            <p>
              <Words /> <NotLive />
            </p>
          </section>
        )}
      </div>
    </>
  );
}

// ---- correct the relationship (b_s_rel) ----

export function CorrectRelationshipPage() {
  return <LinkShell title="Correct a relationship, staff">{(_s, id) => (id ? <Correct id={id} /> : <Missing />)}</LinkShell>;
}

type Problem = { field: 'relationship' | 'check' | 'reason'; text: string };

function Summary({ list, n }: { list: readonly Problem[]; n: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [n]);
  if (list.length === 0) return null;
  const target = (f: Problem['field']) => (f === 'check' ? 'ad-check' : f === 'reason' ? `ad-why-${END_REASONS[0]!.id}` : 'ad-rel-first');
  return (
    <div className="err-summary" role="alert" tabIndex={-1} ref={ref}>
      <h2>
        <Icon name="alert" />
        <span>{summaryTitle(list.length)}</span>
      </h2>
      <ul>
        {list.map((e) => (
          <li key={e.field}>
            <a
              href={`#${target(e.field)}`}
              onClick={(ev) => {
                ev.preventDefault();
                document.getElementById(target(e.field))?.focus();
              }}
            >
              {e.text.replace(/\. If .*$/, '').replace(/\.$/, '')}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Correct({ id }: { id: string }) {
  const { load, retry } = useLink(id);
  if (load.state === 'missing') return <Missing />;
  if (load.state === 'loading') return <Loading title="Correct the relationship" />;
  if (load.state === 'error') {
    return (
      <>
        <Heading text="Correct the relationship" />
        <LoadError title="This link didn’t load" text="Nothing was changed. Check the connection, then try again." onRetry={retry} />
      </>
    );
  }
  return <CorrectForm p={load.data} />;
}

function CorrectForm({ p }: { p: LinkPage }) {
  const router = useRouter();
  const online = useOnline();
  const first = firstWord(p.contactName);
  const client = p.clientFirstName;
  const [choice, setChoice] = useState<CorrectableRelationship | ''>('');
  const [ticked, setTicked] = useState(false);
  const [errors, setErrors] = useState<{ list: Problem[]; n: number }>({ list: [], n: 0 });
  const [answer, setAnswer] = useState<{ kind: LinkAnswer; n: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const back = `${LINK}?id=${p.linkId}`;
  const was = relationshipName(p.relationship);
  const blocked = p.ended || p.relationship === 'self';
  const relError = errors.list.find((e) => e.field === 'relationship')?.text ?? null;
  const checkError = errors.list.find((e) => e.field === 'check')?.text ?? null;

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (busy || !online || blocked) return;
    const list: Problem[] = [];
    if (choice === '') list.push({ field: 'relationship', text: `Choose who ${first} is to ${client}.` });
    else if (choice === p.relationship) list.push({ field: 'relationship', text: `${first} is already recorded as ${possessive(client)} ${relationshipWord(choice)}. Choose another, or cancel.` });
    if (p.hasAccount && !ticked) list.push({ field: 'check', text: 'Tick the box once you have checked. If you’re not sure, don’t change it.' });
    setErrors((x) => ({ list, n: x.n + 1 }));
    if (list.length > 0 || choice === '') return;
    const body = { relationship: choice, identityChecked: p.hasAccount ? ticked : undefined };
    setBusy(true);
    setAnswer(null);
    try {
      const { data, error, response } = await api.PUT('/api/v1/staff/links/{linkId}/relationship', {
        params: { path: { linkId: p.linkId }, header: { 'Idempotency-Key': keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      if (leaveIfSignedOut(response.status)) return;
      const a = data ? 'ok' : linkAnswer(response.status, problemOf(error)?.code);
      if (a === 'unsure') return setAnswer((x) => ({ kind: a, n: (x?.n ?? 0) + 1 }));
      keys.settle();
      if (a === 'ok') {
        saved = { linkId: p.linkId, was };
        router.push(back);
        return;
      }
      if (a === 'check') return setErrors((x) => ({ list: [{ field: 'check', text: 'Tick the box once you have checked. If you’re not sure, don’t change it.' }], n: x.n + 1 }));
      setAnswer((x) => ({ kind: a, n: (x?.n ?? 0) + 1 }));
    } catch {
      setAnswer((x) => ({ kind: 'unsure', n: (x?.n ?? 0) + 1 }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <BackLink href={back}>{`${possessive(p.contactName)} link to ${client}`}</BackLink>
      <Heading text={`Correct ${possessive(first)} relationship to ${client}`} />
      <form className="cl-stack ad-narrow" noValidate onSubmit={(e) => void save(e)}>
        <Summary list={errors.list} n={errors.n} />
        {answer ? <Refusal kind={answer.kind} n={answer.n} p={p} busy={busy} onRetry={() => void save()} /> : null}
        {blocked ? (
          <Refusal kind={p.ended ? 'ended' : 'self'} n={0} p={p} busy={busy} onRetry={() => undefined} />
        ) : (
          <>
            <section className="card cl-card">
              <fieldset className="ad-rel" aria-describedby={relError ? 'ad-rel-err' : undefined}>
                <legend>
                  Who is {first} to {client}?
                </legend>
                <p>
                  Recorded now: <b>{was}</b>
                </p>
                {relError ? (
                  <p className="err" id="ad-rel-err">
                    <Icon name="alert" />
                    <span>{relError}</span>
                  </p>
                ) : null}
                <div className="ad-tiles">
                  {RELATIONSHIPS.map((r, i) => (
                    <div className="radio" key={r.id}>
                      <input
                        type="radio"
                        name="ad-rel"
                        id={i === 0 ? 'ad-rel-first' : `ad-rel-${r.id}`}
                        checked={choice === r.id}
                        onChange={() => setChoice(r.id)}
                        aria-describedby={relError ? 'ad-rel-err' : undefined}
                      />
                      <label htmlFor={i === 0 ? 'ad-rel-first' : `ad-rel-${r.id}`}>{r.label}</label>
                    </div>
                  ))}
                </div>
              </fieldset>
            </section>
            {p.hasAccount ? (
              <section className="card cl-card" aria-labelledby="ad-check-h">
                <h2 id="ad-check-h">Check {first} again</h2>
                <div className="info-box">
                  <Icon name="info" />
                  <div>
                    <b>{first} has a portal account</b>
                    <p>
                      Your record names {first} as {possessive(client)} {relationshipWord(p.relationship)}. Check who {first} is to {client} before you change it. Use a number you already have on record.{' '}
                      <Words />
                    </p>
                    <p className="ad-phone">
                      <PhoneRow p={p} />
                    </p>
                  </div>
                </div>
                <PhoneChangedBox p={p} />
                {checkError ? (
                  <p className="err" id="ad-check-err">
                    <Icon name="alert" />
                    <span>{checkError}</span>
                  </p>
                ) : null}
                <label className="cl-tick" data-wrong={checkError ? true : undefined}>
                  <input
                    type="checkbox"
                    id="ad-check"
                    checked={ticked}
                    onChange={(ev) => setTicked(ev.target.checked)}
                    aria-invalid={checkError ? true : undefined}
                    aria-describedby={checkError ? 'ad-check-err' : undefined}
                  />
                  <span>
                    I checked that {p.contactName} is {possessive(client)} {choice ? relationshipWord(choice) : 'new relationship as chosen above'}.
                  </span>
                </label>
                <p>
                  We keep your name, the time, and that you confirmed this. <Words /> <Flag kind="open" note="§16.84" />
                </p>
              </section>
            ) : null}
            {online ? null : <OfflineBox />}
            <div className="ad-actions">
              <SendButton label="Save relationship" busy={busy} online={online} working={SAVING} />
              <a className="btn btn-ghost" href={back}>
                Cancel
              </a>
            </div>
            <p>
              The change log keeps the old relationship. {first} isn’t told, and what {first} can see doesn’t change. <Words /> <NotLive />
            </p>
          </>
        )}
      </form>
    </>
  );
}

/** What a refused fix says. Every refusal has words, so a press never ends in silence. */
function Refusal({ kind, n, p, busy, onRetry }: { kind: LinkAnswer; n: number; p: LinkPage; busy: boolean; onRetry: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (n > 0) ref.current?.focus();
  }, [n]);
  const back = (
    <p>
      <a className="btn btn-primary btn-sm" href={clientHref(p)}>
        Back to {possessive(p.clientFirstName)} page
      </a>
    </p>
  );
  const box = (title: string, body: ReactNode, retry = false) => (
    <div className="alert-box" role="alert" tabIndex={-1} ref={ref}>
      <Icon name={retry ? 'wifioff' : 'info'} />
      <div>
        <b>{title}</b>
        {body}
        {retry ? (
          <p>
            <button className="btn btn-primary btn-sm" type="button" aria-disabled={busy || undefined} onClick={onRetry}>
              Try again
            </button>
          </p>
        ) : null}
      </div>
    </div>
  );
  if (kind === 'ended') return box('This link has already ended', <><p>Someone ended it, maybe in another tab. Nothing was changed just now.</p>{back}</>);
  if (kind === 'self') return box('This link can’t be corrected', <><p>An adult who is their own contact stays “The client”. Nothing was changed.</p>{back}</>);
  if (kind === 'gone') return box('We couldn’t find that link', <><p>It may have changed. Nothing was changed just now.</p>{back}</>);
  if (kind === 'same') return box('Nothing to change', <p>This is already the recorded relationship.</p>);
  if (kind === 'unsure') return box('We couldn’t tell if it was saved', <p>Check the connection, then try again. It won’t be saved twice.</p>, true);
  return box('It wasn’t saved', <p>Nothing was changed. Check the details, then try again.</p>);
}

// ---- end the link (b_s_end) ----

export function EndLinkPage() {
  return <LinkShell title="End a contact link, staff">{(_s, id) => (id ? <End id={id} /> : <Missing />)}</LinkShell>;
}

function End({ id }: { id: string }) {
  const { load, retry } = useLink(id);
  if (load.state === 'missing') return <Missing />;
  if (load.state === 'loading') return <Loading title="End the link" />;
  if (load.state === 'error') {
    return (
      <>
        <Heading text="End the link" />
        <LoadError title="This link didn’t load" text="Nothing was changed. Check the connection, then try again." onRetry={retry} />
      </>
    );
  }
  return <EndForm p={load.data} />;
}

function What({ icon, children }: { icon: 'link' | 'mail' | 'cal' | 'clock' | 'users' | 'lock' | 'alert'; children: ReactNode }) {
  return (
    <li>
      <Icon name={icon} />
      <div>{children}</div>
    </li>
  );
}

function EndForm({ p }: { p: LinkPage }) {
  const router = useRouter();
  const online = useOnline();
  const first = firstWord(p.contactName);
  const client = p.clientFirstName;
  const [reason, setReason] = useState<EndReason | ''>('');
  const [errors, setErrors] = useState<{ list: Problem[]; n: number }>({ list: [], n: 0 });
  const [answer, setAnswer] = useState<{ kind: LinkAnswer; n: number } | null>(p.ended ? { kind: 'ended', n: 0 } : null);
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const back = `${LINK}?id=${p.linkId}`;
  const reasonError = errors.list[0]?.text ?? null;
  const closed = answer?.kind === 'ended' || answer?.kind === 'gone';

  async function end(e?: FormEvent) {
    e?.preventDefault();
    if (busy || !online || closed) return;
    if (reason === '') {
      setErrors((x) => ({ list: [{ field: 'reason', text: 'Choose why the link is ending.' }], n: x.n + 1 }));
      return;
    }
    setErrors((x) => ({ list: [], n: x.n + 1 }));
    setBusy(true);
    setAnswer(null);
    try {
      const { data, error, response } = await api.POST('/api/v1/staff/links/{linkId}/end', {
        params: { path: { linkId: p.linkId }, header: { 'Idempotency-Key': keys.keyFor(reason) } },
        body: { reason },
        headers: JSON_HEADERS,
      });
      if (leaveIfSignedOut(response.status)) return;
      const a = data ? 'ok' : linkAnswer(response.status, problemOf(error)?.code);
      if (a === 'unsure') return setAnswer((x) => ({ kind: a, n: (x?.n ?? 0) + 1 }));
      keys.settle();
      if (a === 'ok') {
        router.push(`${CLIENT}?id=${p.clientId}&ended=${p.linkId}`);
        return;
      }
      setAnswer((x) => ({ kind: a, n: (x?.n ?? 0) + 1 }));
    } catch {
      setAnswer((x) => ({ kind: 'unsure', n: (x?.n ?? 0) + 1 }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <BackLink href={back}>{`${possessive(p.contactName)} link to ${client}`}</BackLink>
      <Heading text={`End ${possessive(p.contactName)} link to ${client}?`} focus={!p.ended} />
      <form className="cl-stack ad-narrow" noValidate onSubmit={(e) => void end(e)}>
        <Summary list={errors.list} n={errors.n} />
        {answer ? <Refusal kind={answer.kind} n={answer.n + (p.ended ? 1 : 0)} p={p} busy={busy} onRetry={() => void end()} /> : null}
        <section className="card cl-card" aria-labelledby="ad-what-h">
          <h2 id="ad-what-h">What happens</h2>
          <ul className="ad-what">
            <What icon="link">
              <p>
                <b>
                  {first} no longer sees {client}, from now.
                </b>{' '}
                {client} leaves {possessive(first)} account: {client === first ? 'the' : 'their'} sessions, payments and the Join button.
              </p>
            </What>
            <What icon="mail">
              <p>
                The site sends {first} nothing more about {client}: no reminders, changes or Zoom link.
              </p>
            </What>
            {p.bookedWith.length > 0 ? (
              <What icon="cal">
                <p>
                  {p.bookedWith.length === 1 ? '1 session is' : `${p.bookedWith.length} sessions are`} booked with {first} as the contact:{' '}
                  <b>{p.bookedWith.map((s) => whenYear(s.start)).join('; ')}</b>. {p.bookedWith.length === 1 ? 'It stays' : 'They stay'} booked. Afterwards, cancel{' '}
                  {p.bookedWith.length === 1 ? 'it' : 'them'}, or book {p.bookedWith.length === 1 ? 'it' : 'them'} again with the right contact.
                </p>
              </What>
            ) : null}
            <What icon="clock">
              <p>{possessive(client)} history stays: past sessions, payments, and this link marked Ended.</p>
            </What>
            {p.otherContacts > 0 ? (
              <What icon="users">
                <p>
                  {p.otherContacts === 1 ? 'The other contact stays' : 'The other contacts stay'} linked. Nobody is told. <Words note="K2" />
                </p>
              </What>
            ) : (
              <What icon="alert">
                <p>
                  <b>{lastLinkLine(client)}</b> <Words />
                </p>
              </What>
            )}
            <What icon="lock">
              <p>
                You can’t undo this. To link {first} again, {p.hasAccount ? `${first} asks in My children and you check ${first} again` : 'add them again from the client’s page'}.
              </p>
            </What>
          </ul>
          <p>
            <Words /> <NotLive />
          </p>
        </section>
        {closed ? null : (
          <>
            <section className="card cl-card">
              <fieldset className="cl-why" aria-describedby={reasonError ? 'ad-why-err' : undefined}>
                <legend>Why is it ending?</legend>
                {reasonError ? (
                  <p className="err" id="ad-why-err">
                    <Icon name="alert" />
                    <span>{reasonError}</span>
                  </p>
                ) : null}
                {END_REASONS.map((r) => (
                  <label key={r.id}>
                    <input type="radio" name="ad-why" id={`ad-why-${r.id}`} checked={reason === r.id} onChange={() => setReason(r.id)} aria-describedby={reasonError ? 'ad-why-err' : undefined} />
                    <span>
                      {r.label}
                      {r.hint ? <small className="ad-hint">{r.hint}</small> : null}
                      {r.needsApproval ? (
                        <small className="ad-hint">
                          <Flag kind="clinic" note="K4" />
                        </small>
                      ) : null}
                    </span>
                  </label>
                ))}
                <p>No notes here. Custody details aren’t written on the site.</p>
              </fieldset>
            </section>
            {online ? null : <OfflineBox />}
            <div className="ad-actions">
              <button className="btn btn-end" type="submit" aria-disabled={busy || !online || undefined}>
                {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="link" />}
                {busy ? ENDING.label : 'End the link'}
              </button>
              <span className="sr" role="status">
                {busy ? ENDING.spoken : ''}
              </span>
              <a className="btn btn-ghost" href={back}>
                Keep the link
              </a>
            </div>
            <p>The change log keeps your name, the time and the reason.</p>
          </>
        )}
      </form>
    </>
  );
}

