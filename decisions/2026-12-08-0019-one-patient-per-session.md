# ADR 0019: One patient per session; Dyad and Play Group removed now, a separate paid feature later

- **Status:** Accepted (project owner, 2026-12-08). The clinic owner's confirmation is pending (`SKILL.md` §16.70), because Dyad and Play Group came from her service list.
- **Changes:**
  - `SKILL.md` §5.30 (new) and §16.70 (new);
  - PRD Launch 1 and Launch 2 notes, FR-28, section 7 and change history;
  - the public site (`apps/web`) and the request form's service list (`apps/api`);
  - `design/staff-dashboard/`.
- **Date:** 2026-12-08
- **Deciders:** Project owner, for the clinic. The clinic owner confirms (§16.70).

## Context
- The clinic's services included two group formats:
  - **Dyad:** two families in one session, `SKILL.md` §5.6, §6.8, §7.14;
  - **Play Group:** a class with a minimum and a cut-off, §5.7, PRD FR-28.
- Both are on the Launch 1 public site now on staging. They are also in the Launch 2 designs: the staff dashboard, the therapist calendar and the payment-proof screens.
- On 2026-12-08 the owner said each session is **"one hour per session per patient"**, then **"One patient only"**. Asked what happens to the group services, they said: **"remove from site now it would be another payment in the future"**.
- Migrations 0001–0007 support appointments with several seats: Dyad pairing, class capacity, per-seat payment and RLS between families. ADR 0018 kept the database ready for more therapists; the same reasoning applies here.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. Remove Dyad and Play Group from the site and from Launch 2 screens; the database keeps multi-seat support (chosen)** | Matches how the clinic works. A smaller site and Launch 2. No migration undone, so the paid feature later is mostly screens. | The database and API carry multi-seat rules no screen uses yet |
| B. Keep the pages as information only, with no booking | Families still see the formats | Advertises services the clinic doesn't offer now |
| C. Also strip multi-seat support from the database | Simpler schema | Undoes merged, tested migrations; the paid feature later would need risky migrations on live data (§12) |

## Decision
1. **Every session is one patient:**
   - one client per appointment;
   - the session length (the clinic owner says one hour) stays a booking-rules value for the SLP to approve per type, online too (`clinical/booking-rules.md` F2, S2, S12; `SKILL.md` §5.3, §16.31, §16.46). This ADR does not set it;
   - in Launch 2 the parent flow and the staff screens book exactly one client;
   - group bookings are not offered.
2. **Removed from the public site now:**
   - the Dyad and Play Group service pages;
   - their cards and links (home, services, footer, navigation, fees and FAQ);
   - their SEO entries;
   - their choices in the request form and its API option list.

   The remaining services stay: Parent Coaching, Speech Therapy, AAC, and the Initial Assessment.
3. **Removed from the Launch 2 designs:** Play Group classes and rosters, Dyad seats, and "cancel the whole Dyad" in the staff dashboard. The therapist-calendar and payment-proof mockups, whose options the owner chose, keep their Dyad and Play Group samples as drawn; the build follows this ADR instead. Their notes get a pointer.
4. **The database and API keep multi-seat support:**
   - migrations 0001–0007;
   - §5.6, §5.7, §6.8, §7.14, §8.12;
   - every API permission test case in CLAUDE.md, including the shared-Dyad cases 2, 15 and 16.

   They stay unchanged. They keep the rules between families proven for the paid feature later. No Launch 2 screen creates a second seat.
5. **Dyad and Play Group come back only as a separate, paid feature**, with its own ADR and quote (PRD section 7). The open items that only matter with groups stay open and are not designed now: §16.29 (Play Group room), the Dyad and waitlist parts of §16.30, and the class part of §16.61. The rest of §16.30 (buffers and clock-aligned start times) applies to every session and stays open for the clinic and SLP.

## Consequences
**Good:**
- A simpler site and booking flow for families.
- Fewer Launch 2 screens.
- Staging and production will show only the services the clinic offers.

**Bad:**
- Families who looked for a group format won't find it.
- The database and API still enforce and test group rules with no screens. That is deliberate, as in ADR 0018.

## Cost
₱0 now. The group feature is quoted separately when the clinic wants it; no amount is set here.

## Follow-ups / open questions
- **Clinic owner:** confirm that Dyad and Play Group are dropped for now (§16.70).
- **Full-Stack Developer:** remove them from `apps/web` and the request form's API option list; update the tests and the OpenAPI file; screenshots.
- **UI/UX & Content Designer:** remove the Play Group and Dyad screens from `design/staff-dashboard/`; add a pointer in the therapist-calendar and payment-proof notes.
- **Speech Therapist Advisor, later:** `clinical/booking-rules.md` §3–§4 (Dyad, Play Group) are kept for the paid feature. They get marked "not in Launch 1/2 (ADR 0019)" at the next clinical-file change.

## Sources
- Project owner in chat, 2026-12-08: "is a one hour per session per patient"; "One patient only"; "remove from site now it would be another payment in the future".
- `SKILL.md` §5.6, §5.7, §5.28, §6.8, §7.14, §8.12, §16.29, §16.30, §16.61; PRD FR-28; ADR 0018 (same approach for more therapists).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version, accepted by the project owner; clinic owner's confirmation pending | Chief AI / project owner |
