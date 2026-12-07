import Link from 'next/link';
import { PageHead } from '@/components/Crumbs';
import { Flag, Flags } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/about/story');

// Our story: layout only. The text, photo, name and title come from the clinic owner
// (SKILL.md §14.3, §14.17, §16.57). Grey lines mark where her text goes; nothing is invented.
function Lines({ widths }: { widths: readonly string[] }) {
  return (
    <div aria-hidden="true">
      {widths.map((w, i) => (
        <span key={i} className={`ph-line ${w}`} />
      ))}
    </div>
  );
}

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
                <b>Layout only.</b> The story comes from the clinic owner. Grey lines show where her text goes.{' '}
                <Flags kinds={['clinic', 'slp']} />
              </p>
            </div>
          </div>
          <h2>How it started</h2>
          <Lines widths={['', '', 'w-[70%]']} />
          <h2>Why Parent Coaching</h2>
          <Lines widths={['', '', '', 'w-[55%]']} />
          <p className="pull text-muted">A short quote from her story goes here.</p>
          <h2>Where we are today</h2>
          <Lines widths={['', 'w-[80%]']} />
          <p>
            <Link href="/about/vision">Read our vision and mission</Link>
          </p>
        </div>
        <aside className="aside-card">
          <div className="photo-ph photo-wide" aria-hidden="true" />
          <p className="note-muted mt-2.5">
            Photo of the clinic owner, with her consent. <Flag kind="clinic" />
          </p>
          <p className="mt-2">
            <b>Name and title</b> <Flag kind="clinic" />
          </p>
          <Link className="btn btn-primary btn-block" href="/services/parent-coaching">
            About Parent Coaching
          </Link>
        </aside>
      </div>
    </>
  );
}
