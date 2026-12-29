import type { components } from '@/api/schema';
import { relationshipLabel } from './children.ts';
import { isPhone, storedPhone } from './families.ts';
import { MONTHS, clockOf, dateOf, time12 } from './schedule.ts';

// Words and small rules for a parent's own details and a contact link's own page (design/account-details-and-links,
// option B; ADR 0055; SKILL.md §3.17, §3.24, §8.25). Pure functions: no API calls, nothing stored (§1.6, §9.9). The API
// and the database decide what is saved and who may do it; these put their answer in the mockup's words.

type S = components['schemas'];
export type AccountDetails = S['AccountDetails'];
export type LinkPage = S['LinkPage'];
export type EndedLink = S['EndedLink'];
export type EndReason = S['EndLinkDto']['reason'];
export type CorrectableRelationship = S['CorrectRelationshipDto']['relationship'];

/** The longest name the API takes (account.dto.ts). */
export const NAME_MAX = 120;

export interface FieldProblem {
  readonly field: 'name' | 'phone' | 'password' | 'email' | 'code' | 'relationship' | 'check' | 'reason';
  readonly text: string;
}

export const summaryTitle = (n: number): string => (n === 1 ? 'Please check 1 thing' : `Please check ${n} things`);

// ---- a parent's own name and phone (mockup b_p_name, b_p_phone) ----

export function nameProblem(text: string): FieldProblem | null {
  const v = text.trim();
  if (v === '') return { field: 'name', text: 'Type your full name.' };
  if ([...v].length > NAME_MAX) return { field: 'name', text: `This is too long. Use ${NAME_MAX} letters or fewer.` };
  return null;
}

const PHONE_LIKE = 'Type a phone number like 0917 000 0000.';

export function phoneProblems(phone: string, password: string): FieldProblem[] {
  const out: FieldProblem[] = [];
  if (!isPhone(storedPhone(phone.trim()))) out.push({ field: 'phone', text: PHONE_LIKE });
  if (password === '') out.push({ field: 'password', text: 'Type your password.' });
  return out;
}

/**
 * How long an emailed code works, for the hint under the code box. The API owns the number (apps/api/src/auth/limits.ts
 * EMAIL_CODE_MINUTES, which the email's own text uses); scripts/account-details.test.mjs fails if the two differ.
 */
export const EMAIL_CODE_MINUTES = 15;

/** An emailed code is 6 digits. Anything else is not sent: it would use up one of the code's tries (SKILL.md §3.6). */
export const isEmailCode = (typed: string): boolean => /^[0-9]{6}$/.test(typed);

export const WRONG_PASSWORD = 'That password isn’t right. Type it again, or reset it.';

/** What the API's answer to a change means for the page. */
export type ChangeAnswer = 'ok' | 'fields' | 'password' | 'locked' | 'own_contact' | 'unsure' | 'refused';

export function changeAnswer(status: number, code: string | undefined): ChangeAnswer {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 429) return 'locked';
  if (code === 'password_wrong') return 'password';
  if (code === 'own_contact') return 'own_contact';
  if (code === 'validation_failed') return 'fields';
  // A server error or a lost connection: it may have been saved. The same key is sent again (§11.5).
  if (status >= 500 || status === 0) return 'unsure';
  return 'refused';
}

// ---- dates ----

/** "20 Dec 2026" from a clinic-time instant. */
export function dayOf(instant: string): string {
  const [y, m, d] = dateOf(instant).split('-');
  const month = MONTHS[Number(m) - 1];
  return month ? `${Number(d)} ${month.slice(0, 3)} ${y}` : dateOf(instant);
}

/** "22 Dec 2026, 4:05 PM". */
export const dayTime = (instant: string): string => `${dayOf(instant)}, ${time12(clockOf(instant))}`;

/** Next to a phone the parent changed themself, and in the identity-check box (Decision 5; SKILL.md §3.17). */
export const changedByParent = (instant: string): string => `Changed by the parent on ${dayOf(instant)}`;

// ---- a link (mockup b_s_link, b_s_end, b_s_ended) ----

export const END_REASONS: readonly { id: EndReason; label: string; hint?: string; needsApproval?: boolean }[] = [
  { id: 'entered_in_error', label: 'Added by mistake', hint: 'Linked to the wrong child, or the wrong person.' },
  { id: 'guardian_request', label: 'The person asked', hint: 'They asked to stop seeing this client.' },
  { id: 'custody_change', label: 'Custody changed', needsApproval: true },
  { id: 'other', label: 'Another reason' },
];

export const endReasonLabel = (r: EndReason): string => END_REASONS.find((x) => x.id === r)?.label ?? 'Another reason';

/** "Father", "The client". */
export const relationshipName = (r: LinkPage['relationship']): string => (r === 'self' ? 'The client' : relationshipLabel(r));

export const firstWord = (full: string): string => full.trim().split(/\s+/)[0] ?? full;

/** "10 Dec 2026 by Liza T." */
export function linkedLine(at: string | null | undefined, by: string | null | undefined): string {
  if (!at) return 'Not recorded';
  return by ? `${dayOf(at)} by ${by}` : dayOf(at);
}

/** The Identity check row. */
export function identityLine(p: Pick<LinkPage, 'hasAccount' | 'identityCheckedAt' | 'identityCheckedBy' | 'relationship' | 'clientFirstName'>): string {
  if (p.relationship === 'self' && !p.hasAccount) return 'Not needed: no account.';
  if (!p.identityCheckedAt) return p.hasAccount ? 'None recorded.' : 'Not needed: no account.';
  return `Ticked${p.identityCheckedBy ? ` by ${p.identityCheckedBy}` : ''}, ${dayOf(p.identityCheckedAt)}`;
}

/** One ended link on the client's page (mockup b_s_ended). */
export function endedLine(l: EndedLink): string {
  const was = `Was: ${relationshipName(l.relationship)}.`;
  const linked = l.linkedAt ? ` Linked ${linkedLine(l.linkedAt, l.linkedBy)}.` : '';
  const ended = ` Ended ${dayTime(l.endedAt)}${l.endedBy ? `, by ${l.endedBy}` : ''}.`;
  return `${was}${linked}${ended} Reason: ${endReasonLabel(l.reason)}.`;
}

/** Decision 8: the line on the end page when this is the client's last contact. */
export const lastLinkLine = (client: string): string => `${client} has no contact now. You can’t book for ${client} until you add one.`;

/** What a refusal of a link fix means for the page. */
export type LinkAnswer = 'ok' | 'check' | 'same' | 'ended' | 'self' | 'gone' | 'unsure' | 'refused';

export function linkAnswer(status: number, code: string | undefined): LinkAnswer {
  if (status >= 200 && status < 300) return 'ok';
  if (code === 'check_required') return 'check';
  if (code === 'nothing_changed') return 'same';
  if (code === 'already_ended' || code === 'link_ended') return 'ended';
  if (code === 'self_link') return 'self';
  if (status === 404 || code === 'not_confirmed') return 'gone';
  if (status >= 500 || status === 0) return 'unsure';
  return 'refused';
}
