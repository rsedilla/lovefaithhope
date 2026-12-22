# Booking requests: research comparison

**Date:** 2026-12-23. **Rule:** `SKILL.md` §13.14 (research first, public material only), §13.13 (patterns only, never text, pictures, colours or logos).

**How it was done.** Web searches for public help pages of booking tools that let a business approve a client's booking. Only the search summaries were read; the pages themselves were not opened, so every line below is "as the summary reports it" and is unverified in detail. Nothing about the clinic, its families or this project was put into a search. The ui-design-review compare tool is not connected, so no tool-made comparison exists.

| Product | What it does with a booking that waits for the business | Source |
|---|---|---|
| Square Appointments | Pending requests show under notifications on the overview and on the calendar. Each has Accept and Decline. On answering, the business picks how the client is told and may add a message. A declined request drops off the calendar. The client can cancel a pending one at any time. | https://squareup.com/help/us/en/article/8444-accept-or-decline-appointments |
| SimplyBook.me ("Approve Bookings") | A switch turns on manual approve / decline per booking. | https://help.simplybook.me/wiki/Approve_Bookings_custom_feature |
| Acuity Scheduling | No approval switch; businesses work around it with a "request" appointment type and a second "confirmed" type. | https://help.acuityscheduling.com/hc/en-us/articles/16676926555533-Manually-accept-or-decline-appointment-requests |
| SimplePractice | A Requests page with accept, decline and reschedule. Decline opens an email the practice can edit. Some summaries say a request can expire after 72 hours. | https://support.simplepractice.com/hc/en-us/articles/41929603998605-Managing-appointment-requests |
| Wix Bookings | Approval can be required for appointments (link seen in results only; not read). | https://support.wix.com/en/article/wix-bookings-requiring-approval-for-appointments |

Already in `design/staff-dashboard/research-comparison.md`: Fusion by Ensora (an "Appointment Requests" menu item with a count; pending sessions drawn on the calendar), TheraNest (a count on the calendar icon), Cliniko (no approval queue).

## Patterns taken

1. **A menu item with a count** for what waits (Fusion, TheraNest, Square). Already how this site shows AAC screening, Payment proofs and Child links.
2. **Accept and decline next to each request, in a list sorted by time** (Square, SimplePractice).
3. **Offer "another time" beside decline** (SimplePractice's reschedule). Here it links to the Move page that is already built.
4. **The waiting booking also stays visible on the calendar** (Square, Fusion). Already built: the calendar shows "Waiting for clinic".

## Patterns not taken, and why

- **A free-text message to the client on decline** (Square, SimplePractice). Free text in an email can carry health or private details; emails here are generic (`SKILL.md` §8.9, §8.10). The existing decline email (booking-emails E63) is used as it is.
- **Requests that expire by themselves** (SimplePractice, per some summaries). That is a clinic policy nobody has decided; nothing is cancelled automatically in this design. Listed as a clinic question.
- **A bottom sheet for decline** (the old screen 13 in this folder's parent). The site has since settled on a page of its own for confirm steps, so decline is a small page.

## Not checked

The help pages were not opened; the products were not used; nothing here is a claim about how they work today.
