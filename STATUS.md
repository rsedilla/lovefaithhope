# Status

Owner: Chief AI · Last updated: 2026-12-05 · Phase: **1, Plan and decisions** (see `02 Roadmap.md`)

## Done
- [x] ~~Phase 0: brief, 10 agents + skills, GitHub repo, roadmap, PWA requirement~~ (2026-12-02)
- [x] ~~Official logo + brand colors (`design/brand/brand.md`)~~ (2026-12-02)
- [x] ~~3 home page concepts (`design/concept-v1`, `-v2-filipino`, `-v3-brand`)~~ (2026-12-02)
- [x] ~~Stack fixed by owner: same tools as the DREAMS app (NestJS API, PostgreSQL with SQL migrations and no ORM, Next.js pure client, Tailwind, PWA)~~ (2026-12-02)
- [x] ~~Owner: PostgreSQL **18** (not 16), on the Database Engineer's advice~~ (2026-12-02)
- [x] ~~Owner: no SMS; email via Brevo~~ (2026-12-02)
- [x] ~~Release plan (`03 Release Plan (PRD).md`) and ADRs 0001–0006 (`decisions/`), approved by owner~~ (2026-12-02)
- [x] ~~Questions for the clinic (`clinic-questions.md`)~~ (2026-12-02)
- [x] ~~Owner approved `SKILL.md` as Version 1; CLAUDE.md = process, `SKILL.md` = product; migrations never drop history; CI checks required once CI exists (ADR 0009)~~ (2026-12-03)
- [x] ~~GitHub: Ranee Nicole (`@raneenicole`) accepted as approver; `main` needs her approval on every PR (owner keeps admin bypass)~~ (2026-12-02)

## In progress
- [ ] **PR #1 (Phase 1 docs)** waiting for Ranee Nicole's review: https://github.com/rsedilla/lovefaithhope/pull/1
- [ ] **PR #2 (rule book + Architecture Guardian, from the DREAMS app)** waiting for Ranee's review: https://github.com/rsedilla/lovefaithhope/pull/2 (built on PR #1; guardian PASS after 3 passes)
- [ ] **PR #4: Rule book approved (ADR 0009)** waiting for Ranee's review: https://github.com/rsedilla/lovefaithhope/pull/4, branch `docs/rule-book-approval`, built on PR #3: `SKILL.md` Version 1, §12.13 never drop history, §15.17 required CI checks; scope of §12.13 open (§16.44)
- [ ] **PR #5 (ADR 0010–0012, payment screens, calendar month view, laptop sidebar)** waiting for Ranee's review: https://github.com/rsedilla/lovefaithhope/pull/5. **Clinic owner's needs (ADR 0010)**, branch `docs/therapist-needs`, built on `docs/rule-book-approval`: children and adults, 5 new Launch 1 pages, inquiry with phone + email (concern field waits for counsel), paid Initial Assessment, 24 × 60-min programs; 13 new questions (`SKILL.md` §16.45–16.57), clinic owner to confirm the summary (§16.57)
- [ ] **Payment proof + 24 sessions (ADR 0011)**, same branch: client uploads a GCash/bank screenshot, coordinator/admin approves, which confirms the seat in one step and the Join link opens (§16.63); images in PostgreSQL with RLS, kept for a set time; payment per seat; new rules §5.23–5.29, API cases 15–16; open §16.58 (unpaid hold), §16.59 (screenshot retention), §16.60 (her confirmation), §16.61 (classes only)
- [ ] **Clinic owner's payment answers (ADR 0012)**, same branch: Dyad goes ahead for the paid family; payment online only, never overridable (§5.18, §16.62 decided); approving a proof confirms the seat in one step (owner, §16.63 decided); auto-cancel of unpaid seats at the start time proposed, she confirms what she meant by "automatic cancelled" (§16.58, Q41)
- [ ] **PR #6 (Launch 1 public site design + ADR 0013 fees by email)** waiting for Ranee's review: https://github.com/rsedilla/lovefaithhope/pull/6, branch `docs/launch-1-design`, built on PR #5 (merge after #1–#5). Concept v3, Home A + Services A; public pages show no fee amounts, fees go in the confirmation email once the clinic approves (§16.64). Guardian PASS on both parts
- [ ] **PR #3 (agent team 11 → 7, ADR 0008)**, branch `chore/agent-team-7`, built on PR #2: Database Engineer → Full-Stack Developer; Content & SEO Writer → UI/UX & Content Designer; System Architect and DevOps → Chief AI (+ `lfh-deploy` skill); one writer per set of files

- [x] ~~Agent files cleaned: DREAMS stack + PostgreSQL 18, Brevo, no SMS, `lfh_*` roles~~ (2026-12-02)
- [x] ~~Booking rules draft (`clinical/booking-rules.md`): 7 booking types, ~55 items `NEEDS SLP APPROVAL`, questions S1–S10~~ (2026-12-02)
- [x] ~~Data model draft (`db/data-model.md`): 35 tables, RLS, constraints, free-slot SQL, retention, FR map~~ (2026-12-02)

## Next (pick up here)
- [ ] **Resume here (updated 2026-12-05):**
  - Payment proof screens mocked (`design/payment-proof/`): owner picked upload option A, one form (2026-12-05).
  - Laptop sidebar ("app shell") for parent, therapist and coordinator, in `design/app-shell/` + both mockups (committed 0f515ff). Guardian PASS on the 2nd run (2026-12-05). The payment pickers are now GCash / bank transfer only (§5.23). Owner decided O1–O4 (2026-12-05): no parent Payments link (count badge on Appointments); phone tabs Appointments/Book/Children/Account; therapist "Today" dropped; coordinator items come with the staff dashboard. Guardian PASS. The clinic still supplies the real phone number and Messenger link for the portal footer.
  - Therapist calendar: PRD FR-34 now has a day, week and month view (owner: "Yes, mock it"). Mockup done in `design/therapist-calendar/` (committed 82f7a2d): Guardian PASS on the 3rd run (2026-12-05), screenshots sent to the owner. Owner picked month option A, dots (2026-12-05). No ADR needed (PRD scope only); a calendar library would need one (§1.10).
  - The `db/data-model.md` index notes say "day/week" (lines ~2086, 2133). The same index serves the month view, so the developer updates the wording with the next data-model change.
- [x] **Fees by email (ADR 0013, 2026-12-05):** public pages show no fee amounts; the request confirmation email carries the fee list, and the portal payment screen the amount due, once the clinic approves (`SKILL.md` §14.5, §16.64, clinic Q42). `design/launch-1/` updated (email preview screens 57–60). Guardian PASS after 3 rounds. In PR #6. Waiting on the clinic owner for the amounts (§16.64).
- [ ] **Send `clinical/booking-rules.md` to the clinic's licensed SLP** for row-by-row approval (owner)
- [x] ~~System Architect reviewed the data model (`db/data-model-review.md`): APPROVE WITH CHANGES, 5 Must / 12 Should / 12 Note; ADRs amended~~ (2026-12-02)
- [x] ~~Data model draft 2: all 5 Must + 12 Should applied, 11/12 Notes (N3 deferred to clinic)~~ (2026-12-02)
- [ ] **Quick re-check of data model draft 2** (Must items, R1–R5, coordinator disabling parents; `SKILL.md` §16.11–16.16), now by the **Architecture Guardian**, with the Chief AI deciding and making 4 small ADR wording updates (HMAC key secret, `lfh_auth` scope, C17, outbox triggers) → then first migrations by the Full-Stack Developer (ADR 0008)
- [x] ~~Owner OK for the 2 extra DB logins (`lfh_worker`, `lfh_auth`) in ADR 0003~~ (2026-12-02)
- [ ] **Phase 2 design**: owner picked home page concept **v3** (brand colours, Filipino style) on 2026-12-05. Launch 1 public site mocked in `design/launch-1/` (31 pages, 61 screenshots; branch `docs/launch-1-design`, not committed). Guardian PASS on the 3rd run (2026-12-05); advisor wording review applied. Owner picked Home A (button first) and Services A (cards), 2026-12-05. Questions for the licensed SLP: `clinical/launch-1-wording-review.md` (17 items)

## Owner decisions still open
- Zoom link in the email body, or only an "Open in portal" button? (architect recommends portal only; ADR 0005)
- Brevo Free or Starter (~₱567/month) for Launch 2; who owns the Brevo account
- KVM 2 on a 24-month term (₱12,696 upfront), staging on the same VPS (ADR 0003)
- Parent password rule (15+ chars, no second factor) and session lengths (ADR 0002)
- Scope of "migrations never drop history": down sections, pre-launch migrations, outbox? (`SKILL.md` §16.44)
- Sign-up open or invite-only; "see times → sign up → confirm" order (`SKILL.md` §16.48)
- Who publishes Learning Center articles (§16.50); Google Calendar sync (§16.54)
- Patient records: session history only, or clinical notes too (with clinic + counsel, §16.49)

## Blocked
- **Phase 4 server setup**: Hostinger VPS (Malaysia) + domain not bought yet

## Waiting on clinic
Full list with reasons: `clinic-questions.md`. Most urgent:
- New from ADR 0010 (2026-12-04): which services adults may book; the 24-session program details (who sets dates, how it is paid); what she meant by "automatic cancelled" (unpaid bookings or no-shows) and whether to remind first; how long screenshots are kept; blank copies of her forms; vision and mission text; her story; testimonial consent (`clinic-questions.md` section I)
- Fees (₱), clinic hours, cancellation policy (since 2026-12-02)
- Therapist names, photos, PRC numbers, consent to publish (since 2026-12-02)
- Logo as SVG / high-res transparent PNG (since 2026-12-02)
- DPO and NPC registration status (since 2026-12-02)
