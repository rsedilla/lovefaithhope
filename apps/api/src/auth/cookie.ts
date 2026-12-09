import type { Request, Response } from 'express';

// The session cookie (SKILL.md §3.7): `__Host-lfh_session`, HttpOnly, Secure, SameSite=Strict, Path=/.
// Read by hand from the Cookie header (no cookie library, §15.3). The value is never logged (§10.8).

export const SESSION_COOKIE = '__Host-lfh_session';
const SESSION_ID = /^[A-Za-z0-9_-]{43}$/;

/** The session ID from the Cookie header, or null. A malformed value counts as no cookie. */
export function readSessionId(req: Request): string | null {
  const header = req.headers.cookie;
  if (typeof header !== 'string') {
    return null;
  }
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) {
      continue;
    }
    if (part.slice(0, eq).trim() === SESSION_COOKIE) {
      const value = part.slice(eq + 1).trim();
      return SESSION_ID.test(value) ? value : null;
    }
  }
  return null;
}

export function setSessionCookie(res: Response, sessionId: string, maxAgeSeconds: number): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE}=${sessionId}; Path=/; Max-Age=${Math.floor(maxAgeSeconds)}; HttpOnly; Secure; SameSite=Strict`,
  );
}

export function clearSessionCookie(res: Response): void {
  res.append('Set-Cookie', `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
}
