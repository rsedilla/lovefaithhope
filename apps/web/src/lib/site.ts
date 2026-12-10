// Which kind of build this is. Read once at build time (the site is a static export, SKILL.md §2.3), so the
// answer is baked into the HTML and scripts.
//
// - A staging build (the default) also holds sample content (sample parent stories, the staff Today preview) and
//   the account pages.
// - A production build is made with NEXT_PUBLIC_LFH_SITE=production. It has no sample content, and no account
//   pages until accounts launch (SKILL.md §3.1).
//
// Approval flags (NEEDS SLP APPROVAL, NEEDS CLINIC APPROVAL, ...) are NOT a difference between the two: they show
// in both until the text is approved (ADR 0029 Decision 3, SKILL.md §2.7, §14.1). A flag still on the site is a
// release Blocker for production (§14.14).

// Where leaving content out of the scripts matters (sample data, account screens), a file writes the comparison
// out itself: the bundler folds `process.env.NEXT_PUBLIC_LFH_SITE === 'production'` in place, but does not fold
// a constant imported from another module, so the code would stay in the production scripts.
export const IS_PRODUCTION_BUILD = process.env.NEXT_PUBLIC_LFH_SITE === 'production';

/**
 * Accounts (sign-in, parent portal, staff area). Launch 1 has no logins (SKILL.md §3.1): a production build leaves
 * the Sign in link out and the build deletes the account routes (scripts/gating.mjs), unless
 * NEXT_PUBLIC_LFH_ACCOUNTS=on. Staging has accounts unless NEXT_PUBLIC_LFH_ACCOUNTS=off.
 */
export const ACCOUNTS_ON = process.env.NEXT_PUBLIC_LFH_ACCOUNTS
  ? process.env.NEXT_PUBLIC_LFH_ACCOUNTS === 'on'
  : process.env.NEXT_PUBLIC_LFH_SITE !== 'production';
