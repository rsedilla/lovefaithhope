'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { clockTime, currentSession, homeFor, problemOf, rememberEmailToConfirm, retryAt, signOut } from '@/lib/auth';
import { Flag, type FlagKind } from '../Flag';
import { Icon } from '../Icon';
import { AuthFrame, AuthHead } from './AuthFrame';
import { PasswordField, TextField } from './Fields';
import { FinishLink } from './FinishAccount';
import { EnrolFlow } from './FirstSignIn';

// Screen 01 (design/staff-dashboard): one sign-in for families and clinic staff. The API answers the same for
// a wrong password and an unknown email (§3.15); a pause after too many tries says when to try again (§3.18).

/**
 * Why a 429 pause happened, so the box says the right thing for that place (design/parent-account research §3).
 * The API gives one answer for every limit (`too_many_attempts`, plus Retry-After when the end is known), so
 * only the screen knows which action was paused:
 * - `sign-in`: the sign-in and second-step screens (§3.18's per-account cool-down is the usual cause);
 * - `tries`: sign-up, the email-code and reset steps (many requests in a short time);
 * - `resend`: "Send a new code";
 * - `invite`: the invite box. The invite's own limit (§3.21) answers `invite_locked` instead, worded in the
 *   portal next to the field, so this box only covers the shared per-IP limit (§3.18) and a busy account row.
 */
export type PauseReason = 'sign-in' | 'tries' | 'resend' | 'invite';

const PAUSE_TITLE: Record<PauseReason, string> = {
  'sign-in': 'Sign-in is paused for 15 minutes',
  tries: 'Please wait before trying again',
  resend: 'Please wait before asking for another code',
  invite: 'Invite codes are paused for now',
};

const PAUSE_WHY: Record<PauseReason, string> = {
  'sign-in': 'There were too many wrong tries on this account. This protects children’s records.',
  tries: 'There were a lot of tries in a short time.',
  resend: 'There were a lot of requests in a short time. Your last code still works until it expires.',
  invite: 'There were a lot of tries in a short time. This protects children’s records.',
};

export function Paused({
  until,
  reason,
  recovery = false,
  tail,
  flag = false,
}: {
  until: Date | null;
  reason: PauseReason;
  recovery?: boolean;
  /** One more sentence for this place (spec A-06 "You can finish setting up after the pause.", A-11 W28). */
  tail?: string;
  /** Shows NEEDS CLINIC APPROVAL for the built "This protects children's records." (W10, W28). */
  flag?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [until]);
  const when =
    reason === 'resend'
      ? until
        ? ` You can ask again at ${clockTime(until)}.`
        : ' You can ask again in a few minutes.'
      : until
        ? ` Try again at ${clockTime(until)}.`
        : reason === 'sign-in'
          ? ' Please try again later.'
          : ' Please try again in a few minutes.';
  return (
    <div className="alert-box" role="alert" tabIndex={-1} ref={ref}>
      <Icon name="lock" />
      <div>
        <b>{PAUSE_TITLE[reason]}</b>
        {PAUSE_WHY[reason]}
        {when}
        {recovery ? ' Recovery codes also wait until then.' : ''}
        {tail ? ` ${tail}` : ''}
        {flag ? (
          <>
            {' '}
            <Flag kind="clinic" />
          </>
        ) : null}
      </div>
    </div>
  );
}

/**
 * A plain-words error box; `link` adds one way forward after the text, `flag` marks words that wait for approval
 * (SKILL.md §1.9). Focus moves to it when it appears.
 */
export function FormAlert({ text, link, flag }: { text: string; link?: { href: string; label: string }; flag?: FlagKind }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [text]);
  return (
    <div className="alert-box" role="alert" tabIndex={-1} ref={ref}>
      <Icon name="alert" />
      <div>
        {text}
        {link ? (
          <>
            {' '}
            <Link className="alert-link" href={link.href}>
              {link.label}
            </Link>
          </>
        ) : null}
        {flag ? (
          <>
            {' '}
            <Flag kind={flag} />
          </>
        ) : null}
      </div>
    </div>
  );
}

export function SignInForm() {
  const [notice, setNotice] = useState<'verified' | 'reset' | 'set' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [paused, setPaused] = useState<Date | null | undefined>(undefined);

  // A notice from the step before (account ready, password changed). No session check here: a visit to the
  // sign-in page shouldn't cost a request that answers 401, and signing in replaces any old session anyway.
  useEffect(() => {
    const done = new URLSearchParams(window.location.search).get('done');
    if (done !== 'verified' && done !== 'reset' && done !== 'set') return;
    const t = window.setTimeout(() => setNotice(done), 0);
    return () => window.clearTimeout(t);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: { email?: string; password?: string } = {};
    if (!email.trim()) errs.email = 'Type your email.';
    if (!password) errs.password = 'Type your password.';
    setFieldErrors(errs);
    setAlert(null);
    setRefused(false);
    if (errs.email || errs.password) {
      document.getElementById(errs.email ? 'email' : 'password')?.focus();
      return;
    }
    setBusy(true);
    try {
      const { data, error, response } = await api.POST('/api/v1/auth/sign-in', { body: { email: email.trim(), password } });
      if (data) {
        setPassword('');
        // Straight from "Your password is set" (A-04) to the set-up (A-05), which then shows no "Welcome back".
        const next = data.stage === 'enrol' && notice === 'set' ? '/sign-in/code?step=app&new=1' : homeFor(data.stage, data.area);
        window.location.replace(next);
        return;
      }
      const problem = problemOf(error);
      if (response.status === 429) {
        setPaused(retryAt(response));
      } else if (problem?.code === 'validation_failed') {
        setFieldErrors({ email: 'Check that this is a full email address.' });
        document.getElementById('email')?.focus();
      } else if (response.status === 401) {
        // One answer for a wrong password, an unknown email and an account never finished; it never says which (§3.15).
        // "Finish your account" gets the email in memory only (never the URL or storage, §3.7).
        rememberEmailToConfirm(email.trim());
        setRefused(true);
        setAlert('That email and password don’t match. Check them, or reset your password. Started an account but never chose a password?');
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
    <AuthFrame foot="Clinic staff confirm with a code from their authenticator app after this step.">
      <AuthHead icon="signin" title="Sign in" sub="For families and clinic staff." />
      {notice === 'verified' ? (
        <div className="alert-box ok" role="status">
          <Icon name="check" />
          <div>Your account is ready. Sign in to continue.</div>
        </div>
      ) : null}
      {notice === 'set' ? (
        <div className="alert-box ok" role="status">
          <Icon name="check" />
          <div>Your password is set. Sign in to continue.</div>
        </div>
      ) : null}
      {notice === 'reset' ? (
        <div className="alert-box ok" role="status">
          <Icon name="check" />
          <div>Your password is changed. Sign in with the new one.</div>
        </div>
      ) : null}
      {paused !== undefined ? <Paused until={paused} reason="sign-in" /> : null}
      {alert ? <FormAlert text={alert} link={refused ? { href: '/sign-up/confirm', label: 'Finish your account' } : undefined} /> : null}
      <form className="auth-form" noValidate onSubmit={submit}>
        <TextField
          id="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          value={email}
          onChange={setEmail}
          error={fieldErrors.email}
        />
        <PasswordField
          id="password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          error={fieldErrors.password}
          hint="You can paste your password or use a password manager."
        />
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
          {busy ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Signing in…
            </>
          ) : (
            'Sign in'
          )}
        </button>
        <div className="auth-links">
          <Link className="link-btn" href="/forgot-password">
            Forgot your password?
          </Link>
          <Link className="link-btn" href="/sign-up">
            New here? Create an account
          </Link>
          <FinishLink />
        </div>
      </form>
    </AuthFrame>
  );
}

// Screens 02 and 03: the second step for staff, with a recovery code as the fallback (§3.13, §3.14).
export function SecondStepForm() {
  const [who, setWho] = useState<string | null>(null);
  const [stage, setStage] = useState<'loading' | 'code' | 'enrol'>('loading');
  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [paused, setPaused] = useState<Date | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void currentSession().then((r) => {
      if (!live) return;
      if (r.kind === 'signed_out') {
        window.location.replace('/sign-in');
        return;
      }
      if (r.kind === 'signed_in') {
        if (r.session.stage === 'ready') {
          window.location.replace(homeFor('ready', r.session.area));
          return;
        }
        setWho(r.session.email);
        setStage(r.session.stage === 'enrol' ? 'enrol' : 'code');
      }
    });
    return () => {
      live = false;
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const typed = code.replace(/\s/g, '');
    if (!useRecovery && !/^\d{6}$/.test(typed)) {
      setFieldError('Type the 6 numbers from your authenticator app.');
      document.getElementById('code')?.focus();
      return;
    }
    if (useRecovery && typed.length < 8) {
      setFieldError('Type one of your recovery codes.');
      document.getElementById('code')?.focus();
      return;
    }
    setFieldError(null);
    setBusy(true);
    try {
      const body = useRecovery ? { recoveryCode: typed } : { code: typed };
      const { data, error, response } = await api.POST('/api/v1/auth/second-factor', { body });
      if (data) {
        window.location.replace('/staff/calendar');
        return;
      }
      setCode('');
      if (response.status === 429) {
        setPaused(retryAt(response));
      } else if (response.status === 401 || response.status === 403) {
        window.location.replace('/sign-in');
      } else if (problemOf(error)?.code === 'code_invalid' && !useRecovery) {
        setFieldError('That code didn’t work. Check that your phone sets its time automatically, then type the newest code.');
        document.getElementById('code')?.focus();
      } else {
        setFieldError(useRecovery ? 'That recovery code didn’t work, or it was already used.' : 'That code didn’t work.');
        document.getElementById('code')?.focus();
      }
    } catch {
      setFieldError('We couldn’t reach the clinic’s server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const isPaused = paused !== undefined;
  const otherAccount = (
    <Link className="link-btn" href="/sign-in" onClick={(e) => {
      e.preventDefault();
      void signOut(false, '/sign-in');
    }}>
      Sign in with a different account
    </Link>
  );

  if (stage === 'enrol') {
    // First set-up (A-05 to A-08): no authenticator yet on this account (ADR 0044).
    return <EnrolFlow />;
  }

  return (
    <AuthFrame
      foot={
        <>
          Lost your phone? Use a recovery code. No codes? Contact the project owner for a reset.{' '}
          <Flag kind="clinic" />
        </>
      }
    >
      <span className="chip-step">
        <Icon name="shield" />
        Step 2 of 2
      </span>
      <AuthHead icon="shield" title={useRecovery ? 'Enter a recovery code' : 'Enter your 6-digit code'} />
      <p className="sub">
        {useRecovery
          ? 'Type one of the recovery codes you saved when you set up your authenticator. Each code works once.'
          : 'Open your authenticator app and type the code for Love Faith Hope.'}
        {who ? ` Signed in as ${who}.` : ''}
      </p>
      {isPaused ? <Paused until={paused} reason="sign-in" recovery /> : null}
      <form className="auth-form" noValidate onSubmit={submit}>
        <TextField
          id="code"
          label={useRecovery ? 'Recovery code' : 'Code'}
          className={useRecovery ? undefined : 'code'}
          inputMode={useRecovery ? 'text' : 'numeric'}
          autoComplete={useRecovery ? 'off' : 'one-time-code'}
          autoCapitalize="characters"
          maxLength={useRecovery ? 24 : 6}
          placeholder={useRecovery ? undefined : '000000'}
          value={code}
          onChange={setCode}
          disabled={isPaused || stage === 'loading'}
          error={fieldError}
          hint={
            isPaused
              ? 'You can type a code again after the pause.'
              : useRecovery
                ? 'Spaces and dashes don’t matter.'
                : 'The code changes every 30 seconds. Type the newest one.'
          }
        />
        <button
          className="btn btn-primary btn-block"
          type="submit"
          disabled={busy || stage === 'loading'}
          aria-disabled={isPaused ? true : undefined}
          onClick={(e) => {
            if (isPaused) e.preventDefault();
          }}
        >
          {busy ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Checking…
            </>
          ) : (
            'Continue'
          )}
        </button>
        <div className="auth-links stack">
          {isPaused ? null : (
            <button
              className="link-btn"
              type="button"
              onClick={() => {
                setUseRecovery((r) => !r);
                setCode('');
                setFieldError(null);
                document.getElementById('code')?.focus();
              }}
            >
              {useRecovery ? 'Use the authenticator code instead' : 'Use a recovery code instead'}
            </button>
          )}
          {otherAccount}
        </div>
      </form>
    </AuthFrame>
  );
}
