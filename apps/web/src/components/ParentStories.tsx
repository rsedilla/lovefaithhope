import Link from 'next/link';
import { APPROVED_STORIES, HAS_STORIES } from '@/content/stories';
import { Icon } from './Icon';
import { SampleStoriesPreview } from './SampleStories';
import { MAX_ON_HOME, StoriesHead, StoryCards } from './StoryCards';

// Parent stories on the home page (design/emc-style/spec-option-b.md §3.1, notes.md; PRD FR-06, FR-07a;
// SKILL.md §1.8, §14.6, §14.17, §16.51). Only real, consented, SLP-approved stories (content/stories.json).
// - Empty state = absent: with zero stories nothing renders (no heading, no box, no "No reviews yet").
// - Up to 3 cards in a static row (stacked on phones), never a slider. "Read more parent stories" only with more
//   than 3. Each card: the parent's words, an initials circle, the first name or initials, and "Parent". No child
//   detail, no service name, no stars, no number, no photo.

export function ParentStories() {
  if (!HAS_STORIES) {
    // Staging only: /?stories=sample shows the sample layout, flagged. Never in a production build.
    return process.env.NEXT_PUBLIC_LFH_SITE === 'production' ? null : <SampleStoriesPreview />;
  }
  return (
    <section className="wrap sec tst" aria-labelledby="tst-h">
      <StoriesHead />
      <StoryCards stories={APPROVED_STORIES} />
      {APPROVED_STORIES.length > MAX_ON_HOME ? (
        <p className="tst-more">
          <Link className="link-btn" href="/testimonials">
            Read more parent stories
            <Icon name="chevr" />
          </Link>
        </p>
      ) : null}
    </section>
  );
}
