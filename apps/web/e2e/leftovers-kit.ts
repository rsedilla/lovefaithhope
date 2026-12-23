import type { Page, Route, TestInfo } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { sql } from './account-kit';

// Shared by the browser tests of the Launch 2 leftovers (ADR 0056, ADR 0057). Synthetic data only (SKILL.md §1.3).

export const SHOTS = fileURLToPath(new URL('../../../qa/dev-screens/launch-2-leftovers', import.meta.url));

/** The owner asked for phone pictures at 375 px: the phone project runs these tests at that width. */
export async function phoneAt375(page: Page, info: TestInfo): Promise<void> {
  if (info.project.name === 'phone') await page.setViewportSize({ width: 375, height: 812 });
}

/** Answers the next matching write with a Problem, without reaching the API; later ones go through. */
export async function refuseOnce(page: Page, url: RegExp, status: number, code: string): Promise<void> {
  let done = false;
  await page.route(url, async (route: Route) => {
    if (route.request().method() !== 'POST' || done) return route.fallback();
    done = true;
    await route.fulfill({ status, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Refused', status, code }) });
  });
}

/** Earlier tests' bookings that still wait for the clinic are closed, so the Booking requests list is this test's own. */
export function clearBookingRequests(): void {
  sql(`UPDATE lfh.appointment_participant SET status = 'cancelled', cancelled_at = now() WHERE status = 'pending' AND NOT payment_required;`);
}

/** appointment status, seat status and version of a session. */
export function sessionState(appointmentId: string): string {
  return sql(
    `SELECT a.status || ' ' || p.status || ' ' || a.revision FROM lfh.appointment a JOIN lfh.appointment_participant p ON p.appointment_id = a.id WHERE a.id = :'a';`,
    { a: appointmentId },
  );
}

/** How many emails of one kind are queued about a session (the database queues others of its own, such as the reminder). */
export function emailsOf(appointmentId: string, kind: string): number {
  return Number(sql(`SELECT count(*) FROM lfh.notification WHERE appointment_id = :'a' AND channel = 'email' AND kind::text = :'k';`, { a: appointmentId, k: kind }));
}

/** The family moves the session by a day, as the portal's move does: the version changes. */
export function moveByADay(appointmentId: string): void {
  sql(`UPDATE lfh.appointment SET slot = tstzrange(lower(slot) + interval '1 day', upper(slot) + interval '1 day') WHERE id = :'a';`, { a: appointmentId });
}
