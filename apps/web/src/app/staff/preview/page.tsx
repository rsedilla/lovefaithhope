import type { Metadata } from 'next';
import { StaffPreview } from '@/components/account/StaffPreview';

// Staging only (synthetic data). Never precached, never indexed; deleted from a production build.
export const metadata: Metadata = { title: 'Today preview, staff | Love Faith Hope', robots: { index: false, follow: false } };

// Launch 1 has no logins (SKILL.md §3.1). A build without accounts deletes this page (scripts/gating.mjs) and,
// because the bundler folds this comparison in place, also carries none of the screen's code (the same pattern
// as content/sample-today.ts; src/lib/site.ts ACCOUNTS_ON, written out here so it folds).
const ACCOUNTS = process.env.NEXT_PUBLIC_LFH_ACCOUNTS
  ? process.env.NEXT_PUBLIC_LFH_ACCOUNTS === 'on'
  : process.env.NEXT_PUBLIC_LFH_SITE !== 'production';

export default function Page() {
  return ACCOUNTS && process.env.NEXT_PUBLIC_LFH_SITE !== 'production' ? <StaffPreview /> : null;
}
