import Link from 'next/link';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { MessengerLink } from '@/components/Messenger';
import { RetryButton } from '@/components/RetryButton';
import { CLINIC } from '@/content/clinic';
import { PUBLIC_PAGES } from '@/content/pages';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/offline');

// Generic offline page (SKILL.md §9.10, PRD FR-14): clinic phone and Messenger link, never
// stale personal data. The "saved pages" list comes from the same single list the service
// worker precaches (§9.5), not typed by hand. Wording NEEDS CLINIC APPROVAL (§16.32).
const SAVED = PUBLIC_PAGES.filter((p) => p.offlineLabel);

export default function OfflinePage() {
  return (
    <div className="wrap center-page">
      <span className="fact-ic offline-ic" aria-hidden="true">
        <Icon name="wifioff" />
      </span>
      <h1 tabIndex={-1} className="mt-4">
        You&apos;re offline
      </h1>
      <p>This page isn&apos;t saved on your phone. Check your mobile data or Wi-Fi, then try again.</p>
      <div className="actions">
        <RetryButton />
        <a className="btn btn-ghost" href={CLINIC.phoneTel}>
          <Icon name="phone" />
          Call {CLINIC.phoneDisplay}
        </a>
      </div>
      <p className="note-muted">
        You can call even without mobile data. <MessengerLink>Messenger</MessengerLink> needs internet.
      </p>
      <p className="mt-[22px] font-semibold text-navy">Saved pages you can still open:</p>
      <ul className="quick-links mt-2">
        {SAVED.map((p) => (
          <li key={p.path}>
            <Link href={p.path}>{p.offlineLabel}</Link>
          </li>
        ))}
      </ul>
      <p className="mt-4">
        <Flag kind="clinic" /> (offline page wording)
      </p>
    </div>
  );
}
