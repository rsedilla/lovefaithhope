import { type ConsentText, type PortalAppointmentDetail, type PortalChild, type PortalService, type Refusal, type SessionMode, type Slot, attemptKeys } from '@/lib/parent-booking';

// The answers between S1, S2 and S3, in memory only (design/parent-booking/spec.md §1; SKILL.md §1.6, §9.9):
// no localStorage, sessionStorage or cookie. A reload starts again at S1 with nothing chosen. The page moves
// between S1, S2 and S3 with the app's own router, so this module stays loaded.

export interface Draft {
  child: PortalChild;
  service: PortalService;
  mode: SessionMode;
  slot: Slot;
  consent: ConsentText | null;
  /** The other modes the service allows (for "go back and choose face-to-face"). */
  modes: SessionMode[];
}

export interface Back {
  /** The group S1 puts focus on. */
  focus: 'child' | 'mode' | 'time' | null;
  refusal: Extract<Refusal, 'taken' | 'child' | 'online_closed' | 'not_open'> | null;
  /** The time that was just taken, for "Someone booked [day, time]". */
  taken: Slot | null;
}

let draft: Draft | null = null;
let back: Back | null = null;
let booked: { appointment: PortalAppointmentDetail; childName: string } | null = null;
const keys = attemptKeys(() => crypto.randomUUID());

export const store = {
  draft: (): Draft | null => draft,
  setDraft(d: Draft | null) {
    draft = d;
  },
  back: (): Back | null => back,
  setBack(b: Back | null) {
    back = b;
  },
  booked: () => booked,
  setBooked(b: typeof booked) {
    booked = b;
  },
  keys,
};
