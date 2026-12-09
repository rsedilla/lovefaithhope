'use client';

import { useCallback, useEffect, useState } from 'react';
import { CLINIC } from '@/content/clinic';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { MessengerLink } from '../Messenger';

// Shared parts of the emailed-code screens (sign-up code, confirm your email, set a new password) and the
// "ways out" at dead ends (design/parent-account/research-comparison.md §2, §5).

/**
 * The wait before "Send a new code" works again. A screen pacing choice, not the limit itself: the API's
 * limit (SKILL.md §3.18, 5 sends per hour per account) still decides, and answers the same either way (§3.15).
 */
export const RESEND_WAIT_SECONDS = 60;

function mmss(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Seconds left before another code may be asked for; `start()` begins a new wait. */
export function useResendWait(startNow: boolean): { left: number; start: () => void } {
  const [until, setUntil] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  const start = useCallback(() => {
    const t = Date.now();
    setNow(t);
    setUntil(t + RESEND_WAIT_SECONDS * 1000);
  }, []);

  useEffect(() => {
    if (!startNow) return;
    const t = window.setTimeout(start, 0);
    return () => window.clearTimeout(t);
  }, [startNow, start]);

  useEffect(() => {
    if (until === null) return;
    const timer = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= until) {
        setUntil(null);
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [until]);

  const left = until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
  return { left, start };
}

/**
 * "Send a new code", with a visible wait after each send. While waiting the button stays focusable but does
 * nothing (aria-disabled), and the wait is written under it. The countdown isn't a live region: a reader
 * would hear it every second.
 */
export function ResendButton({ left, onSend, label = 'Send a new code' }: { left: number; onSend: () => void; label?: string }) {
  const waiting = left > 0;
  return (
    <div className="resend">
      <button
        className="link-btn"
        type="button"
        aria-disabled={waiting ? true : undefined}
        aria-describedby={waiting ? 'resend-wait' : undefined}
        onClick={() => {
          if (!waiting) onSend();
        }}
      >
        {label}
      </button>
      {waiting ? (
        <p className="hint" id="resend-wait">
          You can ask for a new code in {mmss(left)}.
        </p>
      ) : null}
    </div>
  );
}

/** Where to look for the email, and the code-safety line (the promise is the clinic's to make). */
export function CodeTips() {
  return (
    <div className="code-tips">
      <p>
        <Icon name="mail" />
        <span>Can’t find the email? Check your Spam or Promotions folder.</span>
      </p>
      <p>
        <Icon name="shield" />
        <span>
          Don’t share this code with anyone. Clinic staff will never ask for it. <Flag kind="clinic" />
        </span>
      </p>
    </div>
  );
}

/**
 * Call and Messenger, for a parent who is stuck (no invite code, not linked, booking before portal booking).
 * The phone and Messenger address are the Launch 1 site's (content/clinic.ts); the lead text is new wording
 * and carries NEEDS CLINIC APPROVAL (SKILL.md §1.9).
 */
export function ClinicContact({ lead, className }: { lead: string; className?: string }) {
  return (
    <div className={`clinic-contact${className ? ` ${className}` : ''}`}>
      <p>
        {lead} <Flag kind="clinic" />
      </p>
      <div className="clinic-contact-links">
        <a className="link-btn" href={CLINIC.phoneTel}>
          <Icon name="phone" />
          Call {CLINIC.phoneDisplay}
        </a>
        <MessengerLink className="link-btn">
          <Icon name="chat" />
          Message us on Messenger
        </MessengerLink>
      </div>
    </div>
  );
}
