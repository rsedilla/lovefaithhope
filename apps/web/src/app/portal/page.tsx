import type { Metadata } from 'next';
import { PortalHome } from '@/components/account/Portal';

// Private (SKILL.md §9.7): never precached, never indexed.
export const metadata: Metadata = { title: 'Your account | Love Faith Hope', robots: { index: false, follow: false } };

export default function Page() {
  return <PortalHome />;
}
