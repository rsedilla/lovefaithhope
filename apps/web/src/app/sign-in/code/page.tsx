import type { Metadata } from 'next';
import { SecondStepForm } from '@/components/account/SignIn';

export const metadata: Metadata = { title: 'Sign in, step 2 | Love Faith Hope', robots: { index: false, follow: false } };

export default function SecondStepPage() {
  return <SecondStepForm />;
}
