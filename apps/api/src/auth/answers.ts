import { ProblemException } from '../common/problem.js';

/**
 * 429 "too many attempts": the per-account cool-down (ADR 0015), a busy account row (DM 1.1) and the per-IP
 * limit share it, so the answer never tells which one applied. Retry-After only when the end time is known.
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
