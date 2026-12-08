import Link from 'next/link';
import type { ReactNode } from 'react';
import { Flag, Flags } from '@/components/Flag';
import { SafetyBox } from '@/components/SafetyBox';

// The 5 public services from one data file (design notes: "Build the 5 service pages from
// one data file"). Ages and modes: `00 Project Brief.md` (Services offered), which
// SKILL.md §14.13 ties to clinical/booking-rules.md. Every "who it is for" and "what a
// session involves" text is NEEDS SLP APPROVAL. Session length is shown flagged.

export type ServiceKey = 'coaching' | 'playgroup' | 'speech' | 'dyad' | 'aac';
export type ModeTag = 'online' | 'clinic' | 'clinic-only';

export interface Service {
  readonly key: ServiceKey;
  readonly slug: string;
  readonly name: string;
  /** Short name used in "About …" links and menus. */
  readonly shortName: string;
  readonly ages: string;
  /**
   * Age bar position on a 0–15+adult scale, as Tailwind classes (left %, width %). Written out in
   * full so Tailwind finds them, and kept out of style attributes for the CSP.
   */
  readonly fillClass: string;
  readonly modes: readonly ModeTag[];
  readonly note?: string;
  readonly short: string;
  readonly lede: string;
  readonly first: string;
  readonly cta: string;
  readonly body: ReactNode;
}

export const SERVICES: readonly Service[] = [
  {
    key: 'coaching',
    slug: 'parent-coaching',
    name: 'Parent Coaching Program',
    shortName: 'Parent Coaching Program',
    ages: 'Ages 0 to 5',
    fillClass: 'left-[0%] w-[31%]',
    modes: ['online', 'clinic'],
    short:
      'A therapist coaches you to help your little one talk and understand during everyday moments at home.',
    lede:
      'A therapist coaches you, the parent or caregiver, to help your little one talk, understand and connect during everyday moments: meals, bath time, play.',
    first: 'Initial Assessment',
    cta: 'Request this service',
    body: (
      <>
        <h2>What a session involves</h2>
        <p>
          You and your child join together. The therapist watches you play, shows one simple
          strategy, and coaches you while you try it with your child. You leave with one or two
          things to practise at home. <Flag kind="slp" />
        </p>
        <h2>Who joins</h2>
        <p>
          You, the parent or caregiver, every session: you are the one being coached. A lola,
          lolo or yaya is welcome too. <Flag kind="clinic" />
        </p>
        <h2>Good to know</h2>
        <ul>
          <li>Online by Zoom, or face-to-face in Binondo.</li>
          <li>
            Families who speak more than one language at home are welcome. Keep using the
            language you are most comfortable with.
          </li>
        </ul>
        <SafetyBox lines={['child', 'meals']} />
      </>
    ),
  },
  {
    key: 'playgroup',
    slug: 'play-group',
    name: 'Play Group Classes',
    shortName: 'Play Group Classes',
    ages: 'Ages 3 to 5',
    fillClass: 'left-[19%] w-[13%]',
    modes: ['clinic-only'],
    note: 'At least 3 children per class',
    short: 'Small play classes where children practise talking, taking turns and listening together.',
    lede: 'Small play classes at our Binondo clinic, where children practise talking, taking turns and listening together.',
    first: 'Initial Assessment',
    cta: 'Request this service',
    body: (
      <>
        <h2>What a class involves</h2>
        <p>
          Songs, games and play built around simple talking goals, led by a therapist.{' '}
          <Flag kind="slp" />
        </p>
        <h2>Class size</h2>
        <p>
          A class runs when at least 3 children join. If fewer sign up, we&apos;ll message you at
          least 2 days before to offer another date. <Flag kind="slp" />
        </p>
        <p>
          Maximum class size: <Flag kind="slp" />
        </p>
        <h2>Who joins</h2>
        <p>
          A parent or caregiver stays at the clinic during class. <Flag kind="slp" />
        </p>
        <h2>Face-to-face only</h2>
        <p>
          Play Group is not online. If you live outside Manila, ask us about{' '}
          <Link href="/services/parent-coaching">Parent Coaching</Link> or{' '}
          <Link href="/services/speech-therapy">Speech Therapy</Link> online.
        </p>
        <SafetyBox lines={['child']} />
      </>
    ),
  },
  {
    key: 'speech',
    slug: 'speech-therapy',
    name: 'Speech Therapy',
    shortName: 'Speech Therapy',
    ages: 'Ages 3 to 12',
    fillClass: 'left-[19%] w-[56%]',
    modes: ['online', 'clinic'],
    short:
      'One-on-one help with words, answering questions, understanding and telling stories, and grammar for bilingual children.',
    lede: 'One-on-one sessions for children who need help with words, understanding, answering questions and telling stories.',
    first: 'Initial Assessment',
    cta: 'Request this service',
    body: (
      <>
        <h2>What we work on</h2>
        <ul>
          <li>Vocabulary: learning and using new words</li>
          <li>Answering questions</li>
          <li>Understanding stories</li>
          <li>Problem-solving and inferencing (working out what isn&apos;t said)</li>
          <li>Telling stories and having conversations</li>
          <li>Grammar, including for bilingual children</li>
        </ul>
        <h2>What a session involves</h2>
        <p>
          Play-based activities with the therapist, matched to your child&apos;s goals. You watch or
          join, and take home ideas to practise. <Flag kind="slp" />
        </p>
        <h2>Online sessions</h2>
        <p>
          For children under 7, a parent or caregiver stays in the room.{' '}
          <Link href="/prepare-online">How to prepare</Link> <Flag kind="slp" />
        </p>
        <SafetyBox lines={['child']} />
      </>
    ),
  },
  {
    key: 'dyad',
    slug: 'socialization-dyad',
    name: 'Socialization Skills & Dyad Speech Therapy',
    shortName: 'Socialization & Dyad',
    ages: 'Ages 7 to 15',
    fillClass: 'left-[44%] w-[50%]',
    modes: ['online', 'clinic'],
    short:
      'Practise conversation and getting along with others. "Dyad" means two children work together with one therapist.',
    lede: 'Practise conversation, turn-taking and getting along with others. "Dyad" means two children work together with one therapist.',
    first: 'Initial Assessment',
    cta: 'Request this service',
    body: (
      <>
        <h2>What a session involves</h2>
        <p>
          Two children practise real conversations and games together, with the therapist guiding
          both. <Flag kind="slp" />
        </p>
        <h2>How partners are chosen</h2>
        <p>
          The therapist pairs children of similar age and goals. Both join online, or both
          face-to-face. <Flag kind="slp" />
        </p>
        <h2>Privacy</h2>
        <p>
          We don&apos;t give your child&apos;s personal details to the other family. The two children
          meet, so they may learn each other&apos;s first names. In online sessions, both families
          join the same Zoom meeting and can see and hear each other.{' '}
          {/* SKILL.md §16.30 is open: what one Dyad family can see of the other. */}
          <Flags kinds={['slp', 'clinic']} />
        </p>
        <SafetyBox lines={['child']} />
      </>
    ),
  },
  {
    key: 'aac',
    slug: 'aac',
    name: 'AAC Intervention',
    shortName: 'AAC Intervention',
    ages: 'All ages, children to older adults',
    fillClass: 'left-[0%] w-[100%]',
    modes: ['online', 'clinic'],
    note: 'Screening first',
    short:
      'AAC means using pictures, boards, signs or devices to communicate, for people who speak very little or not at all.',
    lede: 'AAC (augmentative and alternative communication) means using pictures, signs, writing, apps or devices to communicate, alongside speech or instead of it.',
    first: 'AAC screening',
    cta: 'Request an AAC screening',
    body: (
      <>
        <h2>Who it is for</h2>
        <p>
          Children, teens, adults and older adults who speak very little, are hard to understand,
          or have lost some of their speech. <Flag kind="slp" />
        </p>
        <h2>Screening comes first</h2>
        <ol>
          <li>You send a request.</li>
          <li>An AAC screening, online or face-to-face.</li>
          <li>AAC sessions, planned with you after the screening.</li>
        </ol>
        <p>
          The screening helps us plan the right support. It is not a test anyone has to pass.{' '}
          <Flag kind="slp" />
        </p>
        <h2>What a session involves</h2>
        <p>
          The therapist helps the person and their family choose and practise a way to communicate
          that fits daily life. A family member or carer usually joins, if the person wishes.{' '}
          <Flag kind="slp" />
        </p>
        <SafetyBox lines={['adult911', 'regression', 'meals']} />
        <p>
          <Link href="/learn/what-is-aac">Read: What is AAC?</Link>
        </p>
      </>
    ),
  },
];

export function serviceBySlug(slug: string): Service | undefined {
  return SERVICES.find((s) => s.slug === slug);
}

export function serviceByKey(key: ServiceKey): Service {
  const found = SERVICES.find((s) => s.key === key);
  if (!found) {
    throw new Error(`Unknown service ${key}`);
  }
  return found;
}
