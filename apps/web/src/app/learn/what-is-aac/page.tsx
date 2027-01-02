import Link from 'next/link';
import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { SafetyBox } from '@/components/SafetyBox';
import { pageMetadata } from '@/content/seo';
import { ACCOUNTS_ON } from '@/lib/site';

export const metadata = pageMetadata('/learn/what-is-aac');

// Sample article "What is AAC?" (FR-07a). Whole article NEEDS SLP APPROVAL (SKILL.md §14.1,
// §14.9, §14.17); reviewer name and date are placeholders. Sources as given in the design.
export default function WhatIsAacPage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Learning Center', href: '/learn' }, { label: 'AAC' }]}
        title="What is AAC? A short guide for families"
      >
        <div className="byline">
          <span>
            Reviewed by: <Flag kind="clinic" /> (the clinic&apos;s licensed SLP)
          </span>
          <span>
            Last reviewed: <Flag kind="slp" />
          </span>
        </div>
      </PageHead>
      <div className="wrap page-body cols2">
        <article className="prose">
          <div className="callout">
            <Icon name="alert" />
            <div>
              <p>
                <b>Starter draft.</b> Whole article <Flag kind="slp" />
              </p>
            </div>
          </div>
          <p>
            AAC stands for augmentative and alternative communication. It means any way of communicating besides speech:
            gestures, signs, pointing to pictures, writing, or using an app or a speech device.
          </p>
          <h2>Who uses AAC?</h2>
          <p>
            Children, teens, adults and older adults who speak very little, are hard to understand, or have lost some of
            their speech. Some people use AAC alongside speech; some use it instead.
          </p>
          <h2>Kinds of AAC</h2>
          <ul>
            <li>
              <b>Unaided:</b> gestures, signs, facial expressions.
            </li>
            <li>
              <b>Aided, low-tech:</b> picture cards, communication boards and books.
            </li>
            <li>
              <b>Aided, high-tech:</b> tablet apps and devices that speak out loud.
            </li>
          </ul>
          <h2>Will AAC stop someone from talking?</h2>
          <p>
            This is a common worry. Research suggests AAC does not stop people from developing speech, and for some it may
            help. Your therapist will talk with you about what fits your family.
          </p>
          <h2>How we start</h2>
          <p>We begin with an AAC screening. It helps us plan the right support. It is not a test anyone has to pass.</p>
          <SafetyBox lines={['adult911', 'meals']} />
          <h2>Sources</h2>
          <ul className="sources">
            <li>
              International reference: American Speech-Language-Hearing Association (ASHA). Practice Portal: Augmentative
              and Alternative Communication.
              https://www.asha.org/practice-portal/professional-issues/augmentative-and-alternative-communication/
            </li>
            <li>
              Millar, D. C., Light, J. C., &amp; Schlosser, R. W. (2006). The impact of augmentative and alternative
              communication intervention on the speech production of individuals with developmental disabilities: A
              research review. <i>Journal of Speech, Language, and Hearing Research, 49</i>(2), 248–264.
            </li>
            <li>
              Schlosser, R. W., &amp; Wendt, O. (2008). Effects of augmentative and alternative communication intervention
              on speech production in children with autism: A systematic review.{' '}
              <i>American Journal of Speech-Language Pathology, 17</i>(3), 212–230.
            </li>
          </ul>
          <p className="sources inline-links">
            <Link href="/about/story">About us</Link>
            <Link href="/contact">Contact</Link>
            <Link href="/privacy">Privacy notice</Link>
          </p>
        </article>
        <aside className="aside-card">
          <h2>Asking about AAC?</h2>
          <p className="muted">
            For children and adults, online or in Binondo. <Flag kind="slp" />
          </p>
          {/* AR-03, AR-04 (design/aac-requests/spec.md): with accounts on, through the portal's request page, which sends a
              visitor with no session on to the public form; with accounts off that page doesn't exist, so straight there.
              A plain link: the portal page is never prefetched (SKILL.md §9.7). */}
          <a className="btn btn-primary btn-block" href={ACCOUNTS_ON ? '/portal/aac/request?from=aac-page' : '/request?service=aac'}>
            Ask for an AAC screening
          </a>
          <Link className="alt" href="/services/aac">
            About AAC Intervention
          </Link>
        </aside>
      </div>
    </>
  );
}
