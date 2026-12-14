# Website starter kit: an AI build team with a rule book

This folder is a ready-made setup for building a client's website with Claude Code. It gives you:

- **A team.** Your main Claude chat acts as the project lead (the "Chief AI"). It hands work to six helpers: a developer, a designer, a subject-matter advisor, and three reviewers.
- **A rule book.** One file (`SKILL.md`) holds every product rule. Everyone follows it, and a reviewer checks every change against it.
- **A paper trail.** Every important choice is written down as a short decision record, so nothing lives only in a chat.
- **A safety net.** No change reaches the client until a reviewer has checked it and you (or your approver) have said yes.

It is the same setup used on an earlier project, with every client detail taken out. Nothing in here is about any particular business.

## What's in the folder

| File | What it is |
|---|---|
| `CLAUDE.md.template` | How the team works: who leads, who writes which files, the review on every change, when a change counts as done, branches and pull requests. |
| `SKILL.md.template` | The rule book, empty: 16 section headings with one line each saying what goes there. |
| `.claude/agents/` | The seven role descriptions: `chief-ai`, `full-stack-developer`, `ui-ux-content-designer`, `architecture-guardian`, `qa-privacy-reviewer`, `user-persona-tester`, `domain-advisor`. |
| `decisions/0000-template.md` | The form for a decision record. |
| `decisions/README.md` | The list of decision records, with a suggested first eight. |
| `.github/pull_request_template.md` | The checklist every change fills in. |
| `HOOKS-PROPOSAL.md` | Suggested automatic guards (a proposal; nothing is switched on). |

## Starting a new client project, step by step

1. **Make the project folder and repository.** Create a new, empty folder and a GitHub repository for it. Keep it **private** until you are sure nothing in it is confidential.
2. **Copy the kit in.** Copy everything in this folder into the new project's top folder. Then rename two files:
   - `CLAUDE.md.template` → `CLAUDE.md`
   - `SKILL.md.template` → `SKILL.md`
3. **Write a one-page project brief** (for example `00 Project Brief.md`): who the client is, what they sell or offer, who their customers are, what the site must do in the first release, and what waits until later. Use only facts the client gave you.
4. **Fill in the blanks.** Every `{{SOMETHING}}` in the files is a blank to fill. Open the project in Claude Code and say:
   > "Read the project brief, then fill in every `{{...}}` placeholder in CLAUDE.md, SKILL.md and .claude/agents/. Ask me about anything the brief doesn't answer. Don't invent facts."

   The list of blanks is at the end of this page.
5. **Shape the subject-matter advisor.** `domain-advisor.md` is a blank for the client's field (for example dentistry, law, fitness). Tell Claude what the field is; it can rename the file (for example `dental-advisor.md`) and fill in the services, the local rules and who is allowed to use which professional title.
6. **Write the first decision records.** Ask the Chief AI to write the first records listed in `decisions/README.md` (stack, rule book and review, team, sign-in, hosting, email). Read each one and say yes or ask for changes.
7. **Approve the rule book.** As decisions are made, the Chief AI fills `SKILL.md` with numbered rules. When you're happy, approve it as Version 1 (that approval is itself a decision record). Questions nobody can answer yet go in section 16, "Stop Conditions", with the name of who decides.
8. **Protect the main branch.** In GitHub, turn on branch protection for `main`: changes only through pull requests, with at least one approval. Add a `.github/CODEOWNERS` file naming the approver. Ask Claude to help if you haven't done this before.
9. **(Optional) Turn on the guards.** Read `HOOKS-PROPOSAL.md` and decide which guards you want. They are not installed until you say so.
10. **Start building.** Tell the Chief AI what the first feature is. It will plan it, hand the work out, run the reviewer, and come back to you for decisions and approvals.

## How a change flows (what you'll see)

1. The Chief AI writes a short task brief and hands it to the right helper.
2. The helper does the work on its own branch.
3. The **Architecture Guardian** checks the change against the rule book and lists problems, worst first.
4. Problems get fixed. Fixes are checked again (unless they are tiny typo-style fixes in documents; `CLAUDE.md` says exactly which).
5. A pull request opens with the checklist filled in. You or your approver read it and approve.
6. Before going live, the **QA & Privacy Reviewer** tests the preview site and the **User Persona Tester** tries it as made-up customers. Any serious problem stops the release.
7. The client approves, and the site goes live.

## Rules worth knowing even if you never read the rest

- **The rule book wins.** If a helper's instructions disagree with `SKILL.md`, `SKILL.md` is right.
- **A decision that lives only in chat doesn't exist.** It goes in a decision record *and* in `SKILL.md`.
- **Nobody invents facts.** Prices, qualifications, reviews and professional claims come from the client, or they stay marked "needs approval".
- **Made-up data only** in tests, previews and mockups. Never a real customer.
- **One writer per set of files.** Two helpers never edit the same files at the same time.
- **You enter every password, key and token yourself.** The AI never does.

## Extra tools (optional)

The agent files mention some Claude Code plugins and tools in comments (for example a browser-testing tool, a design-review skill, a migration-review skill). They help but aren't required. Install the ones you want and uncomment the matching lines; delete the rest.

## Blanks to fill in

| Placeholder | What to put there | Example |
|---|---|---|
| `{{PROJECT_NAME}}` | The project's name | "Acme Bakery website" |
| `{{CLIENT_NAME}}` | The client's business name | "Acme Bakery" |
| `{{CLIENT_DECIDER_ROLE}}` | Who on the client side gives final approval | "the bakery owner" |
| `{{APPROVER_NAME}}`, `{{APPROVER_GITHUB_HANDLE}}` | Who approves every pull request | your own GitHub handle |
| `{{DOMAIN}}` | The client's field | "food safety" |
| `{{DOMAIN_EXPERT_ROLE}}` | The licensed or expert person in that field | "the head baker" |
| `{{DOMAIN_APPROVAL_TAG}}` | The tag for wording that needs that expert's yes | `NEEDS EXPERT APPROVAL` |
| `{{DOMAIN_FOLDER}}`, `{{DOMAIN_RULES_PATH}}` | Where the advisor keeps its files | `domain/`, `domain/business-rules.md` |
| `{{DOMAIN_CONTENT_CHECK_SKILL}}` | A checklist skill for the field's wording (make one per project) | `domain-content-check` |
| `{{JURISDICTION}}`, `{{LOCAL_REGULATIONS_AND_BODIES}}`, `{{TITLE_PROTECTION_LAW}}` | Where the client works, and the laws and bodies of that field | |
| `{{PRIVACY_LAW}}`, `{{SENSITIVE_DATA_STATEMENT}}`, `{{SECRET_OR_SENSITIVE_FIELDS}}` | The privacy law that applies and what counts as sensitive | |
| `{{SERVICES_LIST}}`, `{{AUDIENCE_DESCRIPTION}}`, `{{SITE_LANGUAGES}}`, `{{CURRENCY}}` | From the project brief | |
| `{{PRIMARY_ACTION}}`, `{{PRIMARY_GOAL_TASK}}` | The one main thing a visitor should do | "Order a cake" |
| `{{PERSONA_1}}` … | Made-up customer types for testing | |
| `{{PROJECT_BRIEF_PATH}}`, `{{PRD_PATH}}`, `{{AGENT_TEAM_DOC_PATH}}`, `{{DATA_MODEL_PATH}}`, `{{DEPLOY_SKILL_PATH}}` | Where those documents live | `00 Project Brief.md` |
| `{{API_FRAMEWORK}}`, `{{WEB_FRAMEWORK}}`, `{{API_BASE_PATH}}` | The chosen stack (after the stack decision record) | `/api/v1` |
| `{{PHONE_VIEWPORT}}`, `{{DESKTOP_VIEWPORT}}` | Screen sizes used in testing | `390×844`, `1366×900` |
| `{{TEST_DB_PORT}}` | The port of the project's own test database (only if you install the hooks in `HOOKS-PROPOSAL.md`) | `5433` |
| `{{SKILL_VERSION}}`, `{{SKILL_APPROVAL_DATE}}`, `{{ADR_RULE_BOOK_APPROVED}}` | Filled in when you approve the rule book | |

When every blank is filled, ask Claude: "Search the repository for `{{` and show me anything left." The answer should be nothing.
