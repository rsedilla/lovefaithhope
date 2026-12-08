import type { Metadata } from 'next';
import { StaffToday } from '@/components/account/StaffShell';

// Private (SKILL.md §9.7): never precached, never indexed.
export const metadata: Metadata = { title: 'Today, staff | Love Faith Hope', robots: { index: false, follow: false } };

export default function Page() {
  return <StaffToday />;
}
