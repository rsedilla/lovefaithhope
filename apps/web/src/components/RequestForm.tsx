'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type AssessmentRequest, type Problem } from '@/api/client';
import { CLINIC } from '@/content/clinic';
import { ADULT_911, MEALS, REGRESSION } from '@/content/safety';
import { Flag } from './Flag';
import { Icon } from './Icon';
import { MessengerLink } from './Messenger';

// Request form (PRD FR-09, FR-10). Posts to POST /api/v1/assessment-requests, which emails the
// clinic and stores nothing. Answers live only in React state, never in browser storage
// (SKILL.md §9.9), and are cleared after a successful send. The request goes through the
// typed client generated from the API's OpenAPI document (§11.7).

const AGE_OPTIONS = {
  child: [
    ['under-3', 'Under 3'],
    ['3-5', '3 to 5'],
    ['6-12', '6 to 12'],
    ['13-17', '13 to 17'],
  ],
  adult: [
    ['18-59', '18 to 59'],
    ['60-plus', '60 or older'],
  ],
} as const;

const SERVICE_OPTIONS = [
  ['unsure', 'Not sure yet, please help me choose'],
  ['coaching', 'Parent Coaching Program (ages 0 to 5)'],
  ['playgroup', 'Play Group Classes (ages 3 to 5)'],
  ['speech', 'Speech Therapy (ages 3 to 12)'],
  ['dyad', 'Socialization Skills & Dyad (ages 7 to 15)'],
  ['aac', 'AAC Intervention, screening first (all ages)'],
] as const;

const PH_MOBILE = /^(\+?63|0)9\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MESSAGE_MAX = 300;

type FieldKey = 'who' | 'age' | 'service' | 'mode' | 'name' | 'phone' | 'email' | 'consent' | 'message';

/** Error summary order, labels, focus targets and field messages (from the design). */
const FIELDS: readonly { key: FieldKey; label: string; target: string; message: string }[] = [
  { key: 'who', label: 'Who the help is for', target: 'who-child', message: 'Choose who the help is for.' },
  { key: 'age', label: 'Their age', target: 'age', message: 'Choose an age range.' },
  { key: 'service', label: 'Service', target: 'svc', message: 'Choose a service, or "Not sure yet".' },
  { key: 'mode', label: 'Online or face-to-face', target: 'mode-online', message: 'Choose online, face-to-face or either.' },
  { key: 'name', label: 'Your name', target: 'name', message: 'Enter your name.' },
  {
    key: 'phone',
    label: 'Mobile number',
    target: 'tel',
    message: 'Enter the full mobile number: 11 digits starting with 09, or +63.',
  },
  { key: 'email', label: 'Email', target: 'email', message: 'Enter an email like name@example.com.' },
  {
    key: 'message',
    label: 'Message',
    target: 'msg',
    message: `Keep the message under ${MESSAGE_MAX} characters, without special symbols.`,
  },
  { key: 'consent', label: 'Agreement to the Privacy notice', target: 'consent', message: 'Tick the box so we can reply to you.' },
];

interface Answers {
  who: '' | 'child' | 'self' | 'adult';
  age: string;
  service: string;
  mode: '' | 'online' | 'f2f' | 'either';
  name: string;
  phone: string;
  email: string;
  message: string;
  consent: boolean;
  website: string;
}

const EMPTY: Answers = {
  who: '',
  age: '',
  service: '',
  mode: '',
  name: '',
  phone: '',
  email: '',
  message: '',
  consent: false,
  website: '',
};

type Status = 'form' | 'sending' | 'sent' | 'failed';

function clientErrors(a: Answers): FieldKey[] {
  const bad: FieldKey[] = [];
  if (!a.who) bad.push('who');
  if (!a.age) bad.push('age');
  if (!a.service) bad.push('service');
  if (!a.mode) bad.push('mode');
  if (!a.name.trim()) bad.push('name');
  if (!PH_MOBILE.test(a.phone.replace(/[\s-]/g, ''))) bad.push('phone');
  if (!EMAIL.test(a.email.trim())) bad.push('email');
  if (a.message.length > MESSAGE_MAX) bad.push('message');
  if (!a.consent) bad.push('consent');
  return bad;
}

function newKey(): string {
  return crypto.randomUUID();
}

/** A service key from ?service=… (links from service pages), or '' if missing or unknown. */
function knownService(value: string | null): string {
  return value && SERVICE_OPTIONS.some(([v]) => v === value) ? value : '';
}

/**
 * The static HTML holds the form without a service (the Suspense fallback). After hydration the
 * form is shown again with the service from the address pre-selected; the query value is not
 * personal data. A new ?service= value gives a fresh form.
 */
export function RequestForm() {
  return (
    <Suspense fallback={<Form initialService="" />}>
      <FormWithPrefill />
    </Suspense>
  );
}

function FormWithPrefill() {
  const service = knownService(useSearchParams().get('service'));
  return <Form key={service} initialService={service} />;
}

function Form({ initialService }: { initialService: string }) {
  const [a, setA] = useState<Answers>(() => ({ ...EMPTY, service: initialService }));
  const [errors, setErrors] = useState<FieldKey[]>([]);
  const [status, setStatus] = useState<Status>('form');
  const [failReason, setFailReason] = useState<'general' | 'busy'>('general');
  const summary = useRef<HTMLDivElement>(null);
  const sentBox = useRef<HTMLDivElement>(null);
  const failBox = useRef<HTMLDivElement>(null);
  // One Idempotency-Key per distinct set of answers, so a double tap or a retry of the same
  // answers never sends two emails (SKILL.md §15.9).
  const attempt = useRef<{ key: string; body: string } | null>(null);

  useEffect(() => {
    if (status === 'sent') sentBox.current?.focus();
    if (status === 'failed') failBox.current?.focus();
  }, [status]);

  const ageOptions = a.who === 'child' ? AGE_OPTIONS.child : a.who ? AGE_OPTIONS.adult : [];
  const playgroup = a.service === 'playgroup';
  const has = (k: FieldKey) => errors.includes(k);

  function update<K extends keyof Answers>(key: K, value: Answers[K]) {
    setA((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'who') next.age = '';
      if (key === 'service' && value === 'playgroup' && next.mode === 'online') next.mode = '';
      return next;
    });
  }

  function showErrors(bad: FieldKey[]) {
    setErrors(bad);
    if (bad.length > 0) requestAnimationFrame(() => summary.current?.focus());
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (status === 'sending') return;
    const bad = clientErrors(a);
    if (bad.length > 0) {
      showErrors(bad);
      return;
    }
    setErrors([]);
    // clientErrors() has checked every choice, so the values are the API's known keys.
    const payload: AssessmentRequest = {
      who: a.who as AssessmentRequest['who'],
      age: a.age as AssessmentRequest['age'],
      service: a.service as AssessmentRequest['service'],
      mode: a.mode as AssessmentRequest['mode'],
      name: a.name.trim(),
      phone: a.phone,
      email: a.email.trim(),
      ...(a.message.trim() ? { message: a.message.trim() } : {}),
      consent: true,
      ...(a.website ? { website: a.website } : {}),
    };
    const body = JSON.stringify(payload);
    if (!attempt.current || attempt.current.body !== body) attempt.current = { key: newKey(), body };

    setStatus('sending');
    try {
      const { error, response } = await api.POST('/api/v1/assessment-requests', {
        params: { header: { 'Idempotency-Key': attempt.current.key } },
        body: payload,
        headers: { Accept: 'application/json' },
      });
      if (response.status === 202) {
        setA(EMPTY);
        attempt.current = null;
        setStatus('sent');
        return;
      }
      // A body that isn't Problem Details (for example a proxy error page) counts as no detail.
      const problem: Partial<Problem> | null = typeof error === 'object' && error !== null ? error : null;
      if (response.status === 400 && problem?.code === 'validation_failed' && problem.errors?.length) {
        const known = new Set(FIELDS.map((f) => f.key));
        const mapped = [...new Set(problem.errors.map((x) => x.field))].filter((f): f is FieldKey =>
          known.has(f as FieldKey),
        );
        if (mapped.length > 0) {
          setStatus('form');
          showErrors(FIELDS.map((f) => f.key).filter((k) => mapped.includes(k)));
          return;
        }
      }
      setFailReason(response.status === 429 ? 'busy' : 'general');
      setStatus('failed');
    } catch {
      setFailReason('general');
      setStatus('failed');
    }
  }

  const errorSummaryText = errors.length === 1 ? 'Please check 1 thing' : `Please check ${errors.length} things`;

  return (
    <>
    <div>
      <div hidden={status === 'sent' || status === 'failed'}>
        <div className="callout" role="note" aria-label="Important safety information">
          <Icon name="alert" />
          <div>
            <SafetyLines />
          </div>
        </div>
        {errors.length > 0 ? (
          <div className="err-summary" ref={summary} tabIndex={-1}>
            <h2>
              <Icon name="alert" />
              <span>{errorSummaryText}</span>
            </h2>
            <ul>
              {FIELDS.filter((f) => has(f.key)).map((f) => (
                <li key={f.key}>
                  <a
                    href={`#${f.target}`}
                    onClick={(ev) => {
                      ev.preventDefault();
                      document.getElementById(f.target)?.focus();
                    }}
                  >
                    {f.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <form className="form" noValidate onSubmit={(ev) => void onSubmit(ev)} aria-label="Request an assessment">
          <div className="field">
            <fieldset aria-describedby={has('who') ? 'e-who' : undefined}>
              <legend>Who is the help for?</legend>
              <div className="radios inline">
                {(
                  [
                    ['child', 'My child'],
                    ['self', 'Myself'],
                    ['adult', 'An adult I care for'],
                  ] as const
                ).map(([v, label]) => (
                  <div className="radio" key={v}>
                    <input
                      type="radio"
                      name="who"
                      id={`who-${v}`}
                      value={v}
                      checked={a.who === v}
                      onChange={() => update('who', v)}
                    />
                    <label htmlFor={`who-${v}`}>{label}</label>
                  </div>
                ))}
              </div>
              <FieldError id="e-who" show={has('who')} text={FIELDS[0]!.message} />
            </fieldset>
          </div>

          <div className="field">
            <label htmlFor="age">Their age</label>
            <select
              className="input"
              id="age"
              name="age"
              value={a.age}
              onChange={(ev) => update('age', ev.target.value)}
              aria-invalid={has('age')}
              aria-describedby={has('age') ? 'e-age' : undefined}
            >
              <option value="">{a.who ? 'Choose an age range' : 'Choose who the help is for first'}</option>
              {ageOptions.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
            <FieldError id="e-age" show={has('age')} text={FIELDS[1]!.message} />
          </div>

          <div className="field">
            <label htmlFor="svc">Which service are you asking about?</label>
            <select
              className="input"
              id="svc"
              name="service"
              value={a.service}
              onChange={(ev) => update('service', ev.target.value)}
              aria-invalid={has('service')}
              aria-describedby={has('service') ? 'h-svc e-svc' : 'h-svc'}
            >
              <option value="">Choose a service</option>
              {SERVICE_OPTIONS.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
            <p className="hint" id="h-svc">
              &quot;Not sure yet&quot; is fine. The therapist helps you choose after the first visit.
            </p>
            <FieldError id="e-svc" show={has('service')} text={FIELDS[2]!.message} />
          </div>

          <div className="field">
            <fieldset aria-describedby={[playgroup ? 'h-mode' : '', has('mode') ? 'e-mode' : ''].join(' ').trim() || undefined}>
              <legend>Online or face-to-face?</legend>
              <div className="radios inline">
                {(
                  [
                    ['online', 'Online', 'by Zoom'],
                    ['f2f', 'Face-to-face', 'in Binondo'],
                    ['either', 'Either is fine', ''],
                  ] as const
                ).map(([v, label, small]) => (
                  <div className="radio" key={v}>
                    <input
                      type="radio"
                      name="mode"
                      id={`mode-${v}`}
                      value={v}
                      checked={a.mode === v}
                      disabled={v === 'online' && playgroup}
                      onChange={() => update('mode', v)}
                    />
                    <label htmlFor={`mode-${v}`}>
                      {label}
                      {small ? <small>{small}</small> : null}
                    </label>
                  </div>
                ))}
              </div>
              <p className="hint" id="h-mode" hidden={!playgroup}>
                Play Group is face-to-face only.
              </p>
              <FieldError id="e-mode" show={has('mode')} text={FIELDS[3]!.message} />
            </fieldset>
          </div>

          <div className="field">
            <label htmlFor="name">Your name</label>
            <input
              className="input"
              id="name"
              name="name"
              autoComplete="name"
              maxLength={100}
              value={a.name}
              onChange={(ev) => update('name', ev.target.value)}
              aria-invalid={has('name')}
              aria-describedby={has('name') ? 'e-name' : undefined}
            />
            <FieldError id="e-name" show={has('name')} text={FIELDS[4]!.message} />
          </div>

          <div className="field">
            <label htmlFor="tel">Mobile number</label>
            <input
              className="input"
              id="tel"
              name="tel"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={20}
              value={a.phone}
              onChange={(ev) => update('phone', ev.target.value)}
              aria-invalid={has('phone')}
              aria-describedby={has('phone') ? 'h-tel e-tel' : 'h-tel'}
            />
            <p className="hint" id="h-tel">
              For example, 0917 123 4567.
            </p>
            <FieldError id="e-tel" show={has('phone')} text={FIELDS[5]!.message} />
          </div>

          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              className="input"
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={a.email}
              onChange={(ev) => update('email', ev.target.value)}
              aria-invalid={has('email')}
              aria-describedby={has('email') ? 'h-email e-email' : 'h-email'}
            />
            <p className="hint" id="h-email">
              We send a confirmation here.
            </p>
            <FieldError id="e-email" show={has('email')} text={FIELDS[6]!.message} />
          </div>

          <div className="field">
            <label htmlFor="msg">
              Message <span className="opt">(optional)</span>
            </label>
            <textarea
              className="input"
              id="msg"
              name="msg"
              maxLength={MESSAGE_MAX}
              value={a.message}
              onChange={(ev) => update('message', ev.target.value)}
              aria-invalid={has('message')}
              aria-describedby={has('message') ? 'h-msg e-msg' : 'h-msg'}
            />
            <p className="hint" id="h-msg">
              For example, the best time to call. Please don&apos;t include medical details, diagnoses or reports.{' '}
              <Flag kind="slp" />
            </p>
            <FieldError id="e-msg" show={has('message')} text={FIELDS[7]!.message} />
          </div>

          <div className="hp" aria-hidden="true">
            <label htmlFor="website">Leave this empty</label>
            <input
              id="website"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={a.website}
              onChange={(ev) => update('website', ev.target.value)}
            />
          </div>

          <div className="field">
            <div className="consent">
              <input
                type="checkbox"
                id="consent"
                checked={a.consent}
                onChange={(ev) => update('consent', ev.target.checked)}
                aria-invalid={has('consent')}
                aria-describedby={has('consent') ? 'e-consent' : undefined}
              />
              <label htmlFor="consent">
                I agree that Love Faith Hope may use these details to reply to my request, as explained in the{' '}
                <Link href="/privacy">Privacy notice</Link>. <Flag kind="counsel" />
              </label>
            </div>
            <FieldError id="e-consent" show={has('consent')} text={FIELDS[8]!.message} />
          </div>

          <p className="send-note">
            <Icon name="mail" />
            <span>
              We&apos;ll email you the next steps; our fees follow by email. <Flag kind="clinic" />
            </span>
          </p>
          <button className="btn btn-primary btn-block" type="submit" disabled={status === 'sending'}>
            {status === 'sending' ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Sending your request
              </>
            ) : (
              'Send request'
            )}
          </button>
          <p className="hint text-center">
            Sent by email to the clinic. Not stored on this website.
          </p>
        </form>
      </div>

      <div className="status-box status-ok" ref={sentBox} hidden={status !== 'sent'} role="status" tabIndex={-1}>
        <Icon name="check" />
        <h2>Request sent</h2>
        <p>
          <b>Please check your email for next steps; our fees follow by email.</b> <Flag kind="clinic" />
        </p>
        <p>
          We&apos;ll also get back to you by phone or email within <Flag kind="clinic" />.
        </p>
        <p>Can&apos;t find the email? Check your Spam or Promotions folder. If it still isn&apos;t there, call or message us.</p>
        <ContactActions />
        <p className="links">
          <Link href="/how-it-works">What happens next</Link> &nbsp; <Link href="/">Back to home</Link>
        </p>
      </div>

      <div className="status-box status-fail" ref={failBox} hidden={status !== 'failed'} role="alert" tabIndex={-1}>
        <Icon name="alert" />
        <h2>Your request wasn&apos;t sent</h2>
        {failReason === 'busy' ? (
          <p>
            We received several requests from this connection in a short time, so this one was not sent, and nothing
            was saved. Please call or message us instead. <Flag kind="clinic" />
          </p>
        ) : (
          <p>Something went wrong on our side, and nothing was saved. Please call or message us instead.</p>
        )}
        <ContactActions />
        <p>
          <button className="link-btn" type="button" onClick={() => setStatus('form')}>
            Try sending again
          </button>
        </p>
      </div>
    </div>
    <aside className="aside-card" hidden={status === 'sent'}>
      <NextSteps />
    </aside>
    </>
  );
}

function FieldError({ id, show, text }: { id: string; show: boolean; text: string }) {
  return (
    <p className="err" id={id} hidden={!show}>
      <Icon name="alert" />
      <span>{text}</span>
    </p>
  );
}

function ContactActions() {
  return (
    <div className="actions">
      <a className="btn btn-primary" href={CLINIC.phoneTel}>
        <Icon name="phone" />
        Call {CLINIC.phoneDisplay}
      </a>
      <MessengerLink className="btn btn-ghost">
        <Icon name="chat" />
        Message us on Messenger
      </MessengerLink>
    </div>
  );
}

function SafetyLines() {
  return (
    <>
      <p>
        <b>{ADULT_911}</b>
      </p>
      <p>{REGRESSION}</p>
      <p>{MEALS}</p>
      <p>
        <Flag kind="slp" />
      </p>
    </>
  );
}

function NextSteps() {
  return (
    <>
      <h2>What happens next</h2>
      <ol className="steps">
        <li>
          <div>
            <h3>We get back to you</h3>
            <p>By phone or email.</p>
          </div>
        </li>
        <li>
          <div>
            <h3>We agree a time</h3>
            <p>For the Initial Assessment.</p>
          </div>
        </li>
        <li>
          <div>
            <h3>Pay to confirm</h3>
            <p>By GCash or bank transfer. We email you our fees after you send a request.</p>
            <Flag kind="clinic" />
          </div>
        </li>
      </ol>
      <p className="mt-[18px] font-semibold">Prefer to talk first?</p>
      <MessengerLink className="btn btn-ghost btn-block">
        <Icon name="chat" />
        Messenger
      </MessengerLink>
    </>
  );
}
