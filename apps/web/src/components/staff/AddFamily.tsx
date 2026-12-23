'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import { RELATIONSHIPS, firstOf } from '@/lib/children';
import { type ClientProfile, nameOf } from '@/lib/clients';
import {
  type Different,
  EMPTY_FAMILY,
  type FamilyError,
  type FamilyForm,
  type FamilyMatches,
  type Group,
  type Just,
  NOT_TICKED,
  type OnRecord,
  afterLeaving,
  anyTyped,
  checkFamily,
  checkGroup,
  cleanEmail,
  cleanText,
  familyAnswer,
  familyBody,
  familyErrorsFromApi,
  landing,
  likelyDomain,
  emailError,
  foundBy,
  nextMatch,
  noEmailLabel,
  phoneError,
  sameContact,
  stillDifferent,
  withDomain,
} from '@/lib/families';
import { attemptKeys } from '@/lib/parent-booking';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { AppShell, ShellLoading, isOffice } from '../account/AppShell';
import { FieldError } from '../account/Fields';
import { usePrivatePage } from '../account/PrivateGuard';
import { useLeaveGuard } from '../account/RecoveryCodes';
import { BackLink, useOnline } from '../portal/parts';
import { ClientNotFound } from './Clients';
import { BirthBoxes, EmailText, ErrorSummary, PhoneBox, TextBox, Trouble, useAfterPress } from './FamilyFields';
import { type ClientRef, ContactHeld, MatchScreen, type MatchShared, SaveButton } from './FamilyMatch';
import { CheckParent } from './FamilyCheck';
import { FamilyPrivacy } from './FamilyPrivacy';
import { OfflineBox } from './RecordSession';
import { LoadError, Skeleton, leaveIfSignedOut, useQuery } from './ScheduleParts';

// "Add a family", another child of a contact, and another contact of a client (design/add-family/spec.md, Option A; ADR
// 0054; SKILL.md §5.34, §3.22). Office only: the API refuses everyone else, this page only says so. One page, one
// request: everything is saved or nothing. What she types is in this page's memory and the request's body only, never in
// the address, storage, the offline cache, the console or a log (§1.6, §9.9, §10.8). The address holds IDs (§2.4).

const CLIENTS = '/staff/clients';
const clientHref = (id: string): string => `${CLIENTS}/client?id=${id}`;
const LEAVE = { title: 'Leave without saving?', stay: 'Stay on this page', leave: 'Leave', back: true } as const;
const LEAVE_BODY = 'What you typed isn’t saved anywhere. If you leave, it’s gone.';

export function AddFamilyPage() {
  const session = usePrivatePage('staff');
  const query = useQuery();
  if (!session) return <ShellLoading />;
  const guardian = query?.get('guardian') ?? null;
  const client = query?.get('client') ?? null;
  const from = query?.get('from') ?? null;
  return (
    <AppShell kind="staff" active="clients" session={session}>
      {!isOffice(session) ? (
        <NotForThisAccount />
      ) : query === null ? (
        <Skeleton label="Loading…" />
      ) : guardian || client ? (
        <OnRecordFirst guardianId={guardian} clientId={guardian ? from : client} />
      ) : (
        <AddFamily known={{ asking: 'family', back: from === 'book' ? { href: '/staff/book', label: 'Book for a family' } : { href: CLIENTS, label: 'All clients' } }} />
      )}
    </AppShell>
  );
}

/** AF-59. `focus`: it replaced the form after the API refused a save. */
function NotForThisAccount({ focus = false }: { focus?: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) title.current?.focus();
  }, [focus]);
  return (
    <>
      <div className="phead">
        <h1 tabIndex={-1} ref={title}>
          You can’t do this
        </h1>
      </div>
      <section className="card panel empty-card" aria-labelledby="af-no-h">
        <h2 id="af-no-h">Adding a family is handled by the clinic office</h2>
        <p>
          The coordinator or the clinic admin can do it. <Flag kind="clinic" note="wording" />
        </p>
        <p>
          <a className="btn btn-tonal" href="/staff/calendar">
            Back to my calendar
          </a>
        </p>
      </section>
    </>
  );
}

// ---- who is on record already ----

interface KnownContact {
  readonly id: string;
  readonly name: string;
  readonly hasAccount: boolean;
}

type Known = { readonly back: { readonly href: string; readonly label: string } } & (
  | { readonly asking: 'family' }
  | { readonly asking: 'child'; readonly contact: KnownContact }
  | { readonly asking: 'contact'; readonly client: ClientProfile; readonly ref: ClientRef }
);

const ADULT = 18;
const isAdult = (c: ClientProfile): boolean => (c.ageYears ?? 0) >= ADULT;

/** The contact of "another child" is read from the client she came from: a name and yes or no, no address and no number. */
function knownFrom(c: ClientProfile, guardianId: string | null): Known | null {
  const back = { href: clientHref(c.clientId), label: nameOf(c) };
  if (guardianId) {
    const g = c.office ? c.family.find((x) => x.guardianId === guardianId) : undefined;
    return g ? { asking: 'child', back, contact: { id: g.guardianId, name: g.name, hasAccount: g.hasAccount } } : null;
  }
  return c.onFile ? { asking: 'contact', back, client: c, ref: { id: c.clientId, first: c.firstName, inactive: c.status !== 'active', contacts: c.family.length } } : null;
}

function OnRecordFirst({ guardianId, clientId }: { guardianId: string | null; clientId: string | null }) {
  const [got, setGot] = useState<Known | 'loading' | 'missing' | 'error'>(clientId ? 'loading' : 'missing');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!clientId) return;
    let live = true;
    void api
      .GET('/api/v1/staff/clients/{clientId}', { params: { path: { clientId } } })
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        const gone = response.status === 404 || response.status === 400;
        setGot(data ? (knownFrom(data, guardianId) ?? 'missing') : gone ? 'missing' : 'error');
      })
      .catch(() => live && setGot('error'));
    return () => {
      live = false;
    };
  }, [clientId, guardianId, tick]);

  if (got === 'missing') return <ClientNotFound />;
  if (typeof got === 'object') return <AddFamily known={got} />;
  return (
    <>
      <BackLink href={clientId ? clientHref(clientId) : CLIENTS}>Back</BackLink>
      <div className="phead">
        <h1 tabIndex={-1}>{guardianId ? 'Add another child' : 'Add another parent or guardian'}</h1>
      </div>
      {got === 'loading' ? (
        <div className="card ch-load">
          <Skeleton label="Loading the family." />
        </div>
      ) : (
        <LoadError
          title="The family didn’t load"
          text="Nothing was changed. Check the connection, then try again."
          onRetry={() => {
            setGot('loading');
            setTick((t) => t + 1);
          }}
        />
      )}
    </>
  );
}

// ---- the page: the form, and the match screens as states of it ----

type Press = 'book' | 'only';

/** One save: who is on record in it, and what the answer must be shown with. */
interface Attempt {
  readonly on: OnRecord;
  readonly checked: boolean;
  readonly different: readonly Different[];
  /** The button that works meanwhile. */
  readonly act: string;
  readonly press: Press;
  /** The client on record, when there is one, and the contact on record's name. */
  readonly client?: ClientRef;
  readonly contactName?: string;
}

type View =
  | { readonly at: 'form' }
  | { readonly at: 'match'; readonly matches: FamilyMatches; readonly base: Pick<Attempt, 'on' | 'client'>; readonly askCheck?: boolean }
  | { readonly at: 'held'; readonly client: ClientRef; readonly contact: string };

const TICK_CLEARS: readonly (keyof FamilyForm)[] = ['relationship', 'given', 'family', 'day', 'month', 'year'];
const focusSoon = (id: string) => window.setTimeout(() => document.getElementById(id)?.focus(), 0);

function AddFamily({ known }: { known: Known }) {
  const { asking } = known;
  const [form, setForm] = useState<FamilyForm>(EMPTY_FAMILY);
  const latest = useRef(form);
  const [read, setRead] = useState('');
  const [shown, setShown] = useState<Partial<Record<Group, FamilyError | null>>>({});
  const [found, setFound] = useState<{ n: number; list: readonly FamilyError[] }>({ n: 0, list: [] });
  const [account, setAccount] = useState(known.asking === 'child' && known.contact.hasAccount);
  const [ticked, setTicked] = useState(false);
  const [different, setDifferent] = useState<readonly Different[]>([]);
  const [view, setView] = useState<View>({ at: 'form' });
  const [press, setPress] = useState<Press>('book');
  const [busy, setBusy] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<{ kind: 'unsure' | 'refused'; n: number } | null>(null);
  const [last, setLast] = useState<Attempt | null>(null);
  const [end, setEnd] = useState<{ href: string } | 'forbidden' | 'missing' | 'signed_out' | null>(null);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const online = useOnline();
  const later = useAfterPress();
  const title = useRef<HTMLHeadingElement>(null);

  // The question is off once the page is done: saved, refused for this account, or signed out (spec §8).
  const leave = useLeaveGuard(end === null && (anyTyped(form) || ticked), LEAVE_BODY, LEAVE);
  useEffect(() => {
    if (end && typeof end === 'object') window.location.assign(end.href); // after the question is off
  }, [end]);
  useEffect(() => title.current?.focus(), []);
  // A page the browser kept whole (its back-forward cache) would show what was typed again: start empty instead.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  function set(part: Partial<FamilyForm>) {
    const next = { ...latest.current, ...part };
    latest.current = next;
    setForm(next);
    if (TICK_CLEARS.some((k) => k in part)) setTicked(false);
  }
  const choose = (relationship: Exclude<FamilyForm['relationship'], ''>) => {
    set({ relationship });
    setShown((s) => ({ ...s, relationship: null }));
  };
  const leaveBox = (group: Group) =>
    later(() => {
      const now = latest.current;
      const onSave = checkFamily(now, asking).find((e) => e.group === group);
      setShown((s) => ({ ...s, [group]: afterLeaving(checkGroup(now, asking, group), s[group], onSave) }));
      if (group === 'email') setRead(emailError(now, asking) === null ? cleanEmail(now.email) : '');
    });

  function tell(list: readonly FamilyError[]) {
    setShown(Object.fromEntries(list.map((e) => [e.group, e])));
    setFound((f) => ({ n: f.n + 1, list }));
  }
  const toForm = () => {
    setView({ at: 'form' });
    setTrouble(null);
  };

  /** She goes on with a client on record. Nothing she typed is saved (AF-63). */
  function goOnWith(client: ClientRef, guardianId: string | null, which: Press) {
    const booking = asking !== 'contact' && which === 'book' && !client.inactive && client.contacts > 0;
    setEnd({ href: landing(booking ? 'book' : 'client', client.id, guardianId, 'used') });
  }

  function showMatches(matches: FamilyMatches, a: Attempt): boolean {
    const linked = a.client ? sameContact(matches.contacts, form) : null;
    if (a.client && linked) {
      goOnWith(a.client, linked.id, a.press);
      return true;
    }
    if (!nextMatch(matches, stillDifferent(a.different, form))) return false;
    setFound({ n: 0, list: [] });
    setDifferent(a.different);
    setView({ at: 'match', matches, base: { on: a.on, client: a.client } });
    window.scrollTo(0, 0);
    return true;
  }

  async function send(a: Attempt) {
    if (busy || !online) return;
    setBusy(a.act);
    setLast(a);
    setTrouble(null);
    const body = familyBody(form, a.on, a.checked, stillDifferent(a.different, form));
    let done = false;
    const fail = (kind: 'unsure' | 'refused') => {
      setTrouble((t) => ({ kind, n: (t?.n ?? 0) + 1 }));
      window.scrollTo(0, 0);
    };
    try {
      const { data, error, response } = await api.POST('/api/v1/staff/families', {
        params: { header: { 'Idempotency-Key': keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      if (response.status === 401) {
        done = true;
        setEnd('signed_out');
        leaveIfSignedOut(response.status);
        return;
      }
      if (data?.saved) {
        const { clientId, guardianId } = data.saved;
        const toClient = asking === 'contact' || a.press === 'only' || a.client?.inactive;
        const just: Just = a.on.clientId ? 'joined' : form.relationship === 'self' ? 'own' : 'saved';
        done = true;
        setEnd({ href: landing(toClient ? 'client' : 'book', clientId, guardianId, just) });
        return;
      }
      if (data?.matches) {
        if (!showMatches(data.matches, a)) fail('refused');
        return;
      }
      const p = problemOf(error);
      const answer = familyAnswer(response.status, p?.code);
      if (answer === 'unsure') return fail('unsure');
      keys.settle();
      refused(answer, p?.errors ?? [], a, fail);
    } catch {
      fail('unsure');
    } finally {
      if (!done) setBusy(null);
    }
  }

  /** The API said no: nothing was saved. */
  function refused(answer: ReturnType<typeof familyAnswer>, errors: readonly { field: string; code: string }[], a: Attempt, fail: (kind: 'refused') => void) {
    const own = known.asking === 'child' && a.on.guardianId === known.contact.id;
    if (answer === 'check' && own) {
      setAccount(true);
      setTicked(false);
      toForm();
      tell([NOT_TICKED]);
    } else if (answer === 'check' && view.at === 'match') {
      // The contact signed up a moment ago: the same screen, now with the check.
      const contacts = view.matches.contacts.map((c) => (c.id === a.on.guardianId ? { ...c, hasAccount: true } : c));
      setView({ ...view, matches: { ...view.matches, contacts }, askCheck: true });
    } else if (answer === 'needs_request' && a.client && a.contactName) {
      setView({ at: 'held', client: a.client, contact: a.contactName });
      window.scrollTo(0, 0);
    } else if (answer === 'linked' && a.client) {
      goOnWith(a.client, a.on.guardianId ?? null, a.press);
    } else if (answer === 'field') {
      const list = familyErrorsFromApi(errors, form, asking);
      if (list.length === 0) return fail('refused');
      toForm();
      tell(list);
    } else if (answer === 'forbidden') setEnd('forbidden');
    else if (answer === 'not_found' && asking !== 'family' && view.at === 'form') setEnd('missing');
    else fail('refused');
  }

  function save(which: Press) {
    if (busy || !online) return;
    setPress(which);
    const list = checkFamily(form, asking);
    if (account && !ticked) list.push(NOT_TICKED);
    tell(list);
    setTrouble(null);
    if (list.length > 0) return;
    const base = { checked: account && ticked, different, act: which, press: which };
    if (known.asking === 'child') void send({ ...base, on: { guardianId: known.contact.id }, contactName: known.contact.name });
    else if (known.asking === 'contact') void send({ ...base, on: { clientId: known.ref.id }, client: known.ref });
    else void send({ ...base, on: {} });
  }

  if (end === 'forbidden') return <NotForThisAccount focus />;
  if (end === 'missing') return <ClientNotFound />;

  const troubleBox = trouble ? <Trouble key={trouble.n} kind={trouble.kind} busy={busy !== null || !online} onRetry={() => (view.at === 'form' ? save(press) : last && void send(last))} /> : null;

  const shared: MatchShared = {
    form,
    busy,
    online,
    toClient: asking === 'contact' || press === 'only',
    trouble: troubleBox,
    onBack: () => {
      toForm();
      focusSoon(`af-save-${press}`);
    },
  };
  if (view.at === 'held') {
    return (
      <>
        <ContactHeld {...shared} client={view.client} contact={view.contact} onUse={() => goOnWith(view.client, null, press)} />
        {leave}
      </>
    );
  }
  const next = view.at === 'match' ? nextMatch(view.matches, stillDifferent(different, form)) : null;
  if (view.at === 'match' && next) {
    const { matches, base } = view;
    const attempt = { different, press, ...base };
    const contact = known.asking === 'child' ? known.contact : null;
    return (
      <>
        <MatchScreen
          key={`${next.on}|${next.items.map((x) => x.id).join()}`}
          {...shared}
          next={next}
          client={base.client ?? null}
          joinName={contact?.name ?? null}
          joinedTo={contact?.id ?? null}
          askCheck={view.askCheck ?? false}
          onUse={(client, guardianId) => goOnWith(client, guardianId, press)}
          onRequest={(id) => setEnd({ href: `/staff/child-links?request=${id}` })}
          onJoin={(client) => void send({ ...attempt, act: 'join', checked: false, client, on: { ...base.on, clientId: client.id }, contactName: contact?.name })}
          onContact={(c, checked) => void send({ ...attempt, act: 'contact', checked, contactName: c.name, on: { ...base.on, guardianId: c.id } })}
          onDifferent={(ids) => {
            const all = [...different, ...ids.map((id) => ({ id, foundBy: foundBy(form, next.on) }))];
            if (nextMatch(matches, stillDifferent(all, form))) {
              setDifferent(all);
              setTrouble(null);
            } else void send({ ...attempt, act: 'different', checked: account && ticked, different: all });
          }}
        />
        {leave}
      </>
    );
  }

  const textOf = (g: Group): string | null => shown[g]?.text ?? null;
  const own = form.relationship === 'self';
  return (
    <>
      <BackLink href={known.back.href}>{known.back.label}</BackLink>
      <div className="phead">
        <div>
          <h1 tabIndex={-1} ref={title}>
            {titleOf(known)}
          </h1>
          <Lead known={known} />
        </div>
      </div>
      <form
        className="cl-stack af-page"
        noValidate
        autoComplete="off"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save('book');
        }}
      >
        <ErrorSummary found={found} boxOf={boxOf} />
        {troubleBox}
        <KnownBox known={known} account={account} />
        <fieldset className="af-boxes" disabled={busy !== null}>
          {asking === 'child' ? null : (
            <section className="card cl-card af-card" aria-labelledby="af-contact-h">
              <h2 id="af-contact-h">Contact</h2>
              <Relationships known={known} value={form.relationship} error={textOf('relationship')} onChoose={choose} />
              {own ? null : (
                <TextBox id="af-contact" label="Contact’s full name" error={textOf('contact')} value={form.contact} onChange={(contact) => set({ contact })} onLeave={() => leaveBox('contact')} />
              )}
              {form.noEmail ? null : (
                <>
                  <TextBox
                    id="af-email"
                    label="Email"
                    hint="Booking emails and the Zoom link go to this address."
                    type="email"
                    inputMode="email"
                    autoCapitalize="none"
                    error={textOf('email')}
                    value={form.email}
                    onChange={(email) => {
                      set({ email });
                      setRead('');
                    }}
                    onLeave={() => leaveBox('email')}
                  />
                  <div aria-live="polite">
                    <ReadBack
                      email={read}
                      onUse={(email) => {
                        set({ email });
                        setRead(email);
                        document.getElementById('af-email')?.focus();
                      }}
                    />
                  </div>
                </>
              )}
              <label className="cl-tick">
                <input
                  type="checkbox"
                  checked={form.noEmail}
                  onChange={(e) => {
                    set({ noEmail: e.target.checked });
                    setShown((s) => ({ ...s, email: null, phone: phoneError(latest.current.phone, null) }));
                  }}
                />
                <span>{noEmailLabel(asking)}</span>
              </label>
              {form.noEmail ? <NoEmailNotice /> : null}
              <PhoneBox id="af-phone" optional={!form.noEmail} error={textOf('phone')} value={form.phone} onChange={(phone) => set({ phone })} onLeave={() => leaveBox('phone')} />
              {asking === 'contact' ? <p>Booking emails go to the contact you choose when you book.</p> : null}
            </section>
          )}
          {asking === 'contact' ? null : (
            <section className="card cl-card af-card" aria-labelledby="af-client-h">
              <h2 id="af-client-h">Client</h2>
              {asking === 'child' ? (
                <Relationships known={known} value={form.relationship} error={textOf('relationship')} onChoose={choose} />
              ) : (
                <p>The person who will have the sessions.</p>
              )}
              <TextBox
                id="af-given"
                label="First name"
                hint="All given names, like Maria Lia. No middle name."
                error={textOf('given')}
                value={form.given}
                onChange={(given) => set({ given })}
                onLeave={() => leaveBox('given')}
              />
              <TextBox id="af-family" label="Family name" error={textOf('family')} value={form.family} onChange={(family) => set({ family })} onLeave={() => leaveBox('family')} />
              <BirthBoxes idp="af" error={shown.birth ?? null} value={form} onChange={(part, v) => set({ [part]: v })} onLeave={() => leaveBox('birth')} />
            </section>
          )}
          {account && known.asking === 'child' ? (
            <section className="card cl-card af-card" aria-labelledby="af-check-h">
              <h2 id="af-check-h">Check the parent</h2>
              <CheckParent
                contact={known.contact}
                child={cleanText(form.given)}
                relationship={form.relationship}
                ticked={ticked}
                error={textOf('check')}
                onTick={(on) => {
                  setTicked(on);
                  setShown((s) => ({ ...s, check: null }));
                }}
              />
            </section>
          ) : null}
        </fieldset>
        <FamilyPrivacy />
        {online ? null : <OfflineBox />}
        <div className="af-foot">
          <SaveButton act="book" id="af-save-book" submit label={asking === 'contact' ? 'Save' : 'Save and book a session'} busy={busy} online={online} />
          {asking === 'contact' ? null : <SaveButton act="only" id="af-save-only" ghost label="Save only" busy={busy} online={online} onPress={() => save('only')} />}
        </div>
        <p>No email is sent when you save.</p>
        <span className="sr" role="status">
          {busy ? 'Saving…' : ''}
        </span>
      </form>
      {leave}
    </>
  );
}

function boxOf(e: FamilyError): string {
  if (e.group === 'relationship') return e.id === 'AF-47' || e.id === 'AF-128' ? 'af-rel-self' : `af-rel-${RELATIONSHIPS[0]!.id}`;
  return `af-${e.part ?? e.group}`;
}

function titleOf(known: Known): string {
  if (known.asking === 'family') return 'Add a family';
  if (known.asking === 'child') return 'Add another child';
  return isAdult(known.client) ? 'Add another contact' : 'Add another parent or guardian';
}

function Lead({ known }: { known: Known }) {
  if (known.asking === 'child') return <p>For a family already on record.</p>;
  return (
    <p>
      {known.asking === 'family'
        ? 'For a family that isn’t in your records yet. They don’t need an account.'
        : isAdult(known.client)
          ? 'For an adult client already on record.'
          : 'For a client already on record.'}{' '}
      <Flag kind="clinic" note="wording" />
    </p>
  );
}

/** AF-71, AF-72: who is on record already. */
function KnownBox({ known, account }: { known: Known; account: boolean }) {
  if (known.asking === 'family') return null;
  const box = (title: string, text: string) => (
    <div className="info-box">
      <Icon name="users" />
      <div>
        <b>{title}</b>
        <p>{text}</p>
      </div>
    </div>
  );
  if (known.asking === 'child') {
    return box(`Contact: ${known.contact.name}`, account ? 'Has a portal account.' : 'No portal account yet. The email and phone on file are used.');
  }
  const c = known.client;
  const age = typeof c.ageYears === 'number' ? `${c.ageYears} ${c.ageYears === 1 ? 'year' : 'years'} old.` : '';
  const self = c.family.some((g) => g.relationship === 'self') ? ` ${c.firstName} is also a contact.` : '';
  return box(`Client: ${c.onFile ? `${c.onFile.givenName} ${c.onFile.familyName}` : nameOf(c)}`, `${age}${self}`.trim());
}

/** AF-11 to AF-13, AF-71, AF-72. */
function Relationships({
  known,
  value,
  error,
  onChoose,
}: {
  known: Known;
  value: FamilyForm['relationship'];
  error: string | null;
  onChoose: (r: Exclude<FamilyForm['relationship'], ''>) => void;
}) {
  const adult = known.asking === 'contact' && isAdult(known.client);
  const question =
    known.asking === 'family'
      ? 'Who is the contact for this client?'
      : known.asking === 'child'
        ? `Who is ${firstOf(known.contact.name)} to this child?`
        : `Who is this person to ${known.client.firstName}?`;
  const described = [adult ? 'af-rel-hint' : '', error ? 'af-rel-err' : ''].filter(Boolean).join(' ') || undefined;
  const choice = (id: Exclude<FamilyForm['relationship'], ''>, label: string) => (
    <div className="radio" key={id}>
      <input type="radio" name="af-relationship" id={`af-rel-${id}`} checked={value === id} onChange={() => onChoose(id)} aria-describedby={error ? 'af-rel-err' : undefined} />
      <label htmlFor={`af-rel-${id}`}>{label}</label>
    </div>
  );
  return (
    <fieldset className="field" aria-describedby={described}>
      <legend>{question}</legend>
      {adult ? (
        <p className="hint" id="af-rel-hint">
          For a son, daughter, husband or wife, choose Other relative. <Flag kind="clinic" note="wording" />
        </p>
      ) : null}
      <FieldError id="af-rel-err" text={error} />
      <div className="radios mc-rels">{RELATIONSHIPS.map((r) => choice(r.id, r.label))}</div>
      {known.asking === 'family' ? (
        <div className="af-own">
          {choice('self', 'No one else. The client is an adult and is the contact.')}
          <p className="hint">
            <Flag kind="clinic" note="wording" />
          </p>
        </div>
      ) : null}
    </fieldset>
  );
}

/** AF-16, or AF-17 for a likely typing mistake. It suggests; it never blocks, and no address goes to another service. */
function ReadBack({ email, onUse }: { email: string; onUse: (email: string) => void }) {
  if (!email) return null;
  const domain = likelyDomain(email);
  if (!domain) {
    return (
      <div className="info-box">
        <Icon name="mail" />
        <div>
          <b>Read it back to the family</b>
          <span className="af-read">
            <EmailText email={email} />
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="alert-box">
      <Icon name="alert" />
      <div>
        <b>Did you mean {domain}?</b>
        <p>
          You typed <strong>{email}</strong>
        </p>
        <button className="btn btn-tonal btn-sm" type="button" onClick={() => onUse(withDomain(email, domain))}>
          Use {domain}
        </button>
        <p>If it’s right as typed, leave it.</p>
      </div>
    </div>
  );
}

/** AF-21. */
function NoEmailNotice() {
  return (
    <div className="info-box">
      <Icon name="info" />
      <div>
        <b>You’ll need to tell them everything yourself</b>
        <p>Without an email, the site can’t send:</p>
        <ul>
          <li>the booking confirmation</li>
          <li>reminders and changes</li>
          <li>the Zoom link for online sessions</li>
        </ul>
        <p>
          You can add an email later on the client’s page. <Flag kind="clinic" note="wording" />
        </p>
      </div>
    </div>
  );
}
