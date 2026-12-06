# ADR 0009: Rule book approved; precedence, history in migrations, required CI checks

- **Status:** Accepted (owner, 2026-12-03).
- **Date:** 2026-12-03
- **Deciders:** Project owner.

## Context
ADR 0007 set up `SKILL.md` as Draft 1 and left four process questions for the owner (`SKILL.md` §16.40–16.43). The Chief AI recommended an answer for each; the owner accepted all four.

## Options considered
| Question | Options | Chosen | Why |
|---|---|---|---|
| §16.40 Is `SKILL.md` binding before approval? | Stay Draft until later; approve now | **Approve Draft 1 now** | The guardian already reviews against it; approval ends the "draft" uncertainty. |
| §16.41 CLAUDE.md vs `SKILL.md` | CLAUDE.md wins; `SKILL.md` wins on overlap | **CLAUDE.md = process rules, `SKILL.md` = product rules; `SKILL.md` wins where they overlap** | One source of truth for product rules, as in DREAMS. |
| §16.42 May a migration drop a column or table that holds history? | Allow with a down section or recovery note (§12.2); never | **Never** | Family and appointment records and the audit trail must not disappear through a schema change. Deleting data under an approved retention period is a retention job (§10.11–10.13), and erasure uses its own functions (§10.14), not a migration. |
| §16.43 CI checks as required status checks on `main`? | Optional; required | **Required, once CI exists** | A check a machine enforces can't be skipped by mistake (Anthropic, https://code.claude.com/docs/en/best-practices, read 2026-12-03: rules that must never be broken belong in hooks or CI, not only in CLAUDE.md). |

## Decision
1. `SKILL.md` is approved as **Version 1** (was Draft 1). Its open Stop Conditions (§16) stay open; approval does not decide them.
2. Precedence: owner/clinic decisions > `SKILL.md` > ADRs, data model, PRD > agent files. CLAUDE.md holds the process rules (review, Definition of Done, API test suite, branches); `SKILL.md` holds the product rules; where they overlap, `SKILL.md` wins.
3. New rule `SKILL.md` §12.13: a migration never drops a column or table that holds history. A history column no longer used is left in place; §12.4 (expand-then-contract) is unchanged for other columns. Its scope for down sections, not-yet-deployed migrations and operational tables is open as `SKILL.md` §16.44.
4. New rule `SKILL.md` §15.17: when CI is added, the Chief AI with the owner (who holds the admin rights) makes its checks required status checks on `main` (`lfh-deploy` §2), in the same change.

## Consequences
**Good:** the rule book is final; the guardian's findings are binding; history can't be lost by a migration; failing tests block a merge.
**Bad:** unused history columns stay in the schema; a required check that is flaky blocks merges until fixed.

## Cost
No money cost.

## Follow-ups
- When CI is first added: turn on required status checks in branch protection (Chief AI with the owner, who holds admin rights).
- A history column that must truly go (for example one holding personal data with no legal need) needs an ADR **and** an amendment to `SKILL.md` §12.13 in the same change.
- Owner, with the Full-Stack Developer: scope of §12.13 (`SKILL.md` §16.44). **Decided 2026-12-05 (ADR 0015)** for down sections and migrations not yet run in production; operational tables still open.
- Testing: §12.13 and §15.17 can't be tested until code and CI exist. When CI is added, it flags `DROP TABLE` / `DROP COLUMN` in `db/migrations/` for review.

## Sources
- `SKILL.md` §16.40–16.43 (Draft 1); ADR 0007 Follow-ups.
- Owner in chat, 2026-12-03, after the four recommendations: "proceed in yoru recommendation".

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-03 | First version, Accepted | Owner / Chief AI |
