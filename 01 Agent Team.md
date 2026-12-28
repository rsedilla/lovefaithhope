# Love Faith Hope: AI Agent Team

Last updated: 2026-12-11 · Rule book: `SKILL.md` · Agent files: `.claude/agents/` · Skills: `.claude/skills/slp-content-check/`, `.claude/skills/lfh-deploy/`, `.claude/skills/ui-ux-pro-max/` (pinned third-party, ADR 0040) · Team size: ADR 0008

## Who decides
**Project owner + clinic owner / licensed SLP** → final approval on fees, credentials, clinical wording, policies, going live.
**Chief AI** (the main Claude chat, rules in `chief-ai.md` + `CLAUDE.md`) → plans, assigns tasks with a brief, owns architecture and `decisions/`, keeps `SKILL.md` in step, runs releases, tracks `STATUS.md`.

## The team: main chat + 6 agents
| # | Who | Type | Owns | Writes in | Playwright | Skills |
|---|---|---|---|---|---|---|
| 1 | **Chief AI** | Main chat | Release plan/PRD, task briefs, status, architecture and decision records, `SKILL.md`, releases and server | `SKILL.md`, `decisions/`, `architecture/`, `RELEASE.md`, `STATUS.md`, PRD, `CLAUDE.md`, `.claude/`, `.github/` | – | agile-2-create-prd, agile-4-create-adr, task-management, think-before-coding, boring-by-default, auth-and-authorization, **lfh-deploy** |
| 2 | **Full-Stack Developer** | Builder agent | Database (schema, migrations, RLS, seeds, retention), API, web client, PWA, notifications, teleconsult links, all tests incl. the API permission suite | `apps/`, `db/`, `infra/`, tests, `qa/dev-screens/` | ✅ | auth-and-authorization, security-discipline, error-handling-as-design, idempotency-and-side-effects, testing-with-discernment, data-modeling-discipline, migration-safety, review-migration, query-discipline |
| 3 | **UI/UX & Content Designer** | Builder agent | Site map, mobile-first screens (2–3 options, owner picks), mockups, specs, on-screen text, final page copy, local SEO, Google Business Profile, Learning Center, Facebook drafts | `design/`, `content/` | ✅ | agile-3-design-brief, frontend-design, ui-review, ui-compare, slp-content-check, ui-ux-pro-max (pinned copy, ADR 0040) |
| 4 | **Architecture Guardian** | Reviewer agent (read-only) | Review of **every PR** against `SKILL.md`, before human review, and again on fixes as CLAUDE.md "Mandatory review" requires | nothing | – | – |
| 5 | **QA & Privacy Reviewer** | Reviewer agent | Release gate: functional, OWASP 2025, Data Privacy Act, WCAG 2.2, PWA, phone speed, the API permission suite | `qa/` reports | ✅ | security-discipline, audit, testing-with-discernment, security-review, slp-content-check |
| 6 | **Parent Persona Tester** | Reviewer agent | 8 parent personas × 10 goal tasks before each launch, evidence-based findings | `qa/` reports | ✅ | ui-review |
| 7 | **Speech Therapist Advisor** | Advisor agent | Booking rules, clinical content, intake, red flags, RA 11249 | `clinical/` | – | slp-content-check |

**Merged on 2026-12-03 (ADR 0008):** Database Engineer → Full-Stack Developer · Content & Local SEO Writer → UI/UX & Content Designer · System Architect → Chief AI (reviews → Architecture Guardian) · DevOps & Release → Chief AI with the `lfh-deploy` skill.

**One writer per set of files:** never run two agents that write the same files at once (CLAUDE.md "Agent team").

## How a feature flows
1. **Chief AI** writes the plan and task briefs and checks the design against `SKILL.md`.
2. **Designer** makes 2–3 options → **owner picks** → Designer writes the spec and copy · **Speech Therapist** sets the clinic rules.
3. **Developer** builds the whole feature on a branch (database, API, web, tests) and tests it locally.
4. **Architecture Guardian** reviews the PR against `SKILL.md`; fixes; re-run where CLAUDE.md "Mandatory review" requires → then Ranee Nicole reviews and it merges to `main` (staging).
5. **QA** and the **Parent Tester** test staging · **Designer** finalizes copy and SEO.
6. **Clinic approves** → **Chief AI** publishes with `lfh-deploy` → smoke checks → automatic rollback if they fail.

Small change (typo) → Designer or Developer + Architecture Guardian + quick QA. New page → Designer, Developer, Guardian, QA, Parent Tester (+ Speech Therapist if clinical). Booking, login or personal data → full flow.

## Fixed tech decisions
Same tools as the DREAMS app (ADR 0001): **NestJS** API (`/api/v1`) · **PostgreSQL 18** (self-hosted, SQL migrations, no ORM) · **Next.js** pure client (static export) · **Tailwind** · Hostinger VPS in Malaysia · Teleconsult = therapist's own Zoom link, no integration · **PWA** (installable, offline page; push notifications in Launch 2, email always sent) · Email: **Amazon SES** (ADR 0064), **no SMS** · Backups: restic → Backblaze B2 · Free outside monitors (ADR 0060).

## Still needed from the clinic
Fees (₱) · therapist names, photos and PRC numbers · clinic hours · cancellation policy · logo and colors · PASP guidelines · real testimonials (with consent) · common parent questions from Messenger · DPO and NPC registration status.
