import Link from 'next/link';
import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/team');

// Meet the team: empty profile slots only. A profile goes live only after the clinic has
// verified the name, photo, title and PRC number (SKILL.md §14.2–14.4, PRD FR-04).
const SLOTS = 2;

export default function TeamPage() {
  return (
    <>
      <PageHead crumbs={[{ label: 'Meet the team' }]} title="Meet the team" lede="The people who will work with your family." />
      <div className="wrap page-body">
        <div className="callout info">
          <Icon name="info" />
          <div>
            <p>
              We show a therapist&apos;s name, photo, title and PRC license number only after we have checked them. Only
              PRC-licensed professionals are called Speech-Language Pathologists, as Philippine law (RA 11249) requires.
            </p>
          </div>
        </div>
        <div className="slots">
          {Array.from({ length: SLOTS }, (_, i) => (
            <div className="slot" key={i}>
              <span className="photo-ph" aria-hidden="true" />
              <div>
                <b>Profile coming soon</b>
                <span className="ph-line" aria-hidden="true" />
                <span className="ph-line s" aria-hidden="true" />
                <span className="ph-line" aria-hidden="true" />
                <p>Name, photo, title, PRC license no., languages, ages served</p>
                <Flag kind="clinic" />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-[22px]">
          Are you a Registered Speech-Language Pathologist? <Link href="/careers">See Join our team</Link>.
        </p>
      </div>
    </>
  );
}
