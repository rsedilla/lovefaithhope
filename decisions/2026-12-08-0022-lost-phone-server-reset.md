# ADR 0022: With one admin, a lost staff phone is reset at the server by the project owner after an identity check

- **Status:** Accepted (project owner, 2026-12-08: "Option 1"). The clinic owner confirms, because it is her account (`SKILL.md` §16.69).
- **Changes:** `SKILL.md` §3.14 and §3.16 (reworded), §16.69 (decided); supersedes in part ADR 0002 "Staff second factor" (two admins) and "Account recovery" (reset by another admin), for as long as there is one admin; staff-dashboard design screen 02 (`design/staff-dashboard/`, designer).
- **Date:** 2026-12-08
- **Deciders:** Project owner. The clinic owner confirms.

## Context
- The clinic owner signs in with a password and a 6-digit code from an authenticator app (TOTP, §3.13). If she loses the phone, her 10 recovery codes let her in.
- ADR 0002 and `SKILL.md` §3.14 and §3.16 expected two admins, so that one could reset the other's lost phone. ADR 0018 made her the only staff account in Launch 2 (§4.23), which left no one to reset her if she loses both the phone and the recovery codes (§16.69).
- Admins see family data (§4.23), so adding the project owner as a second admin would give him access to children's health information.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **1. Recovery codes first; if they are gone too, a logged reset run at the server by the project owner after an identity check (chosen)** | She is never locked out of her own clinic; the project owner gets no account and sees no family data; every reset is logged | Needs the person who holds the server to be reachable; only as safe as the identity check |
| 2. Recovery codes only | Simplest; no one else has a way in | If both are lost, the clinic stops taking bookings until someone edits the database by hand: option 1 without its safeguards |
| 3. The project owner as a second admin | Matches ADR 0002 | He would see family data (needs clinic and counsel agreement, §16.36); goes against ADR 0018 |

## Decision
1. **Her recovery codes come first.** The second sign-in step tells her to use one if she has lost her phone.
2. **If she has lost the phone and the codes too,** she contacts the project owner, who:
   1. checks it is her, in person or on a video call where she shows a government ID and answers from facts only she would know about the clinic account;
   2. writes down the date, the method of the check and the reason in the server log book (`RELEASE.md`, no ID numbers or photos);
   3. runs the reset command on the server.
3. **The reset command** does in one step what §3.16 requires of a reset: removes her TOTP secret, voids her recovery codes and ends all her sessions, so a session on the lost phone cannot enrol a new TOTP. It writes an audit event saying it was a server reset. It shows no family data, sets no password and creates no account. At her next sign-in she sets up her authenticator app again.
4. **Whoever holds the server holds this duty.** It is the project owner until the server is handed to the clinic (ADR 0016); the steps move with the handover.
5. **When a second admin exists** (the multi-therapist feature, §4.23), the in-app reset by another admin comes back and the two-admin rule (§3.14) applies again. The server reset stays as the last resort.

## Consequences
**Good:**
- No lock-out, and no second person with access to family data.
- Every reset leaves an audit event and a written note.

**Bad:**
- The project owner (later, the clinic's server holder) must be reachable and must do the identity check properly. A rushed check is the weak point.
- The developer builds and tests one more server-only command in Launch 2.

## Cost
₱0.

## Follow-ups / open questions
- **Clinic owner:** confirm this (§16.69).
- **Full-Stack Developer (Launch 2):** the server-only reset command, run inside the API container, with tests that it removes the TOTP secret, voids the recovery codes, ends every session and writes the audit event, and that nothing else can call it (no API route). Which database login and audit actor label it uses is designed with the data model and checked against §4.7 and §10.2.
- **Designer:** screen 02 ("second step") shows "Lost your phone? Use a recovery code. No codes? Contact [the project owner] for a reset." (staff-dashboard O4).
- **Chief AI:** the reset steps and the log-book page in `RELEASE.md`, with the `lfh-deploy` skill.

## Sources
- Project owner in chat, 2026-12-08: "Option 1", after the Chief AI set out options 1–3.
- `SKILL.md` §3.13, §3.14, §3.16, §4.23, §16.36, §16.69; ADR 0002 "Staff second factor", "Account recovery"; ADR 0014 Decision 6; ADR 0018; `design/staff-dashboard/notes.md` O4.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version | Chief AI / project owner |
