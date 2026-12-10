import type { Metadata } from 'next';
import { StaffPreview } from '@/components/account/StaffPreview';

// Staging only (synthetic data). Never precached, never indexed; deleted from a production build.
export const metadata: Metadata = { title: 'Today preview, staff | Love Faith Hope', robots: { index: false, follow: false } };

export default function Page() {
  return <StaffPreview />;
}
