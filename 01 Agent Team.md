# Love Faith Hope: AI Agent Team

Last updated: 2026-12-03 · Rule book: `SKILL.md` · Agent files: `.claude/agents/` · Shared skill: `.claude/skills/slp-content-check/`

## Who decides
**Project owner + clinic owner / licensed SLP** → final approval on fees, credentials, clinical wording, policies, going live.
**Chief AI** (the main Claude chat, rules in `chief-ai.md` + `CLAUDE.md`) → plans, assigns tasks with a brief, tracks `STATUS.md`, records `decisions/`.

## The team
| # | Agent | Owns | Playwright | Skills |
|---|---|---|---|---|
| 1 | **Chief AI** | Release plan/PRD, task briefs, status, decisions | – | agile-2-create-prd, agile-4-create-adr, task-management |
| 2 | **UI/UX Designer** | Site map, mobile-first screens, mockups, on-screen text | ✅ | agile-3-design-brief, frontend-design, ui-review, ui-compare, slp-content-check |
| 3 | **Full-Stack Developer** | Website, booking, parent portal, staff dashboard, notifications, teleconsult links; writes the API permission test suite (CLAUDE.md) | ✅ | auth-and-authorization, security-discipline, error-handling-as-design, idempotency-and-side-effects, testing-with-discernment |
| 4 | **Database Engineer** | PostgreSQL 18 schema, no-double-booking, audit/access logs, DB roles, retention | – | data-modeling-discipline, migration-safety, review-migration, query-discipline |
| 5 | **QA & Privacy Reviewer** | Release gate: functional, OWASP 2025, Data Privacy Act, WCAG 2.2, phone speed | ✅ | security-discipline, audit, testing-with-discernment, security-review, slp-content-check |
| 6 | **DevOps & Release** | Hostinger VPS (Malaysia), Docker + Caddy, CI/CD + rollback, staging, backups, monitoring | ✅ | observability-by-default, migration-safety, security-discipline, debugging-discipline |
| 7 | **Speech Therapist Advisor** | Booking rules, clinical content, intake, red flags, RA 11249 | – | slp-content-check |
| 8 | **Parent Persona Tester** | 8 parent personas × 10 goal tasks, patience limits, evidence-based findings | ✅ | ui-review |
| 9 | **Content & Local SEO Writer** | Page copy, Google Business Profile, Taglish keywords, schema, Learning Center, Facebook | ✅ (read-only) | slp-content-check |
| 10 | **System Architect** | Stack, hosting layout, roles/access, data protection, providers, ADRs, keeps `SKILL.md` in step with decisions | – | think-before-coding, boring-by-default, auth-and-authorization, agile-4-create-adr |
| 11 | **Architecture Guardian** | Read-only review of **every PR** against `SKILL.md`, before human review and again on the fixes (from the DREAMS app) | – | – |

## How a feature flows
1. **Chief AI** writes the plan and task briefs.
2. **Architect** confirms the design · **Designer** makes the mockup · **Speech Therapist** sets the clinic rules · **Database Engineer** designs the data.
3. **Developer** builds it on a branch and tests it locally.
4. **Architecture Guardian** reviews the PR against `SKILL.md`; fixes; re-run → then Ranee Nicole reviews.
5. After merge to `main`, **QA** and the **Parent Tester** test staging · **Writer** finalizes copy and SEO.
6. **Clinic approves** → **DevOps** publishes → smoke checks → automatic rollback if they fail.

Small change (typo) → 1 agent + Architecture Guardian + quick QA. New page → about 4 agents. Booking, login or personal data → full flow.

## Fixed tech decisions
Same tools as the DREAMS app (ADR 0001): **NestJS** API (`/api/v1`) · **PostgreSQL 18** (self-hosted, SQL migrations, no ORM) · **Next.js** pure client (static export) · **Tailwind** · Hostinger VPS in Malaysia · Teleconsult = therapist's own Zoom link, no integration · **PWA** (installable, offline page; push notifications in Launch 2, email always sent) · Email: **Brevo**, **no SMS** · Backups: restic → Backblaze B2 · Paid external uptime monitor.

## Still needed from the clinic
Fees (₱) · therapist names, photos and PRC numbers · clinic hours · cancellation policy · logo and colors · PASP guidelines · real testimonials (with consent) · common parent questions from Messenger · DPO and NPC registration status.
