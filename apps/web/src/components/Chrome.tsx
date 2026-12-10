'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CLINIC } from '@/content/clinic';
import { Icon } from './Icon';
import { MessengerLink } from './Messenger';
import { cleanPath } from './nav';

/**
 * Phone bar (design/emc-style/spec-option-b.md §2, PRD FR-08): fixed at the bottom under 900 px with
 * Request an assessment (primary) + Call. On the request form, Message us + Call, both outlined, because the form
 * has its own primary. None on the offline page. Public pages leave room at the bottom so it never hides content.
 */
export function ActionBar() {
  const path = cleanPath(usePathname());
  if (path === '/offline') return null;
  return (
    <div className="actionbar" role="region" aria-label="Quick actions">
      {path === '/request' ? (
        <MessengerLink className="btn btn-ghost">
          <Icon name="chat" />
          Message us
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
