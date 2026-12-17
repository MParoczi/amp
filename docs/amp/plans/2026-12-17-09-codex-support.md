# Phase 09 — amp for Codex, switchable with Claude Code: Implementation Plan

> Executed by amp:build (one amp:implementer per task, reviewed per task). Checkbox steps track progress.

**Goal:** amp runs on Codex as well as Claude Code, a run moves between them through the ledger, and each tool's project files are created and kept equal by amp.
**Spec:** `docs/amp/specs/2026-12-17-09-codex-support.md`, the binding authority; conflicts resolve against it.
**Branch:** `framework/09-codex-support`
**Architecture:** `src/` renders to the Claude tree (`skills/`, `agents/`) and the Codex tree (`codex/skills/`, `codex/agents/*.toml`) with a drift check. One TypeScript implementation (`hooks/guard.ts`, `run.ts`, `steps.ts`, new `sync.ts`) serves Claude's mods (`register.tsx`) and Codex's hooks (new Node entry `hooks/amp-hook.ts`).
**Tech stack:** bash + awk (`scripts/render`, `scripts/test`), TypeScript with erasable syntax only (tests via `claude plugin test .`, `import … from 'claude-code/testing'`), Node ≥ 22.18 runs `.ts` natively (Node 26 here), Claude Code 2.1.351. Old port for reference: `git show 655239f:<path>` (`scripts/render`, `src/skills/**` markers, `codex/hooks/amp-hook`).
**Dispatch skills:** none.

## Global Constraints

- Shared modules (`hooks/sync.ts`, `run.ts`, `guard.ts`, `steps.ts`) import no `node:*` module and use erasable TypeScript only (no `enum`, no parameter properties); files in `hooks/` import each other with `.ts` specifiers (`from './guard.ts'`).
- Version `2.2.0` in `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json`.
- Rendered trees (`skills/`, `agents/`, `codex/skills/`, `codex/agents/`) are never edited by hand; after any `src/` change run `bash scripts/render` and commit the output with the change; `bash scripts/render --check` must print `render: up to date`.
- Codex names: agents `amp-<role>`, skills `$amp:<name>`, Claude names stay `amp:<role>` / `/amp:<name>`. Codex SKILL.md paths to sibling skills use `<skills>/…`; the hook CLI from a Codex skill is `<skills>/../../hooks/amp-hook.ts`, from a Claude skill `${CLAUDE_PLUGIN_ROOT}/hooks/amp-hook.ts`.
- Ledger lines follow the existing plain-line style; the new one is `Tool: claude` or `Tool: codex`.
- Commit messages for generated sync commits: `chore(amp): sync Claude Code and Codex files`.
- No `codex` binary exists on this machine: Codex behavior is tested against the documented contract only (spec §7); never claim a run against real Codex.
- Every task runs `bash scripts/test` and, when it touches `hooks/`, `claude plugin test .` before its commit; the full pair runs on the last task.

## Review Focus

1. Mirror safety (spec §9.1): dirty/untracked older file, equal times, CRLF-only difference, first adoption — never overwritten. Pinned in Task 3.
2. Commit scope (§9.2): only clean-written paths, a clean winner. Pinned in Task 3.
3. Hook command and `.ts` specifiers (§9.3): run as written through `sh` (and cmd/PowerShell if present); `claude plugin test .` and `validate .` green. Pinned in Tasks 2, 4.
4. Payload shapes fail open (§9.4): `pre-tool-use` with unknown `tool_name`, missing `tool_input`, garbage stdin → exit 0 allow or exit 1 without a deny. Pinned in Task 4.
5. Render drift (§9.5): stale Codex tree, Claude-only tool names in `codex/`, Codex-only names in `skills/`. Pinned in Tasks 1 and 7.

## File map

| File | Responsibility |
|---|---|
| `src/skills/**`, `src/agents/*.md` (moved from `skills/`, `agents/`) | single source with per-tool markers |
| `scripts/render` | render both trees, `--check` for drift |
| `skills/**`, `agents/*.md`, `codex/skills/**`, `codex/agents/amp-*.toml` | rendered outputs, committed |
| `hooks/guard.ts` | + `roleOfType`, `patchPaths` |
| `hooks/run.ts` | + `Run.tool`, `latestRun`, `activeRun`, `stageAlert`, `resumeText(run, current)` |
| `hooks/sync.ts` (+ `sync.test.ts`) | mirror, ensure, commit |
| `hooks/amp-hook.ts` | Node CLI: session-start, pre-tool-use, stop, sync, run, steps |
| `hooks/register.tsx` | `.ts` specifiers, `activeRun`/`stageAlert` reuse, `session.start` sync |
| `codex/hooks/hooks.json`, `.codex-plugin/plugin.json` | Codex wiring |
| `src/skills/{phase,grill,debug,lean,design,plan,build,ship,roadmap}/**` | per-tool text, handoff, sync steps |
| `src/skills/{run,steps,models}/SKILL.codex.md` | Codex-only skills |
| `src/skills/roadmap/templates/*` | neutral instruction template, per-tool settings |
| `scripts/test` | render, manifest, CLI and tree-purity cases |
| `README.md`, `CHANGELOG.md` | docs, 2.2.0 |

## Tasks

### Task 1: Restore src/ and the render pipeline

**Files:** Create `scripts/render`, `src/skills/**`, `src/agents/*.md` (by `git mv` of `skills/` and `agents/`), `codex/skills/**`, `codex/agents/amp-*.toml` (rendered) · Modify `skills/**`, `agents/*.md` (re-rendered, unchanged content), `scripts/test`
**Reuse:** `git show 655239f:scripts/render` (restore and adapt per spec §5.1) and its `scripts/test` render cases (`git show 655239f:scripts/test`); `.gitattributes` already pins `eol=lf`.
**Interfaces:** Consumes none · Produces `bash scripts/render [--check]` (`AMP_RENDER_ROOT` override); markup `<!-- claude|codex -->` blocks, `{{claude: …}}{{codex: …}}` spans, `NAME.claude.EXT` / `NAME.codex.EXT` single-tool files; Codex rewrites `amp:<role>`→`amp-<role>`, `/amp:`→`$amp:`, `${CLAUDE_PLUGIN_ROOT}/skills/`→`<skills>/`, `${CLAUDE_SKILL_DIR}/` removed — these rewrites apply to every Codex file except those under `templates/` (project templates keep both tools' names); single-tool suffixes are stripped from the rendered name (`settings.claude.json` renders to `skills/roadmap/templates/settings.json`, `config.codex.toml` to `codex/skills/roadmap/templates/config.toml`); agent TOML gets `model_reasoning_effort` from the source `effort:` and drops `model:`; every Codex `SKILL.md` that contains `<skills>` carries one line stating it is the parent of the skill's directory.
**Docs:** none (README in Task 7).
**Commit:** `build: restore src/ and scripts/render for Claude Code and Codex trees`
**Depends on:** none

- [ ] **Step 1: Failing tests** in `scripts/test`: delete the `claude-only` case (its premise is reversed); add `render-*` cases (restore from 655239f and adapt): marker blocks and spans keep only their tool's text; a malformed marker (unclosed block, unterminated span) fails with `render: <file>:<line>: …`; an agent source renders to a TOML with `name = "amp-<role>"`, `model_reasoning_effort = "high"` (reviewer, implementer) or `"medium"` (checker, scout) and no `model` line; `--check` reports `render: stale: <path>` after a rendered file is edited and `render: up to date` otherwise; the Claude tree rendered from the moved sources is byte-identical to the current `skills/` and `agents/`. a file under `templates/` keeps `/amp:` and `amp:implementer` in the Codex tree; extend the `modes` case to `scripts/render` and `src/skills/build/scripts/*` and refresh the stale header comment of `scripts/test`. Fixtures live in a temp dir via `AMP_RENDER_ROOT`.
- [ ] **Step 2: Run, expect FAIL** `bash scripts/test` → `FAIL: render-…: scripts/render missing`.
- [ ] **Step 3: Implement** `git mv skills src/skills && git mv agents src/agents`; restore `scripts/render` from 655239f (mode 100755) with the §5.1 changes: the effort mapping in the `header()` function and the `<skills>` preamble line for Codex SKILL.md. No markers are added to skill text yet (Tasks 6a–6d); the single-tool filename suffix keeps working for them.
- [ ] **Step 4: Run, expect PASS** `bash scripts/render && bash scripts/render --check && bash scripts/test`; `git status` shows `skills/` and `agents/` unchanged in content.
- [ ] **Step 5: Docs** none.
- [ ] **Step 6: Commit** with the Commit line's message.

### Task 2: Tool-neutral classifiers, ledger `Tool:` line, `.ts` specifiers

**Files:** Modify `hooks/guard.ts`, `hooks/run.ts`, `hooks/register.tsx`, `hooks/guard.test.ts`, `hooks/run.test.ts`, `hooks/run-hooks.test.ts`, `hooks/steps.test.ts` (import specifiers only if they import hooks modules), `tsconfig.json` if `.claude-plugin/types/tsconfig.json` rejects `.ts` specifiers (add `"compilerOptions": {"allowImportingTsExtensions": true}`)
**Reuse:** `roleOf`/`readOnlyViolation` (extend, don't fork); `scan()` and the stage-alert text in `register.tsx` (move the pure parts into `run.ts`).
**Interfaces:** Consumes none · Produces in `guard.ts`: `roleOfType(type: string | undefined): ReadOnlyRole | undefined` (accepts `amp-reviewer` and `amp:reviewer`, anything else undefined) and `patchPaths(patch: string): string[]` (paths from `*** Add File:`, `*** Update File:`, `*** Delete File:`, `*** Move to:` lines); in `run.ts`: `Run.tool?: 'claude' | 'codex'` (the last `Tool: <t>` line wins, other values ignored), `latestRun(candidates: {run: Run; mtimeMs: number}[]): Run | undefined` (newest, any stage), `activeRun(…)` (newest not `merged`), `stageAlert(run: Run): string | undefined` (the text register.tsx toasts for gate/stopped/merged, moved verbatim), `resumeText(run: Run, current?: 'claude' | 'codex'): string` (adds `Last worked on in <tool>; agent sessions from there can't be resumed: use fresh agents and the checker fallback.` only when `run.tool` is set and differs from `current`).
**Docs:** none.
**Commit:** `refactor(hooks): tool-neutral run and guard helpers; .ts import specifiers`
**Depends on:** none

- [ ] **Step 1: Failing tests** in `guard.test.ts`: `roleOfType('amp-scout')`→`'scout'`, `('amp:checker')`→`'checker'`, `('amp-implementer')`, `(undefined)`, `('reviewer')`→undefined; `patchPaths` over a patch with Add, Update, Update+Move and Delete lines returns every path in order (the Move target and its source), and `patchPaths('')`→`[]`. In `run.test.ts`: `Tool: codex` then `Tool: claude` → `tool === 'claude'`; `Tool: vim` ignored; `latestRun` picks a merged run when it is newest while `activeRun` skips it; `stageAlert` returns the same strings the register tests already assert for gate, stopped, merged and `undefined` for other stages; `resumeText(run, 'claude')` with `tool: 'codex'` contains the handoff line, with `tool: 'claude'` or no `current` it does not.
- [ ] **Step 2: Run, expect FAIL** `claude plugin test .` → the new names are not exported.
- [ ] **Step 3: Implement** the interfaces above. In `register.tsx` replace `scan()`'s newest-non-merged selection with `activeRun`, and its alert-text function with `stageAlert`; change every relative hooks import (`'./guard'`, `'./run'`, `'./steps'`) to `.ts` specifiers, in sources and tests. Pass `'claude'` as `current` to `resumeText` in the `prompt.compose` hook.
- [ ] **Step 4: Run, expect PASS** `claude plugin test .` and `claude plugin validate .` (the `.ts` specifiers load in Claude's loader) and `bash scripts/test`.
- [ ] **Step 5: Docs** none.
- [ ] **Step 6: Commit** with the Commit line's message.

### Task 3: The project-file sync

**Files:** Create `hooks/sync.ts`, `hooks/sync.test.ts`
**Reuse:** none, because no module touches either tool's project files; follows `steps.ts`'s pure-planner style, and the commit approach of `commitClaudeMd` in `register.tsx` (pathspec commit, never pushes).
**Interfaces:** Consumes none · Produces exactly the spec §5.2 API: `SyncIo` (async `read`, `write`, `mtimeMs` (also answers for directories: a number when the path exists), `git`; `root`, `pluginRoot`), `SyncOptions {init?, mode?: 'write'|'commit'|'report'}`, `SyncResult {wrote, committed, notes, stopped?}`, `runSync(io, opts?): Promise<SyncResult>`. Behavior is the spec's §5.2 steps 1–5 and R3, R5–R8 verbatim; the tests below are the contract.
**Docs:** none.
**Commit:** `feat(hooks): sync CLAUDE.md, AGENTS.md and each tool's project config`
**Depends on:** Task 2

- [ ] **Step 1: Failing tests** in `sync.test.ts` over a fake `SyncIo` (an in-memory file map plus a scripted `git` answering `rev-parse`, `status --porcelain`, `log`, `check-ignore`, `add`, `commit`). One test per line: not an amp project → empty result and no writes; `init` makes it one; only CLAUDE.md exists → AGENTS.md created with identical bytes and both committed in one `chore(amp): sync Claude Code and Codex files` commit with pathspec; only AGENTS.md exists → CLAUDE.md created; equal after CRLF→LF → nothing; differ, older clean and tracked, files previously equal in history → overwritten from the later-edited winner, note names both; winner uncommitted → older overwritten but not committed (neither written path committed) ; sync-only commits are ignored when timing (a clean file whose only commit is a sync commit counts as oldest); older file dirty → `stopped`, nothing mirrored, ensure still runs; older untracked → `stopped`; no git repo → a missing counterpart is still created, a differing pair is `stopped`, ensure still writes, no commit; equal times → `stopped`; never equal in any commit → `stopped`; `.claude/settings.json` missing → created with `enabledPlugins["amp@amp"]` and `extraKnownMarketplaces.amp`; present with other keys → only missing keys added, values untouched; invalid JSON → untouched + note; `.codex/config.toml` missing → created with `[plugins."amp@amp"]\nenabled = true`; containing `amp@amp` anywhere (even inline) → untouched; hand-edited `.codex/agents/amp-reviewer.toml` (no generated header) → untouched + note, a stale generated one → replaced from `<pluginRoot>/codex/agents/`; `.codex/amp.json` created with the six-key null models object, never rewritten, and its path appended to the file `git rev-parse --git-path info/exclude` names (once); a written path already dirty → written, not committed, noted; git-ignored target → written, not committed; `mode: 'report'` writes and commits nothing and notes what it would do; `mode: 'write'` writes without committing; merge/rebase/cherry-pick marker present (paths from `git rev-parse --git-path <name>`, tested with `mtimeMs`) or no commits → no commit; second run on the result of the first → no writes, no commit; commit uses `--no-verify` and `add` before `commit`.
- [ ] **Step 2: Run, expect FAIL** `claude plugin test .` → `./sync.ts` missing.
- [ ] **Step 3: Implement** `runSync` as small step functions (`mirror`, `ensureClaude`, `ensureCodex`, `commit`) over the `SyncIo`, each catching its own errors into `notes`. The generated-TOML marker is the first line starting `# Generated by scripts/render`. Winner time: dirty file → `mtimeMs/1000`, clean → `git log -1 --format=%ct --invert-grep --grep='^chore(amp): sync' -- <file>` (empty → 0), untracked → mtime.
- [ ] **Step 4: Run, expect PASS** `claude plugin test .`
- [ ] **Step 5: Docs** none.
- [ ] **Step 6: Commit** with the Commit line's message.

### Task 4: Codex hook CLI and plugin wiring

**Files:** Create `hooks/amp-hook.ts`, `codex/hooks/hooks.json`, `.codex-plugin/plugin.json` · Modify `.claude-plugin/plugin.json` (version, description), `.claude-plugin/marketplace.json` (description names both tools), `scripts/test`
**Reuse:** `guardViolation`, `readOnlyViolation`, `roleOfType`, `patchPaths`, `parseLedger`, `latestRun`/`activeRun`, `stageAlert`, `resumeText`, `statusText`, `readSteps`/`setStep` (all from Task 2 and existing modules); `runSync` (Task 3) behind a Node `SyncIo`.
**Interfaces:** Consumes Task 2 and 3 exports · Produces `node hooks/amp-hook.ts <session-start|pre-tool-use|stop|sync|run|steps>` exactly as spec §5.3 (stdin JSON in, at most one JSON object out; exception → stderr + exit 1; deny = `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":…}}`; `session-start` output `{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":…},"systemMessage":…}`); the Node `SyncIo` adapter (`node:fs`, `node:child_process.execFileSync('git', …, {cwd})`, root from `git rev-parse --show-toplevel` else `cwd`); the `.codex-plugin/plugin.json` (`name amp`, `version 2.2.0`, `skills ./codex/skills/`, `hooks ./codex/hooks/hooks.json`, same author/license/homepage as the Claude manifest, no `userConfig`); `codex/hooks/hooks.json` per spec §5.5 with the spec §5.3 one-liner as both `command` and `commandWindows`.
**Docs:** none (README in Task 7).
**Commit:** `feat(codex): hook CLI, plugin manifest and hooks; version 2.2.0`
**Depends on:** Task 1, Task 2, Task 3

- [ ] **Step 1: Failing tests** as `scripts/test` cases that run the CLI in temp git repos (helper `mkrepo` creating a repo with a ledger `.amp/04-x/progress.md` containing `Branch: feature/04-x` / `Stage: build` and checking that branch out): `hook-pre-tool-use` — `git push origin main` on the default branch with an active run → deny JSON; same command with no run → empty stdout, exit 0; `apply_patch` whose patch edits a file under the repo with `agent_type: amp-reviewer` → deny; the same without `agent_type` → allow; a `Bash` `git commit` by `amp-scout` → deny; unknown `tool_name`, missing `tool_input`, and non-JSON stdin → exit 0 without a deny; `hook-session-start` — active run owning the branch → `additionalContext` contains `# amp run in progress (04-x)`; not an amp project → empty; default branch → mode report (nothing written); a feature branch with only CLAUDE.md in an amp project → AGENTS.md created and one sync commit; `hook-stop` — a ledger at `Stage: gate` → `systemMessage` once, then empty on the second run (stamp `.amp/04-x/.alerted`), and a later `Stage: merged` alerts again; `cli-sync` — `sync --init --report` writes nothing, exit 1 and the message when the mirror is `stopped`; `cli-run` prints `amp 04-x · build`; `cli-steps` — no args prints seven `Step: on|off` lines, `steps Tests off` edits every existing instruction file and leaves the rest of the file byte for byte; `hooks-json` — `SessionStart` matcher `startup|resume|clear|compact`, `PreToolUse` matcher `Bash|apply_patch`, three events, timeouts 30/10/10; `hooks-command` — the `command` string from `codex/hooks/hooks.json`, executed through `sh -c` with `PLUGIN_ROOT` set to the repo, answers a `pre-tool-use` fixture identically (when `cmd.exe` or `powershell.exe` exist, `commandWindows` is run through them too); `manifests` — both versions are `2.2.0`, `.codex-plugin/plugin.json` paths exist and start with `./`, the marketplace description names Codex.
- [ ] **Step 2: Run, expect FAIL** `bash scripts/test` → `FAIL: hook-pre-tool-use: hooks/amp-hook.ts missing`.
- [ ] **Step 3: Implement** `amp-hook.ts`: find the command as the first word of `process.argv.slice(1)` that is a known command; read stdin only for the three hook commands; the active run is found by listing `<root>/.amp/*/progress.md`, `parseLedger`, `activeRun` (and `latestRun` for `stop`); the current branch from `git branch --show-current`, the default branch exactly as `register.tsx`'s helper finds it (`origin/HEAD`, else `init.defaultBranch`, else `main`); the Node `SyncIo`'s `pluginRoot` is the parent of `import.meta.dirname` (never `PLUGIN_ROOT`, which a skill's call doesn't set); `session-start` adds "restart to load the new instruction file" to its `systemMessage` when it rewrote `CLAUDE.md` or `AGENTS.md`; if `claude plugin validate .` typechecks `amp-hook.ts` and rejects `node:*` imports, give it a declaration (`/// <reference types="node" />` or a minimal `declare` file). `pre-tool-use` order: read-only role (from `agent_type` via `roleOfType`) then guardrails; an `apply_patch` call checks each `patchPaths(tool_input.command)` entry as an `Edit`; every other tool name returns. `session-start` mode: `report` when on the default branch or a run owns the branch, else `commit`; it passes `'codex'` to `resumeText`. `steps` and `run` print to stdout, plain text.
- [ ] **Step 4: Run, expect PASS** `bash scripts/test && claude plugin test . && claude plugin validate .`
- [ ] **Step 5: Docs** none.
- [ ] **Step 6: Commit** with the Commit line's message.

### Task 5: Claude session-start sync

**Files:** Modify `hooks/register.tsx`, `hooks/run-hooks.test.ts`
**Reuse:** `runSync` (Task 3) behind an adapter over `$.fs`, `$.process.run` and the existing `git($, …)` helper; the existing `session.start` handler and toast helper.
**Interfaces:** Consumes `runSync`, `SyncIo` · Produces a `session.start` step that runs the sync with the R7 mode and toasts its notes (a `stopped` as a warning-style toast).
**Docs:** none.
**Commit:** `feat(hooks): Claude Code runs the project sync at session start`
**Depends on:** Task 2, Task 3

- [ ] **Step 1: Failing test** in `run-hooks.test.ts` (the file's existing harness): `session.start` in an amp project on a feature branch with only `CLAUDE.md` writes `AGENTS.md` and commits; on the default branch it writes nothing and toasts what would be written; while an active run owns the branch it writes nothing; outside an amp project it does nothing; a `runSync` rejection never breaks session start (a toast, no throw).
- [ ] **Step 2: Run, expect FAIL** `claude plugin test .`
- [ ] **Step 3: Implement** the adapter (all methods async; `root` from `git rev-parse --show-toplevel`, `pluginRoot` as the plugin's directory: use the plugin API's root if the engine types expose one, else the parent of `hooks/`) and call it inside the existing `session.start` handler without delaying command registration.
- [ ] **Step 4: Run, expect PASS** `claude plugin test . && claude plugin validate .`
- [ ] **Step 5: Docs** none.
- [ ] **Step 6: Commit** with the Commit line's message.

### Task 6a: Pipeline skills for both tools (phase, grill, debug, lean, design, plan)

**Files:** Modify `scripts/test`, `src/skills/phase/SKILL.md`, `src/skills/grill/SKILL.md`, `src/skills/debug/SKILL.md`, `src/skills/lean/SKILL.md`, `src/skills/design/SKILL.md`, `src/skills/plan/SKILL.md` and their rendered outputs `skills/{phase,grill,debug,lean,design,plan}/SKILL.md`, `codex/skills/{phase,grill,debug,lean,design,plan}/SKILL.md`
**Reuse:** the 1.6.0 markers: `git show 655239f:src/skills/<name>/SKILL.md` for the shape of `{{claude:}}{{codex:}}` spans and blocks; carry over 1.6.0's multi-agent naming rules (`655239f:src/skills/phase/SKILL.md:160-166`: underscore `task_name`s, `followup_task`, and `fork_turns: "none"` on every spawn so a reviewer never inherits the orchestrator's history), checking each tool name against the current Codex list (`spawn_agent`, `send_input`, `resume_agent`, `wait_agent`, `close_agent`; plain-chat questions).
**Interfaces:** Consumes the CLI of Task 4 and the markup of Task 1 · Produces: phase intake runs, after `git pull --ff-only`, `node <hook> sync --init --report` (stop on a nonzero exit, with its message; when `node` is missing on Claude Code, on Claude Code report "needs Node ≥ 22.18", ledger `Ruling: sync skipped — node not found — the session-start sync still ran` and continue; the `amp:lean` source line keeps ending in `(`agents/implementer.md`` so the existing check holds), and right after `git switch -c <branch>` runs `node <hook> sync --init`; appends `Tool: <claude|codex>` to the ledger on a new run and on every resume whose last `Tool:` line differs; the Codex text applies spec §5.6's table (questions in plain chat with the recommended answer first, `spawn_agent` dispatch with `.codex/amp.json` models, `update_plan` is for build only, `AGENTS.md` for the configuration table, `$amp:` names); the configuration-table reads are a span: `CLAUDE.md` in the Claude tree, `AGENTS.md` (equal to CLAUDE.md after a sync) in the Codex tree; the sync call, when `node` is older than 22.18 or missing, reports "needs Node ≥ 22.18". Model routing on Codex: pins from `.codex/amp.json` (`models.<role>`, `null` = inherit), passed as `spawn_agent`'s model; escalation and fallback read `escalation` / `fallback`.
**Docs:** these skills are the docs; the `amp:lean` line naming `agents/implementer.md` becomes `src/agents/…` in source terms but renders unchanged.
**Commit:** `feat(skills): the pipeline skills for Codex, with the handoff and sync steps`
**Depends on:** Task 1, Task 4

- [ ] **Step 1: Failing tests** in `scripts/test` (case `skills-pipeline`): `skills/phase/SKILL.md` holds `sync --init --report`, `Tool: claude`, and none of `spawn_agent`, `request_user_input`, `AGENTS.md`; `codex/skills/phase/SKILL.md` holds `sync --init --report`, `Tool: codex`, `spawn_agent`, `.codex/amp.json`, `$amp:phase`, `<skills>`, and none of `AskUserQuestion`, `SendMessage`, `CLAUDE_PLUGIN_ROOT`, `PushNotification`; `codex/skills/grill/SKILL.md` holds `plain` question wording and not `AskUserQuestion`; the existing Claude-mechanics cases stay green (`holds skills/phase/SKILL.md /amp-models PushNotification`).
- [ ] **Step 2: Run, expect FAIL** `bash scripts/test`
- [ ] **Step 3: Implement** the markers in the six sources; run `bash scripts/render`.
- [ ] **Step 4: Run, expect PASS** `bash scripts/render --check && bash scripts/test`
- [ ] **Step 5: Docs** none beyond the skills.
- [ ] **Step 6: Commit** with the Commit line's message.

### Task 6b: build skill, dispatch prompts and agents for both tools

**Files:** Modify `scripts/test`, `src/skills/build/SKILL.md`, `src/skills/build/prompts/*.md`, `src/agents/*.md` and their rendered outputs `skills/build/**`, `agents/*.md`, `codex/skills/build/**`, `codex/agents/amp-*.toml`
**Reuse:** same as Task 6a; the agents' `## Lean rules` stay shared text.
**Interfaces:** Consumes Task 1 markup · Produces: Codex build text — dispatch with `spawn_agent` (`agent_type: amp-<role>`), a reviewer kept open and re-checked with `send_input`/`resume_agent` (else `amp-checker`), `close_agent` when a task completes or drops, the parallel cap at most half the session's `agents.max_concurrent_threads_per_session`, one task per plan task in `update_plan`; the agents' Codex bodies say the sandbox is inherited so the read-only rule is stated in the instructions ("never run git writes; write only the report file under `.amp/`") for reviewer, checker and scout; Claude wording in `build/SKILL.md:121` ("the main tree may also hold a CLAUDE.md changed with /amp-steps") becomes a `{{claude:}}` span with the Codex counterpart `AGENTS.md` changed with `$amp:steps`; agent `description` fields drop the `(/amp-models)` wording for Codex through a span.
**Docs:** the skill and agent texts.
**Commit:** `feat(build): the build stage, prompts and agents for Codex`
**Depends on:** Task 1, Task 6a

- [ ] **Step 1: Failing tests** `scripts/test` case `skills-build`: `codex/skills/build/SKILL.md` holds `spawn_agent`, `close_agent`, `update_plan`, `max_concurrent_threads_per_session` and none of `TaskCreate`, `SendMessage`; `skills/build/SKILL.md` keeps `TaskCreate`; `codex/skills/build/prompts/implement.md` lacks `SendMessage`; each `codex/agents/amp-*.toml` parses as the four-key shape (`name`, `description`, `developer_instructions`, `model_reasoning_effort`), reviewer/implementer `high`, checker/scout `medium`, no `model =` line, and `developer_instructions` of reviewer, checker and scout contain `write only the report file under .amp/`.
- [ ] **Step 2: Run, expect FAIL** `bash scripts/test`
- [ ] **Step 3: Implement** the markers; `bash scripts/render`.
- [ ] **Step 4: Run, expect PASS** `bash scripts/render --check && bash scripts/test`
- [ ] **Step 5: Docs** none beyond the texts.
- [ ] **Step 6: Commit** with the Commit line's message.

### Task 6c: ship and roadmap for both tools, project templates

**Files:** Modify `scripts/test` (its `templates/CLAUDE.md` and `templates/settings.json` cases follow the renames), `src/skills/ship/SKILL.md`, `src/skills/ship/pr-template.md`, `src/skills/roadmap/SKILL.md`, `src/skills/roadmap/templates/ROADMAP.md`, `src/skills/roadmap/templates/phase-prompt.md` · Create `src/skills/roadmap/templates/PROJECT.md`, `src/skills/roadmap/templates/settings.claude.json`, `src/skills/roadmap/templates/config.codex.toml` · Delete `src/skills/roadmap/templates/CLAUDE.md`, `src/skills/roadmap/templates/settings.json` · and their rendered outputs under `skills/ship/**`, `skills/roadmap/**`, `codex/skills/ship/**`, `codex/skills/roadmap/**`
**Reuse:** the current `templates/CLAUDE.md` content (becomes `PROJECT.md` with a neutral title `# <Project> — project instructions` and "How we work" naming both `/amp:phase` (Claude Code) and `$amp:phase` (Codex)); the old `config.codex.toml` for its shape (`git show 655239f:src/skills/roadmap/templates/config.codex.toml`), rewritten for plugin-based agents.
**Interfaces:** Consumes Task 1 markup and Task 4 CLI · Produces: ship runs `node <hook> sync` before its push (the sync commit lands on the phase branch); roadmap writes `PROJECT.md`'s content to both `CLAUDE.md` and `AGENTS.md`, the current tool's settings file (the rendered `templates/settings.json` → `.claude/settings.json` on Claude Code, `templates/config.toml` → `.codex/config.toml` on Codex) and runs `node <hook> sync --init` before its initial commit so the first commit holds both tools' files; the roadmap grill asks for the model of the current tool only; the Codex CI watch is `gh run watch` in a background terminal else polled `gh run view`; no push notification on Codex (the Stop hook alerts); the PR template's wording names the instruction file generically.
**Docs:** the skill and template texts.
**Commit:** `feat(ship,roadmap): sync before push, files for both tools from the first commit`
**Depends on:** Task 1, Task 4, Task 6b

- [ ] **Step 1: Failing tests** `scripts/test` case `skills-ship-roadmap`: `skills/ship/SKILL.md` and `codex/skills/ship/SKILL.md` both hold `amp-hook.ts sync`; `skills/ship/SKILL.md` holds `run_in_background`, `codex/skills/ship/SKILL.md` holds `gh run watch` and not `run_in_background`; `skills/roadmap/templates/` holds `PROJECT.md` and `settings.json` and no `config.toml`, `codex/skills/roadmap/templates/` holds `PROJECT.md` and `config.toml` and no `settings.json` (the sources keep the `.claude`/`.codex` suffixes; the render strips them); the Claude roadmap SKILL holds `CLAUDE.md` and `AGENTS.md`; `PROJECT.md` in both trees is byte-identical and holds `$amp:phase` and `/amp:phase`.
- [ ] **Step 2: Run, expect FAIL** `bash scripts/test`
- [ ] **Step 3: Implement**; the single-tool templates use the `NAME.claude.EXT` / `NAME.codex.EXT` suffix; `bash scripts/render`.
- [ ] **Step 4: Run, expect PASS** `bash scripts/render --check && bash scripts/test`
- [ ] **Step 5: Docs** none beyond the texts.
- [ ] **Step 6: Commit** with the Commit line's message.

### Task 6d: Codex-only skills run, steps, models

**Files:** Modify `scripts/test` · Create `src/skills/run/SKILL.codex.md`, `src/skills/steps/SKILL.codex.md`, `src/skills/models/SKILL.codex.md` and their rendered `codex/skills/{run,steps,models}/SKILL.md`
**Reuse:** the CLI `amp-hook.ts run|steps` (Task 4); the step meanings in `hooks/steps.ts`'s `STEP_HELP`.
**Interfaces:** Consumes the Task 4 CLI · Produces `$amp:run` (runs `node <skills>/../../hooks/amp-hook.ts run` and reports it), `$amp:steps` (lists with `steps`, applies a requested switch with `steps <Step> on|off`, then commits the existing instruction files with `git commit -m "chore(amp): update step switches" -- <files>`; names the seven steps and their meaning; says a change applies from the next run when the ledger has an `Off:` line), `$amp:models` (shows and edits `.codex/amp.json`: roles `reviewer`, `implementer`, `checker`, `scout`, `escalation`, `fallback`, a model name or `null` = inherit; says it is never committed and changes apply at the next spawn). Each has `name` and `description` frontmatter only.
**Docs:** the skill texts.
**Commit:** `feat(codex): run, steps and models skills`
**Depends on:** Task 1, Task 4, Task 6c

- [ ] **Step 1: Failing tests** `scripts/test` case `skills-codex-only`: the three files exist under `codex/skills/` and not under `skills/`; each holds its CLI/file reference (`amp-hook.ts run`, `amp-hook.ts steps`, `.codex/amp.json`); frontmatter has exactly `name` and `description`.
- [ ] **Step 2: Run, expect FAIL** `bash scripts/test`
- [ ] **Step 3: Implement** the three short skills; `bash scripts/render`.
- [ ] **Step 4: Run, expect PASS** `bash scripts/render --check && bash scripts/test`
- [ ] **Step 5: Docs** none beyond the texts.
- [ ] **Step 6: Commit** with the Commit line's message.

### Task 7: README, changelog and the tree-purity gates

**Files:** Modify `README.md`, `CHANGELOG.md`, `scripts/test`
**Reuse:** the README's existing sections (extend; README lines 226 and 368 carry Claude-only wording); `scripts/test` helpers `holds`/`lacks`.
**Interfaces:** Consumes everything · Produces: a README that documents Codex requirements (Node ≥ 22.18, Git Bash on Windows, hooks must be trusted in `/hooks`, `AGENTS.md` 32 KiB cap and no `@import`, the IDE extension has no plugin support), install (`codex plugin marketplace add MParoczi/amp`, then `/plugins`), "Using both tools" (the Codex `notify` setting is user-level and alerts only on turn end; amp's own alerts come from the Stop hook; handoff via the ledger and `Tool:` line, the sync: when it runs per R7, the files it writes, mirror and winner rule, stopped cases, `.codex/amp.json` is never committed, models are per tool, no model copying), Codex limits (Codex plugins bundle no agents, so the sync writes `.codex/agents`; no panes or run row; `$amp:run|steps|models`; read-only roles rest on agent instructions unless the hook payload names the agent; questions in chat because `request_user_input` is Plan-mode only; the tests ran without a Codex binary), "Developing the plugin" rewritten for `src/` + `scripts/render`; a CHANGELOG `## 2.2.0 — 2026-12-17` entry; cross-tree purity cases.
**Docs:** this task is the docs.
**Commit:** `docs: Codex support, switching between tools; release 2.2.0`
**Depends on:** Task 1, Task 2, Task 3, Task 4, Task 5, Task 6a, Task 6b, Task 6c, Task 6d

- [ ] **Step 1: Failing tests** `scripts/test` cases: `tree-purity` — `lacks` over every file of `codex/skills/` (except `templates/`) and `codex/agents/` for `AskUserQuestion`, `SendMessage`, `TaskCreate`, `PushNotification`, `run_in_background`, `CLAUDE_PLUGIN_ROOT`, `/amp:`, `{{`, `<!-- claude`, `<!-- codex`; over every file of `skills/` (except `templates/`) and `agents/` for `spawn_agent`, `request_user_input`, `$amp:`, `{{`, `<!-- codex`; no file under `src/` is missing from a rendered tree unless single-tool; `readme-codex` — README holds `codex plugin marketplace add MParoczi/amp`, `Node`, `AGENTS.md`, `.codex/amp.json`, `Using both tools`, and no longer holds the line `**amp** is a Claude Code plugin` (README:3, reworded to name both tools); `changelog` — holds `## 2.2.0`.
- [ ] **Step 2: Run, expect FAIL** `bash scripts/test`
- [ ] **Step 3: Implement** README and CHANGELOG; fix any rendered-tree leaks the purity cases find by editing `src/` markers and re-rendering.
- [ ] **Step 4: Run, expect PASS** `bash scripts/render --check && bash scripts/test && claude plugin test . && claude plugin validate .`
- [ ] **Step 5: Docs** this task's content.
- [ ] **Step 6: Commit** with the Commit line's message.
