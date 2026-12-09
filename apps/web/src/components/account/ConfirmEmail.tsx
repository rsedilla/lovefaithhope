'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/api/client';
import { emailWaitingToConfirm, forgetEmailToConfirm, problemOf, retryAt } from '@/lib/auth';
import { Icon } from '../Icon';
import { AuthFrame } from './AuthFrame';
import { CodeTips, ResendButton, useResendWait } from './CodeHelp';
import { TextField } from './Fields';
import { FormAlert, Paused, type PauseReason } from './SignIn';

// "Confirm your email", reachable on its own (design/parent-account research, screen 07 change 1). A parent
// whose tab reloaded during the sign-up code step, or who signs in before confirming, finishes here with the
// email, the code and "Send a new code". It uses verify-email and verify-email/resend, which answer the same
// whether or not the email has an account waiting (SKILL.md §3.15). Nothing goes into browser storage (§3.7).
// The invite code is typed in the portal after sign-in, which already handles an account not linked yet.

type Errors = Partial<Record<'email' | 'code', string>>;

export function ConfirmEmailFlow() {
  const [email, setEmail] = useState(emailWaitingToConfirm);
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [paused, setPaused] = useState<{ until: Date | null; reason: PauseReason } | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wait = useResendWait(false);

  function focusFirst(errs: Errors) {
    const first = (['email', 'code'] as const).find((k) => errs[k]);
    if (first) document.getElementById(first)?.focus();
  }

  async function resend() {
    if (!email.trim()) {
      const errs = { email: 'Type your email, then ask for a new code.' };
      setErrors(errs);
      return focusFirst(errs);
    }
    setErrors({});
    setAlert(null);
    setPaused(null);
    setSentTo(null);
    try {
      const { response, error } = await api.POST('/api/v1/auth/verify-email/resend', { body: { email: email.trim() } });
      if (response.status === 202) {
        setSentTo(email.trim());
        setCode(''); // older codes stop working
        wait.start();
        document.getElementById('code')?.focus();
      } else if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'resend' });
      } else if (problemOf(error)?.code === 'validation_failed') {
        const errs = { email: 'Check that this is a full email address.' };
        setErrors(errs);
        focusFirst(errs);
      } else {
        setAlert('Something went wrong on our side. Please try again in a moment.');
      }
    } catch {
      setAlert('We couldn’t reach the clinic’s server. Check your connection and try again.');
    }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    const errs: Errors = {};
    const typed = code.replace(/\s/g, '');
    if (!email.trim()) errs.email = 'Type the email you signed up with.';
    if (!/^\d{6}$/.test(typed)) errs.code = 'Type the 6 numbers from the email.';
    setErrors(errs);
    setAlert(null);
    setPaused(null);
    if (Object.keys(errs).length) return focusFirst(errs);
    setBusy(true);
    try {
      const { response, error } = await api.POST('/api/v1/auth/verify-email', { body: { email: email.trim(), code: typed } });
      if (response.status === 204) {
        forgetEmailToConfirm();
        window.location.replace('/sign-in?done=verified');
        return;
      }
      if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'tries' });
      } else if (problemOf(error)?.code === 'validation_failed') {
        const next = { email: 'Check that this is a full email address.' };
        setErrors(next);
        focusFirst(next);
      } else if (response.status === 400) {
        // The same answer for a wrong code, an expired one, and an email with nothing waiting (§3.15).
        const next = { code: 'That code didn’t work, or it has expired. Check the email, or ask for a new code.' };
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

  return (
    <AuthFrame>
      <h1>Confirm your email</h1>
      <p className="sub">
        Type the email you signed up with and the 6-digit code we sent to it. A code works for 15 minutes. No code,
        or it expired? Ask for a new one below.
      </p>
      {paused ? <Paused until={paused.until} reason={paused.reason} /> : null}
      {alert ? <FormAlert text={alert} /> : null}
      {sentTo ? (
        <div className="alert-box ok" role="status">
          <Icon name="mail" />
          <div>If {sentTo} is waiting to be confirmed, a new code is on its way. Older codes stop working.</div>
        </div>
      ) : null}
      <form className="auth-form" noValidate onSubmit={confirm}>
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
          <Link className="link-btn" href="/sign-in">
            Back to sign in
          </Link>
        </div>
      </form>
    </AuthFrame>
  );
}
