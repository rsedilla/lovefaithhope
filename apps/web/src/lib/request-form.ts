// The rules of the public request form that need no screen: which answers are still missing, when an error goes away,
// and what each answer to a send means (PRD FR-09, FR-10; design/emc-style/spec-option-b.md §3.2; SKILL.md §8.16–8.18,
// §15.9). No imports: scripts/request-form.test.mjs loads this file directly with Node's type stripping.

export type FieldKey = 'who' | 'age' | 'service' | 'mode' | 'name' | 'phone' | 'email' | 'consent' | 'message';
export type Step = 1 | 2 | 3;

export interface Answers {
  who: '' | 'child' | 'self' | 'adult';
  age: string;
  service: string;
  mode: '' | 'online' | 'f2f' | 'either';
  name: string;
  phone: string;
  email: string;
  message: string;
  consent: boolean;
  website: string;
}

export const MESSAGE_MAX = 300;
const PH_MOBILE = /^(\+?63|0)9\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The step each field is on. */
export const STEP_OF: Readonly<Record<FieldKey, Step>> = {
  who: 1,
  age: 1,
  service: 1,
  mode: 1,
  name: 2,
  phone: 2,
  email: 2,
  message: 2,
  consent: 3,
};

/** Every client-side problem, in summary order. */
export function clientErrors(a: Answers): FieldKey[] {
  const bad: FieldKey[] = [];
  if (!a.who) bad.push('who');
  if (!a.age) bad.push('age');
  if (!a.service) bad.push('service');
  if (!a.mode) bad.push('mode');
  if (!a.name.trim()) bad.push('name');
  if (!PH_MOBILE.test(a.phone.replace(/[\s-]/g, ''))) bad.push('phone');
  if (!EMAIL.test(a.email.trim())) bad.push('email');
  if (a.message.length > MESSAGE_MAX) bad.push('message');
  if (!a.consent) bad.push('consent');
  return bad;
}

/**
 * The errors still showing after `changed` got a new answer: its own goes once the answer is right. Nothing is ever
 * added here, because errors appear only on Continue and Send (spec §3.2).
 */
export function errorsAfterChange(shown: readonly FieldKey[], changed: FieldKey, next: Answers): FieldKey[] {
  const wrong = clientErrors(next);
  return shown.filter((k) => k !== changed || wrong.includes(k));
}

/** The furthest step that may open: a step opens only when the ones before it are complete. */
export function furthestStep(a: Answers): Step {
  const steps = clientErrors(a).map((k) => STEP_OF[k]);
  return Math.min(3, ...steps) as Step;
}

/** Whether leaving now would lose something the visitor filled in (the hidden honeypot field doesn't count). */
export function hasAnswers(a: Answers): boolean {
  return Boolean(a.who || a.age || a.service || a.mode || a.name || a.phone || a.email || a.message || a.consent);
}

/** How long a send may take before the page stops waiting and says it can't tell. */
export const SEND_TIMEOUT_MS = 20_000;

/**
 * What an answer to a send means:
 * - `sent`: the API accepted the request (or had already accepted this same one).
 * - `fields`: the API refused some answers, so this try sent nothing.
 * - `busy` / `general`: the API says it sent nothing, and no earlier try is without a known result.
 * - the rest: nobody can tell whether the clinic has the request. `slow`: the first try is still being handled.
 *   `unclear`: no usable answer. `limited`: an earlier try has no known result and the API takes no more tries now.
 */
export type SendResult = 'sent' | 'fields' | 'busy' | 'general' | 'slow' | 'unclear' | 'limited';

/**
 * Our API's own refusals (`code` in its Problem Details) that the page reports as "wasn't sent". For all but one it is
 * certain: the API stopped before it mailed anything. `send_failed` is only the API's best answer: it gives it for every
 * mailer error, also when the connection was lost after the message was handed over, so the clinic may rarely have it.
 * Everything that is not listed is uncertain, so a new or unexpected answer never becomes "wasn't sent":
 * `internal_error` can come from anywhere in the code, and a proxy's page says nothing about what the API did.
 * scripts/problem-codes.test.mjs compares this list with the API's source.
 */
export const NOT_SENT: readonly string[] = [
  'validation_failed',
  'idempotency_key_required',
  'idempotency_key_reused',
  'invalid_json',
  'bad_request',
  'payload_too_large',
  'unsupported_media_type',
  'origin_not_allowed',
  'forbidden',
  'unauthorized',
  'not_found',
  'method_not_allowed',
  'rate_limited',
  'send_failed',
];

/**
 * `unsettled`: an earlier try, with these or other answers, ended without a known result. A later refusal speaks only
 * for the later try, so the earlier one stays unsettled until a send succeeds. Refused answers still show their errors,
 * which claim nothing about the earlier try.
 */
export function readAnswer(status: number, body: unknown, unsettled: boolean): SendResult {
  const b = (typeof body === 'object' && body !== null ? body : {}) as { status?: unknown; code?: unknown };
  if (status === 202) return b.status === 'received' ? 'sent' : 'unclear';
  // Our Problem Details repeat the HTTP status in the body (API common/problem.ts); a proxy's page doesn't.
  if (b.status !== status || typeof b.code !== 'string') return 'unclear';
  if (b.code === 'request_in_progress') return 'slow';
  if (!NOT_SENT.includes(b.code)) return 'unclear';
  if (b.code === 'validation_failed') return 'fields';
  if (b.code === 'rate_limited') return unsettled ? 'limited' : 'busy';
  return unsettled ? 'unclear' : 'general';
}

/** Whether an earlier try is without a known result after this answer, whatever answers the next try holds. */
export function unsettledAfter(before: boolean, result: SendResult): boolean {
  if (result === 'sent') return false;
  return before || result === 'slow' || result === 'unclear' || result === 'limited';
}
