# ADR 0038: How code emails are sent, skipped and retried

- **Status:** Accepted (2026-12-11) by the Chief AI. The project owner may overrule any decision here.
- **Changes:** `SKILL.md` new §8.24. Settles the two points owed by the email-sending build: ADR 0037 "Owed by the build" (a sending-limit refusal) and `db/data-model.md` 3.7 "Owed by the worker build" (a code email whose account no longer fits the code).
- **Date:** 2026-12-11
- **Deciders:** Chief AI.

## Context
- Code emails are queued in the outbox today and nothing sends them (`architecture/launch-2-build-plan.md`, Increment 1). The first staff sign-in (ADR 0034, ADR 0035) cannot work until they are sent, so this part of build plan row 7 is built ahead of the rest.
- The clinic's Brevo account is on the Free plan, which has a daily sending limit (ADR 0037). What Brevo's SMTP relay answers when the limit is reached is **not confirmed**: Brevo's help site refused automated requests, and the account does not exist yet.
- A code can be used only for a short time (ADR 0002). An email that arrives after that is of no use, and the person can ask for a new code.
- The ADR 0034 undo step can disable an unclaimed staff account while its first-password code email is still queued (`db/data-model.md` 3.7).
- The outbox has the statuses `pending`, `sending`, `sent`, `failed` and `cancelled` (`db/data-model.md` 1.9). The worker login reads `app_user.role` and `status`, not the password hash, and never reads `auth_code`.

## Options considered
| A sending-limit refusal | Good | Bad |
|---|---|---|
| **Treated like any other refusal, by its SMTP reply class (chosen)** | Needs no knowledge of Brevo's exact answer. One rule for every error. | If Brevo answers with a permanent code, that email fails at once. |
| Always retried until the next day | The email goes out once the limit resets. | The code in it ran out hours before. It also needs Brevo's exact answer, which is not confirmed. |
| Always failed at once | Simple. | Same need for Brevo's exact answer. |

| A code email retried | Good | Bad |
|---|---|---|
| **Only while its code can still be used (chosen)** | No dead code is ever emailed. The outbox does not keep a plain code for up to 24 hours. | A short outage at Brevo loses the email; the person asks again. |
| The full §8.6 schedule (up to 24 hours) | Nothing new to build. | Sends codes that no longer work, and keeps the plain code in the outbox for a day. |

## Decision
1. **Where it runs.** The worker runs inside the API process (ADR 0005 §8) on the `lfh_worker` login (`SKILL.md` §4.7). It starts only when `MAIL_TRANSPORT` is `smtp`. With `memory`, rows stay queued as they are today, and the API says so once at start-up.
2. **What it sends for now.** Until the rest of build plan row 7 is built, the worker picks only the code and change-of-email kinds: `verify_email_code`, `reset_password_code`, `set_password_code`, `change_email_code`, `change_email_notice`. Every other kind stays queued. **Since 2026-12-12 (ADR 0046 step (a)):** the worker also sends the booking kinds (received, confirmed, changed time, cancelled, reminder), in the wording of `design/booking-emails/spec.md`; push and the other row-7 kinds stay queued.
3. **A code email is sent only if the account still fits the code** (`db/data-model.md` 3.7, which lists the fit for each kind). If it does not, nothing is sent, the row ends as `cancelled` and its `payload` is cleared.
4. **A code email is sent only while its code can still be used.** A code stops being usable when its time runs out, or when the same person asks for a newer code of the same kind (the newer one replaces it, ADR 0002). "Replaced" is read from the outbox alone: a newer row of the same kind for the same person (`db/data-model.md` 3.7). `change_email_notice` carries no code and is never replaced. A replaced row that was never tried ends as `cancelled`; one that was tried ends as `failed`. A row found after its time, never tried, ends as `cancelled`. A row that was tried and could not be sent in time ends as `failed`. In both cases `payload` is cleared and nothing is sent.
5. **Errors.** No connection, a timeout or an SMTP `4xx` reply is temporary: the row is retried on the §8.6 schedule, within the limit of Decision 4 for a kind that carries a code. An SMTP `5xx` reply is permanent: the row is `failed` at once (§8.6).
   - After a temporary error, if the next try on the schedule would fall after the code runs out, the row is `failed` at once. It is not left waiting with a plain code in it.
   - `5xx` is taken as written. A wrong SMTP key (`535`) therefore fails every code email at once, with the short code in the API log.
6. **A sending-limit refusal gets no special handling.** It is treated by its reply class under Decision 5.
7. **No new status and no new grant unless the build shows one is needed.** `cancelled` and `failed` are used as above. If the worker cannot tell "still unclaimed" from `role` and `status`, the developer proposes the smallest change by migration, with a `review-migration` check and a full Guardian review (CLAUDE.md "Migrations").
8. **Tests use a fake SMTP server on the test machine.** The `smtp-server` package may be added to `apps/api` as a development dependency for this (`SKILL.md` §1.10). It is never in the production image. The developer checks its licence and current version before adding it, and may write the fake with Node's built-in modules instead.

## Not decided
- **What Brevo really answers at the daily limit.** To be read from the clinic's account or the first refusal on staging (staging sends only once the three conditions of ADR 0043 are true, `SKILL.md` §2.13). If the answer shows Decision 6 is wrong, this record is amended.
- **Telling staff about a failed email** (`staff_delivery_failed`, the "Emails not sent" screen, §8.15) comes with the rest of build plan row 7.
- **Rows of other kinds queued before row 7 is built** (for example booking confirmations on staging) must not all go out late when it is. Row 7 decides how they are ended.

## Consequences
- **Good:** nobody receives a code that cannot work; a plain code leaves the outbox within minutes, sent or not.
- **Good:** the undo step for a mistyped staff address also stops the email (ADR 0034).
- **Bad:** if Brevo is down or over its limit for longer than a code lasts, the email is lost and the person has to ask again. "Forgot password" does not tell them (§3.15), and until row 7 nothing tells staff either. A failed code email shows only in the worker's counts and logs.
- **Bad:** when a server is switched from `memory` to `smtp`, code emails queued earlier than a code lasts are ended unsent on the first pass (Decision 4). That is intended; the runbook says so (`infra/README.md`).
- **For part 4 (the set-password route):** the worker tells "still unclaimed" from `role` and `status` alone. That holds only while the statement that sets a first password also makes the account `active` in the same statement (`db/data-model.md` 1.1, 3.7). It is a rule of the sign-in statements, not a database constraint.
- **Bad:** on the Free plan a reached limit could keep the one staff user from signing in until the next day (ADR 0037 Consequences). Unchanged by this record.

## Cost
₱0. No new service.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI |
| 2026-12-11 | After the build: fail at once when the next try would be too late; `5xx` as written; the `memory` to `smtp` switch; what part 4 must keep | Chief AI |
| 2026-12-11 | Guardian run 1: a code replaced by a newer one is not emailed either (Decision 4) | Chief AI |
| 2026-12-11 | Status note: staging sends only once `SKILL.md` §16.77 allows it (ADR 0041) | Chief AI |
| 2026-12-11 | Status note: §16.77 decided by ADR 0043; staging sends once its three conditions are true | Chief AI |
