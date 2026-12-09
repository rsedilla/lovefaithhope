# Design brief: bring the "EMC" reference look into Love Faith Hope

Status: options drawn, waiting for the owner and the clinic to pick (2026-12-09). Design only; nothing is built.

## Context
The clinic owner prefers the look of a reference site the project owner showed us (called "EMC" here: a dark, purple-to-pink home-visit physiotherapy site). The owner approved four of its patterns and asked us to follow its overall look "as much as possible", within `SKILL.md`.

## Who we design for
- Parents on budget-to-mid Android phones on mobile data, often anxious and in a hurry (public site, request form, portal).
- The clinic owner, the only staff user in Launch 2 (`SKILL.md` §4.23), on a laptop most of the day and on her phone between sessions (staff dashboard).

## Goals
- Give the owner and clinic 3 clear options with screenshots, side by side with our current screens and the EMC layout.
- Keep every rule: WCAG 2.2 AA (§13.1), the brand's safe pairs (§13.2, §13.3), 44 px targets (§13.4), neutral status colours (§13.5 to §13.7), original look (§13.13), no fees (§14.5), no health questions on the request form (§14.12, §14.15), paste on sign-in (§3.3).

## Screens in scope (each option)
Home hero, request form step 1 with the progress panel, sign-in, parent portal home, staff "Today", staff payment proofs, staff clients. Plus 4 side-by-side compare boards (one per approved pattern).

## Out of scope
- Building anything in `apps/`.
- Loading, empty and error states for the new layouts: the chosen screens in `design/staff-dashboard/`, `design/payment-proof/` and `design/launch-1/` already define them; the spec for the picked option carries them over (§13.10).
- Steps 2 and 3 of the request form (fields unchanged from `design/launch-1/`).

## Assumptions (I could not ask midway, so options replace questions)
1. "Follow EMC as much as possible" means its **layouts and feel** (pill buttons, heavy headings, big rounded cards, small spaced labels, coloured sidebar), not its exact colours: §13.13 forbids copying a reference's colours, so option A uses a dark look built from **our** logo colours. Copying EMC's purple and pink would need the owner and clinic to change §13.13 by a decision record.
2. The booking pattern applies to our **Launch 1 request form** (the only public booking form designed so far). Its steps are "Who it's for, Your details, Review and send". EMC's "Schedule" step belongs to the Launch 2 portal booking, which is not designed yet.
3. Play Group and Dyad are not offered (§5.30), so the service list has 3 services plus "Not sure yet". The current `design/launch-1` form still lists them; that is out of date, not a choice.
4. The staff home keeps every queue of the chosen Home A ("Needs you") reachable in one tap; the tiles replace that list.
5. Money tiles are replaced by counts: the site stores no payment amounts (§5.24) and fees are not public (§14.5).
6. Synthetic cast only: Parent A / Child A1 and so on, Therapist 1 as the clinic owner (§1.3).
7. The clinic's real name, address and phone appear as on the current public mockups (business facts, not a person's data).
