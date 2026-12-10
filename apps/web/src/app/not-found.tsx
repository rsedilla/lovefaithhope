import Link from 'next/link';
import { BubbleArt } from '@/components/BubbleArt';
import { Icon } from '@/components/Icon';
import { MessengerLink } from '@/components/Messenger';
import { pageMetadata } from '@/content/seo';

// Next already marks the not-found page noindex; keep only one robots tag.
export const metadata = { ...pageMetadata('/404'), robots: undefined };

// 404 (design/launch-1 #/404). Caddy serves this file with status 404 for unknown paths.
export default function NotFound() {
  return (
    <div className="wrap center-page">
      <BubbleArt />
      <h1 tabIndex={-1}>We can&apos;t find this page</h1>
      <p>The link may be old, or the address has a typo. These pages might help:</p>
      <ul className="quick-links">
        <li>
          <Link href="/">Home</Link>
        </li>
        <li>
          <Link href="/services">Services</Link>
        </li>
        <li>
          <Link href="/fees">Fees &amp; FAQ</Link>
        </li>
        <li>
          <Link href="/contact">Visit us and contact</Link>
        </li>
      </ul>
      <div className="actions">
        <Link className="btn btn-primary" href="/request">
          Request an assessment
        </Link>
        <MessengerLink className="btn btn-ghost">
          <Icon name="chat" />
          Message us
        </MessengerLink>
      </div>
    </div>
  );
}
