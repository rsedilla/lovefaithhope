# ADR 0047: Staff add a family's payment screenshot from a "No proof yet" list

- **Status:** Accepted (2026-12-14): the project owner for Decisions 1–6; the Chief AI for how they are carried out, which the project owner may overrule. Carries out ADR 0046 Decision 3, which the clinic owner still confirms (`SKILL.md` §16.78).
- **Changes:** `SKILL.md` §5.24, §5.25, §5.26, §10.5 (Amendment 1), §16.79 (new); CLAUDE.md permission case 15; `design/staff-proof-upload/`.
- **Date:** 2026-12-14
- **Deciders:** Project owner (Decisions 1–6). Chief AI (how they are carried out).

## Context
- ADR 0046 Decision 3 lets a coordinator or admin upload, to a family's seat, the payment screenshot the family sent by Messenger or email. Build step (b).
- The designer researched how clinic, booking and accounting tools let staff attach a receipt on someone's behalf (`design/staff-proof-upload/research-comparison.md`) and drew three options (`design/staff-proof-upload/spec.md`, screenshots in `screens/`): A, a button in the session panel; B, a "No proof yet" list under Payment proofs; C, the screenshot first, then a search for the family.
- The designer's open questions 3, 4, 5, 7 and 10 were for the project owner, who answered them on 2026-12-14. Questions 1, 2, 6 and 8 are for the clinic owner (below).

## Decisions
1. **Screen: Option B, plus Option A's button.** A "No proof yet" tab under Payment proofs lists the seats that need payment and have no screenshot waiting, soonest first, with a search by the child's or parent's name and one "Add screenshot" button per seat. The session panel in the calendar has the same button. The form belongs to one seat and names the child, parent and session, so a screenshot cannot be added to a seat the coordinator did not pick.
2. **A parent with an account sees that the clinic received it.** When staff add a screenshot to a seat whose family has a portal account, that family's portal shows, for their own seat only, that the clinic received their payment screenshot and is checking it. The parent never sees the image, method or reference number of a staff-added screenshot, and never anything of another family's seat (a shared Dyad included).
3. **Staff uploads count toward the limit of 3 per seat.** One limit per seat, whoever uploads. After 3, staff sort it out with the family directly.
4. **The review screen says who added it.** A staff-added screenshot shows "Added by" with the staff user and "from a message or email", and a note to check the clinic's own GCash or bank history before approving. This is the safeguard for ADR 0046's accepted risk that one person may both add and approve.
5. **No message to the family when a staff-added screenshot is rejected.** Staff tell the family themselves, by Messenger or phone, as they already talk to these families. A parent with an account sees their seat back at waiting for payment.
6. **A parent's screenshot count includes staff uploads (design PP-08, project owner 2026-12-14).** Where the parent portal shows how many screenshots a seat can still take, or that it has reached 3, the number counts every screenshot on the seat, whoever added it, so it always matches what the database allows (Decision 3). The words are neutral about who sent them: "You can send 1 more screenshot for this booking", and at the limit "This booking has 3 screenshots", not "you sent 3" (`NEEDS CLINIC APPROVAL`). The parent still never sees a staff-added screenshot's image, method or reference (Decision 2). Built and tested with the parent screens, step (c).

**Chief AI, how this is carried out:** Decision 2 changes what a parent may read about a payment proof, so the database rule and API permission case 15 change in this same change, with tests through the API and directly against the database. The developer designs the change (a migration, §12). The wording stays `NEEDS CLINIC APPROVAL` until approved (§14.1).

## Options considered
- **A only:** the coordinator must first find the session in the calendar; she usually knows the family's name, not the time.
- **C, screenshot first:** highest risk of picking the wrong family (two children with the same name).
- **Decision 2, keep as today:** the parent would see nothing and could not send their own screenshot while the staff one waits; they may think it was lost.
- **Decision 3, staff uploads don't count:** a second limit in the database and more to test, for a rare case.
- **Decision 5, send the usual message:** the family would get a notice about a screenshot they never sent through the site.

## Consequences
- **Good:** one list doubles as the coordinator's to-do list of families who still owe a screenshot. A wrong-family upload cannot happen by design.
- **Bad:** Decision 2 widens what a parent may read about a proof, so it needs a migration and new tests.
- **Before production:** the clinic owner confirms ADR 0046 Decision 3 (§16.78) and answers §16.79.
- **Open, unchanged:** §16.58 (whether a seat stays in the list after its session time); §16.68 (withdrawn proofs and the limit).

## Amendment 1 (2026-12-14, Chief AI ruling; Guardian run 1 L3, run 2 N1)
**A request refused by the role check writes no access-log row.** `SKILL.md` §5.26 logs every view of a proof image and §10.5 logs denied and not-found attempts. A parent or therapist calling a staff-only route, the image route included, is refused with 403 by the role check before any record is looked up, so nothing about a client was read and no access-log row is written. This is how every role-guarded route already works. A call that passes the role check and is then refused or not found (for example an office call for a proof that does not exist) still writes its row. Written into `SKILL.md` §10.5; tested through the API (case 15). The project owner may overrule.

## Cost
₱0.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-14 | First version | Chief AI, on the project owner's decisions |
| 2026-12-14 | Amendment 1: a role-refused request writes no access-log row (`SKILL.md` §10.5) | Chief AI |
| 2026-12-14 | Decision 6 (PP-08: the parent's count includes staff uploads); "Kim" replaced by the role, synthetic or role names only (`SKILL.md` §14.18; Guardian run 1 L1) | Chief AI, on the project owner's decision |
