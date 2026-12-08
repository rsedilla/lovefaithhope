# Decision records (ADRs)

Each record explains one hard-to-reverse choice: the options, what we picked, why, and what it costs. Read one in a few minutes, then approve or ask for changes.

| # | Title | Status | Date | File |
|---|---|---|---|---|
| 0001 | Technology stack (NestJS API, PostgreSQL 18, Next.js static client, Tailwind, PWA) | **Accepted** (owner, 2026-12-02) | 2026-12-02 | [2026-12-02-0001-stack.md](2026-12-02-0001-stack.md) |
| 0002 | Sign-in, sessions and access control | **Accepted** (owner, 2026-12-02) | 2026-12-02 | [2026-12-02-0002-login-method.md](2026-12-02-0002-login-method.md) |
| 0003 | Hosting layout on one Hostinger VPS | **Accepted** (owner, 2026-12-02); incl. 2 extra DB logins from the data model review | 2026-12-02 | [2026-12-02-0003-hosting-layout.md](2026-12-02-0003-hosting-layout.md) |
| 0004 | VPS region (Malaysia) and cross-border data | **Accepted** (owner, 2026-12-02) | 2026-12-02 | [2026-12-02-0004-vps-region.md](2026-12-02-0004-vps-region.md) |
| 0005 | Email provider (no SMS): Brevo | **Accepted** (owner, 2026-12-02) | 2026-12-02 | [2026-12-02-0005-email-provider.md](2026-12-02-0005-email-provider.md) |
| 0006 | PWA approach (install, offline, caching, push) | **Accepted** (owner, 2026-12-02) | 2026-12-02 | [2026-12-02-0006-pwa-approach.md](2026-12-02-0006-pwa-approach.md) |
| 0007 | Rule book (`SKILL.md`) and Architecture Guardian on every PR | **Accepted** (owner, 2026-12-03) for the process; `SKILL.md` approved by ADR 0009 | 2026-12-03 | [2026-12-03-0007-rule-book-and-guardian.md](2026-12-03-0007-rule-book-and-guardian.md) |
| 0008 | Agent team reduced from 11 to 7 (main chat + 6 agents) | **Accepted** (owner, 2026-12-03) | 2026-12-03 | [2026-12-03-0008-agent-team-of-seven.md](2026-12-03-0008-agent-team-of-seven.md) |
| 0009 | Rule book approved; precedence, history in migrations, required CI checks | **Accepted** (owner, 2026-12-03) | 2026-12-03 | [2026-12-03-0009-rule-book-approved.md](2026-12-03-0009-rule-book-approved.md) |
| 0010 | Clinic owner's website needs: children and adults, new pages, paid assessment first, programs (24 sessions per ADR 0011) | **Accepted** (project owner for the clinic owner, 2026-12-04); her confirmation pending (`SKILL.md` §16.57); open forks §16.45–16.57 (16.47 and 16.55 decided by ADR 0011) | 2026-12-04 | [2026-12-04-0010-clinic-owner-needs.md](2026-12-04-0010-clinic-owner-needs.md) |
| 0011 | Payment proof upload (GCash/bank screenshot, staff approve) and 24-session programs | **Accepted** (project owner for the clinic owner, 2026-12-04); her confirmation §16.60; open §16.58, §16.59, §16.61 (classes); payment override superseded by 0012 | 2026-12-04 | [2026-12-04-0011-payment-proof-and-programs.md](2026-12-04-0011-payment-proof-and-programs.md) |
| 0012 | Clinic owner's payment answers: Dyad goes ahead for the paid family; payment online only, never overridable; approving confirms the seat; auto-cancel of unpaid seats proposed | **Accepted** (clinic owner, 2026-12-04, relayed by the project owner), except Decision 3 (auto-cancel), which waits for her confirmation (§16.58); Decision 4 accepted by the project owner (§16.63) | 2026-12-04 | [2026-12-04-0012-payment-answers.md](2026-12-04-0012-payment-answers.md) |
| 0013 | Fees sent in the request confirmation email, not shown on public pages; the portal payment screen shows the amount due; amounts in a server-side setting, never in the repo | **Accepted** (project owner, 2026-12-05); amounts and the clinic's agreement wait for the clinic owner (§16.64, Q42) | 2026-12-05 | [2026-12-05-0013-fees-by-email.md](2026-12-05-0013-fees-by-email.md) |
| 0014 | Data model re-check: `lfh_auth` runs the signed-in user's credential changes (session hash only); triggers, `lfh_auth` and `lfh_worker` write outbox rows; two code HMAC keys; staff first password by code, TOTP before use; meeting links `https://` + 500 chars; admin MFA reset ends sessions; one waiting proof per seat; worker reads the fee list for the public confirmation; opened §16.65–16.68 | **Accepted** (Chief AI, 2026-12-05, per `SKILL.md` §16.11–16.16) | 2026-12-05 | [2026-12-05-0014-data-model-recheck-decisions.md](2026-12-05-0014-data-model-recheck-decisions.md) |
| 0015 | Undo steps keep history, before and after launch; wrong second-factor codes count toward the sign-in cool-down | **Accepted** (project owner, 2026-12-05) | 2026-12-05 | [2026-12-05-0015-undo-keeps-history-and-code-limit.md](2026-12-05-0015-undo-keeps-history-and-code-limit.md) |
| 0016 | VPS bought: KVM 2, Malaysia, 12-month term, staging on the same VPS, in the owner's account until handover; server hardened; passwordless sudo for the admin user | **Accepted** (project owner, 2026-12-07); price and handover date open | 2026-12-07 | [2026-12-07-0016-vps-bought-and-hardened.md](2026-12-07-0016-vps-bought-and-hardened.md) |
| 0017 | hPanel web console is a second way into the server (root and admin passwords in the owner's password manager; Hostinger two-step sign-in stays on); supersedes in part ADR 0016 Decision 4 (its reason) | **Accepted** (project owner, 2026-12-08) | 2026-12-08 | [2026-12-08-0017-hpanel-console-access.md](2026-12-08-0017-hpanel-console-access.md) |
| 0018 | Launch 2 serves one therapist, the clinic owner (admin), with no coordinator accounts; screens for her alone; database, API and permission tests keep every role; more therapists are a separate paid feature; supersedes in part ADR 0002 (two admins, suspended for Launch 2) | **Accepted** (project owner, 2026-12-08); clinic owner's confirmation pending (§16.70) | 2026-12-08 | [2026-12-08-0018-one-therapist-launch-2.md](2026-12-08-0018-one-therapist-launch-2.md) |
| 0019 | One patient per session (one client per appointment; length stays with the SLP); Dyad and Play Group removed from the site and Launch 2 now; database, API and permission tests keep multi-seat rules; groups are a separate paid feature | **Accepted** (project owner, 2026-12-08); clinic owner's confirmation pending (§16.70) | 2026-12-08 | [2026-12-08-0019-one-patient-per-session.md](2026-12-08-0019-one-patient-per-session.md) |
| 0020 | Staging updates itself after each merge: a timer on the server pulls the new `main` images, checks health and rolls back; GitHub holds no server access; production stays manual; supersedes in part ADR 0003 (staging deploy over SSH) | **Accepted** (project owner, 2026-12-08) | 2026-12-08 | [2026-12-08-0020-staging-pulls-new-versions.md](2026-12-08-0020-staging-pulls-new-versions.md) |
| 0023 | Staff dashboard data decisions: phone families pay in the portal (no change); `refused` link status; duplicate-child check shown to coordinators and admins only; AAC close reasons (SLP approves the list); undelivered-email screen | **Accepted** (project owner, 2026-12-08); AAC reason list `NEEDS SLP APPROVAL` | 2026-12-08 | [2026-12-08-0023-staff-dashboard-data-decisions.md](2026-12-08-0023-staff-dashboard-data-decisions.md) |
| 0024 | The 16 px minimum covers body text (sentences, paragraphs, secondary lines); short labels and control text may be smaller at one token size | **Accepted** (project owner, 2026-12-08) | 2026-12-08 | [2026-12-08-0024-body-text-minimum-scope.md](2026-12-08-0024-body-text-minimum-scope.md) |

## Estimated monthly cost (from ADR 0003 and 0005, checked 2026-12-02)
- **Launch 1:** about **₱1,250/month** (VPS ₱529 promo, domain about ₱85, uptime monitor about ₱630, Brevo Free and backups ₱0).
- **Launch 2:** about **₱1,810/month** (adds Brevo Starter, from US$9, about ₱567; stays about ₱1,250 if the owner keeps Brevo Free). Notification channels: email always, Web Push for parents who opt in.
- After the VPS promo ends: add about ₱290 (VPS renews at ₱819).
- One-time: 24-month VPS prepayment ₱12,696. Prices and the ₱63/US$ rate must be rechecked on purchase day.
- Bought 2026-12-07 on a **12-month** term instead (ADR 0016); the price paid is not recorded yet, so the figures above are still the 2026-12-02 estimate.

## How to use
- **Status:** Proposed (waiting for owner), Accepted (approved), Superseded by #### (replaced).
- 2026-12-02: owner removed SMS from all launches and chose Brevo for email (ADR 0005; 0002, 0003, 0004, 0006 updated).
- 2026-12-02: data model review (`db/data-model-review.md`) amended 0001, 0002, 0003, 0005 and 0006 (separate DB logins for jobs and auth, wider RLS rules, outbox key, push tied to session). No owner decision changed; statuses unchanged.
- To approve: the owner says so in chat; the Chief AI changes the status line and the table above.
- A decision is never edited away. A change gets a new record that says "Supersedes ####".
- File name: `YYYY-MM-DD-####-topic.md`. Sections: Status, Date, Deciders, Context, Options considered, Decision, Consequences, Cost, Follow-ups / open questions, Sources.
- Each record ends with a **Change history** table.
- Legal and clinical points are marked `NEEDS CLINIC APPROVAL` or `NEEDS COUNSEL REVIEW`. Agents do not decide them.
