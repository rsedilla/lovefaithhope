# EMC look for Love Faith Hope: research and comparison

Date: 2026-12-09. Follows `SKILL.md` §13.14 (research before proposals) and §13.13 (patterns only).

## How this was done
- **The reference ("EMC")** is a home-visit physiotherapy site the project owner gave us as local files (screenshots `01-home.png` … `12-patient-portal.png` and its source code). It is not a public product, so it is cited by description, not URL (allowed by ADR 0028, `SKILL.md` §13.14). Its screenshots hold a real person's photo, name, licence number and phone number, so **none of them were copied into this repository**. The side-by-side boards redraw the EMC layout as a grey wireframe instead: no EMC text, colours, photos or personal data (§13.13, §13.14 last point).
- **Measured from its code:** background `#101923`, purple `#8B5CF6`, pink `#E879F9`, radius 20 px / 32 px, an 800-weight display face, pill buttons, letter-spaced capital labels, a purple admin sidebar. Its white-on-pink button end (about 2.5:1) and violet labels on navy (about 4.1:1) fail WCAG AA for normal text. We copy none of these colours (§13.13).
- **Our current screens:** `design/launch-1/` (home A and the request form, chosen 2026-12-05), `design/staff-dashboard/` (Home A, Menu A, Clients, chosen 2026-12-08), `design/payment-proof/` (approval list), `design/app-shell/` (parent portal).
- **Published practice** (public pages only, no sign-ups), cited below.

## Sources
1. Baymard Institute, progress indicators: https://baymard.com/blog/progress-indicator-ui-ux
2. W3C WAI tutorial, multi-page forms: https://www.w3.org/WAI/tutorials/forms/multi-page/
3. GOV.UK Design System, question pages (progress indicator optional, only if research supports it): https://design-system.service.gov.uk/patterns/question-pages
4. GDS user research blog, form structure: https://userresearch.blog.gov.uk/2015/08/13/no-more-accordions-how-to-choose-a-form-structure/
5. Ontario Design System, step indicator (only for linear forms): https://designsystem.ontario.ca/components/detail/step-indicator.html
6. UXPin, progress trackers (compact "Step 2 of 5" on mobile): https://www.uxpin.com/studio/blog/design-progress-trackers/
7. Nielsen Norman Group, dark mode vs light mode: https://www.nngroup.com/articles/dark-mode/
8. Stanford UIT accessibility, all caps: https://uit.stanford.edu/accessibility/learn-about/typography/all-caps
9. NN/g, glanceable fonts (caps help only at very small sizes): https://www.nngroup.com/articles/glanceable-fonts/
10. Jane App guide, patient profile dashboard (metric tiles at the top of a record): https://jane.app/guide/patient-profile-dashboard
11. Cliniko, reporting and finance (money totals come from invoices the system records): https://cliniko.com/features/reporting and https://www.cliniko.com/features/transactions/

## What most products and guides agree on
- A step indicator helps when the form is **linear** and the step count is fixed; it must name every step, including review, and not rely on colour alone (1, 5). GOV.UK keeps it optional and notes users often ignore it (3, 4), so it must be light, not a second form.
- On phones, use a compact "Step 1 of 3" plus a bar instead of a full list (6).
- Light mode reads better for most people, especially small text; dark mode is a preference worth offering, not a readability win (7).
- All-caps text is harder to read except in very short labels (8, 9).
- Clinic tools put summary tiles above a list (10); money totals exist only where the system records invoices and amounts (11). **LFH records no amounts** (§5.24).

## Pattern 1: request form with a progress panel (EMC `03-booking.png`)
| | |
|---|---|
| **Our current** | `design/launch-1` request form: one long page (safety box, who, age, service, mode, name, mobile, email, optional message, consent, Send). No steps. |
| **EMC** | Big centred heading with a gradient word. Left card: "process" label, % bar, 3 steps (Patient, Schedule, Review), a note. Right card: 2-column fields (first/last name, email, phone), a "primary concern" list and an optional **medical history** box, full-width Continue. |
| **Proposal (all options)** | Same two-card layout. Left: "Your request", "Step 1 of 3", a bar, then **Who it's for → Your details → Review and send**, and a note "Sent by email to the clinic. Not stored on this website." plus "fees follow by email". Right: safety box first, then step 1 (who, age, service, online or face-to-face) as large tap cards, "Continue to your details". Phone: the left card shrinks to "Step 1 of 3", the bar and "Next: Your details" (6). |
| **Kept from EMC** | Two-card layout, step list with icons, a bar, big rounded form card, full-width pill button. |
| **Changed, and why** | No medical-history box and no concern list (§14.12, §14.15, §1.2). Same fields as today, only split into steps. "Step 1 of 3" in words next to the bar, not only a % (1, colour-only rule §1.7). The review step is named (1). Safety box stays above every field (`clinical/form-lists-draft.md`, §14.8). EMC's "Schedule" step belongs to the Launch 2 portal booking, which is not designed yet. Field labels are sentence case, not EMC's spaced capitals (8). |
| **Risk** | Splitting adds two taps. Kept small: 4 questions, 3 questions, then review. GOV.UK research says steps help only when each page is short (3, 4); ours are. |

## Pattern 2: staff home with tiles, month calendar and today's schedule (EMC `06-admin-dashboard.png`)
| | |
|---|---|
| **Our current** | Chosen Home A (owner, 2026-12-08): next-session card, Morning/Afternoon list with a "Now" line, "Needs you" with 5 queues on the right, Menu A. No month view: "the calendar is not drawn twice" (`design/staff-dashboard/notes.md` §2). |
| **EMC** | Purple sidebar, 4 tiles (scheduled visits, pending bookings, **confirmed revenue in pesos**, total patients), a large month calendar, "Today's schedule" card. |
| **Proposal (all options)** | Coloured sidebar with Menu A unchanged. 4 tiles: **Sessions today** (with "2 waiting for payment"), **Booking requests**, **Payment proofs**, and **Also waiting** (AAC screening, Child links, Emails not sent, each a 44 px row). Month on the left with a neutral dot for "has sessions" plus a text key; next session and today's schedule on the right. Phone order keeps the owner's O3: next session, tiles, the day, then the month. |
| **Kept from EMC** | Tiles on top, month plus day side by side, coloured sidebar, big numbers. |
| **Changed, and why** | No revenue tile: no amounts are stored (§5.24) and fees are not public (§14.5). No "total patients" tile: it is not something she acts on; every tile opens a queue. All five queues of Home A stay one tap away. Dots are one neutral colour with "has sessions" in each day's accessible name, never a status colour (§13.5, §1.7). |
| **Note for the owner** | Adding a month view reverses the "not drawn twice" choice in Home A. That is the owner's call; it is drawn because the owner approved this pattern. |

## Pattern 3: payment summary tiles above the list (EMC `09-admin-payment.png`)
| | |
|---|---|
| **Our current** | `design/payment-proof` approval list: tabs Waiting / Approved / Rejected, rows grouped by appointment day, soonest first, a Review button. |
| **EMC** | Tiles **Collected ₱**, **Outstanding ₱**, **Sessions billed**; then a table with an editable amount field and a green/orange "Unpaid" tag. |
| **Proposal (all options)** | Three count tiles: **To review**, **Waiting for payment** (booked, no proof sent yet), **Approved this month**. A line says "Counts only: the site stores no payment amounts". Then our tabs and the soonest-first list. |
| **Kept from EMC** | Summary tiles above the list, capital column labels, big rounded table card. |
| **Changed, and why** | No peso totals and no amount field: the proof has no amount field and the site takes no payment (§5.22, §5.24); fee amounts live only in a server setting (§14.5). Status is icon plus word in neutral tokens, never green/orange (§13.5 to §13.7). Rows show no image, file name or reference number (§5.26, §5.27). |
| **Open** | If the clinic wants peso totals, that needs a new decision (where the amount comes from, who sees it); flagged `OWNER + CLINIC QUESTION`. |

## Pattern 4: client cards with "View history" (EMC `10-admin-patients.png`)
| | |
|---|---|
| **Our current** | Clients screen 41: search by name, Active/Inactive tabs, one row per client (name and age, parents, next session, status only when not confirmed). |
| **EMC** | Card grid: Active pill, visit count, patient name, **condition**, **phone number**, patient ID, "View history". |
| **Proposal (all options)** | Card grid: session count ("Session 8 of 24" or "No sessions yet"), status only when not confirmed (icon plus word), name and age, parent, next session, "View history" (opens screen 45). The whole card opens the client (screen 42); "View history" is its own link above it. Search keeps its visible label. |
| **Kept from EMC** | Cards, a count in the corner, "View history" at the foot. |
| **Changed, and why** | No condition or diagnosis (§10.10, §14.12, §16.49). No phone on the card: phones are read only through "Show phone number", which writes an access-log row (DM F10). No "Active" pill on every card: status shows only when it isn't the usual (Home A minimalist rule; §13.6). "Session N of 24" is flagged `NEEDS SLP APPROVAL` (§5.28, §16.46). |
| **Trade-off** | Cards show fewer clients per screen than rows. Fine at 13 clients; with many more, rows scan faster. |

## Overall style (public site, sign-in, portal)
| | Our brand today | EMC | Option A | Option B | Option C |
|---|---|---|---|---|---|
| Background | Cream `#FBF7F2` | Navy `#101923` with purple glows | Deep navy `#0F1C25` from our navy, sage and peach glows | Cream | Cream; dark hero band and dark staff screens |
| Primary button | Deep sage `#4A6463`, white text | Purple-to-pink gradient pill, white text | Sage-mist to peach gradient pill, **dark** text (9.1:1) | Deep sage pill, white text (6.4:1) | B on the public site, A on staff screens |
| Headings | Quicksand 700 | Heavy 800 sans, one gradient word | Nunito 900, gradient words (mist to peach) | Nunito 900, gradient words (deep sage to dark peach) | as A / B |
| Cards | 16 px radius, light border | 20 to 32 px radius, glassy | 24 to 28 px radius, solid surfaces (no blur, for slow phones, §13.9) | same, white | same |
| Labels | Sentence case | Spaced capitals everywhere | Spaced capitals only for short card labels; form labels sentence case (8, 9) | same | same |
| Sidebar | White | Purple | Dark teal `#14303A` | Deep sage `#4A6463` (Brand) | Dark teal |

Which findings each option uses: all three use findings 1, 2, 5 and 6 (steps), 10 and 11 (tiles, no money). B and C's light public pages follow finding 7 (light reads better for parents on phones in daylight). A follows the client's preference for the dark look and keeps every contrast pair at AA or better; C keeps the dark look where the clinic owner works all day and the light look where anxious parents read.
