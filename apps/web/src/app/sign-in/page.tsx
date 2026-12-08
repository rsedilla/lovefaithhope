import type { Metadata } from 'next';
import { SignInForm } from '@/components/account/SignIn';

// Private (SKILL.md §9.7): never precached, never indexed.
export const metadata: Metadata = { title: 'Sign in | Love Faith Hope', robots: { index: false, follow: false } };

export default function SignInPage() {
  return <SignInForm />;
}
