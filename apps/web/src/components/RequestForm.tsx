'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { api, type AssessmentRequest, type Problem } from '@/api/client';
import { CLINIC } from '@/content/clinic';
import { ADULT_911, MEALS, REGRESSION } from '@/content/safety';
import { SERVICES, requestLabel } from '@/content/services';
import { Flag } from './Flag';
import { Icon, type IconName } from './Icon';
import { MessengerLink } from './Messenger';

// Request an assessment (PRD FR-09, FR-10; design/emc-style/spec-option-b.md §3.2). Still the same emailed form:
// the same fields, honeypot and API (POST /api/v1/assessment-requests, which emails the clinic and stores
// nothing, SKILL.md §8.16–8.18). The three steps are only screens of one form. Answers live in React state only,
// never in browser storage or cookies (§9.9), so Back and Change keep them and a reload clears them. The request
// goes through the typed client generated from the API's OpenAPI document (§11.7).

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

// Service labels read the ages from content/services.tsx, the one source (spec F6).
const SERVICE_OPTIONS: readonly (readonly [string, string])[] = [
  ['unsure', 'Not sure yet, please help me choose'],
  ...SERVICES.map((s) => [s.key, requestLabel(s)] as const),
];

const WHO_OPTIONS = [
  ['child', 'My child'],
  ['self', 'Myself'],
  ['adult', 'An adult I care for'],
] as const;

const MODE_OPTIONS = [
  ['online', 'Online', 'by Zoom'],
  ['f2f', 'Face-to-face', 'in Binondo'],
  ['either', 'Either is fine', ''],
] as const;

const PH_MOBILE = /^(\+?63|0)9\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MESSAGE_MAX = 300;

type FieldKey = 'who' | 'age' | 'service' | 'mode' | 'name' | 'phone' | 'email' | 'consent' | 'message';
type Step = 1 | 2 | 3;

/** Error summary order, labels, focus targets, field messages, and the step each field is on. */
const FIELDS: readonly { key: FieldKey; label: string; target: string; message: string; step: Step }[] = [
  { key: 'who', label: 'Who the help is for', target: 'who-child', message: 'Choose who the help is for.', step: 1 },
  { key: 'age', label: 'Their age', target: 'age', message: 'Choose an age range.', step: 1 },
  { key: 'service', label: 'Service', target: 'svc', message: 'Choose a service, or "Not sure yet".', step: 1 },
  { key: 'mode', label: 'Online or face-to-face', target: 'mode-online', message: 'Choose online, face-to-face or either.', step: 1 },
  { key: 'name', label: 'Your name', target: 'name', message: 'Enter your name.', step: 2 },
  {
    key: 'phone',
    label: 'Mobile number',
    target: 'tel',
    message: 'Enter the full mobile number: 11 digits starting with 09, or +63.',
    step: 2,
  },
  { key: 'email', label: 'Email', target: 'email', message: 'Enter an email like name@example.com.', step: 2 },
  {
    key: 'message',
    label: 'Message',
    target: 'msg',
    message: `Keep the message under ${MESSAGE_MAX} characters, without special symbols.`,
    step: 2,
  },
  { key: 'consent', label: 'Agreement to the Privacy notice', target: 'consent', message: 'Tick the box so we can reply to you.', step: 3 },
];
const FIELD = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<FieldKey, (typeof FIELDS)[number]>;

const STEPS: readonly { n: Step; title: string; heading: string; detail: string; icon: IconName }[] = [
  { n: 1, title: 'Who it’s for', heading: 'Who it’s for', detail: 'Who, age, service', icon: 'users' },
  { n: 2, title: 'Your details', heading: 'Your details', detail: 'Name, mobile, email', icon: 'user' },
  { n: 3, title: 'Review and send', heading: 'Check and send', detail: 'Check, then send', icon: 'tick' },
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

/** Every client-side problem, in summary order. */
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

function subscribeOnline(cb: () => void): () => void {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

/** Offline state for the PWA (spec §3.2 "Offline"): answers stay, Send waits for the connection. */
function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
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
  const [step, setStep] = useState<Step>(1);
  const [errors, setErrors] = useState<FieldKey[]>([]);
  const [status, setStatus] = useState<Status>('form');
  const [failReason, setFailReason] = useState<'general' | 'busy'>('general');
  const [counterNote, setCounterNote] = useState('');
  const online = useOnline();
  const summary = useRef<HTMLDivElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const sentHeading = useRef<HTMLHeadingElement>(null);
  const failBox = useRef<HTMLDivElement>(null);
  const baseTitle = useRef<string | null>(null);
  const focusAfterStep = useRef<string | 'heading' | null>(null);
  // One Idempotency-Key per distinct set of answers, so a double tap or a retry of the same
  // answers never sends two emails (SKILL.md §15.9).
  const attempt = useRef<{ key: string; body: string } | null>(null);

  // Step change: focus the step's heading (or the field a Change link asked for) and name the step in the title.
  useEffect(() => {
    if (baseTitle.current === null) baseTitle.current = document.title;
    const s = STEPS[step - 1]!;
    if (status === 'form' || status === 'sending') {
      document.title = step === 1 && !focusAfterStep.current ? baseTitle.current : `Step ${step} of 3: ${s.title} | Request an assessment | Love Faith Hope`;
    }
    const target = focusAfterStep.current;
    focusAfterStep.current = null;
    if (target === 'heading') stepHeading.current?.focus();
    else if (target) document.getElementById(target)?.focus();
  }, [step, status]);

  useEffect(() => {
    if (status === 'sent') {
      document.title = 'Request sent | Request an assessment | Love Faith Hope';
      sentHeading.current?.focus();
    }
    if (status === 'failed') failBox.current?.focus();
  }, [status]);

  const ageOptions = a.who === 'child' ? AGE_OPTIONS.child : a.who ? AGE_OPTIONS.adult : [];
  const has = (k: FieldKey) => errors.includes(k);

  function update<K extends keyof Answers>(key: K, value: Answers[K]) {
    setA((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'who') next.age = '';
      return next;
    });
  }

  function onMessage(value: string) {
    update('message', value);
    // Announced at 50 and at 0 characters left only (spec §3.2), not on every key.
    const left = MESSAGE_MAX - value.length;
    if (left === 50 || left === 0) setCounterNote(`${left} characters left`);
  }

  function showErrors(bad: FieldKey[]) {
    setErrors(bad);
    if (bad.length > 0) requestAnimationFrame(() => summary.current?.focus());
  }

  function goTo(next: Step, focus: string | 'heading' = 'heading') {
    focusAfterStep.current = focus;
    setErrors([]);
    setStep(next);
  }

  /** From the error summary or a Change link: open the field's step and put focus on the field. */
  function focusField(key: FieldKey) {
    const f = FIELD[key];
    if (f.step === step) {
      document.getElementById(f.target)?.focus();
      return;
    }
    focusAfterStep.current = f.target;
    setStep(f.step);
  }

  async function send() {
    if (status === 'sending' || !online) return;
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
          const ordered = FIELDS.map((f) => f.key).filter((k) => mapped.includes(k));
          setStatus('form');
          setStep(FIELD[ordered[0]!].step);
          showErrors(ordered);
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

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    // Validate on Continue or Send only, never on every keystroke (spec §3.2).
    const bad = clientErrors(a).filter((k) => FIELD[k].step <= step);
    const here = bad.filter((k) => FIELD[k].step === step);
    const earlier = bad.filter((k) => FIELD[k].step < step);
    if (earlier.length > 0) {
      setStep(FIELD[earlier[0]!].step);
      showErrors(earlier);
      return;
    }
    if (here.length > 0) {
      showErrors(here);
      return;
    }
    setErrors([]);
    if (step < 3) goTo((step + 1) as Step);
    else void send();
  }

  const errorSummaryText = errors.length === 1 ? 'Please check 1 thing' : `Please check ${errors.length} things`;
  const shownStep: Step | 'done' = status === 'sent' ? 'done' : step;
  const sending = status === 'sending';

  return (
    <div className="book">
      <Progress step={shownStep} />

      <div className="card form-card">
        {status === 'sent' ? (
          <div className="status-ok" role="status">
            <Icon name="check" />
            <h2 className="step-h" ref={sentHeading} tabIndex={-1}>
              Request sent
            </h2>
            <p>Thank you. We&apos;ll reply by phone or email to set the first visit.</p>
            <p>
              Our fees follow by email. <Flag kind="clinic" />
            </p>
            <p className="links">
              <Link href="/how-it-works">What happens next</Link> &nbsp; <Link href="/">Back to home</Link>
            </p>
          </div>
        ) : null}

        {status === 'failed' ? (
          <div className="status-fail" ref={failBox} role="alert" tabIndex={-1}>
            <Icon name="alert" />
            <h2 className="step-h">Your request wasn&apos;t sent</h2>
            {failReason === 'busy' ? (
              <p>
                We received several requests from this connection in a short time, so this one was not sent, and
                nothing was saved. Please call or message us instead. <Flag kind="clinic" />
              </p>
            ) : (
              <p>Something went wrong on our side, and nothing was saved. Your answers are still here.</p>
            )}
            <div className="actions">
              <button className="btn btn-primary" type="button" onClick={() => setStatus('form')}>
                Try sending again
              </button>
              <a className="btn btn-ghost" href={CLINIC.phoneTel}>
                <Icon name="phone" />
                Call {CLINIC.phoneDisplay}
              </a>
              <MessengerLink className="btn btn-ghost">
                <Icon name="chat" />
                Message us on Messenger
              </MessengerLink>
            </div>
          </div>
        ) : null}

        {status === 'form' || status === 'sending' ? (
          <>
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
                          focusField(f.key);
                        }}
                      >
                        {f.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="callout" role="note" aria-label="Important safety information">
              <Icon name="alert" />
              <div>
                <p>
                  <b>{ADULT_911}</b>
                </p>
                <p>{REGRESSION}</p>
                <p>{MEALS}</p>
                <p>
                  <Flag kind="slp" />
                </p>
              </div>
            </div>

            <form className="form" noValidate onSubmit={onSubmit} aria-labelledby="step-h">
              <h2 className="step-h" id="step-h" ref={stepHeading} tabIndex={-1}>
                {STEPS[step - 1]!.heading}
              </h2>

              {step === 1 ? (
                <>
                  <div className="field">
                    <fieldset aria-describedby={has('who') ? 'e-who' : undefined}>
                      <legend>Who is the help for?</legend>
                      <div className="radios row3">
                        {WHO_OPTIONS.map(([v, label]) => (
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
                      <FieldError id="e-who" show={has('who')} text={FIELD.who.message} />
                    </fieldset>
                  </div>

                  <div className="grid2">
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
                      {a.who && a.who !== 'child' ? (
                        <p className="hint">
                          <Flag kind="slp" note="adult age bands" />
                        </p>
                      ) : null}
                      <FieldError id="e-age" show={has('age')} text={FIELD.age.message} />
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
                      <FieldError id="e-svc" show={has('service')} text={FIELD.service.message} />
                    </div>
                  </div>

                  <div className="field">
                    <fieldset aria-describedby={has('mode') ? 'e-mode' : undefined}>
                      <legend>Online or face-to-face?</legend>
                      <div className="radios row3">
                        {MODE_OPTIONS.map(([v, label, small]) => (
                          <div className="radio" key={v}>
                            <input
                              type="radio"
                              name="mode"
                              id={`mode-${v}`}
                              value={v}
                              checked={a.mode === v}
                              onChange={() => update('mode', v)}
                            />
                            <label htmlFor={`mode-${v}`}>
                              <span>
                                {label}
                                {small ? <small>{small}</small> : null}
                              </span>
                            </label>
                          </div>
                        ))}
                      </div>
                      <FieldError id="e-mode" show={has('mode')} text={FIELD.mode.message} />
                    </fieldset>
                  </div>

                  <div className="step-actions">
                    <button className="btn btn-primary btn-block" type="submit">
                      Continue to your details
                    </button>
                  </div>
                  <p className="step-hint">Next you add your name, mobile number and email. You check everything before sending.</p>
                </>
              ) : null}

              {step === 2 ? (
                <>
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
                    <FieldError id="e-name" show={has('name')} text={FIELD.name.message} />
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
                    <FieldError id="e-tel" show={has('phone')} text={FIELD.phone.message} />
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
                    <FieldError id="e-email" show={has('email')} text={FIELD.email.message} />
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
                      onChange={(ev) => onMessage(ev.target.value)}
                      aria-invalid={has('message')}
                      aria-describedby={has('message') ? 'h-msg c-msg e-msg' : 'h-msg c-msg'}
                    />
                    <p className="hint" id="h-msg">
                      For example, the best time to call. Please don&apos;t include medical details, diagnoses or
                      reports. <Flag kind="slp" />
                    </p>
                    <p className="counter" id="c-msg">
                      {MESSAGE_MAX - a.message.length} characters left
                    </p>
                    <p className="sr" aria-live="polite">
                      {counterNote}
                    </p>
                    <FieldError id="e-msg" show={has('message')} text={FIELD.message.message} />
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

                  <div className="step-actions two">
                    <button className="btn btn-primary btn-block" type="submit">
                      Continue to review
                    </button>
                    <button className="link-btn" type="button" onClick={() => goTo(1)}>
                      <Icon name="chevl" />
                      Back
                    </button>
                  </div>
                  <p className="step-hint">
                    If you reload this page, you&apos;ll need to fill it in again. We don&apos;t save it on this website.
                  </p>
                </>
              ) : null}

              {step === 3 ? (
                <>
                  <div className="review">
                    <ReviewGroup title="Who it’s for" change="Change who it’s for" onChange={() => focusField('who')}>
                      <Row label="Who the help is for" value={WHO_OPTIONS.find(([v]) => v === a.who)?.[1]} />
                      <Row label="Their age" value={ageOptions.find(([v]) => v === a.age)?.[1]} />
                      <Row label="Service" value={SERVICE_OPTIONS.find(([v]) => v === a.service)?.[1]} />
                      <Row label="Online or face-to-face" value={MODE_OPTIONS.find(([v]) => v === a.mode)?.[1]} />
                    </ReviewGroup>
                    <ReviewGroup title="Your details" change="Change your details" onChange={() => focusField('name')}>
                      <Row label="Your name" value={a.name.trim()} />
                      <Row label="Mobile number" value={a.phone} />
                      <Row label="Email" value={a.email.trim()} />
                      <Row label="Message" value={a.message.trim() || 'No message'} />
                    </ReviewGroup>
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
                        <Link href="/privacy">Privacy notice</Link>. <Flag kind="clinic" /> <Flag kind="counsel" />
                      </label>
                    </div>
                    <FieldError id="e-consent" show={has('consent')} text={FIELD.consent.message} />
                  </div>

                  {!online ? (
                    <p className="offline-note" role="status">
                      <Icon name="wifioff" />
                      <span>You&apos;re offline. Your answers are still here; send when you&apos;re back online.</span>
                    </p>
                  ) : null}

                  <div className="step-actions two">
                    <button className="btn btn-primary btn-block" type="submit" disabled={sending || !online}>
                      {sending ? (
                        <>
                          <span className="spinner" aria-hidden="true" />
                          Sending your request
                        </>
                      ) : (
                        'Send request'
                      )}
                    </button>
                    <button className="link-btn" type="button" onClick={() => goTo(2)} disabled={sending}>
                      <Icon name="chevl" />
                      Back
                    </button>
                  </div>
                  <p className="sr" aria-live="polite">
                    {sending ? 'Sending your request' : ''}
                  </p>
                  <p className="send-note">
                    <Icon name="mail" />
                    <span>
                      We&apos;ll email you the next steps; our fees follow by email. <Flag kind="clinic" />
                    </span>
                  </p>
                  <p className="step-hint">Sent by email to the clinic. Not stored on this website.</p>
                </>
              ) : null}
            </form>
          </>
        ) : null}
      </div>
    </div>
  );
}

function Progress({ step }: { step: Step | 'done' }) {
  const n = step === 'done' ? 3 : step;
  const current = STEPS[n - 1]!;
  const next = step === 'done' ? null : STEPS[n] ?? null;
  return (
    <aside className="card prog" aria-label="Your request">
      <div className="prog-top">
        <span className="eyebrow">Your request</span>
        <span className="prog-num">{step === 'done' ? 'Sent' : `Step ${n} of 3`}</span>
      </div>
      <div
        className="bar-track"
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={1}
        aria-valuemax={3}
        aria-valuenow={n}
        aria-valuetext={step === 'done' ? 'All 3 steps done' : `Step ${n} of 3, ${current.title}`}
      >
        <span className={`w${n}`} />
      </div>
      <p className="prog-now">
        {step === 'done' ? 'All 3 steps done.' : `Now: ${current.title}.${next ? ` Next: ${next.title}.` : ''}`}
      </p>
      <ol className="prog-steps">
        {STEPS.map((s) => {
          const done = step === 'done' || s.n < n;
          const cur = step !== 'done' && s.n === n;
          return (
            <li key={s.n} aria-current={cur ? 'step' : undefined}>
              <span className="st-ic" aria-hidden="true">
                <Icon name={done ? 'tick' : s.icon} />
              </span>
              <span>
                <b>{s.title}</b>
                <small>{done ? 'Done' : cur ? 'Now' : s.detail}</small>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="prog-note">
        <p>
          <Icon name="mail" />
          <span>Sent by email to the clinic. Not stored on this website.</span>
        </p>
        <p>
          <Icon name="wallet" />
          <span>
            Our fees follow by email after you send this. <Flag kind="clinic" />
          </span>
        </p>
      </div>
    </aside>
  );
}

function ReviewGroup({
  title,
  change,
  onChange,
  children,
}: {
  title: string;
  change: string;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <div className="review-group">
      <div className="review-head">
        <h3>{title}</h3>
        <button className="link-btn" type="button" aria-label={change} onClick={onChange}>
          Change
        </button>
      </div>
      <dl>{children}</dl>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | undefined }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value || '—'}</dd>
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
