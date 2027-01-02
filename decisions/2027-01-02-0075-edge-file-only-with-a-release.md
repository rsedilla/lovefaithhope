# ADR 0075: Once the real site is open, the edge Caddyfile changes only with a planned release

- **Status:** Accepted (2027-01-02): the project owner for Decision 1; the Chief AI for how it is carried out (Decisions 2 to 6), which the project owner may overrule.
- **Settles:** `SKILL.md` §16.80 (the open point of ADR 0049 Decision 7).
- **Amends:** ADR 0049 Decisions 1 and 7, for the edge `Caddyfile` only, and only while production serves the real site.
- **Changes:** `SKILL.md` §2.15, §2.24, §16.80; `infra/deploy/`; `infra/README.md` sections 3, 5 and 6; `go-live-checklist.md`; the `lfh-deploy` runbook; the pull request template.
- **Date:** 2027-01-02
- **Deciders:** Project owner (Decision 1). Chief AI (Decisions 2 to 6).

## Context
- One front server (the edge Caddy) serves both staging and the live address, from one settings file, the edge `Caddyfile`.
- Since ADR 0049 the staging update installs that file itself after every merge to `main` that changes it. Until now the live address shows only the "coming soon" page, so a wrong change could hurt little.
- Once families use the real site, the same merge would change the live site's front server within minutes, with no release, no QA GO and nobody watching. The update's checks catch a file that does not load or a site that stops answering. They do not catch, for example, a missing security header or a wrong cache rule.

## Options considered
- **A. Only with a planned release (chosen).** The live site's settings change only when people plan it and watch. One more hand step, only in releases that change this file.
- **B. Keep installing it from `main`.** No hand step, but every merge can change the live site. Against the rule that production never deploys itself (§2.24).
- **C. A second front server for staging.** Staging could then try a change first. Two servers can't both answer on ports 80 and 443 of one machine without one more layer in front. Not proposed: more to run for a file that changed a few times in a month of building.

## Decision
1. **Once production serves the real site, the edge `Caddyfile` is changed only by a planned production release,** never by the staging update (project owner, 2027-01-02). Until the site opens, it keeps installing itself (ADR 0049).
2. **The update reads the switch itself.** It installs the file only when the edge `.env` clearly says the "coming soon" page: `PROD_SITE=holding`, or no `PROD_SITE` line, which means the same. Any other value, or a file it can't read for certain, means it leaves the file alone. It looks again just before it would write. One case is left: a run that already installed the file while the "coming soon" page was on, and then fails after the site was opened, still puts the old file back, because that is the file the edge ran before. Pausing the update before the switch (`infra/README.md` section 3 step 4) prevents it.
3. **Staging is never held back by this.** Its own compose files and images keep updating. When the edge file on the server differs from the one on `main`, the update writes one log line for that version and goes on.
4. **A planned change of this file is a production release** and follows its rules (§2.15, §2.16): from the release commit, `sha256` compared, checked with the edge's own image and settings, old copy kept, in quiet hours, live site checked right after, and the old file put back first if a check fails. The old copies stay on the server, and the way back never writes from a missing or empty copy. By default it goes in after the new version is healthy, so a fault has one clear cause. When the new version needs the new file to work, the Chief AI says so in the release and it goes in before the pull.
5. **After a return to the "coming soon" page,** the file follows `main` again from the next merge. Before the site opens again, the file on the server is compared with the release commit, as on the first opening.
6. **The changed update script is installed by hand once** (ADR 0020 Decision 3), and the server's copy is checked before the site opens.

## Consequences
- Good: a merge meant for staging can't change the live site.
- Bad: a change to this file can't be tried on staging first, because both sites share it. CI loads it with both settings of the switch on every commit, and the live site is checked right after.
- Bad: a staging change that needs this file waits for a planned release.
- Bad: if the switch line is mistyped, the file stops updating. That is the safe side, and the update's log says so.
- **Before it works:** the project owner installs the script. Until then the server runs the old one, which installs the file whatever the switch says. So the opening waits for it (`infra/README.md` section 3).

## Cost
₱0.

## Follow-ups / open questions
- None.

## Sources
- Project owner, 2027-01-02. ADR 0020, ADR 0039, ADR 0049, ADR 0074. `infra/deploy/lfh-staging-deploy.sh`, `infra/caddy/Caddyfile`.

## Change history
| Date | Change | By |
|---|---|---|
| 2027-01-02 | First version | Chief AI, on the project owner's decision |
| 2027-01-02 | Guardian run 1: the one case where a failed run still puts the old file back (Decision 2); the old copies are kept, and never written back when missing or empty (Decision 4) | Chief AI |
| 2027-01-02 | Guardian run 2: when the file goes in first (Decision 4) | Chief AI |
