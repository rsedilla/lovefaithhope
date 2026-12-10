import { PageHead } from '@/components/Crumbs';
import { Flags } from '@/components/Flag';
import { StoryCards } from '@/components/StoryCards';
import { APPROVED_STORIES } from '@/content/stories';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/testimonials');

// Parent stories, all of them (SKILL.md §1.8, §14.6, §14.17; spec-option-b §3.1). Only real, consented,
// SLP-approved stories (content/stories.json). With zero stories this page is not shipped at all: the build
// deletes it (scripts/postbuild-gating.mjs) and no link points to it (nav.ts, Footer.tsx).
export default function TestimonialsPage() {
  return (
    <>
      <PageHead crumbs={[{ label: 'Parent stories' }]} title="Parent stories" />
      <div className="wrap page-body">
        <p>
          <Flags kinds={['clinic', 'slp']} />
        </p>
        <StoryCards stories={APPROVED_STORIES} max={APPROVED_STORIES.length} />
      </div>
    </>
  );
}
