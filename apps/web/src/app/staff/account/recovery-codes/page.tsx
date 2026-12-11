import type { Metadata } from 'next';
import { NewRecoveryCodes } from '@/components/account/SignInSettings';

// Private (SKILL.md §9.7): never precached, never indexed. The codes live in page memory only (§3.7).
export const metadata: Metadata = { title: 'Make new recovery codes | Love Faith Hope', robots: { index: false, follow: false } };

// Launch 1 has no logins (SKILL.md §3.1). A build without accounts deletes this page (scripts/gating.mjs) and,
// because the bundler folds this comparison in place, also carries none of the screen's code (the same pattern
// as app/staff/page.tsx; src/lib/site.ts ACCOUNTS_ON, written out here so it folds).
const ACCOUNTS = process.env.NEXT_PUBLIC_LFH_ACCOUNTS
  ? process.env.NEXT_PUBLIC_LFH_ACCOUNTS === 'on'
  : process.env.NEXT_PUBLIC_LFH_SITE !== 'production';

export default function Page() {
  return ACCOUNTS ? <NewRecoveryCodes /> : null;
}
