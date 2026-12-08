import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { CLINIC } from '@/content/clinic';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/privacy');

// Privacy notice: structure only (PRD FR-17). Every section waits for counsel (SKILL.md §1.9,
// §16.36, §16.38); the DPO contact waits for the clinic. The "What we collect" list matches
// the request form fields exactly (§8.16, §14.15).
export default function PrivacyPage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Privacy notice' }]}
        title="Privacy notice"
        lede={
          <>
            How we handle the details you send us. <Flag kind="counsel" />
          </>
        }
      />
      <div className="wrap page-body prose">
        <div className="callout">
          <Icon name="alert" />
          <div>
            <p>
              <b>Placeholder structure.</b> Every section below is a draft outline for the clinic&apos;s counsel. Nothing
              here is final wording. <Flag kind="counsel" />
            </p>
          </div>
        </div>
        <h2>Who we are</h2>
        <p>
          {CLINIC.name}, {CLINIC.address}. Data Protection Officer: <Flag kind="clinic" />
        </p>
        <h2>What we collect on this website</h2>
        <p>
          Only what you type in the request form: your name, mobile number, email, who the help is for and their age
          range, the service, your preferred mode, and an optional short message. We do not ask for diagnoses, medical
          history, reports or files.
        </p>
        <h2>Why we collect it</h2>
        <p>
          To reply to your request and arrange a first visit. <Flag kind="counsel" /> (lawful basis)
        </p>
        <h2>Where it goes</h2>
        <p>
          Your request is sent by email to the clinic&apos;s inbox and is not stored on this website. A confirmation email
          goes to you. Email service: <Flag kind="counsel" /> (processor, country, agreement)
        </p>
        <h2>How long we keep it</h2>
        <p>
          <Flag kind="counsel" />
        </p>
        <h2>Cookies and tracking</h2>
        <p>
          This website uses no tracking or advertising cookies. <Flag kind="counsel" />
        </p>
        <h2>Your rights</h2>
        <p>
          Under the Data Privacy Act of 2012 (RA 10173), you can ask to see, correct or delete your details, and you can
          complain to the National Privacy Commission. How to ask: <Flag kind="counsel" />
        </p>
        <h2>Changes to this notice</h2>
        <p>
          Last updated: <Flag kind="counsel" />
        </p>
      </div>
    </>
  );
}
