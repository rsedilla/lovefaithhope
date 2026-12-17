# ADR 0051: "My children" page, and linking a child the clinic already holds to a parent who has an account

- **Status:** Accepted (project owner, 2026-12-17: "Option A"; "Yes, allow it"; "Yes, send it"; "Yes, direct link"; staff screen 23 "approved as drawn"). Decisions 3 and 5 to 8 are the Chief AI's; the owner was told the values in 3 and 5 and may change them. How the clinic checks a parent is `NEEDS CLINIC APPROVAL` (§16.28, §16.84).
- **Changes:** `SKILL.md` §3.22 (direct link), new §3.23, new §16.84; PRD FR-21, FR-35. Amends ADR 0023 Decision 3 ("who link the family by invite"). A Launch 2 migration and `db/data-model.md` (developer).
- **Date:** 2026-12-17
- **Deciders:** Project owner; Chief AI as marked.

## Context
- FR-21 lets a parent add a child; the portal has no page for it yet. The designer drew three options (`design/my-children/`).
- §3.22 said a child the clinic already holds is linked only by invite. The database makes an invite only for a family record with no account (`lfh.create_invite()`), and sends a parent who already has one to staff (`lfh.consume_invite()`). So a parent with an account could never be linked to another child the clinic already knows.
- `lfh.is_own_pending_submission()` looks at who added the child, not at whether the request is still open, so a parent would keep access to the details after a request is refused or withdrawn.

## Options considered
For the page: **A, a card per child with the next session, and adding on one page (chosen)**; B, a plain list with a detail page and three steps; C, everything on one page.

For a child the clinic already holds:
1. **Direct link by the office after checking the parent (chosen).** Fewest steps. It depends on the check being done each time.
2. **An invite code that also works for existing accounts.** More steps for the parent, and the office must do the same check before sending it.

## Decision
1. Option A.
2. A parent may withdraw a request while it waits, after a confirm page. After the clinic confirms, only the office ends a link.
3. "Not approved" shows on the parent's list for 30 days, or until that child is linked. It is a display setting; the clinic's record of its answer follows §16.27. (Chief AI)
4. When a request is not approved, the parent gets an email that says there is an update and asks them to sign in. It holds no child's name and no answer (§8.9, §8.10). Wording `NEEDS CLINIC APPROVAL`.
5. An account may send at most 10 requests in 24 hours, a setting. (Chief AI)
6. **Direct link.** A coordinator or admin (the clinic owner in Launch 2, §4.23) may link a child the clinic already holds to a parent who has an account, when that parent has sent a request for a child. Before the link is made, they confirm on screen that they checked the parent's identity and relationship to the child. The link, who made it, when, and that the check was confirmed are kept. A family with no account is still linked by invite.
7. The parent's own request is then closed as a duplicate. The parent sees the child as linked, never "Not approved", and gets the same "linked" email as for any other child. Nothing tells them the clinic already held a record. (Chief AI)
8. A parent's access to a child they added ends when the request is refused, withdrawn or closed, in the database as well as the API. The form is for children under 18; adults stay with the clinic until §16.35 and §16.45 are decided. The parent page ships together with the clinic's screens to confirm, refuse and link (`design/staff-dashboard/` 21 to 23), because a request nobody can answer is of no use. (Chief AI)

## Consequences
- **Good:** a parent with an account can be linked to every child they care for; the clinic is not asked to check requests nobody needs.
- **Bad / accepted:** a wrong link would show a child's sessions to the wrong person, for example in a custody dispute. The confirm step and the record reduce that risk; the clinic's own check is what prevents it (§16.84).
- **Unchanged:** possible matches are shown to the office only, and the parent's answer is the same with or without a match (§3.22).

## Cost
₱0. No new service or library. One more kind of email.

## Follow-ups / open questions
- `SKILL.md` §16.84 and `clinic-questions.md` items 67 to 70.
- Developer: a migration for the `refused` status (ADR 0023), the new email kind, the confirmed check on a direct link, the duplicate close, and the narrower access of Decision 8; words for the "linked" email, which has none yet.
- Designer: spec for the parent page; staff screen 23 changed from an invite to a direct link when the parent has an account.

## Sources
- `design/my-children/research-comparison.md`, `design/my-children/notes.md`; migrations 0003 and 0007.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-17 | First version | Chief AI / project owner |
| 2026-12-17 | Staff screen 23 (possible match) approved as drawn; §16.84 and clinic question 70 ask whether every linked relative sees past sessions | Project owner / Chief AI |
