# ADR 0037: The Brevo account is the clinic's, on the Free plan

- **Status:** Superseded by ADR 0064 (2026-12-28) for Brevo and its plan; the clinic still owns the account. Was: Accepted (2026-12-11): the project owner for who owns the account, for the plan and for two-step sign-in (confirmed 2026-12-11); the Chief AI for Decision 3 and Decision 4, which the project owner may overrule.
- **Changes:** `SKILL.md` §2.22 and §16.2. Settles two follow-ups of ADR 0005 (the Launch 2 plan; who owns the account) and the Brevo line of the monthly estimate (`decisions/README.md`, ADR 0003 Cost).
- **Date:** 2026-12-11
- **Deciders:** Project owner (Decisions 1 and 2, two-step sign-in included). Chief AI (Decisions 3 and 4).

## Context
- ADR 0005 chose Brevo and left two questions open: Free or Starter for Launch 2, and who owns the account (`SKILL.md` §16.2).
- The first staff sign-in (ADR 0034, ADR 0035) cannot work until code emails are sent, so the account is now needed.
- The clinic has one person, the clinic owner (§4.23). Expected volume is about 1,500 emails a month, busiest day under 100 (ADR 0005 Context).

## Options considered
| Option | Good | Bad |
|---|---|---|
| **Free plan (chosen)** | ₱0. No card needed. 300 emails a day covers the expected volume about three times over. | A daily limit. A Brevo footer on emails (per a third-party source; not confirmed). |
| Starter | No daily limit; the footer can be removed for an extra fee. | About ₱567 a month (US$9), plus US$10.80 a month to remove the footer. |

| Who owns the account | Good | Bad |
|---|---|---|
| **The clinic (chosen)** | The clinic is the personal information controller and keeps the account if the project owner steps away. | The clinic owner has to create it herself. |
| The project owner | Faster to set up. | The clinic's email sending and its families' addresses would sit in someone else's account. |

## Decision
1. **The Brevo account belongs to the clinic.** The clinic owner creates it herself, with her own email address, and sets its password. Two-step sign-in is turned on, as ADR 0005 recommended and as the hosting account already has (§2.11); whether the Free plan offers it was not checked. Her address is not written in this repository.
2. **The plan is Free** for Launch 2: ₱0, 300 emails a day (the limit was not confirmed on 2026-12-11; see Checked).
3. **No agent creates the account or handles its password.** The SMTP key and the webhook secret go straight onto the server (ADR 0003 Secrets); they never pass through chat or the repository.
4. **When to move to Starter:** if a day's sending comes near the limit, or the clinic owner does not want a Brevo footer on the emails. That is the project owner's call. Because §2.22 names the plan, the move is made in one change: a dated amendment of this record, the §2.22 edit, and a new estimate in `decisions/README.md`.
5. Everything else in ADR 0005 stands: SMTP relay, the clinic's own sending domain, tracking off, no marketing features for families (§2.22, §8.13, §8.14).

## Checked
- **Brevo's pricing page, read 2026-12-11:** Free "forever, no credit card needed"; Starter US$9 a month billed monthly (US$8.08 billed yearly), from 5,000 emails a month; removing Brevo branding US$10.80 a month; paid email credits have "no daily sending limit".
- **Not confirmed on 2026-12-11:** the Free plan's 300 emails a day. The pricing page did not show it and Brevo's help site refused an automated request. The figure is from ADR 0005's sources (checked 2026-12-02) and the project owner. The clinic owner's dashboard will show the real limit once the account exists.

## Not decided
- ~~**How the project owner helps with setup**~~ **Decided 2026-12-12 (project owner):** the clinic owner invites the project owner as a second user on her account, and the project owner does the setup (the sending domain's DNS records, the SMTP keys, the webhook) with their own sign-in, never with her password. If the Free plan does not allow a second user, the project owner guides her through each step instead, and she does them herself (`SKILL.md` §16.2).
- Tracking off in writing (§16.39) and the processor agreement (§16.36) are unchanged and still open.

## Consequences
- **Good:** no monthly cost for email; the clinic holds its own account.
- **Bad:** a daily limit. If it were reached, a code email refused that day is not delivered in time: a code lasts 15 minutes. The notice that tells staff about a failed email is itself an email under the same limit, and the one staff user could be unable to sign in until the next day. At the expected volume this is unlikely.
- **Owed by the build:** whether the outbox treats a limit refusal as a temporary error (retried) or a permanent one is not defined yet. It is settled when the sending of code emails is built (build plan row 7). **Settled 2026-12-11 by ADR 0038:** by its SMTP reply class, like any other refusal.
- **Bad:** emails may carry a Brevo footer.
- Setup waits for the clinic owner to create the account.

## Cost
₱0 a month. The Launch 2 estimate falls from about ₱1,810 to about ₱1,250 a month (`decisions/README.md`).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decision |
| 2026-12-11 | Guardian run 1: who decided what; a move to Starter also edits §2.22; what a reached limit really does; the 300-a-day figure marked unconfirmed | Chief AI |
| 2026-12-11 | Consequences: the limit-refusal point is settled by ADR 0038 | Chief AI |
| 2026-12-11 | The project owner confirmed that two-step sign-in is required on the account (Decision 1); it was the Chief AI's choice until then | Chief AI, on the project owner's decision |
| 2026-12-12 | Not decided: how the project owner helps with setup is decided (second user, or guided steps if Free does not allow one) | Chief AI, on the project owner's decision |
| 2026-12-28 | Superseded by ADR 0064 for Brevo and its plan (its terms refuse sensitive data). The clinic owning the account, two-step sign-in and Decision 3 carry over to Amazon | Chief AI, on the project owner's decision |
