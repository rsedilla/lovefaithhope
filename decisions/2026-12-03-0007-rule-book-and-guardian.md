# ADR 0007: Rule book (SKILL.md) and Architecture Guardian on every PR

- **Status:** Accepted (owner, 2026-12-03) for the process: an Architecture Guardian review on every PR, a PR template, and one rule book. `SKILL.md` content was Draft 1; the owner approved it as Version 1 on 2026-12-03 (ADR 0009). Decision 3's "again on the fixes" was amended by ADR 0031 (2026-12-10): re-runs follow the risk of the fix.
- **Date:** 2026-12-03
- **Deciders:** Project owner.

## Context
- The owner's DREAMS app (repo rsedilla/DFCReportV2) has a root `SKILL.md` as its single source of truth, a read-only `architecture-guardian` agent, and a fixed authorization test suite in CLAUDE.md.
- Our rules were spread over the PRD, six ADRs, the data model, the booking rules and CLAUDE.md, with no order of precedence and no review step before Ranee Nicole's approval.
- DREAMS's `SKILL.md` grew to 6,151 lines (about 1 MB), too big to read in one go.

## Options considered
| Option | Result | Why |
|---|---|---|
| Keep rules spread out, rely on Ranee's review | Rejected | No single list to review against; conflicts between files go unnoticed. |
| **Root `SKILL.md` + guardian on every PR + PR template (written rules)** | **Chosen** | Same pattern the owner uses in DREAMS; cheap; the template makes a skipped review visible to Ranee. |
| Also a Claude Code hook that blocks `gh pr create` without a guardian report | Deferred | Only layer that actually stops a PR, but adds setup and friction on docs-only PRs. Revisit when code starts. |

## Decision
1. `SKILL.md` (repo root) is the product rule book. Order: owner/clinic decisions > `SKILL.md` > ADRs, data model, PRD > agent files. Kept short (about 300–500 lines); each rule cites its source.
2. A decision that changes a rule updates its ADR **and** `SKILL.md` in the same change.
3. `architecture-guardian` (read-only) reviews **every** PR before human review, and again on the fixes. Wider than DREAMS, which reviews only risky changes. Docs-only PRs get a short review.
4. CLAUDE.md holds the process rules: mandatory review, Definition of Done, the 14-case API permission test suite, branches and PRs.
5. `.github/pull_request_template.md` carries the guardian verdict and the Definition of Done checklist.
6. No separate test-writing agent: the Full-Stack Developer writes the suite, the guardian checks it exists, QA runs it before each release.

## Consequences
**Good:** one place to look; every PR arrives at Ranee already reviewed; same habits as DREAMS.
**Bad:** an extra agent run per PR (tokens); `SKILL.md` must be kept in step with every decision, or it goes stale.

## Cost
No money cost. Token cost of one or two guardian runs per PR.

## Follow-ups / open questions
- ~~Owner: approve `SKILL.md` Draft 1 (`SKILL.md` §16.40), confirm CLAUDE.md's place in the order (§16.41), and decide the "never drop history" migration rule (§16.42).~~ Done 2026-12-03: ADR 0009.
- Chief AI: trim rule copies out of agent files so they cite `SKILL.md` sections (separate PR).
- Revisit the blocking hook when code starts.

## Sources
- DREAMS: `.claude/agents/architecture-guardian.md`, `.claude/agents/qa-engineer.md`, `CLAUDE.md` (Agent Coordination, Mandatory Review, Definition of Done, Authorization test suite), `docs/decisions/0004-agent-roster-reduced-to-two.md`, `.github/workflows/ci.yml` (repo rsedilla/DFCReportV2, read 2026-12-03).
- Owner approval in chat, 2026-12-03: "Yes, add 1 and 2" (written rules + PR template) and "Yes, draft SKILL.md".

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-03 | First version, Accepted for the process; `SKILL.md` content Draft 1 | Owner / Chief AI |
| 2026-12-03 | `SKILL.md` approved; follow-ups §16.40–16.42 settled by ADR 0009 | Owner / Chief AI |
| 2026-12-10 | Decision 3: the re-run rule amended by ADR 0031 (the text above is kept as first written) | Owner / Chief AI |
