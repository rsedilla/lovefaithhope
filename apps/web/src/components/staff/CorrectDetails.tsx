'use client';

import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { api } from '@/api/client';
import { problemOf } from '@/lib/auth';
import { possessive } from '@/lib/booking';
import { firstOf } from '@/lib/children';
import type { ClientProfile, FamilyMember } from '@/lib/clients';
import {
  EMPTY_FAMILY,
  type FamilyError,
  type FamilyForm,
  type Group,
  afterLeaving,
  birthYmd,
  checkFamily,
  checkGroup,
  cleanText,
  datedFrom,
  everydayPhone,
  familyAnswer,
  familyErrorsFromApi,
  nameError,
  phoneError,
  storedPhone,
} from '@/lib/families';
import { attemptKeys } from '@/lib/parent-booking';
import { Flag } from '../Flag';
import { SendButton } from '../portal/ChildForm';
import { useOnline } from '../portal/parts';
import { BirthBoxes, PhoneBox, TextBox, Trouble, useAfterPress } from './FamilyFields';
import { DialogBox, OfflineBox } from './RecordSession';
import { Dialog, LoadError, Skeleton, leaveIfSignedOut } from './ScheduleParts';

// Corrections on a client's page (design/add-family/spec.md §6; ADR 0054; SKILL.md §5.34): the client's name and birth
// date, and the name and phone of a contact without an account. Office only. Each save carries the version she saw: when
// someone else saved meanwhile, nothing is saved and the boxes show the latest. No email goes out. What she types stays
// in this dialog's memory (§9.9).

const SAVING = { label: 'Saving…', spoken: 'Saving.' };

type Shown = Partial<Record<Group, FamilyError | null>>;
type Saving = { kind: 'unsure' | 'refused' | 'changed'; n: number } | null;

/** What both dialogs share: the boxes, their errors, and one key for each set of answers. */
function useCorrection(start: FamilyForm, check: (f: FamilyForm) => FamilyError[]) {
  const [form, setForm] = useState(start);
  const [shown, setShown] = useState<Shown>({});
  const [problem, setProblem] = useState<Saving>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const later = useAfterPress();
  return {
    form,
    shown,
    problem,
    busy,
    stale,
    keys,
    setBusy,
    setStale,
    textOf: (g: Group): string | null => shown[g]?.text ?? null,
    set: (part: Partial<FamilyForm>) => setForm((f) => ({ ...f, ...part })),
    reset: (f: FamilyForm) => {
      setForm(f);
      setShown({});
    },
    leaveBox: (g: Group) => later(() => setShown((s) => ({ ...s, [g]: afterLeaving(checkGroup(form, 'family', g), s[g], check(form).find((e) => e.group === g)) }))),
    tell: (kind: 'unsure' | 'refused' | 'changed' | null) => setProblem((p) => (kind ? { kind, n: (p?.n ?? 0) + 1 } : null)),
    /** Shows the errors at their boxes and goes to the first. */
    show: (list: readonly FamilyError[]) => {
      setShown(Object.fromEntries(list.map((e) => [e.group, e])));
      const first = list[0];
      if (first) window.setTimeout(() => document.getElementById(`ac-${first.part ?? first.group}`)?.focus(), 0);
    },
  };
}

type Correction = ReturnType<typeof useCorrection>;

/** The boxes, then what happened, then Save and Close. */
function Boxes({ c, online, onSave, onClose, children }: { c: Correction; online: boolean; onSave: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <form
      className="dlg-form af-form"
      noValidate
      autoComplete="off"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSave();
      }}
    >
      {c.problem?.kind === 'changed' ? (
        <DialogBox key={c.problem.n} title="These details just changed">
          <p>They were changed a moment ago, maybe in another tab. Yours weren’t saved. The boxes now show the latest.</p>
        </DialogBox>
      ) : null}
      {children}
      <p>The change log keeps your name and the time.</p>
      {online ? null : <OfflineBox />}
      {c.problem && c.problem.kind !== 'changed' ? <Trouble key={c.problem.n} kind={c.problem.kind} busy={c.busy || !online} onRetry={onSave} /> : null}
      <div className="dlg-actions">
        <SendButton label="Save" busy={c.busy} online={online} working={SAVING} />
        <button className="btn btn-ghost" type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </form>
  );
}

// ---- the client's name and birth date (AF-80) ----

function clientForm(p: ClientProfile): FamilyForm {
  return { ...EMPTY_FAMILY, given: p.onFile?.givenName ?? '', family: p.onFile?.familyName ?? '', ...datedFrom(p.dateOfBirth) };
}

const checkClient = (f: FamilyForm): FamilyError[] => checkFamily(f, 'child').filter((e) => e.group !== 'relationship');

export interface CorrectedClient {
  readonly first: string;
  readonly nameChanged: boolean;
  /** Booked sessions the new birth date no longer allows. */
  readonly outside: number;
}

export function ClientDialog({ client, onClose, onSaved }: { client: ClientProfile; onClose: (stale: boolean) => void; onSaved: (saved: CorrectedClient) => void }) {
  const [file, setFile] = useState(client);
  const c = useCorrection(clientForm(client), checkClient);
  const online = useOnline();
  const { form } = c;
  const path = { clientId: client.clientId };

  /** Someone else saved first: show what is on file now (AF-90). */
  async function readAgain() {
    const { data, response } = await api.GET('/api/v1/staff/clients/{clientId}', { params: { path } });
    if (leaveIfSignedOut(response.status)) return;
    if (!data?.onFile) return c.tell('refused');
    setFile(data);
    c.reset(clientForm(data));
    c.tell('changed');
  }

  async function save() {
    if (c.busy || !online || !file.onFile) return;
    c.tell(null);
    const list = checkClient(form);
    c.show(list);
    if (list.length > 0) return;
    const details = { givenName: cleanText(form.given), familyName: cleanText(form.family), dateOfBirth: birthYmd(form) };
    const nameChanged = details.givenName !== file.onFile.givenName || details.familyName !== file.onFile.familyName;
    if (!nameChanged && details.dateOfBirth === file.dateOfBirth) return onClose(c.stale);
    const body = { ...details, version: file.onFile.version };
    c.setBusy(true);
    try {
      const { data, error, response } = await api.PUT('/api/v1/staff/clients/{clientId}/details', {
        params: { path, header: { 'Idempotency-Key': c.keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) return onSaved({ first: file.onFile.nickname ?? details.givenName, nameChanged, outside: data.outsideAge.length });
      const p = problemOf(error);
      const answer = familyAnswer(response.status, p?.code);
      c.setStale(true);
      if (answer === 'unsure') return c.tell('unsure');
      c.keys.settle();
      if (answer === 'same') return onClose(true);
      if (answer === 'changed') return await readAgain();
      const wrong = answer === 'field' ? familyErrorsFromApi(p?.errors ?? [], form, 'child') : [];
      if (wrong.length > 0) c.show(wrong);
      else c.tell('refused');
    } catch {
      c.setStale(true);
      c.tell('unsure');
    } finally {
      c.setBusy(false);
    }
  }

  return (
    <Dialog title={`Edit ${possessive(client.firstName)} name and birth date`} onClose={() => onClose(c.stale)}>
      <Boxes c={c} online={online} onSave={() => void save()} onClose={() => onClose(c.stale)}>
        <TextBox
          id="ac-given"
          label="First name"
          hint="All given names, like Maria Lia. No middle name."
          error={c.textOf('given')}
          value={form.given}
          onChange={(given) => c.set({ given })}
          onLeave={() => c.leaveBox('given')}
        />
        <TextBox id="ac-family" label="Family name" error={c.textOf('family')} value={form.family} onChange={(family) => c.set({ family })} onLeave={() => c.leaveBox('family')} />
        <BirthBoxes idp="ac" error={c.shown.birth ?? null} value={form} onChange={(part, v) => c.set({ [part]: v })} onLeave={() => c.leaveBox('birth')} />
      </Boxes>
    </Dialog>
  );
}

// ---- a contact's name and phone (AF-85) ----

interface OnFile {
  readonly name: string;
  readonly phone: string | null;
  readonly hasEmail: boolean;
  readonly version: string;
  /** A client's own contact (a confirmed self link): the name changes only on the client's details (ADR 0055 Decision 13). */
  readonly ownContact: boolean;
}
type Read = OnFile | 'account' | 'error' | 'signed_out';

/** Read when the dialog opens, and again after a conflict. The API logs each read (§10.5). */
async function readContact(guardianId: string): Promise<Read> {
  const { data, response } = await api.GET('/api/v1/staff/guardians/{guardianId}/contact', { params: { path: { guardianId } } });
  if (leaveIfSignedOut(response.status)) return 'signed_out';
  if (!data) return 'error';
  return data.hasAccount
    ? 'account'
    : { name: data.name, phone: data.phone ?? null, hasEmail: Boolean(data.email), version: data.version, ownContact: data.ownContact };
}

const contactForm = (f: OnFile): FamilyForm => ({ ...EMPTY_FAMILY, contact: f.name, phone: f.phone ? everydayPhone(f.phone) : '' });
/** AF-87. */
const keepPhone = (name: string): string => `${name} has no email on file, so keep a phone number.`;
/** A client's own contact: one name, corrected with the client's (ADR 0055 Decision 13). NEEDS CLINIC APPROVAL. */
const OWN_NAME = 'Correct the name on the client’s details; it changes both.';

export function ContactDialog({ g, onClose, onSaved }: { g: FamilyMember; onClose: (stale: boolean) => void; onSaved: (name: string) => void }) {
  const { guardianId } = g;
  const name = firstOf(g.name);
  const [file, setFile] = useState<Read | 'loading'>('loading');
  const [tick, setTick] = useState(0);
  /** A save was tried: the page behind may be out of date, however this closes. */
  const [tried, setTried] = useState(false);

  useEffect(() => {
    let live = true;
    void readContact(guardianId)
      .catch((): Read => 'error')
      .then((f) => live && setFile(f));
    return () => {
      live = false;
    };
  }, [guardianId, tick]);

  const close = () => onClose(tried || file === 'account');
  return (
    <Dialog title={`Edit ${possessive(name)} name and phone`} onClose={close}>
      {file === 'account' ? (
        <>
          <DialogBox icon="info" title={`${name} now has a portal account`}>
            <p>
              You can’t change {possessive(name)} name or phone here any more. Nothing was changed just now. <Flag kind="clinic" note="wording" />
            </p>
          </DialogBox>
          <div className="dlg-actions">
            <button className="btn btn-ghost" type="button" onClick={close}>
              Close
            </button>
          </div>
        </>
      ) : null}
      {file === 'loading' ? <Skeleton label="Loading the name and phone." /> : null}
      {file === 'error' ? (
        <LoadError
          title="The name and phone didn’t load"
          text="Nothing was changed. Check the connection, then try again."
          onRetry={() => {
            setFile('loading');
            setTick((t) => t + 1);
          }}
        />
      ) : null}
      {typeof file === 'object' ? <ContactForm guardianId={guardianId} first={name} start={file} onTried={() => setTried(true)} onAccount={() => setFile('account')} onClose={close} onSaved={onSaved} /> : null}
    </Dialog>
  );
}

function ContactForm({
  guardianId,
  first,
  start,
  onTried,
  onAccount,
  onClose,
  onSaved,
}: {
  guardianId: string;
  first: string;
  start: OnFile;
  onTried: () => void;
  onAccount: () => void;
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const [file, setFile] = useState(start);
  const check = (f: FamilyForm): FamilyError[] =>
    [file.ownContact ? null : nameError('contact', f.contact), phoneError(f.phone, file.hasEmail ? null : keepPhone(first))].filter((e) => e !== null);
  const c = useCorrection(contactForm(start), check);
  const online = useOnline();
  const { form } = c;

  /** Someone else saved first: show what is on file now (AF-90). */
  async function readAgain() {
    const latest = await readContact(guardianId);
    if (latest === 'account') return onAccount();
    if (latest === 'error') return c.tell('refused');
    if (latest === 'signed_out') return;
    setFile(latest);
    c.reset(contactForm(latest));
    c.tell('changed');
  }

  async function save() {
    if (c.busy || !online) return;
    c.tell(null);
    const phone = storedPhone(form.phone) || null;
    const list = check(form);
    c.show(list);
    if (list.length > 0) return;
    const body = { name: file.ownContact ? file.name : cleanText(form.contact), phone, version: file.version };
    if (body.name === file.name && phone === file.phone) return onClose();
    c.setBusy(true);
    try {
      const { data, error, response } = await api.PUT('/api/v1/staff/guardians/{guardianId}/contact', {
        params: { path: { guardianId }, header: { 'Idempotency-Key': c.keys.keyFor(JSON.stringify(body)) } },
        body,
      });
      if (leaveIfSignedOut(response.status)) return;
      if (data) return onSaved(body.name);
      const p = problemOf(error);
      const answer = familyAnswer(response.status, p?.code);
      onTried();
      if (answer === 'unsure') return c.tell('unsure');
      c.keys.settle();
      if (answer === 'same') return onClose();
      if (answer === 'account') return onAccount();
      if (answer === 'changed' || answer === 'own_contact') return await readAgain(); // own_contact: the name box goes
      const noWay = phoneError('', keepPhone(first))!;
      const wrong = answer !== 'field' ? [] : p?.errors?.some((e) => e.code === 'emailOrPhone') ? [noWay] : familyErrorsFromApi(p?.errors ?? [], form, 'contact');
      if (wrong.length > 0) c.show(wrong);
      else c.tell('refused');
    } catch {
      onTried();
      c.tell('unsure');
    } finally {
      c.setBusy(false);
    }
  }

  return (
    <Boxes c={c} online={online} onSave={() => void save()} onClose={onClose}>
      {file.ownContact ? (
        <div className="field" id="ac-contact-own">
          <p>
            Contact’s full name: <b>{file.name}</b>
          </p>
          <p className="hint">
            {OWN_NAME} <Flag kind="clinic" note="wording" />
          </p>
        </div>
      ) : (
        <TextBox
          id="ac-contact"
          label="Contact’s full name"
          error={c.textOf('contact')}
          value={form.contact}
          onChange={(contact) => c.set({ contact })}
          onLeave={() => c.leaveBox('contact')}
        />
      )}
      <PhoneBox id="ac-phone" optional={file.hasEmail} error={c.textOf('phone')} value={form.phone} onChange={(phone) => c.set({ phone })} onLeave={() => c.leaveBox('phone')} />
      {c.textOf('phone') === keepPhone(first) ? (
        <p>
          <Flag kind="clinic" note="wording" />
        </p>
      ) : null}
    </Boxes>
  );
}
