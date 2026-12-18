import type { components } from '@/api/schema';
import { MONTHS, dateOf, manilaToday } from './schedule.ts';

// Rules and words for "My children" (design/my-children/spec.md) and the clinic's child link requests
// (design/staff-dashboard/child-links-spec.md). Pure functions: no API calls, nothing stored (SKILL.md §1.6).
// The API checks every field again and decides every answer; these only say it early and in the specs' words.

type S = components['schemas'];
export type MyChildren = S['PortalChildren'];
export type MyChild = S['PortalChild'];
export type ChildDetails = S['PortalChildDetails'];
export type LinkRequest = S['ChildLinkRequest'];
export type LinkRequestDetail = S['ChildLinkRequestDetail'];
export type ChildRecord = S['ChildRecord'];
export type FoundRecord = S['FoundRecord'];
export type RefuseReason = S['RefuseRequestDto']['reason'];
export type EndReason = S['EarlierLink']['reason'];
export type Relationship = S['AddChildDto']['relationship'];

/** MC-25, in the spec's order. "Myself" is not offered (SKILL.md §16.35, §16.45). */
export const RELATIONSHIPS: readonly { id: Relationship; label: string }[] = [
  { id: 'mother', label: 'Mother' },
  { id: 'father', label: 'Father' },
  { id: 'grandparent', label: 'Grandparent' },
  { id: 'legal_guardian', label: 'Legal guardian' },
  { id: 'other_relative', label: 'Other relative' },
  { id: 'other', label: 'Someone else' },
];

export function relationshipLabel(r: ChildDetails['relationship']): string {
  return RELATIONSHIPS.find((x) => x.id === r)?.label ?? 'Self';
}

/** "grandparent", inside a sentence or a row. */
export function relationshipWord(r: ChildDetails['relationship']): string {
  return relationshipLabel(r).toLowerCase();
}

// ---- dates ----

/** "3 May 2021" from YYYY-MM-DD, or null when it isn't a date. */
export function dayMonthYear(ymd: string | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? '');
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month} ${m[1]}` : null;
}

function daysIn(year: number, month: number): number {
  const t = new Date(0);
  t.setUTCFullYear(year, month, 0);
  return t.getUTCDate();
}

/** Under 18 on `today`: the 18th birthday is still ahead. Someone born on 29 February turns 18 on 1 March. */
export function under18(ymd: string, today: string): boolean {
  return `${Number(ymd.slice(0, 4)) + 18}${ymd.slice(4)}` > today;
}

/** Whole days between two dates (YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

// ---- the form: MC-21 to MC-25, MC-41 to MC-50 ----

export interface ChildForm {
  given: string;
  family: string;
  nickname: string;
  day: string;
  /** '1' to '12', or ''. */
  month: string;
  year: string;
  relationship: Relationship | '';
}

export const EMPTY_FORM: ChildForm = { given: '', family: '', nickname: '', day: '', month: '', year: '', relationship: '' };

export function formFrom(d: ChildDetails): ChildForm {
  const [year, month, day] = d.dateOfBirth.split('-') as [string, string, string];
  return {
    given: d.givenName,
    family: d.familyName,
    nickname: d.nickname ?? '',
    day: String(Number(day)),
    month: String(Number(month)),
    year,
    relationship: d.relationship === 'self' ? '' : d.relationship,
  };
}

export type Box = 'given' | 'family' | 'nickname' | 'day' | 'month' | 'year' | 'relationship';
export type Group = 'given' | 'family' | 'nickname' | 'birth' | 'relationship';

export interface FormError {
  readonly id: string;
  readonly group: Group;
  readonly text: string;
  /** Where a link in the summary goes. */
  readonly focus: Box;
  /** The boxes marked wrong: only the wrong date box, never the whole date. */
  readonly marked: readonly Box[];
}

const MAX_NAME = 80;
const EARLIEST_YEAR = 1900;
const tooLong = (s: string): boolean => [...s].length > MAX_NAME;

const BIRTH = {
  realDate: (date: string): FormError => ({ id: 'MC-47', group: 'birth', text: `${date} isn’t on the calendar. Check the day, month and year.`, focus: 'day', marked: ['day'] }),
  notTooEarly: (): FormError => ({ id: 'MC-46', group: 'birth', text: 'Type the year with 4 numbers, like 2021.', focus: 'year', marked: ['year'] }),
  notAfterToday: (): FormError => ({ id: 'MC-48', group: 'birth', text: 'This date is after today. Check the year.', focus: 'year', marked: ['year'] }),
  under18: (): FormError => ({ id: 'MC-49', group: 'birth', text: 'This form is for children under 18. To add an adult, message us and we’ll help.', focus: 'year', marked: ['year'] }),
} as const;

const nameError = (group: 'given' | 'family' | 'nickname', kind: 'empty' | 'long'): FormError =>
  kind === 'long'
    ? { id: 'MC-43', group, text: 'This is too long. Use 80 letters or fewer.', focus: group, marked: [group] }
    : { id: group === 'given' ? 'MC-41' : 'MC-42', group, text: `Type the child’s ${group} name.`, focus: group, marked: [group] };

const noRelationship = (): FormError => ({ id: 'MC-50', group: 'relationship', text: 'Choose how you are related to the child.', focus: 'relationship', marked: ['relationship'] });

/** The date as typed, for MC-47: "30 February 2024". */
function typedDate(f: ChildForm): string {
  return `${f.day.trim()} ${MONTHS[Number(f.month) - 1] ?? ''} ${f.year.trim()}`;
}

function birthError(f: ChildForm, today: string): FormError | null {
  const boxes = ['day', 'month', 'year'] as const;
  const missing = boxes.filter((b) => f[b].trim() === '');
  if (missing.length === 3) return { id: 'MC-44', group: 'birth', text: 'Enter the child’s birth date.', focus: 'day', marked: boxes };
  if (missing.length > 0) return { id: 'MC-45', group: 'birth', text: `Add the ${missing.join(' and the ')} of the birth date.`, focus: missing[0]!, marked: missing };
  const year = f.year.trim();
  if (!/^\d{4}$/.test(year) || Number(year) < EARLIEST_YEAR) return BIRTH.notTooEarly();
  const day = f.day.trim();
  if (!/^\d{1,2}$/.test(day) || Number(day) < 1 || Number(day) > daysIn(Number(year), Number(f.month))) return BIRTH.realDate(typedDate(f));
  const ymd = birthDate(f);
  if (ymd > today) return BIRTH.notAfterToday();
  return under18(ymd, today) ? null : BIRTH.under18();
}

/** YYYY-MM-DD from a date that passed the checks. */
export function birthDate(f: ChildForm): string {
  return `${f.year.trim()}-${f.month.padStart(2, '0')}-${f.day.trim().padStart(2, '0')}`;
}

/** What is wrong with the form, top to bottom; `today` is the day at the clinic. The edit form has no relationship (MC-30). */
export function checkForm(f: ChildForm, edit: boolean, today = manilaToday()): FormError[] {
  const out: FormError[] = [];
  for (const g of ['given', 'family', 'nickname'] as const) {
    const v = f[g].trim();
    if (v === '' && g !== 'nickname') out.push(nameError(g, 'empty'));
    else if (tooLong(v)) out.push(nameError(g, 'long'));
  }
  const birth = birthError(f, today);
  if (birth) out.push(birth);
  if (!edit && f.relationship === '') out.push(noRelationship());
  return out;
}

/** MC-40. */
export function summaryTitle(n: number): string {
  return n === 1 ? 'Please check 1 thing' : `Please check ${n} things`;
}

const NAME_FIELDS: Readonly<Record<string, 'given' | 'family' | 'nickname' | undefined>> = { givenName: 'given', familyName: 'family', nickname: 'nickname' };

/** The API's own field errors in the same words; an unknown one gives nothing and the screen shows MC-58. */
export function errorsFromApi(errors: readonly { field: string; code: string }[], f: ChildForm): FormError[] {
  const out: FormError[] = [];
  for (const e of errors) {
    const name = NAME_FIELDS[e.field];
    if (name && e.code === 'maxLength') out.push(nameError(name, 'long'));
    else if (name && name !== 'nickname' && e.code === 'minLength') out.push(nameError(name, 'empty'));
    else if (e.field === 'dateOfBirth' && Object.hasOwn(BIRTH, e.code)) out.push(BIRTH[e.code as keyof typeof BIRTH](typedDate(f)));
    else if (e.field === 'relationship') out.push(noRelationship());
    else return [];
  }
  return out;
}

/** The body of an add or an edit. A pasted line break or tab counts as a space. */
export function childBody(f: ChildForm): { givenName: string; familyName: string; nickname: string | null; dateOfBirth: string } {
  const clean = (s: string) => s.replace(/\p{Cc}/gu, ' ').trim();
  return { givenName: clean(f.given), familyName: clean(f.family), nickname: clean(f.nickname) || null, dateOfBirth: birthDate(f) };
}

/** {child}: the nickname, or the given name if there is none. */
export function shownName(c: { givenName: string; nickname: string | null }): string {
  return c.nickname ?? c.givenName;
}

// ---- answers to the parent's writes ----

export type ParentAnswer = 'listed' | 'limit' | 'not_linked' | 'answered' | 'not_found' | 'field' | 'unsure' | 'reused' | 'refused';

/**
 * What a refused add, edit or withdrawal is. "Wasn't sent" only when the API clearly said no (any 4xx with a code);
 * everything else is `unsure` (MC-56, 57, 74). scripts/problem-codes.test.mjs checks every code the API has.
 */
export function parentAnswer(status: number, code: string | undefined): ParentAnswer {
  switch (code) {
    case 'already_on_list':
      return 'listed';
    case 'too_many_requests':
      return 'limit';
    case 'account_not_linked':
      return 'not_linked';
    case 'already_answered':
      return 'answered';
    case 'request_in_progress':
      return 'unsure';
    case 'idempotency_key_reused':
      return 'reused';
    case 'validation_failed':
      return 'field';
    case 'not_found':
      return 'not_found';
    default:
      if (status === 404) return 'not_found';
      return code && status >= 400 && status < 500 ? 'refused' : 'unsure';
  }
}

/**
 * Whether the next press is a new attempt with a new Idempotency-Key (parent-booking spec §4). Not after `unsure`.
 * After `reused` yes: that key can never work again, and the API refuses a second request for the same child.
 */
export function settlesAnswer(a: ParentAnswer | 'ok'): boolean {
  return a !== 'unsure';
}

/** MC-54's {time}: "3:40 PM", with "tomorrow" on the next day. Philippine time, up to the next whole minute. */
export function againAt(at: Date, now = new Date()): string {
  const t = new Date(Math.ceil(at.getTime() / 60_000) * 60_000);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(t);
  const p = (type: string) => parts.find((x) => x.type === type)?.value ?? '';
  return `${p('hour')}:${p('minute')} ${p('dayPeriod').toUpperCase()}${manilaToday(t) > manilaToday(now) ? ' tomorrow' : ''}`;
}

// ---- the clinic's side: screens 21 to 23 ----

/** "Nena" from "Nena Cuento". */
export function firstOf(full: string): string {
  return full.trim().split(/\s+/)[0] ?? '';
}

/** "Nena C." from "Nena Cuento"; one word stays as it is. */
export function shortName(full: string): string {
  const words = full.trim().split(/\s+/);
  const last = words.length > 1 ? [...words[words.length - 1]!][0] : undefined;
  return last ? `${words[0]} ${last.toUpperCase()}.` : (words[0] ?? '');
}

/** "Iko C.": the given name in full, and the family name's first letter. */
export function shortChild(c: Pick<LinkRequest, 'givenName' | 'familyName'>): string {
  const initial = [...c.familyName.trim()][0];
  return initial ? `${c.givenName} ${initial.toUpperCase()}.` : c.givenName;
}

export const fullName = (c: Pick<FoundRecord, 'givenName' | 'familyName'>): string => `${c.givenName} ${c.familyName}`;

/** Exact text, ignoring capitals and extra spaces (child-links-spec §4). */
export function sameText(a: string | null, b: string | null): boolean {
  const key = (s: string | null) => (s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  return key(a) === key(b);
}

/** CL-29, in the spec's order. Only the clinic sees it. */
export const REFUSE_REASONS: readonly { id: RefuseReason; label: string }[] = [
  { id: 'entered_in_error', label: 'Entered by mistake' },
  { id: 'guardian_request', label: 'The family asked us to' },
  { id: 'other', label: 'Other' },
];

export function endReasonText(r: EndReason): string {
  return r === 'custody_change' ? 'Custody change' : (REFUSE_REASONS.find((x) => x.id === r)?.label ?? 'Other');
}

const ANSWER_SOON_DAYS = 75;

/** CL-14: the day to answer by, from day 75; null before. */
export function answerSoon(r: Pick<LinkRequest, 'sentAt' | 'answerBy'>, today = manilaToday()): string | null {
  return r.answerBy && daysBetween(dateOf(r.sentAt), today) >= ANSWER_SOON_DAYS ? dateOf(r.answerBy) : null;
}

/** CL-48. "Someone else" has an ending of its own. */
export function checkText(parentName: string, child: string, relationship: LinkRequest['relationship']): string {
  const parent = firstOf(parentName);
  return relationship === 'other'
    ? `I checked who ${parentName} is, and that ${parent} may act for ${child}.`
    : `I checked who ${parentName} is, and that ${parent} is ${child}’s ${relationshipWord(relationship)}.`;
}

export type OfficeAnswer = 'changed' | 'withdrawn' | 'answered' | 'match' | 'check' | 'linked_already' | 'no_record' | 'forbidden' | 'unsure' | 'reused' | 'refused';

/** What a refused answer or a request that didn't open is (CL-61 to CL-69). */
export function officeAnswer(status: number, code: string | undefined): OfficeAnswer {
  switch (code) {
    case 'request_changed':
      return 'changed';
    case 'request_withdrawn':
      return 'withdrawn';
    case 'request_answered':
      return 'answered';
    case 'match_found':
      return 'match';
    case 'check_required':
      return 'check';
    case 'already_linked':
      return 'linked_already';
    case 'record_not_found':
      return 'no_record';
    case 'forbidden':
      return 'forbidden';
    case 'request_in_progress':
      return 'unsure';
    case 'idempotency_key_reused':
      return 'reused';
    default:
      return code && status >= 400 && status < 500 ? 'refused' : 'unsure';
  }
}
