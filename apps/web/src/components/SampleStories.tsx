'use client';

import { useSyncExternalStore } from 'react';
import { SAMPLE_STORIES } from '@/content/sample-stories';
import { StoriesHead, StoryCards } from './StoryCards';

// STAGING ONLY. Shows the parent stories layout with bracketed placeholders when the address has
// ?stories=sample, so the owner and the clinic can see it before any real story is approved. The static HTML
// never holds it, nothing is stored, and a production build has no sample stories (content/sample-stories.ts).

function subscribeNever(): () => void {
  return () => {};
}

export function SampleStoriesPreview() {
  const asked = useSyncExternalStore(
    subscribeNever,
    () => new URLSearchParams(window.location.search).get('stories') === 'sample',
    () => false,
  );
  if (!asked || SAMPLE_STORIES.length === 0) return null;
  return (
    <section className="wrap sec tst" aria-labelledby="tst-h" data-sample="true">
      <StoriesHead sample />
      <StoryCards stories={SAMPLE_STORIES} sample />
    </section>
  );
}
