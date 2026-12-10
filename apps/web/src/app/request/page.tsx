import { RequestForm } from '@/components/RequestForm';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/request');

// Request an assessment (PRD FR-09–FR-11, SKILL.md §8.16–8.18, §14.15; design/emc-style/spec-option-b.md §3.2).
// The form posts to the NestJS API on the same origin; nothing is stored on the website.
export default function RequestPage() {
  return (
    <>
      <div className="wrap page-head center">
        <h1 tabIndex={-1}>
          Request an <span className="grad">assessment</span>
        </h1>
        <p className="lede">
          Tell us who needs help. We&apos;ll get back to you by phone or email to set the first visit. No payment or
          documents needed now.
        </p>
      </div>
      <div className="wrap">
        <RequestForm />
      </div>
    </>
  );
}
