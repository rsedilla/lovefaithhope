import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageHead } from '@/components/Crumbs';
import { Flag, Flags } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { MessengerLink } from '@/components/Messenger';
import { CLINIC } from '@/content/clinic';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/fees');

// Fees and FAQ. No fee amounts on any public page: fees are emailed after a request
// (SKILL.md §14.5, ADR 0013). Every line is true whether the email carries the clinic's
// list or "We'll reply with our fees" (§16.64).

const FAQ: readonly { q: string; a: ReactNode; open?: boolean }[] = [
  {
    q: 'How much does it cost?',
    open: true,
    a: (
      <>
        <p>
          We don&apos;t list fees on this website. We email you our fees after you send a request: the same list for every
          family, for all our services. <Flag kind="clinic" />
        </p>
        <p>
          <Link href="/request">Send a request</Link>
        </p>
      </>
    ),
  },
  {
    q: 'How do I pay?',
    a: (
      <p>
        By GCash or bank transfer, before your time is confirmed. There is no cash payment, also for face-to-face visits.
        This website does not take payments. The amounts are in the email we send after your request.{' '}
        <Flag kind="clinic" />
      </p>
    ),
  },
  {
    q: 'What happens at the first visit?',
    a: (
      <p>
        The Initial Assessment is a chance for the therapist to get to know your child and hear your concerns. It is not a
        test your child can pass or fail. Afterwards, the therapist talks with you about which service fits best.{' '}
        <Flag kind="slp" />
      </p>
    ),
  },
  {
    q: 'We live outside Manila. Can we still join?',
    a: (
      <>
        <p>
          Yes. Most services are also online by Zoom. Play Group classes are face-to-face only, in Binondo.{' '}
          <Link href="/prepare-online">How to prepare for an online session</Link>.
        </p>
        <p>
          The therapist will tell you if a face-to-face visit is needed. <Flag kind="slp" />
        </p>
      </>
    ),
  },
  {
    q: "Do I join my child's session?",
    a: (
      <p>
        In Parent Coaching, yes: you are the one being coached. For online sessions with young children, a parent or
        caregiver stays in the room. The therapist will tell you what works best for your child. <Flag kind="slp" />
      </p>
    ),
  },
  {
    q: 'We speak more than one language at home. Is that a problem?',
    a: (
      <>
        <p>
          No. Learning two or more languages does not cause speech delay. Keep using the language you are most
          comfortable with at home. <Flag kind="slp" />
        </p>
        <p className="sources">
          International reference: &quot;Learning More Than One Language&quot;, Communication Health Support Association
          (with ASHA), helpingyoucommunicate.org.
        </p>
      </>
    ),
  },
  {
    q: 'Can adults get help?',
    a: (
      <p>
        Right now, our service for adults is AAC, which starts with a screening. If you&apos;re asking about something
        else, message us and we&apos;ll tell you if we can help. <Flag kind="slp" />
      </p>
    ),
  },
  {
    q: 'How long is a session?',
    a: (
      <p>
        Sessions are usually 60 minutes. After the first visit, the therapist explains the plan for your child, including
        how many sessions. <Flags kinds={['clinic', 'slp']} />
      </p>
    ),
  },
  {
    q: 'What if we need to cancel or move a session?',
    a: (
      <p>
        Cancellation policy: <Flag kind="clinic" />
      </p>
    ),
  },
  {
    q: 'Do you accept HMO?',
    a: (
      <p>
        Answer from the clinic: <Flag kind="clinic" />
      </p>
    ),
  },
];

export default function FeesPage() {
  return (
    <>
      <PageHead crumbs={[{ label: 'Fees & FAQ' }]} title="Fees and questions" lede="Clear answers before you start." />
      <div className="wrap page-body cols2">
        <div>
          <div className="fee-card">
            <h2>Fees</h2>
            <p>
              We email you our fees after you send a request, with the next steps. Every family gets the same list, for
              all our services.
            </p>
            <ul className="fee-inc" aria-label="What the email includes">
              <li>
                <Icon name="mail" />
                <span>Fees for the first visit and each service</span>
              </li>
              <li>
                <Icon name="peso" />
                <span>How to pay: GCash or bank transfer. This website takes no payment.</span>
              </li>
              <li>
                <Icon name="phone" />
                <span>How to reach us by phone or Messenger</span>
              </li>
            </ul>
            <Link className="btn btn-primary btn-block" href="/request">
              Send a request
            </Link>
            <p className="note-muted">
              No payment needed to send a request. If the email doesn&apos;t arrive, check Spam or Promotions, or call or
              message us. <Flag kind="clinic" />
            </p>
          </div>
          <h2 className="sec-title">Frequently asked questions</h2>
          <div className="faq">
            {FAQ.map((item) => (
              <details key={item.q} open={item.open}>
                <summary>
                  {item.q}
                  <Icon name="chev" />
                </summary>
                <div className="ans">{item.a}</div>
              </details>
            ))}
          </div>
        </div>
        <aside className="aside-card">
          <h2>Questions first?</h2>
          <p className="muted">
            Ask us anything before you send a request. <Flag kind="clinic" />
          </p>
          <MessengerLink className="btn btn-primary btn-block">
            <Icon name="chat" />
            Message us on Messenger
          </MessengerLink>
          <a className="btn btn-ghost btn-block" href={CLINIC.phoneTel}>
            <Icon name="phone" />
            Call {CLINIC.phoneDisplay}
          </a>
        </aside>
      </div>
    </>
  );
}
