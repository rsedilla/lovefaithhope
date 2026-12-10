// Which kind of build this is. Read once at build time (the site is a static export, SKILL.md §2.3), so the
// answer is baked into the HTML and scripts.
//
// - A staging build (the default) shows the approval flags (NEEDS SLP APPROVAL, NEEDS CLINIC APPROVAL, ...), so
//   reviewers see what is not approved (SKILL.md §1.9, §14.1).
// - A production build is made with NEXT_PUBLIC_LFH_SITE=production. It leaves every flag out of the page, and
//   leaves out the items design/emc-style/spec-option-b.md §2 says must not appear in production until approved
//   (for example the therapist card). Sample content (sample parent stories, sample staff data) is never in a
//   production build.
//
// Leaving the flags out does not make anything approved: a flagged line in production is still a release Blocker
// (SKILL.md §14.14) and QA checks for it before each release.

// Where leaving content out of the scripts matters (sample data, flag labels), a file writes the comparison
// out itself: the bundler folds `process.env.NEXT_PUBLIC_LFH_SITE === 'production'` in place, but does not fold
// a constant imported from another module, so the strings would stay in the production scripts.
export const IS_PRODUCTION_BUILD = process.env.NEXT_PUBLIC_LFH_SITE === 'production';

/**
 * Accounts (sign-in, parent portal, staff area). Launch 1 has no logins (SKILL.md §3.1): a production build leaves
 * the Sign in link out and the build deletes the account routes (scripts/gating.mjs), unless
 * NEXT_PUBLIC_LFH_ACCOUNTS=on. Staging has accounts unless NEXT_PUBLIC_LFH_ACCOUNTS=off.
 */
export const ACCOUNTS_ON = process.env.NEXT_PUBLIC_LFH_ACCOUNTS
  ? process.env.NEXT_PUBLIC_LFH_ACCOUNTS === 'on'
  : process.env.NEXT_PUBLIC_LFH_SITE !== 'production';

/** Approval flags are visible in staging builds only. */
export const SHOW_FLAGS = !IS_PRODUCTION_BUILD;
