import Link from 'next/link';
import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { ABOUT_ME } from '@/content/clinic-owner';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/about/story');

// Our story: the clinic owner's own "About me", from content/clinic-owner.ts (the only copy; do not edit it).
// Her photo and first name are published with the owner's decision of 2026-12-10. Her text names her title, so
// the callout says the title waits for her PRC licence number, as the aside does (SKILL.md §14.2, §14.3, §16.57).

export default function StoryPage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Our story' }]}
        title="Our story"
        lede="Why our clinic focuses on Parent Coaching, in the clinic owner's own words."
      />
      <div className="wrap page-body cols2">
        <div className="prose">
          <div className="callout">
            <Icon name="alert" />
            <div>
              <p>
                <b>The clinic owner&apos;s own words.</b> Shown as she sent them, and waiting for her final sign-off.{' '}
                <Flag kind="slp" />
              </p>
              <p>
                Her title in the text waits for her PRC licence number. <Flag kind="clinic" />
              </p>
            </div>
          </div>
          <h2>About me</h2>
          {ABOUT_ME.map((text) => (
            <p key={text} data-owner-text="about-me">
              {text}
            </p>
          ))}
          <p>
            <Link href="/about/vision">Read our vision and mission</Link>
          </p>
        </div>
        <aside className="aside-card">
          <img
            className="mx-auto block h-auto w-full max-w-[400px] rounded-xl"
            src="/images/kim-clinic-owner.webp"
            alt="Kim, clinic owner of Love Faith Hope Speech Therapy"
            width={400}
            height={533}
          />
          <p className="mt-2.5">
            <b>Kim</b>
          </p>
          <p className="note-muted mt-2">
            Her title and PRC licence number will be shown here once the clinic has confirmed them.{' '}
            <Flag kind="clinic" />
          </p>
          <Link className="btn btn-primary btn-block" href="/services/parent-coaching">
            About Parent Coaching
          </Link>
        </aside>
      </div>
    </>
  );
}
