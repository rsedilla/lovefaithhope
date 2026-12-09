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
| `POST /auth/sign-up` | Public (IP) | Parent sign-up; invite-only (ADR 0027). The code is checked, not used up, before the account is made (§3.20, §3.21) | 202 for a live code, the same answer whether or not the email exists (§3.15); 400 `invite_invalid` otherwise |
| `POST /auth/verify-email` | Public (IP) | Confirms the email with its code (§3.5, §3.6) | 204 |
| `POST /auth/verify-email/resend` | Public (IP) | Sends a new code; the old code stops working | 202, the same answer for any email |
| `POST /auth/forgot-password` | Public (IP) | Sends a reset code | 202, the same answer for any email |
| `POST /auth/reset-password` | Public (IP) | New password with the code. Staff also need the authenticator or a recovery code (§3.16). Ends all sessions | 204 |
| `POST /auth/email` | Signed in (IP) | Change of email: needs the current password. The code goes to the new address, a notice to the old one (§3.17) | 202 |
| `POST /auth/email/confirm` | Signed in (IP) | Confirms the new email with its code | 204 |
| `POST /auth/invite` | Parent (IP) | Redeems an invite code and links the child (§3.21) | 200 |
| `GET /staff/today` | Staff | "Today" home (placeholder in Increment 1) | 200 |
| `GET /portal/me` | Parent | The parent's own portal summary | 200 |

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
| 403 | `email_not_verified` | Right password, but the email is not confirmed yet. Shown only after the right password |
| 401 | `second_factor_required` | A staff session that hasn't done step 2 called a staff route (§3.13, case 10) |
| 400 | `second_factor_required` | `reset-password` for a staff account without the authenticator or recovery code (§3.16) |
| 400 | `second_factor_invalid` | Wrong authenticator or recovery code |
| 400 | `code_invalid` | Wrong, used, replaced or expired email code (§3.5, §3.6) |
| 400 | `password_wrong` | Wrong current password on change of email (§3.17) |
| 409 | `email_unavailable` | The new email can't be used. It doesn't say why |
| 400 | `invite_invalid` | Invite code wrong, used, expired, voided, or recorded for another email. One answer for every reason. On sign-up the field error is on `inviteCode` |
| 429 | `invite_locked` | Too many wrong invite codes |
| 409 | `invite_needs_staff` | The invite must be finished by the clinic (for example, a duplicate check, §3.21) |
| 429 | `too_many_attempts` | Cool-down after 5 wrong tries (ADR 0015) or the per-IP limit. One answer for both, so it doesn't say which. The code-send limit (5 per hour) never answers 429: the route still answers 202 and sends nothing, so it can't reveal an account (§3.15). `Retry-After` gives the wait in seconds when it is known; the screen shows "Try again at HH:MM" in Manila time |

### From the database (later increments)
The `LFxxx` and `23P01` codes are listed in `db/data-model.md` §3.10. Each one gets a row here when the increment that can raise it is built.
- `23P01` maps by constraint name: `child_already_booked` vs `slot_taken`.
- `42501` maps to 404 for parents.
