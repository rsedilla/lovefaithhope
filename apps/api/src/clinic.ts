// Public clinic facts used in emails. Source: `00 Project Brief.md` (Clinic facts).
// These are already public (Facebook page). No fee amounts here: fees come only from the
// server-side FEE_LIST_JSON setting (SKILL.md §14.5, ADR 0013).
export const CLINIC = {
  name: 'Love Faith Hope Speech Therapy e-Clinic',
  shortName: 'Love Faith Hope',
  phoneDisplay: '+63 960 842 3741',
  phoneTel: '+639608423741',
  address: 'STP Building, Marquina St. cor. Dasmariñas St., Binondo, Manila',
} as const;

/**
 * Facebook Messenger link, derived from the clinic's public Facebook page name in the Brief.
 * NEEDS CLINIC APPROVAL: the clinic confirms its m.me address (design/launch-1/notes.md).
 * Keep in step with apps/web/src/content/clinic.ts.
 */
export const MESSENGER_URL = 'https://m.me/lovefaithhopespeechtherapy';
