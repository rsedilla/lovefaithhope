# App shell on laptop: shared sidebar for parents and staff (DRAFT)

Date: 2026-12-05. Status: draft for the project owner. It answers the owner's question: "on laptop can it be like there a sidebar navigation link? for both parents and the therapist". Nothing here is approved. All names are made up (§1.3).

> **Pointer (2026-12-08):** ADR 0018 (one staff account, `SKILL.md` §4.23) replaces the coordinator menu and the grouped admin-therapist menu with the one flat staff menu in `design/staff-dashboard/notes.md` §1 (phone drawer: capture 39). The drawings here (a draft, not approved) are not redrawn.

Rules this follows: `SKILL.md` §4 (who sees what), §5.26 (therapists never see payment proofs), §9.9–9.10, §9.11 (Sign out), §13 (brand, contrast, §13.4 targets, WCAG 2.2 AA); PRD FR-19 to FR-41.

## Where it is drawn
- Parent: `design/payment-proof/mockup.html`, every `p-*` screen at 960 px and wider. Screens 23–26 are in `design/payment-proof/screens/`.
- Coordinator: the same file, the `c-*` screens. Captures 14, 16, 18 and 20 were retaken.
- Therapist: `design/therapist-calendar/mockup.html`. Captures 02, 06, 08 and 10 were retaken.
- `screens/01-parent-laptop-appointments.png` and `screens/02-therapist-laptop-my-calendar.png` show the two side by side (1280×800).

The shell CSS is one block, marked "shared app shell", copied the same into both mockups. In the build it is one `AppShell` component with a menu list per role. The two copies here exist only because the mockups are single files.

## The shell
| Part | Rule |
|---|---|
| Breakpoint | 960 px and wider shows the sidebar. Below 960 px the phone layout is used, the same as today. |
| Sidebar | 248 px wide, white, 1 px `--line` border on the right, full window height, sticky. It scrolls on its own if a short window cuts it off. |
| Order inside | Logo with the area name under it ("Parent portal" or "Staff"), then the menu items, then at the bottom: "Signed in as …", one line on what this account sees, and **Sign out**. |
| Menu item | Icon (20 px) + word, 16 px text, weight 500, 46 px tall, 12 px corners. Hover: a faint warm tint. |
| Active page | `aria-current="page"`, sage tint (`--status-done-bg`), weight 600 **and** a 3 px deep-sage bar on the left. It doesn't rely on colour alone (§13.6). |
| Count badge | Peach pill with navy text (`.count`), at the right of the item. It has hidden text so a screen reader doesn't hear only a bare number: "1 booking needs a payment proof" (parent Appointments) and "4 waiting for approval" (coordinator Payment proofs). No badge at 0. |
| Sign out | A `button`, not a link, because it changes state. What it must do is in `SKILL.md` §9.11 and FR-41. Styled like a menu item. |
| Content | Parent: up to 1040 px wide, padding 32 / 40 px, aligned left. Forms keep a **600 px column**. Booking screens use the booking card (up to 600 px) plus a 280–340 px side column ("How to pay", help). Staff: up to 1080 px (lists and tables need the room). |
| Dialogs | Parent option B and the therapist details open over the whole window with a scrim. The parent dialog is centred in the content area (not under the sidebar), 640 px wide, with the preview beside the fields. While it is open, everything behind it (skip link, sidebar, page, footer) is `inert`, so Tab and screen readers stay inside the dialog, and focus starts on the dialog. The therapist details stay a right-side panel with their own focus trap (unchanged). |
| Brand | Tokens from `design/brand/brand.md`: navy text on white (8.4:1), deep-sage active bar, muted `#4F6675` for the "Signed in" lines (about 6:1). |

## Keyboard, focus and targets
- **Skip link first.** "Skip to main content" is the first thing Tab reaches on every screen, phone and laptop. It is hidden until focused, then shows as a navy pill at the top left. It moves focus to the page content (`main`). The mockups do this by script because their URL hash already holds the screen or calendar state.
- **Tab order (laptop):** skip link → logo → menu items top to bottom → Sign out → page content. Checked on the parent pending screen: Skip, logo, Appointments, Book a session, My children, Account, Sign out, then Upload payment proof.
- **Focus ring:** the same 3 px navy outline with an offset as everywhere else (`:focus-visible`).
- **Landmarks:** the sidebar is a `nav` labelled "Parent menu" or "Staff menu", and the page content is `main`.
- **Targets (§13.4):** menu items and Sign out are 223 × 46 px, the logo link 219 × 44 px (measured at 1280 px in both mockups).
- Still to check on the built version: real keyboard Tab (my checks used script focus), 200% zoom (at 200% a 1280 px window is 640 px wide, so the phone layout takes over, which is what we want), and NVDA reading the menu.

## Menu items per role
Each item is tied to a PRD requirement. The owner settled the menus on 2026-12-05 (see "Owner decisions" below): no parent "Payments" item, no therapist "Today" item.

### Parent menu ("Parent portal")
| Item | Icon | From | Notes |
|---|---|---|---|
| Appointments | calendar | FR-31, FR-32, FR-30a | Upcoming and past appointments per child, with the Join button. It is the parent's home page, and every booking screen (pending, upload, sent, confirmed) sits under it. Payment stays inside each booking. Badge = bookings that still need a payment proof (1 in the sample; none once the proof is sent or approved). |
| Book a session | calendar with plus | FR-23 | The booking flow: child → service → mode → therapist → slot. |
| My children | two people | FR-21 | The children linked to this parent, the ones waiting for the clinic, and "Add a child". After "Book a session" in both the laptop menu and the phone Menu drawer. No count. Spec: `design/my-children/spec.md` (ADR 0051). |
| Account | person | FR-22, FR-38 | Contact details, delete account, notifications on or off (push opt-in after a tap), and the clinic's phone and Messenger link (moved here from the old Help tab). The Account page itself is not drawn yet. |
| Sign out (bottom) | door with arrow | FR-41, `SKILL.md` §9.11 | |

### Therapist menu ("Staff")
| Item | Icon | From | Notes |
|---|---|---|---|
| My calendar | calendar | FR-34 | Day, week and month view of her own appointments. **Opens on today's Day view** when reached from the menu (owner, 2026-12-05). The owner chose month option A, and it is unchanged. |
| Session history | clock with arrow | FR-34 | Sessions she delivered (dates, attended, sessions used). How far back waits for §16.23. |
| Availability and time off | sun | FR-33 | Weekly hours, time off, default Zoom link. |
| Sign out (bottom) | | FR-19, FR-41, `SKILL.md` §9.11 | |

No "Payment proofs", no clients outside her own appointments, no fees (§4, §5.26). The line under her name says "You see only your own sessions."

### Coordinator / admin menu ("Staff")
| Item | Icon | From | Notes |
|---|---|---|---|
| Today | house | FR-35 | The clinic's schedule for today. |
| Appointments | calendar | FR-35, FR-30 | The whole clinic schedule. Book, move or cancel for a family. |
| Payment proofs | wallet | FR-30c | Badge = proofs waiting, read out as "4 waiting for approval". No badge when nothing is waiting. The line under the name says "Coordinators and admins only". |
| Clients | two people | FR-35, FR-21 | Children and parents, including parent–child link requests to confirm. |
| Sign out (bottom) | | FR-19, FR-41, `SKILL.md` §9.11 | |

Booking requests, AAC screening requests and Play Group rosters (FR-35, FR-28, FR-29) get menu items when the staff dashboard is designed (owner, 2026-12-05). There are no placeholder links for them until then. Admin-only items (user roles, ADR 0002 and §4.19) are not drawn. There is no admin screen yet.

### Therapist who is also an admin
An admin with a therapist row (§4.1) would see both sets of items: her own calendar, history and availability, plus the clinic items, including Payment proofs. This is only noted here, not designed. A likely shape is one menu with two short groups ("My sessions" and "Clinic"). That needs its own design round once the staff dashboard is planned.

## What phones use
- **Parent:** a top bar (logo + Account button) and four bottom tabs that match the laptop menu: **Appointments, Book, Children, Account** (short labels for the same pages). Appointments is active on the booking screens, with the same pill highlight and the same count badge as the laptop. Each tab is a 56 px tall quarter of the screen. Booking forms (upload, errors, sending) have Back instead of the tabs. The clinic phone and Messenger link sit in a portal footer on every parent screen ("Need help with the portal or a booking?") and on the Account page. **Superseded 2026-12-10 (project owner): top bar with Menu** (`design/emc-style/spec-option-b.md` §2 "App shell"; `design/parent-booking/notes.md` P6); the bottom tabs are not built.
- **Staff:** a top bar with the logo, the page name and a Menu button. The Menu button opens the same items as the sidebar (for a therapist: My calendar, Session history, Availability and time off, Sign out). That drawer is not drawn yet. The therapist mockup has no phone tabs.
- The skip link is also on phones (hidden until focused). It doesn't change the layout.

## Owner decisions (2026-12-05)
- **O1, closed. No parent "Payments" link for now.** Payment stays inside each booking. "Appointments" carries a count badge for bookings that still need a proof, with hidden screen-reader text and no badge at 0. A Payments page can come later if the clinic turns payment on for more services (§16.55).
- **O2, closed. Phone tabs match the laptop menu.** Parent tabs are Appointments, Book, Children, Account. Home and Help are dropped. The clinic phone and Messenger move into Account and the portal footer. 44 px targets and the active state are kept. **Superseded 2026-12-10 (project owner): top bar with Menu**, not bottom tabs.
- **O3, closed. No therapist "Today" item.** The therapist menu is My calendar, Session history, Availability and time off, Sign out. My calendar opens on today's Day view when reached from the menu, unless the owner later asks otherwise. The calendar mockup still opens on Month (option A) with 13 Jan as "today", but that is only the mockup's starting state.
- **O4, closed. Coordinator items for booking requests, AAC screening requests and Play Group rosters** are added when the staff dashboard is designed. No placeholder links until then.

## Open items
- **O5. Collapsing the sidebar.** Not offered. At 960–1100 px the content column narrows (the side column has a 280 px minimum) instead of hiding the menu. Add a collapse button only if staff ask for it.
- **Mockup-only difference:** the calendar mockup loads no web font (no outside requests), and the payment mockup loads Lexend from Google Fonts. So the logo text and menu words can look slightly different between the two screenshots. The build self-hosts Lexend once, for both.

## Wording check (slp-content-check)
Menu and account words only ("Appointments", "Book a session", "Book", "My children", "Children", "Account", "1 booking needs a payment proof", "Need help with the portal or a booking?", "Message us on Messenger", "Call the clinic", "Sign out", "Signed in as …", "Skip to main content", "Choose a file", "Click to pick the screenshot on this computer"). §1–§6: PASS, no claims, credentials, milestones or red flags. §7: PASS, no fees or service rules. §8: PASS, first names are made up. §9: nothing clinical, so nothing to tag for SLP approval.
