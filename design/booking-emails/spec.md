# Booking emails: wording spec (ADR 0046 step (a))

Status: **DRAFT for the Full-Stack Developer.** Date: 2026-12-12. Author: UI/UX & Content Designer.

- **Not approved.** Every string here waits for the clinic's wording approval (`SKILL.md` §16.32). Strings that state a clinic **policy** are also tagged `NEEDS CLINIC APPROVAL`; a string that says anything clinical is tagged `NEEDS SLP APPROVAL` (§14.1). Nothing here is shipped as approved (§14; CLAUDE.md Definition of Done).
- **Wording only.** No screens. `preview.html` in this folder renders sample emails with made-up data (§1.3) so the clinic can read them as a family would; it is not a build reference for layout beyond the HTML notes in §7.
- This spec **adds no rule**. Where a string depends on a rule it cites `SKILL.md`, the PRD, `db/data-model.md` (DM) or a migration. Values (fees, address, phone, Messenger link, notice period, reminder timing) are **placeholders in curly brackets**, never typed in.
- Sources read: ADR 0046; `SKILL.md` §5.16, §5.23–5.27, §7.4–7.16, §8.1–8.24, §10.8, §13, §14; PRD J3a, J5, J6, FR-27, FR-30a, FR-36–FR-39; DM 1.9, 1.12, 3.7, 4.6 (worker grants), 4.7; `db/migrations/0006_notifications_privacy.sql` (`enqueue_participant`, `enqueue_reminders`, the reschedule trigger); `apps/api/src/notifications/code-emails.ts`; `design/first-staff-sign-in/notes.md` W37; `design/parent-booking/spec.md` §3 and §6.

---

## 1. Which emails, and when

The kinds below are the ones the database already queues for a family's single-client booking (DM 1.12 `notification_kind`; migration 0006). **No new kind is proposed.**

| Email | `notification_kind` | Queued when (migration 0006) | Zoom link allowed in body? | String IDs |
|---|---|---|---|---|
| **Waiting for payment** | `booking_received`, seat `payment_required = true` | a seat is inserted as `pending` (by staff or parent) | **No** (§7.9: confirmed seat only) | E20–E28 |
| **Booking received, waiting for the clinic** | `booking_received`, seat `payment_required = false` | same | **No** | E30–E33 |
| **Confirmed** | `booking_confirmed` | a seat becomes `confirmed` (also when a payment proof is approved, §5.25) | **Yes**, online + confirmed + setting on (§7.9, §7.10; DM 4.7 `meeting_link_for_notification`) | E40–E46 |
| **Changed** (moved, or mode / therapist / room changed) | `appointment_rescheduled` | `appointment.revision` rises (slot, mode, therapist or room change, DM 1.6 `revision`), to each `pending` or `confirmed` seat | **Yes**, for a confirmed seat of an online, confirmed appointment + setting on, same limits as Confirmed (§7.9; ADR 0046 amendment 2026-12-12, O1). Never for a pending seat | E50–E58 |
| **Cancelled** | `appointment_cancelled` | a seat becomes `cancelled` | **No** | E60–E68 |
| **Reminder** | `reminder` | for a `confirmed` seat, one per `clinic_setting.reminder_offsets` value still in the future (§8.19) | **Yes**, same conditions as Confirmed | E70–E75 |

**Is there a separate "waiting for your payment" email? No new kind; it is a variant of `booking_received`.**
- A seat that needs payment always starts `pending` (§5.23), and inserting a `pending` seat queues `booking_received` (migration 0006 `enqueue_participant`). That is the moment the family must be told to pay, so the paid variant of `booking_received` *is* the "waiting for your payment" email.
- The worker can tell the two variants apart: it has `SELECT (payment_required)` on `appointment_participant` (DM 4.6, F17 grant).
- Payment-proof events (upload, approve, reject) queue **no** email of their own (DM 1.9, `WAITING §16.32`). Approving sends the ordinary **Confirmed** email because it confirms the seat (§5.25); that email carries a "we received your payment" line (E43). A **rejected** proof sends nothing today: open question O3.

**Not written here** (not reachable in Launch 2, §5.30, or not booking emails): `seat_confirmed`, `seat_waitlisted`, `seat_offered`, `class_confirmed`, `class_cancelled`, the code emails, staff notices, and push text (§8.11). If `seat_confirmed` is ever sent, it reuses the Confirmed text **without** the Zoom block, because `meeting_link_for_notification()` refuses that kind (DM 4.7).

---

## 2. What may appear, and what never does

| Item | In subject / preview? | In body? | Why |
|---|---|---|---|
| Date and start time | Subject: yes (short date, and start time in the reminder). Preview: no | Yes | FR-37 allows date and time; §8.9 |
| Service name (e.g. "Initial Assessment") | **No** | Yes | §8.9 ("therapy details"); §8.10 allows it in the body |
| Mode (online / face-to-face) | No (kept out to keep subjects short) | Yes | §8.10 |
| Zoom link | **Never** | Only E46 / E56a / E74 cases | §7.8, §7.9 |
| Guardian's name | Never | Greeting only (E1) | DM 1.9 (R5: explicit preview line so the greeting never becomes the preview), §16.15 |
| **Child's name** | **Never** | **No** (decision below) | §8.9, FR-37; DM 1.9 |
| Therapist name | Never | No | §8.10 does not list it; §14.3; open question C6 |
| Room | Never | No | Not in the §8.10 list |
| Clinic address (face-to-face) | Never | Yes, as a placeholder | The clinic's own public address, not appointment data; see open question O7 |
| Fee amount, payment reference, screenshot, file name | Never | Never (amount: only after §16.64, see E24) | §5.27, §14.5 |
| Any health information about the child | Never | Never | §8.10 |

**Decision: the child's first name is not in the body either.**
- Rule: the outbox worker has no grant on `lfh.client` and no `client_id` on the seat, "so no template can name a child; adding one needs an ADR" (DM 1.9 and 4.6 F17; §16.15). The email kinds above are rendered by that worker (§8.2, §8.5).
- Reason beyond the rule: a forwarded or shared inbox, or a mistyped address for a family the clinic booked by phone (ADR 0046), would reveal that a named child is in speech therapy. Date, time and service are enough to tell sessions apart.
- Cost: a family with two children in therapy at once must tell them apart by service and time. If the clinic finds this confusing, it is an ADR question (O4), not a wording change.

---

## 3. Placeholders

Every value comes from data the worker may read at send time, or from a clinic-approved setting. Nothing is copied into the outbox `payload` (§8.8; DM 1.9 payload CHECK).

| Placeholder | Source | Status |
|---|---|---|
| `{guardian_name}` | guardian record (greeting only, §16.15). If empty: greeting becomes "Hello," | data |
| `{service}` | the booking type's display label | data; labels themselves `NEEDS CLINIC APPROVAL` if not yet approved |
| `{date}` | appointment `slot` start, Manila (format §4) | data |
| `{short_date}` | same, short form for subjects (§4) | data |
| `{time_range}` | `slot` start and end, Manila (§4) | data |
| `{start_time}` | `slot` start, Manila | data |
| `{relative_day}` | "today", "tomorrow" or "on {short_date}", computed in Manila at send time | data |
| `{clinic_name}`, `{clinic_short_name}` | `CLINIC.name`, `CLINIC.shortName` (as the code emails) | from `00 Project Brief.md` |
| `{clinic_address}` | `CLINIC.address` | `NEEDS CLINIC APPROVAL` (confirm the exact line for emails) |
| `{clinic_phone}` | `CLINIC.phoneDisplay` | `NEEDS CLINIC APPROVAL` |
| `{messenger_url}` | `MESSENGER_URL` | `NEEDS CLINIC APPROVAL` (already flagged in `apps/api/src/clinic.ts`) |
| `{directions_note}` | clinic setting; optional, line left out when empty | `NEEDS CLINIC APPROVAL` |
| `{arrival_note}` | clinic setting; optional | `NEEDS CLINIC APPROVAL` |
| `{notice_period}` | the move / cancel notice period (FR-27; booking rules Q16), worded e.g. "24 hours" | `NEEDS CLINIC APPROVAL` `NEEDS SLP APPROVAL` (the window binds only once the SLP approves it, §5.3) |
| `{payment_how}` | E24a until §16.64 is settled; then E24b | `NEEDS CLINIC APPROVAL` |
| `{fee_label}`, `{fee_amount}` | `lfh.fee` (worker has SELECT, DM 4.6); used **only** after §16.64 | `NEEDS CLINIC APPROVAL` |
| `{payment_details}` | GCash name / number or bank details, a server-side setting like the fee list (§14.5) | `NEEDS CLINIC APPROVAL` (O-question C1) |
| `{zoom_link}` | `lfh.meeting_link_for_notification()` at send time, never stored (§7.10) | data |
| `{prepare_url}` | `https://{site}/prepare-online` (the §7.16 page, built) | data |
| `{portal_appointment_url}` | `https://{site}/portal/appointment?id={appointment_id}` (route from `design/parent-booking/spec.md` §1; ID in the query string) | data; see O6 |

---

## 4. Format and voice (where this follows the code emails)

**Follows `apps/api/src/notifications/code-emails.ts` and W37:**
- Subject ends with ` - {clinic_short_name}` (hyphen with spaces), as `Confirm your email - Love Faith Hope`.
- An explicit, generic **preview line**, rendered as the hidden first element of the HTML part (the code emails' `page()` and `PREVIEW_STYLE`).
- Plain text and HTML carry the same sentences in the same order.
- HTML base style: Arial/Helvetica, 16 px, line-height 1.5, navy `#315166`, max width 640 px (`STYLE` in code-emails.ts).
- Short plain sentences, one idea each; a "if this wasn't you" line (W37's "If it wasn't you…", here E17).
- Times from the same Manila formatter (`manilaDateTime`, `Intl` `en-PH`, `Asia/Manila`, 12-hour), so a date reads "January 18, 2027" and a time "10:00 AM".

**Differs, and why:**
| Code emails | Booking emails | Why |
|---|---|---|
| Greeting "Hello," for everyone | "Hello {guardian_name}," (fallback "Hello,") | A booking email is a relationship email to an anxious parent; DM 1.9 and §16.15 let the worker read the guardian's name for the greeting. The preview line is explicit, so the name never shows in the inbox list. |
| Date with no weekday | `{date}` = weekday + date: **"Monday, January 18, 2027"** (`weekday: 'long'` added) | A family reads it days later and plans around the weekday. |
| — | `{short_date}` = **"Mon, January 18"** (subjects only) | Keeps subjects under about 60 characters on a phone. |
| "(Manila time)" (W37, a staff email) | **"(Philippine time)"** | Matches the parent screens (`design/parent-booking/spec.md` S4). Same zone. |
| Footer: clinic name only | Footer E16: name, address, phone, Messenger, then E17 | A family with no account has no portal; the email is their only reference for how to reach the clinic. |

**`{time_range}`:** "10:00 to 11:00 AM" when both ends share AM/PM, else "11:30 AM to 12:30 PM" (same rule as the parent screens, spec §6). Always followed by " (Philippine time)" on the Time line.

**Taglish:** only "Salamat po!" (E15), the same line the parent screens use (`design/parent-booking/spec.md` §6), next to the English sign-off. `NEEDS CLINIC APPROVAL`.

---

## 5. Shared strings

Used by several emails. Each email in §6 lists which ones it uses and in what order.

| ID | Text (plain) | Used when | Flag |
|---|---|---|---|
| **E1** | `Hello {guardian_name},` (no name: `Hello,`) | every email | — |
| **E2** | Details block, one line each: `Service: {service}` / `Date: {date}` / `Time: {time_range} (Philippine time)` / `How: {mode_text}` | every email | — |
| **E3** | `{mode_text}` online: `Online, by Zoom` | online | — |
| **E4** | `{mode_text}` face-to-face: `Face-to-face, at the clinic` | face-to-face | — |
| **E5** | Face-to-face place: `Where: {clinic_address}` then, if set, `{directions_note}` | face-to-face, in E2 after "How" | address and note `NEEDS CLINIC APPROVAL` |
| **E6** | `Your Zoom link:` then `{zoom_link}` on its own line. HTML: a button **Join on Zoom** and the full link as text under it (§7) | only where §1 says "Yes" and the function returned a link | — |
| **E7** | `Open the link a few minutes before {start_time}. The therapist will let you in from the Zoom waiting room.` | with E6 | `NEEDS CLINIC APPROVAL` `NEEDS SLP APPROVAL` (describes the therapist's practice, §7.15; `SKILL.md` §16.83) |
| **E8** | `Please keep this link within your family. Don't post or forward it.` | with E6 | `NEEDS CLINIC APPROVAL` (policy) |
| **E9** | `First time online with us? See how to get ready: {prepare_url}` HTML link text: **How to prepare for an online session** | online emails (E2x, E3x, E4x, E5x, E7x) | — |
| **E10a** | `Your Join button shows in the portal shortly before the session.` | online, **with** account, when no link was returned (setting off, or no link set) | — |
| **E10b** | `The clinic will send you the Zoom link before your session. If you don't have it by the day before, please reply to this email or message us.` | online, **no** account, when no link was returned | `NEEDS CLINIC APPROVAL` ("by the day before"); see O2 |
| **E11** | Account: `You can see this session in your portal.` then button **Open in portal** (plain text: `Open in portal: {portal_appointment_url}`) | family **with** an account (§8.10). When the email also has the Join on Zoom button, "Open in portal" is a text link instead (one button per email, §7) | — |
| **E12** | `Questions? Reply to this email or message us on Messenger: {messenger_url}` | every email, both variants (Reply-To is the clinic inbox, §8.14) | — |
| **E13** | Account: `Need to move or cancel? You can do it in the portal up to {notice_period} before the session. After that, please message or call us.` | with account; Confirmed, Changed, Reminder (not in a pending email: see E27) | `NEEDS CLINIC APPROVAL` `NEEDS SLP APPROVAL` (FR-27 notice period; §5.3) |
| **E14** | No account: `Need to move or cancel? Please reply to this email or message us at least {notice_period} before the session.` | no account; same emails | `NEEDS CLINIC APPROVAL` `NEEDS SLP APPROVAL` (FR-27 notice period, §5.3; whether a no-account family may move by message, C2) |
| **E15** | `Salamat po!` then `{clinic_name}` | every email, above the footer | Taglish, `NEEDS CLINIC APPROVAL` |
| **E16** | Footer: `{clinic_name}` / `{clinic_address}` / `Call: {clinic_phone}` / `Messenger: {messenger_url}` | every email | values `NEEDS CLINIC APPROVAL` |
| **E17** | `You got this email because a session was booked for your family with {clinic_short_name}. If you don't know about this booking, please reply and tell us.` | every email, last line | — |

**Account or not:** "with an account" = the guardian record is linked to an active parent account (D1). With an account: E11, E13. Without: no E11, E14 instead of E13. E12 is in both (the task's "reply to this email or message us" line), so a family without an account is never left without a way to answer.

---

## 6. The emails

Layout of every email, in this order: subject, preview line (hidden first HTML element), E1, lead and status line, E2 (with E5 when face-to-face), steps (E24, payment email only), the online or face-to-face block, E11 (account only), the move / cancel line, E12, E15, E16, E17. Each section below gives its exact order.

### 6.1 Waiting for payment (`booking_received`, `payment_required = true`)

| ID | Part | Text | Flag |
|---|---|---|---|
| **E20** | Subject | `One step left to confirm your booking - {clinic_short_name}` | — |
| **E21** | Preview | `Send us your payment screenshot to confirm your session.` | — |
| **E22** | Lead | `Your session is booked, but it is not confirmed yet. It is waiting for your payment.` | — |
| **E23** | Lead, first line, **no account only** | `Thank you for reaching out to {clinic_short_name}. We have booked this session for you.` (before E22) | — |
| **E24** | Steps (a real sequence, numbered) | `To confirm it:` / `1. Pay the {service} fee by GCash or bank transfer. {payment_how}` / `2. {E25}` / `3. We check your payment and email you when your session is confirmed.` | "GCash or bank transfer" follows §5.23 (online only). Step 3 `NEEDS CLINIC APPROVAL` |
| **E24a** | `{payment_how}` until §16.64 | `The clinic will send you the amount and how to pay.` | `NEEDS CLINIC APPROVAL` (§14.5) |
| **E24b** | `{payment_how}` after §16.64 | `{fee_label}: ₱{fee_amount}. Pay to: {payment_details}` | `NEEDS CLINIC APPROVAL` (§14.5, §16.64; C1) |
| **E25a** | Step 2, **with** account | `Upload a screenshot of your payment in the portal.` (the E11 button follows the steps) | — |
| **E25b** | Step 2, **no** account | `Send us a screenshot of your payment: reply to this email with it attached, or send it on Messenger.` | `NEEDS CLINIC APPROVAL` (the clinic receives proofs by email reply and Messenger, ADR 0046 Decision 3; C9) |
| **E26** | Timing | `Please send it before your session.` | `NEEDS CLINIC APPROVAL` (`OPEN §16.58`: no deadline, no "will be cancelled") |
| **E27** | Safety | `We will only ask you for the payment screenshot. Never send anyone your GCash PIN or the one-time code (OTP) sent to your phone.` | `NEEDS CLINIC APPROVAL` |
| **E28a** | Online, setting on | `Once your session is confirmed, we email you the Zoom link.` | — |
| **E28b** | Online, setting off | With account: `Once your session is confirmed, your Join button shows in the portal shortly before the session.` No account: E10b | — |

Order: E1, E23 (no account only), E22, E2 (+E5), E24 with E25a / E25b, E26, E27, E28 + E9 (online), E11 (account), E12, E15, E16, E17. **No** E13/E14 in a pending email: the family has not finished booking yet; E12 covers questions. (If the clinic wants a move / cancel line here too, it is E13 / E14 as written.)

Plain text, online, no account (sample of the assembled email):
```
Hello {guardian_name},

Thank you for reaching out to {clinic_short_name}. We have booked this session for you.
Your session is booked, but it is not confirmed yet. It is waiting for your payment.

Service: {service}
Date: {date}
Time: {time_range} (Philippine time)
How: Online, by Zoom

To confirm it:
1. Pay the {service} fee by GCash or bank transfer. The clinic will send you the amount and how to pay.
2. Send us a screenshot of your payment: reply to this email with it attached, or send it on Messenger.
3. We check your payment and email you when your session is confirmed.

Please send it before your session.
We will only ask you for the payment screenshot. Never send anyone your GCash PIN or the one-time code (OTP) sent to your phone.

Once your session is confirmed, we email you the Zoom link.
First time online with us? See how to get ready: {prepare_url}

Questions? Reply to this email or message us on Messenger: {messenger_url}

Salamat po!
{clinic_name}

{clinic_name}
{clinic_address}
Call: {clinic_phone}
Messenger: {messenger_url}

You got this email because a session was booked for your family with {clinic_short_name}. If you don't know about this booking, please reply and tell us.
```
(The HTML uses the same order; the details sit in a box, §7.)

### 6.2 Booking received, waiting for the clinic (`booking_received`, `payment_required = false`)

Sent when a booking starts `pending` and needs no payment (§5.16; `OPEN §16.24`).

| ID | Part | Text | Flag |
|---|---|---|---|
| **E30** | Subject | `We got your booking - {clinic_short_name}` | — |
| **E31** | Preview | `The clinic will check it and confirm by email.` | — |
| **E32** | Lead | `Thank you, we got your booking. It is not confirmed yet: the clinic checks it and emails you when it is confirmed.` | `NEEDS CLINIC APPROVAL` (§16.24) |
| **E33** | Online | Setting on: `Once it is confirmed, we email you the Zoom link.` Setting off: as E28b | — |

Order: E1, E23 (no account only), E32, E2 (+E5), E33 + E9 (online), E11 (account), E12, E15, E16, E17.

### 6.3 Confirmed (`booking_confirmed`)

| ID | Part | Text | Flag |
|---|---|---|---|
| **E40** | Subject | `Your session is confirmed: {short_date} - {clinic_short_name}` | — |
| **E41** | Preview | Online: `Here are the date, time and how to join.` Face-to-face: `Here are the date, time and place.` | — |
| **E42** | Lead | `Your session is confirmed. Here are the details.` | — |
| **E43** | Payment line, only if the seat has `payment_required` | `We received your payment. Thank you!` | `NEEDS CLINIC APPROVAL`. True by rule: a seat that needs payment is confirmed only by an approved proof (§5.23, §5.25), so the worker needs no payment grant (§5.29) |
| **E44** | Face-to-face, if set | `{arrival_note}` (e.g. how early to come) | `NEEDS CLINIC APPROVAL` |
| **E45** | Initial Assessment only, if set | `{assessment_bring_note}` (what to bring) | `NEEDS SLP APPROVAL` (clinical). Left out until the SLP writes it |
| **E46** | Online block | Link returned: E6, E7, E8, E9. No link: E10a (account) or E10b (no account), then E9 | — |

Order: E1, E42, E43, E2 (+E5), E46 or (E44, E45), E11 (account), E13 / E14, E12, E15, E16, E17.

Plain text, online, with account, link returned (sample):
```
Hello {guardian_name},

Your session is confirmed. Here are the details.
We received your payment. Thank you!

Service: {service}
Date: {date}
Time: {time_range} (Philippine time)
How: Online, by Zoom

Your Zoom link:
{zoom_link}
Open the link a few minutes before {start_time}. The therapist will let you in from the Zoom waiting room.
Please keep this link within your family. Don't post or forward it.
First time online with us? See how to get ready: {prepare_url}

You can see this session in your portal.
Open in portal: {portal_appointment_url}

Need to move or cancel? You can do it in the portal up to {notice_period} before the session. After that, please message or call us.
Questions? Reply to this email or message us on Messenger: {messenger_url}

Salamat po!
{clinic_name}

[E16 footer, E17]
```

### 6.4 Changed (`appointment_rescheduled`)

Queued on any change of time, mode, therapist or room (DM 1.6 `revision`). The worker reads only the **current** details, not the old ones, so the email shows the new details in full and does not say what changed.

| ID | Part | Text | Flag |
|---|---|---|---|
| **E50** | Subject | `Your session has changed - {clinic_short_name}` | — |
| **E51** | Preview | `Here are the new details of your session.` | — |
| **E52** | Lead | `Your session has changed. Here are the new details. Please use these from now on.` | — |
| **E53** | Status, seat `confirmed` | `Your session is still confirmed.` | — |
| **E54** | Status, `pending` + `payment_required` | `It is still waiting for your payment. Please send your payment screenshot before the session, as in our earlier email.` | `NEEDS CLINIC APPROVAL` (parent-booking C5: a move keeps the seat's status) |
| **E55** | Status, `pending`, no payment | `It is still waiting for the clinic to confirm it. We'll email you when it is confirmed.` | `NEEDS CLINIC APPROVAL` (§16.24) |
| **E56a** | Online, seat `confirmed`, appointment confirmed, link returned | The link block as in Confirmed: E6, E7, E8, then E9. Body only; never in E50 or E51 (§7.8, §7.9; ADR 0046 amendment, O1 decided 2026-12-12) | as E7 (`NEEDS SLP APPROVAL` included, `SKILL.md` §16.83), E8 |
| **E56b** | Online, seat `confirmed`, no link returned (setting off, or no link set) | E10a (account) or E10b (no account), then E9 | as E10b |
| **E56c** | Online, seat `pending` | E28a / E28b. **No link** for a pending seat (§7.9) | — |
| **E57** | Face-to-face | E5, E44 | as E5, E44 |
| **E58** | Which link (a rule, not a sentence) | The worker fetches the link at send time from `lfh.meeting_link_for_notification()`, which must now also serve `appointment_rescheduled` for a confirmed seat of an online, confirmed appointment at the row's revision (DM 4.7; owed by the developer with the ADR 0046 amendment, permission case 3). The link is never stored (§7.10). A therapist change deletes the appointment's own link (§7.12, ADR 0046 amendment 2), so after a therapist change the email always carries the new therapist's default link. | — |

Order: E1, E52, E53/E54/E55, E2 (+E5), E56a/E56b/E56c (each ends with E9) or E57, E11 (account; a text link when E56a's Join on Zoom button is shown, §7), E13 / E14 (confirmed only), E12, E15, E16, E17.

### 6.5 Cancelled (`appointment_cancelled`)

The lead depends on `appointment.cancellation_reason` (worker has SELECT, DM 4.6). No Zoom link, ever (§7.9).

| ID | Part | Text | Flag |
|---|---|---|---|
| **E60** | Subject | `Your session was cancelled - {clinic_short_name}` | — |
| **E61** | Preview | `Here are the details and what to do next.` | — |
| **E62** | Lead, `parent_request` | `As you asked, this session is cancelled. Nothing else is needed from you.` | — (same words as the parent screen S6) |
| **E63** | Lead, `clinic_declined` | `We're sorry, the clinic could not confirm this booking, so it is cancelled.` | `NEEDS CLINIC APPROVAL` |
| **E64** | Lead, `therapist_unavailable` or `other` | `We're sorry, the clinic had to cancel this session.` | `NEEDS CLINIC APPROVAL` |
| **E65** | Details | E2, under the heading line `Cancelled session:` (E5 left out: no address for a cancelled visit) | — |
| **E66** | Payment, only if the seat has `payment_required` | `If you already paid for this session, please message us about your payment. Refunds are handled by the clinic.` | `NEEDS CLINIC APPROVAL` (refund policy; parent-booking C5). The worker can't read payments (§5.29), so it can't tell if one was sent: the line says "if". |
| **E68** | Lead, `client_erased`, `class_below_minimum` or any reason not listed above | `This session is cancelled.` (neutral: says nothing about why) | — |
| **E67** | Next step | With account: `To book another time, open the portal or message us.` + E11 button labelled **Open in portal** (portal home). No account: `To book another time, reply to this email or message us. We'll help you find one.` | — |
| **E67a** | Next step, in place of E67, only for an appointment made from an AAC screening request (the worker reads only the request's ID and status, DM 1.7). The request goes back to waiting (ADR 0052 O9; `design/aac-requests/spec.md` AR-E3) | `The clinic will call or message you to agree a new time for the screening. If you no longer need it, you can withdraw the request in your portal.` + E11 button labelled **Open in portal**, to `https://{site}/portal/children` (plain text: `Open in portal: {url}`). No ID in the address | `NEEDS CLINIC APPROVAL`; OPEN `SKILL.md` §16.87 (clinic Q79) |

Every cancellation is emailed, whatever the reason (§8.1). Order: E1, E62/E63/E64/E68, E65, E66, E67, E12, E15, E16, E17. No E13 / E14.

### 6.6 Reminder (`reminder`)

Only for a `confirmed` seat (migration 0006 `enqueue_reminders`). Timing from `clinic_setting.reminder_offsets` (§8.19, default 24 hours, `NEEDS CLINIC APPROVAL`); the wording uses `{relative_day}` so it reads right for any offset.

| ID | Part | Text | Flag |
|---|---|---|---|
| **E70** | Subject | `Reminder: your session {relative_day} at {start_time} - {clinic_short_name}` (e.g. "Reminder: your session tomorrow at 10:00 AM - Love Faith Hope") | — |
| **E71** | Preview | Online: `Here are the details and how to join.` Face-to-face: `Here are the details and where to go.` | — |
| **E72** | Lead | `This is a reminder of your session {relative_day}.` | — |
| **E73** | Can't make it | With account: `Can't make it? Please tell us as early as you can. You can move or cancel in the portal up to {notice_period} before the session.` No account: `Can't make it? Please reply to this email or message us as early as you can.` | `NEEDS CLINIC APPROVAL` `NEEDS SLP APPROVAL` (FR-27 notice period, §5.3) |
| **E74** | Online block | as E46 (E6, E7, E8, E9; or E10a / E10b, E9) | — |
| **E75** | Face-to-face | E44 | `NEEDS CLINIC APPROVAL` |

Order: E1, E72, E2 (+E5), E74 or E75, E11 (account), E73 (in place of E13 / E14), E12, E15, E16, E17.

### 6.7 Child linked (`link_confirmed`)

ADR 0051 Decision 7. Sent when the clinic confirms a request that a parent with an account sent. A child the clinic links directly gets this same email, word for word.

| ID | Part | Text | Flag |
|---|---|---|---|
| **E80** | Subject | `Your request is confirmed - {clinic_short_name}` | `NEEDS CLINIC APPROVAL` |
| **E81** | Preview | `Please sign in to see it.` | `NEEDS CLINIC APPROVAL` |
| **E82** | Lead | `The clinic confirmed your request to add a child. You can now see the child's sessions and book in your portal.` | `NEEDS CLINIC APPROVAL` |
| **E83** | Button | `Open My children`, to `https://{site}/portal/children` (plain text: `Open My children: {url}`). No ID in the address | `NEEDS CLINIC APPROVAL` |
| **E84** | Last line, in place of E17 | `You got this email because a request was sent from your family portal with {clinic_short_name}. If you didn't send it, please reply and tell us.` | `NEEDS CLINIC APPROVAL` |

Order: E1, E82, E83, E12, E15, E16, E84.

- **It doesn't name the child.** The worker can't read children's names, and adding one needs an ADR (§2 above). A shared or forwarded inbox would also show that a named child comes to the clinic. A parent who sent two requests sees which one in the portal.
- **It doesn't say how the child was linked**, or that the clinic already had a record.
- **Only for a request.** The database queues `link_confirmed` for every confirmed link. A family linked by invite code, or added by staff, sent no request, so E80 to E84 would be wrong for them. The developer makes sure they don't get it.

### 6.8 Request not approved (new kind, the developer names it)

ADR 0051 Decision 4, `SKILL.md` §3.23. No child's name and no answer, anywhere in it.

| ID | Part | Text | Flag |
|---|---|---|---|
| **E90** | Subject | `There is an update in your portal - {clinic_short_name}` | `NEEDS CLINIC APPROVAL` |
| **E91** | Preview | `Please sign in to see it.` | `NEEDS CLINIC APPROVAL` |
| **E92** | Lead | `There is an update on a request you sent us. Please sign in to see it.` | `NEEDS CLINIC APPROVAL` |
| **E93** | Button | `Open my portal`, to the same page as E83 (plain text: `Open my portal: {url}`) | `NEEDS CLINIC APPROVAL` |

Order: E1, E92, E93, E12, E15, E16, E84.

- Not sent when a request is withdrawn, or closed as a duplicate (that parent gets 6.7).
- The outbox row holds no reason and no answer in words (§8.8).
- **Also used, word for word, for `screening_update`** when the clinic closes an AAC screening request (ADR 0052 O11; `SKILL.md` §5.31, §5.32; `design/aac-requests/spec.md` AR-E1). Same order. Not sent when the parent withdrew the screening request, nor when the parent can no longer see the child (a child link not approved, withdrawn, closed as a duplicate, or ended; `design/aac-requests/spec.md` AR-107). No reason and no child's name. `NEEDS CLINIC APPROVAL`.

### 6.9 New AAC screening request, to the clinic (new kind, the developer names it)

ADR 0052 O11; `design/aac-requests/spec.md` AR-E4. A staff email. **Queued, not sent** until the clinic owner answers `SKILL.md` §16.85 (the same rule as the child-request email). No family name, child's name or form answers anywhere in it.

| ID | Part | Text | Flag |
|---|---|---|---|
| **E100** | Subject | `New AAC screening request - {clinic_short_name}` | `NEEDS CLINIC APPROVAL` |
| **E101** | Preview | `Open the staff area to read it.` | `NEEDS CLINIC APPROVAL` |
| **E102** | Lead | `A family sent an AAC screening request. Open the staff area to read it, then call or message the family.` | `NEEDS CLINIC APPROVAL` |
| **E103** | Button | `Open AAC requests`, to `https://{site}/staff/aac` (plain text: `Open AAC requests: {url}`). No ID in the address | `NEEDS CLINIC APPROVAL` |

Order: greeting `Hello,`, E102, E103, then `{clinic_name}`. No E12, E15, E16 or E17 (it goes to the clinic, not a family).

---

## 7. HTML notes (all emails)

- **Same skeleton as the code emails** (`page()` in code-emails.ts): `<html lang="en">`, one column, max width 640 px, white background, Arial/Helvetica 16 px, line-height 1.5, navy `#315166`. The preview line is the hidden first element. Every inserted value goes through `escapeHtml`.
- **No images, no logo, no tracking pixel, no web fonts.** Many families read on mobile data with images off; the brand fonts don't load reliably in mail apps; tracking is off (§8.13).
- **Subject line and the first visible line** say the status in words ("not confirmed yet", "confirmed", "changed", "cancelled"). No colour carries meaning (§13.5, §13.6); no red (§13.7).
- **Details block:** a `role="presentation"` table, labels in a `<th scope="row">`, on a mist-blue `#C7D8DA` box with navy text (5.7:1, brand safe pair), 16 px padding. Lines stay in E2's order.
- **Buttons** ("Join on Zoom", "Open in portal"): a real `<a>` styled as a block, deep sage `#4A6463`, white 16 px bold text (6.37:1), padding 14 px 24 px so it is at least 48 px tall (§13.4), radius 8 px, full width under 480 px. **At most one button per email**: Join on Zoom when the link is present, otherwise Open in portal; when both apply (online confirmed, with account), Join on Zoom is the button and "Open in portal" is a text link under the move / cancel line.
- **The Zoom link also as text** under its button, `word-break: break-all`, so it can be copied and still works if a mail app strips button styles. `href` and text are the same URL (no wrapped or shortened link; §16.39 before any real link is sent).
- **Numbered steps** (E24) as an `<ol>`: they are a real sequence.
- **Links** have meaningful text ("How to prepare for an online session", "Message us on Messenger"), never "click here".
- **Plain-text part** always sent, same words and order, URLs on their own lines.
- **Brand:** these colours only, from `design/brand/brand.md` safe pairs. Peach and blush are not used (no text on them is needed).

---

## 8. slp-content-check

| # | Item | Result |
|---|---|---|
| 1 | Claims and outcomes | PASS. No outcomes, timelines or numbers. |
| 2 | Credentials | PASS. "The therapist" only; no title, name or "SLP" (§14.2–14.3). |
| 3 | Respectful language | PASS. No blame; no jargon (AAC, Dyad not used). "We're sorry" only where the clinic cancels. |
| 4 | Milestones | N/A. |
| 5 | Red flags | N/A. No health content. |
| 6 | Bilingual | N/A. |
| 7 | Services and booking | PASS. Payment online only (GCash or bank transfer, §5.23); no Dyad or Play Group (§5.30); service names come from data. |
| 8 | Privacy | PASS. No child name or health detail (§2 above); the payment line asks only for a screenshot and warns against PINs and OTPs. |
| 9 | Approval status | E45 is the only clinical text slot: `NEEDS SLP APPROVAL`, left out until written by the SLP. The notice period (`{notice_period}`, E13, E14, E73) also carries `NEEDS SLP APPROVAL`, because the window binds only once the SLP approves it (§5.3). So does the waiting-room line E7 (and E56a, which uses it), because it describes how the therapist runs a session (`SKILL.md` §16.83). Policy strings tagged `NEEDS CLINIC APPROVAL`. |

---

## 9. Open questions

**For the clinic owner (and SLP where marked)**
| # | Question | Default in this draft |
|---|---|---|
| C1 | Fees and payment details in the "waiting for payment" email: the amount (§16.64), and your GCash name / number or bank details? | No amount and no account details: "The clinic will send you the amount and how to pay." (E24a) |
| C2 | Notice period to move or cancel (FR-27; the SLP approves it too, §5.3), and may a family with no account move or cancel by replying or messaging? | `{notice_period}` placeholder; yes, by reply or Messenger (E14). |
| C3 | Reminder timing: one reminder or more, how long before (§8.19)? | 24 hours; the text works for any timing. |
| C4 | Refund wording when a paid session is cancelled, by you or by the family. | "If you already paid… Refunds are handled by the clinic." (E66) |
| C5 | Face-to-face: arrival note and directions (landmark, entrance, parking). SLP: what to bring to an Initial Assessment (E45). | Left out until written. |
| C6 | Name the therapist in emails? | No name (§14.3). |
| C7 | Do your Zoom links include the passcode, so a family can join with one tap? Is the waiting-room line (E7) right? (The SLP approves E7 too: `NEEDS SLP APPROVAL`, `SKILL.md` §16.83.) | E7 as written; links assumed to include the passcode. |
| C8 | "Salamat po!" in every email; "Philippine time". | As written. |
| C9 | Families with no account send payment screenshots by replying to the email or on Messenger: OK? | Yes (ADR 0046 Decision 3). |
| C10 | Unpaid bookings at the start time (§16.58). | No deadline and no "will be cancelled" (E26). |

**For the Chief AI / project owner**
| # | Question | Default |
|---|---|---|
| O1 | ~~Gap: a moved confirmed online session got no link if no reminder was left.~~ **Decided 2026-12-12 (project owner; ADR 0046 amendment, `SKILL.md` §7.9, CLAUDE.md case 3):** the Changed email of a confirmed online seat carries the Zoom link, body only, like the Confirmed email. A therapist change deletes the appointment's own Zoom link (§7.12, ADR 0046 amendment 2), so the changed-time email always carries the current therapist's link (E58). | E56a / E56b as written. |
| O2 | **Gap:** a confirmed online seat for a family with no account, where no link was returned (setting off, or no therapist link set). Should staff see this on the dashboard, so the clinic sends the link? | E10b tells the family the clinic will send it. |
| O3 | A **rejected** payment proof sends no email (DM 1.9, `WAITING §16.32`). For a screenshot the **parent sent in the portal**: should an email tell them? Open: `SKILL.md` §16.82, `clinic-questions.md` item 64. A screenshot **staff added** is settled: staff tell the family directly (`SKILL.md` §5.25). | Portal upload: no email; the family sees the reason when they open the booking. |
| O4 | Child's first name in the body: kept out (DM 1.9, §16.15). Revisit only by ADR if the clinic finds it confusing for families with two children. | Out. |
| O5 | P4 (Move / Cancel links in emails) stays at its default: none. | No links; "Open in portal" only. |
| O6 | "Open in portal" goes to `/portal/appointment?id=…` (the appointment ID in the URL; not personal data, and tracking is off, §8.13). Or the portal home? | Appointment page. |
| O7 | The clinic address and phone in the footer of every booking email: fine under §8.10 (they are the clinic's public details, not the appointment's)? | Yes; a Guardian check is welcome. |

**For the Full-Stack Developer**
| # | Question |
|---|---|
| D1 | How does the worker tell "family with an account" (guardian linked to an active parent account)? Does it have the grant it needs? |
| D2 | ~~Reminder lookup for E56a~~ No longer needed (O1 decided): E56a uses the link from `meeting_link_for_notification()`, which must accept `appointment_rescheduled` (E58). |
| D3 | Does the worker have SELECT on the booking type's display label and the notice period (DM 4.6 lists `fee`, `appointment`, `appointment_participant`)? |
| D4 | ~~No Cancelled email for `client_erased` or `class_below_minimum`.~~ **Not adopted (Chief AI, 2026-12-12, §8.1):** every cancellation is emailed; those reasons use E68. |
| D5 | Extend `manilaDateTime()` with the weekday, the short date and the time range (§4), so one formatter serves all emails. |
| D6 | If `email_includes_meeting_link` is on but `meeting_link_for_notification()` returns NULL, the email uses E10a / E10b, never an empty link. |

---

## 10. String index

E1–E17 shared · E20–E28 waiting for payment · E30–E33 waiting for the clinic · E40–E46 confirmed · E50–E58 changed · E60–E68 cancelled · E70–E75 reminder · E80–E84 child linked (§6.7) · E90–E93 request not approved, also AAC request closed (§6.8) · E67a cancelled AAC screening (§6.5) · E100–E103 new AAC request, to the clinic (§6.9).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-12 | First draft (ADR 0046 step (a)) | UI/UX & Content Designer |
| 2026-12-12 | O1 decided (project owner, ADR 0046 amendment): the Changed email of a confirmed online seat carries the Zoom link; E56a–E56c and E58 rewritten, `{reminder_when}` and D2 dropped | UI/UX & Content Designer |
| 2026-12-12 | Guardian review fixes: D4 not adopted (every cancellation emailed, §8.1), neutral lead E68 added; `NEEDS SLP APPROVAL` on the notice period (`{notice_period}`, E13, E14, E73, C2; §5.3); O1 and E58 note that a therapist change deletes the appointment's own link (§7.12) | UI/UX & Content Designer |
| 2026-12-17 | O3 narrowed to screenshots sent in the portal, citing `SKILL.md` §16.82; staff-added ones settled by §5.25 | UI/UX & Content Designer |
| 2026-12-17 | E7 (and with it E56a and C7) also waits for the SLP: `NEEDS SLP APPROVAL`, `SKILL.md` §16.83. Wording unchanged | UI/UX & Content Designer |
| 2026-12-17 | §6.7 "child linked" and §6.8 "request not approved" added (ADR 0051): account emails, not booking emails, kept here with the shared strings | UI/UX & Content Designer |
| 2026-12-18 | ADR 0052 (`design/aac-requests/spec.md` AR-E1, AR-E3, AR-E4): §6.8 also serves `screening_update` (removed from §1's "Not written here"); E67a for a cancelled AAC screening; §6.9 the clinic's new-request email, queued until §16.85 | UI/UX & Content Designer |
| 2026-12-19 | §6.8: "closed as a duplicate" added to when `screening_update` is not sent, as in `design/aac-requests/spec.md` AR-107. No email text changed | UI/UX & Content Designer |
