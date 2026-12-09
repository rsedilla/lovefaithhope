import type { Metadata } from 'next';
import { ConfirmEmailFlow } from '@/components/account/ConfirmEmail';

// Private (SKILL.md §9.7): under /sign-up, so never precached and never indexed (scripts/precache.mjs).
export const metadata: Metadata = { title: 'Confirm your email | Love Faith Hope', robots: { index: false, follow: false } };

export default function Page() {
  return <ConfirmEmailFlow />;
}
