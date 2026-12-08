# ADR 0017: The hPanel web console is a second way into the server, with passwords

- **Status:** Accepted (project owner, 2026-12-08: "keep and record").
- **Supersedes:** ADR 0016 Decision 4 in part: its reason ("no one can sign in with a password at all"). Passwordless sudo itself stands, as do ADR 0016 Decisions 1–3 and 5.
- **Changes:** `SKILL.md` §2.11.
- **Date:** 2026-12-08
- **Deciders:** Project owner. Chief AI wrote it up after the Architecture Guardian flagged it in the PR #11 review (High, Stop Condition).

## Context
- ADR 0016 Decision 4 allows the admin user to use sudo without a password because "the strong lock is the key plus its passphrase; no one can sign in with a password at all". `SKILL.md` §2.11 gives the same reason.
- The owner's office network blocks SSH. On 2026-12-08 the owner set up staging through Hostinger's **hPanel web console** instead. This is a browser terminal on the server's serial console, not SSH, reached only after signing in to the Hostinger account.
- To sign in there, the owner reset the root password in hPanel and set a password for the admin user. The admin user was also added to the `docker` group so Docker runs without sudo.
- So the reason in ADR 0016 Decision 4 no longer holds everywhere. Over SSH, still nobody can sign in with a password. On the console, the root password or the admin password gives root, because sudo needs no password.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. Keep the console passwords and record them (chosen)** | Server work is possible from any network, including the office; matches how staging was set up | The Hostinger account becomes part of the server's lock: whoever controls it can reset the root password and use the console |
| B. Lock both passwords after each console session (`passwd -l`) | Key-only is true again | Every console session starts with a root password reset in hPanel; easy to forget to lock again |

Option B would not have removed the Hostinger account risk either: hPanel can reset the root password at any time, so whoever controls the account can always get in through the console.

## Decision
1. **SSH stays as ADR 0016 says:** keys with a passphrase only, no root sign-in, no password sign-in, fail2ban (`SKILL.md` §2.11).
2. **The hPanel web console is a second, allowed way in.** Root and the admin user each have a password for it. Both passwords live only in the owner's password manager, never in the repo or in chat.
3. **The Hostinger account is part of the server's lock.** It keeps two-step sign-in (authenticator app) on. That has been on since 2026-12-07 (STATUS). If it is ever turned off, the console passwords are locked until it is back on.
4. **The admin user keeps passwordless sudo and is in the `docker` group.** Membership of the `docker` group is equivalent to root. It adds nothing that sudo did not already give. The CI deploy user, when added, still gets its own key, no sudo and no `docker` group (`SKILL.md` §2.11).
5. **At the handover to the clinic** (ADR 0016 Decision 2), both console passwords are changed along with the other server secrets.

## Consequences
**Good:** Server work no longer depends on a network that allows SSH. The rule book now describes the server as it really is.

**Bad:**
- There are now two ways to get root:
  - the SSH key plus its passphrase;
  - the Hostinger account (password plus authenticator) plus either console password.
  
  Losing control of the Hostinger account means losing the server, as it already did through the hPanel root password reset.
- The console paste behaves oddly: lines run out of order after a password prompt. Runbooks given for the console send one command at a time where a prompt is involved.

## Cost
₱0.

## Follow-ups / open questions
- None new. The handover date stays open in `SKILL.md` §16.4.

## Sources
- Project owner in chat, 2026-12-08: "keep and record" (option A).
- Architecture Guardian review of PR #11, 2026-12-08: High finding and Stop Condition on the console password.
- `STATUS.md`, 2026-12-07: Hostinger account two-step sign-in on (authenticator app).
- ADR 0016 Decisions 3–4; `SKILL.md` §2.11.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-08 | First version, accepted by the owner | Chief AI / project owner |
