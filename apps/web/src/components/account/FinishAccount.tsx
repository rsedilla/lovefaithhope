'use client';

import Link from 'next/link';
import { type ReactNode, useRef, useState } from 'react';
import { api } from '@/api/client';
import { emailWaitingToConfirm, forgetEmailToConfirm, problemOf, rememberEmailToConfirm, retryAt } from '@/lib/auth';
import { Icon } from '../Icon';
import { AuthFrame } from './AuthFrame';
import { CodeField, CodeTips, ResendButton, useResendWait } from './CodeHelp';
import { PasswordField, TextField, passwordProblemText } from './Fields';
import { FormAlert, Paused, type PauseReason } from './SignIn';

// The end of parent sign-up (design/sign-up-password-last/spec.md; SKILL.md §3.20, ADR 0072): the emailed code, the
// name and the password in one form, saved together by POST /auth/verify-email. Two places show it: page 2 of sign-up
// (SignUp.tsx) and "Finish your account", for a parent who stopped halfway. The answers are the same whether or not the
// email has an account waiting (§3.15), and so are the words. What is typed stays in this page's memory (§3.7).

type Errors = Partial<Record<'email' | 'code' | 'displayName' | 'password', string>>;
const ORDER = ['email', 'code', 'displayName', 'password'] as const;
const NO_CONNECTION = 'We couldn’t reach the clinic’s server. Check your connection and try again.';
const OUR_SIDE = 'Something went wrong on our side. Please try again in a moment.';
const BAD_EMAIL = 'Check that this is a full email address.';

interface FinishFormProps {
  readonly email: string;
  /** Set on "Finish your account", where she types the email; left out on page 2, which already knows it. */
  readonly onEmail?: (v: string) => void;
  /** A code was sent a moment ago, so "Send a new code" waits first. */
  readonly justSent?: boolean;
  /** SP-12 and SP-16: what the box says when a new code was asked for. */
  readonly sentText: (email: string) => string;
  /** SP-15, above the button. */
  readonly note?: string;
  /** The last of the three links. */
  readonly lastLink: ReactNode;
  /** The account is ready; the password is handed over once for the sign-in and kept nowhere. */
  readonly onSaved: (email: string, password: string) => Promise<void>;
}

export function FinishForm(p: FinishFormProps) {
  const [code, setCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [paused, setPaused] = useState<{ until: Date | null; reason: PauseReason } | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // One request at a time: a new code would cancel the one being sent in. A ref, so it holds in the same moment.
  const inFlight = useRef(false);
  const wait = useResendWait(p.justSent === true);
  const email = p.email.trim();

  function fail(errs: Errors) {
    setErrors(errs);
    const first = ORDER.find((k) => errs[k]);
    if (first) document.getElementById(first)?.focus();
  }

  function clear() {
    setErrors({});
    setAlert(null);
    setPaused(null);
    setSentTo(null);
  }

  async function resend() {
    if (inFlight.current) return;
    clear();
    if (!email) return fail({ email: 'Type your email, then ask for a new code.' });
    inFlight.current = true;
    try {
      const { response, error } = await api.POST('/api/v1/auth/verify-email/resend', { body: { email } });
      if (response.status === 202) {
        setSentTo(email);
        setCode(''); // older codes stop working
        wait.start();
        document.getElementById('code')?.focus();
      } else if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'resend' });
      } else if (problemOf(error)?.code === 'validation_failed') {
        fail({ email: BAD_EMAIL });
      } else {
        setAlert(OUR_SIDE);
      }
    } catch {
      setAlert(NO_CONNECTION);
    } finally {
      inFlight.current = false;
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    clear();
    const errs: Errors = {};
    if (!email) errs.email = 'Type the email you started with.';
    if (!/^\d{6}$/.test(code)) errs.code = 'Type the 6 numbers from the email.';
    if (!displayName.trim()) errs.displayName = 'Type your name.';
    if ([...password].length < 15) errs.password = passwordProblemText('too_short', password);
    if (Object.keys(errs).length) return fail(errs);
    inFlight.current = true;
    setSaving(true);
    try {
      const { response, error } = await api.POST('/api/v1/auth/verify-email', {
        body: { email, code, displayName: displayName.trim(), password },
      });
      if (response.status === 204) {
        forgetEmailToConfirm();
        await p.onSaved(email, password);
        return;
      }
      const problem = problemOf(error);
      if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'tries' });
      } else if (problem?.code === 'validation_failed' && problem.errors?.length) {
        const next: Errors = {};
        for (const f of problem.errors) {
          if (f.field === 'email') next.email = BAD_EMAIL;
          if (f.field === 'code') next.code = 'Type the 6 numbers from the email.';
          if (f.field === 'displayName') next.displayName = 'Check your name: up to 120 characters.';
          if (f.field === 'password') next.password = passwordProblemText(f.code, password);
        }
        fail(next);
      } else if (response.status === 400) {
        // The same answer for a wrong code, an expired one, and an email with nothing waiting (§3.15).
        fail({ code: 'That code didn’t work, or it has expired. Check the email, or ask for a new code.' });
      } else {
        setAlert(OUR_SIDE);
      }
    } catch {
      setAlert(NO_CONNECTION);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      {paused ? <Paused until={paused.until} reason={paused.reason} /> : null}
      {alert ? <FormAlert text={alert} /> : null}
      {sentTo ? (
        <div className="alert-box ok" role="status">
          <Icon name="mail" />
          <div>{p.sentText(sentTo)}</div>
        </div>
      ) : null}
      <form className="auth-form" noValidate onSubmit={save}>
        {p.onEmail ? (
          <TextField
            id="email"
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            value={p.email}
            onChange={p.onEmail}
            error={errors.email}
          />
        ) : null}
        <CodeField value={code} onChange={setCode} error={errors.code} hint="6 numbers. This is not your invite code." />
        <ResendButton left={wait.left} onSend={resend} />
        <TextField
          id="displayName"
          label="Your name"
          autoComplete="name"
          maxLength={120}
          value={displayName}
          onChange={setDisplayName}
          error={errors.displayName}
        />
        {/* Just before the password, so a password manager saves it with the email and not with the name. */}
        {p.onEmail ? null : <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />}
        <PasswordField
          id="password"
          label="Password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          error={errors.password}
          hint="At least 15 characters. A short sentence works well. You can use your password manager."
        />
        {p.note ? <p className="form-note">{p.note}</p> : null}
        <button className="btn btn-primary btn-block" type="submit" disabled={saving}>
          {saving ? 'Creating your account…' : 'Create account'}
        </button>
        <CodeTips />
        <p className="form-note">
          No code after a few minutes? None is sent if the email already has an account, or after many requests in an
          hour.
        </p>
        <div className="auth-links">
          <Link className="link-btn" href="/sign-in">
            Sign in
          </Link>
          <Link className="link-btn" href="/forgot-password">
            Reset your password
          </Link>
          {p.lastLink}
        </div>
      </form>
    </>
  );
}

/** Signs the new account in. False if that fails for any reason: the account is saved, so sign-in is the way on. */
export async function signInNewAccount(email: string, password: string): Promise<boolean> {
  try {
    return Boolean((await api.POST('/api/v1/auth/sign-in', { body: { email, password } })).data);
  } catch {
    return false;
  }
}

export const SIGN_IN_AFTER_SAVE = '/sign-in?done=verified';

/** /sign-up/confirm. The invite code is asked for in the portal after this ("Not linked yet"). */
export function FinishAccountFlow() {
  const [email, setEmail] = useState(emailWaitingToConfirm);

  return (
    <AuthFrame>
      <h1>Finish your account</h1>
      <p className="sub">
        Type the email you started with and the 6-digit code from that email. A code works for 15 minutes. No code, or
        it’s too old? Ask for a new one below.
      </p>
      <FinishForm
        email={email}
        onEmail={setEmail}
        sentText={(to) => `If ${to} can get a code, a new one is on its way. Older codes stop working.`}
        note="Keep your invite code near. We ask for it after this, to link your account to your family’s record."
        lastLink={
          <Link className="link-btn" href="/sign-up">
            Start again with your invite code
          </Link>
        }
        onSaved={async (to, password) => {
          window.location.replace((await signInNewAccount(to, password)) ? '/portal' : SIGN_IN_AFTER_SAVE);
        }}
      />
    </AuthFrame>
  );
}

/** "Already started? Finish your account": on page 1 and on sign-in, always there (SP-03, SP-17). */
export function FinishLink({ email }: { email?: string }) {
  return (
    <Link
      className="link-btn"
      href="/sign-up/confirm"
      onClick={() => {
        if (email?.trim()) rememberEmailToConfirm(email.trim());
      }}
    >
      Already started? Finish your account
    </Link>
  );
}
