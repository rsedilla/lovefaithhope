import { PageHead } from '@/components/Crumbs';
import { Flags } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/testimonials');

// Testimonials: empty state only. Stories appear only when real and consented (SKILL.md §1.8,
// §14.6); the consent form and the ethics check are open (§16.51). Kept out of search and the
// sitemap while empty (content/public-pages.json).
export default function TestimonialsPage() {
  return (
    <>
      <PageHead crumbs={[{ label: 'Testimonials' }]} title="Family stories" />
      <div className="wrap page-body">
        <div className="empty">
          <Icon name="chat" />
          <h2>No stories to show</h2>
          <p>We only share real stories from families, with their written permission, and never a child&apos;s details.</p>
          <p>
            <Flags kinds={['clinic', 'counsel']} />
          </p>
        </div>
      </div>
    </>
  );
}
