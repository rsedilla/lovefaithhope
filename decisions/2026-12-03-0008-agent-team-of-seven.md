# ADR 0008: Agent team reduced from 11 to 7 (main chat + 6 agents)

- **Status:** Accepted (owner, 2026-12-03).
- **Date:** 2026-12-03
- **Deciders:** Project owner.

## Context
- Phase 0 set up 11 agent files (Chief AI played by the main chat, plus 10 agents).
- Anthropic's guidance (checked 2026-12-03): separate agents are good for review by fresh eyes, independent parallel work, noisy output and reading many files; poor for dependent step-by-step work, work needing back-and-forth, and small tasks. "Most teams settle on a handful of well-scoped agents." Each agent starts cold and costs tokens to rebuild context.
- The owner's DREAMS app cut its team to two agents (its decision 0004) for the same reason.
- The Chief AI proposed main chat + 4 agents; the owner kept the Full-Stack Developer and the UI/UX Designer as agents too.

## Options considered
| Option | Result | Why |
|---|---|---|
| Keep 11 | Rejected | Database, API and DevOps work hand off between agents that share files and context; many tokens per feature. |
| Main chat + 4 agents (reviewers + advisor only) | Rejected by owner | Owner wants the builders as separate agents with their own clean context. |
| **Main chat + 6 agents** | **Chosen** | Builders keep separate files (no clashes); reviewers keep fresh eyes; merged roles remove the riskiest hand-offs. |

## Decision
1. **Kept as agents (6):** `full-stack-developer`, `ui-ux-content-designer`, `architecture-guardian`, `qa-privacy-reviewer`, `parent-persona-tester`, `speech-therapist-advisor`.
2. **Merged:**
   - Database Engineer → **Full-Stack Developer** (migrations and API change together).
   - Content & Local SEO Writer → **UI/UX & Content Designer** (same pages, same back-and-forth with the owner and clinic).
   - System Architect → **Chief AI** in the main chat (architecture, decision records, `architecture/` overview and API contracts, `SKILL.md`). Its review role → **Architecture Guardian**.
   - DevOps & Release Engineer → **Chief AI** with the new **`lfh-deploy` skill** (step-by-step runbook; the owner handles purchases, logins and secrets).
3. **One writer per set of files** (CLAUDE.md "Agent team").
4. Builders get whole features per brief. The Designer makes 2–3 options, the owner picks in the main chat, then the Designer finishes the chosen one.
5. Role names in earlier records (ADRs 0001–0006, the PRD's answered open questions, `db/data-model.md`, `db/data-model-review.md`, `clinical/booking-rules.md`, design notes) are history and are not rewritten. Read them as: System Architect → Chief AI; Database Engineer → Full-Stack Developer; Content & SEO Writer → UI/UX & Content Designer; DevOps → Chief AI with `lfh-deploy`.

6. `SKILL.md` rules first written in the Phase 0 agent files cite those files as they were at tag `phase0-agents` (commit ce9143f) (`agent@phase0:name`), so each rule keeps a real source after the merge.

## Consequences
**Good:** fewer tokens; no hand-offs between database and API; the owner can follow releases in the main chat; review stays independent.
**Bad:** the main chat carries more (architecture and releases), so start a fresh session per feature and rely on `STATUS.md` and `SKILL.md` for continuity. No standing architect for a "second opinion"; for big design questions the Chief AI starts a one-off research agent.

## Cost
No money cost. Fewer tokens per feature.

## Follow-ups / open questions
- The pending "architect re-check of data model draft 2" (STATUS) is now done by the Architecture Guardian, with the Chief AI deciding (`SKILL.md` §16.11–16.16).
- Revisit the team size after the first Launch 2 feature.

## Sources
- Anthropic: https://claude.com/resources/articles/subagents-in-claude-code ; https://claude.com/resources/articles/steering-claude-code-skills-hooks-rules-subagents-and-more ; https://code.claude.com/docs/en/sub-agents ; https://code.claude.com/docs/en/best-practices ; https://www.anthropic.com/engineering/multi-agent-research-system (all read 2026-12-03).
- DREAMS: `docs/decisions/0004-agent-roster-reduced-to-two.md` (repo rsedilla/DFCReportV2).
- Owner in chat, 2026-12-03: "i will add Full Stach Developer, and The UI/UX designer" and "Yes, set it up".

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-03 | First version, Accepted | Owner / Chief AI |
