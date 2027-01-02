import Link from 'next/link';
import type { ReactNode } from 'react';
import { Flag } from '@/components/Flag';
import type { IconName } from '@/components/Icon';
import { SafetyBox } from '@/components/SafetyBox';

// The public services from one data file (design notes: "Build the service pages from one
// data file"). One patient per session, so no group formats (SKILL.md §5.30, ADR 0019).
// Ages and modes: `00 Project Brief.md` (Services offered), which SKILL.md §14.13 ties to clinical/booking-rules.md. Every "who it is for" and "what a
// session involves" text is NEEDS SLP APPROVAL. Session length is shown flagged.
// This file is the ONE place the site writes a service's ages (design/emc-style/spec-option-b.md F6): the home
// cards, service pages, footer and request form all read `ages` from here. Change an age here only, after the SLP
// approves it (NEEDS SLP APPROVAL, §14.13).

export type ServiceKey = 'coaching' | 'speech' | 'aac';
export type ModeTag = 'online' | 'clinic' | 'clinic-only';

export interface Service {
  readonly key: ServiceKey;
  readonly slug: string;
  readonly name: string;
  /** Short name used in "About …" links and menus. */
  readonly shortName: string;
  readonly ages: string;
  /** Icon on the home card (decorative). */
  readonly icon: IconName;
  /**
   * Age bar position on a 0–15+adult scale, as Tailwind classes (left %, width %). Written out in
   * full so Tailwind finds them, and kept out of style attributes for the CSP.
   */
  readonly fillClass: string;
  readonly modes: readonly ModeTag[];
  readonly note?: string;
  /** Card text and page introduction: NEEDS SLP APPROVAL. Wherever one is shown, a flag goes with it (§14.1). */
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
    icon: 'heart',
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
            language you are most comfortable with. <Flag kind="slp" />
          </li>
        </ul>
        <SafetyBox lines={['child', 'meals']} />
      </>
    ),
  },
  {
    key: 'speech',
    slug: 'speech-therapy',
    name: 'Speech Therapy',
    shortName: 'Speech Therapy',
    ages: 'Ages 3 to 12',
    icon: 'chat',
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
        <p>
          <Flag kind="slp" />
        </p>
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
    key: 'aac',
    slug: 'aac',
    name: 'AAC Intervention',
    shortName: 'AAC Intervention',
    ages: 'All ages, children to older adults',
    icon: 'board',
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
          <Flag kind="slp" />
        </p>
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

/** "Online or face-to-face" from the service's modes (the same data as the mode tags). */
export function modesText(service: Service): string {
  if (service.modes.includes('clinic-only')) return 'Face-to-face in Binondo only';
  const online = service.modes.includes('online');
  const clinic = service.modes.includes('clinic');
  if (online && clinic) return 'Online or face-to-face';
  return online ? 'Online only' : 'Face-to-face';
}

/** The ages + modes line on a card (spec §3.1): "Ages 0 to 5. Online or face-to-face." */
export function agesModesLine(service: Service): string {
  const first = service.note ? ` ${service.note === 'Screening first' ? 'Starts with a screening.' : `${service.note}.`}` : '';
  return `${service.ages}.${first} ${modesText(service)}.`;
}

/** The request form's label for a service, built from the same ages (never typed twice). */
export function requestLabel(service: Service): string {
  const note = service.note ? `, ${service.note.toLowerCase()}` : '';
  return `${service.name}${note} (${service.ages.toLowerCase()})`;
}
