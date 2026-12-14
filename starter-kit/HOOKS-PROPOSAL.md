# Proposal: Claude Code hooks for mechanical guards

**Status:** Proposal only. Nothing here is installed. Each guard is switched on only if the owner says yes, by adding it to the new project's `.claude/settings.json`.

## Why hooks
Some mistakes are mechanical: the same wrong command, every time. A rule in `CLAUDE.md` asks the AI to avoid them; a **hook** stops them. Claude Code runs a hook script before a tool call (`PreToolUse`); if the script exits with code `2`, the call is refused and the script's message is shown to the AI so it can do it the right way. Any other non-zero exit code is treated as a hook error and the call **goes ahead**, so a broken or missing script switches its guard off without telling anyone. These guards come from problems an earlier project hit more than once.

Guards are a backstop, not a wall. Each one catches the common way of making the mistake, not every way. The Architecture Guardian still reviews every PR.

## The guards

| # | Guard | Refuses | Why | Do instead |
|---|---|---|---|---|
| 1 | Line endings | `sed -i` (Bash), and `Set-Content`, `Add-Content` or `Out-File` (PowerShell), when the command names a file inside the repository | On Windows checkouts these rewrite the file's line endings (CRLF → LF) or its encoding, so a one-line change shows as a whole-file diff and can break scripts | Use the Edit / Write tools |
| 2 | Owner's own database (best effort) | A `psql`, `pg_ctl`, `pg_dump`, `pg_restore`, `dbmate`, `createdb` or `dropdb` command, or a `postgres://` / `postgresql://` URL, that targets `localhost`, `127.0.0.1` or `::1` on port `5432`: either typed as the port, or with no port given (5432 is the default). A `PGPORT=` or `DATABASE_URL=` set on the same line is checked the same way: allowed when it names another port or a non-local host, refused when it points at local port 5432. Always allowed: a command run inside a container (`docker exec …`, `docker compose exec …`) | `5432` is the default port, often used by a database that belongs to the owner and not to the project. The project's test database runs on its own port (`{{TEST_DB_PORT}}`, for example `5433`) | Use the project's own port and connection settings |
| 3 | Private folder | `git add` naming a `Private/` path; and `git add -A`, `git add .`, `git add --all` or `git commit -a` while `git status --porcelain` lists anything under `Private/`; and `git commit` while `git diff --cached --name-only` lists anything under `Private/` | Private material (pricing, client notes) must never reach a public repository, and a broad `git add` picks it up silently | Stage files by name; keep `Private/` in `.gitignore` too |
| 4 | Secrets | Writing or editing `.env` / `.env.*` files (except `.env.example`), `*.pem`, `*.key`, `id_rsa*`; and new text that contains a real-looking secret: a `-----BEGIN ... PRIVATE KEY-----` block, an AWS key (`\bAKIA[0-9A-Z]{16}\b`), a GitHub token (`\bghp_[A-Za-z0-9]{36}\b`, `\bgithub_pat_[A-Za-z0-9_]{22,}\b`), an API key (`\bsk-[A-Za-z0-9_-]{20,}\b`) | `SKILL.md` §1: no secrets in the repository. A leaked secret has to be rotated even after the commit is removed | Put a placeholder in `.env.example`; the owner enters the real value on the server |

Notes:
- Guard 2 cannot see a port set earlier in the session (an exported `PGPORT`, a `DATABASE_URL` in the environment), a service file or a connection string built inside a script. So a bare `psql` or `dbmate` with no port and no host on the line is refused even when the environment points at the project's database; the fix is to put the port (or `PGPORT=` / `DATABASE_URL=`) on the command line. It does not refuse non-local hosts, so a URL such as `postgres://…@postgres:5432` inside a Docker Compose network is allowed. Fill in `{{TEST_DB_PORT}}` when the kit is used.
- Guard 3 assumes the private folder is called `Private/`; change the name if the project uses another.
- Guard 4 has no generic `password=` pattern on purpose: it would refuse placeholder lines in `.env.example` and the made-up test passwords that tests need. Only `.env.example` skips the content check; test folders do not, because pasted real tokens often end up in tests.

## Suggested setup (not installed)

`.claude/settings.json` in the new project:

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash|PowerShell", "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/guard-commands.mjs\"" }] },
      { "matcher": "Write|Edit|MultiEdit|NotebookEdit", "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/guard-writes.mjs\"" }] }
    ]
  }
}
```

The `$CLAUDE_PROJECT_DIR` path keeps the guards working when a session's working folder is not the project's top folder; a relative path would make `node` fail, and a failed hook lets the call through.

Each script reads the tool call as JSON on standard input, checks it, and either exits `0` (allow) or writes a one-line reason to standard error and exits `2` (refuse). What each tool sends:

| Tool | Fields to check |
|---|---|
| Bash, PowerShell | `tool_input.command` |
| Write | `tool_input.file_path`, `tool_input.content` |
| Edit | `tool_input.file_path`, `tool_input.new_string` |
| MultiEdit | `tool_input.file_path`, every `tool_input.edits[].new_string` |
| NotebookEdit | `tool_input.notebook_path`, `tool_input.new_source` |

Outline of `guard-writes.mjs` (guard 4):

```js
// Outline only.
const input = JSON.parse(await new Response(process.stdin).text());
const t = input.tool_input ?? {};
const path = (t.file_path ?? t.notebook_path ?? "").replace(/\\/g, "/");
const text = [t.content, t.new_string, t.new_source, ...(t.edits ?? []).map(e => e.new_string)]
  .filter(Boolean).join("\n");
const refuse = (why) => { process.stderr.write(why + "\n"); process.exit(2); };

const name = path.split("/").pop();
if (/^\.env(\..+)?$/.test(name) && name !== ".env.example") refuse("Guard 4: no .env files in the repo; use .env.example with placeholders.");
if (/\.(pem|key)$/.test(name) || /^id_rsa/.test(name)) refuse("Guard 4: no key files in the repo.");

const skipContent = name === ".env.example";
const secret = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bghp_[A-Za-z0-9]{36}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{22,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
];
if (!skipContent && secret.some(r => r.test(text))) refuse("Guard 4: this looks like a real secret. Use a placeholder; the owner sets the value on the server.");
process.exit(0);
```

`guard-commands.mjs` (guards 1–3) works the same way on `tool_input.command`:
- Guard 1: refuse when the command has `sed` with `-i`, or `Set-Content` / `Add-Content` / `Out-File`, **and** a path argument that resolves inside `$CLAUDE_PROJECT_DIR`. Commands on files outside the repository are allowed.
- Guard 2: for a Postgres tool or URL, refuse when the host is missing or local **and** the port is missing or exactly `5432` (match it as a whole number: `(?<![0-9])5432(?![0-9])`, so `54321` and `15432` pass). A `PGPORT=` value on the line counts as the port, and a `DATABASE_URL=` value as the URL, so `PGPORT=5432 psql` and `DATABASE_URL=postgres://…@localhost:5432/… dbmate up` are refused while `PGPORT=5433 psql` passes. Allow any command run through `docker exec` / `docker compose exec`.
- Guard 3: for `git add -A` / `.` / `--all` and `git commit -a`, run `git status --porcelain` and refuse only if it lists a `Private/` path; for `git commit`, run `git diff --cached --name-only` and refuse only if it lists one.

## Before switching any guard on
- Test each script against a few allowed and refused examples (including the false-match cases in the notes above), so it doesn't block normal work.
- Test that a refused call really is refused (exit code `2`), and that a script error is visible: a guard that crashes allows everything.
- If a server runbook legitimately needs `sed -i` on the server, the owner runs it in their own terminal, not through Claude.
