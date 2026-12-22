import { Icon, type IconName } from './Icon';

// Status chips (design/emc-style/spec-option-b.md §2): always an icon plus a word, never colour alone
// (SKILL.md §1.7, §13.5–13.6). Two neutral tokens only: "attention" (peach) for something that needs an action,
// "info" (mist) for everything else. No red or green.

export type ChipKind = 'payment' | 'clinic' | 'linked' | 'online' | 'f2f' | 'cancelled' | 'confirmed' | 'waitlisted' | 'attended' | 'noshow' | 'refused' | 'you' | 'match' | 'same' | 'different' | 'open' | 'notopen' | 'screened' | 'outsideage' | 'ended' | 'linkended';

const CHIPS: Record<ChipKind, { icon: IconName; label: string; tone: 'a' | 'i' }> = {
  payment: { icon: 'wallet', label: 'Waiting for payment', tone: 'a' },
  clinic: { icon: 'clock', label: 'Waiting for clinic', tone: 'i' },
  linked: { icon: 'check', label: 'Linked', tone: 'i' },
  online: { icon: 'video', label: 'Online', tone: 'i' },
  f2f: { icon: 'pin', label: 'Face-to-face', tone: 'i' },
  cancelled: { icon: 'x', label: 'Cancelled', tone: 'i' },
  confirmed: { icon: 'check', label: 'Confirmed', tone: 'i' },
  waitlisted: { icon: 'clock', label: 'On the waitlist', tone: 'i' },
  attended: { icon: 'check', label: 'Attended', tone: 'i' },
  noshow: { icon: 'x', label: 'Didn’t attend', tone: 'i' },
  // My children and the clinic's child link requests (MC-12; CL-04, CL-20, CL-40, CL-43).
  refused: { icon: 'info', label: 'Not approved', tone: 'i' },
  you: { icon: 'clock', label: 'Waiting for you', tone: 'i' },
  match: { icon: 'alert', label: 'Possible match', tone: 'a' },
  same: { icon: 'check', label: 'Same', tone: 'i' },
  different: { icon: 'info', label: 'Different', tone: 'i' },
  // What a family can book, and the AAC card (CH-20, CH-24).
  open: { icon: 'check', label: 'Open to book', tone: 'i' },
  notopen: { icon: 'info', label: 'Not open', tone: 'i' },
  screened: { icon: 'check', label: 'Screening done', tone: 'i' },
  // A booked session a corrected birth date no longer allows (AF-82).
  outsideage: { icon: 'alert', label: 'Age no longer fits', tone: 'a' },
  // A contact link that ended, and a session still booked with that contact (ADR 0055; mockup b_s_ended).
  ended: { icon: 'link', label: 'Ended', tone: 'i' },
  linkended: { icon: 'link', label: 'Contact’s link ended', tone: 'a' },
};

export function StatusChip({ kind }: { kind: ChipKind }) {
  const c = CHIPS[kind];
  return (
    <span className={`chip-status chip-${c.tone}`}>
      <Icon name={c.icon} />
      {c.label}
    </span>
  );
}
