import { PageHead } from '@/components/Crumbs';
import { RequestForm } from '@/components/RequestForm';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/request');

// Request an assessment (PRD FR-09–FR-11, SKILL.md §8.16–8.18, §14.15). The form posts to the
// NestJS API on the same origin; nothing is stored on the website.
export default function RequestPage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Request an assessment' }]}
        title="Request an assessment"
        lede="Tell us who needs help. We'll get back to you by phone or email to set the first visit. No payment or documents needed now."
      />
      <div className="wrap page-body cols2 form-cols">
        <RequestForm />
      </div>
    </>
  );
}
