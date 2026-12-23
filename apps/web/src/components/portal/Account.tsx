'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf, retryAt, clockTime } from '@/lib/auth';
import {
  type AccountDetails,
  type ChangeAnswer,
  type FieldProblem,
  EMAIL_CODE_MINUTES,
  NAME_MAX,
  WRONG_PASSWORD,
  changeAnswer,
  isEmailCode,
  nameProblem,
  phoneProblems,
  summaryTitle,
} from '@/lib/account-details';
import { everydayPhone, storedPhone } from '@/lib/families';
import { attemptKeys } from '@/lib/parent-booking';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { AppShell, ShellLoading } from '../account/AppShell';
import { PasswordField, TextField } from '../account/Fields';
import { usePrivatePage } from '../account/PrivateGuard';
import { EmailText } from '../staff/FamilyFields';
import { leaveIfSignedOut } from '../staff/ScheduleParts';
import { SendButton } from './ChildForm';
import { BackLink, Notice, useOnline, useTitle } from './parts';

// Account, option B (design/account-details-and-links/mockup.html b_p_*; ADR 0055 Decisions 1-5, 10, 13, 15; SKILL.md
// §3.17-3.19): Name, Phone and Email, each with its own Change and its own page. The parent is found by the session; no
// ID is in any address. What is typed stays in this page's memory only and is never stored on the device (§1.6, §9.9);
// the tab titles name nobody. The pages are not for the live site until §16.90 is answered (the flag on each page).

const ACCOUNT = '/portal/account';
const SAVING = { label: 'Saving…', spoken: 'Saving.' };
const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** The message on Account after a change, in memory between two pages of the app only. Shown once. */
type Done = { kind: 'name' | 'phone' | 'email' };
let done: Done | null = null;

const Words = () => <Flag kind="clinic" note="wording, K5" />;
const NotLive = () => <Flag kind="open" note="§16.90" />;

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ready'; data: AccountDetails };

function useDetails(): { load: Load; retry: () => void } {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    void api
      .GET('/api/v1/portal/account')
      .then(({ data, response }) => {
        if (!live || leaveIfSignedOut(response.status)) return;
        setLoad(data ? { state: 'ready', data } : { state: 'error' });
      })
      .catch(() => live && setLoad({ state: 'error' }));
    return () => {
      live = false;
    };
  }, [tries]);
  return {
    load,
    retry: () => {
      setLoad({ state: 'loading' });
      setTries((n) => n + 1);
    },
  };
}

function useHeading(): React.RefObject<HTMLHeadingElement | null> {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return ref;
}

function Loading() {
  return (
    <div className="cl-stack ad-narrow">
      <p className="sr" role="status">
        Loading.
      </p>
      <div className="card" aria-hidden="true">
        <span className="skel" />
        <span className="skel" />
        <span className="skel" />
      </div>
    </div>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <Notice kind="alert" title="Your details didn’t load">
      <p>Check your connection, then try again.</p>
      <p>
        <button className="btn btn-tonal btn-sm" type="button" onClick={onRetry}>
          Try again
        </button>
      </p>
    </Notice>
  );
}

function Head({ title, lead, back }: { title: string; lead?: ReactNode; back?: boolean }) {
  const ref = useHeading();
  return (
    <>
      {back ? <BackLink href={ACCOUNT}>Account</BackLink> : null}
      <div className="phead mc-head">
        <div>
          <h1 tabIndex={-1} ref={ref}>
            {title}
          </h1>
          {lead ? <p>{lead}</p> : null}
        </div>
      </div>
    </>
  );
}

/** The error summary: takes focus each time Save finds something; each line goes to its box. */
function Summary({ list, n, idOf }: { list: readonly FieldProblem[]; n: number; idOf: (f: FieldProblem['field']) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [n]);
  if (list.length === 0) return null;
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
              href={`#${idOf(e.field)}`}
              onClick={(ev) => {
                ev.preventDefault();
                document.getElementById(idOf(e.field))?.focus();
              }}
            >
              {e.text.replace(/\.$/, '')}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

const textOf = (list: readonly FieldProblem[], f: FieldProblem['field']): string | null => list.find((e) => e.field === f)?.text ?? null;

// ---- Account ----

export function AccountPage() {
  const session = usePrivatePage('portal');
  useTitle('Account');
  const { load, retry } = useDetails();
  const [just] = useState(() => {
    const d = done;
    done = null;
    return d;
  });
  if (!session) return <ShellLoading />;
  return (
    <AppShell kind="parent" active="account" session={session}>
      <Head title="Account" />
      {load.state === 'loading' ? <Loading /> : null}
      {load.state === 'error' ? <LoadFailed onRetry={retry} /> : null}
      {load.state === 'ready' ? <Details d={load.data} just={just} /> : null}
    </AppShell>
  );
}

function Row({ label, value, href, hidden }: { label: string; value: ReactNode; href: string | null; hidden: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {href ? (
        <dd className="ad-act">
          <a className="link-btn" href={href}>
            Change<span className="sr"> {hidden}</span>
          </a>
        </dd>
      ) : null}
    </div>
  );
}

function Details({ d, just }: { d: AccountDetails; just: Done | null }) {
  const changeable = d.linked && !d.ownContact;
  return (
    <div className="cl-stack ad-narrow">
      {just ? (
        <Notice kind="ok" title={just.kind === 'name' ? 'Your name is saved' : just.kind === 'phone' ? 'Your phone number is saved' : 'Your email is changed'}>
          {just.kind === 'email' ? (
            // The notice goes to the old address (SKILL.md §3.17), so the banner never says the new one was emailed.
            <p>
              <strong>
                You now sign in with <EmailText email={d.email} />.
              </strong>{' '}
              The clinic’s emails go there from now on. We also told your old email about the change. <Words />
            </p>
          ) : (
            <p>
              We emailed <EmailText email={d.email} /> to let you know. <Words />
            </p>
          )}
        </Notice>
      ) : null}
      <section className="card cl-card" aria-labelledby="ad-mine-h">
        <h2 id="ad-mine-h">Your details</h2>
        <p>
          The clinic uses these to know you and to reach you. <Words />
        </p>
        <dl className="cl-dl ad-dl">
          <Row label="Name" value={d.name} href={changeable ? `${ACCOUNT}/name` : null} hidden="your name" />
          {d.linked ? <Row label="Phone" value={d.phone ? everydayPhone(d.phone) : 'None on file'} href={changeable || d.ownContact ? `${ACCOUNT}/phone` : null} hidden="your phone number" /> : null}
          <Row label="Email" value={<EmailText email={d.email} />} href={`${ACCOUNT}/email`} hidden="your email" />
        </dl>
        {d.ownContact ? (
          <p>
            Your name is also the client’s name, so the clinic changes it. To change it, message or call the clinic. <Words />
          </p>
        ) : null}
        {!d.linked ? (
          <p>
            You can change your name and phone here once the clinic links your account to your family. <Words />
          </p>
        ) : null}
        <p>
          To change your child’s name or birth date, message or call the clinic. <Words />
        </p>
        <p>
          <NotLive />
        </p>
      </section>
    </div>
  );
}

// ---- shared by the three change pages ----

type Trouble = { kind: 'unsure' | 'refused' | 'locked'; until?: Date | null; n: number } | null;

/** `emailStep`: the two steps of Change your email have words of their own (design/account-details-and-links/email-change-review.md, 5 and 6). */
function TroubleBox({ t, onRetry, busy, what, emailStep }: { t: NonNullable<Trouble>; onRetry: () => void; busy: boolean; what: string; emailStep?: 1 | 2 }) {
  if (t.kind === 'locked') {
    return (
      <Notice kind="alert" icon="lock" title={emailStep === 2 ? 'Too many tries' : 'Too many wrong passwords'} focusKey={t.n}>
        <p>
          {t.until ? `You can try again at ${clockTime(t.until)}. ` : 'Please wait a few minutes, then try again. '}Your {what} hasn’t changed.
        </p>
      </Notice>
    );
  }
  if (t.kind === 'refused') {
    return (
      <Notice kind="alert" title="It wasn’t saved" focusKey={t.n}>
        <p>Nothing was changed. Check the details, then try again.</p>
      </Notice>
    );
  }
  if (emailStep === 1) {
    // Nothing is saved at this step, and the password box is empty again: the form's own button is the way on.
    return (
      <Notice kind="alert" icon="wifioff" title="We couldn’t tell if your request went through" focusKey={t.n}>
        <p>
          Check your connection. If an email with a code arrives, choose ‘I already have a code’. If not, type your password and press Send the code
          again. <Words />
        </p>
      </Notice>
    );
  }
  return (
    <Notice kind="alert" icon="wifioff" title="We couldn’t tell if it was saved" focusKey={t.n}>
      <p>{emailStep === 2 ? 'Check your connection, then try again. Your email won’t be changed twice.' : 'Check your connection, then try again. It won’t be changed twice.'}</p>
      <p>
        <button className="btn btn-primary btn-sm" type="button" aria-disabled={busy || undefined} onClick={onRetry}>
          Try again
        </button>
      </p>
    </Notice>
  );
}

/** True from a cool-down answer until the time it gave (or five minutes when it gave none); then Save works again. */
function useLocked(t: Trouble): boolean {
  const [over, setOver] = useState<Trouble>(null);
  useEffect(() => {
    if (t?.kind !== 'locked') return;
    const wait = t.until ? t.until.getTime() - Date.now() : 5 * 60_000;
    const timer = window.setTimeout(() => setOver(t), Math.max(0, wait));
    return () => window.clearTimeout(timer);
  }, [t]);
  return t?.kind === 'locked' && over !== t;
}

function OfflineLine() {
  return (
    <p className="ad-offline">
      <Icon name="wifioff" />
      <span>You’re offline. Save works again when you’re back online.</span>
    </p>
  );
}

function Actions({ label, busy, online, locked }: { label: string; busy: boolean; online: boolean; locked?: boolean }) {
  return (
    <div className="ad-actions">
      {locked ? (
        <button className="btn" type="button" aria-disabled="true">
          {label}
        </button>
      ) : (
        <SendButton label={label} busy={busy} online={online} working={SAVING} />
      )}
      <a className="btn btn-ghost" href={ACCOUNT}>
        Cancel
      </a>
    </div>
  );
}

// ---- Change your name ----

export function ChangeNamePage() {
  const session = usePrivatePage('portal');
  useTitle('Change your name');
  const { load, retry } = useDetails();
  if (!session) return <ShellLoading />;
  return (
    <AppShell kind="parent" active="account" session={session}>
      <Head back title="Change your name" lead="The name the clinic knows you by." />
      {load.state === 'loading' ? <Loading /> : null}
      {load.state === 'error' ? <LoadFailed onRetry={retry} /> : null}
      {load.state === 'ready' ? <NameForm d={load.data} /> : null}
    </AppShell>
  );
}

function NameForm({ d }: { d: AccountDetails }) {
  const router = useRouter();
  const online = useOnline();
  const [name, setName] = useState(d.name);
  const [errors, setErrors] = useState<{ list: FieldProblem[]; n: number }>({ list: [], n: 0 });
  const [trouble, setTrouble] = useState<Trouble>(null);
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  if (!d.linked || d.ownContact) return <CantHere ownContact={d.ownContact} />;

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (busy || !online) return;
    const problem = nameProblem(name);
    setErrors((x) => ({ list: problem ? [problem] : [], n: x.n + 1 }));
    if (problem) return;
    const fullName = name.trim().replace(/\s+/g, ' ');
    if (fullName === d.name) {
      router.push(ACCOUNT);
      return;
    }
    setBusy(true);
    setTrouble(null);
    try {
      const { data, error, response } = await api.PUT('/api/v1/portal/account/name', {
        params: { header: { 'Idempotency-Key': keys.keyFor(fullName) } },
        body: { fullName },
      });
      if (leaveIfSignedOut(response.status)) return;
      const answer: ChangeAnswer = data ? 'ok' : changeAnswer(response.status, problemOf(error)?.code);
      if (answer === 'unsure') return setTrouble((t) => ({ kind: 'unsure', n: (t?.n ?? 0) + 1 }));
      keys.settle();
      if (answer === 'ok') {
        done = { kind: 'name' };
        router.push(ACCOUNT);
        return;
      }
      if (answer === 'fields') {
        setErrors((x) => ({ list: [{ field: 'name', text: 'Check your name: use letters, spaces and marks like - and ’.' }], n: x.n + 1 }));
        return;
      }
      setTrouble((t) => ({ kind: 'refused', n: (t?.n ?? 0) + 1 }));
    } catch {
      setTrouble((t) => ({ kind: 'unsure', n: (t?.n ?? 0) + 1 }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="cl-stack ad-narrow" noValidate onSubmit={(e) => void save(e)}>
      <Summary list={errors.list} n={errors.n} idOf={() => 'ad-name'} />
      {trouble ? <TroubleBox t={trouble} busy={busy} onRetry={() => void save()} what="name" /> : null}
      <section className="card cl-card">
        <TextField
          id="ad-name"
          label="Full name"
          hint="Your child’s name doesn’t change."
          autoComplete="name"
          autoCapitalize="words"
          maxLength={NAME_MAX + 20}
          value={name}
          error={textOf(errors.list, 'name')}
          onChange={setName}
        />
        {online ? null : <OfflineLine />}
        <Actions label="Save name" busy={busy} online={online} />
        <p>
          We’ll email you that your name changed. <Words /> <NotLive />
        </p>
      </section>
    </form>
  );
}

/** An adult who is their own contact, or an account not linked yet: the name or phone isn't changed here. */
function CantHere({ ownContact }: { ownContact: boolean }) {
  return (
    <div className="cl-stack ad-narrow">
      <Notice kind="info" title={ownContact ? 'The clinic changes this name' : 'Not yet'}>
        <p>
          {ownContact
            ? 'Your name is also the client’s name. To change it, message or call the clinic.'
            : 'You can change your name and phone here once the clinic links your account to your family.'}{' '}
          <Words />
        </p>
        <p>
          <a className="btn btn-primary btn-sm" href={ACCOUNT}>
            Back to Account
          </a>
        </p>
      </Notice>
    </div>
  );
}

// ---- Change your phone number ----

export function ChangePhonePage() {
  const session = usePrivatePage('portal');
  useTitle('Change your phone number');
  const { load, retry } = useDetails();
  if (!session) return <ShellLoading />;
  return (
    <AppShell kind="parent" active="account" session={session}>
      <Head
        back
        title="Change your phone number"
        lead={
          <>
            The clinic calls this number. It may also use it to check that it’s really you. <Words />
          </>
        }
      />
      {load.state === 'loading' ? <Loading /> : null}
      {load.state === 'error' ? <LoadFailed onRetry={retry} /> : null}
      {load.state === 'ready' ? (load.data.linked ? <PhoneForm d={load.data} /> : <CantHere ownContact={false} />) : null}
    </AppShell>
  );
}

const PHONE_ID = { phone: 'ad-phone', password: 'ad-password' } as Record<FieldProblem['field'], string>;

function PhoneForm({ d }: { d: AccountDetails }) {
  const router = useRouter();
  const online = useOnline();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ list: FieldProblem[]; n: number }>({ list: [], n: 0 });
  const [trouble, setTrouble] = useState<Trouble>(null);
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => attemptKeys(() => crypto.randomUUID()));
  const locked = useLocked(trouble);

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (busy || !online || locked) return;
    const list = phoneProblems(phone, password);
    setErrors((x) => ({ list, n: x.n + 1 }));
    if (list.length > 0) return;
    const stored = storedPhone(phone.trim());
    setBusy(true);
    setTrouble(null);
    try {
      // The key follows the number only: a retry of the same number is the same change (§11.5), and the password
      // never goes into anything kept (case 14).
      const { data, error, response } = await api.PUT('/api/v1/portal/account/phone', {
        params: { header: { 'Idempotency-Key': keys.keyFor(stored) } },
        body: { phone: stored, currentPassword: password },
      });
      if (leaveIfSignedOut(response.status)) return;
      const answer: ChangeAnswer = data ? 'ok' : changeAnswer(response.status, problemOf(error)?.code);
      if (answer === 'unsure') return setTrouble((t) => ({ kind: 'unsure', n: (t?.n ?? 0) + 1 }));
      if (answer === 'ok') {
        keys.settle();
        done = { kind: 'phone' };
        router.push(ACCOUNT);
        return;
      }
      if (answer === 'locked') {
        setPassword('');
        return setTrouble((t) => ({ kind: 'locked', until: retryAt(response), n: (t?.n ?? 0) + 1 }));
      }
      if (answer === 'password') {
        setPassword('');
        setErrors((x) => ({ list: [{ field: 'password', text: WRONG_PASSWORD }], n: x.n + 1 }));
        return;
      }
      keys.settle();
      if (answer === 'fields') {
        const fields = (problemOf(error)?.errors ?? []).map((f) => f.field);
        setErrors((x) => ({ list: fields.includes('phone') || fields.length === 0 ? [{ field: 'phone', text: 'Type a phone number like 0917 000 0000.' }] : [], n: x.n + 1 }));
        return;
      }
      setTrouble((t) => ({ kind: 'refused', n: (t?.n ?? 0) + 1 }));
    } catch {
      setTrouble((t) => ({ kind: 'unsure', n: (t?.n ?? 0) + 1 }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="cl-stack ad-narrow" noValidate onSubmit={(e) => void save(e)}>
      <Summary list={errors.list} n={errors.n} idOf={(f) => PHONE_ID[f]} />
      {trouble ? <TroubleBox t={trouble} busy={busy} onRetry={() => void save()} what="phone number" /> : null}
      <section className="card cl-card">
        <TextField
          id="ad-phone"
          label="New phone number"
          hint="Like 0917 000 0000. For a number outside the Philippines, start with +."
          type="text"
          inputMode="numeric"
          autoComplete="tel"
          value={phone}
          disabled={locked}
          error={textOf(errors.list, 'phone')}
          onChange={setPhone}
        />
        <PasswordField
          id="ad-password"
          label="Your password"
          hint="We ask for it again to keep your child’s details safe."
          autoComplete="current-password"
          value={password}
          disabled={locked}
          error={textOf(errors.list, 'password')}
          onChange={setPassword}
        />
        <p>
          <a className="link-btn" href="/forgot-password">
            Forgot your password?
          </a>
        </p>
        {online ? null : <OfflineLine />}
        <Actions label="Save phone number" busy={busy} online={online} locked={locked} />
        <p>
          We’ll email <EmailText email={d.email} /> that it changed. The clinic sees the day you changed it. <Words /> <NotLive />
        </p>
      </section>
    </form>
  );
}

// ---- Change your email (the existing §3.17 flow, ADR 0055 Decision 15) ----

export function ChangeEmailPage() {
  const session = usePrivatePage('portal');
  useTitle('Change your email');
  const { load, retry } = useDetails();
  // Step 1 asks for the new email and the password; step 2 takes the code. The lead describes step 1 only.
  const [step, setStep] = useState<1 | 2>(1);
  if (!session) return <ShellLoading />;
  return (
    <AppShell kind="parent" active="account" session={session}>
      <Head back title="Change your email" lead={step === 1 ? 'This is the email you sign in with. The clinic’s emails go to it too.' : undefined} />
      {load.state === 'loading' ? <Loading /> : null}
      {load.state === 'error' ? <LoadFailed onRetry={retry} /> : null}
      {load.state === 'ready' ? <EmailForm d={load.data} step={step} onStep={setStep} /> : null}
    </AppShell>
  );
}

const EMAIL_ID = { email: 'ad-email', password: 'ad-password', code: 'ad-code' } as Record<FieldProblem['field'], string>;

/**
 * No line on these two steps says that a code or an email was sent, is on its way or will be sent to the new address:
 * the API answers the same and sends nothing when the address belongs to another account or the hourly limit is
 * reached (SKILL.md §3.18), so the page can't know (email-change-review.md, the correction note).
 */
function EmailForm({ d, step, onStep }: { d: AccountDetails; step: 1 | 2; onStep: (s: 1 | 2) => void }) {
  const router = useRouter();
  const online = useOnline();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ list: FieldProblem[]; n: number }>({ list: [], n: 0 });
  const [trouble, setTrouble] = useState<Trouble>(null);
  const [busy, setBusy] = useState(false);
  const locked = useLocked(trouble);
  const fail = (list: FieldProblem[]) => setErrors((x) => ({ list, n: x.n + 1 }));
  // The code step: focus goes to its box once it is on screen.
  useEffect(() => {
    if (step === 2) document.getElementById('ad-code')?.focus();
  }, [step]);
  /** `to`: the address just asked for, or null for "I already have a code" (the page holds no address then). */
  const openCodeStep = (to: string | null) => {
    setSentTo(to);
    setCode('');
    setTrouble(null);
    fail([]);
    onStep(2);
  };
  const backToStep1 = () => {
    setCode('');
    setTrouble(null);
    fail([]);
    onStep(1);
  };
  const troubled = (kind: 'unsure' | 'refused' | 'locked', until?: Date | null) => setTrouble((t) => ({ kind, until, n: (t?.n ?? 0) + 1 }));

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (busy || !online || locked) return;
    const next = email.trim();
    const list: FieldProblem[] = [];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) list.push({ field: 'email', text: 'Type a full email address, like name@example.com.' });
    else if (next.toLowerCase() === d.email.toLowerCase()) list.push({ field: 'email', text: 'This is already your email.' });
    if (password === '') list.push({ field: 'password', text: 'Type your password.' });
    fail(list);
    if (list.length > 0) return;
    setBusy(true);
    setTrouble(null);
    try {
      const { error, response } = await api.POST('/api/v1/auth/email', { body: { newEmail: next, currentPassword: password }, headers: JSON_HEADERS });
      if (leaveIfSignedOut(response.status)) return;
      setPassword('');
      if (response.status === 202) {
        openCodeStep(next);
        return;
      }
      const answer = changeAnswer(response.status, problemOf(error)?.code);
      if (answer === 'locked') return troubled('locked', retryAt(response));
      if (answer === 'password') return fail([{ field: 'password', text: WRONG_PASSWORD }]);
      if (answer === 'fields') return fail([{ field: 'email', text: 'Type a full email address, like name@example.com.' }]);
      troubled(answer === 'unsure' ? 'unsure' : 'refused');
    } catch {
      troubled('unsure');
    } finally {
      setBusy(false);
    }
  }

  async function confirm(e?: FormEvent) {
    e?.preventDefault();
    if (busy || !online || locked) return;
    const typed = code.replace(/\s/g, '');
    if (typed === '') return fail([{ field: 'code', text: 'Type the code from the email.' }]);
    // A code of the wrong length is not sent: it would use up one of the code's few tries (SKILL.md §3.6).
    if (!isEmailCode(typed)) return fail([{ field: 'code', text: 'The code has 6 digits. Check it and type it again.' }]);
    fail([]);
    setBusy(true);
    setTrouble(null);
    try {
      const { error, response } = await api.POST('/api/v1/auth/email/confirm', { body: { code: typed }, headers: JSON_HEADERS });
      if (leaveIfSignedOut(response.status)) return;
      if (response.status === 204) {
        done = { kind: 'email' };
        router.push(ACCOUNT);
        return;
      }
      const p = problemOf(error);
      if (response.status === 429) return troubled('locked', retryAt(response));
      if (p?.code === 'email_unavailable') {
        setCode('');
        onStep(1);
        return fail([{ field: 'email', text: 'That email can’t be used. Please choose another.' }]);
      }
      if (response.status === 400) {
        return fail([{ field: 'code', text: 'That code isn’t right, or it has run out. Check it and type it again, or ask for a new one.' }]);
      }
      troubled(response.status >= 500 ? 'unsure' : 'refused');
    } catch {
      troubled('unsure');
    } finally {
      setBusy(false);
    }
  }

  if (step === 2) {
    return (
      <form className="cl-stack ad-narrow" noValidate onSubmit={(e) => void confirm(e)}>
        <Summary list={errors.list} n={errors.n} idOf={(f) => EMAIL_ID[f]} />
        {trouble ? <TroubleBox t={trouble} busy={busy} onRetry={() => void confirm()} what="email" emailStep={2} /> : null}
        <section className="card cl-card">
          {sentTo ? (
            <Notice kind="info" icon="mail" title="Check your email">
              <p>
                <strong>
                  Look in <EmailText email={sentTo} /> for a 6-digit code, then type it here.
                </strong>{' '}
                Your email changes only once you type the code. <Words />
              </p>
            </Notice>
          ) : (
            <Notice kind="info" icon="mail" title="Check your email">
              <p>
                <strong>Type the 6-digit code you have.</strong> Your email changes only once you type it here. <Words />
              </p>
            </Notice>
          )}
          <TextField
            id="ad-code"
            label="6-digit code from the email"
            hint={`It works for ${EMAIL_CODE_MINUTES} minutes.`}
            autoComplete="one-time-code"
            inputMode="numeric"
            className="code"
            value={code}
            disabled={locked}
            error={textOf(errors.list, 'code')}
            onChange={setCode}
          />
          <p>
            <strong>No email after a few minutes?</strong> Check your spam folder and the spelling of the address. An address that another
            account already uses can’t get a code. You can go back and try a different email. <Words />
          </p>
          {online ? null : <OfflineLine />}
          <Actions label="Change my email" busy={busy} online={online} locked={locked} />
          <p>
            <strong>Changed your mind?</strong> Press Cancel. Your email stays <EmailText email={d.email} />. <Words />
          </p>
          <p>
            <button className="link-btn" type="button" onClick={backToStep1}>
              Ask for a new code or use a different email
            </button>
          </p>
        </section>
      </form>
    );
  }

  return (
    <form className="cl-stack ad-narrow" noValidate onSubmit={(e) => void send(e)}>
      <Summary list={errors.list} n={errors.n} idOf={(f) => EMAIL_ID[f]} />
      {trouble ? <TroubleBox t={trouble} busy={busy} onRetry={() => void send()} what="email" emailStep={1} /> : null}
      <section className="card cl-card">
        <p>
          <strong>Your email now:</strong> <EmailText email={d.email} />
        </p>
        <p>
          You’ll need a 6-digit code from your new email’s inbox. Your email changes only after you type that code here. <Words />
        </p>
        <TextField id="ad-email" label="New email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} disabled={locked} error={textOf(errors.list, 'email')} onChange={setEmail} />
        <PasswordField
          id="ad-password"
          label="Your password"
          hint="We ask for it again to keep your child’s details safe."
          autoComplete="current-password"
          value={password}
          disabled={locked}
          error={textOf(errors.list, 'password')}
          onChange={setPassword}
        />
        <p className="ad-links">
          <a className="link-btn" href="/forgot-password">
            Forgot your password?
          </a>
          <button className="link-btn" type="button" onClick={() => openCodeStep(null)}>
            I already have a code
          </button>
        </p>
        {online ? null : <OfflineLine />}
        <Actions label="Send the code" busy={busy} online={online} locked={locked} />
        <p>
          We’ll tell your old email once it changes. <Words /> <NotLive />
        </p>
      </section>
    </form>
  );
}
