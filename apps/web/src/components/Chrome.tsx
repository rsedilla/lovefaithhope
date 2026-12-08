'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CLINIC } from '@/content/clinic';
import { Icon } from './Icon';
import { MessengerLink } from './Messenger';
import { cleanPath } from './nav';

/** Home-only welcome banner. */
export function Banner() {
  const path = cleanPath(usePathname());
  if (path !== '/') return null;
  return (
    <div className="banner">
      <div className="wrap">
        <Icon name="pin" />
        <span>
          <b lang="fil">Kumusta po!</b> In Binondo and online by Zoom. <Link href="/contact">See location</Link>
        </span>
      </div>
    </div>
  );
}

/** "Questions first?" strip with Messenger and Call (FR-08). Hidden on the form and offline pages. */
export function HelpStrip() {
  const path = cleanPath(usePathname());
  if (path === '/request' || path === '/offline') return null;
  return (
    <div className="help-strip">
      <div className="wrap">
        <p>Questions first? We&apos;re happy to talk.</p>
        <div className="row">
          <MessengerLink className="btn btn-ghost">
            <Icon name="chat" />
            Messenger
          </MessengerLink>
          <a className="btn btn-ghost" href={CLINIC.phoneTel}>
            <Icon name="phone" />
            Call us
          </a>
        </div>
      </div>
    </div>
  );
}

/** Phone bottom bar: Request + Call; on the form page Messenger + Call; none offline. */
export function ActionBar() {
  const path = cleanPath(usePathname());
  if (path === '/offline') return null;
  return (
    <div className="actionbar" role="region" aria-label="Quick actions">
      {path === '/request' ? (
        <MessengerLink className="btn btn-ghost">
          <Icon name="chat" />
          Messenger
        </MessengerLink>
      ) : (
        <Link className="btn btn-primary" href="/request">
          Request an assessment
        </Link>
      )}
      <a className="btn btn-ghost" href={CLINIC.phoneTel}>
        <Icon name="phone" />
        Call
      </a>
    </div>
  );
}
