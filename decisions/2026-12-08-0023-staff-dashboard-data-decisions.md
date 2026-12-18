# ADR 0023: Staff dashboard data decisions: "refused" link status, duplicate-child check, AAC close reasons, undelivered-email screen

- **Status:** Accepted (project owner, 2026-12-08). The AAC close-reason list is `NEEDS SLP APPROVAL`.
- **Changes:** `SKILL.md` §3.22 (duplicate check, `refused` status), §5.31 (new, AAC close reasons), §8.15 (her list of undelivered emails); PRD FR-29, FR-35; `db/data-model.md` and a Launch 2 migration (developer); `design/staff-dashboard/` notes O5–O6 (designer).
- **Date:** 2026-12-08
- **Deciders:** Project owner. The licensed SLP approves the AAC close-reason wording.

## Context
The staff dashboard design for the clinic owner (`design/staff-dashboard/notes.md`, O5–O6) found five gaps between the screens and the data model or rules. The owner decided each in chat on 2026-12-08, one at a time, after the Chief AI set out options with a recommendation.

## Options considered
| Question | Options | Chosen |
|---|---|---|
| O5. A family booked by phone, with no portal account, must pay for the Initial Assessment | A. Keep: they redeem the invite code and upload the proof themselves. B. She uploads the proof for them. C. She marks it paid without an image (the override §5.18 forbids) | **A** (no rule change) |
| O6a. Refusing a parent's link request | A. A distinct `refused` status. B. Keep `revoked` with a reason | **A** |
| O6b. A parent adds a child the clinic already holds (§3.22) | A. A name-plus-birth-date match check, shown only to coordinators and admins (the clinic owner in Launch 2). B. No check | **A** |
| O6c. Closing an AAC request without booking | A. A short reason list. B. No reason | **A** |
| O6d. Emails that bounce or are blocked | A. A small screen with a list. B. A count only. C. Leave out of Launch 2 | **A** |

## Decision
1. **O5, phone families pay in the portal.** No change to §5.18, §5.23 or §5.25. The invite-code screen tells the family to pay for the assessment in the portal after signing up (designer).
2. **O6a, `refused` link status.** A link request a coordinator or admin does not approve is stored as `refused`, distinct from `revoked` (a confirmed link that was later ended). The parent sees "not approved", never "removed".
3. **O6b, duplicate-child check.** When a parent adds a child, the system compares name and birth date with children the clinic holds. A likely match is shown **only to coordinators and admins (the clinic owner in Launch 2, §4.23), never parents or therapists** (staff-dashboard screen 23), who link the family by invite (§3.22; amended by ADR 0051 for a parent who already has an account). The parent is told only that the clinic will contact them, never that the child exists. It is a hint for her to check, not an automatic block.
4. **O6c, AAC close reasons.** Closing an AAC request without booking needs one reason from a short list. The list is `NEEDS SLP APPROVAL`. The parent sees only a neutral message (draft: "Your request is closed. Contact us any time.", `NEEDS CLINIC APPROVAL`, §16.32), never the reason.
5. **O6d, undelivered emails.** Launch 2 has a small screen for her: which family, which kind of email (confirmation, reminder, change), when, and why (bounced, blocked) (§8.15). The address-level flag comes from `email_delivery_issue`; the family, kind and time come from the failed `lfh.notification` rows for that address (developer follow-up below). Today shows a count only when there are any. It never shows the email's content, payload or the child's details (§8.8–8.10, §15.7). Shown to coordinators and admins only (the clinic owner in Launch 2, §4.23), never parents or therapists.

## Consequences
**Good:**
- Refused and ended links can be told apart in data, audit and the parent's screen.
- Fewer duplicate children and split histories; §3.22 becomes enforceable.
- Every close on her dashboard has a reason; families who missed an email can be called before a no-show.

**Bad:**
- A small Launch 2 migration (new status value, AAC reason column and list, match function) with tests.
- One more screen (undelivered emails) to design (research first, §13.14) and build.
- The match check can miss spelling variants or flag a different child with the same name and birthday; she checks before inviting.

## Cost
₱0.

## Follow-ups / open questions
- **Full-Stack Developer (Launch 2):** data-model draft and migration: `refused` link status; AAC close-reason column and list; the match function (callable by coordinators and admins only, returns nothing to parents or therapists, RLS and §4.16 actor check as usual); the undelivered-email list as a staff-only read that joins `email_delivery_issue` to the failed `lfh.notification` rows for kind, time and family, without `payload` or content (§8.8, §10.8, §15.7), or new columns on `email_delivery_issue` if that is simpler (data-model change, reviewed); tests including that a parent's request never reveals a match (same answer as no match). The new AAC reason column is classified in the same migration (§10.3, §10.4). All of this lands in `db/data-model.md` before any Launch 2 migration.
- **Speech Therapist Advisor, then the licensed SLP:** draft and approve the AAC close-reason list.
- **Designer:** O5 help line on screen 26; O6 marked decided in the notes; the undelivered-email screen in the next staff-dashboard brief (with its §13.14 research).
- **Chief AI (checked 2026-12-08):** the close reason is a fixed list about the request's process (no free text, no health information), so it adds no personal data of its own. It still goes to counsel with the other AAC request fields under §16.35 (O6).

## Sources
- Project owner in chat, 2026-12-08: "A, keep as is" (O5); "A, new status" (O6a); "A, add the check" (O6b); "A, add reason list" (O6c); "A, screen with list" (O6d).
- `SKILL.md` §3.22, §4.23, §5.18, §5.23, §5.25, §8.8–8.10, §8.15, §15.7; DM 4.5, 1.9; `design/staff-dashboard/notes.md` O5–O6.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version | Chief AI / project owner |
| 2026-12-17 | Decision 3 amended by ADR 0051: a parent who has an account is linked directly, not by invite | Chief AI |
| 2026-12-08 | Guardian run 1: role instead of person (§4.23), undelivered-email source, closing message flagged, §16.35 checked | Chief AI |
