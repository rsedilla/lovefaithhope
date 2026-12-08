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
| O6b. A parent adds a child the clinic already holds (§3.22) | A. A name-plus-birth-date match check, shown only to the clinic owner. B. No check | **A** |
| O6c. Closing an AAC request without booking | A. A short reason list. B. No reason | **A** |
| O6d. Emails that bounce or are blocked | A. A small screen with a list. B. A count only. C. Leave out of Launch 2 | **A** |

## Decision
1. **O5, phone families pay in the portal.** No change to §5.18, §5.23 or §5.25. The invite-code screen tells the family to pay for the assessment in the portal after signing up (designer).
2. **O6a, `refused` link status.** A link request she does not approve is stored as `refused`, distinct from `revoked` (a confirmed link that was later ended). The parent sees "not approved", never "removed".
3. **O6b, duplicate-child check.** When a parent adds a child, the system compares name and birth date with children the clinic holds. A likely match is shown **only to the clinic owner** (staff-dashboard screen 23), who links the family by invite (§3.22). The parent is told only that the clinic will contact them, never that the child exists. It is a hint for her to check, not an automatic block.
4. **O6c, AAC close reasons.** Closing an AAC request without booking needs one reason from a short list. The list is `NEEDS SLP APPROVAL`. The parent sees only a neutral message ("Your request is closed. Contact us any time."), never the reason.
5. **O6d, undelivered emails.** Launch 2 has a small screen for her: which family, which kind of email (confirmation, reminder, change), when, and why (bounced, blocked), from `email_delivery_issue` (§8.15). Today shows a count only when there are any. It never shows the email's content or the child's details (§8.11). Staff only.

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
- **Full-Stack Developer (Launch 2):** data-model draft and migration: `refused` link status; AAC close-reason column and list; the match function (runs for the clinic owner only, returns nothing to parents, RLS and §4.16 as usual); tests including that a parent's request never reveals a match (same answer as no match).
- **Speech Therapist Advisor, then the licensed SLP:** draft and approve the AAC close-reason list.
- **Designer:** O5 help line on screen 26; O6 marked decided in the notes; the undelivered-email screen in the next staff-dashboard brief (with its §13.14 research).
- **Chief AI:** check whether §16.35 (AAC request fields as minimal data, counsel) touches the reason list.

## Sources
- Project owner in chat, 2026-12-08: "A, keep as is" (O5); "A, new status" (O6a); "A, add the check" (O6b); "A, add reason list" (O6c); "A, screen with list" (O6d).
- `SKILL.md` §3.22, §5.18, §5.23, §5.25, §8.11, §8.15; DM 4.5, 1.9; `design/staff-dashboard/notes.md` O5–O6.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version | Chief AI / project owner |
