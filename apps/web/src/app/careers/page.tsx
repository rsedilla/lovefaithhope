import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { CLINIC } from '@/content/clinic';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/careers');

// Join our team (SKILL.md §14.16): a mailto link and a list of what to send. No web form and no
// uploads: the site stores nothing. Using the Gmail address here is NEEDS CLINIC APPROVAL.
const APPLY_HREF = `mailto:${CLINIC.email}?subject=${encodeURIComponent('RSLP application')}`;

export default function CareersPage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Join our team' }]}
        title="Join our team"
        lede="We welcome Registered Speech-Language Pathologists (RSLP, licensed by the PRC under RA 11249) who believe in coaching families."
      />
      <div className="wrap page-body cols2">
        <div className="prose">
          <h2>How to apply</h2>
          <p>Send us an email. There is no form on this website, and we don&apos;t store applications here.</p>
          <h3>What to send</h3>
          <ul className="check-list">
            <li>Your CV.</li>
            <li>Your PRC license number and its expiry date. We check it with the PRC before any offer.</li>
            <li>Which ages and services you enjoy working with.</li>
            <li>Whether you can work online, face-to-face in Binondo, or both, and which days.</li>
            <li>The languages you speak.</li>
          </ul>
          <p>Please don&apos;t send client information or reports from other workplaces.</p>
          <h3>Other roles</h3>
          <p>
            When other roles open, we post them here under their real title. <Flag kind="clinic" />
          </p>
          <p className="note-muted">
            We use what you send only to review your application. <Flag kind="counsel" />
          </p>
        </div>
        <aside className="aside-card">
          <h2>Apply by email</h2>
          <p className="mt-2 break-words">
            <a href={APPLY_HREF}>{CLINIC.email}</a>
          </p>
          <a className="btn btn-primary btn-block" href={APPLY_HREF}>
            <Icon name="mail" />
            Email your application
          </a>
          <p className="mt-2">
            <Flag kind="clinic" />
          </p>
        </aside>
      </div>
    </>
  );
}
