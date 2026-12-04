# ADR 0010: Clinic owner's website needs (children and adults, new pages, assessment-first flow)

- **Status:** Accepted by the project owner on the clinic owner's behalf (2026-12-04). Part A waits for the clinic owner's own confirmation (`SKILL.md` §16.57). Part B uses safe defaults; the open forks are Stop Conditions `SKILL.md` §16.45–16.57.
- **Date:** 2026-12-04
- **Deciders:** Project owner, passing on the clinic owner's list (she is the therapist who will own the business). Chief AI wrote the analysis.

## Context
The clinic owner sent her list of what the website must do, and the project owner described the flow she works with. Most of it fits the plan, but a few points change scope: adults as clients, patient records and forms, the 4-session program, and a careers tab. Summary of her input:

- Target clients: **children and adults**.
- Website: vision and mission; an inquiry where a possible client shares the problem and leaves a phone number and email; her personal story (why she specialised in Parent Coaching); Parent Coaching articles; AAC articles; parent testimonials; a tab where RSLPs can apply.
- Her clients come from **Masbate, Mindoro, Batangas, Catanduanes and Laguna**.
- Flow: the client emails her → she sends them the website → the client books and creates an account → **Initial Assessment fee** (amount kept private until the clinic agrees to show it; Brief, Q42) → then the therapist gives the Zoom link → **sessions are 1 hour, 4 sessions in total** → patient records and sessions per child → forms to fill in → a calendar for the therapist.

## Analysis: her input against the current plan
| # | Need | Fits today? | What changes |
|---|---|---|---|
| 1 | Children **and adults** | Partly. Adults appear only for AAC (Brief; BR §1A). DM already allows an adult as their own guardian (`relationship = 'self'`, DM 1.2). | Adults are a target group on every page where a service allows them. Which services adults may book is for the clinic/SLP (§16.45). The age at which an adult manages their own account is still counsel's (§16.35). |
| 2 | Vision and mission | No page for it (PRD FR-01). | New Launch 1 content. Text comes from the clinic. |
| 3 | Inquiry with the problem, phone and email | Partly. FR-09 has contact fields but forbids medical details, and the form is emailed, not stored (§8.16, §14.12). | Phone **and** email, plus who the help is for (`SKILL.md` §14.15). The concern is health information sent by email, so a concern field waits for counsel and the clinic (§16.56); a draft pick-list is ready. |
| 4 | Her personal story (Parent Coaching) | No. Fits the tagline "Training Parents, Empowering Families". | New "Our story" content, written with her and checked with `slp-content-check`. |
| 5 | Parent Coaching and AAC articles | Partly. Learning Center was "after launch" (PRD §7). | A Learning Center with these two topics. Starter articles at Launch 1. Who posts later articles (static rebuild vs. editing tool) is open (§16.50). |
| 6 | Parent testimonials | Rule exists (§14.6), none supplied. | Testimonials section, real and consented only. The consent form and a PRC ethics check come first (§16.51). |
| 7 | RSLP careers tab | No. | New Launch 1 "Join our team" page with a `mailto:` link, no form, nothing stored (`SKILL.md` §14.16). |
| 8 | Clients in 5 provinces | Plan is Binondo-centred (PRD §1, §3). | Online sessions are the main path for clients outside Manila. Local SEO adds service-area wording. The face-to-face address stays Binondo. Pages must stay light for slow provincial connections (§13.9 already). Languages (Bikol, Masbateño) are a question (§16.52). |
| 9 | Email first, then the website | Partly. Open sign-up plus invite codes (§3.20–3.22). | Whether sign-up stays open or is invite-only is open (§16.48). |
| 10 | Book, then create the account | No. Today: account first (PRD J4–J5). | The proposed order: see free times without signing in, then sign up, then confirm. Owner/designer decide (§16.48). |
| 11 | Assessment fee (Brief), then the Zoom link | Partly. The link only shows for confirmed online appointments (§7.4). Online payment is out of scope (PRD §7). | The website takes no payment (`SKILL.md` §5.22). Payment before confirmation was later decided by ADR 0011 (§16.55); bookings stay pending by default (§5.16), so no link before staff confirm. How payment is recorded: §16.47. Showing the fee follows §14.5. |
| 12 | 1-hour sessions, 4 sessions (corrected to 24 by ADR 0011) | Partly. BR suggests 45 min. No idea of a "program" of sessions. | 60 min recorded as a clinic fact in BR. A **program of sessions** needs a new idea in the data model (sessions used out of the program length). Which services, what happens after the last session, and booking all at once or one by one are for the clinic/SLP (§16.46). |
| 13 | Patient records and sessions per child | **Conflicts.** §10.10 stores no clinical notes; PRD §7 puts notes and reports out of scope. | Session history (dates, attended, sessions used) fits now; a therapist sees only the appointments they delivered until §16.23 says more (API permission case 5 holds). Clinical notes, assessment results and reports are a scope change that needs owner, clinic and counsel (§16.49). |
| 14 | Forms to fill in | Only the telepractice consent and the AAC request are planned. | Which forms, online or not, and where they are kept is open (§16.53). We need her blank forms. |
| 15 | Calendar for the therapist | Yes: availability, time off, day and week view (FR-33, FR-34). | No change. Syncing to Google Calendar is open (§16.54); client names never leave the site. |

## Decision
**Part A (clinic owner's needs, accepted):**
1. The clinic serves **children and adults**. Pages, forms and booking must not assume every client is a child.
2. Launch 1 adds these pages: **Vision and Mission**, **Our Story** (the owner's Parent Coaching story), **Learning Center** (Parent Coaching and AAC topics), **Testimonials** (consented only), **Join our team** (RSLP careers).
3. The inquiry form lets a possible client share the main concern and leave **both a phone number and an email**.
4. The clinic serves clients in **Masbate, Mindoro, Batangas, Catanduanes and Laguna**, mostly online, plus face-to-face at Binondo.
5. Every new client starts with a **paid Initial Assessment** (fee: see Brief). The Zoom link is only for an appointment the clinic has confirmed. Adults' first step (§16.45) is open; payment timing was decided by ADR 0011 (payment before confirmation).
6. Sessions are **60 minutes**; the clinic works in **programs of 24 sessions** (corrected from 4 by ADR 0011; details §16.46).
7. The therapist needs a **calendar** (already planned) and a **session history per client** (own appointments only, §16.23).

**Part B (how, safe defaults now in `SKILL.md`):**
- §14.15 Inquiry form: phone and email, and who the help is for. No concern field until §16.56.
- §14.16 Careers by `mailto:` link only, nothing stored, no uploads, only PRC-registered SLPs called RSLP.
- §5.22 No payment on the website; the Join link follows §7.4. Payment timing is open (§16.55).
- §14.17 Our Story, Vision and Mission, Testimonials and articles are clinical content under §14.1.
- This amends PRD FR-09 (phone **and** email, who it is for). ADR 0005 §7 is unchanged until §16.56 is decided.

## Consequences
**Good:** the site reflects how she actually works (assessment first, Parent Coaching focus, provincial clients online). Most needs fit the current design.
**Bad:** adults, a program (24 sessions, corrected by ADR 0011) and a session history add work to the data model (DM needs a re-check). Patient records and online forms, if chosen, are the biggest privacy step in the project and push the PIA and counsel work earlier.

## Cost
No money cost for Part A and Part B. A content-editing tool (§16.50) or file storage (§16.49, §16.53) would need its own ADR with cost.

## Follow-ups
- The clinic/SLP answers §16.45–16.47 and §16.51–16.53; the owner answers §16.48–16.50 and §16.54. Records (§16.49) needs counsel too.
- Speech Therapist Advisor: update `clinical/booking-rules.md` with the clinic facts and new S-questions, and draft the concern pick-list and form list (`clinical/form-lists-draft.md`).
- Full-Stack Developer, after §16.45–16.46 are answered: data model changes for adults and programs (DM re-check).
- Designer: add the 5 new pages to the site map, and design the "see times → sign up → confirm" order for the owner to pick (§16.48).
- Testing: no code exists yet. §5.22 adds no new access rule (the link already follows §7.4, CLAUDE.md case 3). §14.15–14.17 are content rules checked by QA and `slp-content-check` at Launch 1. When §16.55 or §16.47 is decided, add API cases (no link for an unpaid appointment; a parent cannot mark paid) in that PR.

## Sources
- Clinic owner's list and flow, sent by the project owner in chat, 2026-12-04 ("this is the input from the actual therapist who will own the business"; "please write this to the rules").
- `SKILL.md` §5, §7.4, §8.16, §10.10, §14; PRD FR-01, FR-09, §7; BR §1–§2; DM 1.2.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-04 | First version | Clinic owner (needs) / Chief AI (analysis) |
| 2026-12-04 | A6 corrected to 24 sessions; payment recording and timing decided by ADR 0011 (§16.47, §16.55) | Project owner / Chief AI |
