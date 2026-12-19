import type { Metadata } from 'next';
import { StaffHistoryPage } from '@/components/staff/SessionHistory';

// Private (SKILL.md §9.7): never precached, never indexed. A static shell that fetches /api/v1 after sign-in; any
// ID travels in the query string only (§2.3, §2.4). The tab title names nobody (design/clients-history/spec.md).
export const metadata: Metadata = { title: 'Session history, staff | Love Faith Hope', robots: { index: false, follow: false } };

// Launch 1 has no logins (SKILL.md §3.1). A build without accounts deletes this page (scripts/gating.mjs) and,
// because the bundler folds this comparison in place, also carries none of the screen's code (the same pattern
// as app/portal/page.tsx; src/lib/site.ts ACCOUNTS_ON, written out here so it folds).
const ACCOUNTS = process.env.NEXT_PUBLIC_LFH_ACCOUNTS
  ? process.env.NEXT_PUBLIC_LFH_ACCOUNTS === 'on'
  : process.env.NEXT_PUBLIC_LFH_SITE !== 'production';

export default function Page() {
  return ACCOUNTS ? <StaffHistoryPage /> : null;
}
