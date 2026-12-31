import { ProblemException } from '../common/problem.js';

/**
 * 429 "too many attempts": the per-account cool-down (ADR 0015), a busy account row (DM 1.1) and the per-IP
 * limit share it, so its words never tell which one applied. (On the routes of ADR 0068 the time does: the per-IP
 * limit answers at once. It depends on the address only, never on the email.) Retry-After only when the end time is
 * known; it is worked out before the 1-second wait, so obeying it is never too early.
 */
export function tooManyAttempts(until: Date | null): ProblemException {
  const headers: Record<string, string> = {};
  if (until) {
    headers['Retry-After'] = String(Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000)));
  }
  return new ProblemException(
    429,
    'too_many_attempts',
    'There were too many wrong tries. Please wait, then try again.',
    undefined,
    headers,
  );
}
