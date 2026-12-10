import data from './stories.json';

// The one list of approved parent stories (stories.json explains what each entry needs). The site is a static
// export (SKILL.md §2.3), so the build reads this file; removing an entry and rebuilding takes the story down.

export interface ParentStory {
  readonly id: string;
  /** The parent's own words, exactly as they approved them. */
  readonly words: string;
  /** First name or initials only. Shown with the word "Parent" and nothing else. */
  readonly name: string;
  readonly approvedOn: string;
  readonly approvedBy: string;
}

export const APPROVED_STORIES: readonly ParentStory[] = data.stories as ParentStory[];

/** Hidden when empty (FR-06): with no approved story, no section, link, menu item or page is built. */
export const HAS_STORIES = APPROVED_STORIES.length > 0;

/** Initials for the circle next to a story: "Ana" -> "A", "M.R." -> "MR". */
export function initialsOf(name: string): string {
  const letters = name
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase());
  return letters.slice(0, 2).join('') || '?';
}
