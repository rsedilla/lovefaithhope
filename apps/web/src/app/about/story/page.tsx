import Link from 'next/link';
import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/about/story');

// Our story: the clinic owner's own "About me", received 2026-12-10, shown as she sent it with one typo fixed
// and nothing else changed. Do not edit, shorten or reword it here. It stays NEEDS SLP APPROVAL until she
// signs it off (SKILL.md §14.1, §14.17). Her photo and first name are published with the owner's decision of
// 2026-12-10; her title and PRC licence number wait for the clinic (§14.2, §14.3, §16.57).
const ABOUT_ME = [
  'Hi! I am Kim, an RSLP practicing since 2012. Since I was an intern, I have always believed that family should be included and involved in the intervention of the child with complex communication needs. This is why I took MFLCD (Master of Family Life and Child Development) at the University of the Philippines Diliman, which gave me a deeper, broader, and holistic understanding of the child in the context of the Family. I am also an Augmentative and Alternative Communication (AAC) Specialist and a Hanen-Certified Speech Language Pathologist, specializing in Early Intervention, Parent Coaching, bilingual-school aged children intervention, and AAC.',
  'I firmly believe that Parents should be trained, equipped, empowered and coached so that they can better help their child in the most natural context which is the home. In my years of practice, I have seen that improvements take place when Parents play an active role in the intervention of their child.',
  'Welcome to my website!',
] as const;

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
