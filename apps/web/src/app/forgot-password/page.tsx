import type { Metadata } from 'next';
import { ForgotPasswordFlow } from '@/components/account/ForgotPassword';

// Private (SKILL.md §9.7): never precached, never indexed.
export const metadata: Metadata = { title: 'Reset your password | Love Faith Hope', robots: { index: false, follow: false } };

export default function Page() {
  return <ForgotPasswordFlow />;
}
