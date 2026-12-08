// Public clinic facts. Source: `00 Project Brief.md` (Clinic facts) and design/launch-1.
// Nothing here is invented: unknown facts (hours, landmark, reply time, DPO) are shown on the
// pages as NEEDS CLINIC APPROVAL placeholders instead (SKILL.md §1.8, §14.3).
// No fee amounts, ever (SKILL.md §14.5, ADR 0013).

export const SITE_URL = 'https://lfhspeechtherapy.com';

export const CLINIC = {
  name: 'Love Faith Hope Speech Therapy e-Clinic',
  shortName: 'Love Faith Hope',
  tagline: 'Training Parents, Empowering Families',
  phoneDisplay: '+63 960 842 3741',
  phoneTel: 'tel:+639608423741',
  phoneE164: '+639608423741',
  /** Public in the Brief; using it on the site is NEEDS CLINIC APPROVAL (design notes). */
  email: 'lovefaithhopespeechtherapy@gmail.com',
  streetAddress: 'STP Building, Marquina St. cor. Dasmariñas St.',
  locality: 'Binondo, Manila',
  address: 'STP Building, Marquina St. cor. Dasmariñas St., Binondo, Manila',
  facebookUrl: 'https://www.facebook.com/lovefaithhopespeechtherapy',
  /**
   * Derived from the Facebook page name in the Brief. NEEDS CLINIC APPROVAL: the clinic
   * confirms its m.me address. Keep in step with apps/api/src/clinic.ts.
   */
  messengerUrl: 'https://m.me/lovefaithhopespeechtherapy',
  /** A plain Google Maps search link for the address: no embed, no tracking script. */
  mapsUrl:
    'https://www.google.com/maps/search/?api=1&query=STP+Building%2C+Marquina+St.+cor.+Dasmari%C3%B1as+St.%2C+Binondo%2C+Manila',
} as const;
