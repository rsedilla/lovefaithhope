import Link from 'next/link';
import { PageHead } from '@/components/Crumbs';
import { Flag, Flags } from '@/components/Flag';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/how-it-works');

// How it works (design/launch-1 #/how). Payment wording is NEEDS CLINIC APPROVAL (§16.60),
// assessment and session wording NEEDS SLP APPROVAL (§16.29, §16.46). No fee amounts (§14.5).
export default function HowItWorksPage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'How it works' }]}
        title="How it works"
        lede="What happens from your first message to your first session. We'll guide you at every step."
      />
      <div className="wrap page-body">
        <ol className="steps five">
          <li>
            <div>
              <h3>Send a request</h3>
              <p>Use the short form, message us on Messenger, or call. No documents or reports needed.</p>
            </div>
          </li>
          <li>
            <div>
              <h3>We get back to you</h3>
              <p>
                By phone or email within <Flag kind="clinic" />, to agree a time for the first visit, online or in Binondo.
              </p>
            </div>
          </li>
          <li>
            <div>
              <h3>Pay to confirm</h3>
              <p>
                We email you our fees after you send a request. Pay the Initial Assessment fee by GCash or bank transfer.
                Once the clinic confirms your payment, your time is confirmed. Online families get the Zoom link.
              </p>
              <Flag kind="clinic" />
            </div>
          </li>
          <li>
            <div>
              <h3>First visit</h3>
              <p>
                The Initial Assessment is a chance for the therapist to get to know your child and hear your concerns. It
                is not a test anyone can pass or fail.
              </p>
              <Flag kind="slp" />
            </div>
          </li>
          <li>
            <div>
              <h3>Sessions and coaching</h3>
              <p>The therapist talks with you about which service fits best. You learn activities to use at home.</p>
              <Flag kind="slp" />
            </div>
          </li>
        </ol>
        <div className="cols2 mt-9">
          <div className="prose">
            <h2>For AAC, screening comes first</h2>
            <p>
              If you are asking about AAC (pictures, signs or devices to communicate), the first step is an AAC screening
              instead. It helps us plan the right support. It is not a test anyone has to pass. <Flag kind="slp" />
            </p>
            <h2>Payment</h2>
            <p>
              Payment is by GCash or bank transfer only, also for face-to-face visits. There is no cash payment, and this
              website does not take payments. <Flag kind="clinic" />
            </p>
            <h2>Sessions and programs</h2>
            <p>
              Sessions are usually 60 minutes. After the first visit, the therapist explains the plan for your child,
              including how many sessions. <Flags kinds={['clinic', 'slp']} />
            </p>
          </div>
          <aside className="aside-card">
            <h2>Ready to start?</h2>
            <p className="muted">The request form takes a few minutes.</p>
            <Link className="btn btn-primary btn-block" href="/request">
              Request an assessment
            </Link>
            <Link className="alt" href="/fees">
              Read the FAQ
            </Link>
          </aside>
        </div>
      </div>
    </>
  );
}
