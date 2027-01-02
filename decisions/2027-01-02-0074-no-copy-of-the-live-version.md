# ADR 0074: No private copy; test the live version on a PC and right after opening

- **Status:** Accepted (2027-01-02): the project owner for Decision 1, for testing on a PC, and for Decisions 3 and 4 on opening day; the Chief AI for the split between PC and staging in Decision 2 and for later releases in Decisions 3 and 4, which the project owner may overrule.
- **Settles:** `SKILL.md` §16.73 (a follow-up of ADR 0029).
- **Changes:** `SKILL.md` §2.16, §16.73; `go-live-checklist.md`; `infra/README.md` section 4; the QA agent; the `lfh-deploy` runbook.
- **Date:** 2027-01-02
- **Deciders:** Project owner. Chief AI (the parts named in Status).

## Context
- The web image holds two builds (ADR 0029). Staging serves the staging build, which has more in it than families will get. QA's GO is given on the production build (§2.16), but nobody can open that build on the server before the public does.
- A password-protected copy on the server was built first (pull request #81, called ADR 0073 there). The project owner then decided not to have it. That pull request was closed without merging, so nothing of it is on `main` or the server. The number 0073 is not used again.

## Options considered
- **A. A password-protected copy on the server:** people see the production build on the real server first. It needs two more containers and one more address. Built, then refused by the project owner.
- **B. Test on a PC, then check right after opening (chosen).** Nothing to build or keep running. A fault that shows only on the live site can be seen by visitors for a short time.

## Decision
1. **There is no private copy of the live version.** No `preview` address and no DNS record for it.
2. **QA gives its GO on the production build run on a PC,** with the API, accounts as they are on production, and made-up data, at the exact commit to release. What a PC can't show is tested on staging at the same commit, which runs the same images on the real server: HTTPS, the security headers, and the request emails once staging can send.
3. **The live site is checked right after every release,** in quiet hours. On opening day the project owner and the Chief AI do it together, with the list in `go-live-checklist.md` part G. For a later release it is the smoke checks that `SKILL.md` §2.15 already asks for.
4. **If a check fails, the live site goes back first and is repaired after.** On opening day, back to the "coming soon" page (`infra/README.md` section 3 step 5). For a later release, back to the version before (`infra/README.md` section 5).

## Consequences
- Good: nothing more to build, run or protect.
- Bad / accepted risk: a fault that only the production build on the real server has is found after visitors can see it. CI lowers this risk: it builds and tests both builds and checks the images on every commit (§15.17).
- Bad: a phone that opened the site before we went back to the "coming soon" page will probably keep showing its saved pages until the real site is back or its site data is cleared (§9; read in the code, not tried). A request sent from such a page does not arrive: the form says "We can't tell if your request was sent". So the way back is checked in a private window, or on a device that never opened the site.
- The way back to the "coming soon" page is written but not tried yet.

## Cost
₱0.

## Follow-ups / open questions
- None for the project owner. §16.80 (who updates the edge `Caddyfile` once the site is open) stays open and still holds back the opening. Decided 2027-01-02: ADR 0075.

## Sources
- Project owner, 2027-01-02. ADR 0029, ADR 0039. `SKILL.md` §2.7, §2.13, §2.16, §15.17.

## Change history
| Date | Change | By |
|---|---|---|
| 2027-01-02 | First version | Chief AI |
| 2027-01-02 | Follow-up: §16.80 decided by ADR 0075 | Chief AI |
