# ADR 0018: Launch 2 serves one therapist, the clinic owner; more therapists are a separate paid feature

- **Status:** Accepted (project owner, 2026-12-08). The clinic owner confirms that she does the coordinator's work herself (`SKILL.md` §16.70, the "who acts as coordinator" part of §16.28).
- **Supersedes in part:** ADR 0002 "Staff second factor": "at least two admin accounts". This is suspended for Launch 2. The database trigger stays. §16.69 was decided on 2026-12-08 by ADR 0022 (server reset after an identity check).
- **Changes:** `SKILL.md` §4.23 (new), §3.14 (suspended for Launch 2), §16.28, §16.69, §16.70; PRD Launch 2 note, section 7 (Out of Scope) and change history. The design brief for `design/staff-dashboard/` is reworked.
- **Date:** 2026-12-08
- **Deciders:** Project owner. Chief AI wrote it up.

## Context
- The PRD, ADR 0002 and the data model plan for many therapists, coordinators and admins. The first staff dashboard mockup (`design/staff-dashboard/`, 2026-12-08) drew:
  - a clinic-wide schedule across therapists;
  - coordinator menus;
  - an admin "Staff and roles" screen.
- On seeing it, the owner said there is **only one therapist at the moment**: the clinic owner, who is also the admin. Supporting therapists she hires later is a **separate payment for a new feature**.
- Asked on 2026-12-08, the owner answered:
  - nobody else uses the staff dashboard ("No, only her");
  - the database stays ready for more therapists ("Keep DB ready").
- Migrations 0001–0007 (merged in PR #8) already handle many therapists, with double-booking rules per therapist and per room, and RLS for every role.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. Screens for one therapist; database and API keep every role (chosen)** | Smaller, simpler Launch 2 that fits how the clinic works today. Adding therapists later is mostly new screens, not a database rebuild. The tested access rules stay. | The database carries roles no one uses yet. |
| B. Simplify the database to one therapist too | Slightly less to build now | Undoes merged, tested migrations. The paid upgrade later would need risky migrations on live family data (§12). |
| C. Keep the multi-therapist screens in Launch 2 | Ready for hiring | Builds and tests screens nobody uses, and work the owner treats as a separate paid feature |

## Decision
1. **One staff account in Launch 2.** The clinic owner has one account with role `admin` and a `therapist` row (`SKILL.md` §4.1, §4.23). No coordinator account and no second therapist account are created.
2. **Screens are built for her alone:**
   - Her calendar, as in `design/therapist-calendar/`.
   - The clinic queues: booking requests, AAC screening requests, payment proofs, parent–child link requests, and booking for a family. Play Group is removed by ADR 0019.
   - One menu, without the "My sessions / Clinic / Admin" grouping.
   - No therapist picker in parent booking (PRD FR-23). No clinic-wide schedule across therapists (FR-35 is her calendar plus the queues). No "Staff and roles" screen.
3. **The database and API stay multi-role.**
   - Migrations 0001–0007, RLS, the four roles (§4.1–4.21) and **every case of the API permission test suite in CLAUDE.md**, including Therapist 2 and Coordinator, stay unchanged.
   - Those tests keep the access rules proven for the day more staff are added.
   - A coordinator-only API rule is used by her through her admin role.
4. **More therapists and staff accounts are a separate, paid feature later**, with its own ADR and quote (PRD section 7). It brings back:
   - the clinic-wide schedule;
   - the therapist picker;
   - coordinator menus;
   - Staff and roles.

   The first staff dashboard mockup was never committed. `design/staff-dashboard/notes.md` §6 describes what it had, as a starting point for this feature.
5. **Open points that only matter with more staff stay open, not settled:** §16.14 (coordinator disabling parents), and the parts of §16.23 about other therapists. They are not designed in Launch 2.

## Consequences
**Good:**
- Fewer screens to design, build and test for Launch 2.
- Her day is in one place: her calendar and her to-do queues.
- No migration is undone.

**Bad:**
- The API still enforces and tests roles that have no screens yet. That is deliberate.
- If she hires before the paid feature is built, a new therapist can't be given an account through the site. It would need that feature first.

## Cost
₱0 now. The multi-therapist feature is quoted separately when the clinic needs it; no amount is set here.

## Follow-ups / open questions
- UI/UX & Content Designer: rework `design/staff-dashboard/` for one therapist (this ADR, Decision 2).
- Full-Stack Developer, when Launch 2 starts: propose how her one account (admin plus `therapist` row) is created at setup. The rules don't yet say how the first admin account is made, because only an admin can create staff accounts. That proposal goes to the Chief AI for the rule book before it is built. **Decided 2026-12-11 by ADR 0034** (a setup step under ADR 0033; first password code by email); the `therapist` row is the `staff-therapist` step of ADR 0033.
- **Project owner, with the clinic owner:** with one admin, §3.14 (two admins) and §3.16 (another admin resets a lost phone) don't fit. How she gets back in after losing her phone and her recovery codes was open as `SKILL.md` §16.69; decided 2026-12-08 by ADR 0022.

## Sources
- Project owner in chat, 2026-12-08: "theres only one therapist at the moment which is the admin also the owner"; "its a separate payment for new feature when she had employee of therapist under her care"; answers "No, only her" and "Keep DB ready".
- `SKILL.md` §4.1–4.22; ADR 0002 Roles; PRD FR-19–FR-35; migrations 0001–0007 (PR #8).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version, accepted by the owner | Chief AI / project owner |
| 2026-12-08 | Status note: §16.69 decided by ADR 0022 | Chief AI |
| 2026-12-11 | Status note: the follow-up on creating the one account decided by ADR 0033 and ADR 0034 | Chief AI |
