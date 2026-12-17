# Phase 09 — amp for Codex, switchable with Claude Code: Spec

## 1. Goal

Phase 09 (`framework/09-codex-support`) makes amp run on OpenAI Codex as well as Claude Code, and
makes the two interchangeable on one repository. A run started in one tool can be continued in the
other from the ledger and git. A project started with none or one of the tools gets every
instruction and configuration file the other needs, kept equal by amp. Release 2.2.0.

The request: "prepare amp for Codex usage as well. Implement every feature for Codex which is
enabled by Codex. … switch between Claude Code and Codex back and forth and they can pick up the
work where the other left. If a project is already started with none or one of the tools then every
.md and configuration file should be created for the other tool."

This reverses spec 07's removal of Codex (1.6.0 = `655239f` is the last release that had it). The
reasons 07 removed it (two implementations to keep equal, a 400-line bash hook port) are answered in
§3: one TypeScript implementation serves both tools, and the render pipeline is restored with a
drift check.

## 2. Decisions

| # | Decision | Source |
|---|---|---|
| D1 | `CLAUDE.md` and `AGENTS.md` are both full files, mirrored in full by amp | user |
| D2 | `src/` + `scripts/render` return and render `skills/`, `agents/` (Claude) and `codex/skills/`, `codex/agents/*.toml` (Codex); both trees committed with a drift check | user |
| D3 | Mirror: the file changed latest wins (git commit time, else mtime) and overwrites the other; the sync reports it | user |
| D4 | Sync at session start in both tools and at amp:phase intake; its own files go into one local `chore(amp)` commit on the current branch, never pushed; other dirt still stops the run | user |
| D5 | Codex hooks are a thin `node` entry importing `guard.ts`, `run.ts`, `steps.ts` (Node ≥ 22.18, `.ts` run natively); no bash re-port | user |
| S1 | Ledger, `decisions.md`, specs/plans, branch names and git are tool-neutral already; they are the handoff | scout (old port) |
| S2 | Codex 0.178.0: plugins bundle skills, hooks, MCP (no agents, no commands); custom agents are `.codex/agents/*.toml`; hooks use Claude-style JSON; skills namespaced `amp:<name>`; `request_user_input` is Plan-mode only; no codex binary on this machine | scouts |
| S3 | Hook commands get `PLUGIN_ROOT` (and `CLAUDE_PLUGIN_ROOT`); `PreToolUse` input has `tool_name` (`Bash`, `apply_patch`), `tool_input.command` as a string, **no `agent_id`/`agent_type`**; `SessionStart` takes `hookSpecificOutput.additionalContext`, `Stop` takes `systemMessage` (shown as a warning) | scout-hooks |
| R1 | Ruling: Codex read-only roles are enforced by the agent instructions and, when a `PreToolUse` payload carries an `agent_type` (the 1.6.0 port saw one; the docs don't promise it), by the hook. Without it the hook enforces only the run guardrails. | design |
| R2 | Ruling: the project-file sync is not a mirror of `.claude/settings.json` and `.codex/config.toml`. It only ensures the amp plugin is enabled in each (missing keys added, nothing overwritten); model pins are never copied across, since model names differ per tool | design |
| R3 | Ruling: sync acts only in an *amp project* (an instruction file with `## amp configuration`, or `.amp/`, or `docs/amp/`, or `--init` from amp:phase intake), so opening an unrelated repo writes nothing | design |
| R4 | Ruling: Codex plugin hooks (guardrails, resume, alerts) ship in the plugin's `codex/hooks/hooks.json`; the sync writes no `.codex/hooks.json` | design |
| R5 | Ruling (spec review): the mirror never overwrites a file that git can't restore: an older file that is untracked, or any mirror outside a git repo, is a `stopped`. The first time the two files differ having never been equal in any commit is also `stopped`: the user picks by making them equal. Cost if wrong: one manual step on adoption. | review |
| R6 | Ruling: a sync commit contains only paths the sync wrote from clean. A mirror copy is committed only when its winner is clean (an uncommitted winner is never committed by amp). A sync commit never counts as an edit when picking the winner (`git log --invert-grep --grep='^chore(amp): sync'`). | review |
| R7 | Ruling: session start writes and commits only on a branch that is neither the default branch nor owned by an active run. On the default branch it only reports what amp:phase intake will create (a local commit on `main` would diverge from `origin`). While a run owns the branch it only reports (a sync commit inside a task's range would pollute its review). amp:phase intake runs `sync --init --report` after its pull (it finds a mirror `stopped` before the grill, and writes nothing) and `sync --init` right after it cuts the phase branch (the commit lands on the phase branch, never on the default branch); amp:ship runs `sync` before the push, so the PR carries both files. | review |
| R8 | Ruling: `.codex/amp.json` (personal model pins) is created by sync but never committed: sync adds it to the file `git rev-parse --git-path info/exclude` names. The Codex agent TOMLs and `.codex/config.toml` are committed. | review |
| R9 | Ruling: bash stays a requirement on both tools (README says Git Bash on Windows for Codex); moving the helper scripts into Node is out of scope. Node ≥ 22.18 is required for Codex hooks and the sync CLI; on Claude Code, intake runs the sync CLI only when `node` is on PATH (the in-process session-start sync is primary) and ledgers a ruling otherwise. | review |

## 3. Architecture

```
src/skills/**   ─┐                    ┌─► skills/**               Claude Code plugin (default path, unchanged layout)
src/agents/*.md ─┼─ scripts/render ───┼─► agents/*.md
                 │  (bash + awk)      ├─► codex/skills/**         Codex plugin skills
                 └─ --check = drift   └─► codex/agents/amp-*.toml Codex custom agents (copied into a project by sync)

hooks/sync.ts      pure planner + IO-seamed runner (the project files of both tools)
hooks/guard.ts     (extended) role from agent type, apply_patch paths
hooks/run.ts       (extended) Tool: ledger line, activeRun()
hooks/steps.ts     (reused as is)
hooks/amp-hook.ts  Node CLI: session-start | pre-tool-use | stop | sync | run | steps
hooks/register.tsx Claude mods (extended): session.start runs sync
codex/hooks/hooks.json   SessionStart, PreToolUse, Stop → amp-hook.ts
.codex-plugin/plugin.json   skills → ./codex/skills, hooks → ./codex/hooks/hooks.json
```

**Handoff.** Nothing tool-specific lives in the run state. A run in either tool appends
`Tool: claude` or `Tool: codex` to the ledger when the tool starts or resumes it. The other tool's
amp:phase resumes from the ledger's stage with `git log` as ground truth, as after a crash. Agent
sessions are not portable: a reviewer that can't be resumed falls back to `amp:checker`
(already specified), and an in-flight worktree task is resumed by its ledger line.

**One implementation.** The classifiers (`guard.ts`), the ledger reader (`run.ts`), the step-table
editor (`steps.ts`) and the new `sync.ts` are tool-neutral TypeScript with an IO seam. Claude's
`register.tsx` adapts `$` to the seam; `amp-hook.ts` adapts Node's `fs` and `child_process`.
Files that Node loads import each other with `.ts` specifiers and use only erasable TypeScript
syntax (no enums, no parameter properties). `register.tsx` follows suit so the Claude loader and
Node read the same files.

## 4. Components

| Component | Verdict | Responsibility |
|---|---|---|
| `skills/**`, `agents/*.md` → `src/` | **extend**: `git mv` to `src/`, add per-tool markers | single source |
| `scripts/render` | **new, because** nothing else renders two trees; restored from `655239f:scripts/render` and adapted (§5.1) | render + `--check` |
| `hooks/sync.ts` | **new, because** no module touches the other tool's files | mirror, ensure, commit |
| `hooks/amp-hook.ts` | **new, because** Codex runs hooks as commands | Node entry for Codex hooks and the skills' CLI calls |
| `hooks/guard.ts` | **extend**: `roleOfType`, `patchPaths` | Codex role + `apply_patch` |
| `hooks/run.ts` | **extend**: `tool` field, `activeRun`, resume text names the handoff | ledger |
| `hooks/register.tsx` | **extend**: `session.start` sync, `.ts` specifiers, `scan` uses `activeRun` | Claude mods |
| `.codex-plugin/plugin.json`, `codex/hooks/hooks.json` | **new, because** Codex needs its own skills and hooks paths | Codex manifest |
| `codex/agents/amp-*.toml` | **new (rendered)** | the four roles with `model_reasoning_effort` |
| Codex-only skills `amp:run`, `amp:steps`, `amp:models` | **new, because** Claude's panes have no Codex counterpart; each is a few lines over `amp-hook.ts run|steps` and `.codex/amp.json` | status, step switches, model pins |
| `skills/roadmap/templates` | **extend**: one neutral `PROJECT.md` instruction template written to both file names; `settings.claude.json` / `config.codex.toml` | new-project files for both tools |
| `scripts/test` | **extend**: render cases, manifests, Codex hook CLI cases; drop the "claude-only" case | verification |
| `README.md`, `CHANGELOG.md`, manifests | **extend** | docs, 2.2.0 |

**Deletions.** `scripts/test` case `claude-only` (it asserts no Codex trace; its premise is
reversed) and the README sentence that amp is Claude-only. Nothing else is orphaned: `grep` of
`skills agents hooks scripts` found no unreferenced code in the touched modules.

## 5. Interfaces

### 5.1 Render

Markup, targets and the `--check` contract are those of spec 02 §5.1 (restored): `<!-- claude -->` /
`<!-- codex -->` blocks, `{{claude: …}}{{codex: …}}` spans, `NAME.claude.EXT` / `NAME.codex.EXT`
single-tool files, `AMP_RENDER_ROOT` as the test seam. Codex rewrites: `amp:<role>` → `amp-<role>`,
`/amp:` → `$amp:`, `${CLAUDE_PLUGIN_ROOT}/skills/` → `<skills>/`, `${CLAUDE_SKILL_DIR}/` removed. Every
Codex `SKILL.md` that uses `<skills>` states once that it is the parent of the skill's own directory.
Changes from 1.6.0: an agent's `effort:` frontmatter becomes `model_reasoning_effort = "…"` in its
TOML (and `model:` is dropped); agents' `description` loses the "(/amp-models)" Claude wording via a
`{{claude:}}` span.

### 5.2 `hooks/sync.ts`

```ts
export type SyncIo = {                              // every method is async: Claude's $.fs and $.process.run are
  root: string                                      // the project root: git rev-parse --show-toplevel, else the cwd
  pluginRoot: string
  read(path: string): Promise<string | undefined>   // undefined = no file
  write(path: string, text: string): Promise<void>  // creates parent dirs
  mtimeMs(path: string): Promise<number | undefined>
  git(...args: string[]): Promise<{ code: number; out: string }>   // runs in root
}
export type SyncOptions = { init?: boolean; mode?: 'write' | 'commit' | 'report' }   // default 'commit'; R7 picks per caller
export type SyncResult = { wrote: string[]; committed: boolean; notes: string[]; stopped?: string }
export function runSync(io: SyncIo, opts?: SyncOptions): Promise<SyncResult>
```

Shared modules (`sync.ts`, `run.ts`, `guard.ts`, `steps.ts`) import no `node:*` module: Claude's mods runtime has none. Order of work: each step independent, so one failure never stops the others (a failure becomes a note). A mirror `stopped` skips only the mirror; ensure and commit still run. `mode: 'report'` plans everything and writes nothing (notes say what would be written); `'write'` writes without committing; `'commit'` is the full pass:

1. **Gate (R3).** Not an amp project and no `init` → return empty. `ROOT/.git` absent → mirror and
   ensure run, nothing is committed.
2. **Mirror (D1, D3).** `CLAUDE.md`, `AGENTS.md`:
   - neither exists → nothing; one exists → the other is created with the same bytes;
   - both exist, equal after CRLF→LF → nothing;
   - both exist, differ → the *winner* is the one edited latest: a file with uncommitted changes (`git status --porcelain -- <file>`) counts by its mtime, a clean file by `git log -1 --format=%ct --invert-grep --grep='^chore(amp): sync' -- <file>` (R6; a clean file with no such commit counts as oldest, time 0), an untracked file by its mtime. The winner's bytes overwrite the other, unless (`stopped`, nothing written): the older file has uncommitted or untracked content or there is no git repo (R5); the two edit times are equal; or the two files have never been equal in any commit (R5, first adoption: a roadmap-created project or a hand-equalized pair has been). Message: `CLAUDE.md and AGENTS.md differ and <reason>; make them equal (or delete the one to drop)`. A note names the overwritten file and the winner.
3. **Ensure Claude (R2).** `.claude/settings.json` (JSON): add `enabledPlugins["amp@amp"] = true` and
   `extraKnownMarketplaces.amp = {"source": {"source": "github", "repo": "MParoczi/amp"}}` when the
   key is missing; invalid JSON → note, file untouched; no file → created with just those keys.
4. **Ensure Codex.** `.codex/config.toml`: when the text has no `amp@amp` anywhere, append
   `[plugins."amp@amp"]\nenabled = true\n` (file created if missing; no TOML parser: a header test
   by regex, appended text separated by a blank line). `.codex/agents/amp-<role>.toml` for the four
   roles: copied from `<pluginRoot>/codex/agents/` when the target is missing or its first line
   starts with `# Generated by scripts/render` and its text differs; a target without that line is
   left alone with a note. `.codex/amp.json` created when missing:
   `{"models":{"reviewer":null,"implementer":null,"checker":null,"scout":null,"escalation":null,"fallback":null}}`;
   never rewritten, and listed in git's `info/exclude` (R8).
5. **Commit (D4, R6).** The paths written in this pass that were clean (a path the pass created counts as clean), not git-ignored (`git check-ignore`), not `.codex/amp.json`, and whose mirror winner, if any, is clean, are staged with `git add -- <paths>` and committed with `git commit --no-verify -m "chore(amp): sync Claude Code and Codex files" -- <paths>`; the pathspec keeps everything else staged or dirty out. Any other written path stays dirty and is noted. No commit during a merge, rebase or cherry-pick (`.git/MERGE_HEAD`, `rebase-merge`, `rebase-apply`, `CHERRY_PICK_HEAD`) and none with no commits yet. Never pushes.

Idempotent: a second run with nothing changed writes and commits nothing.

### 5.3 `hooks/amp-hook.ts`

`node amp-hook.ts <command>`; Node ≥ 22.18. Hooks read one JSON object from stdin and write at most
one JSON object to stdout (Codex hook schema: S3). An exception is caught, written to stderr and the
process exits 1 (a non-blocking error to Codex): a broken hook never blocks work.

| Command | Reads | Does |
|---|---|---|
| `session-start` | `cwd` | `runSync` with the mode from R7 (`report` on the default branch or while a run owns the branch, else `commit`); then when the active run owns the current branch, `hookSpecificOutput.additionalContext = resumeText(run, 'codex')`; the sync's notes go to `systemMessage`, with "restart to load the new instruction file" when a file this session loaded was rewritten |
| `pre-tool-use` | `cwd`, `tool_name`, `tool_input.command`, optional `agent_type` | read-only role (R1) then, while a run is active, `guardViolation`; a deny is `hookSpecificOutput.permissionDecision = "deny"` + reason. `apply_patch`'s paths come from `patchPaths(command)` and are checked as `Edit` calls. |
| `stop` | `cwd` | the newest ledger (merged or not, `latestRun`) whose stage is `gate`, `stopped` or `merged` and differs from the stage written in the stamp `.amp/<key>/.alerted` → emit `systemMessage = stageAlert(run)` (the text Claude's toast already uses, moved from `register.tsx` into `run.ts`) and write the stage into the stamp |
| `sync [--init] [--commit\|--write\|--report]` | argv | `runSync` (default mode `commit`); prints each note and `wrote`; exit 1 when `stopped` |
| `run` | argv | prints `statusText` and the task rows of the active run (the `amp:run` skill) |
| `steps [Step on\|off]` | argv | with no argument prints `readSteps`; with a pair applies `setStep` to every existing one of `CLAUDE.md`, `AGENTS.md`; the skill then commits them with `git commit -m "chore(amp): update step switches" -- <the files that exist of CLAUDE.md, AGENTS.md>` (Claude's pane keeps writing CLAUDE.md; the next sync mirrors it) |

The hook entry command in `codex/hooks/hooks.json` reads the root from the environment and builds a
file URL (works in POSIX shells and in Windows `cmd` and PowerShell alike):

```
node --disable-warning=ExperimentalWarning -e "const p=require('node:path'),u=require('node:url');import(u.pathToFileURL(p.join(process.env.PLUGIN_ROOT||process.env.CLAUDE_PLUGIN_ROOT,'hooks','amp-hook.ts')).href)" <command>
```

`amp-hook.ts` finds its command as the first word of `process.argv.slice(1)` that is a known command name; flags follow it.

### 5.4 `hooks/guard.ts`, `hooks/run.ts`

```ts
export function roleOfType(type: string | undefined): ReadOnlyRole | undefined  // 'amp-reviewer' | 'amp:reviewer' → 'reviewer'
export function patchPaths(patch: string): string[]   // paths of *** Add|Update|Delete File: and *** Move to: lines
// run.ts
Run.tool?: 'claude' | 'codex'                          // the last `Tool: <t>` ledger line
export function latestRun(candidates: { run: Run; mtimeMs: number }[]): Run | undefined  // newest, any stage
export function activeRun(candidates: { run: Run; mtimeMs: number }[]): Run | undefined  // newest non-merged
export function stageAlert(run: Run): string | undefined   // moved from register.tsx
```

`resumeText(run, current?: 'claude' | 'codex')` gains one line when `run.tool` is known and differs from `current`: `Last worked on in <tool>; agent sessions from there can't be resumed: use fresh agents and the checker fallback.`

### 5.5 Codex hooks and manifest

`codex/hooks/hooks.json`: `SessionStart` (matcher `startup|resume|clear|compact`, timeout 30),
`PreToolUse` (matcher `Bash|apply_patch`, timeout 10), `Stop` (timeout 10),
each running the §5.3 command with `command` and `commandWindows` equal. `.codex-plugin/plugin.json`:
name `amp`, version `2.2.0`, `skills: "./codex/skills/"`, `hooks: "./codex/hooks/hooks.json"`. The
marketplace stays `.claude-plugin/marketplace.json` (Codex reads it); its description names both tools.

### 5.6 Codex skills text

The Codex tree differs from the Claude tree only by these mappings (the rest of each skill is shared
text):

| Claude Code | Codex |
|---|---|
| `AskUserQuestion` rounds | numbered plain-chat questions, recommended answer first (`request_user_input` only in Plan mode) |
| `Agent` dispatch, `SendMessage` resume | `spawn_agent` with `agent_type: amp-<role>`, `resume_agent` / `send_input`, `wait_agent`, `close_agent`; the model argument from `.codex/amp.json` (null = inherit); the multi-agent v2 naming rules recorded in the 1.6.0 port are carried over |
| `TaskCreate`/`TodoWrite` task list | `update_plan` |
| `PushNotification`, run row, toasts | the `Stop` hook's `systemMessage`; `notify` is user-level config and is described in the README only |
| `/amp-models`, `/amp-steps`, `/amp-run` | `$amp:models`, `$amp:steps`, `$amp:run` |
| `CLAUDE.md` configuration table | `AGENTS.md` (equal to CLAUDE.md after a sync) |
| `${CLAUDE_PLUGIN_ROOT}/hooks/amp-hook.ts` | `<skills>/../../hooks/amp-hook.ts` |
| `run_in_background` CI watch | `gh run watch` in a background terminal, else polled `gh run view` |

New text in both trees: amp:phase intake runs `node <plugin>/hooks/amp-hook.ts sync --init --report` after its pull and `sync --init` right after `git switch -c` (R7, R9); amp:ship runs `sync` before the push; amp:roadmap runs `sync --init` before its initial commit; amp:phase appends `Tool: <claude|codex>` to the ledger on a new run and on every resume
whose last `Tool:` line differs. amp:roadmap writes the instruction file under both names and the
current tool's settings file; the other tool's files come from the sync. The roadmap grill asks the
model once for the current tool only.

## 6. States and errors

| Situation | Behavior |
|---|---|
| Not an amp project | sync writes nothing, no note |
| Mirror `stopped` (R5: older file dirty/untracked, no git, equal times, first adoption) | only the mirror is skipped; phase intake stops the run with the message; session start shows it as a warning |
| Older file clean and tracked | overwritten from the winner; note names both |
| Default branch, or a run owns the branch (R7) | session start reports only; intake and ship do the write |
| `node` missing on Claude Code | intake skips the CLI sync, ledgers a ruling, continues; the in-process sync still ran at session start |
| Not a git repo, or no commits | mirror and ensure run; no commit; note |
| Written target git-ignored or already dirty | written, not committed, noted |
| `.claude/settings.json` invalid JSON | untouched, noted |
| A hand-edited `.codex/agents/amp-*.toml` | left alone, noted |
| Hook crash or bad stdin | stderr, exit 1, no output: never blocks the tool |
| Codex payload without `agent_type` | run guardrails only; read-only roles rest on the agent text |
| Node < 22.18 | the hook fails to load; README names the requirement; the skills' sync call reports "needs Node ≥ 22.18" |
| Project hooks/plugin not trusted in Codex | no hooks run; amp:phase intake runs the sync itself; the README tells the user to trust the plugin's hooks |

Nothing is silent: every overwrite, skip and failure is a note.

## 7. Testing strategy

No `codex` binary is available, so Codex behavior is verified against the documented contract (S2,
S3) by unit and CLI tests; the PR says so. Seams:
- `hooks/sync.test.ts` (claude-code/testing, with a fake `SyncIo`): every mirror case in §5.2.2,
  ensure cases, commit-path selection, ignored/dirty handling, idempotence, R3 gating.
- `hooks/guard.test.ts`, `run.test.ts`: `roleOfType`, `patchPaths`, `activeRun`, `Tool:` parsing, resume text.
- `scripts/test` CLI cases: `node hooks/amp-hook.ts` in temp git repos for `sync`, `pre-tool-use`
  (deny and allow), `session-start`, `stop`, `run`, `steps` with fixture stdin; the hook command from
  `hooks.json` executed as written with `PLUGIN_ROOT` set; render cases (markers, effort, TOML,
  `--check` drift); manifests (both versions equal 2.2.0, `.codex-plugin` paths exist); both skill
  trees carry their tool's mechanics and none of the other's (no `AskUserQuestion` in `codex/`, no
  `spawn_agent` in `skills/`).
- The hook command is run as written through `sh`, and through `cmd.exe` and PowerShell where they exist.
- `claude plugin test .` and `claude plugin validate .` stay green (the `.ts` specifier change is covered by them).

## 8. Docs impact

README (also lines 226 and 368: Claude-only wording): Codex requirements (Node ≥ 22.18, Git Bash on Windows, hook trust, `AGENTS.md` capped at 32 KiB and no `@import`), install for Codex
(`codex plugin marketplace add MParoczi/amp`), a "Using both tools" section (handoff, sync, files it
writes, conflict rule, no-model-copy), Codex limits (no panes or run row, read-only roles
instruction-enforced, Plan-mode questions, no bundled agents), the render pipeline under "Developing".
CHANGELOG 2.2.0. `plugin.json` 2.2.0. Skills, all in `src/`: phase (intake sync, `Tool:`, line 152), build (line 121 Claude wording), ship (sync before push), roadmap (both files, sync before the first commit), lean (`agents/` source path). `docs/amp` has no other doc to change.

## 9. Review Focus

1. Mirror safety: two files that differ with both dirty, a tie in time, CRLF-only differences, an
   untracked file; the older file's uncommitted edits are never overwritten.
2. Commit scope: the sync commit contains only paths the sync wrote from clean; a dirty
   `.claude/settings.json` or a staged unrelated change is never swept in.
3. The one-liner hook command must work with `command` and `commandWindows` on Windows and POSIX,
   and `.ts` specifiers must load in both Node 22.18+ and Claude Code's mods loader.
4. Codex payload shapes (`apply_patch` patch text, no `agent_type`): a miss must fail open (allow)
   and never crash or block normal edits.
5. Render drift: a Codex tree that is stale or still holds a Claude-only tool name; Windows CRLF
   checkouts must not make `--check` report drift (`.gitattributes` keeps `eol=lf`).

## 10. Out of scope

Using both tools on one repo at the same moment; Codex desktop worktrees and scheduled tasks; the
Codex cloud and IDE extension (no plugin support); a Codex status line or run row; copying model
pins across tools; a `.codex/hooks.json` written into projects (R4).

## 11. Refactor opportunities

`register.tsx` is 546 lines; its Claude-specific panes could move out of the file that also holds
the hooks. Left alone.
