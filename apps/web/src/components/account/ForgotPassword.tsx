'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf, rememberEmailToConfirm, retryAt } from '@/lib/auth';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { AuthFrame, AuthHead } from './AuthFrame';
import { CodeField, CodeTips, ResendButton, useResendWait } from './CodeHelp';
import { PasswordField, TextField, passwordProblemText } from './Fields';
import { StepLine, stepTitle, useStepTitle } from './RecoveryCodes';
import { FormAlert, Paused, type PauseReason } from './SignIn';

// Forgot and reset password (SKILL.md §3.15, §3.16). The first answer is the same whether or not the email has
// an account. Clinic staff also give their authenticator code or a recovery code; the field appears when the
// API asks for it. A reset ends every session of the account (§3.11). "Send a new code" asks forgot-password
// again for the same email, which gives the same answer whether or not the email has an account (§3.15).
//
// `?first=1` (design/first-staff-sign-in/spec.md A-02, A-03): the same page and the same API calls, worded for a
// staff member setting her first password, with the step line. It changes only what the page shows; the API
// decides whether the code is a first-password code (ADR 0035). Saved, it goes to /sign-in?done=set.

type Errors = Partial<Record<'email' | 'code' | 'newPassword' | 'second', string>>;

export function ForgotPasswordFlow() {
  const [step, setStep] = useState<'email' | 'reset'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [staffStep, setStaffStep] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const [second, setSecond] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [paused, setPaused] = useState<{ until: Date | null; reason: PauseReason } | null>(null);
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [first, setFirst] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const backFromReset = useRef(false);
  // One request at a time: a new code would cancel the one being sent in.
  const inFlight = useRef(false);
  // The first code goes out from the email step, so the wait starts on the reset step.
  const wait = useResendWait(step === 'reset');

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('first') !== '1') return;
    const t = window.setTimeout(() => setFirst(true), 0);
    return () => window.clearTimeout(t);
  }, []);

  useStepTitle(first ? stepTitle(1) : null);

  useEffect(() => {
    if (step === 'reset') heading.current?.focus();
    else if (backFromReset.current) document.getElementById('email')?.focus();
  }, [step]);

  function focusFirst(errs: Errors) {
    const first = (['email', 'code', 'newPassword', 'second'] as const).find((k) => errs[k]);
    if (first) document.getElementById(first)?.focus();
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) {
      const errs = { email: 'Type the email you sign in with.' };
      setErrors(errs);
      return focusFirst(errs);
    }
    setErrors({});
    setAlert(null);
    setPaused(null);
    setBusy(true);
    try {
      const { data, error, response } = await api.POST('/api/v1/auth/forgot-password', { body: { email: email.trim() } });
      if (data) {
        setResent(false);
        setStep('reset');
      } else if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'tries' });
      } else if (problemOf(error)?.code === 'validation_failed') {
        const errs = { email: 'Check that this is a full email address.' };
        setErrors(errs);
        focusFirst(errs);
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
    if (inFlight.current) return;
    inFlight.current = true;
    setErrors({});
    setResent(false);
    setAlert(null);
    setPaused(null);
    try {
      const { data, response } = await api.POST('/api/v1/auth/forgot-password', { body: { email: email.trim() } });
      if (data) {
        setResent(true);
        setCode('');
        wait.start();
        document.getElementById('code')?.focus();
      } else if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'resend' });
      } else {
        setAlert('Something went wrong on our side. Please try again in a moment.');
      }
    } catch {
      setAlert('We couldn’t reach the clinic’s server. Check your connection and try again.');
    } finally {
      inFlight.current = false;
    }
  }

  async function reset(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const errs: Errors = {};
    const typedCode = code.replace(/\s/g, '');
    const typedSecond = second.replace(/\s/g, '');
    if (!/^\d{6}$/.test(typedCode)) errs.code = 'Type the 6 numbers from the email.';
    if ([...newPassword].length < 15) errs.newPassword = passwordProblemText('too_short', newPassword);
    if (staffStep && !useRecovery && !/^\d{6}$/.test(typedSecond)) errs.second = 'Type the 6 numbers from your authenticator app.';
    if (staffStep && useRecovery && typedSecond.length < 8) errs.second = 'Type one of your recovery codes.';
    setErrors(errs);
    setAlert(null);
    setPaused(null);
    if (Object.keys(errs).length) return focusFirst(errs);
    inFlight.current = true;
    setBusy(true);
    try {
      const body = {
        email: email.trim(),
        code: typedCode,
        newPassword,
        ...(staffStep ? (useRecovery ? { recoveryCode: typedSecond } : { totpCode: typedSecond }) : {}),
      };
      const { error, response } = await api.POST('/api/v1/auth/reset-password', { body });
      if (response.status === 204) {
        setNewPassword('');
        // Chosen by this page's own address, not by anything the API says (spec A-03).
        window.location.replace(first ? '/sign-in?done=set' : '/sign-in?done=reset');
        return;
      }
      const problem = problemOf(error);
      if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'tries' });
      } else if (problem?.code === 'second_factor_required') {
        setStaffStep(true);
        const next = { second: 'Clinic staff also type the code from their authenticator app.' };
        setErrors(next);
        setTimeout(() => focusFirst(next), 0);
      } else if (problem?.code === 'second_factor_invalid') {
        const next = { second: 'That code didn’t work. Check that your phone sets its time automatically, then type the newest code.' };
        setErrors(next);
        focusFirst(next);
      } else if (problem?.code === 'validation_failed' && problem.errors?.some((f) => f.field === 'newPassword')) {
        const f = problem.errors.find((x) => x.field === 'newPassword')!;
        const next = { newPassword: passwordProblemText(f.code, newPassword) };
        setErrors(next);
        focusFirst(next);
      } else if (problem?.code === 'code_invalid') {
        const next = { code: 'That code didn’t work, or it has expired. Check the email, or ask for a new code.' };
        setErrors(next);
        focusFirst(next);
      } else {
        setAlert('Something went wrong on our side. Please try again in a moment.');
      }
    } catch {
      setAlert('We couldn’t reach the clinic’s server. Check your connection and try again.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (step === 'reset') {
    return (
      <AuthFrame>
        {first ? (
          <>
            <StepLine n={1} />
            <AuthHead
              subBelow
              icon="mail"
              title="Choose your password"
              sub={`If ${email.trim()} has an account, we sent it a 6-digit code. It works for 15 minutes.`}
              headingRef={heading}
            />
          </>
        ) : (
          <>
            <h1 ref={heading} tabIndex={-1}>
              Set a new password
            </h1>
            <p className="sub">
              If {email.trim()} has an account, we sent it a 6-digit code. It works for 15 minutes.
            </p>
          </>
        )}
        {paused ? <Paused until={paused.until} reason={paused.reason} recovery={staffStep && paused.reason === 'tries'} /> : null}
        {alert ? <FormAlert text={alert} /> : null}
        {resent ? (
          <div className="alert-box ok" role="status">
            <Icon name="mail" />
            <div>If {email.trim()} has an account, a new code is on its way. Older codes stop working.</div>
          </div>
        ) : null}
        <form className="auth-form" noValidate onSubmit={reset}>
          <input type="email" name="username" autoComplete="username" value={email.trim()} readOnly hidden />
          <CodeField value={code} onChange={setCode} error={errors.code} />
          <PasswordField
            id="newPassword"
            label="New password"
            autoComplete="new-password"
            value={newPassword}
            onChange={setNewPassword}
            error={errors.newPassword}
            hint="At least 15 characters. A short sentence works well. You can use your password manager."
          />
          {staffStep ? (
            <>
              <TextField
                id="second"
                label={useRecovery ? 'Recovery code' : 'Code from your authenticator app'}
                className={useRecovery ? undefined : 'code'}
                inputMode={useRecovery ? 'text' : 'numeric'}
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={useRecovery ? 24 : 6}
                value={second}
                onChange={setSecond}
                error={errors.second}
              />
              <div className="auth-links stack">
                <button
                  className="link-btn"
                  type="button"
                  onClick={() => {
                    setUseRecovery((r) => !r);
                    setSecond('');
                    document.getElementById('second')?.focus();
                  }}
                >
                  {useRecovery ? 'Use the authenticator code instead' : 'Use a recovery code instead'}
                </button>
              </div>
            </>
          ) : null}
          {first ? null : <p className="form-note">Saving the new password signs you out on your other phones and computers.</p>}
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Saving…' : first ? 'Save password' : 'Save new password'}
          </button>
          <ResendButton left={wait.left} onSend={resend} />
          <CodeTips />
          {first ? (
            <p className="form-note">
              {/* W8: NEEDS CLINIC APPROVAL (notes.md §5, Q13). */}
              No email after a few minutes? Contact the project owner. <Flag kind="clinic" />
            </p>
          ) : (
            <p className="form-note">
              No code after a few minutes? If you started an account but never chose a password, finish that first.
            </p>
          )}
          <div className="auth-links">
            {first ? null : (
              <Link className="link-btn" href="/sign-up/confirm" onClick={() => rememberEmailToConfirm(email.trim())}>
                Finish your account
              </Link>
            )}
            <button
              className="link-btn"
              type="button"
              onClick={() => {
                backFromReset.current = true;
                setStep('email');
                setCode('');
                setErrors({});
                setAlert(null);
                setPaused(null);
                setResent(false);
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
    <AuthFrame>
      {first ? (
        <>
          <StepLine n={1} />
          <AuthHead subBelow icon="lock" title="Set your password" sub="Type the email the clinic set up for you. We’ll send a 6-digit code to it." />
        </>
      ) : (
        <>
          <h1>Reset your password</h1>
          <p className="sub">Type the email you sign in with. We’ll send a 6-digit code to it.</p>
        </>
      )}
      {paused ? <Paused until={paused.until} reason={paused.reason} /> : null}
      {alert ? <FormAlert text={alert} /> : null}
      <form className="auth-form" noValidate onSubmit={sendCode}>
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
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Send code'}
        </button>
        <div className="auth-links">
          <Link className="link-btn" href="/sign-in">
            Back to sign in
          </Link>
        </div>
      </form>
    </AuthFrame>
  );
}
