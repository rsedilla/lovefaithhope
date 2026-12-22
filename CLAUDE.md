# Love Faith Hope Speech Therapy: website project

## Source of truth
Before planning, building or reviewing anything, read `SKILL.md` (repo root).

- `SKILL.md` is the rule book: principles, stack, access, booking, Zoom links, notifications, PWA, audit, API, migrations, wording and clinical content.
- **Order of precedence:**
  1. Owner and clinic decisions.
  2. `SKILL.md`.
  3. Decision records (`decisions/`), `db/data-model.md`, the PRD.
  4. Agent files.

  If an agent file disagrees with `SKILL.md`, `SKILL.md` wins. This file (CLAUDE.md) holds the **process** rules (review, Definition of Done, test suite, branches); `SKILL.md` holds the **product** rules. Where they overlap, `SKILL.md` wins (ADR 0009).
- `SKILL.md` is Version 1, approved by the owner on 2026-12-03 (ADR 0009).
- **A decision that changes or settles a rule** gets a decision record in `decisions/` **and** an edit to `SKILL.md` in the same change. A decision that lives only in chat does not exist.
- Do not copy rules into agent files, prompts or code comments. Cite them as `SKILL.md §n`, because a second copy goes stale.

## The main chat is the Chief AI
In this project the main Claude session acts as the **Chief AI** (Website Build Lead). Follow the rules in `.claude/agents/chief-ai.md`: chain of command, effort rule, task brief template, PRD/decisions/status duties.

- Only the main session can start agents, so the Chief AI delegates from here using the Agent tool with the project agents in `.claude/agents/`.
- Every delegated task uses the **task brief template** from `chief-ai.md`.
- For PRDs, decisions and task tracking, use the skills `agile-product:agile-2-create-prd`, `agile-product:agile-4-create-adr` and `productivity:task-management`.
- Final approval belongs to the project owner and the clinic owner / licensed SLP. Never invent fees, credentials, clinical claims or reviews.

## Key files
- `SKILL.md`: the rule book (source of truth, above)
- `00 Project Brief.md`: clinic facts, services, scope, tech decisions, teleconsult
- `01 Agent Team.md`: the team (main chat + 6 agents), their skills, and how a feature flows
- `03 Release Plan (PRD).md`: Launch 1 and Launch 2 requirements and "done when" lists
- `db/data-model.md`, `clinical/booking-rules.md`: data model and booking rules
- `.claude/skills/lfh-deploy/`: server and release runbook (main chat)
- `research/Expressable - what to apply.md` and `research/expressable/`: reference patterns and screenshots
- `STATUS.md`: current status (Chief AI keeps it up to date)
- `decisions/`: decision records

## Agent team (ADR 0008)
The main chat (Chief AI) plus 6 agents. Agents are kept only where a fresh, independent pass or a separate set of files is the point; architecture, decisions and releases run in the main chat (releases with the `lfh-deploy` skill).
- Builders: `full-stack-developer` (database + API + web), `ui-ux-content-designer` (screens, copy, SEO).
- Reviewers: `architecture-guardian`, `qa-privacy-reviewer`, `parent-persona-tester`.
- Advisor: `speech-therapist-advisor`.

**One writer per set of files.** Never run two agents that write the same files at once.
- Designer: `design/`, `content/`.
- Developer: `apps/`, `db/`, `infra/`, tests, and its own screenshots in `qa/dev-screens/`.
- Speech Therapist Advisor: `clinical/`.
- Reviewers: only their reports in `qa/`; the guardian writes nothing.
- Chief AI: `SKILL.md`, `decisions/`, `architecture/`, `RELEASE.md`, `STATUS.md`, the PRD, CLAUDE.md, `.claude/`, `.github/`, `starter-kit/` (ADR 0048).

## Data rules
Previews and tests use synthetic data only. Health information is sensitive personal information under the Philippine Data Privacy Act.

## Mandatory review (Architecture Guardian)
**Every pull request** gets an `architecture-guardian` review before it is sent to a human reviewer. The owner chose this on 2026-12-03 (decision 0007); it is wider than the DREAMS rule, which reviews only risky changes.

- Code, database, configuration, CI, agent or rule changes: full review against `SKILL.md`.
- Docs-only changes: short review (§1 principles, §14 clinical content, §16 Stop Conditions, and that `SKILL.md` stays in step with any decision changed).
- **Run it before asking for review, not after.** Fix what it reports.
- **Then re-run it by the risk of the fix (ADR 0031).** A batch of fixes breaks something about as often as new work does, and a review of the first version only has checked the version nobody merges.
  - **A re-run is the default.** Every fix gets one, unless it is a listed Low document fix (next point).
  - **Low document fix, no re-run.** All of these must be true:
    - the Guardian rated the finding Low;
    - the fix only corrects a reference, a citation, a status note, a date or a typo, so that a document matches what the source of truth already says;
    - it changes no rule, fact, number, approval tag, decision status or approval state, command or instruction;
    - it touches nothing in `SKILL.md`, this file, `clinical/`, `content/`, `apps/`, `db/`, `infra/`, `.github/`, `.claude/`, `starter-kit/.github/` or `starter-kit/.claude/` (ADR 0048).

    The Chief AI fixes it, searches the repository for every other mention of the same rule, fact or number, and lists it in the PR as "fixed, not re-run".
  - **Batch the fixes, then one re-run on the final commit.**
  - **A re-run is a delta review.** The Guardian gets its earlier findings and the commit it last read, and reviews the commits since then as new work, with whatever they touch or cite. It does not re-read the whole change. A review of the whole change is run again only when the fixes rework the change or the Chief AI or the owner asks for one. A migration in the delta still gets a full review ("Migrations").
  - **The PR names the commit of the last Guardian run.** Every commit after it must be a listed Low document fix. Anything else after the last run, a merge from `main` included, needs a re-run.
  - The severity is the Guardian's rating. If the Chief AI disagrees, the higher rating applies.
- Paste its verdict in the PR template. A Stop Condition goes to the owner or clinic; it is never settled by guessing.

## Definition of Done
A change is not done until it is checked.

- The Architecture Guardian verdict is `PASS`, or every finding is fixed and, where "Mandatory review" requires a re-run, the re-run is `PASS`. Low document fixes that were not re-run are listed in the PR.
- A rule added or changed in `SKILL.md` has a test, or a note in the PR saying why it can't be tested yet.
- **Permissions are tested through the API** (HTTP requests to `/api/v1`), not only inside services, because the API decides access (`SKILL.md` §4).
- **Rules the database enforces are tested directly against the database**, bypassing the app: the write that should fail must fail.
- The API permission test suite below stays green.
- A screen change states in the PR how it meets the parts of WCAG 2.2 AA automation can't check: keyboard use with visible focus, target size (`SKILL.md` §13.4), and paste / password managers on sign-in (§3.3).
- Clinical wording passed the `slp-content-check` skill, and nothing marked `NEEDS SLP APPROVAL` is shipped as approved (`SKILL.md` §14).
- `STATUS.md` updated.

## API permission test suite
Like the DREAMS authorization suite. These cases must exist as API tests from the first Launch 2 endpoint and must stay green. Each test names its case number. The Full-Stack Developer writes and maintains them, the Architecture Guardian checks they exist for what a change touches, and the QA & Privacy Reviewer runs them before each release.

Synthetic cast: **Parent A** (child A1), **Parent B** (child B1), **Therapist 1**, **Therapist 2**, **Coordinator**, **Admin**. Parent A and Parent B share a Dyad session with Therapist 1.

1. Parent A cannot read Parent B's child, appointments or contact details by changing an ID in the URL or request body. The answer looks the same as "not found".
2. In the shared Dyad, Parent A sees only their own seat, never Parent B's child.
3. Through the API and portal, Parent A cannot get the Zoom link of an appointment they are not in, nor their own link outside the join window, nor while their seat waits for an approved payment proof. By email, a link goes out only in a confirmation, reminder or changed-time email for a confirmed seat of an online, confirmed appointment: never for a pending seat or one waiting for payment, never for a face-to-face or cancelled appointment, never in another email kind, and never to a person whose link to that client has ended, even for a session still booked with them (no email or push of any kind goes to them about that client); also tested directly against `lfh.meeting_link_for_notification()` (`SKILL.md` §7, §5.23, §8.25, ADR 0046, ADR 0055).
4. A parent with only a pending link to a child sees only what they submitted, nothing else about that child.
5. Therapist 2 cannot read Therapist 1's appointments or Zoom links, nor a client who has no live appointment with, and no eligibility granted by, Therapist 2, nor make a client visible by adding a seat for a client not already on their caseload (`SKILL.md` §4.2). (How long a therapist keeps seeing past clients is open: `SKILL.md` §16.23.)
6. Two bookings for the same therapist and time, sent at the same moment: exactly one succeeds and the other gets `409 slot_taken`. **Must run concurrently**; a one-after-the-other test passes on app code alone and misses a missing database rule.
7. The same child cannot be booked into two overlapping appointments, also under concurrent requests (`SKILL.md` §6.3; still open for the clinic / SLP, §16.25).
8. Nobody can change their own role or status, and only an admin changes roles (`SKILL.md` §4.19, ADR 0002). Whether a coordinator may disable parent accounts is open (§16.14); add that case once the clinic decides.
9. A parent cannot, through any write endpoint (`SKILL.md` §5.15, §5.17, §11.6):
   - change the therapist, mode or room after booking (only the slot, or cancel, and only on a single-client appointment);
   - set `override_rules` or `rule_override_reason`;
   - set a status beyond what the parent flow allows;
   - set `created_by_user_id` or `booked_by_user_id` to anyone but themselves.
10. A parent cannot call any staff endpoint, and a staff account without its second sign-in step cannot either.
11. A signed-out or revoked session is refused on the next request.
12. Retrying a booking with the same `Idempotency-Key` creates one appointment and queues one confirmation per recipient.
13. The sign-in database login (`lfh_auth`) cannot read children, appointments, Zoom links or payment proofs, and the worker login (`lfh_worker`) cannot read payment proofs (database-level test; `SKILL.md` §5.29).
14. No audit or log row or outbox `payload` holds a full Zoom link (the change log keeps only host + fingerprint), a password, a code, a session ID or cookie; `audit.auth_event` holds no IP address; API logs hold no names, emails or phone numbers; no log, change-log value or outbox payload holds a payment image, its file name or a payment reference number (`SKILL.md` §7.8, §7.11, §10.6, §10.8, §5.27).
15. Parent A cannot read, download or replace Parent B's payment proof by changing an ID (the answer looks like "not found"), and Therapist 1 and Therapist 2 cannot read any payment proof. In the shared Dyad, Parent A cannot see, count or download Parent B's proof. Only a coordinator or admin can upload a proof for a family (ADR 0046): a therapist cannot, and a parent still cannot upload to another family's seat. For a proof staff added to Parent A's seat, Parent A sees only that the clinic received it, never its image, method or reference number, and Parent B sees nothing of it (ADR 0047); also when tested directly against the database (`SKILL.md` §5.24–5.26).
16. A parent cannot approve or reject a payment proof, change or delete an approved one, or confirm a seat that needs payment; staff can confirm it only after a proof is approved, never by an override (`override_rules` and a reason do not help, §5.18); Parent A's approved proof does not confirm Parent B's seat in the shared Dyad; a staff upload never confirms a seat by itself (approval stays a separate step, with no upload-and-approve shortcut), and a staff-uploaded proof on Parent A's seat does not confirm Parent B's; also when tested directly against the database (`SKILL.md` §5.18, §5.23, §5.24, §5.25).

When a rule behind a case changes in `SKILL.md`, the case changes in the same PR.

## Migrations (process)
Migrations can destroy history. The rules are in `SKILL.md` §12; they are not repeated here.
- Written by the Full-Stack Developer, checked with the `review-migration` skill.
- Every migration gets a full Architecture Guardian review.
- A migration never drops history (`SKILL.md` §12.13, ADR 0009).

## Branches and pull requests
- `main` is protected. Work on a branch and open a pull request. Every PR needs approval from Ranee Nicole (`@raneenicole`, `.github/CODEOWNERS`).
- Branch names use a type prefix: `feat/booking-api`, `fix/slot-overlap`, `docs/prd-update`, `chore/ci`.
- Fill in `.github/pull_request_template.md`, including the Architecture Guardian verdict.
- One coherent change per PR. Push fixes before asking for re-review, because new commits dismiss approvals.
- Resolve every conversation before merging.
