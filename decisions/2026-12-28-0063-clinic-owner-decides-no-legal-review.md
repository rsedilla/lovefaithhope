# ADR 0063: No lawyer; the clinic owner decides every legal and privacy question

- **Status:** Accepted (2026-12-28): the project owner for Decisions 1 and 2; the Chief AI for Decisions 3 to 6 (how it is carried out), which the project owner may overrule. The clinic owner has not been asked yet whether she agrees to decide these herself (`clinic-questions.md` item 109).
- **Amends:** every earlier decision that waits for counsel, wherever it says "counsel", "lawyer" or `NEEDS COUNSEL REVIEW` (among them ADR 0004, 0059, 0061 and 0062). Those records keep their wording as history and are read with this one.
- **Changes:** `SKILL.md` §1.9, §10.9, §10.11 and §16; the PRD; `02 Roadmap.md`; `RELEASE.md` section 5; `infra/README.md` sections 3 and Notes; `clinic-questions.md`; `STATUS.md`; the PR template; the agent files and the `lfh-deploy` runbook.
- **Date:** 2026-12-28
- **Deciders:** Project owner. Chief AI (Decisions 3 to 6).

## Context
- The rules sent legal and privacy questions to counsel: the privacy notice, consent, custody, how long data is kept, agreements with the companies we use. About 20 of the clinic's questions waited for a lawyer, and so did parts of Launch 1.
- The project owner said "we dont need a lawyer". The Chief AI recommended going without one in general, with one short paid review before Launch 2 for the privacy notice, consent for children's health data, custody disputes and how long records are kept. The project owner chose no legal review at all.

## Options considered
- **Counsel for every legal point (until now):** the safest, but nobody was engaged and the questions kept waiting.
- **No lawyer, with one short review before Launch 2 (the Chief AI's recommendation):** not chosen by the project owner.
- **No lawyer at all; the clinic owner decides (chosen).**

## Decision
1. **No lawyer is asked, and no legal review is needed** before Launch 1, before Launch 2 or before any feature is used.
2. **The clinic owner decides everything that was waiting for counsel.**
3. **The questions stay open until she answers.** This decision changes who answers, not the answers. Every default, gate and "not used on the live site until decided" stays, with the clinic owner as the one who settles it.
4. **The law still applies.** The privacy checklist (§16.38: a named Data Protection Officer, the NPC registration check, the Privacy Impact Assessment, the 72-hour breach plan, the privacy notice) stays a gate for Launch 2, and Launch 1 still needs its privacy notice.
5. **For each question the Chief AI brings a recommendation** with its official sources (the National Privacy Commission's pages first) and says plainly what it could not find. It is not legal advice, and an agent still never decides (§1.9).
6. **The tag `NEEDS COUNSEL REVIEW` is no longer used.** Where an older file or a screen still shows it, read it as `NEEDS CLINIC APPROVAL`: still not approved. The labels on the staging pages change with the next change to those screens.

## Consequences
- Good: every open question now has somebody who can answer it, and Launch 1 no longer waits for a legal review.
- Bad / accepted risk: the site will hold children's health information, and nobody qualified in law checks the notice, the consent, the retention periods or the custody rules. The clinic, as the personal information controller, answers for mistakes.
- The project owner can ask for a review at any later time; nothing here makes that harder.

## Cost
₱0.

## Follow-ups / open questions
- **Clinic owner:** does she agree to decide these herself, without a lawyer (`clinic-questions.md` item 109)?
- **Chief AI:** a recommendation for each question, those that hold back Launch 1 first (items 103 and 104, the privacy notice).
- **Full-Stack Developer, with the next change to those screens:** the `NEEDS COUNSEL REVIEW` label (`apps/web/src/components/Flag.tsx`) and its tests, and the line "The words come from the clinic and its lawyer" (`apps/web/src/components/staff/FamilyPrivacy.tsx`).
- **Speech Therapist Advisor, before the clinic gets it again:** `clinical/testimonial-consent-form-draft.md` still speaks of the clinic's lawyer.

## Sources
- The project owner's answers on 2026-12-28. `SKILL.md` §1.9, §16.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-28 | First version | Chief AI, on the project owner's decision |
