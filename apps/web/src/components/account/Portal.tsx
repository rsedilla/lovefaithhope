'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf, retryAt, signOut } from '@/lib/auth';
import { Icon } from '../Icon';
import { AppShell, ShellLoading } from './AppShell';
import { Upcoming } from '../portal/Upcoming';
import { ClinicContact } from './CodeHelp';
import { TextField } from './Fields';
import { usePrivatePage } from './PrivateGuard';
import { FormAlert, Paused } from './SignIn';

// The parent portal's home: who is signed in, the invite box until the account is linked to the family's record
// (§3.20, §3.21), then the family's upcoming appointments and "Book a session" (build step (c) of ADR 0046), and
// sign-out.
// The invite answers send the parent to the clinic for a new code or a staff link; no staff screen does that yet,
// so those lines carry NEEDS CLINIC APPROVAL until the clinic's process exists (SKILL.md §1.9). Both states give
// Call and Messenger as the way forward (design/parent-account research, screens 08 and 11). "Sign out on all
// devices" sits under the card so the card has one main action (§3.10 keeps it reachable).

const INVITE_TEXT: Record<string, string> = {
  invite_invalid: 'That invite code didn’t work. Check it, or ask the clinic for a new one.',
  invite_needs_staff: 'The clinic needs to link this for you. Please call or message the clinic.',
  invite_locked: 'Too many wrong invite codes. Please call or message the clinic.',
};

export function PortalHome() {
  const session = usePrivatePage('portal');
  const [linked, setLinked] = useState<boolean | null>(null);
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorFlagged, setErrorFlagged] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [paused, setPaused] = useState<Date | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [justLinked, setJustLinked] = useState(false);
  const done = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!session) return;
    void api.GET('/api/v1/portal/me').then(({ data }) => {
      setLinked(data ? data.linked : null);
      if (data && !data.linked && new URLSearchParams(window.location.search).get('invite') === 'retry') {
        setAlert('Your account is ready, but the invite code didn’t link. Please type it again.');
      }
    });
  }, [session]);

  async function redeem(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteCode.trim()) {
      setError('Type the invite code the clinic gave you.');
      setErrorFlagged(false);
      document.getElementById('inviteCode')?.focus();
      return;
    }
    setError(null);
    setAlert(null);
    setBusy(true);
    try {
      const { data, error: err, response } = await api.POST('/api/v1/auth/invite', { body: { inviteCode: inviteCode.trim() } });
      if (data) {
        setInviteCode('');
        setLinked(true);
        setJustLinked(true);
        setTimeout(() => done.current?.focus(), 0);
        return;
      }
      const code = problemOf(err)?.code ?? '';
      if (code === 'too_many_attempts') {
        setPaused(retryAt(response));
      } else {
        setError(INVITE_TEXT[code] ?? 'Something went wrong on our side. Please try again in a moment.');
        setErrorFlagged(code in INVITE_TEXT);
        document.getElementById('inviteCode')?.focus();
      }
    } catch {
      setAlert('We couldn’t reach the clinic’s server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!session) return <ShellLoading />;

  // In the parent app shell (design/emc-style/spec-option-b.md §2). Once linked, the home lists the family's
  // upcoming appointments (spec §4, kept minimal: each opens its appointment page, where payment and changes are).
  return (
    <AppShell kind="parent" active="appointments" session={session}>
      <div className="phead">
        <div>
          <h1 tabIndex={-1}>Hello, {session.displayName}</h1>
          <p>Signed in as {session.email}.</p>
        </div>
        {linked === true ? (
          <a className="btn btn-ghost" href="/portal/book">
            <Icon name="plus" />
            Book a session
          </a>
        ) : null}
      </div>
      {linked === true && justLinked ? (
        <div className="alert-box ok bk-banner" role="status" tabIndex={-1} ref={done}>
          <Icon name="check" />
          <div>
            <b>Your account is linked to your family’s record.</b>
            You can book a session now.
          </div>
        </div>
      ) : null}
      {linked === true ? <Upcoming /> : null}
      {linked === false ? (
        <section className="card portal-card" aria-label="Your account">
          <p className="status-line">
            <Icon name="link" />
            Not linked yet
          </p>
          <p className="portal-why">The invite code from the clinic links your account to your family’s record.</p>
          {paused !== undefined ? <Paused until={paused} reason="invite" /> : null}
          {alert ? <FormAlert text={alert} /> : null}
          <form className="auth-form" noValidate onSubmit={redeem}>
            <TextField
              id="inviteCode"
              label="Invite code from the clinic"
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={24}
              value={inviteCode}
              onChange={setInviteCode}
              error={error}
              errorFlag={errorFlagged ? 'clinic' : undefined}
              hint="10 letters and numbers. Spaces and dashes don’t matter."
            />
            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy ? 'Linking…' : 'Link my account'}
            </button>
          </form>
          <ClinicContact className="in-card" lead="No invite code? Call or message the clinic." />
        </section>
      ) : null}
      {/* Under the card, so the card keeps one main action; §3.10 keeps "all devices" reachable. */}
      <div className="auth-links stack portal-foot">
        <button className="link-btn" type="button" onClick={() => void signOut()}>
          Sign out
        </button>
        <button className="link-btn" type="button" onClick={() => void signOut(true)}>
          Sign out on all devices
        </button>
      </div>
    </AppShell>
  );
}
