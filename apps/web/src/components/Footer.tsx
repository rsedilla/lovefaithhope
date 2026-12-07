import Link from 'next/link';
import { CLINIC } from '@/content/clinic';
import { SERVICES } from '@/content/services';
import { InstallLink } from './Install';
import { FooterLogo } from './Logo';
import { MessengerLink } from './Messenger';
import { ABOUT_LINKS } from './nav';

export function Footer() {
  return (
    <footer className="site-foot">
      <div className="wrap cols">
        <div>
          <FooterLogo />
          <p className="mt-1">{CLINIC.tagline}.</p>
          <address className="foot-links mt-2 not-italic">
            {CLINIC.address}
            <br />
            <a href={CLINIC.phoneTel}>{CLINIC.phoneDisplay}</a>
            <br />
            <MessengerLink>Facebook Messenger</MessengerLink>
          </address>
        </div>
        <div>
          <h2>Services</h2>
          <ul>
            {SERVICES.map((s) => (
              <li key={s.key}>
                <Link href={`/services/${s.slug}`}>
                  {s.key === 'coaching' ? 'Parent Coaching' : s.key === 'playgroup' ? 'Play Group' : s.shortName}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>About us</h2>
          <ul>
            {ABOUT_LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href}>{l.label}</Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>Help</h2>
          <ul>
            <li>
              <Link href="/how-it-works">How it works</Link>
            </li>
            <li>
              <Link href="/fees">Fees &amp; FAQ</Link>
            </li>
            <li>
              <Link href="/learn">Learning Center</Link>
            </li>
            <li>
              <Link href="/prepare-online">Online sessions</Link>
            </li>
            <InstallLink />
          </ul>
        </div>
        <div>
          <h2>Contact</h2>
          <ul>
            <li>
              <Link href="/contact">Visit us</Link>
            </li>
            <li>
              <Link href="/request">Request an assessment</Link>
            </li>
            <li>
              <Link href="/privacy">Privacy notice</Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
