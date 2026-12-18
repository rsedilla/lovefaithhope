'use client';

import { SAMPLE_NOTE, SAMPLE_SESSION, SAMPLE_TODAY } from '@/content/sample-today';
import { TodayView } from '../staff/TodayView';
import { AppShell } from './AppShell';

// STAGING ONLY: the staff Today frame with synthetic data, so the owner can see the full layout before real data
// exists. No sign-in and no API call; nothing real is shown. Absent from a production build.
export function StaffPreview() {
  if (!SAMPLE_SESSION || !SAMPLE_TODAY) return null;
  return (
    <AppShell kind="staff" active="today" session={SAMPLE_SESSION} sample>
      <TodayView data={SAMPLE_TODAY} sampleNote={SAMPLE_NOTE} />
    </AppShell>
  );
}
