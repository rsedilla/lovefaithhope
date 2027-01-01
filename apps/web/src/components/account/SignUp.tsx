'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf, rememberEmailToConfirm, retryAt } from '@/lib/auth';
import { AuthFrame } from './AuthFrame';
import { ClinicContact } from './CodeHelp';
import { TextField } from './Fields';
import { FinishAccountFlow, FinishForm, FinishLink, SIGN_IN_AFTER_SAVE, signInNewAccount } from './FinishAccount';
import { FormAlert, Paused, type PauseReason } from './SignIn';

// Parent sign-up, invite only (design/sign-up-password-last/spec.md; SKILL.md §3.2, §3.20, §3.21; ADR 0071, ADR 0072).
// Page 1: the invite code and the email, checked together by the API. Page 2: the emailed code, the name and the
// password, saved together (FinishForm). Then it signs in and links the account with the invite code.
// The invite code stays in this page's memory only, never in storage or the address, and is dropped at the end.

// One answer for every reason (wrong, used or expired code, another email), so the words don't say which.
const REFUSED =
  'That invite code and email didn’t work together. Check both, and use the email you gave the clinic. Still not working? Ask the clinic for help.';

/** The address while page 2 shows, so a reload opens "Finish your account" and not an empty page 1. */
const FINISH_PATH = '/sign-up/confirm';

type Step = 'start' | 'finish' | 'linking';
type Errors = Partial<Record<'inviteCode' | 'email', string>>;

export function SignUpFlow() {
  // Back and then Forward to page 2 brings its address back with an empty form: that is "Finish your account" too.
  const [reopened] = useState(() => typeof window !== 'undefined' && window.location.pathname === FINISH_PATH);
  return reopened ? <FinishAccountFlow /> : <SignUpSteps />;
}

function SignUpSteps() {
  const [step, setStep] = useState<Step>('start');
  const [inviteCode, setInviteCode] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [paused, setPaused] = useState<{ until: Date | null; reason: PauseReason } | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const cameBack = useRef(false);

  useEffect(() => {
    if (step !== 'start') heading.current?.focus();
    else if (cameBack.current) document.getElementById('inviteCode')?.focus();
  }, [step]);

  function fail(errs: Errors) {
    setErrors(errs);
    const first = (['inviteCode', 'email'] as const).find((k) => errs[k]);
    if (first) document.getElementById(first)?.focus();
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setAlert(null);
    setPaused(null);
    const errs: Errors = {};
    if (!inviteCode.trim()) errs.inviteCode = 'Type the invite code the clinic gave you.';
    if (!email.trim()) errs.email = 'Type your email.';
    if (Object.keys(errs).length) return fail(errs);
    setBusy(true);
    try {
      const { data, error, response } = await api.POST('/api/v1/auth/sign-up', {
        body: { inviteCode: inviteCode.trim(), email: email.trim() },
      });
      if (data) {
        rememberEmailToConfirm(email.trim());
        window.history.replaceState(null, '', FINISH_PATH);
        setStep('finish');
        return;
      }
      const problem = problemOf(error);
      if (response.status === 429) {
        setPaused({ until: retryAt(response), reason: 'tries' });
      } else if (problem?.code === 'invite_invalid') {
        setAlert(REFUSED);
      } else if (problem?.code === 'validation_failed' && problem.errors?.length) {
        const next: Errors = {};
        for (const f of problem.errors) {
          if (f.field === 'inviteCode') next.inviteCode = 'Check the invite code: it has 10 letters and numbers.';
          if (f.field === 'email') next.email = 'Check that this is a full email address.';
        }
        fail(next);
      } else {
        setAlert('Something went wrong on our side. Please try again in a moment.');
      }
    } catch {
      setAlert('We couldn’t reach the clinic’s server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function signInAndLink(to: string, password: string) {
    setStep('linking');
    if (!(await signInNewAccount(to, password))) {
      window.location.replace(SIGN_IN_AFTER_SAVE);
      return;
    }
    let linked = false;
    try {
      linked = Boolean((await api.POST('/api/v1/auth/invite', { body: { inviteCode: inviteCode.trim() } })).data);
    } catch {
      // The portal asks for the invite code again.
    }
    setInviteCode('');
    window.location.replace(linked ? '/portal' : '/portal?invite=retry');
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
      </AuthFrame>
    );
  }

  if (step === 'finish') {
    return (
      <AuthFrame foot={<ClinicContact lead="Can’t open this email? Call or message the clinic and we’ll help." />}>
        <h1 ref={heading} tabIndex={-1}>
          Check your email
        </h1>
        <p className="sub">
          Look for a 6-digit code in {email.trim()}. It works for 15 minutes. Type it here, then your name and a password.
        </p>
        <FinishForm
          email={email}
          justSent
          sentText={() => 'If the email can get a code, a new one is on its way. Older codes stop working.'}
          lastLink={
            <button
              className="link-btn"
              type="button"
              onClick={() => {
                cameBack.current = true;
                window.history.replaceState(null, '', '/sign-up');
                setStep('start');
              }}
            >
              Back to the invite code
            </button>
          }
          onSaved={signInAndLink}
        />
      </AuthFrame>
    );
  }

  return (
    <AuthFrame foot={<ClinicContact lead="No invite code? Call or message the clinic and we’ll help." />}>
      <h1>Create a parent account</h1>
      <p className="sub">Use the invite code the clinic gave you. It links your account to your family’s record.</p>
      {paused ? <Paused until={paused.until} reason={paused.reason} /> : null}
      {alert ? <FormAlert text={alert} flag={alert === REFUSED ? 'clinic' : undefined} /> : null}
      <form className="auth-form" noValidate onSubmit={sendCode}>
        <TextField
          id="inviteCode"
          label="Invite code"
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={24}
          value={inviteCode}
          onChange={setInviteCode}
          error={errors.inviteCode}
          hint="10 letters and numbers. Spaces and dashes don’t matter."
        />
        <TextField
          id="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          value={email}
          onChange={setEmail}
          error={errors.email}
          hint="Use the email you gave the clinic. The invite code works only with that email."
          hintFlag="clinic"
        />
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Email me a code'}
        </button>
        <div className="auth-links">
          <Link className="link-btn" href="/sign-in">
            I already have an account
          </Link>
          <FinishLink email={email} />
        </div>
      </form>
    </AuthFrame>
  );
}
