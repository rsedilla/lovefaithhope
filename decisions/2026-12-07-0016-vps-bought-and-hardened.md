# ADR 0016: VPS bought on a 12-month term in the owner's account, hardened, with passwordless sudo for the admin user

- **Status:** Accepted (project owner, 2026-12-07: bought KVM 2 for 12 months; "Mine, hand over later"; chose passwordless sudo for the admin user; approved Docker for this app). The reason in Decision 4 is superseded in part by ADR 0017 (2026-12-08): the hPanel web console is a second way in, with passwords.
- **Changes:** `SKILL.md` §1.11, §2.9, §2.11 and §16.4; ADR 0003 Follow-ups and Cost (term); skill `lfh-deploy` open decisions.
- **Date:** 2026-12-07
- **Deciders:** Project owner. Chief AI wrote it up and ran the setup with the owner (`lfh-deploy` §1).

## Context
- ADR 0003 chose one Hostinger KVM 2 VPS in Malaysia with staging on the same server, and suggested a 24-month term. `SKILL.md` §16.4 kept the plan, term and staging open because ADR 0003's follow-ups and STATUS still listed them.
- On 2026-12-07 the owner bought the VPS (KVM 2, Malaysia, Ubuntu 24.04 LTS, no add-ons) and the domain `lfhspeechtherapy.com`, both at Hostinger. `.com.ph` was skipped because Hostinger doesn't sell it.
- During hardening the admin user's sudo password never matched in the owner's Windows SSH window, even after three resets and with pasting. The server's sudo and PAM settings are stock Ubuntu, and no lockout was recorded, so the cause is on the typing side, not the server.

## Options considered
| Question | Option | Good | Bad |
|---|---|---|---|
| Term | **A. 12 months (chosen by the owner)** | Smaller payment now; can change plan at renewal | Higher monthly price than the 24-month promo |
| | B. 24 months (ADR 0003 suggestion) | Lowest monthly price | ₱12,696 upfront |
| Account | **A. Owner's Hostinger account, hand over later (chosen)** | Setup can go ahead now | The clinic doesn't hold its own server and domain until the handover |
| | B. Clinic's account from the start | Clinic owns it from day one | Waits on the clinic |
| Admin sudo | **A. Without a password (chosen)** | Works; Ubuntu's cloud images set up their default admin user the same way | A stolen key **and** its passphrase give root at once |
| | B. With a password | One more step for an attacker who already has the key and passphrase | Could not be made to work from the owner's window |

## Decision
1. **VPS:** Hostinger KVM 2, Malaysia, Ubuntu 24.04 LTS, **12-month term** (renews 2027-12-07), no add-ons. Staging runs on the same VPS as a separate Compose project, as ADR 0003 says. Stay on 24.04 LTS; the offered 26.04 upgrade is not taken without a new ADR (`SKILL.md` §2.9).
2. **Account:** the VPS and the domain sit in the **project owner's** Hostinger account and are **handed over to the clinic later**. When they are handed over, every server secret is rotated and the master copies move to the clinic's password manager (ADR 0003 Secrets).
3. **Hardening done (`SKILL.md` §2.11):** one non-root admin user signs in only with an SSH key that has a passphrase; root and password sign-in are off; the firewall allows only 80, 443 and SSH; fail2ban is on; automatic security updates are on; Docker and Compose come from Docker's official repository, with container logs capped as `SKILL.md` §10.9 says. The exact settings (user name, file names, thresholds) stay out of this public repo and are kept with the owner's server notes.
4. **The admin user uses sudo without a password** (`SKILL.md` §2.11). The strong lock is the key plus its passphrase; no one can sign in with a password at all. A deploy user for GitHub Actions, when it is added, gets its own key and **no** sudo.
5. **The server address is never written in this public repo** (`SKILL.md` §1.11). It lives in the owner's password manager and Hostinger account.

## Consequences
**Good:** The server is ready for the Compose stack. §16.4 is settled.

**Bad:**
- Anyone holding the key and its passphrase is root straight away. Keep the key only on the owner's PC and the passphrase only in the password manager.
- Until the handover, the clinic's site and data run in the project owner's account, so the owner keeps the server secrets for the clinic.
- Server work needs a network that allows SSH; the owner's office network doesn't.

## Cost
- **VPS:** the price paid on the 12-month term is not recorded yet (owner to give it). A 12-month term costs more per month than the 24-month promo in ADR 0003 (₱529 promo, ₱819 renewal); the real figure replaces the estimate in ADR 0003 and `decisions/README.md` once known.
- **Domain:** price paid not recorded yet; ADR 0003 estimated about ₱85/month.
- **Hardening, passwordless sudo, Docker:** ₱0.

## Follow-ups / open questions
- **Owner:** the price paid for the VPS and the domain, for the cost table in ADR 0003 and `decisions/README.md` (§2.23). Not recorded yet.
- **Owner, with the clinic:** when the handover happens (before go-live is the Chief AI's recommendation, so the clinic holds its own server once real families use it) (`SKILL.md` §16.4).
- **Clinic + counsel:** who holds the clinic's data, and under what agreement, while the server sits in the owner's account, together with the processor agreements in §16.36 (`SKILL.md` §16.4).
- **Owner:** verify the domain through Hostinger's email, and keep auto-renew on for both (VPS 2027-12-07).
- Remaining `lfh-deploy` §1 steps (Compose stack, `infra/bootstrap.sql`, env files, staging, DNS, Brevo DNS, backups, uptime monitor) wait for the first `web` and `api` images.
