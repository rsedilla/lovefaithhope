'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Flag } from '../Flag';
import { Icon } from '../Icon';

// Parts shared by the first sign-in (A-05 to A-08) and Sign-in settings (A-10 to A-12): the step line, the
// recovery codes block, the leave dialog and the date line (design/first-staff-sign-in/spec.md §2, §3b).
// The codes and the setup key live in React state only: never the URL, browser storage or a cache (§3.7, §1.6).

export const FIRST_STEPS = ['Password', 'Authenticator app', 'Recovery codes', 'Done'] as const;

/** "Step 2 of 4: Authenticator app | Love Faith Hope" (spec §2). */
export function stepTitle(n: 1 | 2 | 3 | 4): string {
  return `Step ${n} of 4: ${FIRST_STEPS[n - 1]} | Love Faith Hope`;
}

/**
 * Keeps document.title on the step's title while the screen shows (spec §2). Next streams the page's metadata
 * and may write its own <title> after the page's first effects, so the hook puts the step title back if it does.
 */
export function useStepTitle(title: string | null): void {
  useEffect(() => {
    if (!title) return;
    document.title = title;
    const watch = new MutationObserver(() => {
      if (document.title !== title) document.title = title;
    });
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [title]);
}

/** The step line: chip, step name and a 4-part bar with role progressbar (spec §2). */
export function StepLine({ n }: { n: 1 | 2 | 3 | 4 }) {
  const name = FIRST_STEPS[n - 1];
  return (
    <>
      <div className="step-row">
        <span className="chip-step">
          <Icon name="shield" />
          Step {n} of 4
        </span>
        <strong>{name}</strong>
      </div>
      <div
        className="step-bar"
        role="progressbar"
        aria-label="Sign-in set-up"
        aria-valuemin={1}
        aria-valuemax={4}
        aria-valuenow={n}
        aria-valuetext={`Step ${n} of 4: ${name}`}
      >
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={i <= n ? 'on' : undefined} />
        ))}
      </div>
    </>
  );
}

/** The date in Manila time for the file and the printout (W33), written the way the notice email writes it (en-PH). */
export function manilaDate(at: Date): string {
  return at.toLocaleDateString('en-PH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Manila' });
}

export const RECOVERY_SUB = (
  <>
    If you lose your phone, one of these codes signs you in. Each code works once. <b>This is the only time we show them.</b>
  </>
);

/**
 * The 10 codes, three ways to keep them, the W6 note and the "I saved my recovery codes" tick (A-07, reused on
 * A-12). `onDone` runs only once the box is ticked; pressed before, the button explains and moves focus to the box.
 */
export function CodesBlock({
  codes,
  madeAt,
  doneLabel,
  onDone,
  onSavedChange,
}: {
  codes: readonly string[];
  madeAt: Date;
  doneLabel: string;
  onDone: () => void;
  onSavedChange: (saved: boolean) => void;
}) {
  const [saved, setSaved] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [copied, setCopied] = useState('');
  const box = useRef<HTMLInputElement>(null);

  // Q9 (notes.md) is open: the file as the spec draws it (clinic name, W33, "Each code works once.", the codes;
  // no email, no name). Only W33 is approved so far.
  const fileText = ['Love Faith Hope Speech Therapy', `Made on ${manilaDate(madeAt)}.`, 'Each code works once.', '', ...codes, ''].join('\n');

  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied('Codes copied. Paste them somewhere safe.');
    } catch {
      setCopied('Couldn’t copy. Press and hold the codes to copy them.');
    }
  }

  function download() {
    // Made in the browser, never fetched from the server (spec A-07).
    const url = URL.createObjectURL(new Blob([fileText], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'love-faith-hope-recovery-codes.txt';
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <div className="print-only">
        <p>
          <b>Love Faith Hope Speech Therapy</b>
        </p>
        <p>Made on {manilaDate(madeAt)}.</p>
        <p>Each code works once.</p>
      </div>
      <ol className="codes" aria-label="Your 10 recovery codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <div className="save-row no-print">
        <button className="btn btn-tonal btn-block" type="button" onClick={() => void copy()}>
          <Icon name="copy" />
          Copy all codes
        </button>
        <p className="copied" role="status">
          {copied}
        </p>
        <button className="btn btn-ghost btn-block" type="button" onClick={download}>
          <Icon name="download" />
          Download as a file
        </button>
        <button className="btn btn-ghost btn-block" type="button" onClick={() => window.print()}>
          <Icon name="print" />
          Print
        </button>
      </div>
      <p className="form-note no-print codes-note">
        {/* W6: NEEDS OWNER APPROVAL, and the clinic should agree (notes.md §5): the owner + clinic flag. */}
        Keep them somewhere that isn’t only this phone: on paper in a locked drawer, or in a password manager.{' '}
        <Flag kind="owner" />
      </p>
      <div className="auth-form no-print">
        <div>
          <label className="tick">
            <input
              type="checkbox"
              id="codes-saved"
              ref={box}
              checked={saved}
              aria-describedby={blocked && !saved ? 'codes-saved-err' : undefined}
              onChange={(e) => {
                setSaved(e.target.checked);
                onSavedChange(e.target.checked);
                if (e.target.checked) setBlocked(false);
              }}
            />
            <span className="box">
              <Icon name="tick" />
            </span>
            <span>I saved my recovery codes</span>
          </label>
          {blocked && !saved ? (
            <p className="err" id="codes-saved-err">
              <Icon name="alert" />
              <span>Tick the box once your codes are saved. We can’t show them again.</span>
            </p>
          ) : null}
        </div>
        <button
          className="btn btn-primary btn-block"
          type="button"
          aria-disabled={saved ? undefined : true}
          onClick={() => {
            if (!saved) {
              setBlocked(true);
              box.current?.focus();
              return;
            }
            onDone();
          }}
        >
          {doneLabel}
        </button>
      </div>
    </>
  );
}

/**
 * While codes are on screen and not saved: a link or a `data-leave` button inside the site opens the leave
 * dialog, and closing, reloading or typing an address gets the browser's own prompt (spec "Leave dialog", Q15).
 * Every way into and out of these screens is a full page load, so the browser's Back button leaves the document
 * and gets that prompt too (the spec's "known gap", answered in the PR).
 *
 * `words.back`: the Back button asks in the dialog instead (add-family spec §8). One history entry for this same page
 * is added while there is something to lose, so the first Back stays here and opens the dialog.
 */
export interface LeaveWords {
  readonly title: string;
  readonly stay: string;
  readonly leave: string;
  readonly back?: boolean;
}

const CODES: LeaveWords = { title: 'Leave without saving these codes?', stay: 'Stay and save them', leave: 'Leave anyway' };

export function useLeaveGuard(active: boolean, body: string, words: LeaveWords = CODES): ReactNode {
  const [pending, setPending] = useState<HTMLElement | 'back' | null>(null);
  const leaving = useRef(false);
  const guarded = useRef(false);
  const { back = false } = words;

  useEffect(() => {
    if (!active || !back) return;
    const keep = () => {
      window.history.pushState(null, '', window.location.href);
      guarded.current = true;
    };
    if (!guarded.current) keep();
    const onBack = () => {
      if (leaving.current) return;
      keep();
      setPending('back');
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [active, back]);

  useEffect(() => {
    if (!active) return;
    leaving.current = false;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = (e: MouseEvent) => {
      if (leaving.current) return;
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>('a[href], button[data-leave]') : null;
      if (!el || el.closest('dialog')) return;
      // Not a way out: a link to a place on this page, the codes file, a phone or email link, or a link that opens a new tab.
      if (el.getAttribute('href')?.startsWith('#')) return;
      if (el instanceof HTMLAnchorElement && (el.hasAttribute('download') || el.target === '_blank' || /^(tel|mailto|blob):/.test(el.href))) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      setPending(el);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [active]);

  if (!active && pending === null) return null;
  return (
    <LeaveDialog
      open={pending !== null}
      body={body}
      words={words}
      onStay={() => {
        const opener = pending;
        setPending(null);
        if (opener !== 'back') window.setTimeout(() => opener?.focus(), 0);
      }}
      onLeave={() => {
        const target = pending;
        setPending(null);
        leaving.current = true;
        if (target === 'back') window.history.go(-2); // past the entry added above
        else target?.click();
      }}
    />
  );
}

/** W31: a native modal dialog. Focus starts on the "stay" button; Escape and the backdrop mean Stay. */
function LeaveDialog({
  open,
  body,
  words,
  onStay,
  onLeave,
}: {
  open: boolean;
  body: string;
  words: LeaveWords;
  onStay: () => void;
  onLeave: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      stay.current?.focus();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);
  // Outside the app shell, which goes inert while the phone menu is open.
  return createPortal(
    <dialog
      ref={ref}
      className="dlg"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="leave-title"
      aria-describedby="leave-body"
      onCancel={(e) => {
        e.preventDefault();
        onStay();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onStay();
      }}
    >
      <div className="dlg-head">
        <h2 id="leave-title">{words.title}</h2>
      </div>
      <p id="leave-body">{body}</p>
      <div className="dlg-actions">
        <button className="btn btn-primary btn-block" type="button" ref={stay} onClick={onStay}>
          {words.stay}
        </button>
        <button className="btn btn-ghost btn-block" type="button" onClick={onLeave}>
          {words.leave}
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
