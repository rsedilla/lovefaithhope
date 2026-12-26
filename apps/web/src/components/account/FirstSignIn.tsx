'use client';

import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { problemOf, retryAt, signOut } from '@/lib/auth';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { AuthFrame, AuthHead } from './AuthFrame';
import { PasswordField, TextField } from './Fields';
import { CodesBlock, RECOVERY_SUB, StepLine, stepTitle, useLeaveGuard, useStepTitle } from './RecoveryCodes';
import { FormAlert, Paused } from './SignIn';

// First staff sign-in, steps 2 to 4 (design/first-staff-sign-in/spec.md A-05 to A-08; SKILL.md §3.13; ADR 0044):
// the authenticator set-up by setup key or QR code, the first code, the 10 recovery codes once, and Done.
//
// What the page holds, in memory only (§3.7, §1.6): the setup key, its sealed copy from the API (ADR 0044 Q4:
// the server stores nothing until the first code is right) and, after that, the codes. `?step=` in the address
// only says which screen shows; nothing secret goes into it, and the API never sees it. The page never sends a
// time or a "recent" flag: the API decides from the session's own start time whether the password is asked.

type Screen = 'app' | 'confirm' | 'codes' | 'done' | 'elsewhere';
interface Setup {
  readonly setupKey: string;
  readonly otpauthUri: string;
  readonly sealedKey: string;
}

const STEP_OF: Record<Screen, 2 | 3 | 4> = { app: 2, confirm: 2, elsewhere: 2, codes: 3, done: 4 };
const TOTP_WRONG =
  'That code didn’t work. Check that your phone sets its time automatically, then type the newest code. A wrong code here doesn’t lock you out.';
const NET = 'We couldn’t reach the clinic’s server. Check your connection and try again.';
const SERVER = 'Something went wrong on our side. Please try again in a moment.';
const LOST = 'Lost your phone later? Use a recovery code. No codes? Contact the project owner for a reset.';

function grouped(key: string): string {
  return key.match(/.{1,4}/g)?.join(' ') ?? key;
}

function SignOutLink() {
  return (
    <div className="auth-links">
      <button className="link-btn" type="button" data-leave onClick={() => void signOut(false, '/sign-in')}>
        Stop for now and sign out
      </button>
    </div>
  );
}

export function EnrolFlow() {
  const [screen, setScreen] = useState<Screen>('app');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [welcomeBack, setWelcomeBack] = useState(false);
  // "Setup key replaced" (spec A-05 states, W38): shown once a new key has loaded after `setup_expired`.
  const [replaced, setReplaced] = useState(false);
  const replacedBox = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [copied, setCopied] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [askPassword, setAskPassword] = useState(false);
  const [focusPassword, setFocusPassword] = useState(0);
  const [errors, setErrors] = useState<{ code?: string; password?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [paused, setPaused] = useState<Date | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [madeAt] = useState(() => new Date());
  const heading = useRef<HTMLHeadingElement>(null);
  const qr = useRef<HTMLDetailsElement>(null);
  const first = useRef(true);

  // The leave dialog while the codes are on screen and not ticked (A-07, W32).
  const leave = useLeaveGuard(
    screen === 'codes' && codes !== null && !saved,
    'Your authenticator app is already on. If you leave now, these codes can’t be shown again. You can make a new set later in Sign-in settings.',
  );

  // On load: the "Welcome back" box unless she came straight from A-04, and the QR fold-out open from 900 px.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const isWide = window.matchMedia('(min-width: 900px)').matches;
    const t = window.setTimeout(() => {
      setWelcomeBack(params.get('new') !== '1');
      setWide(isWide);
      if (qr.current) qr.current.open = isWide;
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  useStepTitle(stepTitle(STEP_OF[screen]));

  // The address and the title follow the screen; focus goes to the h1 on every change after the first (spec §2).
  useEffect(() => {
    const step = screen === 'elsewhere' ? 'confirm' : screen;
    window.history.replaceState(null, '', `/sign-in/code?step=${step}`);
    if (first.current) {
      first.current = false;
      return;
    }
    // A-06c moves focus to its alert box instead (spec A-06).
    if (screen !== 'elsewhere') heading.current?.focus();
  }, [screen]);

  // The password field appears after the answer, once the button is enabled again; then it takes focus.
  useEffect(() => {
    if (focusPassword > 0) document.getElementById('current-password')?.focus();
  }, [focusPassword]);

  // After the screen-change focus on the h1: the "setup key replaced" box takes focus so it is read out.
  useEffect(() => {
    if (replaced) replacedBox.current?.focus();
  }, [replaced]);

  /** Asks for a setup key. True when a new key is on screen. */
  async function start(): Promise<boolean> {
    setLoad('loading');
    setAlert(null);
    try {
      const { data, response } = await api.POST('/api/v1/auth/authenticator/start', {
        headers: { 'Content-Type': 'application/json' },
      });
      if (data) {
        setSetup(data);
        setLoad('ready');
        return true;
      }
      if (response.status === 409) {
        setScreen('elsewhere');
      } else if (response.status === 429) {
        setPaused(retryAt(response));
        setLoad('ready');
      } else if (response.status === 401 || response.status === 403) {
        window.location.replace('/sign-in');
      } else {
        setLoad('error');
      }
    } catch {
      setLoad('error');
    }
    return false;
  }

  useEffect(() => {
    const t = window.setTimeout(() => void start(), 0);
    return () => window.clearTimeout(t);
  }, []);

  async function copyKey() {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.setupKey);
      setCopied('Setup key copied. Now open your authenticator app.');
    } catch {
      setCopied('Couldn’t copy. Press and hold the key to copy it.');
    }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (paused !== undefined || !setup) return;
    const typed = code.replace(/\s/g, '');
    const errs: { code?: string; password?: string } = {};
    if (!/^\d{6}$/.test(typed)) errs.code = 'Type the 6 numbers from your authenticator app.';
    if (askPassword && !password) errs.password = 'Type your password.';
    setErrors(errs);
    setAlert(null);
    if (errs.code || errs.password) {
      document.getElementById(errs.code ? 'totp' : 'current-password')?.focus();
      return;
    }
    setBusy(true);
    try {
      const body = { code: typed, sealedKey: setup.sealedKey, ...(askPassword ? { currentPassword: password } : {}) };
      const { data, error, response } = await api.POST('/api/v1/auth/authenticator/finish', { body });
      if (data) {
        setPassword('');
        setSetup(null);
        setCodes(data.codes);
        setScreen('codes');
        return;
      }
      const problem = problemOf(error)?.code;
      if (response.status === 429) {
        setPaused(retryAt(response));
      } else if (response.status === 409) {
        setPassword('');
        setScreen('elsewhere');
      } else if (response.status === 401 || response.status === 403) {
        window.location.replace('/sign-in');
      } else if (problem === 'password_required') {
        setAskPassword(true);
        setFocusPassword((n) => n + 1);
      } else if (problem === 'password_wrong') {
        setErrors({ password: 'That password doesn’t match.' });
        document.getElementById('current-password')?.focus();
      } else if (problem === 'second_factor_invalid' || problem === 'validation_failed') {
        setCode('');
        setErrors({ code: TOTP_WRONG });
        document.getElementById('totp')?.focus();
      } else if (problem === 'setup_expired') {
        // Spec A-05 "setup key replaced": drop the old key and its sealed copy first, so a failed reload can never
        // send the expired copy again; the typed code is not kept. Then fetch a new key; only once it is on screen
        // does the W38 box show. If it can't be loaded, the "key could not be loaded" state shows instead.
        setSetup(null);
        setCode('');
        setPassword('');
        setReplaced(false);
        setScreen('app');
        if (await start()) setReplaced(true);
      } else {
        setAlert(SERVER);
      }
    } catch {
      setAlert(NET);
    } finally {
      setBusy(false);
    }
  }

  const isPaused = paused !== undefined;
  const pause = isPaused ? <Paused until={paused} reason="sign-in" tail="You can finish setting up after the pause." flag /> : null;

  if (screen === 'elsewhere') {
    return (
      <AuthFrame>
        <StepLine n={2} />
        <AuthHead
          subBelow
          icon="shield"
          title="Type the 6-digit code from the app"
          sub="Open your authenticator app and find “Love Faith Hope”."
          headingRef={heading}
        />
        <div className="auth-form">
          <Elsewhere />
          <a className="btn btn-primary btn-block" href="/sign-in/code">
            Type the 6-digit code
          </a>
          <SignOutLink />
        </div>
      </AuthFrame>
    );
  }

  if (screen === 'confirm') {
    return (
      <AuthFrame>
        <StepLine n={2} />
        <AuthHead
          subBelow
          icon="shield"
          title="Type the 6-digit code from the app"
          sub="Open your authenticator app and find “Love Faith Hope”."
          headingRef={heading}
        />
        {pause}
        {alert ? <FormAlert text={alert} /> : null}
        <form className="auth-form" noValidate onSubmit={confirm}>
          <TextField
            id="totp"
            label="Code from your authenticator app"
            className="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={setCode}
            disabled={isPaused}
            error={errors.code}
            hint={isPaused ? 'You can type a code again after the pause.' : 'The code changes every 30 seconds. Type the newest one.'}
          />
          {askPassword ? (
            <PasswordField
              id="current-password"
              label="Your password"
              autoComplete="current-password"
              value={password}
              onChange={setPassword}
              error={errors.password}
              hint="You signed in more than 5 minutes ago, so we ask for your password once more."
            />
          ) : null}
          <button
            className="btn btn-primary btn-block"
            type="submit"
            disabled={busy}
            aria-disabled={isPaused ? true : undefined}
            aria-busy={busy || undefined}
          >
            {busy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Checking…
              </>
            ) : (
              'Confirm code'
            )}
          </button>
          <div className="auth-links">
            <button
              className="link-btn"
              type="button"
              onClick={() => {
                setErrors({});
                setScreen('app');
              }}
            >
              Back to the setup key
            </button>
          </div>
        </form>
      </AuthFrame>
    );
  }

  if (screen === 'codes' && codes) {
    return (
      <AuthFrame>
        <StepLine n={3} />
        <AuthHead subBelow icon="key" title="Save your recovery codes" sub={RECOVERY_SUB} headingRef={heading} />
        <CodesBlock
          codes={codes}
          madeAt={madeAt}
          doneLabel="Continue"
          onSavedChange={setSaved}
          onDone={() => {
            setCodes(null);
            setScreen('done');
          }}
        />
        {leave}
      </AuthFrame>
    );
  }

  if (screen === 'done' || screen === 'codes') {
    return (
      <AuthFrame
        foot={
          <>
            {LOST} <Flag kind="clinic" />
          </>
        }
      >
        <StepLine n={4} />
        <AuthHead
          subBelow
          icon="check"
          title="Your sign-in is ready"
          sub="From now on you sign in with your email, your password, then the 6-digit code from your app."
          headingRef={heading}
        />
        <ul className="sumlist">
          <li>
            <Icon name="check" />
            <span>
              <b>Password</b>Saved.
            </span>
          </li>
          <li>
            <Icon name="check" />
            <span>
              <b>Authenticator app</b>Added on your phone.
            </span>
          </li>
          <li>
            <Icon name="check" />
            <span>
              <b>Recovery codes</b>Saved by you. We can’t show them again.
            </span>
          </li>
        </ul>
        <div className="auth-form">
          <a className="btn btn-primary btn-block" href="/staff/calendar">
            <Icon name="cal" />
            Open my calendar
          </a>
        </div>
      </AuthFrame>
    );
  }

  // A-05: the setup key (and the QR code for another device).
  return (
    <AuthFrame>
      <StepLine n={2} />
      {replaced && !isPaused ? (
        // W38, owner-approved 2026-12-12. It names no cause: expired, altered and other-session get the same words.
        <div className="alert-box ok" role="status" tabIndex={-1} ref={replacedBox}>
          <Icon name="info" />
          <div>
            <b>Here is a new setup key.</b>The earlier key stopped working. If “Love Faith Hope” is already in your authenticator
            app, delete it first. Then add the new key shown here.
          </div>
        </div>
      ) : null}
      {welcomeBack && !replaced && !isPaused ? (
        <div className="alert-box ok" role="status">
          <Icon name="info" />
          <div>
            <b>Welcome back</b>Your password is already set. Two steps are left. Use the setup key shown here now. If “Love
            Faith Hope” is already in your app from an earlier try, delete that one first.
          </div>
        </div>
      ) : null}
      <AuthHead
        subBelow
        icon="mobile"
        title="Set up your authenticator app"
        sub="Clinic staff confirm each sign-in with a 6-digit code from an authenticator app. You set it up once."
        headingRef={heading}
      />
      {pause}
      {alert ? <FormAlert text={alert} /> : null}
      {load === 'error' ? (
        <>
          <FormAlert text={SERVER} />
          <div className="auth-form">
            <button className="btn btn-ghost btn-block" type="button" onClick={() => void start()}>
              Try again
            </button>
          </div>
        </>
      ) : null}
      {isPaused ? null : (
        <div className="setup-flex">
          <ol className="howto">
            <li>
              <div>
                <p>
                  <b>Copy this setup key.</b>
                </p>
                {setup ? (
                  <p className="keybox" id="setup-key">
                    {grouped(setup.setupKey)}
                  </p>
                ) : (
                  <p className="keybox loading" aria-hidden="true" />
                )}
                <button className="btn btn-tonal btn-block" type="button" disabled={!setup} onClick={() => void copyKey()}>
                  <Icon name="copy" />
                  Copy setup key
                </button>
                <p className="copied" role="status">
                  {copied}
                </p>
              </div>
            </li>
            <li>
              <div>
                <p>
                  <b>Open your authenticator app</b> on {wide ? 'your' : 'this'} phone. Tap <b>+</b> or <b>Add account</b>, then{' '}
                  <b>Enter a setup key</b>.
                </p>
              </div>
            </li>
            <li>
              <div>
                <p>
                  <b>Paste the key.</b> For the account name, type “Love Faith Hope”. Keep “Time based”.
                </p>
              </div>
            </li>
          </ol>
          <details className="fold qrd" ref={qr}>
            <summary>
              <Icon name="mobile" />
              The app is on another phone or tablet? Scan a QR code
            </summary>
            <div>
              <p>
                In the app, tap <b>+</b> or <b>Add account</b>, choose <b>Scan a QR code</b>, and point that phone’s camera here.
              </p>
              <div className="qr-wrap">
                {setup ? (
                  // Drawn in the browser from the key; nothing goes to an outside service (ADR 0036, §3.13).
                  <QRCodeSVG
                    className="qr"
                    value={setup.otpauthUri}
                    title="QR code to scan with your authenticator app"
                    size={216}
                    level="M"
                    marginSize={2}
                    fgColor="#315166"
                    bgColor="#ffffff"
                  />
                ) : null}
                <p className="hint">Can’t scan it? Type the setup key on this page into the app.</p>
              </div>
            </div>
          </details>
        </div>
      )}
      <details className="fold">
        <summary>
          <Icon name="info" />
          No authenticator app yet?
        </summary>
        <div>
          <p>An authenticator app shows a new 6-digit code every 30 seconds. It works without a signal.</p>
          <p>
            Open the Play Store or App Store on your phone and search for “authenticator”. Google Authenticator and Microsoft
            Authenticator both work. <Flag kind="owner" />
          </p>
          <p>Install one, then come back to this page.</p>
        </div>
      </details>
      <div className="auth-form">
        <button
          className="btn btn-primary btn-block"
          type="button"
          disabled={!setup || isPaused}
          onClick={() => {
            setErrors({});
            setAlert(null);
            setReplaced(false);
            setScreen('confirm');
          }}
        >
          Next: type the code
        </button>
        <SignOutLink />
      </div>
    </AuthFrame>
  );
}

/** A-06c: set-up already finished elsewhere (W17, NEEDS CLINIC APPROVAL). Focus moves to the box. */
function Elsewhere() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="alert-box" role="alert" tabIndex={-1} ref={ref}>
      <Icon name="alert" />
      <div>
        <b>An authenticator app is already set up for this account.</b>
        Did you just set it up yourself, maybe in another tab or on another phone? Then go on and type the 6-digit code from
        your app.
        <br />
        <br />
        <b>If it wasn’t you, stop here. Contact the project owner straight away.</b> <Flag kind="clinic" />
      </div>
    </div>
  );
}
