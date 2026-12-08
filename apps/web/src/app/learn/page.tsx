import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { LearnList } from '@/components/LearnList';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/learn');

// Learning Center (FR-07a). Starter titles only; who publishes later articles is §16.50.
export default function LearnPage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Learning Center' }]}
        title="Learning Center"
        lede={
          <>
            Short, practical reads for families. Each article is reviewed by the clinic&apos;s PRC-licensed
            Speech-Language Pathologist before it goes live. <Flag kind="clinic" />
          </>
        }
      />
      <div className="wrap page-body">
        <LearnList />
        <p className="note-muted mt-[22px]">
          Starter titles only. The clinic chooses the final starter articles. Who publishes later articles: open question
          for the owner.
        </p>
      </div>
    </>
  );
}
