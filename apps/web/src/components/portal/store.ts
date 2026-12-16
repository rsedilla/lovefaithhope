import { type ConsentText, type ConsentTick, type PortalAppointmentDetail, type PortalChild, type PortalService, type Refusal, type SessionMode, type Slot, attemptKeys } from '@/lib/parent-booking';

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
  /** The time that was just taken, for "[Day, time] is no longer free" (PB-03). */
  taken: Slot | null;
  /** The child the refusal was about, and whether the service also allows face-to-face: the parent may change both on S1. */
  childName: string;
  faceToFace: boolean;
}

let draft: Draft | null = null;
let back: Back | null = null;
let booked: { appointment: PortalAppointmentDetail; childName: string } | null = null;
let tick: ConsentTick | null = null;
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
  /**
   * The consent tick on its way from S2 through "Just taken" to the next S2, and nowhere else (spec §4): S2 puts
   * it here only then, the next S2 takes it out, and S1 drops it when opened any other way. Memory only.
   */
  tick: (): ConsentTick | null => tick,
  setTick(t: ConsentTick | null) {
    tick = t;
  },
  booked: () => booked,
  setBooked(b: typeof booked) {
    booked = b;
  },
  keys,
};
