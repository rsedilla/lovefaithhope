import type { Metadata } from 'next';
import { StaffSoon } from '@/components/account/StaffSoon';

// Private (SKILL.md §9.7): never precached, never indexed.
export const metadata: Metadata = { title: 'Coming soon, staff | Love Faith Hope', robots: { index: false, follow: false } };

export default function Page() {
  return <StaffSoon />;
}
