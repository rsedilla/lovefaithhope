# ADR 0069: Before the site can be reached over IPv6, the address limits count a whole connection

- **Status:** Accepted (2026-12-31): the project owner for Decision 1 (option A) and the server check; the Chief AI for Decisions 2 and 3, which the project owner may overrule.
- **Changes:** `SKILL.md` §3.18; the PRD ("Done when: Launch 2"); `infra/README.md` (sections 1 and 5). No code change.
- **Date:** 2026-12-31
- **Deciders:** Project owner. Chief AI (Decisions 2 and 3).

## Context
- Two limits count tries per internet address: 20 sign-in tries in 15 minutes (§3.18) and 5 request forms an hour (§8.18). Both count one whole address (`apps/api/src/assessment-requests/rate-limiter.ts`).
- With IPv4, one connection normally has one address. With IPv6, one connection usually has a very large number of them, so one person could take a new address for each try and never reach the limit.
- Checked on 2026-12-31 with a public DNS lookup: `lfhspeechtherapy.com`, `www` and `staging` have an IPv4 address and no IPv6 address (no `AAAA` record). Normal visitors can't arrive over IPv6.
- **Not checked:** whether the server itself has a public IPv6 address that someone could use directly.
- The limit per account (5 failures, then a 15-minute pause) does not depend on the address.

## Options considered
- **A. Write down the rule, leave the code (chosen):** no work for a case that can't reach normal visitors today. It relies on the rule being read when IPv6 is turned on.
- **B. Build it now:** a small change with tests. It protects against forgetting, but changes nothing for visitors today.

## Decision
1. **The code stays as it is while the site can't be reached over IPv6.** Before it can be, both limits must count one connection as one visitor. The server is checked for an IPv6 address before Launch 2.
2. **One connection means the first 64 bits of the IPv6 address** (a "/64"). IPv4 addresses are counted whole, as now.
3. **"Can be reached over IPv6" covers every way in:** an `AAAA` record, a service in front of the site such as Cloudflare (§16.5), or the server's own IPv6 address answering on the website's ports. If the check finds that last one, that way in is closed, or the change of Decision 1 is built, before Launch 2.

## Consequences
- **Good:** no code to look after for a case that does not exist yet.
- **Bad:** until the server check is done, we don't know if someone could reach the server over IPv6 directly. A person whose provider gives them more than one /64 would still get more than one count, also after the change.

## Cost
₱0.

## Follow-ups
- Project owner with the Chief AI, before Launch 2: the server check (`infra/README.md` section 5, "IPv6 check").
- Full-Stack Developer, only if IPv6 is to be turned on or the check finds a way in: the change, with tests for both limits.

## Sources
- Project owner in chat, 2026-12-31 ("Write down the rule": the rule and a server check are recorded, the code stays as it is).
- `SKILL.md` §3.18, §8.18, §16.5; ADR 0002 Rate limiting; ADR 0015 Decision 2.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-31 | First version | Project owner / Chief AI |
