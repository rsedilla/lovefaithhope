import type { components } from '@/api/schema';
import { listWords, possessive } from './booking.ts';
import { clockOf, dateOf, shortDay, shortDayYear, time12 } from './schedule.ts';

// Words and small rules for Clients and Session history (design/clients-history/spec.md; ADR 0053; SKILL.md §5.33).
// Pure functions: no API calls, nothing stored (§1.6, §9.9). The API and the database decide what may be recorded and
// what a correction changes; these only put their answer in the spec's words.

type S = components['schemas'];
export type ClientCard = S['ClientCard'];
export type ClientCards = S['ClientCards'];
export type ClientProfile = S['ClientProfile'];
export type ClientSession = S['ClientSession'];
export type FamilyMember = S['FamilyMember'];
export type FamilyContact = S['FamilyContact'];
export type SessionHistory = S['SessionHistory'];
export type SessionRecord = S['SessionRecord'];
export type LastRecorded = S['LastRecorded'];
type Person = Pick<FamilyMember, 'name' | 'relationship'>;

export const AAC_SCREENING = 'aac_screening';

export const isRecorded = (s: Pick<ClientSession, 'state'>): boolean => s.state === 'attended' || s.state === 'no_show';

export function nameOf(c: { firstName: string; initial: string }): string {
  return c.initial ? `${c.firstName} ${c.initial}.` : c.firstName; // the calendar doesn't know the initial
}

/** "Thu 14 Jan 2027, 3:00 PM" */
export function whenYear(start: string): string {
  return `${shortDayYear(dateOf(start))}, ${time12(clockOf(start))}`;
}

/** "Today, 9:00 AM", "Tue 12 Jan, 4:00 PM"; the year only when it isn't this one. */
export function whenRow(start: string, today: string): string {
  const day = dateOf(start);
  const text = day === today ? 'Today' : day.slice(0, 4) === today.slice(0, 4) ? shortDay(day) : shortDayYear(day);
  return `${text}, ${time12(clockOf(start))}`;
}

/** The small line at the top of a card (spec §2). */
export function cardLine(last: LastRecorded | null | undefined): string {
  if (!last) return 'No sessions yet';
  return last.sessionNumber ? numberText(last.sessionNumber, last.programLength) : `Last: ${last.service}`;
}

/** "Session 12 of 24" */
export function numberText(n: number, length: number | null | undefined): string {
  return length ? `Session ${n} of ${length}` : `Session ${n}`;
}

const PARENTS = ['mother', 'father', 'legal_guardian'];

/** "Parent: Joy A.", "Parents: …", "Family: …", "Contact: the client" (an adult, with or without an account), "No parent linked" (spec §2). */
export function peopleLines(people: readonly Person[]): string[] {
  if (people.length === 0) return ['No parent linked'];
  const parents = people.filter((p) => PARENTS.includes(p.relationship)).map((p) => p.name);
  const family = people.filter((p) => p.relationship !== 'self' && !PARENTS.includes(p.relationship)).map((p) => p.name);
  return [
    ...(people.some((p) => p.relationship === 'self') ? ['Contact: the client'] : []),
    ...(parents.length ? [`${parents.length === 1 ? 'Parent' : 'Parents'}: ${parents.join(', ')}`] : []),
    ...(family.length ? [`Family: ${family.join(', ')}`] : []),
  ];
}

/** CH-45: a whole number, 1 or higher, or empty. `undefined` = not a number we can use. */
export function readNumber(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  return /^\d{1,3}$/.test(t) && Number(t) >= 1 ? Number(t) : undefined;
}

/** CH-72, checked early; the API checks it again. */
export function looksLikeEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(text.trim());
}

/** One line of "What this changes", with the approval it waits for (spec §8). */
export interface Effect {
  readonly text: string;
  readonly flag: 'slp' | 'clinic' | null;
}

const KEPT: Effect = { text: 'No email is sent. The change log keeps your name and the old record.', flag: null };

/** CH-32, CH-65: a therapist can't approve a payment (§5.25). */
export function unpaidLine(office: boolean): string {
  return `Can’t be recorded until ${office ? 'you approve' : 'the clinic office approves'} the payment.`;
}

/** CH-41, CH-81, CH-53, CH-84: only the office chooses what a family can book (§5.33). */
export function chooseLine(child: string, office: boolean): string {
  return `${office ? 'You' : 'The clinic office'} can then choose what ${possessive(child)} family can book.`;
}

/** CH-21, CH-88: before the assessment is recorded. Only the office chooses (§5.33). */
export function beforeAssessmentLine(child: string, office: boolean): string {
  return `After the Initial Assessment is recorded as attended, ${office ? 'choose here' : 'the clinic office can choose'} what ${possessive(child)} family can book.`;
}

/** CH-24, CH-87: AAC card, screening done. A therapist can't book from an AAC request (§5.32). */
export function aacCardLine(office: boolean): string {
  return `AAC Intervention can be booked. ${office ? 'You book' : 'The clinic office books'} the first session.`;
}

/** CH-48, CH-87: after a screening is recorded as attended. */
export function aacDoneLine(services: readonly string[], office: boolean): string {
  const open = `The screening is done. ${listWords([...services]) || 'AAC Intervention'} can now be booked`;
  return office ? `${open}, and you book the first session.` : `${open}. The clinic office books the first session.`;
}

/**
 * CH-50 to CH-55, CH-75 to CH-78, and a therapist's CH-82 to CH-85: what correcting this record would change. Every fact
 * comes from the server's answer (`effects`); this only picks the sentences. What counts as done and what it opens is the
 * SLP's to approve; what happens to a request or a booking is the clinic's (spec §8).
 */
export function correctionEffects(r: SessionRecord, attended: boolean, office: boolean): Effect[] {
  const child = r.firstName;
  const e = r.effects;
  const slp = (text: string): Effect => ({ text, flag: 'slp' });
  const clinic = (text: string): Effect => ({ text, flag: 'clinic' });
  const only: Effect = { text: 'Only this record changes.', flag: null };
  if ((r.state === 'attended') === attended) return [only, KEPT];
  const aac = r.serviceCode === AAC_SCREENING;
  if (!aac && e.services.length === 0) return [only, KEPT];
  const services = listWords(e.services) || 'AAC Intervention';
  const what = aac ? 'screening' : r.service;
  const request = `${possessive(child)} screening request`;
  if (attended) {
    if (!aac) return [slp(`The ${what} counts as done for ${child}. ${chooseLine(child, office)}`), KEPT];
    return [
      slp(`The screening counts as done for ${child}.`),
      ...(e.requestIfAttended ? [clinic(`${request} moves to Done.`)] : []),
      ...(e.newScreeningBooked ? [clinic('A new screening already booked stays: cancel it if it isn’t needed.')] : []),
      slp(`${services} can then be booked.`),
      KEPT,
    ];
  }
  const out: Effect[] = [];
  if (e.stepStays) out.push(slp(`The ${what} still counts as done for ${child}: another one was attended, or the clinic marked it as done.`));
  else out.push(slp(aac ? `The screening no longer counts as done for ${child}.` : `${possessive(child)} ${what} no longer counts as done.`));
  if (e.requestIfMissed) {
    out.push(
      clinic(
        {
          waiting: `${request} goes back to Waiting in AAC screening, so ${office ? 'you' : 'the clinic office'} can book a new time.`,
          booked: `${request} goes back to Booked, with the new screening already booked.`,
          done: `${request} stays in Done, with the other screening that was attended.`,
          ended: `${request} leaves the AAC screening page, because there is a newer request or the parent’s data was erased.`,
        }[e.requestIfMissed],
      ),
    );
  }
  if (!e.stepStays) {
    const unless = `unless ${office ? 'you make' : 'the clinic office makes'} an exception`;
    out.push(slp(`${services} can’t be booked until ${aac ? 'a screening is attended' : `one is attended, ${unless}`}.`));
    if (e.booked.length) {
      out.push(clinic(`Booked sessions stay: ${listWords(e.booked.map((b) => `${whenYear(b.start)} (${b.service})`))}. Cancel them yourself if needed.`));
    }
    // CH-86: the list above holds only the therapist's own sessions (§4.4).
    if (!office) out.push({ text: 'Sessions with other therapists are not listed here.', flag: null });
    for (const b of e.booked.filter((x) => x.state !== 'confirmed')) {
      const why = b.state === 'waiting_for_payment' ? 'is still waiting for payment' : 'isn’t confirmed yet';
      const then = office ? 'book it again with an exception' : 'ask the clinic office to book it again with an exception';
      out.push(slp(`${shortDay(dateOf(b.start))} ${why}. It can’t be confirmed while this is missing. Cancel it, or ${then}.`));
    }
  }
  return [...out, KEPT];
}

export type SaveAnswer = 'recorded' | 'changed' | 'too_early' | 'unpaid' | 'same' | 'number' | 'forbidden' | 'unsure' | 'refused';

/** What a refused save is (CH-45, CH-57, CH-59 to CH-63). Anything that isn't a definite refusal is "not sure". */
export function saveAnswer(status: number, code: string | undefined): SaveAnswer {
  switch (code) {
    case 'already_recorded':
      return 'recorded';
    case 'session_changed':
    case 'not_found':
      return 'changed';
    case 'session_not_started':
      return 'too_early';
    case 'payment_needed':
      return 'unpaid';
    case 'nothing_changed':
      return 'same';
    case 'validation_failed':
      return 'number';
    case 'request_in_progress':
    case 'try_again':
      return 'unsure';
    default:
      if (status === 403) return 'forbidden';
      return status >= 400 && status < 500 && code ? 'refused' : 'unsure';
  }
}

/** The title of the box after a save (CH-46, CH-56). */
export function savedTitle(before: Pick<SessionRecord, 'state'>, after: SessionRecord): string {
  const did = after.state === 'attended' ? 'attended' : 'didn’t attend';
  if (!isRecorded(before)) return `Saved: ${after.firstName} ${did}`;
  if (before.state === after.state) return after.sessionNumber ? `Changed: session ${after.sessionNumber}` : 'Changed: no session number';
  return `Changed: ${after.firstName} ${did}`;
}

/** "Mon 11 Jan 2027, 9:00 AM, session 8 of 24." */
export function recordLine(r: Pick<SessionRecord, 'start' | 'sessionNumber' | 'programLength'>): string {
  const n = r.sessionNumber ? `, ${numberText(r.sessionNumber, r.programLength).toLowerCase()}` : '';
  return `${whenYear(r.start)}${n}.`;
}
