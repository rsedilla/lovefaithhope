import type { ParentStory } from './stories';

// STAGING-ONLY SAMPLE LAYOUT (design/emc-style/notes.md "Parent stories"). Bracketed placeholders, never real
// words and never read as a quote. They show only on a staging build, only when the address asks for them
// (/?stories=sample), always under the SAMPLE LAYOUT flag. A production build compiles this list to nothing
// (the comparison below is folded at build time), so sample stories never ship (PRD FR-06).
export const SAMPLE_STORIES: readonly ParentStory[] =
  process.env.NEXT_PUBLIC_LFH_SITE === 'production'
    ? []
    : [
        {
          id: 'sample-1',
          words: '[Parent’s own words, with written consent. Shown as they wrote them; shortened only with their OK.]',
          name: '[First name or initials]',
          approvedOn: '',
          approvedBy: '',
        },
        {
          id: 'sample-2',
          words: '[Parent’s own words, with written consent. No child’s name, age, diagnosis or photo.]',
          name: '[First name or initials]',
          approvedOn: '',
          approvedBy: '',
        },
        {
          id: 'sample-3',
          words: '[Parent’s own words, with written consent. They can ask us to take it down at any time.]',
          name: '[First name or initials]',
          approvedOn: '',
          approvedBy: '',
        },
      ];
