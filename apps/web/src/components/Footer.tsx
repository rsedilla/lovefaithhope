import Link from 'next/link';
import { CLINIC } from '@/content/clinic';
import { HAS_STORIES } from '@/content/stories';
import { Icon } from './Icon';
import { InstallLink } from './Install';
import { MessengerLink } from './Messenger';

// Public footer (design/emc-style/spec-option-b.md §2): clinic name, tagline and address exactly as on the Google
// profile and Facebook (NAP rule), phone, Messenger, and a short Pages list. "Parent stories" shows only when
// approved stories exist (FR-06). The install item shows itself only where installing works (SKILL.md §9.13).
const BUILD_YEAR = new Date().getFullYear();

export function Footer() {
  return (
    <footer className="site-foot">
      <div className="wrap foot-in">
        <div>
          <h2>{CLINIC.name}</h2>
          <p>{CLINIC.tagline}</p>
          <address className="not-italic">
            {CLINIC.address}. By appointment only.
          </address>
        </div>
        <div>
          <h2>Talk to us</h2>
          <ul>
            <li>
              <a href={CLINIC.phoneTel}>
                <Icon name="phone" />
                {CLINIC.phoneDisplay}
              </a>
            </li>
            <li>
              <MessengerLink>
                <Icon name="chat" />
                Message us on Messenger
              </MessengerLink>
            </li>
          </ul>
        </div>
        <div>
          <h2>Pages</h2>
          <ul>
            <li>
              <Link href="/how-it-works">How it works</Link>
            </li>
            <li>
              <Link href="/fees">Fees &amp; FAQ</Link>
            </li>
            {HAS_STORIES ? (
              <li>
                <Link href="/testimonials">Parent stories</Link>
              </li>
            ) : null}
            <li>
              <Link href="/privacy">Privacy notice</Link>
            </li>
            <InstallLink />
          </ul>
        </div>
      </div>
      <div className="wrap">
        <p className="copy">
          © {BUILD_YEAR} {CLINIC.name}
        </p>
      </div>
    </footer>
  );
}
