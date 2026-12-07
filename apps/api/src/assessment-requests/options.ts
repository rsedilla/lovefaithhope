// The fixed choices on the Launch 1 request form (PRD FR-09, SKILL.md §14.15). The labels
// match `design/launch-1/mockup.html` (#/request) and go only into the clinic's email.
// No concern, diagnosis or medical-history field (§14.12, §16.56).

export const WHO = {
  child: 'My child',
  self: 'Myself',
  adult: 'An adult I care for',
} as const;
export type Who = keyof typeof WHO;

export const CHILD_AGES = {
  'under-3': 'Under 3',
  '3-5': '3 to 5',
  '6-12': '6 to 12',
  '13-17': '13 to 17',
} as const;

export const ADULT_AGES = {
  '18-59': '18 to 59',
  '60-plus': '60 or older',
} as const;

export const AGES = { ...CHILD_AGES, ...ADULT_AGES } as const;
export type AgeRange = keyof typeof AGES;

export const SERVICES = {
  unsure: 'Not sure yet, please help me choose',
  coaching: 'Parent Coaching Program',
  playgroup: 'Play Group Classes',
  speech: 'Speech Therapy',
  dyad: 'Socialization Skills & Dyad Speech Therapy',
  aac: 'AAC Intervention (screening first)',
} as const;
export type ServiceKey = keyof typeof SERVICES;

export const MODES = {
  online: 'Online (Zoom)',
  f2f: 'Face-to-face in Binondo',
  either: 'Either is fine',
} as const;
export type Mode = keyof typeof MODES;

/** Age ranges a "who" answer allows. */
export function agesFor(who: Who): readonly AgeRange[] {
  return (who === 'child' ? Object.keys(CHILD_AGES) : Object.keys(ADULT_AGES)) as AgeRange[];
}

/** Services that can't be online (Brief: Play Group is in-person only). */
export const FACE_TO_FACE_ONLY: readonly ServiceKey[] = ['playgroup'];

export const MESSAGE_MAX = 300;
export const NAME_MAX = 100;
export const EMAIL_MAX = 254;

/** Philippine mobile number after removing spaces and dashes: 09XXXXXXXXX, 639…, +639…. */
export const PH_MOBILE = /^(\+?63|0)9\d{9}$/;
