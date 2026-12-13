# Proposal: Claude Code hooks for mechanical guards

**Status:** Proposal only. Nothing here is installed. Each guard is switched on only if the owner says yes, by adding it to the new project's `.claude/settings.json`.

## Why hooks
Some mistakes are mechanical: the same wrong command, every time. A rule in `CLAUDE.md` asks the AI to avoid them; a **hook** stops them. Claude Code runs a hook script before a tool call (`PreToolUse`); if the script exits with code `2`, the call is refused and the script's message is shown to the AI so it can do it the right way. These guards come from problems an earlier project hit more than once.

## The guards

| # | Guard | Refuses | Why | Do instead |
|---|---|---|---|---|
| 1 | Line endings | `sed -i` on files inside the repository (Bash); `Set-Content`, `Add-Content` and `Out-File` on repository files (PowerShell) | On Windows checkouts these rewrite the file's line endings (CRLF → LF) or its encoding, so a one-line change shows as a whole-file diff and can break scripts | Use the Edit / Write tools |
| 2 | Owner's own database | Any command that mentions port `5432` together with `psql`, `pg_ctl`, `pg_dump`, `pg_restore`, `dbmate`, `createdb`, `dropdb` or a `postgres://` / `postgresql://` URL | `5432` is the default port, often used by a database that belongs to the owner and not to the project. The project's test database runs on a different port (for example `5433`) | Use the project's own port and connection settings |
| 3 | Private folder | `git add` of a `Private/` path, `git add -A` / `git add .` while a `Private/` folder has changes, `git commit` when anything under `Private/` is staged | Private material (pricing, client notes) must never reach a public repository, and a broad `git add` picks it up silently | Stage files by name; keep `Private/` in `.gitignore` too |
| 4 | Secrets | Write / Edit of `.env*` files (except `.env.example`), `*.pem`, `*.key`, `id_rsa*`; and content that matches common secret patterns (`-----BEGIN ... PRIVATE KEY-----`, `AKIA[0-9A-Z]{16}`, `ghp_` / `github_pat_` tokens, `sk-` style API keys, `password=` with a value) | `SKILL.md` §1: no secrets in the repository. A leaked secret has to be rotated even after the commit is removed | Put a placeholder in `.env.example`; the owner enters the real value on the server |

Guard 2 needs the project's test port filled in when the kit is used; guard 3 assumes the private folder is called `Private/` (change the name if the project uses another).

## Suggested setup (not installed)

`.claude/settings.json` in the new project:

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash|PowerShell", "hooks": [{ "type": "command", "command": "node .claude/hooks/guard-commands.mjs" }] },
      { "matcher": "Write|Edit",      "hooks": [{ "type": "command", "command": "node .claude/hooks/guard-writes.mjs" }] }
    ]
  }
}
```

Each script reads the tool call as JSON on standard input (`tool_name`, `tool_input.command` or `tool_input.file_path` / `content`), checks it, and either exits `0` (allow) or writes a one-line reason to standard error and exits `2` (refuse). Outline of `guard-commands.mjs`:

```js
// Outline only.
const input = JSON.parse(await new Response(process.stdin).text());
const cmd = input.tool_input?.command ?? "";
const refuse = (why) => { process.stderr.write(why + "\n"); process.exit(2); };

if (/\bsed\b[^|;&]*\s-i\b/.test(cmd)) refuse("Guard 1: no sed -i on repo files; use the Edit tool (keeps line endings).");
if (/\b(Set-Content|Add-Content|Out-File)\b/i.test(cmd)) refuse("Guard 1: no Set-Content/Add-Content/Out-File on repo files; use the Edit or Write tool.");
if (/5432/.test(cmd) && /(psql|pg_ctl|pg_dump|pg_restore|dbmate|createdb|dropdb|postgres(ql)?:\/\/)/i.test(cmd))
  refuse("Guard 2: port 5432 is not the project's database. Use the project's test port.");
if (/\bgit\s+(add|commit)\b/.test(cmd) && /(Private\/|\s-A\b|\sadd\s+\.(\s|$)|--all)/.test(cmd))
  refuse("Guard 3: stage files by name; never stage or commit Private/.");
process.exit(0);
```

`guard-commands.mjs` can check staged files for guard 3 by running `git diff --cached --name-only` before a commit. `guard-writes.mjs` applies guard 4 to `file_path` and `content`.

## Before switching any guard on
- Test each script against a few allowed and refused examples, so a false match doesn't block normal work.
- Guard 1 refuses `sed -i` and `Set-Content` everywhere; if a server runbook legitimately needs `sed -i` on the server, the owner runs it in their own terminal, not through Claude.
- Hooks are a backstop, not a replacement for review: the Architecture Guardian still checks every PR.
