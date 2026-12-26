import { type Problem, api } from '@/api/client';

// Client side of accounts and sign-in (SKILL.md §3). The API decides everything; these helpers only call it
// and turn its answers into what the screens show. Nothing personal is written to browser storage: the
// session lives in an HttpOnly cookie the page can't read (§3.7), and screen state stays in memory.

export type Stage = 'ready' | 'second_factor' | 'enrol';
export type Area = 'portal' | 'staff';

export interface SessionInfo {
  readonly stage: Stage;
  readonly area: Area;
  readonly displayName: string;
  readonly email: string;
  readonly role: 'parent' | 'therapist' | 'coordinator' | 'admin';
}

/** A Problem Details body, or null when the answer wasn't one (for example a proxy error page). */
export function problemOf(error: unknown): Partial<Problem> | null {
  return typeof error === 'object' && error !== null ? (error as Partial<Problem>) : null;
}

/** When a 429 pause ends, from Retry-After; null if the answer didn't say. */
export function retryAt(response: Response): Date | null {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? new Date(Date.now() + seconds * 1000) : null;
}

/** "10:55 AM", in the clinic's time zone (Asia/Manila), as the cool-down screen shows it. */
export function clockTime(at: Date): string {
  return at.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
}

/**
 * The email a parent was signing in with when the API said it isn't confirmed yet, handed to the "Confirm your
 * email" screen on the next in-app step. Module memory only: never the URL, never browser storage (§3.7), and
 * gone on a reload (the screen then simply asks for the email).
 */
let emailToConfirm = '';

export function rememberEmailToConfirm(email: string): void {
  emailToConfirm = email;
}

export function emailWaitingToConfirm(): string {
  return emailToConfirm;
}

export function forgetEmailToConfirm(): void {
  emailToConfirm = '';
}

/** Where a signed-in person belongs next. */
export function homeFor(stage: Stage, area: Area): string {
  if (stage === 'second_factor') return '/sign-in/code';
  if (stage === 'enrol') return '/sign-in/code';
  // Staff land on My calendar (ADR 0056 Decision 1): there is no Today page.
  return area === 'staff' ? '/staff/calendar' : '/portal';
}

export type SessionResult = { kind: 'signed_in'; session: SessionInfo } | { kind: 'signed_out' } | { kind: 'error' };

export async function currentSession(): Promise<SessionResult> {
  try {
    const { data, response } = await api.GET('/api/v1/auth/session');
    if (data) return { kind: 'signed_in', session: data };
    return response.status === 401 ? { kind: 'signed_out' } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

/** Keys that hold only screen preferences and survive sign-out. Nothing personal may use this prefix. */
const UI_PREFIX = 'lfh-ui-';
/** Cache Storage names of the service worker's public caches (sw/sw.ts). Everything else is deleted. */
const PUBLIC_CACHES = new Set(['lfh-precache-v1', 'lfh-images']);

function clearStorage(storage: Storage): void {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null && !key.startsWith(UI_PREFIX)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}

/**
 * Clears what this device holds for the signed-in person (SKILL.md §9.11, PRD FR-41): browser storage (except
 * screen preferences), the push subscription, and any Cache Storage entry that isn't the public precache.
 * Every step runs even if an earlier one fails.
 */
export async function clearDevice(): Promise<void> {
  try {
    clearStorage(window.localStorage);
    clearStorage(window.sessionStorage);
  } catch {
    // Storage can be blocked; nothing to clear then.
  }
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      await sub?.unsubscribe();
    }
  } catch {
    // No push support or no subscription.
  }
  try {
    if ('caches' in window) {
      for (const name of await caches.keys()) {
        if (!PUBLIC_CACHES.has(name)) await caches.delete(name);
      }
    }
  } catch {
    // Cache Storage unavailable.
  }
}

/**
 * Sign-out (SKILL.md §3.10, §9.11): the API deletes the session; the page clears the device and goes home.
 * location.replace keeps the signed-in page out of the back history; the bfcache guard in PrivateGuard
 * reloads it if the browser shows it from memory anyway.
 */
export async function signOut(everywhere = false, then = '/'): Promise<void> {
  // Typed client (§11.7). These calls take no body, and openapi-fetch sets Content-Type only when there is
  // one, so it is set here: the API takes only JSON on state-changing requests (§3.12).
  const json = { headers: { 'Content-Type': 'application/json' } };
  try {
    if (everywhere) {
      await api.POST('/api/v1/auth/sign-out-everywhere', json);
    } else {
      await api.POST('/api/v1/auth/sign-out', json);
    }
  } catch {
    // Offline: the cookie stays until the next request, which the server refuses once the session ends.
  }
  await clearDevice();
  window.location.replace(then);
}
