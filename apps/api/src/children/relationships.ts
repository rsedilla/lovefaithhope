// What a parent is to a child (DM 1.4), on its own so the AAC request shapes can use it without importing
// children.dto.ts, which imports theirs (no import cycle).
export const RELATIONSHIPS = ['mother', 'father', 'grandparent', 'legal_guardian', 'other_relative', 'other'] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];
