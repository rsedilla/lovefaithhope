import { ArtAac, ArtCoaching, ArtOnline, ArtRoom } from '@/components/CarouselArt';
import { Flag } from '@/components/Flag';
import { HeroCarousel, type Slide } from '@/components/HeroCarousel';
import { ClinicJsonLd } from '@/components/JsonLd';
import { MessengerLink } from '@/components/Messenger';
import { ParentStories } from '@/components/ParentStories';
import { Picker } from '@/components/Picker';
import { pageMetadata } from '@/content/seo';
import Link from 'next/link';

export const metadata = pageMetadata('/');

// Home, Option B (design/emc-style/spec-option-b.md §3.1; owner 2026-12-09):
// header → hero → services (with the "Who is this for?" picker, PRD FR-02) → parent stories (only if any) →
// footer → phone bar. The picker stays on the home page because the PRD asks for it (FR-02); the Option B spec
// order does not list it, so it sits inside the services section where it filters the three cards.

// Slides and captions: notes.md "Hero carousel" table. Captions 3 and 4 are new wording (NEEDS SLP APPROVAL);
// every photo is NEEDS CLINIC APPROVAL (F4). Placeholder drawings until the clinic supplies photos.
const SLIDES: readonly Slide[] = [
  {
    id: 'room',
    art: <ArtRoom />,
    tag: 'Photo to be supplied',
    caption: 'Face-to-face sessions at our clinic in Binondo, Manila',
    flag: <Flag kind="clinic" note="clinic-room photo, no clients in frame" />,
  },
  {
    id: 'online',
    art: <ArtOnline />,
    tag: 'Photo to be supplied',
    caption: 'Online sessions by Zoom, from home',
    flag: <Flag kind="clinic" note="photo staged with staff or consented adults, no child's face unless consented" />,
  },
  {
    id: 'coaching',
    art: <ArtCoaching />,
    tag: 'Drawing, or consented photo',
    caption: 'Parent Coaching: parents learn ways to help at home',
    flag: <Flag kind="slp" note="caption; a photo only with written consent (form item 10)" />,
  },
  {
    id: 'aac',
    art: <ArtAac />,
    tag: 'Photo to be supplied',
    caption: 'AAC: other ways to communicate, for children and adults',
    flag: (
      <>
        <Flag kind="slp" note="caption" /> <Flag kind="clinic" note="photo" />
      </>
    ),
  },
];

export default function HomePage() {
  return (
    <>
      <ClinicJsonLd />
      <div className="wrap hero">
        <div>
          <p className="badge">
            <span className="dot" aria-hidden="true" />
            In Binondo, Manila and online by Zoom
          </p>
          <h1 tabIndex={-1}>
            Training Parents, <span className="grad">Empowering Families</span>
          </h1>
          <p className="lede">
            Speech therapy and communication support for children and adults. Face-to-face at our Binondo clinic, or
            online by Zoom. <Flag kind="slp" />
          </p>
          <div className="cta-row">
            <Link className="btn btn-primary" href="/request">
              Request an assessment
            </Link>
            <span>
              Not sure yet? <MessengerLink className="link-btn">Message us on Messenger</MessengerLink>
            </span>
          </div>
          <ul className="facts">
            <li>
              <b>Online or face-to-face</b>
              <span className="eyebrow">How we meet</span>
            </li>
            <li>
              <b>Binondo, Manila</b>
              <span className="eyebrow">By appointment only</span>
            </li>
            <li>
              <b>Fees by email</b>
              <span className="eyebrow">After you send a request</span>
            </li>
          </ul>
          <p className="facts-flag">
            <Flag kind="clinic" note="fees emailed after a request (SKILL 14.5)" />
          </p>
        </div>
        <div className="hero-art">
          <HeroCarousel slides={SLIDES} label="Pictures of the clinic and our services" />
          {/* Therapist card (SKILL.md §14.3): photo, name, title and PRC number only after the clinic verifies
              them. Until then a flagged placeholder slot in staging; a production build has no slot (spec §3.1). */}
          {process.env.NEXT_PUBLIC_LFH_SITE === 'production' ? null : (
            <div className="therapist">
              <span className="ph" aria-hidden="true" />
              <div>
                <b>Therapist photo and PRC license no.</b>
                <Flag kind="clinic" />
              </div>
            </div>
          )}
        </div>
      </div>

      <section className="wrap sec" aria-labelledby="svc-h">
        <div className="sec-head">
          <h2 id="svc-h">
            How we can <span className="grad">help</span>
          </h2>
          {/* Flagged: whether AAC starts with a screening or the Initial Assessment is open (SKILL.md §16.29). */}
          <p className="lede">
            Most new clients start with an Initial Assessment, so the therapist can help you choose. For AAC, an AAC
            screening comes first. &quot;Not sure yet&quot; is fine. <Flag kind="slp" />
          </p>
        </div>
        <Picker
          head={
            <>
              <h3 id="who-h">Who is this for?</h3>
              <p className="intro">
                Answer two quick questions and we&apos;ll show the services that may fit. It&apos;s a guide, not a test.{' '}
                <Flag kind="slp" />
              </p>
            </>
          }
        />
        <p className="svc-flag">
          <Flag kind="slp" note="ages and modes as in clinical/booking-rules.md (SKILL 14.13)" />
        </p>
      </section>

      <ParentStories />
    </>
  );
}
