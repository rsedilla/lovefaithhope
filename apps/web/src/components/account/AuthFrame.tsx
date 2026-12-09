import Link from 'next/link';
import type { ReactNode } from 'react';

// The centred card on cream used by sign-in, sign-up and password reset (design/staff-dashboard screens 01-03).
export function AuthFrame({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="auth">
      <Link className="auth-logo" href="/">
        <span className="logo-mark" aria-hidden="true">
          <img src="/images/logo.png" alt="" width={389} height={315} />
        </span>
        <span>
          <b>Love Faith Hope</b>
          <small>Speech Therapy e-Clinic</small>
        </span>
      </Link>
      <div className="auth-card">{children}</div>
      {foot ? <div className="auth-foot">{foot}</div> : null}
    </main>
  );
}
