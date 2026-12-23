import type { Metadata } from 'next';
import { StaffHome } from '@/components/account/StaffHome';

// Private (SKILL.md §9.7): never precached, never indexed. There is no "Today" page (ADR 0056 Decision 1): this old
// address only sends a bookmark on to My calendar.
export const metadata: Metadata = { title: 'My calendar, staff | Love Faith Hope', robots: { index: false, follow: false } };

// Launch 1 has no logins (SKILL.md §3.1). A build without accounts deletes this page (scripts/gating.mjs) and,
// because the bundler folds this comparison in place, also carries none of the screen's code (the same pattern
// as content/sample-stories.ts; src/lib/site.ts ACCOUNTS_ON, written out here so it folds).
const ACCOUNTS = process.env.NEXT_PUBLIC_LFH_ACCOUNTS
  ? process.env.NEXT_PUBLIC_LFH_ACCOUNTS === 'on'
  : process.env.NEXT_PUBLIC_LFH_SITE !== 'production';

export default function Page() {
  return ACCOUNTS ? <StaffHome /> : null;
}
