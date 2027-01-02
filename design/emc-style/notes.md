# EMC-style options: notes

Status: **Option B chosen by the owner (2026-12-09, via the Chief AI).** Home now has a hero carousel and a Parent stories (testimonials) section; see the two sections below. Spec: `spec-option-b.md`. Design only. Nothing here is approved by the clinic or the SLP, and nothing is built. Brief and assumptions: `brief.md`. Research: `research-comparison.md`.

## DECISION FLAG (read first)
- **Option A, and any change to our brand colours, is a brand decision for the project owner and the clinic owner.** `SKILL.md` §13.2 fixes the button colour (deep sage `#4A6463`, white text) and body text (navy `#315166`), and §13.3 limits peach and sage. Option A replaces both (gradient pill buttons with dark text, light text on a dark page). Before anyone builds A, the Chief AI needs **a decision record in `decisions/` plus edits to `SKILL.md` §13.2/§13.3 and `design/brand/brand.md`** in the same change (CLAUDE.md "Source of truth").
- **Option C** changes the brand for the staff screens and the home hero in the same way, so it needs the same decision record.
- **Option B** keeps our brand colours and the §13.2 button. It changes type (Nunito 900 headings instead of Quicksand 700) and shapes (pill buttons, bigger radius, a deep-sage sidebar). That is a design change inside the brand; the Chief AI should still note the new heading font in `brand.md` (it lists Nunito as a candidate already).
- **EMC's own purple and pink are not used in any option.** `SKILL.md` §13.13 forbids copying a reference's colours. If the clinic wants EMC's exact colours, that is a change to §13.13 itself and needs its own decision record; I would advise against it (the clinic's logo colours are its identity, and EMC's pink button fails contrast).
- **Pattern 2 reverses part of Home A** (chosen 2026-12-08): Home A deliberately had no month view. The owner approved the EMC pattern, so it is drawn. **Confirmed by the owner, 2026-12-09** (F2 in `spec-option-b.md`).

## Files
- `mockup.html`: one clickable file holding all three options. A bar at the top switches option and screen. Links inside the screens work (Request, Sign in, Payment proofs tile, menu items).
- `option-a.html`, `option-b.html`, `option-c.html`: open the shared file on that option (one file per option, as asked; they share one codebase so the three can't drift apart).
- `screens/`: see "Screenshots" below.

## The options
**A. Close to EMC (dark, our colours).** Every screen dark: deep navy page built from our navy, soft sage and peach glows, Nunito 900 headings with the last words in a mist-to-peach gradient, gradient pill buttons with dark text, dark-teal sidebar with a gradient active item. Closest to what the client liked.
- Changes from our brand: dark background instead of cream; text becomes light; buttons become a gradient with dark text; peach becomes a label and focus colour on dark (allowed by contrast, but outside §13.3 as written).
- Watch out: dark pages read worse in daylight for most people (research source 7). Parents read our pages on phones, often outside.

**B. EMC layouts, our light brand.** The four patterns, EMC's heavy headings, pills, big rounded cards, spaced capital labels on cards, and a coloured (deep sage) sidebar, all in our cream, navy, sage and peach. Gradient words run deep sage to dark peach.
- Changes from our brand: heading font Nunito 900; pill buttons; card radius 24 to 28 px; staff and parent sidebar becomes deep sage instead of white.

**C. Hybrid.** B on the public site, sign-in, request form and parent portal, with A's dark band behind the home hero (the first thing a visitor sees). The staff screens (Today, Payment proofs, Clients) are dark like A, because the clinic owner works there all day and liked EMC's admin look.
- Changes from our brand: as B, plus the dark hero and dark staff screens (as A).

## Hero carousel (Option B home)
The images on the right of the hero are now a carousel. The **heading, "Request an assessment" button, Messenger link, facts row and the therapist photo + PRC card stay fixed outside it**, so the main action and the trust facts never move or rotate away (§13 design rule 2).

**Slides (4), all placeholder drawings; no real photos, no stock people posing as the clinic:**

| # | Caption (on screen) | Drawing now | Photo the clinic must supply | Proposed alt text for the real photo | Flags |
|---|---|---|---|---|---|
| 1 | Face-to-face sessions at our clinic in Binondo, Manila | Therapy room: table, small chairs, toy shelf | The real therapy room, **no clients in frame** | "Our therapy room in Binondo: a small table, child-size chairs and a shelf of toys." (adjust to the photo) | NEEDS CLINIC APPROVAL |
| 2 | Online sessions by Zoom, from home | Laptop with two people on a video call | A staged online session with staff or consenting adults; no child's face unless written consent | "A therapist on a Zoom call with a parent." (adjust) | NEEDS CLINIC APPROVAL |
| 3 | Parent Coaching: parents learn ways to help at home | The existing family drawing | Keep the drawing, or a real family photo **only with written consent** (`clinical/form-lists-draft.md` item 10) | Describe the people and the activity, no names | NEEDS SLP APPROVAL (new caption) + consent |
| 4 | AAC: other ways to communicate, for children and adults | Tablet with a grid of picture buttons | A photo of an AAC device or board used at the clinic, no client's face | "A tablet showing a grid of picture buttons used for communication." | NEEDS SLP APPROVAL (new caption) + NEEDS CLINIC APPROVAL |

- Captions repeat facts already on the page (modes, Binondo, services and who they're for). Captions 3 and 4 are new wording, so they are marked NEEDS SLP APPROVAL. No outcomes, guarantees or numbers.
- The therapist photo is **not** a slide: it stays in the fixed card, because trust facts on the first screen must not rotate away.
- Photo specs for the clinic: landscape 4:3 (shown about 520 × 400), at least 1040 px wide; we serve WebP/AVIF at about 80 KB or less per slide (slow phones). Only slide 1 loads at first; slides 2 to 4 load lazily.

**Behaviour**
- Previous and Next buttons (48 px circles), plus one dot button per slide (44 × 44 px tap area; the current dot is a filled pill). A visible "1 of 4" counter. On phones you can swipe left or right (40 px threshold); the buttons still work.
- **Auto-advance: OFF (my recommendation).**
  - Parents read this while anxious, often with a child on their lap. Moving content pulls attention from the heading and the button.
  - Usability research finds that carousel slides after the first get little attention, so auto-advancing adds motion without adding reach.
  - On slow phones, rotating pulls in images the visitor never asked for.
  - It avoids WCAG 2.2.2 risk altogether.
  - Slide 1 carries the most important fact (a real clinic in Binondo).
- If the clinic still wants it on, the mockup shows how it would work (the "Hero auto-advance" button in the mockup bar):
  - one slide every 7 seconds;
  - a visible **Pause slides / Play slides** button with icon and word (2.2.2);
  - it pauses while the pointer is over the carousel or keyboard focus is inside it, and while the tab is hidden;
  - it stops for good once the visitor uses Previous, Next or a dot;
  - it never runs with `prefers-reduced-motion: reduce`, which also turns the slide animation off.

**Accessibility (WCAG 2.2 AA)**
- Markup follows the WAI-ARIA APG carousel pattern:
  - the carousel is a `section` with `aria-roledescription="carousel"` and the label "Pictures of the clinic and our services";
  - each slide is `role="group"`, `aria-roledescription="slide"`, labelled "1 of 4" to "4 of 4";
  - each image is `role="img"` with its alt text.
- Hidden slides get `aria-hidden="true"` and `inert`. The slides hold no links, so the tab order is just Pause (if shown), Previous, the 4 dots, Next.
- Buttons are labelled "Previous slide", "Next slide" and "Slide 2 of 4". The current dot has `aria-current="true"`.
- **Announcements:** the slide area is `aria-live="polite"` only while the visitor drives it. During auto-advance it is `aria-live="off"`, so screen readers aren't interrupted.
- Focus: all controls are native buttons with the 3 px focus ring.
- Contrast (non-text needs at least 3:1):
  - Previous/Next border `#4A6463` on white: 6.4:1.
  - Empty dot border sage teal `#647E7D` on white: 4.4:1. Current dot `#4A6463`: 6.4:1.
  - "Photo to be supplied" tag `#9A5F22` on white: 5.2:1. Caption navy `#315166` on white: 8.4:1.
- No horizontal scroll at 390 px (checked with a script on every element; the overflow-hidden slide track is the only wide box).

## Parent stories (testimonials), Option B home
Rules: `SKILL.md` §1.8, §14.6, §14.17, §16.51; PRD FR-06, FR-07a; ADR 0010 row 6; `clinical/form-lists-draft.md` item 10.
- **Sample layout only.** The three cards hold bracketed placeholders ("[Parent's own words, with written consent…]", "[First name or initials]", "Parent"). None reads as a real quote. The section carries four flags: SAMPLE LAYOUT, NEEDS CLINIC APPROVAL, NEEDS SLP APPROVAL (§14.17), PRC ethics check and consent form first (§16.51).
- **Attribution: first name or initials plus "Parent", nothing else.** I did **not** use "Parent of a 4-year-old": §16.51 says no child's details, and a child's age is a child detail. The avatar is an initials circle; there are no photos of parents or children. A photo would need its own written consent (form item 10) and an owner decision.
- No star ratings, scores, counts or "100% happy parents". No service name on the card either, because naming a service can reveal health information about the family.
- Layout: a static row of 3 cards on desktop, stacked on phones. **There is no slider**, so no carousel rules apply.
- **Where the full Testimonials page links from:**
  - "Read more parent stories" under the cards (only when there are more than 3 stories);
  - "Parent stories" in the footer Pages list;
  - later, the "About us" menu (FR-07a page).
- **Hidden when empty (FR-06: none at launch unless provided):**
  - with zero approved stories, the whole section is left out of the page, along with the footer link, the menu item and the Testimonials page itself (it returns 404 / is not in the sitemap);
  - there is no "No reviews yet" text and no empty box;
  - the services section then runs straight into the footer;
  - try it with the "Parent stories present" button in the mockup bar.
- Each story needs: signed consent (form item 10, can be withdrawn; on withdrawal it is taken down), the parent's approval of the exact words, and SLP sign-off (§14.17). It must not confirm anything clinical about the child.
- Contrast:
  - placeholder text navy `#315166` on white: 8.4:1;
  - quote mark and flags dark peach `#9A5F22` on white: 5.2:1;
  - initials navy on mist `#C7D8DA`: 5.7:1.

## My recommendation (before the owner chose B)
**Option C**, with **B** as the safe fallback.
- C gives the clinic the EMC feel where it is most visible to them (the home hero and their own dashboard) and keeps the light, easier-to-read look where anxious parents read and fill in forms.
- B needs no brand decision record, only a font note, so it can be specced at once.
- A is buildable and passes AA, but it puts every parent on a dark page, against the light-mode reading evidence, and it needs the biggest brand change.

## Contrast check (WCAG 2.2 AA; computed from the hex values, sRGB relative luminance)
AA needs 4.5:1 for body text and labels, 3:1 for large text (24 px, or 19 px bold), and 3:1 for control borders and focus rings (1.4.11).

**Light tokens (Option B; also C's public pages)**: Brand colours only, since the Guardian review of 2026-12-09 (§13.2, §13.7).

Six earlier off-Brand text tokens were mapped back to Brand colours, and every pair still passes AA:

| Was | Now |
|---|---|
| heading `#24404F`, muted `#4A5F6E` | navy |
| chip `#80501C` on `#FBEBD8` | navy on peach |
| safety box `#5E3A12` on `#FBEBD8` | navy on blush |
| sidebar `#E7EFEE` on `#3B5150` | white on deep sage |
| input border `#7C8E99` | sage teal |
| `#3B5150` on `#E6EEED` | navy on mist |
| `#F4EFE8` / `#E2DBD0` | cream / mist |

Error text is dark peach (§13.7).

| Pair | Ratio | Use |
|---|---|---|
| Navy `#315166` on white / cream `#FBF7F2` | 8.4 / 7.8 | body text, headings, secondary lines (hierarchy by size and weight) |
| White on deep sage `#4A6463` | 6.4 | primary buttons, active tab, today in the calendar, sidebar menu text |
| Deep sage `#4A6463` on white / cream | 6.4 / 6.0 | links, outlined buttons, gradient start |
| Dark peach `#9A5F22` on white / cream | 5.2 / 4.9 | small capital labels, gradient end, flags, error messages |
| Navy on mist `#C7D8DA` | 5.7 | neutral chip ("Waiting for clinic", "Online", "Linked"), tile icons, initials, tonal button |
| Navy on peach `#E9BA84` | 4.7 | attention chip ("Waiting for payment") |
| Navy on blush `#F0DBD8` | 6.3 | safety box text and its flag (dark peach on blush is 3.9, so it is not used there) |
| Navy on cream (active menu item) | 7.8 | current page |
| Sage teal `#647E7D` border on white / cream | 4.4 / 4.1 | fields, tap cards, empty carousel dot (1.4.11 needs 3) |
| Focus ring navy on cream | 7.8 | 3 px outline, 3 px offset |
| Sidebar focus ring peach `#E9BA84` on deep sage | 3.6 | menu focus |

**Needs owner decision: extend Brand safe pairs.** None. Every Option B pair now uses a Brand colour. Only the wordmark (logo colours) and the placeholder drawings (illustration tints, to be replaced by photos) use other values, and neither is text or UI.

**Dark tokens (A; C hero and staff screens; not chosen, kept for the record)**
| Pair | Ratio | Use |
|---|---|---|
| Text `#E6EDEF` on page `#0F1C25` / card `#172A35` / inner `#1E3542` | 14.6 / 12.5 / 10.8 | body text |
| Muted `#B9CBD0` on page / card / inner | 10.3 / 8.8 / 7.6 | secondary lines, hints |
| Peach `#E9BA84` on card / inner | 8.3 / 7.2 | small capital labels, flags |
| Link `#9DC3C0` on card / page | 7.8 / 9.1 | links, icons |
| Dark `#0F1C25` on gradient `#9DC3C0` → `#E9BA84` | 9.1 to 9.7 | primary buttons, active menu item, today in the calendar |
| `#CFE3E1` on the neutral chip (≈ `#2C424B`) | 7.9 | neutral chip |
| `#F2CFA4` on the attention chip (≈ `#394142`) | 7.1 | "Waiting for payment" |
| `#CFE0DF` on sidebar `#14303A` | 10.2 | menu |
| Input border `#5E7783` on field `#0F1C25` / card | 3.7 / 3.1 | fields, tap cards |
| Secondary button border `#7E97A0` on card | 4.8 | outlined buttons, tabs, calendar arrows |
| Focus ring peach on page / card | 9.7 / 8.3 | 3 px outline |
| Sidebar focus ring `#F2CFA4` on `#14303A` | 9.6 | menu focus |

- Gradient headings: the weakest stop is dark peach on cream, 4.9:1 (light) and sage-mist on navy, 9.1:1 (dark), above the 3:1 for large text. In forced-colours mode the gradient is turned off and the text uses the system colour.
- The wordmark keeps the logo colours (Love, Faith, Hope); logotypes are exempt from 1.4.3. Final logo files are still missing (`brand.md`).
- **EMC itself** fails here: white on its pink button end (`#E879F9`) is about 2.5:1, and its violet labels (`#8B5CF6`) on its navy are about 4.1:1, under 4.5:1. None of that is reused.

## Other checks done on the rendered screens (Playwright, 1440 px and 390 px)
- **No horizontal scroll** on any of the 21 screens at 390 px (a script compared every element's right edge to the screen; three issues found and fixed: a long flag, the sign-in header, the home facts row).
- **Targets:** every link, button and field is at least 44 px tall (`.btn-sm` 44, buttons 52, menu rows 46, calendar days at least 44 wide × 46 tall on phones down to 360 px (44.9 px wide at 360, 49 at 390; the card uses 6 px side padding and no gap between days), "Also waiting" rows 44). The only controls under 24 px are the 22 px radio dots, which sit inside 60 px tap-card labels, so the target is the whole card (§13.4).
- **Focus:** a 3 px outline with 3 px offset on everything (navy on light, peach on dark, Brand peach inside the deep-sage sidebar (3.6:1)). Cards that are links show the ring on the whole card. Not checked by pressing Tab in this session (no keyboard tool); the developer's PR must state it (CLAUDE.md Definition of Done).
- **Sign-in allows paste and password managers** (§3.3): `type="email"` with `autocomplete="username"`, `type="password"` with `autocomplete="current-password"`, no paste blocking, a "Show" toggle (`aria-pressed`), and the hint "You can paste your password or use a password manager."
- **Status = icon + word**, two neutral tokens only, no red or green anywhere (§1.7, §13.5 to §13.7).
- **Text sizes:** body and secondary lines 16 px or more; short labels (capital card labels 13 px, chips 14 px) per §13.4 / ADR 0024. The mockup's dashed approval flags are 11 px annotations, not product text.
- **Slow phones** (§13.9): solid card colours (no backdrop blur), two web fonts (Lexend, Nunito 800/900), illustration as inline SVG, no photos.
- **One primary action per screen** (agent rule 1): home "Request an assessment" (+ Messenger text link), request form "Continue", portal "Upload payment proof" ("Book another session" is outlined), payments "Review" per row. On the request page the phone bar is Messenger + Call, both outlined, so it doesn't compete with Continue.

## Content and privacy checks
- **Nothing copied from EMC:** no text, numbers ("500+", "15+ yrs", "100%"), photos, names, licence numbers or phone numbers. The home "stats" row became three facts with no numbers: "Online or face-to-face", "Binondo, Manila / By appointment only", "Fees by email / After you send a request".
- **Synthetic data only** (§1.3): Parent A to K, Child A1 to K1, Therapist 1 (sample), `parent.a@example.invalid`. The clinic's own name, address and phone appear as on the current public mockups.
- **No health questions** on the request form: the fields are exactly today's (§14.12, §14.15); no medical-history box, no concern list.
- **No fees** anywhere (§14.5); "fees by email" carries `NEEDS CLINIC APPROVAL`.
- **No money totals** on Payments: counts only (§5.24), flagged `OWNER + CLINIC QUESTION`.
- **Client cards:** no diagnosis, no phone, no ID (§10.10, DM F10).
- **Play Group and Dyad** are not offered anywhere (§5.30). Note: the current `design/launch-1` request form still lists them; that file is out of date with ADR 0019 (not changed here, outside this folder).
- **Launch 1 has no logins** (§3.1): the "Sign in" link in the public header and the portal belong to Launch 2.

## slp-content-check on new or changed wording
| Item | Result |
|---|---|
| Claims and outcomes | PASS: no guarantees, timelines or numbers. No real testimonials: the parent stories section holds bracketed sample placeholders only (row below). |
| Carousel caption 1: "Face-to-face sessions at our clinic in Binondo, Manila" | PASS: a fact already on the page (mode, place). Photo `NEEDS CLINIC APPROVAL`. |
| Carousel caption 2: "Online sessions by Zoom, from home" | PASS: a fact already on the page. Photo `NEEDS CLINIC APPROVAL`. |
| Carousel caption 3: "Parent Coaching: parents learn ways to help at home" | ASK SLP: new wording that describes the service. `NEEDS SLP APPROVAL`. A photo only with written consent (form item 10). |
| Carousel caption 4: "AAC: other ways to communicate, for children and adults" | ASK SLP: new wording that explains AAC. `NEEDS SLP APPROVAL`. |
| Parent stories section ("Parent stories", "In parents' own words", sample cards) | ASK SLP + CLINIC: placeholders only, no invented quotes. Real stories need written consent, first name or initials only, no child details, PRC ethics check (§14.6, §16.51). Each story is `NEEDS SLP APPROVAL` (§14.17). Hidden when there are none (FR-06). |
| Credentials | PASS: "Therapist photo and PRC license no." is a slot marked `NEEDS CLINIC APPROVAL`; nobody is called an SLP. |
| Respectful language | PASS: plain, no blame ("Who it's for", "'Not sure yet' is fine"). |
| Milestones | Not used. |
| Red flags | PASS: the three safety lines are word for word from `clinical/form-lists-draft.md` lines 27 to 31, above every field, marked `NEEDS SLP APPROVAL`. |
| Bilingual | Not used beyond the illustration's "Bola! / Malaking bola!" (reused from launch-1). |
| Services and ages | ASK SLP: "Parent Coaching Program, ages 0 to 5", "Speech Therapy, ages 3 to 12", "AAC Intervention, all ages, screening first" (from the project brief), marked `NEEDS SLP APPROVAL` (§14.13). Home's "Every service starts with an Initial Assessment" was replaced 2027-01-02 by the Services page wording (an AAC screening comes first for AAC), under the same flag (`SKILL.md` §16.29). |
| Privacy in wording | PASS: request asks only what each step needs. |
| Approval status | Program length "Session N of 24" `NEEDS SLP APPROVAL` (§5.28, §16.46). |

## Screenshots
Screens are in `screens/`.
- All 14 `b-` screens (01 to 07, desktop and phone) and the compare boards were retaken on 2026-12-09 from the current mockup, after the Brand-only colour fix.
- The new carousel and parent stories screens are `b-01b-home-carousel-slide2-desktop.png`, `b-01c-home-testimonials-desktop.png` and `b-01c-home-testimonials-phone.png`.
- The `a-` and `c-` screens are from the first round (not chosen) and show the earlier light tokens on their light parts.

- Per option (`a-`, `b-`, `c-`), each at `-desktop.png` (1440 wide, full page) and `-phone.png` (390 wide, full page):
  `01-home`, `02-request-step1`, `03-signin`, `04-portal`, `05-staff-today`, `06-payments`, `07-clients`. That is 42 images.
- Side by side (1440 wide; top row our current and the EMC layout as wireframes, bottom row options A, B, C as rendered):
  `compare-1-booking-progress-panel.png`, `compare-2-staff-dashboard-home.png`, `compare-3-payments-summary.png`, `compare-4-client-cards.png`.
- Phone captures are 375 px of content (390 viewport minus the desktop scrollbar).
- No reference (EMC) screenshot was copied anywhere.

## Not covered yet (for the spec of the chosen option)
- Loading, empty and error states in the new layouts (they exist for the current screens and carry over, §13.10).
- Request form steps 2 and 3 and its sending/sent/failed states (fields and wording as in `design/launch-1`).
- The rest of the public pages and staff screens in the chosen style.
- Real `<table>` markup for the payments list (the mockup uses a grid; the spec should use a table with headers).
- A keyboard walk-through and 200% zoom check (§13.1).

## Questions for the owner and the clinic
1. Which option: A, B or C? **Answered: Option B, chosen by the owner on 2026-12-09.**
2. Keep the month calendar on the staff home (Pattern 2), reversing part of Home A? **Answered: confirmed by the owner, 2026-12-09.**
3. Payments: are counts enough, or does the clinic want peso totals (needs a decision on where amounts come from)?
4. Client cards or the current rows? Cards look like EMC; rows show more clients at once.
