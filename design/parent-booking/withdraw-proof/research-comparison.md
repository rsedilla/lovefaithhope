# A parent removes their own payment screenshot: research comparison

**Date:** 2026-12-23. **Rule:** `SKILL.md` §13.14 (research before the proposals, public material only), §13.13 (patterns only, never text, pictures, colours or logos).
**Design note:** `design/parent-booking/withdraw-proof.md`. **Mockup:** `mockup.html` in this folder.

## How it was done, and when

- **Order, said plainly.** The remove-screenshot page is a new screen with its own route, so §13.14 applies to it. The design note first treated it as a small change and did only a light search (two searches, summaries only) before drawing the two options. The owner picked Option 1 on the strength of that. This file was written **afterwards**, the same day, to put the research where §13.14 names it: the three pages from the light search were opened and read, and one more search and one more product page were added. Nothing found changes the option the owner picked; one finding goes against it and is recorded below (finding 5).
- **Public pages only.** No sign-up, log-in, trial, form or download. Nothing about the clinic, its families or this project was put into a search or an address.
- **No reference screenshots were taken**, so `research/` in this folder is empty.
- The ui-design-review compare tool is not connected, so no tool-made comparison exists.

## What was read

"Read" means the page was opened and read on 2026-12-23. "Summary only" means only the search result's summary was read, so the line is unverified in detail.

| # | Source | How | What it says | URL |
|---|---|---|---|---|
| 1 | Nielsen Norman Group, article on confirmation dialogs | Read | Ask for confirmation only before an action with serious results, above all one that can't be undone; asking often teaches people to press yes without reading. Name the thing and what will happen instead of a vague "are you sure". Label the buttons with the two actions, not Yes and No. Undo is the stronger safeguard where it is possible. | https://www.nngroup.com/articles/confirmation-dialog/ |
| 2 | HMRC design patterns, file upload | Read in part (the first four fifths of a long page) | Each uploaded file has a "Remove" link beside it, with hidden text naming the file for screen readers. No confirm step is described. After a removal, a polite hidden live region says the file was removed. Where focus goes afterwards is not covered in the part read. These files are removed **before** the form is sent. | https://design.tax.service.gov.uk/hmrc-design-patterns/file-upload |
| 3 | DWP design system, file upload (a contribution page) | Read | It states the need only: people want to see what they uploaded, to "remove mistakes" and to feel sure before they move on, and upload flows should keep destructive actions to a minimum. It does not describe a remove link or a confirm step; that detail is on a page that was not found. | https://design-system.dwp.gov.uk/contribute/file-upload |
| 4 | Google Classroom help, "Turn in an assignment" (the closest real product found: work already handed to someone else to check, taken back by the person who sent it) | Read (help page only; the screens need a sign-in and were not seen) | A student presses Unsubmit, then confirms. The work is then "unsubmitted" and can be turned in again. A warning says a later hand-in may be marked late. | https://support.google.com/edu/classroom/answer/6020285 |
| 5 | GitHub Primer, confirmation dialog guidelines | Summary only | A dialog is used to confirm destructive or irreversible actions without sending the person to another page. | https://next.primer.style/product/components/confirmation-dialog/guidelines |
| 6 | Cloudscape, delete with simple confirmation / with additional confirmation | Summary only | Two levels: a simple confirm, and a heavier one (typing a word) kept for deletions with serious or cascading results. | https://cloudscape.design/patterns/resource-management/delete/ |
| 7 | Government of Alberta design system, "Confirm a destructive action" | Summary only | Say clearly that the action can't be undone. | https://design.alberta.ca/examples/confirm-a-destructive-action |
| 8 | Soracom design system, "Delete content" | Summary only | Always confirm before deleting, and say what will be deleted in the title. | https://design.soracom.io/design-system/ux-patterns/delete-content/ |
| 9 | Drupal accessibility issue on a confirm step that is a page of its own | Summary only | When the confirm step is a separate page, focus starts at the top of the document, so it must be placed on purpose. | https://www.drupal.org/project/drupal/issues/2773205 |

Also opened and of no use: the Home Office design system's "Add multiple things" pattern (https://design.homeoffice.gov.uk/design-system/patterns/help-users-to/add-multiple-things), which covers adding only.

Our own site was the other reference: the My children withdraw page (ADR 0051), Cancel and Move are each a page of their own with one main button.

## Findings

1. **A confirm step is right here, and only one.** Removal can't be undone and has a cost (the removed screenshot still counts toward the 3 under the build default). That is the case sources 1, 6, 7 and 8 keep a confirm for. A second barrier such as typing a word (source 6) would be too heavy for a parent fixing their own slip.
2. **Say what is removed and what happens; name the buttons by their actions** (sources 1, 7, 8).
3. **The remove link sits beside the thing it removes and its text says what it removes** (source 2).
4. **Tell the person it happened, in a way a screen reader hears, and let them send again straight away** (sources 2 and 4).
5. **Most design systems confirm in a dialog, not on a page of its own** (sources 5, 6 and 8, summaries only). This goes against Option 1. No source was found that recommends a separate page for this.
6. **A confirm page must place focus on purpose** (source 9).
7. **Where files are removed before sending, no confirm is used** (source 2). Ours differs because the picture has already gone to the clinic.

## Which findings each option uses

| | Option 1: a confirm page (picked by the owner, 2026-12-23) | Option 2: confirm inside the payment card (not built) |
|---|---|---|
| Uses | 1, 2, 3, 4, 6. One confirm step; the heading and "What happens" list say what is removed and what follows; the buttons are "Remove screenshot" and "Keep it"; the link on the appointment reads "Remove this screenshot"; the "removed" banner takes focus and upload is offered again; the page heading takes focus on arrival. | 1, 2, 3, 4, and it is the nearer one to finding 5 (confirm in place, no page change). |
| Goes against | 5. The reason is in the design note §3: every other confirm step on this site is a page of its own, the last-screenshot warning needs room, and focus is simpler to get right on a new page than inside a card. | Our own site's pattern, and finding 6's concern in another form: focus has to be moved into the card and back. |

## Patterns not taken, and why

- **Undo in place of a confirm** (source 1 prefers it). A withdrawn screenshot is final (`SKILL.md` §5.29), so there is nothing to undo to.
- **Typing a word to confirm** (source 6). Out of scale for this action.
- **A destructive (red) button** (source 7). The brand uses no red (`SKILL.md` §13.5 to §13.7); the button is named by its action instead.
- **A "may be marked late" style warning** (source 4). Nothing here depends on a deadline; the warning that applies is the limit of 3 (PP-64, PP-65).

## Not seen, not checked

- No product was found, on public pages, that lets a customer take back a **payment proof** they sent to a business. Bank, e-wallet and clinic portals show this only after sign-in. Source 4 is the nearest job found, and it is a school product, not a payment one.
- Google Classroom's screens were not seen, only its help page; the wording of its confirm step is unknown.
- Sources 5 to 9 are search summaries; the pages were not opened.
- The last fifth of the HMRC page was not read.
- The DWP page that holds its remove pattern was not found.
- Nothing here is a claim about how any of these products works today.
