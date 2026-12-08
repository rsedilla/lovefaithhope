import type { Metadata } from 'next';
import { SITE_URL } from './clinic';

// Titles and descriptions from design/launch-1/notes.md ("SEO" table), PRD FR-15.
// Lines the table marks NEEDS SLP/CLINIC APPROVAL are listed in the build report.

interface PageSeo {
  readonly title: string;
  readonly description?: string;
  readonly noindex?: boolean;
}

export const SEO: Readonly<Record<string, PageSeo>> = {
  '/': {
    title: 'Speech Therapy in Binondo, Manila & Online | Love Faith Hope',
    description:
      'Speech therapy and parent coaching for children, and AAC for children and adults, face-to-face in Binondo, Manila or online by Zoom.',
  },
  '/services': {
    title: 'Speech Therapy, Parent Coaching and AAC | Love Faith Hope',
    description:
      'Parent Coaching, Play Group, Speech Therapy, Social Skills and Dyad, and AAC. See ages and online or face-to-face options in Binondo, Manila.',
  },
  '/services/parent-coaching': {
    title: 'Parent Coaching for Ages 0 to 5, Online | Love Faith Hope',
    description:
      "Online or face-to-face coaching for parents of children 0 to 5. Learn everyday ways to support your child's talking at home. Binondo, Manila.",
  },
  '/services/play-group': {
    title: 'Play Group Classes, Ages 3 to 5, Binondo | Love Faith Hope',
    description:
      'Small play group classes for children 3 to 5 at our Binondo, Manila clinic. Face-to-face only. Ask us about the next class.',
  },
  '/services/speech-therapy': {
    title: 'Speech Therapy for Children 3 to 12 | Love Faith Hope',
    description:
      'Speech therapy for children 3 to 12, online by Zoom or face-to-face in Binondo, Manila. Parents learn ways to help at home.',
  },
  '/services/socialization-dyad': {
    title: 'Social Skills & Dyad Therapy, Ages 7 to 15 | Love Faith Hope',
    description:
      'Social skills and dyad speech therapy for ages 7 to 15, online or face-to-face in Binondo, Manila. Two children practise together with a therapist.',
  },
  '/services/aac': {
    title: 'AAC for Children and Adults, Online | Love Faith Hope',
    description:
      'AAC support for children and adults who speak little or have lost speech. Online by Zoom or face-to-face in Binondo, Manila. Screening comes first.',
  },
  '/team': {
    title: 'Meet Our Therapists | Love Faith Hope Speech Therapy',
    description:
      'Meet the team at Love Faith Hope in Binondo, Manila. Speech-Language Pathologist profiles show the PRC license number once checked.',
  },
  '/how-it-works': {
    title: 'How It Works: Request to First Session | Love Faith Hope',
    description:
      'From your request to the first session: we call or email you, agree a time for the Initial Assessment, and you pay by GCash or bank transfer.',
  },
  '/fees': {
    title: 'Fees and FAQ | Love Faith Hope Speech Therapy, Manila',
    description:
      'Fees are emailed after you send a request. Answers about online sessions, the first visit, payment by GCash or bank transfer, and languages.',
  },
  '/contact': {
    title: 'Visit Us in Binondo, Manila | Love Faith Hope Speech Therapy',
    description:
      'Visit Love Faith Hope at STP Building, Marquina St. cor. Dasmariñas St., Binondo, Manila. Call +63 960 842 3741 or message us on Messenger.',
  },
  '/privacy': {
    title: 'Privacy Notice | Love Faith Hope Speech Therapy',
    description:
      'How Love Faith Hope Speech Therapy collects, uses and protects your personal information under the Philippine Data Privacy Act.',
  },
  '/prepare-online': {
    title: 'Preparing for Online Speech Therapy | Love Faith Hope',
    description:
      'Getting ready for an online speech therapy session: device, quiet space, a stable connection, and what to have nearby. Simple steps for families.',
  },
  '/about/vision': {
    title: 'Our Vision and Mission | Love Faith Hope Speech Therapy',
    description:
      'The vision and mission of Love Faith Hope Speech Therapy: training parents and empowering families in Binondo, Manila and online.',
  },
  '/about/story': {
    title: 'Our Story: Why We Focus on Parent Coaching | Love Faith Hope',
    description:
      'Why Love Faith Hope Speech Therapy puts parent coaching at the center of speech therapy, in Binondo, Manila and online.',
  },
  '/learn': {
    title: 'Learning Center: Parent Coaching and AAC | Love Faith Hope',
    description:
      'Short articles for families on parent coaching, AAC and everyday communication, from Love Faith Hope Speech Therapy.',
  },
  '/learn/what-is-aac': {
    title: 'What Is AAC? A Short Guide for Families | Love Faith Hope',
    description:
      'What AAC means, who it can help, and how families can start. A short guide from Love Faith Hope Speech Therapy.',
  },
  '/testimonials': {
    title: 'Family Stories | Love Faith Hope Speech Therapy',
    description:
      'Family stories about Love Faith Hope Speech Therapy, shared only with written permission.',
    // Empty page: kept out of search until real, consented stories exist (design notes, §14.6).
    noindex: true,
  },
  '/careers': {
    title: 'Speech-Language Pathologist Jobs in Manila | Love Faith Hope',
    description:
      'Join Love Faith Hope Speech Therapy in Binondo, Manila. We welcome PRC-registered speech-language pathologists. Send your CV by email.',
  },
  '/request': {
    title: 'Request an Assessment | Love Faith Hope Speech Therapy',
    description:
      'Request an assessment for your child or an adult family member. Tell us who needs help and we will reply by phone or email. No payment needed now.',
  },
  '/offline': { title: "You're Offline | Love Faith Hope", noindex: true },
  '/404': { title: 'Page Not Found | Love Faith Hope Speech Therapy', noindex: true },
};

/** Metadata for a page: unique title and description, canonical URL and Open Graph. */
export function pageMetadata(path: string): Metadata {
  const seo = SEO[path];
  if (!seo) {
    throw new Error(`No SEO entry for ${path}`);
  }
  const url = path === '/' ? SITE_URL : `${SITE_URL}${path}`;
  return {
    title: { absolute: seo.title },
    description: seo.description,
    alternates: seo.noindex ? undefined : { canonical: url },
    robots: seo.noindex ? { index: false, follow: true } : undefined,
    openGraph: seo.noindex
      ? undefined
      : {
          type: 'website',
          url,
          siteName: 'Love Faith Hope Speech Therapy',
          title: seo.title,
          description: seo.description,
          locale: 'en_PH',
          images: [{ url: '/images/og-default.png', width: 1200, height: 630, alt: 'Love Faith Hope Speech Therapy e-Clinic' }],
        },
  };
}
