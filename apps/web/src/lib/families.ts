import type { components } from '@/api/schema';
import { possessive } from './booking.ts';
import { type Relationship, firstOf, relationshipWord, sameText, under18 } from './children.ts';
import { looksLikeEmail } from './clients.ts';
import { MONTHS, daysInMonth, manilaToday } from './schedule.ts';

// Rules and words for "Add a family" and the corrections on a client's page (design/add-family/spec.md; ADR 0054;
// SKILL.md §5.34). Pure functions: no API calls, nothing stored (§1.6, §9.9). The API and the database check every
// field again and decide what is saved; these say it early, in the spec's words (AF-xx).

type S = components['schemas'];
export type FamilyMatches = S['FamilyMatches'];
export type MatchedClient = S['MatchedClient'];
export type MatchedContact = S['MatchedContact'];
export type MatchedRequest = S['MatchedRequest'];
export type AddFamilyBody = S['AddFamilyDto'];
export type FamilyRelationship = AddFamilyBody['relationship'];

// ---- phone (spec §2) ----

/** As the API stores it: marks go, a Philippine number gets +63 (families.dto.ts `storedPhone`). */
export function storedPhone(text: string): string {
  const v = text.replace(/[\s().-]/g, '');
  return /^0[1-9]/.test(v) ? `+63${v.slice(1)}` : /^63\d{8,10}$/.test(v) ? `+${v}` : v;
}

/** The API's own check (`isPhone`), on the stored form. */
export function isPhone(stored: string): boolean {
  return stored.startsWith('+63') ? /^\+63(9\d{9}|[2-8]\d{7,9})$/.test(stored) : /^\+[1-9]\d{7,14}$/.test(stored);
}

/** The everyday form: "0917 000 0000", "02 8123 4567", "032 123 4567"; a number from abroad stays as stored. */
export function everydayPhone(stored: string): string {
  const parts =
    /^\+63(9\d{2})(\d{3})(\d{4})$/.exec(stored) ?? /^\+63(2)(\d{3,4})(\d{4})$/.exec(stored) ?? /^\+63([3-8]\d)(\d{3})(\d{4})$/.exec(stored);
  return parts ? `0${parts.slice(1).join(' ')}` : stored;
}

// ---- email typing mistakes (AF-17): a short list kept here; no address goes anywhere ----

const DOMAINS: Readonly<Record<string, readonly string[]>> = {
  'gmail.com': ['gmial.com', 'gmal.com', 'gmai.com', 'gamil.com', 'gnail.com', 'gmaill.com', 'gmali.com', 'gmail.con', 'gmail.co', 'gmail.cm', 'gmail.om'],
  'yahoo.com': ['yaho.com', 'yahooo.com', 'yhoo.com', 'yahoo.con', 'yahoo.cm'],
  'hotmail.com': ['hotmial.com', 'hotmal.com', 'hotmai.com', 'hotmail.con'],
  'outlook.com': ['outlok.com', 'outloook.com', 'outlook.con'],
  'icloud.com': ['iclod.com', 'icloud.con'],
};

export const cleanEmail = (text: string): string => text.trim().toLowerCase();

/** The domain she probably meant, or null. It suggests; it never blocks. */
export function likelyDomain(email: string): string | null {
  const domain = cleanEmail(email).split('@')[1] ?? '';
  return Object.entries(DOMAINS).find(([, wrong]) => wrong.includes(domain))?.[0] ?? null;
}

export function withDomain(email: string, domain: string): string {
  return `${cleanEmail(email).split('@')[0]}@${domain}`;
}

// ---- the form ----

export interface FamilyForm {
  relationship: Relationship | 'self' | '';
  contact: string;
  email: string;
  noEmail: boolean;
  phone: string;
  given: string;
  family: string;
  day: string;
  /** '1' to '12', or ''. */
  month: string;
  year: string;
}

export const EMPTY_FAMILY: FamilyForm = {
  relationship: '',
  contact: '',
  email: '',
  noEmail: false,
  phone: '',
  given: '',
  family: '',
  day: '',
  month: '',
  year: '',
};

/** What is asked: a whole family, another child of a contact, or another contact of a client. */
export type Asking = 'family' | 'child' | 'contact';

export type Group = 'relationship' | 'contact' | 'email' | 'phone' | 'given' | 'family' | 'birth' | 'check';
export type DatePart = 'day' | 'month' | 'year';

export interface FamilyError {
  readonly id: string;
  readonly group: Group;
  readonly text: string;
  /** Which date box a line of the summary goes to. */
  readonly part?: DatePart;
  /** The date boxes marked wrong. */
  readonly marked?: readonly DatePart[];
}

export const anyTyped = (f: FamilyForm): boolean =>
  f.noEmail || [f.relationship, f.contact, f.email, f.phone, f.given, f.family, f.day, f.month, f.year].some((v) => v.trim() !== '');

const MAX = { contact: 160, given: 80, family: 80 } as const;
const EMPTY_NAME = {
  contact: 'Enter the contact’s full name.',
  given: 'Enter the client’s first name.',
  family: 'Enter the client’s family name.',
} as const;

export function nameError(group: 'contact' | 'given' | 'family', text: string): FamilyError | null {
  const v = text.trim();
  if (v === '') return { id: 'AF-42', group, text: EMPTY_NAME[group] };
  return [...v].length > MAX[group] ? { id: 'AF-42', group, text: `This is too long. Use ${MAX[group]} letters or fewer.` } : null;
}

const badEmail: FamilyError = { id: 'AF-43', group: 'email', text: 'Check the email. It should look like name@example.com.' };

/** AF-18: one person has no email, or the family has none. */
export const noEmailLabel = (a: Asking): string => `This ${a === 'contact' ? 'person' : 'family'} has no email`;

const noEmailTyped = (a: Asking): FamilyError => ({ id: 'AF-43', group: 'email', text: `Enter an email, or tick “${noEmailLabel(a)}”.` });

export function emailError(f: FamilyForm, a: Asking): FamilyError | null {
  if (f.noEmail) return null;
  if (f.email.trim() === '') return noEmailTyped(a);
  return looksLikeEmail(f.email) && f.email.trim().length <= 254 ? null : badEmail;
}

const badPhone: FamilyError = { id: 'AF-44', group: 'phone', text: 'Type a full number, like 0917 000 0000, or start with + for another country.' };

/** `missing`: the words when the box is empty but needed; null when it may stay empty. */
export function phoneError(phone: string, missing: string | null): FamilyError | null {
  if (phone.trim() === '') return missing === null ? null : { id: 'AF-44', group: 'phone', text: missing };
  return isPhone(storedPhone(phone)) ? null : badPhone;
}
const REACH = 'Enter a phone number, so you can reach this family.';

// ---- birth date (AF-26, AF-27, AF-45, AF-46) ----

export type Dated = Pick<FamilyForm, DatePart>;
const PARTS: readonly DatePart[] = ['day', 'month', 'year'];
const FIRST_YEAR = 1900;

const badYear: FamilyError = { id: 'AF-46', group: 'birth', text: 'Type the year with 4 numbers, like 2021.', part: 'year', marked: ['year'] };
const future: FamilyError = { id: 'AF-46', group: 'birth', text: 'This date is after today. Check the year.', part: 'year', marked: ['year'] };
const notReal = (f: Dated): FamilyError => ({
  id: 'AF-46',
  group: 'birth',
  text: `${f.day.trim()} ${MONTHS[Number(f.month) - 1] ?? ''} ${f.year.trim()} isn’t on the calendar. Check the day, month and year.`,
  part: 'day',
  marked: ['day'],
});

/** YYYY-MM-DD from a date that passed the checks. */
export function birthYmd(f: Dated): string {
  return `${f.year.trim()}-${f.month.padStart(2, '0')}-${f.day.trim().padStart(2, '0')}`;
}

export function birthError(f: Dated, today = manilaToday()): FamilyError | null {
  const empty = PARTS.filter((p) => f[p].trim() === '');
  if (empty.length === PARTS.length) return { id: 'AF-45', group: 'birth', text: 'Enter the client’s birth date.', part: 'day', marked: PARTS };
  if (empty.length > 0) return { id: 'AF-45', group: 'birth', text: `Add the ${empty.join(' and the ')} of the birth date.`, part: empty[0]!, marked: empty };
  const year = f.year.trim();
  if (!/^\d{4}$/.test(year) || Number(year) < FIRST_YEAR) return badYear;
  const day = f.day.trim();
  const last = daysInMonth(`${year}-${f.month.padStart(2, '0')}-01`);
  if (!/^\d{1,2}$/.test(day) || Number(day) < 1 || Number(day) > last) return notReal(f);
  return birthYmd(f) > today ? future : null;
}

/** The three boxes for a date on file. */
export function datedFrom(ymd: string | null | undefined): Dated {
  const [year = '', month = '', day = ''] = (ymd ?? '').split('-');
  return { year, month: month && String(Number(month)), day: day && String(Number(day)) };
}

const TWO_YEARS = 24;

/** AF-27, or '' until the date is whole and right. Whole months under 2 years. */
export function ageLine(f: Dated, today = manilaToday()): string {
  if (birthError(f, today)) return '';
  const [y, m, d] = birthYmd(f).split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  const months = (ty - y) * 12 + tm - m - (td < d ? 1 : 0);
  const [n, unit] = months < TWO_YEARS ? [months, 'month'] : [Math.floor(months / 12), 'year'];
  return `${n} ${unit}${n === 1 ? '' : 's'} old today. Does that sound right?`;
}

// ---- every check, top to bottom ----

const tooYoung: FamilyError = { id: 'AF-47', group: 'relationship', text: 'This client is under 18. Choose a parent or guardian as the contact.' };

/** The contact on record has another name than the client: two people (SKILL.md §5.34). The pages don't offer it. */
const otherName: FamilyError = { id: 'AF-128', group: 'relationship', text: 'The contact on record has a different name from the client. Save again to compare them.' };

/** AF-53: the check on a parent with an account is not ticked. */
export const NOT_TICKED: FamilyError = { id: 'AF-53', group: 'check', text: 'Tick the box once you have checked. If you haven’t, don’t add the child yet.' };

export function checkFamily(f: FamilyForm, a: Asking, today = manilaToday()): FamilyError[] {
  const birth = a === 'contact' ? null : birthError(f, today);
  const out: (FamilyError | null)[] = [];
  if (f.relationship === '') out.push({ id: 'AF-41', group: 'relationship', text: 'Choose who the contact is.' });
  else if (f.relationship === 'self' && !birth && under18(birthYmd(f), today)) out.push(tooYoung);
  if (a !== 'child') {
    if (f.relationship !== 'self') out.push(nameError('contact', f.contact));
    out.push(emailError(f, a), phoneError(f.phone, f.noEmail ? REACH : null));
  }
  if (a !== 'contact') out.push(nameError('given', f.given), nameError('family', f.family), birth);
  return out.filter((e) => e !== null);
}

/** One box, when she leaves it. Nothing is said about a box she has not typed in. */
export function checkGroup(f: FamilyForm, a: Asking, group: Group, today = manilaToday()): FamilyError | null {
  if (group === 'contact' || group === 'given' || group === 'family') return f[group].trim() === '' ? null : nameError(group, f[group]);
  if (group === 'email') return f.email.trim() === '' ? null : emailError(f, a);
  if (group === 'phone') return phoneError(f.phone, null);
  if (group === 'birth') return PARTS.some((p) => f[p].trim() === '') ? null : birthError(f, today);
  return null;
}

/**
 * What a box shows after she leaves it. An empty box says nothing new, but the error Save put there stays while it is
 * still true: pressing Save also leaves the box she was in. `onSave`: what Save says about this box now.
 */
export function afterLeaving(check: FamilyError | null, before: FamilyError | null | undefined, onSave: FamilyError | null | undefined): FamilyError | null {
  return check ?? (before && onSave?.text === before.text ? before : null);
}

const API_NAMES: Readonly<Record<string, 'contact' | 'given' | 'family' | undefined>> = {
  contactName: 'contact',
  name: 'contact',
  givenName: 'given',
  familyName: 'family',
};

/** One field error of the API in the same words, or null for one this page has no words for. */
function fromApi(field: string, code: string, f: FamilyForm, a: Asking): FamilyError | null {
  const name = API_NAMES[field];
  if (name) return code === 'maxLength' ? nameError(name, 'x'.repeat(MAX[name] + 1)) : code === 'minLength' || code === 'required' ? nameError(name, '') : null;
  if (field === 'email') return code !== 'emailOrPhone' ? badEmail : f.noEmail ? phoneError('', REACH) : noEmailTyped(a);
  if (field === 'phone') return badPhone;
  if (field === 'relationship') return code === 'adultOnly' ? tooYoung : code === 'notSamePerson' ? otherName : null;
  if (field !== 'dateOfBirth') return null;
  return code === 'realDate' ? notReal(f) : code === 'notTooEarly' ? badYear : code === 'notAfterToday' ? future : null;
}

/** The API's field errors. One unknown error gives none at all, and the page says "It wasn’t saved" (AF-58). */
export function familyErrorsFromApi(errors: readonly { field: string; code: string }[], f: FamilyForm, a: Asking): FamilyError[] {
  const out = errors.map((e) => fromApi(e.field, e.code, f, a));
  return out.every((e) => e !== null) ? out : [];
}

// ---- what is sent ----

/** People already on record: the page's own, or the ones she chose on a match screen. */
export interface OnRecord {
  readonly guardianId?: string;
  readonly clientId?: string;
}

/** A pasted line break or tab counts as a space. */
export const cleanText = (s: string): string => s.replace(/\p{Cc}/gu, ' ').trim();

/** One request: each person is on record or new, never both. The email isn't sent while "no email" is ticked. */
export function familyBody(f: FamilyForm, on: OnRecord, checked: boolean, differentFrom: readonly string[]): AddFamilyBody {
  const phone = storedPhone(f.phone);
  const contact = {
    ...(f.relationship === 'self' ? {} : { contactName: cleanText(f.contact) }),
    ...(f.noEmail ? {} : { email: cleanEmail(f.email) }),
    ...(phone ? { phone } : {}),
  };
  return {
    relationship: f.relationship as FamilyRelationship,
    ...(on.guardianId ? { guardianId: on.guardianId } : contact),
    ...(on.clientId ? { clientId: on.clientId } : { givenName: cleanText(f.given), familyName: cleanText(f.family), dateOfBirth: birthYmd(f) }),
    ...(checked ? { identityChecked: true } : {}),
    ...(differentFrom.length > 0 ? { differentFrom: [...differentFrom] } : {}),
  };
}

export const typedChild = (f: FamilyForm): string => `${cleanText(f.given)} ${cleanText(f.family)}`;
/** The new contact's full name; an adult who is their own contact has the client's name. */
export const typedContact = (f: FamilyForm): string => (f.relationship === 'self' ? typedChild(f) : cleanText(f.contact));

// ---- matches (spec §3) ----

export type ChildMatch = { kind: 'client'; id: string; m: MatchedClient } | { kind: 'request'; id: string; m: MatchedRequest };
export type NextMatch = { on: 'child'; items: readonly ChildMatch[] } | { on: 'contact'; items: readonly MatchedContact[] };

/** A match she said is someone else, with what it was found by: changing that forgets the answer (spec §3.3). */
export interface Different {
  readonly id: string;
  readonly foundBy: string;
}

export function foundBy(f: FamilyForm, on: NextMatch['on']): string {
  return on === 'child'
    ? JSON.stringify([typedChild(f).toLowerCase(), f.day.trim(), f.month, f.year.trim()])
    : JSON.stringify([f.noEmail ? '' : cleanEmail(f.email), storedPhone(f.phone)]);
}

/** The answers that still count for what is typed now. */
export function stillDifferent(all: readonly Different[], f: FamilyForm): string[] {
  const keys = [foundBy(f, 'child'), foundBy(f, 'contact')];
  return [...new Set(all.filter((d) => keys.includes(d.foundBy)).map((d) => d.id))];
}

/** What she must answer next: the child first (a client or a waiting request), then the contact (spec §3). */
export function nextMatch(m: FamilyMatches, different: readonly string[]): NextMatch | null {
  const open = (x: { id: string }) => !different.includes(x.id);
  const child: ChildMatch[] = [
    ...m.clients.filter(open).map((c): ChildMatch => ({ kind: 'client', id: c.id, m: c })),
    ...m.requests.filter(open).map((r): ChildMatch => ({ kind: 'request', id: r.id, m: r })),
  ];
  if (child.length > 0) return { on: 'child', items: child };
  const contacts = m.contacts.filter(open);
  return contacts.length > 0 ? { on: 'contact', items: contacts } : null;
}

/**
 * The contact she typed is already linked to the client on record: no question (spec §3.2). Only when the name is the
 * same too: two parents often share a phone, and the second one must not be taken for the first.
 */
export function sameContact(contacts: readonly MatchedContact[], f: FamilyForm): MatchedContact | null {
  return contacts.find((c) => c.alreadyLinked && sameText(c.name, typedContact(f))) ?? null;
}

/** "Joy Abad, mother". An adult who is their own contact: "Ben Ramos, the client". */
export function personLine(name: string, r: FamilyRelationship): string {
  return `${name}, ${r === 'self' ? 'the client' : relationshipWord(r)}`;
}

/** An adult is their own contact only on a record with the client's name; the database refuses any other (§5.34). */
export const canBeOwnContact = (f: FamilyForm, c: Pick<MatchedContact, 'name'>): boolean => f.relationship !== 'self' || sameText(c.name, typedChild(f));

/** AF-127: who a contact on record will be to the client, said before she adds them. */
export function savedAsText(contact: string, child: string, r: FamilyRelationship | ''): string {
  const start = `${firstOf(contact)} will be saved as`;
  if (r === 'self') return `${start} the client’s own contact.`;
  if (r === 'other' || r === '') return `${start} someone else who may act for ${child}.`;
  return `${start} ${possessive(child)} ${relationshipWord(r)}.`;
}

/** AF-51, AF-52 and AF-113: what she confirms by ticking. `child` is empty until a name is typed. */
export function familyCheckText(contact: string, child: string, r: FamilyRelationship | ''): string {
  const first = firstOf(contact);
  const start = `I checked who ${contact} is`;
  if (r === 'self') return `${start}, and that ${first} is the client.`;
  if (r === 'other' || r === '') return `${start}, and that ${first} may act for ${child || 'this child'}.`;
  return `${start}, and that ${first} is ${child ? possessive(child) : 'this child’s'} ${relationshipWord(r)}.`;
}

/** The button on a contact on record; AF-130 for an adult who is their own contact. */
export function addToText(contact: string, hasAccount: boolean, child: string, r: FamilyRelationship | ''): string {
  const whose = possessive(firstOf(contact));
  if (r === 'self') return `Save with ${whose} ${hasAccount ? 'account' : 'contact record'}`;
  return `Add ${child} to ${whose} ${hasAccount ? 'account' : 'family'}`;
}

/** AF-53; AF-133 for an adult who is their own contact. */
export const notTickedText = (r: FamilyRelationship | ''): string =>
  r === 'self' ? 'Tick the box once you have checked. If you haven’t, don’t save this yet.' : NOT_TICKED.text;

/** AF-38, AF-39: what a second contact with the same email or phone means. */
export function differentContactText(c: Pick<MatchedContact, 'name' | 'hasAccount' | 'sameEmail'>): string {
  if (!c.sameEmail) return 'Two people can share one phone number.';
  return c.hasAccount
    ? `This email already belongs to ${possessive(firstOf(c.name))} account. The new contact can’t use it to sign up later.`
    : 'Two people can share one email. Booking emails for both will go to it.';
}

// ---- the API's answers ----

export type FamilyAnswer =
  | 'check'
  | 'needs_request'
  | 'linked'
  | 'changed'
  | 'same'
  | 'account'
  | 'own_contact'
  | 'field'
  | 'not_found'
  | 'forbidden'
  | 'unsure'
  | 'refused';

/**
 * What a refused save is. "It wasn’t saved" only when the API clearly said no (any 4xx with a code); everything else is
 * `unsure` (AF-56). scripts/problem-codes.test.mjs checks every code the API has.
 */
export function familyAnswer(status: number, code: string | undefined): FamilyAnswer {
  switch (code) {
    case 'check_required':
      return 'check';
    case 'request_needed':
      return 'needs_request';
    case 'already_linked':
      return 'linked';
    case 'details_changed':
      return 'changed';
    case 'nothing_changed':
      return 'same';
    case 'has_account':
      return 'account';
    case 'own_contact':
      return 'own_contact'; // a client's own contact: the name changes only with the client's (ADR 0055 Decision 13)
    case 'validation_failed':
      return 'field';
    case 'not_found':
      return 'not_found';
    case 'forbidden':
      return 'forbidden';
    case 'request_in_progress':
      return 'unsure';
    default:
      return code && status >= 400 && status < 500 ? 'refused' : 'unsure';
  }
}

// ---- where she lands (spec §1 "Ways out"). IDs and a word only, never a name ----

const JUST = ['saved', 'own', 'joined', 'used', 'email'] as const;
/** What the next page shows once: a "saved" box, or the email dialog. Taken out of the address as soon as it is read. */
export type Just = (typeof JUST)[number];
export const justOf = (text: string | null | undefined): Just | null => JUST.find((j) => j === text) ?? null;

export function landing(to: 'book' | 'client', clientId: string, guardianId: string | null, just: Just): string {
  const q = new URLSearchParams(to === 'book' ? { client: clientId } : { id: clientId });
  if (guardianId) q.set('guardian', guardianId);
  q.set('just', just);
  return `${to === 'book' ? '/staff/book' : '/staff/clients/client'}?${q.toString()}`;
}

// ---- an invite code needs an email on record (design/invite-needs-email/spec.md; ADR 0071) ----

/** IE-01, in both "no email on file" boxes. */
export const emailFirst = (parent: string): string => `To make an invite code for ${parent}, add an email first. The code works only with that email.`;

/** IE-08: the server found no email after all (409 `invite_needs_email`). */
export const noEmailNoCode = (parent: string): string => `No code was made, because ${parent} has no email on file. Add an email, then try again.`;

// ---- corrections (spec §6) ----

/** AF-81, the second sentence; '' when every booked session still fits. */
export function outsideAgeText(n: number, child: string): string {
  if (n === 0) return '';
  return n === 1
    ? `1 booked session no longer fits ${possessive(child)} age. It stays booked until you move or cancel it.`
    : `${n} booked sessions no longer fit ${possessive(child)} age. They stay booked until you move or cancel them.`;
}

/** AF-83, for a session not confirmed yet; null for the others. */
export function stillWaitingText(state: S['SessionOutsideAge']['state']): string | null {
  const what = state === 'waiting_for_payment' ? 'payment' : state === 'waiting_for_clinic' ? 'your answer' : null;
  return what && `It’s still waiting for ${what}. It can’t be confirmed while the age doesn’t fit, unless you book it again with an exception.`;
}
