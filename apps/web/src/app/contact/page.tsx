import Link from 'next/link';
import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { ClinicJsonLd } from '@/components/JsonLd';
import { MapPlaceholder } from '@/components/MapPlaceholder';
import { MessengerLink } from '@/components/Messenger';
import { CLINIC } from '@/content/clinic';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/contact');

// Visit us and contact (FR-01, FR-08). Address and phone from the Brief; hours, landmark and
// public use of the Gmail address are NEEDS CLINIC APPROVAL. The map is a drawn placeholder
// with no embed or tracking; "Open in Maps" is a plain link.
export default function ContactPage() {
  return (
    <>
      <ClinicJsonLd />
      <PageHead
        crumbs={[{ label: 'Visit us and contact' }]}
        title="Visit us and contact"
        lede="Face-to-face in Binondo, by appointment only. Online sessions by Zoom."
      />
      <div className="wrap page-body">
        <div className="loc mt-0">
          <MapPlaceholder label="Map placeholder (static image, no tracking)" />
          <div>
            <h2 className="card-title">{CLINIC.name}</h2>
            <address className="addr mt-1.5">{CLINIC.address}</address>
            <div className="addr-meta">
              <span>
                Landmark: <Flag kind="clinic" />
              </span>
              <span>
                Clinic hours: <Flag kind="clinic" />
              </span>
              <span>By appointment only. Please message or call before you come.</span>
            </div>
            <div className="loc-actions">
              <a className="btn btn-ghost" href={CLINIC.mapsUrl} target="_blank" rel="noopener noreferrer">
                <Icon name="pin" />
                Open in Maps
              </a>
              <a className="btn btn-ghost" href={CLINIC.phoneTel}>
                <Icon name="phone" />
                Call
              </a>
            </div>
          </div>
        </div>
        <div className="duo mt-8">
          <div className="duo-card">
            <h3>
              <Icon name="phone" />
              Phone
            </h3>
            <p>
              <a href={CLINIC.phoneTel}>{CLINIC.phoneDisplay}</a>
            </p>
          </div>
          <div className="duo-card">
            <h3>
              <Icon name="chat" />
              Messenger
            </h3>
            <p>
              <MessengerLink>Message us on Facebook Messenger</MessengerLink>
            </p>
            {/* The m.me address is not yet confirmed by the clinic; part of the production gate (infra/README.md). */}
            <Flag kind="clinic" />
          </div>
          <div className="duo-card">
            <h3>
              <Icon name="mail" />
              Email
            </h3>
            <p className="break-words">
              <a href={`mailto:${CLINIC.email}`}>{CLINIC.email}</a>
            </p>
            <Flag kind="clinic" />
          </div>
          <div className="duo-card">
            <h3>
              <Icon name="video" />
              Online sessions
            </h3>
            <p>
              Sessions by Zoom, from home, for families who can&apos;t come to Binondo.{' '}
              <Link href="/prepare-online">How to prepare</Link>
            </p>
          </div>
        </div>
        <p className="mt-[26px]">
          <Link className="btn btn-primary" href="/request">
            Request an assessment
          </Link>
        </p>
      </div>
    </>
  );
}
