'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf, rememberEmailToConfirm, retryAt } from '@/lib/auth';
import { Icon } from '../Icon';
import { AuthFrame } from './AuthFrame';
import { ClinicContact, CodeTips, ResendButton, useResendWait } from './CodeHelp';
import { PasswordField, TextField, passwordProblemText } from './Fields';
import { FormAlert, Paused, type PauseReason } from './SignIn';

// Parent sign-up with the clinic's invite code; sign-up is invite-only (SKILL.md §3.2, §3.5, §3.20, §3.21;
// ADR 0027). The API checks the code before making the account. Steps: details -> the emailed code -> sign in
// -> link with the invite.
// The password and invite code stay in this page's memory only, never in storage, and are dropped at the end.

// It sends the parent to the clinic for a new code, a step with no staff screen yet: flagged, as in Portal.tsx
// (SKILL.md §1.9).
const INVITE_INVALID_TEXT = 'That invite code didn’t work. Check it, or ask the clinic for a new one.';

type Step = 'details' | 'code' | 'linking';
type Errors = Partial<Record<'inviteCode' | 'displayName' | 'email' | 'password' | 'code', string>>;

export function SignUpFlow() {
  const [step, setStep] = useState<Step>('details');
  const [inviteCode, setInviteCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [paused, setPaused] = useState<{ until: Date | null; reason: PauseReason } | null>(null);
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const backFromCode = useRef(false);
  // The first code goes out with the details, so the wait starts on the code step.
  const wait = useResendWait(step === 'code');

  useEffect(() => {
    if (step !== 'details') heading.current?.focus();
    else if (backFromCode.current) document.getElementById('email')?.focus();
  }, [step]);

  function focusFirst(errs: Errors) {
    const first = (['inviteCode', 'displayName', 'email', 'password', 'code'] as const).find((k) => errs[k]);
    if (first) document.getElementById(first)?.focus();
  }

  async function sendDetails(e: React.FormEvent) {
    e.preventDefault();
    const errs: Errors = {};
    if (!inviteCode.trim()) errs.inviteCode = 'Type the invite code the clinic gave you.';
    if (!displayName.trim()) errs.displayName = 'Type your name.';
    if (!email.trim()) errs.email = 'Type your email.';
    if ([...password].length < 15) errs.password = passwordProblemText('too_short', password);
    setErrors(errs);
    setAlert(null);
    setPaused(null);
    if (Object.keys(errs).length) return focusFirst(errs);
    setBusy(true);
    try {
      const { data, error, response } = await api.POST('/api/v1/auth/sign-up', {
        body: { inviteCode: inviteCode.trim(), displayName: displayName.trim(), email: email.trim(), password },
      });
      if (data) {
        setResent(false);
        setStep('code');
        return;
      }
      const problem = problemOf(error);
      if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'tries' });
      } else if (problem?.code === 'invite_invalid') {
        // One answer for every reason (wrong, used, expired, another email), so the words don't guess which.
        const next: Errors = { inviteCode: INVITE_INVALID_TEXT };
        setErrors(next);
        focusFirst(next);
      } else if (problem?.code === 'validation_failed' && problem.errors?.length) {
        const next: Errors = {};
        for (const f of problem.errors) {
          if (f.field === 'password') next.password = passwordProblemText(f.code, password);
          if (f.field === 'inviteCode') next.inviteCode = 'Check the invite code: it has 10 letters and numbers.';
          if (f.field === 'email') next.email = 'Check that this is a full email address.';
          if (f.field === 'displayName') next.displayName = 'Check your name: up to 120 characters.';
        }
        setErrors(next);
        focusFirst(next);
      } else {
        setAlert('Something went wrong on our side. Please try again in a moment.');
      }
    } catch {
      setAlert('We couldn’t reach the clinic’s server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setResent(false);
    setAlert(null);
    setPaused(null);
    try {
      const { response } = await api.POST('/api/v1/auth/verify-email/resend', { body: { email: email.trim() } });
      if (response.status === 202) {
        setResent(true);
        wait.start();
      } else if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'resend' });
      } else {
        setAlert('Something went wrong on our side. Please try again in a moment.');
      }
    } catch {
      setAlert('We couldn’t reach the clinic’s server. Check your connection and try again.');
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const typed = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(typed)) {
      const errs = { code: 'Type the 6 numbers from the email.' };
      setErrors(errs);
      return focusFirst(errs);
    }
    setErrors({});
    setAlert(null);
    setPaused(null);
    setBusy(true);
    try {
      const verified = await api.POST('/api/v1/auth/verify-email', { body: { email: email.trim(), code: typed } });
      if (verified.response.status === 429) {
        setPaused({ until: retryAt(verified.response), reason: 'tries' });
        return;
      }
      if (verified.response.status !== 204) {
        const errs = { code: 'That code didn’t work, or it has expired. Check the email, or ask for a new code.' };
        setErrors(errs);
        return focusFirst(errs);
      }
      setStep('linking');
      const signedIn = await api.POST('/api/v1/auth/sign-in', { body: { email: email.trim(), password } });
      setPassword('');
      if (!signedIn.data) {
        window.location.replace('/sign-in?done=verified');
        return;
      }
      const linked = await api.POST('/api/v1/auth/invite', { body: { inviteCode: inviteCode.trim() } });
      setInviteCode('');
      window.location.replace(linked.data ? '/portal' : '/portal?invite=retry');
    } catch {
      setAlert('We couldn’t reach the clinic’s server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (step === 'linking') {
    return (
      <AuthFrame>
        <h1 ref={heading} tabIndex={-1}>
          Setting up your account
        </h1>
        <p className="sub" role="status">
          Your email is confirmed. Linking your account to your family’s record…
        </p>
        {alert ? <FormAlert text={alert} /> : null}
      </AuthFrame>
    );
  }

  if (step === 'code') {
    return (
      <AuthFrame>
        <h1 ref={heading} tabIndex={-1}>
          Check your email
        </h1>
        <p className="sub">
          We sent a 6-digit code to {email.trim()}. It works for 15 minutes. If this email already has an account,
          no code is sent: <Link href="/sign-in">sign in</Link> or reset your password instead.
        </p>
        {paused ? <Paused until={paused.until} reason={paused.reason} /> : null}
        {alert ? <FormAlert text={alert} /> : null}
        {resent ? (
          <div className="alert-box ok" role="status">
            <Icon name="mail" />
            <div>If the email can get a code, a new one is on its way. Older codes stop working.</div>
          </div>
        ) : null}
        <form className="auth-form" noValidate onSubmit={verify}>
          <TextField
            id="code"
            label="Code from the email"
            className="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={setCode}
            error={errors.code}
          />
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Checking…' : 'Confirm my email'}
          </button>
          <ResendButton left={wait.left} onSend={() => void resend()} />
          <CodeTips />
          <div className="auth-links">
            <button
              className="link-btn"
              type="button"
              onClick={() => {
                // Back to the details with everything kept in memory, so a typo is fixed without retyping.
                backFromCode.current = true;
                setCode('');
                setErrors({});
                setAlert(null);
                setPaused(null);
                setResent(false);
                setStep('details');
              }}
            >
              Wrong email? Change it
            </button>
          </div>
        </form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame foot={<ClinicContact lead="No invite code? Call or message the clinic and we’ll help." />}>
      <h1>Create a parent account</h1>
      <p className="sub">Use the invite code the clinic gave you. It links your account to your family’s record.</p>
      {paused ? <Paused until={paused.until} reason={paused.reason} /> : null}
      {alert ? <FormAlert text={alert} /> : null}
      <form className="auth-form" noValidate onSubmit={sendDetails}>
        <TextField
          id="inviteCode"
          label="Invite code"
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={24}
          value={inviteCode}
          onChange={setInviteCode}
          error={errors.inviteCode}
          errorFlag={errors.inviteCode === INVITE_INVALID_TEXT ? 'clinic' : undefined}
          hint="10 letters and numbers. Spaces and dashes don’t matter."
        />
        <TextField
          id="displayName"
          label="Your name"
          autoComplete="name"
          maxLength={120}
          value={displayName}
          onChange={setDisplayName}
          error={errors.displayName}
        />
        <TextField
          id="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          value={email}
          onChange={setEmail}
          error={errors.email}
        />
        <PasswordField
          id="password"
          label="Password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          error={errors.password}
          hint="At least 15 characters. A short sentence works well. You can use your password manager."
        />
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Create account'}
        </button>
        <div className="auth-links">
          <Link className="link-btn" href="/sign-in">
            I already have an account
          </Link>
          <Link className="link-btn" href="/sign-up/confirm" onClick={() => rememberEmailToConfirm(email.trim())}>
            Already have a code? Confirm your email
          </Link>
        </div>
      </form>
    </AuthFrame>
  );
}
