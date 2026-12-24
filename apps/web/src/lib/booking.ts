import type { components } from '@/api/schema';

// Words and small decisions of the staff booking screens (Book for a family, Move, Cancel). Pure functions: no
// browser APIs, no fetch, so they are unit-tested (scripts/booking.test.mjs). No booking rule value lives here
// (SKILL.md §5.11): which services, times and statuses apply comes from the API.

type S = components['schemas'];
export type FamilyChoice = S['FamilyChoice'];
export type ClientChoice = S['ClientChoice'];
export type StaffServices = S['StaffServices'];
export type StaffService = S['StaffService'];
export type Slot = S['Slot'];
export type StaffAppointment = S['StaffAppointment'];
export type StaffSeat = S['StaffSeat'];
export type SessionMode = StaffAppointment['mode'];
export type ExceptionReason = 'existing_arrangement' | 'clinical_exception' | 'clinic_decision';
export type ExceptionRule = StaffAppointment['exceptions'][number];
export type CancelReason = 'parent_request' | 'therapist_unavailable' | 'other';

export const EXCEPTION_REASONS: readonly { id: ExceptionReason; label: string; note?: string }[] = [
  { id: 'existing_arrangement', label: 'Existing arrangement', note: 'Agreed before this booking, e.g. a client from before the website' },
  { id: 'clinical_exception', label: 'Clinical exception', note: 'Your decision as the therapist' },
  { id: 'clinic_decision', label: 'Clinic decision' },
];

export const CANCEL_REASONS: readonly { id: CancelReason; label: string }[] = [
  { id: 'parent_request', label: 'The family asked' },
  { id: 'therapist_unavailable', label: 'I’m not available' },
  { id: 'other', label: 'Other' },
];

/** What the API calls a rule that an exception can set aside, in the clinic's words. */
export const RULE_WORDS: Record<ExceptionRule, string> = {
  age: 'the age range of this service',
  prerequisite: 'an earlier step comes first',
  eligibility: 'the clinic has not opened this service for this client yet',
};

/** "4 y 1 m", "11 m", "adult"; empty when the age is not known. */
export function ageText(months: number | null | undefined): string {
  if (months === null || months === undefined || months < 0) return '';
  if (months >= 216) return 'adult';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m} m`;
  return m === 0 ? `${y} y` : `${y} y ${m} m`;
}

/** "Pia’s", "Carlos’s". */
export function possessive(name: string): string {
  return `${name}’s`;
}

/** The first word of a full name, for "We email Ana". */
export function firstWord(name: string | null | undefined): string {
  const w = (name ?? '').trim().split(/\s+/)[0];
  return w ? w : 'the family';
}

export function modeWord(mode: SessionMode): string {
  return mode === 'online' ? 'online' : 'face-to-face';
}

/**
 * Who a move or a cancellation reaches, seat by seat (add-family spec §10.3, first row that fits): `unknown`, the API
 * doesn't say, because a therapist no longer sees the contact; `ended`, the contact's link to that seat's client has
 * ended, with or without an address, once for each contact and client, never merged by first name; `unreached`, linked
 * with no email on file; `reached`, linked with an address. The last two are first names, each once.
 */
export function reachOf(seats: readonly EmailSeat[]): Reach {
  const known = seats.filter((s) => s.guardianHasEmail !== null && s.guardianLinkEnded !== null);
  const names = (has: boolean) => [
    ...new Set(known.filter((s) => !s.guardianLinkEnded && s.guardianHasEmail === has).map((s) => firstWord(s.guardianName))),
  ];
  const ended = new Map(
    known
      .filter((s) => s.guardianLinkEnded)
      .map((s) => [`${s.guardianId} ${s.clientId}`, { contact: firstWord(s.guardianName), child: s.firstName ?? 'the client' }]),
  );
  return {
    reached: names(true),
    ended: [...ended].map(([key, who]) => ({ key, ...who })),
    unreached: names(false),
    unknown: known.length < seats.length,
  };
}

/** The same for the seats that aren't cancelled: Move form, Moved and Cancel form. */
export function byEmail(seats: readonly EmailSeat[]): Reach {
  return reachOf(seats.filter((s) => s.state !== 'cancelled'));
}

type EmailSeat = Pick<StaffSeat, 'state' | 'clientId' | 'firstName' | 'guardianId' | 'guardianName' | 'guardianHasEmail' | 'guardianLinkEnded'>;
export interface Reach {
  readonly reached: string[];
  readonly ended: { readonly key: string; readonly contact: string; readonly child: string }[];
  readonly unreached: string[];
  readonly unknown: boolean;
}

/**
 * The seats a cancellation cancelled, as its answer describes them: every seat of the answer but those already
 * cancelled when the page opened. Their facts come from the answer, because a link can end in between (spec §10.3).
 */
export function cancelledNow<T extends Pick<StaffSeat, 'seatId' | 'state'>>(before: readonly T[], after: readonly T[]): T[] {
  const gone = new Set(before.filter((s) => s.state === 'cancelled').map((s) => s.seatId));
  return after.filter((s) => !gone.has(s.seatId));
}

/** AF-134: why nobody is emailed. It names no one to tell: the clinic decides. */
export function endedLine({ contact, child }: { contact: string; child: string }): string {
  return `${possessive(contact)} link to ${child} has ended, so ${contact} gets no email about ${possessive(child)} session, and nobody is emailed instead. Decide who needs to know, then tell them yourself.`;
}

/** "Ana gets an email", "Ana and Ben get an email". */
export function getEmail(names: readonly string[]): string {
  return `${listWords(names)} ${names.length === 1 ? 'gets' : 'get'} an email`;
}

/** The modes a service is offered in, online first. */
export function modesOf(s: Pick<StaffService, 'online' | 'faceToFace'>): SessionMode[] {
  const out: SessionMode[] = [];
  if (s.online) out.push('online');
  if (s.faceToFace) out.push('face_to_face');
  return out;
}

/** The seat's status in words; always shown as text, never as a colour alone (SKILL.md §13.6). */
export function seatStatusText(state: StaffSeat['state']): string {
  switch (state) {
    case 'confirmed':
      return 'confirmed';
    case 'waiting_for_payment':
      return 'waiting for payment';
    case 'waiting_for_clinic':
      return 'waiting for the clinic';
    case 'cancelled':
      return 'cancelled';
    default:
      return String(state).replaceAll('_', ' ');
  }
}

/** "K7P2 9XQM 4D": an invite code in groups of four, easier to read out on the phone. */
export function groupCode(code: string): string {
  return code.replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ');
}

/** "K 7 P 2 …": the same code letter by letter, for a screen reader. */
export function spellCode(code: string): string {
  return code.replace(/\s+/g, '').split('').join(' ');
}

/** The unmet rules a `409 rule_not_met` names (errors[].code on the field `exception`). */
export function unmetRules(errors: readonly { field?: string; code?: string }[] | undefined): ExceptionRule[] {
  const out: ExceptionRule[] = [];
  for (const e of errors ?? []) {
    if (e.field === 'exception' && (e.code === 'age' || e.code === 'prerequisite' || e.code === 'eligibility') && !out.includes(e.code)) {
      out.push(e.code);
    }
  }
  return out;
}

/** "a, b and c" */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * What to show for a refused booking, move or cancel. `taken` and `child` ask for another time; `signed_out`
 * is handled by the caller; everything else is a line of text. The API's own sentence is used where it has one.
 */
export function refusalText(code: string | undefined, detail: string | undefined, verb: 'booked' | 'moved' | 'cancelled'): string {
  switch (code) {
    case 'slot_taken':
      return 'Just taken, please choose another time.';
    case 'child_already_booked':
      return 'This client already has a session at that time. Choose another time.';
    case 'appointment_closed':
      return 'This session is over or cancelled, so it can’t be changed.';
    case 'session_recorded':
      return 'This session is already recorded, so it can’t be moved or cancelled. If the record is wrong, change the record.';
    case 'not_found':
      return 'We couldn’t find that. It may have been changed a moment ago.';
    case 'try_again':
    case 'request_in_progress':
      return 'That didn’t go through. Please try again.';
    default:
      return detail && code && code !== 'validation_failed' && code !== 'internal_error'
        ? detail
        : `The session wasn’t ${verb}. Check your signal or Wi-Fi, then try again. Nothing was changed.`;
  }
}

/** One Idempotency-Key per request body: a retry of the same body after a network error reuses its key (§11.5). */
export function keyKeeper(newKey: () => string): { keyFor: (body: string) => string; settle: () => void } {
  let last: { body: string; key: string } | null = null;
  return {
    keyFor(body) {
      if (!last || last.body !== body) last = { body, key: newKey() };
      return last.key;
    },
    settle() {
      last = null;
    },
  };
}
