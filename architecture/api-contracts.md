# API contracts

Owner: Chief AI. The Full-Stack Developer proposes changes; the Chief AI writes them here (`.claude/agents/chief-ai.md`).

- **Shapes:** request and response shapes live in the generated `apps/api/openapi.json`. CI fails if it is out of date (`npm run openapi:check`). This file does not copy them.
- **What this file holds:** each route, who may call it, and what each error code means.
- **Errors:** every error is Problem Details (`application/problem+json`, `SKILL.md` §11.2), with a `code` from the tables below.
- **Base path:** all routes are under `/api/v1`.

## Access words
- **Public:** no session needed.
- **Step 1 only:** a staff session that has passed the password but not the second factor (`SKILL.md` §3.13). It reaches only `second-factor` and `session` (and the Public routes, such as `sign-out`).
- **Enrol:** a staff session with no authenticator set up yet. It reaches only `session` and the Public routes; the screen says to contact the project owner. Enrolment is not built yet.
- **Per-IP limit:** 20 tries per 15 minutes from one IP (ADR 0015), marked "(IP)" below.
- **Signed in:** a live session. For staff, the second factor must be done.
- **Parent** or **Staff:** signed in with that role. Staff means therapist, coordinator or admin.

These rules apply to every route:
- Deny by default: a route with no access rule stops the API from starting (`SKILL.md` §4.3).
- Every state-changing request must come from the site's own origin and be sent as JSON (`SKILL.md` §3.12).
- While accounts are off (production until Launch 2), every route except `GET /health` and `POST /assessment-requests` answers 404 `not_found`, as an unknown route does (`SKILL.md` §3.1, ADR 0042).

## Routes (Launch 2, Increment 1: accounts and sign-in)

| Route | Access | Does | Answers |
|---|---|---|---|
| `GET /health` | Public | Checks the API and the database (§11.8) | 200; 503 `database_unreachable` |
| `POST /assessment-requests` | Public | Launch 1 request form; never stored (§8.16) | 202 |
| `POST /auth/sign-in` | Public (IP) | Step 1: email and password. Sets the session cookie (§3.7) | 200 `{stage, area}` |
| `POST /auth/second-factor` | Step 1 only (IP) | Step 2: authenticator code or one recovery code (§3.13, §3.14) | 200 |
| `POST /auth/sign-out` | Public | Ends this session, if any (§3.10) | 204 |
| `POST /auth/sign-out-everywhere` | Signed in | Ends all of the account's sessions (§3.10) | 204 |
| `GET /auth/session` | Step 1, Enrol or signed in | Who is signed in, and the stage | 200 |
| `POST /auth/sign-up` | Public (IP) | Parent sign-up, step 1; invite-only (ADR 0027). Takes `{inviteCode, email}` only; no name or password here (ADR 0072). The code is checked, not used up (§3.20, §3.21), and works only with the email on the family's record (ADR 0071). Sends a 6-digit code; a parent account that already waits gets a new one | 202 for a live code, the same answer whether or not the email exists (§3.15); 400 `invite_invalid` otherwise |
| `POST /auth/verify-email` | Public (IP) | Parent sign-up, step 2 (§3.5, §3.6, §3.20). Takes `{email, code, displayName, password}` and saves them together: confirmed email, name, password, active account (ADR 0072). The name and password rules are checked first, so a refused one uses up neither the code nor a try. Acts only on a parent account that waits; any other gets `code_invalid` | 204; 400 `validation_failed` or `code_invalid`; 429 `too_many_attempts` for the right code during a cool-down |
| `POST /auth/verify-email/resend` | Public (IP) | Sends a new code; the old code stops working. Sends nothing unless a parent account waits for its code (§4.23) | 202, the same answer for any email |
| `POST /auth/forgot-password` | Public (IP) | Sends a reset code to an active account. For a staff account that has never had a password it sends the first-password (`set_password`) code instead (§3.15, ADR 0035 Decision 2). Anything else gets nothing | 202, the same answer in every case: no account, parent, staff with or without a password, disabled, erased, over the send limit, or the account row busy |
| `POST /auth/reset-password` | Public (IP) | New password with the code. Staff also need the authenticator or a recovery code (§3.16). Ends all sessions. With a `set_password` code for a staff account that has no password yet, it sets the first password instead: one statement sets the password, confirms the email and makes the account active; no second factor asked, because none is set up yet (ADR 0035, ADR 0044) | 204; no session starts (§3.15) |
| `POST /auth/authenticator/start` | Staff session at any stage (IP) | Makes a new setup key for the first authenticator set-up and returns it with its QR content and the sealed copy (Q4 ruling below). Stores nothing | 200 `{setupKey, otpauthUri, sealedKey}`; 403 for a parent; 409 `authenticator_already_set_up` |
| `POST /auth/authenticator/finish` | Staff session at any stage (IP) | Takes `{code, sealedKey, currentPassword?}`. Enrols the authenticator, marks this session verified and returns the first 10 recovery codes, shown once (DM 1.1, ADR 0044) | 200 `{codes}`; 400 `setup_expired`, `password_required`, `password_wrong`, `second_factor_invalid` (not counted); 409 `authenticator_already_set_up` |
| `GET /auth/recovery-codes` | Staff | Sign-in settings: how many unused recovery codes are left, never the codes (ADR 0045) | 200 `{unused, setSize}` |
| `POST /auth/recovery-codes` | Staff (IP) | Takes `{currentPassword}`. Replaces the set with 10 new codes, shown once; queues the notice email and writes `recovery_codes_replaced` in the same statement. No `Idempotency-Key` (§3.13, §15.9) | 200 `{codes}`; 400 `password_required`, `password_wrong` |
| `POST /auth/email` | Signed in (IP) | Change of email: needs the current password. The code goes to the new address, a notice to the old one (§3.17) | 202 |
| `POST /auth/email/confirm` | Signed in (IP) | Confirms the new email with its code | 204 |
| `POST /auth/invite` | Parent (IP) | Redeems an invite code and links the child (§3.21) | 200 |
| `GET /staff/booking-requests/count` | Office | How many parent bookings wait for the clinic, both groups together; names nobody (§5.35, ADR 0056) | 200 `{waiting}`; 403 |
| `GET /staff/booking-requests` | Office | The waiting bookings, soonest session first: appointment and seat IDs, the booking's version, start and end, service, mode, the client's ID, the client's and the contact's short names (`{firstName, initial}`), when it was booked, whether the session has ended (server clock), whether the contact will be emailed about a decline or a move (`willEmail`), whether the contact's link to the client is live (`contactLinked`) and whether the contact is linked and has an account that can book (`contactCanBook`). `version` is a string. Never a seat that needs payment, and never a session with more than one seat. No phone, email address or health detail. Logged (§10.5) | 200; 403 |
| `GET /staff/booking-requests/:appointmentId` | Office | One waiting booking, the same fields | 200; 400 for an ID that is not an ID (the page shows it as not found, §4.4); 403; 404 for anything not waiting or not found |
| `POST /staff/booking-requests/:appointmentId/confirm` (key) | Office | Takes `{version}`. Confirms the waiting seat, until the session's end time; queues the confirmation once per recipient (§8.25). Takes no override and never confirms a seat that needs payment (§5.18) | 200 `{emailQueued}` (read from the outbox rows the answer queued; false for a confirmation given after the session started, because it is no longer sent, unless it already went out); 403; 404; 409 `booking_changed` (no body: the page reads the booking again), `appointment_closed`, `already_confirmed`, `payment_needed`, `session_over`, `link_ended` (the contact's link to the client has ended, so the database confirms no seat for them, ADR 0055; declining still works and emails nobody), `request_in_progress` (the first try with this key is still running) |
| `POST /staff/booking-requests/:appointmentId/decline` (key) | Office | Takes `{version}`. Cancels a booking still waiting whose session has not ended, as `clinic_declined`; frees the time; queues the cancellation email. `POST /staff/appointments/:appointmentId/cancel` does not accept `clinic_declined` | 200 `{emailQueued, linkEnded}` (`linkEnded`: the contact's link to the client has ended, read when the answer is given, a retry included, so the page gives that reason, never "tell the family"); 403; 404 (also for a seat that needs payment, which is never answered here); 409 `booking_changed`, `appointment_closed`, `already_confirmed`, `session_over`, `request_in_progress` |
| `GET /portal/me` | Parent | The parent's own portal summary | 200 |

**Answer time (`SKILL.md` §3.15, ADR 0068).** `sign-in`, `sign-up`, `verify-email`, `verify-email/resend`, `forgot-password` and `reset-password` answer no sooner than 1 second after the request, errors included. Not slowed: a successful `sign-in`, `verify-email` or `reset-password`, a body that is not valid, and the per-IP limit. The invite-code shape and the password rules wait too.

**Part 4 (first staff sign-in, ADR 0044; routes in the table above).** Setting a first password with its code, like `reset-password`, answers 204 and starts no session: she then signs in (`SKILL.md` §3.15). Finishing authenticator set-up takes the first code and, only when the session started 5 minutes or more ago, the current password; without it on an older session it answers 400 `password_required`, and the page then shows the password field. The page never sends a time or a "recent" flag: the API and the database decide from when the session started (§3.13). Making new recovery codes always needs the current password. A wrong password in any of these counts toward the cool-down (§3.18). Making new recovery codes also queues one notice email in the same transaction (none for the first set), and Sign-in settings reads how many unused codes are left for the signed-in user, as two numbers only, unused and the size of the set (ADR 0045). **Where the setup key waits (design Q4, Chief AI ruling 2026-12-12, ADR 0044):** nothing is stored before the first code is confirmed. Opening the set-up screen asks the API for a new key; the API answers with the key (to show and to draw the QR code) and a sealed copy of it: the key encrypted with AES-256-GCM under a key derived from the server's TOTP key, bound to the session (cookie hash) and good for 10 minutes. The page keeps both in memory only, never in browser storage (`SKILL.md` §1.6), and sends the sealed copy back with the first code. The API opens it, refuses one that is altered, expired or from another session (400 `setup_expired`; the page fetches a new key), and only then writes the encrypted secret. So the page can't choose its own secret, a reload or a second visit makes a new key, and a key that is never confirmed leaves nothing behind.

## Routes (Launch 2, Increment 2: availability, time off, Zoom links, calendar)

All are **Staff** routes under `/staff`. `:therapistId` is `me` or a therapist's id.
- A therapist reaches only their own rows; another therapist's id, time off or appointment answers 404 `not_found`, the same as an id that does not exist (`SKILL.md` §4.2, §4.4, permission case 5).
- A coordinator or admin reaches any therapist through the API. No screen offers a choice of therapist (§4.23).
- No response and no log holds a full meeting link: reads give the host and when it was saved; only the two `open` routes return the link, to someone in the appointment or the office, and each use is written to the access log (§7.4–7.8, §10.5, cases 3 and 14).
- The routes that answer with clients' names (calendar, time-off conflicts, adding time off, and an appointment's link: read, set and clear) write an access-log row on every call, a refused one included (§10.5).
- A link is refused (`validation_failed`, field `url`, `not_a_link`) if it holds a backslash or an `@`, or if the host shown on screen would not be, letter for letter, the host a browser opens.

| Route | Access | Does | Answers |
|---|---|---|---|
| `GET /staff/therapists` | Staff | The therapists the caller may act for (a therapist gets only their own row). The screens use it only to tell whether the account has its own schedule | 200 |
| `GET /staff/therapists/:therapistId/weekly-hours` | Staff | Weekly working hours | 200 |
| `PUT /staff/therapists/:therapistId/weekly-hours/:isoWeekday` | Staff | Replaces one weekday's hours from a start date, never before today. Never moves a booked session (§6.13) | 200; 409 `hours_overlap` |
| `GET /staff/therapists/:therapistId/time-off` | Staff | Time off that has not ended yet | 200 |
| `GET /staff/therapists/:therapistId/time-off/conflicts?start&end` | Staff | The booked sessions a period would cover, to warn before saving | 200 |
| `POST /staff/therapists/:therapistId/time-off` | Staff | Adds time off. Allowed over booked sessions; nothing is moved or cancelled (§6.13) | 201; 409 `time_off_overlaps` |
| `DELETE /staff/therapists/:therapistId/time-off/:timeOffId` | Staff | Removes time off | 204 |
| `GET /staff/therapists/:therapistId/zoom-link` | Staff | The default link's host and save time, and whether the host is a Zoom one | 200 |
| `PUT /staff/therapists/:therapistId/zoom-link` | Staff | Saves the default link: `https` only, 500 characters at most (§7.2). A host that is not Zoom's is saved with a warning (§16.16) | 200 |
| `POST /staff/therapists/:therapistId/zoom-link/open` | Staff | "Test link": returns the link to open; written to the access log | 200 |
| `GET /staff/therapists/:therapistId/calendar?view&date` | Staff | Day, week or month: the therapist's appointments, time off and clinic closures. Seats not confirmed yet are marked apart (FR-34). Each appointment carries its service's fixed code as well as its name. Each seat carries `linkEnded`: the contact's link to that client has ended, never why; null for a therapist who no longer sees the contact or the client (the rule of `guardianLinkEnded`). Written to the access log | 200 |
| `GET /staff/appointments/:appointmentId/zoom-link` | Staff | Whether the session has its own link, and its host | 200 |
| `PUT /staff/appointments/:appointmentId/zoom-link` | Staff | Sets a link for this one online session (§7.6, §7.12) | 200; 409 `appointment_not_online`, `appointment_closed` |
| `DELETE /staff/appointments/:appointmentId/zoom-link` | Staff | Back to the therapist's default link | 200 |
| `POST /staff/appointments/:appointmentId/zoom-link/open` | Staff | Returns the link for a confirmed online session, to its therapist or the office; written to the access log. No join window on the staff side | 200 |

## Routes (Launch 2, Increment 3: booking)

- The six book, move and cancel routes need an `Idempotency-Key` header (a UUID). A repeat with the same key and body gives the first answer again, with `Idempotent-Replayed: true` (`SKILL.md` §11.5, permission case 12).
- `:therapistId` is `me` or a therapist's id, with the same access as Increment 2. No screen offers a choice of therapist (§4.23); a parent's booking goes to an active therapist who offers the time.
- A parent reaches only clients they have a confirmed link to, and only their own appointments; anything else answers 404 `not_found` (§4, cases 1, 2 and 4).
- A parent may only book, move the time, or cancel, inside the booking rules and the cut-off (§5.15, case 9). Staff are not bound by hours or the booking window (§5.14, §5.19). Only a coordinator or admin may book an exception, with a reason (§5.17); the rules in §5.18 are never set aside.
- A taken time answers `409 slot_taken` from the database constraint, never from a check in the app alone (§6.11, cases 6 and 7).
- Confirmations and cancellations are queued in the outbox; they are not sent until Increment 7. Code and change-of-email emails are sent by the outbox worker when `MAIL_TRANSPORT` is `smtp` (ADR 0038, `SKILL.md` §8.24); no route's answer changes, and none says whether an email was sent (§3.15).

| Route | Access | Does | Answers |
|---|---|---|---|
| `POST /staff/booking/families/search` | Staff | Families on record with a confirmed link, by search. Body: `q`, or `clientId` to pick one client ("Book a session" on the client page). A POST so the typed name is in no address or log; it changes nothing. Each contact has `hasEmail`, yes or no | 200; 400 |
| `GET /staff/therapists/:therapistId/clients/:clientId/services?guardianId=` | Staff | The services this client can be booked for, and whether each meets the rules | 200; 404 `not_found`, `not_on_calendar` |
| `GET /staff/therapists/:therapistId/free-slots?bookingTypeId&mode&from&to` | Staff | Free times for a service and mode | 200; 404 |
| `POST /staff/therapists/:therapistId/appointments` | Staff | Books for a family (§5.19). Online needs the consent recorded | 201; codes below |
| `GET /staff/appointments/:appointmentId` | Staff | One session, for Move and Cancel. It names the session's therapist (`therapistId`): Move asks for that calendar's free times | 200; 404 |
| `POST /staff/appointments/:appointmentId/move` | Staff | Changes the time only | 200; 404; 409 `slot_taken`, `child_already_booked`, `appointment_closed`, `session_recorded` |
| `POST /staff/appointments/:appointmentId/cancel` | Staff | Cancels, with a reason from the list | 200; 404; 409 `appointment_closed`, `session_recorded` |
| `POST /staff/guardians/:guardianId/invite` | Office | A one-time invite code for a family with no portal account (§3.21) | 201; 403; 409 `invite_not_possible`; 409 `invite_needs_email` |
| `GET /portal/clients/:clientId/services` | Parent | The services the parent can book for this client | 200; 404 |
| `GET /portal/booking/slots?clientId&bookingTypeId&mode&from&to` | Parent | Free times inside the booking window | 200; 404 |
| `POST /portal/appointments` | Parent | Books; the status follows the service and the clinic setting (§5.16) | 201; codes below |
| `POST /portal/appointments/:appointmentId/move` | Parent | Changes the time only, before the cut-off (§5.15) | 200; 404; 409 |
| `POST /portal/appointments/:appointmentId/cancel` | Parent | Cancels before the cut-off; the body is `{}` (any field sent answers 400) and the reason is recorded as the parent's request | 200; 404; 409 `too_late_to_change`, `appointment_closed` |
| `GET /portal/appointments` | Parent | The parent's upcoming appointments, own seat only, at most 50 (portal home), with the join window in minutes for online (null face-to-face). Writes an access-log row | 200 |
| `GET /portal/appointments/:appointmentId` | Parent | One appointment and the parent's own seat: whether it may still be changed and until when, the rule values the screens word (notice, length, booking window, join window for online), the seat's payment state (needed, how many screenshots on the seat whoever added them, the newest one's source and status, a portal upload's reject reason) and which booking emails were queued. Nothing about another seat (case 2), never a staff proof's picture, method, reference or uploader (ADR 0047 Decision 2) | 200; 404 |
| `GET /portal/appointments/:appointmentId/free-slots?from&to` | Parent | Free times to move to: the same therapist, service and mode, without the current time; empty past the cut-off. At most 31 days per call | 200; 400; 404 |
| `POST /portal/appointments/:appointmentId/zoom-link/open` | Parent | "Join on Zoom": returns the link from `lfh.join_link()` for the parent's own confirmed seat, inside the join window (§7.4, ADR 0050). The body is `{}`. `Cache-Control: no-store`. Every call writes an access-log row, refused ones included; every refusal is the same 404, with no reason (§7.5). No `Idempotency-Key`: it changes nothing | 200; 404 |
| `POST /portal/seats/:participantId/payment-proofs` | Parent | Sends a payment screenshot for the parent's own seat (`design/payment-proof/` Option A). It waits for review and never confirms the seat (§5.25) | 201; 400; 404; 409 `already_paid`, `session_cancelled`, `seat_not_open`, `proof_waiting`, `proof_limit`; 413; 429 `too_many_uploads`; 503 `try_again` |
| `POST /portal/seats/:participantId/payment-proofs/withdraw` (key) | Parent | Removes the parent's own screenshot that waits for review, by status; the picture is kept (§5.29, ADR 0057). The body is `{}`. Never a screenshot the clinic added, and never one already checked. Emails nobody. A removed screenshot still counts toward the limit (§16.68). The staff proof lists gain `removedByFamily`, a count | 200 `{appointmentId}`; 404 (another family's seat looks the same as not found); 409 `proof_not_waiting`, `request_in_progress` |

The parent services answer carries the service lengths, the booking-window and notice values, whether the service is the Initial Assessment, whether its rules are approved, whether a consent is on file and the current consent version and text (null when online booking is closed, §5.20). The parent book, move and cancel answers, replays included, return the same appointment detail as `GET /portal/appointments/:appointmentId`, with the seat's state (`waiting_for_payment`, `waiting_for_clinic`, `confirmed`). The web app types no rule value (§5.11). The parent's screenshot count and the queued-email facts come from `lfh.parent_seat_proofs()` and `lfh.parent_notice_queued()` (migration 0018), because parent row-level security does not show staff-added proofs or the outbox.

## Routes (Launch 2: payment screenshots)

ADR 0046 Decision 3 and 4(b), ADR 0047; `SKILL.md` §5.22–5.27.
- **Office** means a coordinator or admin with the second step done. A therapist gets 403 on every `/staff/payments` and `/staff/seats` route: a therapist never adds or sees a payment proof (§5.24, §5.26, case 15).
- The upload, approve and reject routes need an `Idempotency-Key` header (a UUID), as for booking (§11.5, case 12).
- **Adding never confirms a seat.** Only approve confirms it, through `lfh.approve_payment()`, in the same transaction that queues the confirmation; if the seat can't be confirmed, nothing is kept (§5.25, case 16). Nothing in any body sets the payment aside (§5.18).
- The upload sends the image as base64 in JSON, on its own body limit (7 MB of JSON for a 5 MB picture, ADR 0011); every other route keeps the usual limit. PNG, JPEG or WebP only; the API checks the bytes, not the name, and strips the metadata (§5.24).
- **Rate limit:** 30 uploads per hour per account (sliding window). Over it answers 429 `too_many_uploads` with `Retry-After` in seconds.
- Staff uploads count toward the 3 screenshots a seat may hold (ADR 0047 Decision 3).
- No route returns a file name or a meeting link. The reference number goes only to the office reviewer. Only the image route returns the picture, with the type stored at upload, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: no-store`; it is never a public URL (§5.26, §9.8).
- One proof for review, the seat a screenshot is added to, and the answers to add, approve and reject give `willEmail` (an approval's confirmation would reach the contact: an address on file, a link that has not ended, and an email that would still be sent at this time) and `contactLinked` (the contact's link to the client is live; false means the proof can't be approved, only rejected). `contactLinked` means the same as in Booking requests. `willEmail` does not: there it is about a decline or a move, so it stays true after the session starts; here it is about a confirmation, which is no longer sent once the session has started, so it is then false. A screenshot may still be added when `contactLinked` is false. Of the lists, only To review gives `contactLinked`, so a card doesn't speak of approving a proof that can't be approved; no list gives `willEmail`.
- The answer to approve gives `joinWindowMinutes` for an online session only until it starts, then null.
- Every route that answers with a family's details writes an access-log row; the image route writes one on every call that reaches `lfh.payment_proof_image()`, a refused one included (§10.5). A call refused for its role (a parent or therapist) gets 403 before any data is read and writes no access-log row, as on every role-guarded route: nothing about a client was looked up (`SKILL.md` §10.5, ADR 0047 Amendment 1).
- A parent reaches only their own seat; another family's seat answers 404 `not_found`, the same as one that does not exist (§4.4, cases 1, 2 and 15).

| Route | Access | Does | Answers |
|---|---|---|---|
| `GET /staff/payments/no-proof?q=` | Office | Seats waiting for a payment screenshot, with none waiting for review and none approved; optional search (ADR 0047 Decision 1) | 200 |
| `GET /staff/payments/to-review` | Office | Proofs waiting for review, each with who added it: the family through the portal, or a named staff member (ADR 0047 Decision 4) | 200 |
| `GET /staff/seats/:participantId/payment` | Office | One seat and where its payment stands, for the add form | 200; 404 |
| `POST /staff/seats/:participantId/payment-proofs` | Office | Adds the screenshot a family sent by message or email. It waits for review like a family's own upload | 201; 400; 404; 409 `already_paid`, `session_cancelled`, `seat_not_open`, `proof_waiting`, `proof_limit`; 413; 429 `too_many_uploads`; 503 `try_again` |
| `GET /staff/payments/:paymentId` | Office | One proof for review: the seat, what was sent, who added it, its status and number. Never the image | 200; 404 |
| `GET /staff/payments/:paymentId/image` | Office | The proof's image bytes, through `lfh.payment_proof_image()` | 200 image; 404 |
| `POST /staff/payments/:paymentId/approve` | Office | Approves and confirms the seat; queues the confirmation. Body `{}`. `confirmationQueued` is true only when the confirmation can reach the contact: queued, an address on file, a link that has not ended, and a session that has not started unless the email already went out (§8.2, §8.25) | 200; 404; 409 `proof_not_waiting`, `link_ended` (the contact's link to the client has ended, so the seat can't be confirmed, §5.18; the proof still waits and nothing was changed), `seat_not_confirmed` or a booking code (below); 503 `try_again` |
| `POST /staff/payments/:paymentId/reject` | Office | Rejects with a reason from the list; the seat keeps waiting for payment. No message goes to the family (ADR 0047 Decision 5) | 200; 404; 409 `proof_not_waiting`; 503 `try_again` |
| `GET /portal/seats/:participantId/clinic-proof` | Parent | Whether the clinic added a screenshot for this seat, and where it stands (`checking`, `approved`, `not_accepted`). Never the picture or its details (ADR 0047 Decision 2) | 200; 404 |

## Routes (Launch 2: My children and child link requests)

ADR 0051, ADR 0023; `SKILL.md` §3.20 to §3.23. Every answer is `Cache-Control: no-store`. "Key" means an `Idempotency-Key` is required (§11.5). Office means coordinator or admin (§4.23); a therapist gets 403.

| Route | Access | What it does | Answers |
|---|---|---|---|
| `GET /portal/children` | Parent | Own linked children with the next session, waiting ones with the date sent, requests not approved lately (first name only), whether the account is linked at all, and whether the clinic ended a link lately (yes or no, never which child). Each child carries its AAC screening state and whether a request may be made (ADR 0052); for the parent's own family's booked screening also the payment state, never the image, file name, method or reference number (§5.26, §5.27). A waiting child is shown, never bookable (§1.1). Writes an access-log row | 200 |
| `GET /portal/children/:clientId` | Parent | Details of one own linked or waiting child. Every look writes an access-log row | 200; 404 |
| `POST /portal/children` (key) | Parent | Asks the clinic to add a child. The answer and the work done are the same whether or not the clinic holds a matching record (§3.22) | 201; 400; 409 `account_not_linked`, `already_on_list`; 429 `too_many_requests` |
| `PUT /portal/children/:clientId` (key) | Parent | Replaces the names and birth date of a waiting request. The relationship can't be changed | 200; 400; 404; 409 `already_answered`, `already_on_list` |
| `POST /portal/children/:clientId/withdraw` (key) | Parent | Withdraws a waiting request; the body is `{}` | 200; 404; 409 `already_answered` |
| `GET /staff/child-links?list=waiting\|not_approved` | Office | Waiting requests, oldest first, each with whether a record may match; or the ones not approved, newest first, at most 200. Also returns `refusedShownDays`, the clinic setting for how long a parent sees "Not approved" (§3.23), in whole days rounded up. Writes an access-log row | 200; 400 |
| `GET /staff/child-links/count` | Office | How many requests wait. Names nobody | 200 |
| `GET /staff/child-links/:requestId` | Office | One waiting request with its `version` and each possible match. Writes access-log rows | 200; 404; 409 `request_withdrawn`, `request_answered` |
| `GET /staff/child-links/:requestId/records?name=` | Office | Children in the clinic's records by part of their name, at most 20. The query string is cut from the logs (§10.8) | 200; 400; 404; 409 as above |
| `GET /staff/child-links/:requestId/records/:clientId` | Office | One record to compare, in the same shape as a possible match | 200; 404 `not_found`, `record_not_found`; 409 as above |
| `POST /staff/child-links/:requestId/confirm` (key) | Office | Confirms a new child. Takes the `version` the office looked at, and in `differentFrom` the matching records it said are another child | 200; 400; 404; 409 `request_changed`, `request_withdrawn`, `request_answered`, `match_found` |
| `POST /staff/child-links/:requestId/link` (key) | Office | Links a child the clinic holds to the parent's account, closes the request as a duplicate and queues the email, together or not at all. Needs `identityChecked: true` (§3.22) | 200; 400; 404 `not_found`, `record_not_found`; 409 `request_changed`, `request_withdrawn`, `request_answered`, `check_required`, `already_linked` |
| `POST /staff/child-links/:requestId/refuse` (key) | Office | Doesn't approve, with a reason from the fixed list (`entered_in_error`, `guardian_request`, `other`). The parent never sees the reason (§3.23) | 200; 400; 404; 409 `request_changed`, `request_withdrawn`, `request_answered` |
| `GET /staff/guardians/:guardianId/phone` | Office | The number on a guardian's record, through `lfh.guardian_contact()`. Every look is logged | 200; 404 |

## Routes (Launch 2: AAC screening requests)

ADR 0052; `SKILL.md` §5.32. Every answer is `Cache-Control: no-store`. "Key" means an `Idempotency-Key` is required (§11.5). Office means coordinator or admin (§4.23). The database decides every step (one open request per child, the allowed steps, back to waiting); the API turns its answers into words. Every look at a request writes an access-log row with no answer, name or reason in it (§10.5, §10.8).

| Route | Access | What it does | Answers |
|---|---|---|---|
| `GET /portal/aac-requests/form` | Parent | What the form needs: the parent's own linked and waiting children, each with whether a request may be made now and whether the person is 18 or over, and the account's name, email and phone | 200 |
| `POST /portal/aac-requests` (key) | Parent | Sends a request for an own child, linked or still waiting (§16.86). The database works out child or teen from the birth date (clinic setting `aac_teen_from_age`, §16.87). Queues the clinic's notice, held unsent until §16.85 is answered | 201; 400; 404; 409 `already_requested`, `request_not_possible` |
| `GET /portal/aac-requests/:requestId` | Parent, sender only | "See what you sent": the answers and the date sent. A closed or withdrawn request answers 404; "Closed", with no reason or date, shows only in `GET /portal/children` (§5.31, §5.32) | 200; 400; 404 |
| `POST /portal/aac-requests/:requestId/withdraw` (key) | Parent, sender only | Withdraws a waiting request; once booked, the parent cancels the appointment instead | 200; 404; 409 `already_answered` |
| `GET /staff/aac-requests?list=waiting\|booked\|past` | Office | The requests in one tab | 200; 400 |
| `GET /staff/aac-requests/count` | Office | How many requests wait. Names nobody | 200 |
| `GET /staff/aac-requests/:requestId` | Office | One request with the answers, its `version` and what booking needs (empty when the AAC Screening service is switched off) | 200; 400; 404; 409 `request_withdrawn` |
| `POST /staff/aac-requests/:requestId/contacted` (key) | Office | Marks the family as contacted. Takes `version` but doesn't change it. No email | 200; 400; 404; 409 `request_withdrawn`, `request_withdrawn_link_ended`, `request_answered` |
| `POST /staff/aac-requests/:requestId/close` (key) | Office | Closes with a reason from the fixed list (`family_asked`, `not_reached`, `duplicate`, `other`) and queues the nameless update email (§8.9, §8.10). Takes `version` | 200; 400; 404; 409 `request_withdrawn`, `request_withdrawn_link_ended`, `request_answered` |
| `POST /staff/aac-requests/:requestId/book` (key) | Office | Books the screening appointment and moves the request to booked in one transaction. Takes `version`, mode, start and consent. Only for a child whose link is confirmed | 201; 400; 404; 409 `request_withdrawn`, `request_withdrawn_link_ended`, `request_answered`, `child_not_linked`, and the booking codes |
| `GET /staff/appointments/:appointmentId/aac-request` | Staff; a therapist only for their own screening appointment | What the family sent, for the screening. Writes an access-log row | 200; 404 |

## Routes (Launch 2: Clients and Session history)

ADR 0053; `SKILL.md` §5.33. Every answer is `Cache-Control: no-store`. "Key" means an `Idempotency-Key` is required (§11.5). Office means coordinator or admin (§4.23). A therapist reaches only their own sessions and caseload; anything else answers 404 (§4.2, §4.4, case 5). The database decides when a session can be recorded and what a correction does (migration 0036). Every look writes an access-log row, refused ones too, with no search word, email or phone in it (§10.5, §10.8). Nothing here queues an email.

| Route | Access | What it does | Answers |
|---|---|---|---|
| `POST /staff/clients/search` | Staff | A page of 8 clients in name order. Body: `list` (`active`, `inactive`), `q`, `skip`. A POST so the typed name is in no address or log; it changes nothing | 200; 400 |
| `GET /staff/clients/:clientId` | Staff | One client: age, family, upcoming and past sessions, what the family can book, the AAC state. No phone, and no email of a parent without an account | 200; 400; 404 |
| `PUT /staff/clients/:clientId/services` (key) | Office | Sets the whole list of services the family can book (`bookingTypeIds`). Opening one needs the service before it done; ending one never does, and booked sessions stay | 200; 400 (field `bookingTypeIds`: `unknownService`); 404; 409 `step_not_done` |
| `GET /staff/guardians/:guardianId/contact` | Office | The phone, and the email on file of a parent without an account, through `lfh.guardian_contact()`, and `ownContact` (an adult who is their own contact) | 200; 400; 404 |
| `PUT /staff/guardians/:guardianId/email` (key) | Office | Changes the email on file while the parent has no account (ADR 0025), and clears its "not delivered" mark | 200; 400 (field `email`: `same`); 404; 409 `has_account` |
| `GET /staff/session-history?clientId=&month=` | Staff | Sessions to record and one month (`YYYY-MM`) of recorded ones, for everyone or one client. With no `month`, the newest month that has any | 200; 400; 404 |
| `GET /staff/appointments/:appointmentId/clients/:clientId/record` | Staff | One client's record of one session: its `version`, the suggested session number, and `effects`, what correcting it would change (`requestIfMissed` is only for a record that says attended; on a first record it is null) | 200; 400; 404; 409 `session_changed` |
| `PUT /staff/appointments/:appointmentId/clients/:clientId/record` (key) | Staff | Records or corrects attendance and the session number together. Takes `attended`, `sessionNumber` (or null) and `version`. The completed step and the AAC request change in the same transaction | 200; 400 (field `sessionNumber`: `noProgram`); 404; 409 `session_not_started`, `payment_needed`, `session_changed`, `already_recorded`, `nothing_changed` |

## Routes (Launch 2: Add a family)

ADR 0054; `SKILL.md` §3.17, §3.22, §5.34. Office only (§4.23): a therapist or a parent gets 403. Every answer is `Cache-Control: no-store`. Names, emails and phones travel only in a body. The database decides what is a match, who may be linked and who may be corrected (migration 0037). Every match shown and every read or correction writes an access-log row with IDs only (§10.5). Nothing here queues an email or makes an invite.

| Route | Access | What it does | Answers |
|---|---|---|---|
| `POST /staff/families/matches` | Office | Likely matches for details not saved yet: `clients` (same full name and birth date), `contacts` (same email or phone), `requests` (a waiting child request). Says only whether an email or phone is the same, never the value | 200; 400 (`required`, `nothingToCompare`) |
| `POST /staff/families` (key) | Office | Saves the contact, the client and their confirmed link together or not at all. `guardianId` or a new contact; `clientId` or a new client; `relationship` (`self` = an adult who is their own contact); `identityChecked`; `differentFrom` (matches already judged someone else) | 201 saved; 200 with `matches` and nothing saved, when there is a match not in `differentFrom`; 400 (`emailOrPhone`, `adultOnly`, `notSamePerson`, `sameAsClient`, `onRecordOrNew`, `phone`, `realDate`, `notAfterToday`); 404; 409 `check_required`, `request_needed`, `already_linked` |
| `PUT /staff/clients/:clientId/details` (key) | Office | Corrects the client's name and birth date, at the `version` the page showed. `outsideAge` lists the coming sessions the age rule no longer allows; none is moved or cancelled | 200; 400; 404; 409 `details_changed`, `nothing_changed` |
| `PUT /staff/guardians/:guardianId/contact` (key) | Office | Corrects the name and phone of a contact with no account, at the `version` shown | 200; 400 (field `phone`: `emailOrPhone`); 404; 409 `has_account`, `own_contact` (a name change for an adult's own contact: correct the client's name, which changes both; nothing is saved), `details_changed`, `nothing_changed` |

`GET /staff/clients/:clientId` also gives the office `onFile` (with its `version`), `family[].version` and `upcoming[].outsideAge`, and everyone `family[].hasEmail`. `GET /staff/guardians/:guardianId/contact` also gives `name` and `version`. One staff appointment, and the booked, moved and cancelled answers, give `seats[].guardianHasEmail` (whether this session's emails reach the contact: false with no address, and false when their link to that seat's client has ended, §8.25) and `seats[].guardianLinkEnded` (that link has ended, so the page gives the true reason and never "no email on file"; it never says why the link ended). Both are `null` for a therapist who no longer sees that contact or that seat's client, even when they still see the contact through another client: the page says it can't tell. The cancelled answer gives them for the seats it cancelled too. They also give `seats[].seatId` for "Add payment screenshot", so the page doesn't have to open the client's record (and log a visit) to find it.

## Routes (Launch 2: Account details and link fixes)

ADR 0055; `SKILL.md` §3.17, §3.24, §8.25. Every answer is `Cache-Control: no-store`, and every write needs an `Idempotency-Key`. No route takes a user or contact ID for the parent: the API finds them from the session, and a body naming one is refused (§11.6). Names and phones travel only in a body. The database decides who may change what (migration 0040). Pages carry `OPEN §16.90` and exist only where accounts are on.

| Route | Access | What it does | Answers |
|---|---|---|---|
| `GET /portal/account` | Parent | Their own name, phone, email and whether they are their own contact (an adult client) | 200 |
| `PUT /portal/account/name` (key) | Parent | Changes their own name: the contact record and the account name together; queues one notice email with no values. The same name again answers 200 with the details, and nothing is queued | 200; 400; 404 (no confirmed link yet); 409 `own_contact` (an adult who is their own contact asks the clinic) |
| `PUT /portal/account/phone` (key) | Parent | Changes their own phone, with the current password (checked through `lfh_auth`; the password is never stored with the request); never empty; marks "changed by the parent" with the date; queues one notice email with no values. The same number again answers 200 with the details, and nothing is queued | 200; 400 (`phone`), 400 `password_wrong` (counts toward §3.18); 404 (no confirmed link yet); 429 `too_many_attempts` with `Retry-After` |
| `GET /staff/links/:linkId` | Office | One confirmed or ended link: relationship, who linked and when, the identity check, the contact's phone flag (`phoneChangedAt`), the sessions booked with that contact. Writes an access-log row (§10.5) | 200; 404 |
| `PUT /staff/links/:linkId/relationship` (key) | Office | Corrects the relationship of a confirmed link; `identityChecked` needed when the contact has an account; never to or from `self` | 200; 400; 404; 409 `check_required`, `nothing_changed`, `self_link`, `link_ended`, `not_confirmed` |
| `POST /staff/links/:linkId/end` (key) | Office | Ends a confirmed link with a `reason` from the fixed list (no notes). Cancels that person's pending notices about the client and withdraws their waiting AAC requests for the client; sessions booked with them stay booked and are flagged | 200; 400 (`reason`); 404; 409 `already_ended`, `not_confirmed` |

The email change uses the existing `/auth/email` and `/auth/email/confirm` (§3.17). `GET /staff/clients/:clientId` also gives the office `family[].linkId` and `linkedAt`, `endedLinks` (who, when, reason; nothing deleted), and `upcoming[].contactName` and `contactLinkEnded`. `GET /staff/guardians/:guardianId/contact` and `/phone` also give `phoneChangedAt`.

## Error codes

### Every route
| Status | `code` | Meaning |
|---|---|---|
| 400 | `bad_request`, `invalid_json`, `validation_failed` | Bad body. `validation_failed` lists the fields |
| 401 | `unauthorized` | No live session |
| 403 | `forbidden` | Signed in, but this role may not call the route. Parents asking for another family's record get 404, never 403 (`SKILL.md` §4, permission case 1) |
| 403 | `origin_not_allowed` | State-changing request from another origin (§3.12) |
| 413 | `payload_too_large` | Body too big |
| 415 | `unsupported_media_type` | Not JSON |
| 409 | `request_in_progress` | Same `Idempotency-Key` still running (§11) |
| 422 | `idempotency_key_reused` | Same `Idempotency-Key` with a different body |
| 503 | `database_unreachable` | The database can't be reached |

### Sign-in and accounts
| Status | `code` | Meaning |
|---|---|---|
| 401 | `sign_in_failed` | Wrong email or password, or an account that can't sign in. It never says which (§3.15) |
| 401 | `second_factor_required` | A staff session that hasn't done step 2 called a staff route (§3.13, case 10) |
| 400 | `second_factor_required` | `reset-password` for a staff account without the authenticator or recovery code (§3.16) |
| 400 | `second_factor_invalid` | Wrong authenticator or recovery code |
| 400 | `code_invalid` | Wrong, used, replaced or expired email code (§3.5, §3.6) |
| 400 | `password_wrong` | Wrong current password on a re-check: change of email (§3.17), first authenticator set-up, or new recovery codes (ADR 0044). It counts toward the cool-down (ADR 0015) |
| 400 | `password_required` | First authenticator set-up without the current password on a session 5 minutes old or older; new recovery codes without it at any time (`SKILL.md` §3.13, ADR 0044) |
| 409 | `email_unavailable` | The new email can't be used. It doesn't say why |
| 400 | `setup_expired` | First authenticator set-up: the sealed setup key was altered, belongs to another session, or is more than 10 minutes old. The page fetches a new key (Q4 ruling) |
| 409 | `authenticator_already_set_up` | The account already has an authenticator, for example set up in another tab or by someone else. Screen A-06c tells her to contact the project owner (ADR 0044) |
| 400 | `invite_invalid` | Invite code wrong, used, expired, voided, recorded for another email, or made for a contact with no email on record. One answer for every reason. On sign-up the field error is on `inviteCode` |
| 429 | `invite_locked` | Too many wrong invite codes |
| 409 | `invite_needs_staff` | The invite must be finished by the clinic (for example, a duplicate check, §3.21) |
| 429 | `too_many_attempts` | Cool-down after 5 wrong tries (ADR 0015) or the per-IP limit. The same words for both, so they don't say which; on the six routes of ADR 0068 the per-IP limit answers sooner, which says nothing about the email. The code-send limit (5 per hour) never answers 429: the route still answers 202 and sends nothing, so it can't reveal an account (§3.15). On `POST /auth/forgot-password`, `POST /auth/verify-email/resend` and `POST /auth/sign-up` a busy account row (the short lock wait) also answers 202 and sends nothing, never 429 (ADR 0035 Decision 2). On `POST /auth/reset-password` and `POST /auth/verify-email` only the right emailed code gets this answer during the cool-down; a wrong code gets 400 `code_invalid`, like an email with no account. A busy account row on these two also answers 400 `code_invalid` (ADR 0067). At `POST /auth/sign-in` a busy account row answers 429 with no `Retry-After` (accepted, ADR 0070 Decision 4). `Retry-After` gives the wait in seconds when it is known; the screen shows "Try again at HH:MM" in Manila time |

### Availability, time off, links and calendar
| Status | `code` | Meaning |
|---|---|---|
| 404 | `not_found` | The therapist, time off or appointment does not exist, or is not the caller's to see. One answer for both (§4.4, case 5) |
| 404 | `not_on_calendar` | `me` was used by an account that has no therapist row (a coordinator or admin) |
| 409 | `hours_overlap` | The day's hours overlap each other or hours already set (database exclusion constraint, `23P01`) |
| 409 | `time_off_overlaps` | The time off overlaps time off already saved (database `WITHOUT OVERLAPS`, `23P01`) |
| 409 | `appointment_not_online` | A link was set on a face-to-face session (§7.12) |
| 409 | `appointment_closed` | The session is cancelled or over, so its link can't change |

Field codes inside `validation_failed`: `not_https`, `too_long`, `not_a_link` (links); `in_the_past`, `not_after_start`, `order`, `mode`, `overlap` (hours and time off).

### Booking
| Status | `code` | Meaning |
|---|---|---|
| 400 | `idempotency_key_required` | A book, move or cancel request came without an `Idempotency-Key` |
| 403 | `exception_office_only` | Only a coordinator or admin may book an exception (§5.17) |
| 404 | `not_found` | Not there, or not the caller's. A parent also gets it for another family's client, and for a session that is full or already holds their family (staff get `appointment_full`) |
| 409 | `slot_taken` | The time was taken a moment ago (database constraint; FR-24) |
| 409 | `child_already_booked` | The client already has a session that overlaps (§6.3) |
| 409 | `rule_not_met` | A booking rule is not met; the fields list which (`age`, `prerequisite`, `eligibility`, `duration`). An exception sets aside `age`, `prerequisite` and `eligibility` only; `duration` is never set aside through the API |
| 409 | `consent_required`, `online_closed` | An online session needs the consent; or online booking is closed because no consent wording is approved |
| 409 | `mode_not_allowed`, `service_not_offered`, `not_open_for_booking` | The service is not offered that way, can't be booked here, or can't be booked online yet |
| 409 | `payment_needed` | The seat waits for an approved payment proof; nothing sets this aside (§5.23) |
| 409 | `appointment_full` | Staff only: the session can't take that client |
| 409 | `appointment_closed` | The session is cancelled or over |
| 409 | `outside_booking_window`, `outside_working_hours` | Parent: the time is too soon, too far ahead, or outside the hours |
| 409 | `too_late_to_change` | Parent: past the cut-off for moving or cancelling (§5.15) |
| 409 | `first_session_by_clinic`, `contact_clinic` | Parent: the clinic books this one; the screen says to contact the clinic |
| 409 | `invite_not_possible` | The family already has a portal account |
| 409 | `invite_needs_email` | The contact has no email on record. Add one first (ADR 0071) |
| 503 | `try_again` | The database refused after one retry (deadlock) |

`request_in_progress` and `idempotency_key_reused` are under "Every route".

### Add a family
| Status | `code` | Meaning |
|---|---|---|
| 409 | `check_required` | The contact has a portal account, and the identity check was not confirmed (§3.22) |
| 409 | `request_needed` | The client is on record and the contact has an account: that parent asks for the link first (§3.22) |
| 409 | `already_linked` | This contact and client are linked, or a request for it is waiting |
| 409 | `details_changed` | Someone saved a change since the page was opened. The answer holds no details; the page reads them again |
| 409 | `nothing_changed` | The new details are the same as the ones on record |
| 409 | `has_account` | The contact has a portal account and changes their own details (§3.17) |

### Account details and link fixes
| Status | `code` | Meaning |
|---|---|---|
| 400 | `password_wrong` | The current password is wrong; it counts toward the §3.18 limit |
| 409 | `own_contact` | An adult who is their own contact asks the clinic to change their name (ADR 0055 Decision 13) |
| 409 | `self_link` | An own-contact link is never corrected to or from another relationship, only ended |
| 409 | `link_ended` | The link has already ended |
| 409 | `not_confirmed` | Only a confirmed link is corrected or ended here; a waiting request is answered in Child links |
| 409 | `already_ended` | Someone ended this link since the page was opened |

### Payment screenshots
| Status | `code` | Meaning |
|---|---|---|
| 400 | `idempotency_key_required` | An upload, approve or reject came without an `Idempotency-Key` |
| 400 | `validation_failed`, field `image`: `not_an_image` | The bytes are not a PNG, JPEG or WebP picture |
| 400 | `validation_failed`, field `image`: `too_large` | The picture is larger than 5 MB |
| 404 | `not_found` | The seat or proof does not exist, or is not the caller's. One answer for both (§4.4, case 15) |
| 409 | `already_paid` | A screenshot for this seat was already approved, so the seat is confirmed. Nothing was added |
| 409 | `session_cancelled` | The session or seat was cancelled. Nothing was added |
| 409 | `seat_not_open` | The seat can't take a screenshot now for another reason. Nothing was added |
| 409 | `proof_waiting` | A screenshot for this seat is already waiting for review (one at a time) |
| 409 | `proof_limit` | The seat already holds 3 screenshots, staff uploads included (ADR 0047 Decision 3) |
| 409 | `proof_not_waiting` | Approve or reject: the proof was decided a moment ago, or is no longer waiting. Nothing was changed |
| 409 | `link_ended` | Approve: the contact's link to the client has ended, so the seat can't be confirmed (§5.18). The proof still waits; it can be rejected. Nothing was changed |
| 409 | `seat_not_confirmed` | Approve: the seat could not be confirmed, so the proof was not approved. Nothing was changed. Where the seat's own rule is known, the booking code is given instead (for example `appointment_full`, `child_already_booked`, `consent_required`) |
| 429 | `too_many_uploads` | More than 30 uploads in an hour from this account. `Retry-After` gives the wait in seconds |
| 503 | `try_again` | The database refused after one retry (deadlock) |

### Clients and Session history
| Status | `code` | Meaning |
|---|---|---|
| 409 | `session_not_started` | The session's start time has not come yet (`LF045`) |
| 409 | `payment_needed` | The seat waits for an approved payment proof, so it can't be recorded (§5.23) |
| 409 | `session_changed` | The session was moved or cancelled since the page read it |
| 409 | `already_recorded` | Someone recorded or corrected it since the page read it. Nothing was saved |
| 409 | `nothing_changed` | The record already says this |
| 409 | `session_recorded` | Staff: a recorded session can't be moved or cancelled, only corrected (`LF046`). A parent gets `appointment_closed` |
| 409 | `step_not_done` | The service that comes first isn't done, so this one can't be opened to the family |
| 409 | `has_account` | The parent has a portal account and changes the email there (§3.17) |

### My children and child link requests
| Status | `code` | Meaning |
|---|---|---|
| 400 | `idempotency_key_required` | A write came without an `Idempotency-Key` |
| 400 | `validation_failed` | Field codes: `minLength`, `maxLength`, `plainText`, `realDate`, `notTooEarly` (before 1900), `notAfterToday` (Manila), `under18`, `isIn` |
| 404 | `not_found` | Not there, or not the caller's. One answer for both (§4.4, case 1) |
| 404 | `record_not_found` | Office: that child is not in the clinic's records |
| 409 | `account_not_linked` | Parent: the account has not used its invite code yet |
| 409 | `already_on_list` | Parent: the child is already linked or waiting on this parent's own list. It never looks at other records |
| 409 | `already_answered` | Parent: the clinic has answered this request, so it can't be edited or withdrawn |
| 409 | `request_changed` | Office: the parent changed the details after the office opened the request. Nothing was changed |
| 409 | `request_withdrawn`, `request_answered` | Office: the request no longer waits. Nothing was changed |
| 409 | `match_found` | Office: confirming as new, but a record matches that isn't in `differentFrom` |
| 409 | `check_required`, `already_linked` | Office: the identity check wasn't confirmed, or the parent is already linked to that child |
| 429 | `too_many_requests` | Parent: over the daily limit, a clinic setting (§3.23). `Retry-After` gives the wait in seconds |

`LF041` (daily limit) and `LF042` (edit after an answer) have no answer of their own: the API locks and checks first, and the database is the last line of defence.

### AAC screening requests
| Status | `code` | Meaning |
|---|---|---|
| 400 | `validation_failed` | Field codes as for the other forms, plus `onlyWithTool` (a tool name without a board, app or device) |
| 404 | `not_found` | Not there, or not the caller's. One answer for both (§4.4, case 1) |
| 409 | `already_requested` | Parent: this child already has an open request (one per child, enforced in the database) |
| 409 | `request_not_possible` | Parent: the child can't get a new request here now (a done screening, a request closed lately, 18 or over, or a link to oneself) |
| 409 | `already_answered` | Parent: the request is booked or closed, so it can't be withdrawn |
| 409 | `request_withdrawn`, `request_answered` | Office: the request no longer waits, or changed since it was opened. Nothing was changed |
| 409 | `request_withdrawn_link_ended` | Office: the request was withdrawn when the clinic ended the sender's link to the child (ADR 0055 Decision 14). Nothing was changed |
| 409 | `child_not_linked` | Office: confirm the child link first, then book |

### From the database
The `LFxxx` and `23P01` codes are listed in `db/data-model.md` §3.10. Each one gets a row here when the increment that can raise it is built. The database is the rule; these are its words for the caller (`SKILL.md` §6.11, §11.4). A database error not listed here answers 500 with no detail (§11.3).

Raised by booking (Increment 3):

| Database code | Answers |
|---|---|
| `23P01` on `appointment_therapist_no_overlap` or `appointment_room_no_overlap` | 409 `slot_taken` |
| `23P01` on `participant_client_no_overlap` | 409 `child_already_booked` |
| `42501`, `LF022` | 404 `not_found` (`LF022` on Booking requests Confirm: 409 `link_ended`) |
| `LF001`, `LF021` | Parent: 404 `not_found`. Staff: 409 `appointment_full` |
| `LF002` | 409 `mode_not_allowed` |
| `LF004` | 409 `rule_not_met`, field code `age` |
| `LF016` | 409 `rule_not_met`, field code `prerequisite` |
| `LF019` | 409 `rule_not_met`, field code `eligibility` |
| `LF015` | 409 `rule_not_met`, field code `duration` |
| `LF005` | 409 `outside_booking_window` |
| `LF006` | 409 `too_late_to_change` |
| `LF007` | 409 `consent_required` |
| `LF009` | 409 `service_not_offered` |
| `LF010` | 409 `outside_working_hours` |
| `LF017` | 403 `exception_office_only` |
| `LF018` | 409 `contact_clinic` |
| `LF020` | 409 `first_session_by_clinic` |
| `LF023` | 409 `not_open_for_booking` |
| `LF031` | 409 `payment_needed` |

Raised by payment screenshots (migrations 0007 and 0016):

| Database code | Answers |
|---|---|
| `42501`, `23503` | 404 `not_found` |
| `LF030` | 409 `proof_limit` |
| `23505` on the one-waiting index | 409 `proof_waiting` |
| `23514` on the image checks | 400 `validation_failed`, field `image`: `not_an_image` |
| `LF032` on upload | 409 `already_paid`, `session_cancelled` or `seat_not_open`: the API reads the seat again to say which |
| `LF032` on approve or reject | 409 `proof_not_waiting` |
| `LF022` on approve | 409 `link_ended` (the link ended while the approval waited its turn) |
| Any other `LFxxx` or `23xxx` on approve | the booking answer above where one is listed, else 409 `seat_not_confirmed` |
| `40P01` | 503 `try_again` |

Raised by AAC screening requests (migrations 0025 and 0026):

| Database code | Answers |
|---|---|
| `23505` on `screening_one_open` | 409 `already_requested` |
| `LF043` | 409 `request_not_possible` |
| `LF044` | 409 `child_not_linked` |
