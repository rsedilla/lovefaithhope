import { CLINIC } from '../clinic.js';
import type { OutgoingMail } from '../mail/mailer.js';
import { type BookingSite, SUFFIX, assemble, ending, flagged, greeting, para } from './booking-emails.js';

// The emails about a parent's request to add a child, and the closed AAC screening request (§6.8 again) (ADR 0051 Decisions 4 and 7; SKILL.md §3.23, §8.9, §8.10).
// Wording: design/booking-emails/spec.md §6.7 (E80-E84) and §6.8 (E90-E93), word for word. Every string waits for the
// clinic's approval and carries the tag, like the booking emails (§14.1).
//
// Neither email names the child, gives the answer of a request that wasn't approved, or says that the clinic already
// held a record. The caller has nothing of that kind to pass: the worker can't read children or links (DM 4.6).

/**
 * `link_request_update` = not approved. The kind's name gives no answer either. `screening_update` = an AAC screening
 * request was closed: the §6.8 text word for word (design/aac-requests/spec.md AR-E1). Queued by the database only
 * when the parent still sees the child, never on a withdrawal (migration 0025).
 */
export const LINK_EMAIL_KINDS = ['link_confirmed', 'link_request_update', 'screening_update'] as const;

export type LinkEmailKind = (typeof LINK_EMAIL_KINDS)[number];

export function isLinkEmailKind(kind: string): kind is LinkEmailKind {
  return (LINK_EMAIL_KINDS as readonly string[]).includes(kind);
}

/** E81 and E91: the same words, so the preview gives nothing away. */
export const LINK_PREVIEW = 'Please sign in to see it.';

const TAG = 'NEEDS CLINIC APPROVAL';

export function linkEmail(kind: LinkEmailKind, guardianName: string | null, to: string, site: BookingSite): OutgoingMail {
  const url = `${site.origin}/portal/children`; // no ID in the address (E83)
  const confirmed = kind === 'link_confirmed';
  return assemble(to, site, `${confirmed ? 'Your request is confirmed' : 'There is an update in your portal'}${SUFFIX}`, LINK_PREVIEW, [
    greeting(guardianName),
    para(
      flagged(
        confirmed
          ? "The clinic confirmed your request to add a child. You can now see the child's sessions and book in your portal."
          : 'There is an update on a request you sent us. Please sign in to see it.',
      ),
    ),
    { t: 'button', label: confirmed ? 'Open My children' : 'Open my portal', url, flag: TAG },
    ...ending(
      para(
        flagged(
          `You got this email because a request was sent from your family portal with ${CLINIC.shortName}. If you didn't send it, please reply and tell us.`,
        ),
      ),
    ),
  ]);
}
