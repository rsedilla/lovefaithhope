import type { SessionInfo } from '@/lib/auth';
import type { TodayData } from '@/components/staff/TodayView';

// STAGING ONLY. Synthetic data for the staff Today preview (/staff/preview), from the synthetic cast in CLAUDE.md
// (Child A1 to H1, Therapist 1). No real person, no real date of a real session (SKILL.md §1.3, §12.12). A
// production build compiles this to null, and the build deletes the preview page (scripts/postbuild-gating.mjs).

export const SAMPLE_SESSION: SessionInfo | null =
  process.env.NEXT_PUBLIC_LFH_SITE === 'production'
    ? null
    : {
        stage: 'ready',
        area: 'staff',
        displayName: 'Therapist 1',
        email: 'therapist1@example.test',
        role: 'admin',
      };

export const SAMPLE_TODAY: TodayData | null =
  process.env.NEXT_PUBLIC_LFH_SITE === 'production'
    ? null
    : {
        dateLabel: 'Wednesday, 13 January 2027',
        today: { year: 2027, month: 0, day: 13 },
        nowLabel: 'Now, 10:40 AM',
        sessions: [
          {
            id: 's1',
            time: '9:00 AM',
            child: 'Child A1',
            service: 'Speech Therapy',
            mode: 'online',
            past: true,
          },
          {
            id: 's2',
            time: '10:00 AM',
            child: 'Child B1',
            service: 'Parent Coaching',
            mode: 'f2f',
            past: true,
          },
          {
            id: 's3',
            time: '11:00 AM',
            child: 'Child C1',
            service: 'Speech Therapy',
            mode: 'online',
          },
          {
            id: 's4',
            time: '1:00 PM',
            child: 'Child D1',
            service: 'AAC',
            mode: 'f2f',
            status: 'payment',
          },
          {
            id: 's5',
            time: '2:00 PM',
            child: 'Child E1',
            service: 'Speech Therapy',
            mode: 'online',
            status: 'cancelled',
          },
          {
            id: 's6',
            time: '3:00 PM',
            child: 'Child F1',
            service: 'Parent Coaching',
            mode: 'online',
          },
        ],
        next: {
          when: 'today',
          time: '11:00 AM',
          child: 'Child C1',
          service: 'Speech Therapy',
          mode: 'online',
          joinAt: '10:45 AM',
        },
        counts: {
          bookingRequests: 3,
          paymentProofs: 2,
          aac: 1,
          childLinks: 1,
          emailsNotSent: 0,
        },
        sessionDays: [
          '2027-01-05',
          '2027-01-06',
          '2027-01-08',
          '2027-01-12',
          '2027-01-13',
          '2027-01-14',
          '2027-01-15',
          '2027-01-19',
          '2027-01-21',
          '2027-01-26',
          '2027-01-28',
        ],
      };

/** The flag note on the preview page. */
export const SAMPLE_NOTE =
  process.env.NEXT_PUBLIC_LFH_SITE === 'production' ? '' : 'synthetic data (Child A1 to H1, Therapist 1), staging only';
