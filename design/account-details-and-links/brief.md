# Design brief: account details and contact links

Status: options round, 2026-12-22. Nothing here is approved or built. Related: ADR 0054 "Follow-ups"; `SKILL.md` §3.17, §3.22, §3.23, §5.34; `research-comparison.md`; `options.md`; `mockup.html`.

## 1. Context
ADR 0054 lets the clinic correct the details of a contact with **no** account, and says a contact **with** an account changes their own name and phone (Decision 6). No page does that yet. No page corrects a wrong relationship or ends a contact's link to a client either. Both are owed before accounts open on the live site, because a wrong link shows a child's name and sessions to the wrong person.

## 2. Who we design for
- **Parent with a portal account** (Parent A, Ana Reyes; Parent B, Ben Cruz). Budget Android phone, mobile data, often in a hurry. Wants to fix a typo in their name, or a new number, without calling.
- **Clinic owner as coordinator** (Launch 2, §4.23), on a laptop at the clinic or on her phone after a call. Needs to fix a mistake fast and be sure the wrong person stops seeing the child, without losing history.

## 3. Design goals
- Parent: correct name or phone in under a minute, on a 375 px screen, without help.
- Clinic: one place that says who a contact is to the client, since when, who linked them, and what they can see, with a clear, named way to correct or end it.
- Ending a link reads as **ending**, never deleting: the history stays visible (§4.20, §12.13).
- Tone: calm, plain, no blame. No red (§13.7).

## 4. Platform
Web, phone first (360–430 px). Staff screens also at 1366 px. Static pages that call `/api/v1` (§2.3, §2.4).

## 5. Brand and components
`design/brand/brand.md` tokens; components and wording style reused from `design/add-family/`, `design/clients-history/`, `design/staff-dashboard/` (cards, radio tiles, status boxes, sheets, flags).

## 6. Screens in scope
- Parent "Account": Your details (name, phone; email shown with its own Change, flow already set by §3.17), change pages or form, saving, saved, errors, too many tries, not sure it saved, loading.
- Staff client page: Family section with the actions; an Ended links list.
- Staff link page (option B), correct relationship, end the link (confirm step), saved, errors, "changed meanwhile", loading, not allowed (therapist).
- What Parent B sees after his link ends.

## 7. Accessibility
WCAG 2.2 AA (§13.1); 44 px targets (§13.4); visible focus; errors tied to fields with a summary; status as icon + word (§13.6); focus moves to the heading, the dialog title or the message box.

## 8. Out of scope
The email change flow itself (§3.17; separate page), disabling a parent account (§16.14), answering child requests (Child links), merging duplicate people, the notice email's final wording (clinic).

## 9. Assumptions (no owner questions mid-task)
1. The parent's "name" is the contact name the clinic sees (`guardian.full_name`). How it relates to the account display name is for the Chief AI and the developer (options.md §6).
2. Only **confirmed** links are corrected or ended here. A waiting request stays in Child links.
3. "The client" (an adult who is their own contact) is never corrected to another relationship, or the other way, because ADR 0054 Decision 11 ties it to the client's name.
4. No SMS is possible (§1.4), so a phone change can't be checked with a text code.
5. Made-up people only: Ana Reyes (Parent A) and Lia Reyes (A1); Ben Cruz (Parent B) and Migo Cruz (B1); Nilo Santos (an adult client); staff "Liza T. (sample)".

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-22 | First version | UI/UX & Content Designer |
