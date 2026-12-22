import type { components } from '@/api/schema';
import { type PayState, payState } from './parent-booking.ts';

// Rules and words for AAC screening requests (design/aac-requests/spec.md; ADR 0052). Pure functions: no API calls,
// nothing stored (SKILL.md §1.6, §9.9). The API checks every field again and decides every answer; these only say it
// early and in the spec's words.

type S = components['schemas'];
export type AacForm = S['AacForm'];
export type AacFormChild = S['AacFormChild'];
export type AacBody = S['AacRequestDto'];
export type PortalAac = S['PortalAac'];
export type PortalAacScreening = S['PortalAacScreening'];
export type PortalAacRequest = S['PortalAacRequest'];
export type StaffAacRow = S['StaffAacRow'];
export type StaffAacRequest = S['StaffAacRequest'];
export type StaffAacList = S['StaffAacList'];
export type CloseReason = S['AacCloseDto']['reason'];
export type AacChip = StaffAacRow['chip'];
export type Method = AacBody['communicationMethods'][number];
export type Language = AacBody['homeLanguages'][number];
export type Preferred = AacBody['preferredMode'];

/** AR-17, in the spec's order. */
export const METHODS: readonly { id: Method; label: string }[] = [
  { id: 'speech', label: 'Speaking' },
  { id: 'sounds', label: 'Sounds' },
  { id: 'gestures', label: 'Gestures or signs' },
  { id: 'pointing', label: 'Pointing' },
  { id: 'pictures', label: 'Pictures' },
  { id: 'device_or_app', label: 'A device or app' },
  { id: 'writing', label: 'Writing' },
  { id: 'other', label: 'Another way' },
];

/** AR-21 (clinic question 74). */
export const LANGUAGES: readonly { id: Language; label: string }[] = [
  { id: 'fil', label: 'Filipino (Tagalog)' },
  { id: 'en', label: 'English' },
  { id: 'nan', label: 'Hokkien' },
  { id: 'ceb', label: 'Bisaya' },
  { id: 'bik', label: 'Bikol' },
  { id: 'other', label: 'Another language' },
];

/** AR-20. */
export const PREFERRED: readonly { id: Preferred; label: string; small?: string }[] = [
  { id: 'online', label: 'Online' },
  { id: 'face_to_face', label: 'Face-to-face', small: 'At the clinic in Binondo' },
  { id: 'either', label: 'Either is fine' },
];

/** AR-126 (ADR 0023). */
export const CLOSE_REASONS: readonly { id: CloseReason; label: string }[] = [
  { id: 'family_asked', label: 'The family asked us to close it' },
  { id: 'not_reached', label: 'We couldn’t reach the family' },
  { id: 'duplicate', label: 'Sent twice, the other request is kept' },
  { id: 'other', label: 'Other' },
];

export const TOOL_MAX = 100;
export const NOTE_MAX = 500;

export function closeReasonLabel(r: CloseReason | null | undefined): string {
  return CLOSE_REASONS.find((x) => x.id === r)?.label ?? '';
}

/** "Sounds, gestures or signs, pointing": the labels in the spec's order, the first with a capital. */
export function listOf<T extends string>(ids: readonly string[], table: readonly { id: T; label: string }[]): string {
  const words = table.filter((x) => ids.includes(x.id)).map((x, i) => (i === 0 ? x.label : x.label.charAt(0).toLowerCase() + x.label.slice(1)));
  if (ids.includes('und')) words.push(words.length ? 'not known' : 'Not known');
  return words.join(', ');
}

/** "Filipino (Tagalog), Hokkien": language names keep their capitals. */
export function languagesOf(ids: readonly string[]): string {
  const words = LANGUAGES.filter((x) => ids.includes(x.id)).map((x) => x.label);
  if (ids.includes('und')) words.push('Not known');
  return words.join(', ');
}

export function preferredLabel(p: Preferred): string {
  return p === 'either' ? 'Either is fine' : p === 'online' ? 'Online' : 'Face-to-face';
}

// ---- the form ----

export interface Form {
  readonly who: string; // a clientId, 'adult' (AR-14) or '' (chooser only)
  readonly methods: readonly Method[];
  readonly tool: 'yes' | 'no' | '';
  readonly toolName: string;
  readonly mode: Preferred | '';
  readonly languages: readonly Language[];
  readonly note: string;
}

export const EMPTY_FORM: Form = { who: '', methods: [], tool: '', toolName: '', mode: '', languages: [], note: '' };

export type FieldId = 'who' | 'methods' | 'tool' | 'toolName' | 'mode' | 'languages' | 'note';

export interface FieldError {
  readonly id: FieldId;
  readonly text: string;
}

/** AR-31 to AR-36, top to bottom. Checked on Send only. Spaces at both ends don't count. */
export function checkForm(f: Form, child: string, chooser: boolean): FieldError[] {
  const out: FieldError[] = [];
  if (chooser && f.who === '') out.push({ id: 'who', text: 'Choose who the screening is for.' });
  if (f.methods.length === 0) out.push({ id: 'methods', text: `Tick at least one way ${child} communicates.` });
  if (f.tool === '') out.push({ id: 'tool', text: 'Choose yes or no.' });
  else if (f.tool === 'yes' && f.toolName.trim().length > TOOL_MAX) out.push({ id: 'toolName', text: `This is too long. Use ${TOOL_MAX} letters or fewer.` });
  if (f.mode === '') out.push({ id: 'mode', text: 'Choose online, face-to-face or either.' });
  if (f.languages.length === 0) out.push({ id: 'languages', text: 'Tick at least one language.' });
  if (f.note.trim().length > NOTE_MAX) out.push({ id: 'note', text: `This is too long. Use ${NOTE_MAX} letters or fewer.` });
  return out;
}

/** AR-30. */
export function summaryTitle(n: number): string {
  return n === 1 ? 'Please check 1 thing' : `Please check ${n} things`;
}

/** The body the API takes. "Which one" is sent only with "Yes" (spec §3.2); empty text is none. */
export function bodyOf(f: Form, clientId: string): AacBody {
  const name = f.tool === 'yes' ? f.toolName.trim() : '';
  const note = f.note.trim();
  return {
    clientId,
    communicationMethods: METHODS.filter((m) => f.methods.includes(m.id)).map((m) => m.id),
    usesAacTool: f.tool === 'yes',
    aacToolName: name === '' ? null : name,
    preferredMode: f.mode as Preferred,
    homeLanguages: LANGUAGES.filter((l) => f.languages.includes(l.id)).map((l) => l.id),
    note: note === '' ? null : note,
  };
}

/** An API field error as a form field, so it shows by its question (AR-36). */
export function fieldOfApi(field: string | undefined): FieldId | null {
  const map: Record<string, FieldId> = {
    clientId: 'who',
    communicationMethods: 'methods',
    usesAacTool: 'tool',
    aacToolName: 'toolName',
    preferredMode: 'mode',
    homeLanguages: 'languages',
    note: 'note',
  };
  return (field && map[field]) || null;
}

// ---- answers ----

/** What a parent's Send or Withdraw came back with (AR-41 to AR-46, AR-72 to AR-76). */
/** `reused`: a key that can never work again; shown as `unsure`, but the next press gets a new key (parent-booking §4). */
export type ParentAnswer = 'already' | 'answered' | 'not_found' | 'field' | 'refused' | 'unsure' | 'reused';

export function parentAnswer(status: number, code: string | undefined): ParentAnswer {
  switch (code) {
    case 'already_requested':
      return 'already';
    case 'request_not_possible':
      return 'not_found'; // AR-46: the child can't get a request now = AR-83
    case 'already_answered':
      return 'answered';
    case 'validation_failed':
      return 'field';
    case 'not_found':
      return 'not_found';
    case 'request_in_progress':
      return 'unsure';
    case 'idempotency_key_reused':
      return 'reused';
    default:
      if (status === 404) return 'not_found';
      return code && status >= 400 && status < 500 ? 'refused' : 'unsure';
  }
}

/** What the clinic's Book, Close or Contacted came back with (AR-147 to AR-153, AR-162 to AR-164). */
export type OfficeAnswer =
  | 'withdrawn'
  | 'withdrawn_link_ended'
  | 'answered'
  | 'slot_taken'
  | 'child_busy'
  | 'consent'
  | 'online_closed'
  | 'not_linked'
  | 'not_found'
  | 'refused'
  | 'unsure'
  | 'reused';

export function officeAnswer(status: number, code: string | undefined): OfficeAnswer {
  switch (code) {
    case 'request_withdrawn':
      return 'withdrawn';
    case 'request_withdrawn_link_ended':
      return 'withdrawn_link_ended'; // withdrawn when the parent's link to the child ended (ADR 0055 Decision 14)
    case 'request_answered':
      return 'answered';
    case 'slot_taken':
      return 'slot_taken';
    case 'child_already_booked':
      return 'child_busy';
    case 'consent_required':
      return 'consent';
    case 'online_closed':
      return 'online_closed';
    case 'child_not_linked':
      return 'not_linked';
    case 'not_found':
      return 'not_found';
    case 'request_in_progress':
      return 'unsure';
    case 'idempotency_key_reused':
      return 'reused';
    default:
      if (status === 404) return 'not_found';
      return code && status >= 400 && status < 500 ? 'refused' : 'unsure';
  }
}

/** Whether the answer is the "couldn't tell" one on screen (AR-43, AR-74, AR-152, AR-164). */
export function looksUnsure(a: ParentAnswer | OfficeAnswer): boolean {
  return a === 'unsure' || a === 'reused';
}

// ---- the card (spec §4) ----

export type TrackStep = { label: string; state: 'done' | 'now' | 'later' };

/** AR-51: 1 Sent · 2 The clinic reads it and contacts you · 3 Screening booked. */
export function trackOf(state: 'waiting' | 'booked', sent: string): TrackStep[] {
  return [
    { label: `Sent ${sent}`, state: 'done' },
    { label: 'The clinic reads it and contacts you', state: state === 'waiting' ? 'now' : 'done' },
    { label: 'Screening booked', state: state === 'booked' ? 'now' : 'later' },
  ];
}

/** AR-53 or AR-54: the screening is the child's next session, so the date shows once (in the Next session box). */
export function screeningIsNext(aac: Pick<PortalAac, 'screening'>, nextId: string | null | undefined): boolean {
  return !!aac.screening && aac.screening.appointmentId === nextId;
}

/**
 * AR-55 to AR-55e: the payment state of the booked screening, by the same rule as the appointment page (payState()).
 * The card knows of a refusal only whether the amount didn't match, so any other one reads as "not accepted".
 */
export function aacPayState(s: Pick<PortalAacScreening, 'state' | 'payment'>): PayState {
  const p = s.payment;
  if (!p) return 'none';
  const refused = p.latest?.from === 'portal' && p.latest.status === 'rejected';
  return payState({ own: true, state: s.state, payment: { ...p, rejectReason: refused ? (p.amountMismatch ? 'amount_mismatch' : 'unclear') : null } });
}

// ---- the clinic ----

/**
 * The link between this parent and this child, for a waiting request (spec 9.1, cases A, B and C): `gone` = the
 * parent no longer sees the child, `waiting` = the link waits for the clinic, `linked` = it can be booked.
 */
export function linkCase(r: Pick<StaffAacRow, 'childLinked' | 'parentSees'>): 'linked' | 'waiting' | 'gone' {
  if (!r.parentSees) return 'gone';
  return r.childLinked ? 'linked' : 'waiting';
}

/** "Ana H." from "Ana Halimbawa" ({parent} on clinic screens, spec header). */
export function shortParent(full: string): string {
  const parts = full.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts[parts.length - 1]!.charAt(0)}.`;
}

export function chipLabel(c: AacChip): string {
  switch (c) {
    case 'new':
      return 'New';
    case 'contacted':
      return 'Contacted';
    case 'again':
      return 'Didn’t go ahead, book again';
    case 'booked':
      return 'Booked';
    case 'waiting_for_payment':
      return 'Waiting for payment';
    case 'done':
      return 'Done';
    default:
      return 'Closed';
  }
}

/** "child, age 6" or "teen, age 14" (AR-104), or only the group with no birth date on file. The group is the one on the
 * day the request was sent, the age is today's, so someone who turned 18 since reads "teen, age 18". */
export function ageWords(r: Pick<StaffAacRow, 'ageGroup' | 'ageYears'>): string {
  return r.ageYears === null ? r.ageGroup : `${r.ageGroup}, age ${r.ageYears}`;
}

/** Which mode the booking page preselects (AR-141): only when the family chose one. */
export function preselectedMode(p: Preferred, online: boolean, faceToFace: boolean): 'online' | 'face_to_face' | null {
  if (p === 'online' && online) return 'online';
  if (p === 'face_to_face' && faceToFace) return 'face_to_face';
  return null;
}
