# ADR 0040: The designer uses the ui-ux-pro-max skill, as a pinned copy in the repository, below the project's own rules

- **Status:** Accepted (2026-12-11): the project owner for adding the skill and for a pinned copy in the repository; the Chief AI for how the designer uses it (Decision 3), which the project owner may overrule.
- **Changes:** `.claude/agents/ui-ux-content-designer.md` (skills and a short "How you use it" section), `01 Agent Team.md` (the designer's skills). No `SKILL.md` rule changes: the skill is a tool, and the ADR that §1.10 and §15.3 ask for is this one. The order of precedence does not list skills. The skill is loaded as the designer's instructions, so it sits under the designer's agent file (tier 4), and `SKILL.md` "Order of precedence" ("If an agent instruction conflicts with this file, this file wins") puts it below `SKILL.md`. `skill:ui-ux-pro-max` is never cited as a rule source in `SKILL.md` (its abbreviation `skill:name` is for the project's own skills).
- **Date:** 2026-12-11
- **Deciders:** Project owner (Decisions 1 and 2). Chief AI (Decision 3).

## Context
- The project owner asked that `ui-ux-pro-max` (github.com/nextlevelbuilder/ui-ux-pro-max-skill, MIT) be the UI/UX designer's skill, on top of the skills it already has.
- The skill gives rules by priority (accessibility, touch, performance, layout, type and colour, forms, navigation) and searchable data: styles, palettes, font pairings, 141 UX guidelines, and notes per stack (Next.js, React, Tailwind among them).
- It also has a search script (Python) and a mode that writes a `design-system/<project>/MASTER.md` file it calls the "Global Source of Truth". This project already has a source of truth (`SKILL.md`) and a brand file (`design/brand/brand.md`).
- The designer agent has no shell tool, so it cannot run the script. It can read the rules and search the data files with its own tools.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. A pinned copy of the one skill folder in `.claude/skills/` (chosen)** | Every session and agent gets the same version. It changes only through a pull request with a Guardian review. Only the skill asked for is added. | About 3.5 MB of files in the repository. Updates are copied in by hand. |
| B. Install the publisher's Claude Code plugin on the project owner's PC | No files in the repository. | Brings in the publisher's whole bundle of 7 design skills, not just this one. Not visible to reviews or other machines. Changes whenever the publisher changes it. |

## Decision
1. **The designer gets `ui-ux-pro-max`** in addition to its current skills (agile-3-design-brief, frontend-design, ui-design-review review and compare, slp-content-check).
2. **A pinned copy lives in `.claude/skills/ui-ux-pro-max/`**, at commit `95b29e8302d486bb41278b3e0d3602637d7e059a` (version 2.15.0), unchanged, with its MIT `LICENSE` and a `SOURCE.md` saying where it came from, what was checked and how to update it. The publisher's own tests were left out.
3. **How the designer uses it:**
   - It is a reference and checklist. `SKILL.md`, `design/brand/brand.md` and the agent file win where they disagree. In particular, the brand colours and fonts are never replaced by the skill's palettes or font pairings, and its "pick a style" advice does not override the brand.
   - Where the skill disagrees with `SKILL.md` beyond the brand, `SKILL.md` wins. Known cases: red error and danger colours (§13.5–13.7), saving form drafts on the device (§9.9), 24 px targets (§13.4), and naming an icon library (§15.3).
   - The designer reads the skill's `SKILL.md` and `references/quick-reference.md`, and searches `data/` with its own tools (the `html-tailwind` stack and the UX guidelines). It does not use `stacks/nextjs.csv`, whose server-side patterns do not fit the static site (§2.3–2.4). For web screens the skill's pre-delivery pass is `quick-reference.md` §1–§3; `references/pro-rules.md` is for native apps. It has no shell tool, and none is added for this.
   - No `design-system/` folder and no `MASTER.md` is made. Design files stay in `design/` and `content/`.
   - Nothing about the clinic, its families or the project goes into a search query or a saved output (the skill asks the same).
   - The skill's pre-delivery pass is used together with the project's own checks (`SKILL.md` §13, the WCAG notes in the PR template), not instead of them.
4. **Updates** are copied in by a pull request that changes the pinned commit, with the same checks and a Guardian review.

## Checked (2026-12-11, Chief AI)
- License: MIT (repository `LICENSE`, copied into the skill folder).
- Scripts: Python standard library only. They read the skill's own data and make no network or shell calls. The optional preview page links Google Fonts. This project does not use it.
- Instruction files and data scanned for hidden instructions to an AI: none found. Matches were code examples (`<script>` tags in stack notes).

## Consequences
- **Good:** the designer has a wider, structured checklist for accessibility, touch targets, forms and responsive layout, which matches `SKILL.md` §13.
- **Bad:** the skill's general advice may disagree with the project's rules or the brand. Decision 3 settles that the project's rules win, and reviewers check it.
- **Bad:** about 3.5 MB of third-party files in a public repository, kept by hand.

## Cost
₱0.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI, on the project owner's decision |
| 2026-12-11 | Guardian run 1: where it sits in the precedence; known conflicts with `SKILL.md`; no `nextjs` stack file; the web pre-delivery pass | Chief AI |
