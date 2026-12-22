# ADR 0055: A parent changes their own name and phone; the clinic corrects a relationship or ends a wrong link

- **Status:** Accepted (project owner, 2026-12-22: "Build Option B"; "Yes, ask password"; "No password"; "Yes, send notice"; "Yes, show the date"; "Yes, stop them"; "Yes, check again"; "Yes, allow it"; "No undo"; "Change only"). Decisions 11 to 15 are the Chief AI's, and the project owner may change them. What a parent sees when a link ends, whether anyone is told, how the clinic checks a changed phone, the "Custody changed" reason and the wording are open (§16.90).
- **Changes:** `SKILL.md` §3.17, new §3.24, new §8.25, new §16.90; CLAUDE.md API permission case 3; `clinic-questions.md` items 91 to 95. Follows ADR 0054 Decision 6 and its follow-up. To be built in the same change: a migration (a definer function for the relationship fix, a link check before any notice is sent) and `db/data-model.md`.
- **Date:** 2026-12-22
- **Deciders:** Project owner; Chief AI as marked.

## Context
- ADR 0054 Decision 6 says a contact with an account changes their own name, phone and email, but no portal page or API lets them change the name or phone. The email change has an API but no portal page.
- No login may change a link's relationship (migration 0037, DM 4.6), so a wrong relationship can't be fixed, and no page ends a wrong link.
- **An ended link does not stop booking emails.** A seat keeps its contact, and `lfh.meeting_link_for_notification()` checks the seat and the appointment, not the link. A reminder with the Zoom link could reach a person who is no longer linked to the child.
- The clinic checks a parent's identity by calling the number on record (§16.84), so that number must not change silently.

## Options considered
| Option | Good | Bad |
|---|---|---|
| A. Edit in place | Fastest; one form and two dialogs | Anyone holding a signed-in phone can change the number the clinic trusts, and nobody knows |
| **B. One change at a time, with a check (chosen)** | The phone change asks for the password; a notice email; one page per link shows everything before a fix | More pages; a migration for the relationship fix |
| C. End and add again | Fewest database changes | A one-word relationship fix ends a parent's access until they ask again (§3.22) |

## Decision
1. **Option B.** On Account, Name, Phone and Email each have their own "Change". The clinic opens one page per link (relationship, who linked and when, the identity check, the phone, the sessions booked with that person) and corrects the relationship there or ends the link on a confirm page.
2. **A phone change asks for the current password.** A wrong password counts toward the §3.18 limit.
3. **A name change does not ask for the password.**
4. **A name or phone change emails a notice** to the account address, with no old or new value in it. Wording `NEEDS CLINIC APPROVAL`.
5. **The clinic sees "Changed by the parent on {date}"** next to a phone the parent changed, and in the identity-check box when linking.
6. **An ended link stops every email and push to that person about that client**, enforced in the database before a notice is sent, including for a session still booked with them as the contact. The answer to that person's own link request (§3.23) is about the request, not the client, and still goes. That session stays booked and is flagged on the client's page until the clinic cancels it or books it again with the right contact; its cancellation email does not go to the person whose link ended.
7. **Correcting the relationship of a contact with an account** needs the identity check ticked again, recorded with who and when. The change log keeps the old relationship.
8. **The clinic may end a client's last link.** The confirm page says she can't book for the client until she adds a contact.
9. **No undo.** Linking the same person again uses the usual routes: an invite for a family with no account, or the parent's request and a direct link for one with an account (§3.22).
10. **A phone can be changed, not removed,** on this page. Removing it is a request to the clinic.
11. **Who may fix a link:** a coordinator or admin (the clinic owner in Launch 2, §4.23), for a confirmed link only; a waiting request stays in Child links. Ending a link needs a reason from a fixed list, with no free text. An ended link stays on the client's page as "Ended", with who, when and why; nothing is deleted (§4.20, §12.13). Ending a link never disables an account (§16.14). (Chief AI)
12. **"The client" is never a relationship to correct to or from:** an adult who is their own contact (ADR 0054 Decision 11) can only have that link ended. (Chief AI)
13. **One name.** A parent's name change updates both the contact record the clinic sees and the account's display name. For an adult who is their own contact, the portal does not offer a name change; it says to ask the clinic, and the clinic corrects the client's and the contact's name together, so the same-name rule of ADR 0054 Decision 11 keeps holding. (Chief AI)
14. **Ending a link withdraws that person's waiting AAC screening requests for that client** (§5.32), as erasing a contact already does. (Chief AI)
15. **The email change gets its portal page** in the same change, beside Name and Phone, using the existing API and §3.17. (Chief AI)

## Consequences
- **Good:** a parent fixes their own details without calling; a wrong person stops seeing a child and stops getting emails about them, and the history stays.
- **Bad / accepted:** a session booked with the wrong contact needs a cancel and a new booking (a seat's contact can't be re-pointed). A parent whose link ends is not told why until the clinic answers K1 and K2.
- **Before the live site:** the clinic answers §16.90 (counsel for K1, K2 and K4).
- **Tests owed:** through the API: only the signed-in parent changes their own name and phone, and a phone change with a wrong password fails and counts toward §3.18; a therapist and a parent can't correct or end a link (case 10); a retry with the same `Idempotency-Key` changes once; a parent whose link ended gets "not found" for that child (case 1). Directly against the database: the relationship of a contact with an account can't be changed without the check; nothing changes to or from "the client"; an ended link is never deleted; no email, push or Zoom link is queued or sent to a person whose link to that client has ended, also tested against `lfh.meeting_link_for_notification()` (case 3).

## Cost
₱0. No new service or library.

## Follow-ups / open questions
- `SKILL.md` §16.90; `clinic-questions.md` items 91 to 95. Related: §16.14, §16.28, §16.84.
- Not in this change: the "Emails not sent" page (later), and a family with no email (item 89).

## Sources
- `design/account-details-and-links/options.md`, `research-comparison.md`, `mockup.html`, `screens/`; migrations 0007, 0037.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-22 | First version | Chief AI / project owner |
| 2026-12-23 | Decision 6: a link request's own answer still goes; §16.90 K1 default set to the nameless note My children already shows (ADR 0051); build notes | Chief AI |
