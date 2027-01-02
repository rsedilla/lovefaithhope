import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { MessengerLink } from '@/components/Messenger';
import { CLINIC } from '@/content/clinic';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/prepare-online');

// Preparing for an online session (FR-01, SKILL.md §7). Link only, no recording (§1.5).
// Caregiver rules are NEEDS SLP APPROVAL; the dropped-connection rule NEEDS CLINIC APPROVAL.
export default function PrepareOnlinePage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Preparing for an online session' }]}
        title="How to prepare for an online session"
        lede={
          <>
            A few things to check before your Zoom session, so you can focus on your child. <Flag kind="slp" />
          </>
        }
      />
      <div className="wrap page-body cols2">
        <div className="prose">
          <h2>The day before</h2>
          <ul className="check-list">
            <li>Install Zoom and try a test call.</li>
            <li>
              A laptop or tablet is easier than a phone, because pictures and games look bigger. A phone still works.
            </li>
            <li>Charge the device, or keep it plugged in.</li>
            <li>Check that the camera and microphone work.</li>
          </ul>
          <p>
            <Flag kind="slp" />
          </p>
          <h2>The space</h2>
          <ul className="check-list">
            <li>A quiet room with the TV off.</li>
            <li>If you can, seat your child at a table.</li>
            <li>Use the most stable internet you have. If mobile data is weak, move closer to a window.</li>
          </ul>
          <p>
            <Flag kind="slp" />
          </p>
          <h2>Who is in the room</h2>
          <p>
            For children under 7, a parent or caregiver stays in the room for the whole session. Older children need an
            adult at home who can be reached. <Flag kind="slp" />
          </p>
          <p>
            Adults joining for AAC may have a family member or carer with them if they wish. <Flag kind="slp" />
          </p>
          <p>
            Only the people you have told the therapist about join the call. <Flag kind="slp" />
          </p>
          <h2>Keeping the session private</h2>
          <ul className="check-list">
            <li>
              <span>
                The clinic sends your Zoom link after your time is confirmed. Please don&apos;t share it.{' '}
                <Flag kind="clinic" />
              </span>
            </li>
            {/* Whether families are told about the waiting room is open (SKILL.md §16.83). */}
            <li>
              <span>
                The therapist keeps a Zoom waiting room and passcode on. <Flag kind="slp" />
              </span>
            </li>
            <li>This website does not record sessions.</li>
          </ul>
          <h2>If the connection drops</h2>
          <p>
            What to do and whether time is added back: <Flag kind="clinic" />
          </p>
        </div>
        <aside className="aside-card">
          <h2>Need help with Zoom?</h2>
          <p className="muted">Message us before the session and we&apos;ll help you test it.</p>
          <MessengerLink className="btn btn-primary btn-block">
            <Icon name="chat" />
            Message us on Messenger
          </MessengerLink>
          <a className="alt" href={CLINIC.phoneTel}>
            Or call {CLINIC.phoneDisplay}
          </a>
        </aside>
      </div>
    </>
  );
}
