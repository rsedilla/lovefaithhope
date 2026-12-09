import type { Metadata } from 'next';
import { SignUpFlow } from '@/components/account/SignUp';

// Private (SKILL.md §9.7): never precached, never indexed.
export const metadata: Metadata = { title: 'Create a parent account | Love Faith Hope', robots: { index: false, follow: false } };

export default function Page() {
  return <SignUpFlow />;
}
