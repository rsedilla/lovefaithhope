# Decision records (ADRs)

Each record explains one hard-to-reverse choice: the options, what we picked, why, and what it costs. Read one in a few minutes, then approve or ask for changes.

## How to use
- New record: copy `0000-template.md` to `YYYY-MM-DD-####-<topic>.md`, using the next free number. Numbers are never reused.
- Add a row to the table below in the same PR.
- A decision is never edited away. A change gets a new record that says "Supersedes ####" or "Amends ####", and the old row's status says so.
- If the decision changes or settles a rule, `SKILL.md` is edited in the same PR.
- Legal and domain points are marked `NEEDS CLIENT APPROVAL`, `{{DOMAIN_APPROVAL_TAG}}` or `NEEDS COUNSEL REVIEW`; the record never decides them.

## Suggested first records for a new project
1. Technology stack.
2. Rule book (`SKILL.md`) and Architecture Guardian review on every PR.
3. Agent team (main chat + 6 agents) and who writes which files.
4. Sign-in, sessions and access control.
5. Hosting layout and region (where the data lives).
6. Email provider and other outside services.
7. Rule book approved (Version 1).
8. Guardian re-runs by the risk of the fix (the rule in `CLAUDE.md` "Mandatory review").

## Index
| # | Title | Status | Date | File |
|---|---|---|---|---|
| 0001 | <title> | **Proposed** / **Accepted** (<who>, YYYY-MM-DD) | YYYY-MM-DD | [YYYY-MM-DD-0001-<topic>.md](YYYY-MM-DD-0001-<topic>.md) |
