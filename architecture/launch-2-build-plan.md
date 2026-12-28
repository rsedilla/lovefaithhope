# Launch 2 build plan

Owner: Chief AI · Started 2026-12-08 · Builder: Full-Stack Developer · Review: Architecture Guardian on every increment, QA & Privacy Reviewer before release.

The rules are in `SKILL.md`; this file only orders the work. The database tables already exist (migrations 0001–0007, `db/data-model.md`). Each increment is one branch and one PR, with:
- tests for each rule it builds;
- the API permission cases (CLAUDE.md) for what it touches;
- screenshots for any screen;
- a Guardian PASS.

Staging updates itself after each merge (ADR 0020). Production stays on the holding page until the Launch 2 "Done when" list in the PRD is met.

## Increments

| # | Increment | PRD | Permission cases | Waits on |
|---|---|---|---|---|
| 1 | **Accounts and sign-in.** Staff sign-in with TOTP and recovery codes, sessions, sign-out, rate limits and cool-down, and the staff dashboard shell with the Menu A sidebar and phone drawer. A parent signs up with a clinic invite code (§3.21), verifies, signs in, recovers. | FR-19, FR-20, FR-41 | 8, 10, 11, 13, 14 (auth parts) | Sign-up is invite-only (ADR 0027); since ADR 0046 the clinic books a new family's first sessions and gives an invite code once the family is committed (§16.48 decided). Session lengths and the parent password rule are built as settings with the §3.3 and §3.9 defaults (§16.3) |
| 1b | **Option B look (owner, 2026-12-09).** Before Increment 2: the public home with the hero carousel and the parent stories section (hidden when empty), sign-in, the staff shell and the switch from Quicksand to Nunito, per `design/emc-style/spec-option-b.md`. Later increments are built in this style. | FR-06 (stories fallback) | — | Real carousel photos come from the clinic (`NEEDS CLINIC APPROVAL`; new captions `NEEDS SLP APPROVAL`, spec F4). Testimonials need the parent's signed consent, SLP approval and the PRC ethics check (§16.51, clinic owner). Until then the carousel uses placeholder slides and the stories section stays hidden: sample stories never ship (FR-06) |
| 2 | **Availability, time off, Zoom links, calendar.** Screens 47–50 and 54; the day, week and month calendar. | FR-33, FR-34 | 3 (links), 5 | — |
| 3 | **Booking.** Parent booking, staff booking for a family, move and cancel, Initial Assessment first, telepractice consent, idempotency. | FR-23–27, FR-30, FR-30a | 6, 7, 9, 12 | Service rules and consent wording `NEEDS SLP APPROVAL` (§16.22): built with the sample values, flagged |
| 4 | **Payment proofs.** Upload (by the client, or by a coordinator or admin for a family, ADR 0046), approve and reject, and the seat confirmed in one step on approval. | FR-30c | 15, 16 | §16.58, §16.59, §16.65–16.68 (clinic): built per the rule-book defaults |
| 5 | **Parent portal and Join.** Appointments per child; Join only inside the window. | FR-31, FR-32 | 1, 2, 3 | — |
| 6 | **Staff queues, clients, history.** Booking requests (a small page; no "Today" page, ADR 0056), child links (refused, duplicate check), AAC requests and close reasons, Clients, Session history. | FR-21, FR-29, FR-30b, FR-35 | 4, 5 | AAC reasons (SLP), session numbering (§16.46), inactive clients (§16.72) |
| 7 | **Notifications.** The outbox, email, Web Push, reminders, "Emails not sent", generic text. | FR-36–FR-39 | 12, 14 | The clinic's Amazon account and its agreement (§2.22, §16.36), email wording (§16.32) |
| 8 | **Hardening and release gate.** Audit coverage (FR-40), QA & Privacy Reviewer, parent personas, privacy checklist. | FR-40 | all 16 | Clinic owner and project owner sign-off |

**Order after ADR 0046 (project owner, 2026-12-12):** the remaining work runs (a) the email part of row 7 (built 2026-12-12, branch `feat/booking-emails`) (booking confirmation, change, cancel and reminder emails, with the Zoom link as `SKILL.md` §7.9 says), (b) the payment part of row 4 with the staff upload, (c) the parent booking screens (row 3's screens, `design/parent-booking/`), then the rest of rows 5–8.

Every increment runs the full API permission suite, and it stays green.

## Increment 1 scope (2026-12-08)
- **API:**
  - `/api/v1/auth`: sign-in, second step (TOTP), recovery code, sign-out, sign-out everywhere, forgot and reset password, change email (§3.17), invite redeem and parent sign-up (§3.21), email verification;
  - session cookies per §3;
  - origin and content-type checks (§3.12);
  - rate limits and cool-down (ADR 0015);
  - the role guard for every staff route (§4, permission case 10);
  - the `lfh_auth` login for sign-in work only (§5.29, case 13).
- **Web:**
  - sign-in screens 01–03 (`design/staff-dashboard/`);
  - parent sign-in and sign-up with an invite;
  - forgot password;
  - the staff shell (Menu A, phone drawer) with an empty "Today" placeholder;
  - sign-out that clears device data (FR-41).
- **Email:** in Increment 1, codes are only written to the outbox (`lfh.notification`); nothing sends them yet, so no code reaches anyone on staging. Sending and clearing plain codes from the outbox after they expire (§8.8) come in Increment 7. The staging test inbox is decided by ADR 0041; staging may send through the clinic's Amazon account (ADR 0064), only to the test address, once the three conditions of ADR 0043 are true (`SKILL.md` §2.13). **Since 2026-12-11 (ADR 0038):** code and change-of-email emails are sent by the outbox worker when `MAIL_TRANSPORT=smtp`, and a code is cleared from the outbox when its row ends (§8.24). Staging stays on `memory` until the three conditions of ADR 0043 are true: the clinic owner has agreed to staging using the clinic's Amazon account (asked again, `clinic-questions.md` item 110; the agreement of 2026-12-12 was for Brevo); that account, its sending-domain records and the staging SMTP key exist (ADR 0064); and the staging recipient list is built and tested (`SKILL.md` §2.13). Increment 7 keeps every other kind, push, reminders, the email service's webhook and its message id, `staff_delivery_failed`, "Emails not sent" and the late-reminder alert.
- **Not in it:** open parent sign-up without an invite (§16.48), the lost-phone server reset (§16.71), and everything from Increment 2 on.
