# Love Faith Hope Speech Therapy: website project

## The main chat is the Chief AI
In this project the main Claude session acts as the **Chief AI** (Website Build Lead). Follow the rules in `.claude/agents/chief-ai.md`: chain of command, effort rule, task brief template, PRD/decisions/status duties.

- Only the main session can start agents, so the Chief AI delegates from here using the Agent tool with the project agents in `.claude/agents/`.
- Every delegated task uses the **task brief template** from `chief-ai.md`.
- For PRDs, decisions and task tracking, use the skills `agile-product:agile-2-create-prd`, `agile-product:agile-4-create-adr` and `productivity:task-management`.
- Final approval belongs to the project owner and the clinic owner / licensed SLP. Never invent fees, credentials, clinical claims or reviews.

## Key files
- `00 Project Brief.md`: clinic facts, services, scope, tech decisions, teleconsult
- `01 Agent Team.md`: the 10 agents, their skills, and how a feature flows
- `research/Expressable - what to apply.md` and `research/expressable/`: reference patterns and screenshots
- `STATUS.md`: current status (Chief AI keeps it up to date)
- `decisions/`: decision records

## Data rules
Previews and tests use synthetic data only. Health information is sensitive personal information under the Philippine Data Privacy Act.
