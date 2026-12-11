'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { currentSession, homeFor, problemOf, retryAt } from '@/lib/auth';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { AppShell, ShellLoading } from './AppShell';
import { PasswordField } from './Fields';
import { usePrivatePage } from './PrivateGuard';
import { CodesBlock, RECOVERY_SUB, useLeaveGuard } from './RecoveryCodes';
import { Paused } from './SignIn';

// Sign-in settings and new recovery codes (design/first-staff-sign-in/spec.md §3b, A-10 to A-12; SKILL.md §3.13;
// ADR 0044 Decision 3, ADR 0045). The count is two numbers from the API, never a code. New codes always need the
// password; the answer carries the 10 codes once, and they stay in this page's memory only (§3.7). There is no
// Idempotency-Key: a second press after a lost answer makes another set, which W29 tells her (ADR 0045).

const LOST = 'Lost your phone later? Use a recovery code. No codes? Contact the project owner for a reset.';

/** After a 401 from a staff call: back to sign-in, or to the second step if that is what is missing. */
function reroute(): void {
  void currentSession().then((r) =>
    window.location.replace(r.kind === 'signed_in' ? homeFor(r.session.stage, r.session.area) : '/sign-in'),
  );
}

/** W36: the number of unused codes, never a code (ADR 0045 Decision 2). Plain text, not a live region. */
function CodesLeft({ unused, setSize }: { unused: number; setSize: number }) {
  return (
    <div className="count">
      <p>
        <Icon name={unused === 0 ? 'alert' : 'key'} />
        <b>{unused === 0 ? 'No recovery codes left.' : `${unused} of ${setSize} recovery codes left.`}</b>
      </p>
      {unused === 0 ? (
        <p className="hint">Make a new set now, so you can still sign in if you lose your phone.</p>
      ) : unused <= 3 ? (
        <p className="hint">Running low. Make a new set soon.</p>
      ) : null}
    </div>
  );
}

/** A-10, /staff/account. */
export function SignInSettings() {
  const session = usePrivatePage('staff');
  const [count, setCount] = useState<{ unused: number; setSize: number } | null>(null);
  const [saved, setSaved] = useState(false);

  // W34 after A-12: once, and not kept on reload (the address is put back at once).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('saved') !== '1') return;
    window.history.replaceState(null, '', '/staff/account');
    const t = window.setTimeout(() => setSaved(true), 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!session) return;
    let live = true;
    void api
      .GET('/api/v1/auth/recovery-codes')
      .then(({ data, response }) => {
        if (!live) return;
        if (response.status === 401) return reroute();
        // If the count can't be read, the panel is left out and the rest of the page works (spec A-10).
        if (data) setCount(data);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [session]);

  if (!session) return <ShellLoading />;

  return (
    <AppShell kind="staff" active="account" session={session}>
      <div className="acct">
        <h1 tabIndex={-1}>Sign-in settings</h1>
        <p className="sub">Signed in as {session.email}.</p>
        {saved ? (
          <div className="alert-box ok" role="status">
            <Icon name="check" />
            <div>
              <b>New recovery codes saved.</b>Your old codes no longer work. If you kept the old list on paper or in a file, throw
              it away or delete it.
            </div>
          </div>
        ) : null}
        <section className="card" aria-labelledby="rc-title">
          <div className="card-head">
            <span className="tile-ic" aria-hidden="true">
              <Icon name="key" />
            </span>
            <h2 id="rc-title">Recovery codes</h2>
          </div>
          <p className="card-text">
            If you lose your phone, a recovery code signs you in. Each code works once. We show a set only once, when it is made.
          </p>
          {count ? <CodesLeft unused={count.unused} setSize={count.setSize} /> : null}
          {/* A full page load, so the browser's Back button from the codes screen leaves the document (leave guard). */}
          <a className="btn btn-primary btn-block" href="/staff/account/recovery-codes">
            Make new recovery codes
          </a>
        </section>
        <p className="form-note acct-foot">
          {LOST} <Flag kind="clinic" />
        </p>
      </div>
    </AppShell>
  );
}

/** A-11 and A-12, /staff/account/recovery-codes. */
export function NewRecoveryCodes() {
  const session = usePrivatePage('staff');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState<Date | null | undefined>(undefined);
  const [net, setNet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [madeAt, setMadeAt] = useState<Date | null>(null);
  const [saved, setSaved] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const netBox = useRef<HTMLDivElement>(null);
  const shown = useRef(false);

  const leave = useLeaveGuard(
    codes !== null && !saved,
    'Your new codes are already made, and your old codes have stopped working. If you leave now, these new codes can’t be shown again, and you’d need to make another set.',
  );

  // Focus on the h1 when the page is ready and when the codes appear (spec §3b "Shared parts").
  useEffect(() => {
    if (!session) return;
    if (codes && !shown.current) {
      shown.current = true;
      heading.current?.focus();
    } else if (!codes) {
      heading.current?.focus();
    }
  }, [session, codes]);

  useEffect(() => {
    if (net) netBox.current?.focus();
  }, [net]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || paused !== undefined) return;
    setNet(false);
    if (!password) {
      setError('Type your password.');
      document.getElementById('current-password')?.focus();
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const { data, error: problem, response } = await api.POST('/api/v1/auth/recovery-codes', {
        body: { currentPassword: password },
      });
      if (data) {
        setPassword('');
        setMadeAt(new Date());
        setCodes(data.codes);
        return;
      }
      const code = problemOf(problem)?.code;
      if (response.status === 429) {
        setPaused(retryAt(response));
      } else if (response.status === 401) {
        reroute();
      } else if (code === 'password_required') {
        setError('Type your password.');
        document.getElementById('current-password')?.focus();
      } else if (code === 'password_wrong') {
        setError('That password doesn’t match. Your recovery codes have not changed.');
        const field = document.getElementById('current-password') as HTMLInputElement | null;
        field?.focus();
        field?.select();
      } else {
        setNet(true);
      }
    } catch {
      setNet(true);
    } finally {
      setBusy(false);
    }
  }

  if (!session) return <ShellLoading />;

  if (codes && madeAt) {
    return (
      <AppShell kind="staff" active="account" session={session}>
        <div className="acct">
          <div className="alert-box ok" role="status">
            <Icon name="check" />
            <div>
              <b>New codes made.</b>Your old recovery codes no longer work.
            </div>
          </div>
          <h1 ref={heading} tabIndex={-1}>
            Save your new recovery codes
          </h1>
          <p className="sub">{RECOVERY_SUB}</p>
          <div className="card">
            <CodesBlock
              codes={codes}
              madeAt={madeAt}
              doneLabel="Back to Sign-in settings"
              onSavedChange={setSaved}
              onDone={() => {
                setCodes(null);
                window.location.replace('/staff/account?saved=1');
              }}
            />
          </div>
        </div>
        {leave}
      </AppShell>
    );
  }

  const isPaused = paused !== undefined;
  return (
    <AppShell kind="staff" active="account" session={session}>
      <div className="acct">
        <a className="link-btn back" href="/staff/account">
          <Icon name="chevl" />
          Sign-in settings
        </a>
        <h1 ref={heading} tabIndex={-1}>
          Make new recovery codes
        </h1>
        <p className="sub">Make a new set if you lost your codes, used most of them, or think someone else has seen them.</p>
        <div className="card">
          {isPaused ? (
            <Paused
              until={paused}
              reason="sign-in"
              tail="Your recovery codes have not changed. You can make new ones after the pause."
              flag
            />
          ) : null}
          {net ? (
            <div className="alert-box" role="alert" tabIndex={-1} ref={netBox}>
              <Icon name="alert" />
              <div>
                <b>We couldn’t reach the clinic’s server.</b>We can’t tell whether new codes were made. Check your connection and try
                again: a new set replaces any set made just now.
              </div>
            </div>
          ) : null}
          <div className="warn">
            <Icon name="alert" />
            <div>
              <b>Your current codes stop working straight away.</b>When you make new ones, every code you saved before stops
              working, even the ones you haven’t used.
            </div>
          </div>
          <p className="tip">
            <Icon name="info" />
            <span>We show the 10 new codes only once. Have pen and paper or your password manager ready.</span>
          </p>
          <form className="auth-form" noValidate onSubmit={submit}>
            <input type="email" name="username" autoComplete="username" value={session.email} readOnly hidden />
            <PasswordField
              id="current-password"
              label="Your password"
              autoComplete="current-password"
              value={password}
              onChange={setPassword}
              error={error}
              disabled={isPaused}
              readOnly={busy}
              hint="We ask for it every time you make new codes."
            />
            <button
              className="btn btn-primary btn-block"
              type="submit"
              disabled={busy}
              aria-busy={busy || undefined}
              aria-disabled={isPaused ? true : undefined}
            >
              {busy ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Making codes…
                </>
              ) : (
                'Make new recovery codes'
              )}
            </button>
            <div className="auth-links">
              <a className="link-btn" href="/staff/account">
                Keep my current codes
              </a>
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
