import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon } from '../Icon';
import { HeaderLogo } from '../Logo';

// The centred card on cream used by sign-in, the staff second step, sign-up and password reset
// (design/emc-style/spec-option-b.md §3.3). The header shows only the logo and "Home": no public nav, footer or
// phone bar on these screens.
export function AuthFrame({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="auth">
      <header className="auth-top">
        <div className="wrap bar">
          <HeaderLogo />
          <Link className="icon-btn" href="/">
            <Icon name="home" />
            Home
          </Link>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="auth-body">
        <div className="auth-card">{children}</div>
        {foot ? <div className="auth-foot">{foot}</div> : null}
      </main>
    </div>
  );
}

/** The card's heading row: a tonal icon tile, the h1 and one line under it (spec §3.3). */
export function AuthHead({ icon, title, sub }: { icon: 'signin' | 'shield' | 'user' | 'lock' | 'mail'; title: string; sub?: ReactNode }) {
  return (
    <div className="auth-head">
      <span className="tile-ic" aria-hidden="true">
        <Icon name={icon} />
      </span>
      <div>
        <h1>{title}</h1>
        {sub ? <p className="sub">{sub}</p> : null}
      </div>
    </div>
  );
}
