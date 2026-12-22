'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { possessive } from '@/lib/booking';
import { dayMonthYear, firstOf, sameText } from '@/lib/children';
import {
  type ChildMatch,
  type FamilyForm,
  type FamilyRelationship,
  type MatchedClient,
  type MatchedContact,
  type NextMatch,
  addToText,
  birthYmd,
  canBeOwnContact,
  cleanEmail,
  cleanText,
  differentContactText,
  everydayPhone,
  notTickedText,
  personLine,
  savedAsText,
  storedPhone,
  typedChild,
  typedContact,
} from '@/lib/families';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { StatusChip } from '../StatusChip';
import { CHECK_BOX, CheckParent } from './FamilyCheck';
import { EmailText } from './FamilyFields';
import { OfflineBox } from './RecordSession';

// The match screens of "Add a family" (design/add-family/spec.md §3): possible duplicates, shown before anything is
// saved. She compares and chooses; nothing is merged or linked unless she says so (ADR 0054 Decision 7). Each match
// shown is already in the access log, written by the API. Only the email and phone she typed are shown, with "same" or
// "different"; the API never sends the ones on record.

/** A client on record, as the pages need it to go on. */
export interface ClientRef {
  readonly id: string;
  readonly first: string;
  readonly inactive: boolean;
  /** How many contacts; with none, there is nobody to book for yet. */
  readonly contacts: number;
}

export interface MatchShared {
  readonly form: FamilyForm;
  /** The button that is working, or null. */
  readonly busy: string | null;
  readonly online: boolean;
  /** AF-32: what opens after this. */
  readonly toClient: boolean;
  readonly trouble: ReactNode;
  readonly onBack: () => void;
}

/** Saving: the pressed button says so and the others go, so nothing is pressed twice (spec §8). */
export function SaveButton({
  act,
  id,
  label,
  busy,
  online,
  submit = false,
  ghost = false,
  onPress,
}: {
  act: string;
  id?: string;
  label: string;
  busy: string | null;
  online: boolean;
  submit?: boolean;
  ghost?: boolean;
  onPress?: () => void;
}) {
  if (busy !== null && busy !== act) return null;
  return (
    <button
      className={`btn ${ghost ? 'btn-ghost' : 'btn-primary'}`}
      id={id}
      type={submit ? 'submit' : 'button'}
      aria-disabled={busy !== null || !online || undefined}
      onClick={() => {
        if (busy === null && online) onPress?.();
      }}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : null}
      {busy ? 'Saving…' : label}
    </button>
  );
}

const COMPARE = 'Nothing is saved yet. Compare, then choose.';
const C = () => <Flag kind="clinic" note="wording" />;

function Frame({ title, lead, back, shared, children }: { title: string; lead: ReactNode; back?: { label: string; on: () => void }; shared: MatchShared; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <>
      <button className="link-btn bk-back" type="button" onClick={back?.on ?? shared.onBack}>
        <Icon name="chevl" />
        {back?.label ?? 'Back to what you typed'}
      </button>
      <div className="phead">
        <div className="af-top">
          <StatusChip kind="match" />
          <h1 tabIndex={-1} ref={heading}>
            {title}
          </h1>
          <p>{lead}</p>
        </div>
      </div>
      <div className="cl-stack af-page">
        {shared.trouble}
        <section className="card cl-card af-card" aria-label="Compare, then choose">
          {children}
        </section>
        <p>The site logs each time a possible match is shown.</p>
        <span className="sr" role="status">
          {shared.busy ? 'Saving…' : ''}
        </span>
      </div>
    </>
  );
}

function Foot({ toClient, online, children }: { toClient: boolean; online: boolean; children: ReactNode }) {
  return (
    <>
      {online ? null : <OfflineBox />}
      <div className="af-foot">{children}</div>
      <p>{toClient ? 'The client’s page opens next.' : 'Booking opens next.'}</p>
    </>
  );
}

/** "This is a different …": one more press away, because a second record can't be joined to the first later. */
function Other({ summary, text, label, shared, onPress }: { summary: string; text: string; label: string; shared: MatchShared; onPress: () => void }) {
  return (
    <details className="bk-details">
      <summary>{summary}</summary>
      <div className="cl-stack">
        <p>
          {text} <C />
        </p>
        <p>
          <SaveButton act="different" ghost label={label} busy={shared.busy} online={shared.online} onPress={onPress} />
        </p>
      </div>
    </details>
  );
}

type Row = readonly [name: string, typed: ReactNode, held: ReactNode, same: boolean];

/** A real table with row and column headings, stacked on a phone (WCAG 1.3.1, 1.4.10). Never colour alone (1.4.1). */
function Compare({ rows, request = false }: { rows: readonly Row[]; request?: boolean }) {
  return (
    <table className="cl-cmp" role="table" aria-label="Compare">
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader">
            Detail
          </th>
          <th scope="col" role="columnheader">
            You typed
          </th>
          <th scope="col" role="columnheader">
            {request ? 'In the request' : 'On record'}
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map(([name, typed, held, same]) => (
          <tr role="row" key={name}>
            <th scope="row" role="rowheader">
              {name}
              <StatusChip kind={same ? 'same' : 'different'} />
            </th>
            <td role="cell">{typed}</td>
            <td role="cell">{held}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---- the child: a client on record, or a waiting request (§3.1) ----

const full = (c: { givenName: string; familyName: string }): string => `${c.givenName} ${c.familyName}`;

function childRows(form: FamilyForm, joinName: string | null, m: { givenName: string; familyName: string; dateOfBirth: string }, people: readonly { name: string; relationship: FamilyRelationship }[], note = ''): Row[] {
  const contact = joinName ?? typedContact(form);
  const relationship = form.relationship as FamilyRelationship;
  return [
    [
      'Client',
      typedChild(form),
      <>
        {full(m)}
        {note ? <span className="cl-person">{note}</span> : null}
      </>,
      sameText(typedChild(form), full(m)),
    ],
    ['Birth date', dayMonthYear(birthYmd(form)), dayMonthYear(m.dateOfBirth), birthYmd(form) === m.dateOfBirth],
    [
      'Contact',
      personLine(contact, relationship),
      people.length === 0
        ? 'None'
        : people.map((p) => (
            <span className="cl-person" key={`${p.name}|${p.relationship}`}>
              {personLine(p.name, p.relationship)}
            </span>
          )),
      people.some((p) => sameText(p.name, contact) && p.relationship === relationship),
    ],
  ];
}

export const refOf = (m: MatchedClient): ClientRef => ({ id: m.id, first: m.givenName, inactive: m.status !== 'active', contacts: m.people.length });

interface MatchProps extends MatchShared {
  readonly next: NextMatch;
  /** The client on record the contact is being added to, or null for a new client. */
  readonly client: ClientRef | null;
  /** "Another child": the contact on record, by name and ID. */
  readonly joinName: string | null;
  readonly joinedTo: string | null;
  /** The contact signed up a moment ago: the API asks for the check (AF-53). */
  readonly askCheck: boolean;
  readonly onUse: (client: ClientRef, guardianId: string | null) => void;
  readonly onJoin: (client: ClientRef) => void;
  readonly onRequest: (requestId: string) => void;
  readonly onContact: (c: MatchedContact, checked: boolean) => void;
  readonly onDifferent: (ids: readonly string[]) => void;
}

export function MatchScreen(p: MatchProps) {
  const { next } = p;
  const [compared, setCompared] = useState<string | null>(next.items.length === 1 ? next.items[0]!.id : null);
  const toList = next.items.length > 1 ? { label: 'Back to the list', on: () => setCompared(null) } : undefined;
  if (next.on === 'child') {
    const item = next.items.find((x) => x.id === compared);
    if (!item) return <ChildList {...p} items={next.items} onCompare={setCompared} />;
    return item.kind === 'client' ? <ClientMatch {...p} m={item.m} back={toList} /> : <RequestMatch {...p} item={item} back={toList} />;
  }
  const c = next.items.find((x) => x.id === compared);
  if (!c) return <ContactList {...p} items={next.items} onCompare={setCompared} />;
  if (p.client && c.hasAccount && !c.alreadyLinked && canBeOwnContact(p.form, c)) {
    return (
      <ContactHeld {...p} client={p.client} contact={c.name} back={toList} onUse={() => p.onUse(p.client!, null)}>
        <DifferentPerson {...p} c={c} />
      </ContactHeld>
    );
  }
  return <ContactMatch {...p} c={c} back={toList} />;
}

const LIST_LEAD = 'Nothing is saved yet. Choose one to compare with what you typed.';

function CompareButton({ who, onPress }: { who: string; onPress: () => void }) {
  return (
    <button className="btn btn-ghost btn-sm" type="button" onClick={onPress}>
      Compare<span className="sr"> with {who}</span>
    </button>
  );
}

function ChildList({ items, onCompare, ...p }: MatchProps & { items: readonly ChildMatch[]; onCompare: (id: string) => void }) {
  return (
    <Frame title={`${cleanText(p.form.given)} may be in your records more than once`} lead={LIST_LEAD} shared={p}>
      <ul className="af-rows">
        {items.map((x) => (
          <li key={x.id}>
            <h2>{full(x.m)}</h2>
            {x.kind === 'client' ? (
              <p>
                Born {dayMonthYear(x.m.dateOfBirth)}. {x.m.people.length > 0 ? `Contact: ${x.m.people.map((g) => personLine(g.name, g.relationship)).join('; ')}.` : 'Contact: none.'}
                {x.m.status === 'active' ? '' : ' Inactive client.'}
              </p>
            ) : (
              <p>
                Born {dayMonthYear(x.m.dateOfBirth)}. Asked for by {personLine(x.m.parentName, x.m.relationship)}. Waiting in Child links.
              </p>
            )}
            <CompareButton
              who={x.kind === 'request' ? `${possessive(x.m.parentName)} request` : x.m.people[0] ? `${possessive(x.m.people[0].name)} child` : full(x.m)}
              onPress={() => onCompare(x.id)}
            />
          </li>
        ))}
      </ul>
      {p.online ? null : <OfflineBox />}
      <Other
        summary="None of these is the child"
        text="You’ll have clients with the same name and birth date. The site can’t join them later."
        label="Save as a new client"
        shared={p}
        onPress={() => p.onDifferent(items.map((x) => x.id))}
      />
    </Frame>
  );
}

type Back = { back?: { label: string; on: () => void } };

/** AF-35. */
function ClientMatch({ m, back, ...p }: MatchProps & Back & { m: MatchedClient }) {
  const child = m.givenName;
  const ref = refOf(m);
  const linked = p.joinedTo !== null && m.people.some((g) => g.guardianId === p.joinedTo);
  const contact = firstOf(p.joinName ?? typedContact(p.form));
  // The contact to book with: the one she came for, or the only one there is. With several, booking asks which.
  const guardian = linked ? p.joinedTo : m.people.length === 1 ? m.people[0]!.guardianId : null;
  return (
    <Frame title={`${child} may already be in your records`} lead={COMPARE} back={back} shared={p}>
      <Compare rows={childRows(p.form, p.joinName, m, m.people, ref.inactive ? 'Inactive client.' : '')} />
      <p>
        “Use this client” saves nothing you typed. <C />
      </p>
      <Foot online={p.online} toClient={p.toClient || ref.inactive || ref.contacts === 0}>
        {p.busy ? null : (
          <button className="btn btn-primary" type="button" onClick={() => p.onUse(ref, guardian)}>
            Use this client
          </button>
        )}
        {linked || p.form.relationship === 'self' ? null : (
          <SaveButton act="join" ghost label={`Add ${contact} to ${possessive(child)} family`} busy={p.busy} online={p.online} onPress={() => p.onJoin(ref)} />
        )}
      </Foot>
      <Other
        summary="This is a different child"
        text="You’ll have two clients with the same name and birth date. The site can’t join them later."
        label="Save as a new client"
        shared={p}
        onPress={() => p.onDifferent([m.id])}
      />
    </Frame>
  );
}

/** AF-36. */
function RequestMatch({ item, back, ...p }: MatchProps & Back & { item: Extract<ChildMatch, { kind: 'request' }> }) {
  const { m } = item;
  return (
    <Frame title={`${firstOf(m.parentName)} already asked to add ${m.givenName}`} lead="This request is waiting for your answer. Nothing is saved yet." back={back} shared={p}>
      <Compare request rows={childRows(p.form, p.joinName, m, [{ name: m.parentName, relationship: m.relationship }])} />
      <p>
        Answer it there, then book. What you typed here isn’t kept. <C />
      </p>
      {p.online ? null : <OfflineBox />}
      <div className="af-foot">
        {p.busy ? null : (
          <button className="btn btn-primary" type="button" onClick={() => p.onRequest(m.id)}>
            Open the request
          </button>
        )}
      </div>
      <Other
        summary="This is a different child"
        text="The request stays in Child links. Answer it there too."
        label="Save as a new client"
        shared={p}
        onPress={() => p.onDifferent([m.id])}
      />
    </Frame>
  );
}

// ---- the contact (§3.2) ----

function ContactList({ items, onCompare, ...p }: MatchProps & { items: readonly MatchedContact[]; onCompare: (id: string) => void }) {
  return (
    <Frame title={`${firstOf(typedContact(p.form))} may be in your records more than once`} lead={LIST_LEAD} shared={p}>
      <ul className="af-rows">
        {items.map((c) => (
          <li key={c.id}>
            <h2>{c.name}</h2>
            <p>
              {c.hasAccount ? 'Has a portal account' : 'No portal account yet'}.{c.clients.length > 0 ? ` ${c.clients.length === 1 ? 'Client' : 'Clients'}: ${c.clients.map(shortChild).join(', ')}` : ''}
            </p>
            <CompareButton who={c.name} onPress={() => onCompare(c.id)} />
          </li>
        ))}
      </ul>
      {p.online ? null : <OfflineBox />}
      <Other
        summary="None of these is the contact"
        text={differentContactText(items.find((c) => c.sameEmail && c.hasAccount) ?? items.find((c) => c.sameEmail) ?? items[0]!)}
        label="Save as a new contact"
        shared={p}
        onPress={() => p.onDifferent(items.map((c) => c.id))}
      />
    </Frame>
  );
}

const shortChild = (c: MatchedContact['clients'][number]): string => `${c.firstName} ${c.initial}.`;

function contactRows(form: FamilyForm, c: MatchedContact, client: ClientRef | null): Row[] {
  const name = typedContact(form);
  const email = form.noEmail ? '' : cleanEmail(form.email);
  const phone = storedPhone(form.phone);
  const row = (label: string, typed: ReactNode, same: boolean): Row[] => (typed ? [[label, typed, same ? typed : 'Different', same]] : []);
  return [
    ['Contact', name, c.name, sameText(name, c.name)],
    ...row('Email', email && <EmailText email={email} />, c.sameEmail),
    ...row('Phone', phone && everydayPhone(phone), c.samePhone),
    ['Client', client ? client.first : typedChild(form), c.clients.length > 0 ? c.clients.map(shortChild).join(', ') : 'None', client !== null && c.alreadyLinked],
  ];
}

/** AF-38, AF-39: someone else with the same email or phone, such as the other parent. */
function DifferentPerson({ c, ...p }: MatchProps & { c: MatchedContact }) {
  return <Other summary="This is a different person" text={differentContactText(c)} label="Save as a new contact" shared={p} onPress={() => p.onDifferent([c.id])} />;
}

/** AF-37 to AF-39. For an account, adding a child needs the check of §5. */
function ContactMatch({ c, back, ...p }: MatchProps & Back & { c: MatchedContact }) {
  const [ticked, setTicked] = useState(false);
  const [missed, setMissed] = useState(false);
  const contact = firstOf(c.name);
  const child = p.client?.first ?? cleanText(p.form.given);
  const needsTick = c.hasAccount && !ticked && (missed || p.askCheck);
  // Nobody to add here, with or without an account, so no check either: someone else with the same phone or email who
  // is already in this client's family, or who can't be the client's own contact because the name is another (§5.34).
  const nobody = (p.client !== null && c.alreadyLinked) || !canBeOwnContact(p.form, c);
  useEffect(() => {
    if (p.askCheck) document.getElementById(CHECK_BOX)?.focus();
  }, [p.askCheck]);

  function add() {
    if (c.hasAccount && !ticked) {
      setMissed(true);
      document.getElementById(CHECK_BOX)?.focus();
      return;
    }
    p.onContact(c, c.hasAccount);
  }

  return (
    <Frame
      title={c.hasAccount && !nobody ? `${contact} has a portal account` : `${firstOf(typedContact(p.form))} may already be in your records`}
      lead={COMPARE}
      back={back}
      shared={p}
    >
      <Compare rows={contactRows(p.form, c, p.client)} />
      {nobody ? null : c.hasAccount ? (
        <CheckParent
          contact={c}
          child={child}
          relationship={p.form.relationship}
          ticked={ticked}
          error={needsTick ? notTickedText(p.form.relationship) : null}
          onTick={(on) => {
            setTicked(on);
            setMissed(false);
          }}
        />
      ) : (
        <p>
          The email and phone on record stay as they are. <C />
        </p>
      )}
      {nobody ? null : (
        <p>
          {savedAsText(c.name, child, p.form.relationship)} <C />
        </p>
      )}
      <Foot online={p.online} toClient={p.toClient}>
        {nobody ? null : (
          <SaveButton act="contact" label={addToText(c.name, c.hasAccount, child, p.form.relationship)} busy={p.busy} online={p.online} onPress={add} />
        )}
        {c.hasAccount || p.busy
          ? null
          : c.clients.map((x) => (
              <a className="btn btn-ghost" key={x.clientId} href={`/staff/clients/client?id=${x.clientId}`}>
                Open {possessive(x.firstName)} page
              </a>
            ))}
      </Foot>
      <DifferentPerson {...p} c={c} />
    </Frame>
  );
}

/** AF-34: a client on record is linked to an account only by that parent's own request (SKILL.md §3.22). `children`: "This is a different person", when a match is on screen. */
export function ContactHeld({ client, contact, back, onUse, children, ...p }: MatchShared & Back & { client: ClientRef; contact: string; onUse: () => void; children?: ReactNode }) {
  const name = firstOf(contact);
  return (
    <Frame title={`${name} has a portal account`} lead={`${client.first} is already in your records, so ${name} has to ask for the link first.`} back={back} shared={p}>
      <p>
        Ask {name} to add {client.first} in My children. Then link them in Child links. Nothing is saved yet. <C />
      </p>
      <Foot online={p.online} toClient={p.toClient || client.inactive || client.contacts === 0}>
        <button className="btn btn-primary" type="button" onClick={onUse}>
          Use {client.first} without adding {name}
        </button>
      </Foot>
      {children}
    </Frame>
  );
}
