# Status

Owner: Chief AI · Last updated: 2026-12-02 · Phase: **1, Plan and decisions** (see `02 Roadmap.md`)

## Done
- [x] ~~Phase 0: brief, 10 agents + skills, GitHub repo, roadmap, PWA requirement~~ (2026-12-02)
- [x] ~~Official logo + brand colors (`design/brand/brand.md`)~~ (2026-12-02)
- [x] ~~3 home page concepts (`design/concept-v1`, `-v2-filipino`, `-v3-brand`)~~ (2026-12-02)
- [x] ~~Stack fixed by owner: same tools as the DREAMS app (NestJS API, PostgreSQL with SQL migrations and no ORM, Next.js pure client, Tailwind, PWA)~~ (2026-12-02)
- [x] ~~Owner: PostgreSQL **18** (not 16), on the Database Engineer's advice~~ (2026-12-02)
- [x] ~~Owner: no SMS; email via Brevo~~ (2026-12-02)
- [x] ~~Release plan (`03 Release Plan (PRD).md`) and ADRs 0001–0006 (`decisions/`), approved by owner~~ (2026-12-02)
- [x] ~~Questions for the clinic (`clinic-questions.md`)~~ (2026-12-02)
- [x] ~~GitHub: Ranee Nicole (`@raneenicole`) accepted as approver; `main` needs her approval on every PR (owner keeps admin bypass)~~ (2026-12-02)

## In progress
- [ ] **PR #1 (Phase 1 docs)** waiting for Ranee Nicole's review: https://github.com/rsedilla/lovefaithhope/pull/1

## Next (pick up here)
- [ ] **Clean agent files** (Chief AI): database-engineer line 31 (appointments use `EXCLUDE ... WHERE`, `WITHOUT OVERLAPS` only for time-off); system-architect draft stack (old Drizzle/Auth.js/server actions) + SMS; full-stack-developer (NestJS, static export, no SMS, push from NestJS); devops-release-engineer (caddy/web/api/postgres 18, roles `lfh_*`, Docker PGDATA path, no SMS); qa-privacy-reviewer (SMS lines); slp-content-check skill (SMS mention); `01 Agent Team.md` line 33 (Next.js "draft" → final stack)
- [ ] **Booking rules table per service (draft)**: Speech Therapist Advisor
- [ ] **Data model draft**: Database Engineer (PostgreSQL 18, from ADRs 0001–0003)

## Owner decisions still open
- Zoom link in the email body, or only an "Open in portal" button? (architect recommends portal only; ADR 0005)
- Brevo Free or Starter (~₱567/month) for Launch 2; who owns the Brevo account
- KVM 2 on a 24-month term (₱12,696 upfront), staging on the same VPS (ADR 0003)
- Parent password rule (15+ chars, no second factor) and session lengths (ADR 0002)
- Home page concept: v1 / v2 / v3

## Blocked
- **Phase 2 design**: waiting on the owner's pick of home page concept
- **Phase 4 server setup**: Hostinger VPS (Malaysia) + domain not bought yet

## Waiting on clinic
Full list with reasons: `clinic-questions.md`. Most urgent:
- Fees (₱), clinic hours, cancellation policy (since 2026-12-02)
- Therapist names, photos, PRC numbers, consent to publish (since 2026-12-02)
- Logo as SVG / high-res transparent PNG (since 2026-12-02)
- DPO and NPC registration status (since 2026-12-02)
