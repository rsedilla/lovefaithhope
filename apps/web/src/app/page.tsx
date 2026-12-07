import Link from 'next/link';
import { Flag, Flags } from '@/components/Flag';
import { HeroArt } from '@/components/HeroArt';
import { Icon } from '@/components/Icon';
import { ClinicJsonLd } from '@/components/JsonLd';
import { MapPlaceholder } from '@/components/MapPlaceholder';
import { MessengerLink } from '@/components/Messenger';
import { Picker } from '@/components/Picker';
import { CLINIC } from '@/content/clinic';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/');

// Home, option A "button first" (owner's choice 2026-12-05, design/launch-1).
export default function HomePage() {
  return (
    <>
      <ClinicJsonLd />
      <section className="hero">
        <div className="wrap hero-grid">
          <HeroArt />
          <div className="hero-text">
            <h1 tabIndex={-1}>Training Parents, Empowering Families</h1>
            <p className="lede">
              Speech therapy and communication support for children and adults. Face-to-face at our Binondo clinic,
              or online by Zoom.
            </p>
            <div className="hero-actions">
              <Link className="btn btn-primary btn-block" href="/request">
                Request an assessment
              </Link>
              <p className="sub">
                Not sure yet? <MessengerLink>Message us on Messenger</MessengerLink>. <span lang="fil">Pwede ang Taglish!</span>
              </p>
            </div>
            <ul className="facts">
              <li className="fact">
                <span className="photo-ph" aria-hidden="true" />
                <div>
                  <b>Therapist photo and PRC license no.</b>
                  <span>
                    <Flag kind="clinic" />
                  </span>
                </div>
              </li>
              <li className="fact">
                <span className="fact-ic">
                  <Icon name="peso" />
                </span>
                <div>
                  <b>
                    First visit: Initial Assessment <Flag kind="slp" />
                  </b>
                  <span>
                    <Link href="/fees">Fees emailed after you send a request</Link> <Flag kind="clinic" />
                  </span>
                </div>
              </li>
              <li className="fact">
                <span className="fact-ic">
                  <Icon name="pin" />
                </span>
                <div>
                  <b>Binondo, Manila or online</b>
                  <span>By appointment only</span>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <div className="trust-band">
        <div className="wrap trust">
          <ul>
            <li>
              <Icon name="video" />
              Online and face-to-face
            </li>
            <li>
              <Icon name="family" />
              <span>
                Parents learn ways to help at home <Flag kind="slp" />
              </span>
            </li>
            <li>
              <Icon name="lang" />
              Bilingual families welcome
            </li>
            <li>
              <Icon name="board" />
              Children and adults
            </li>
          </ul>
        </div>
      </div>
      <div className="strip-wrap" aria-hidden="true">
        <div className="strip" />
      </div>

      <section className="block alt-mist" aria-labelledby="who-h">
        <div className="wrap pk">
          <h2 id="who-h">Who is this for?</h2>
          <p className="intro">
            Answer two quick questions and we&apos;ll show the services that may fit. It&apos;s a guide, not a test.{' '}
            <Flag kind="slp" />
          </p>
          <Picker />
        </div>
      </section>

      <section className="block" aria-labelledby="far-h">
        <div className="wrap">
          <h2 id="far-h">Far from Manila? Join online.</h2>
          <p className="intro">
            Many of our families join from the provinces, including Masbate, Mindoro, Batangas, Catanduanes and
            Laguna. <Flag kind="clinic" />
          </p>
          <div className="duo">
            <div className="duo-card">
              <h3>
                <Icon name="video" />
                Online, by Zoom
              </h3>
              <p>
                Sessions with the therapist over Zoom, from home. A phone works; a laptop or tablet is easier.{' '}
                <Link href="/prepare-online">How to prepare</Link>
              </p>
            </div>
            <div className="duo-card">
              <h3>
                <Icon name="home" />
                Face-to-face in Binondo
              </h3>
              <p>
                At our clinic in Binondo, Manila. Play Group classes are face-to-face only.{' '}
                <Link href="/contact">Find us</Link>
              </p>
            </div>
          </div>
        </div>
      </section>
      <div className="strip-wrap" aria-hidden="true">
        <div className="strip" />
      </div>

      <section className="block alt-blush" aria-labelledby="how-h">
        <div className="wrap">
          <h2 id="how-h">How it works</h2>
          <p className="intro">
            From your first message to your first session. <Link href="/how-it-works">See every step</Link>
          </p>
          <ol className="steps">
            <li>
              <div>
                <h3>Send a request</h3>
                <p>A short form, a Messenger chat or a call. No documents needed.</p>
              </div>
            </li>
            <li>
              <div>
                <h3>We get back to you</h3>
                <p>By phone or email, to find a time for the first visit, online or in Binondo.</p>
              </div>
            </li>
            <li>
              <div>
                <h3>First visit</h3>
                <p>An Initial Assessment, so the therapist can get to know you and hear your concerns.</p>
              </div>
            </li>
            <li>
              <div>
                <h3>Sessions and home practice</h3>
                <p>You learn activities to use at home between sessions.</p>
              </div>
            </li>
          </ol>
          <div className="fam">
            <div className="fam-ic">
              <Icon name="family" />
            </div>
            <div>
              <b>Bring the whole family</b>
              <p>
                Does a lola, lolo or yaya spend the most time with your child? They are welcome to join, so everyone at
                home uses the same activities.
              </p>
              <Flags kinds={['clinic', 'slp']} />
            </div>
          </div>
        </div>
      </section>

      <section className="block" aria-labelledby="know-h">
        <div className="wrap">
          <h2 id="know-h">Get to know us</h2>
          <div className="articles">
            <article className="art">
              <span className="topic">Our story</span>
              <h3>
                <Link href="/about/story">Why our clinic focuses on Parent Coaching</Link>
              </h3>
              <p>
                In the clinic owner&apos;s own words. <Flag kind="clinic" />
              </p>
            </article>
            <article className="art">
              <span className="topic">Learning Center: AAC</span>
              <h3>
                <Link href="/learn/what-is-aac">What is AAC? A short guide for families</Link>
              </h3>
              <p>
                Pictures, signs and devices that help people communicate. <Flag kind="slp" />
              </p>
            </article>
            <article className="art">
              <span className="topic">Learning Center: Parent Coaching</span>
              <h3>
                <Link href="/learn">Talking during everyday routines</Link>
              </h3>
              <p>
                Simple ideas for meals, bath time and play. <Flag kind="slp" />
              </p>
            </article>
          </div>
        </div>
      </section>
      <div className="strip-wrap" aria-hidden="true">
        <div className="strip" />
      </div>

      <section className="block alt-blush" aria-labelledby="visit-h">
        <div className="wrap">
          <h2 id="visit-h">Visit us in Binondo</h2>
          <div className="loc">
            <MapPlaceholder label="Map placeholder" />
            <div>
              <address className="addr">{CLINIC.address}</address>
              <div className="addr-meta">
                <span>By appointment only</span>
                <span>
                  Clinic hours: <Flag kind="clinic" />
                </span>
              </div>
              <div className="loc-actions">
                <Link className="btn btn-ghost" href="/contact">
                  <Icon name="pin" />
                  Directions
                </Link>
                <a className="btn btn-ghost" href={CLINIC.phoneTel}>
                  <Icon name="phone" />
                  Call
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="block pb-7" aria-labelledby="close-h">
        <div className="wrap">
          <div className="closing">
            <div>
              <h2 id="close-h">Ready when you are</h2>
              <p className="tara" lang="fil">
                Tara, usap tayo.
              </p>
              <p>Send a request and we&apos;ll get back to you by phone or email.</p>
              <p>
                Not sure where to start? <MessengerLink>Message us</MessengerLink>.
              </p>
            </div>
            <Link className="btn" href="/request">
              Request an assessment
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
