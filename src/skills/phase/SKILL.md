---
name: phase
description: Use FIRST, before exploring, asking or coding, whenever the user wants something that ends in code or repo changes. That includes a pasted roadmap phase prompt, `/amp:phase 04`, a feature, a bug fix, a hotfix, or a framework/tooling change. It runs the whole amp pipeline on one branch. The Grill-me-style Q&A is the only approval gate. After it, the run is autonomous (design → plan → subagent build with reviews → docs → PR via gh → CI → merge into the default branch) unless user-only input is needed. It supersedes grill-me and Superpowers' brainstorming, writing-plans, subagent-driven-development and finishing-a-development-branch. For a blank folder or a new project, use amp:roadmap first.
argument-hint: "[phase id | prompt file path]"
effort: high
---

# amp:phase

Announce: "Using amp:phase: grill first, then I run autonomously to a merged PR."

If grill-me/grilling or Superpowers skills are also available, don't invoke them:
amp carries their combined workflow. If the project has a blank or near-blank tree and no roadmap,
switch to **amp:roadmap**.

## The pipeline

| # | Stage | Skill | Output |
|---|---|---|---|
| 0 | Intake + preflight | this skill | phase resolved, config read, tree clean, workspace |
| 1 | Grill (**the only gate**) | `amp:grill` | `decisions.md`, confirmed summary, branch name |
| 2 | Branch | this skill | `<type>/<NN>-<slug>` from the fresh default branch |
| 3 | Design | `amp:design` | reviewed spec |
| 4 | Plan | `amp:plan` | reviewed plan; spec + plan committed |
| 5 | Build | `amp:build` | reviewed atomic task commits, final review clean |
| 6 | Ship | `amp:ship` | docs + close-out, PR, green CI, merged, synced |

Load each stage's skill when the stage starts, not before. Load `amp:lean` at stage 3 and keep it
for the rest of the run. Bug or hotfix work: load `amp:debug` at stage 0 and investigate before
the grill.

## 0. Intake and preflight

1. **Resolve the phase.** An argument `04`/`P04` finds the prompt file in the roadmap's prompt
   directory. A path is read directly. A pasted prompt is used as is. A plain request (no roadmap
   phase) is attributed to the phase it belongs to: the roadmap phase whose area it changes, or the
   current phase. Its id is used for the branch.
2. **Phase id `NN`**: the roadmap's number, two digits (`P04` → `04`). **Type**: from the prompt's
   Branch line, else `feature` (new capability), `bugfix` (defect fix), `hotfix` (urgent fix of
   something released or broken on the default branch), or `framework` (tooling, build, CI,
   scaffolding, process, docs structure). **Slug**: kebab-case, 2–5 words.
3. **Preflight:** `git status` must be clean (otherwise **stop**: never stash or discard the user's
   work). Then `git fetch`, switch to the default branch, `git pull --ff-only`. Check
   `gh auth status` and that a remote exists (if not, note it; amp:ship stops there).
   Then check the project files of both tools without writing. First `node --version`: when `node`
   is missing or older than 22.18, report "needs Node ≥ 22.18" and {{claude: continue without the CLI; at step 5 ledger `Ruling: sync skipped — node not found — the session-start sync still ran` (for an old one, `node <version> too old` in place of `node not found`), and skip the sync after branching too.}}{{codex: **stop**: amp's Codex hooks and sync need it.}}
   Otherwise run
   `node "{{claude: ${CLAUDE_PLUGIN_ROOT}/hooks/amp-hook.ts}}{{codex: <skills>/../../hooks/amp-hook.ts}}" sync --init --report`;
   its nonzero exit (the instruction files differ in a way amp won't settle) is a **stop** with its
   message.
4. **Read the project's amp configuration** (see below), including the steps it turns off (see
   Steps a project can turn off), from {{claude: `CLAUDE.md`}}{{codex: `AGENTS.md`}}, or from {{claude: `AGENTS.md`}}{{codex: `CLAUDE.md`}} when
   that file is missing or the report's `would write:` line lists it (the sync would write it
   from the other file: they are mirrors). Prerequisites: if the roadmap shows earlier phases
   incomplete, tell the user and stop unless they say to proceed.
5. `WS=$(bash "${CLAUDE_PLUGIN_ROOT}/skills/build/scripts/amp-workspace" <NN>-<slug>)`.
<!-- codex -->
   On Windows, when `bash` is WSL's (`bash --version` shows no `msys`, or `uname` no `MINGW` or
   `MSYS`), run this and every later amp helper script with Git Bash's own `bash.exe`, in Git's
   `bin` folder (`& "$env:ProgramFiles\Git\bin\bash.exe" <script> …`).
<!-- /codex -->
   If `$WS/progress.md` or `$WS/decisions.md` already exists, **resume** at the stage they show
   (with `git log` and the branch as ground truth) instead of restarting, and append the `Stage:`
   line of the stage it continues (creating the ledger first, as below, if only `decisions.md` exists). Otherwise create
   the ledger `$WS/progress.md` with the header `# amp ledger — <NN>-<slug>` and the line
   `Stage: grill`. Right after creating the ledger, append `Off: <names>` (the steps that are off,
   in the order of Steps a project can turn off, joined by ", ") or `Off: none`. With at least one
   step off, tell the user `Steps off for this project: <names>.` The line is written once, at
   ledger creation: a resumed run never rewrites it and doesn't repeat the notice.
   Then append `Tool: {{claude: claude}}{{codex: codex}}`, on a new run and on a resume whose last
   `Tool:` line is missing or names the other tool. A run continued from the other tool resumes
   from the ledger and `git log` alone: its agent sessions can't be resumed here, so use fresh
   agents and the checker fallback.
<!-- codex -->
   When a resumed run has a `Branch:` line and that branch lacks a
   `.codex/agents/amp-<role>.toml` (`git cat-file -e <branch>:.codex/agents/amp-<role>.toml` fails
   for one of the four roles; the run started on Claude Code), switch to that branch and run
   `node "<skills>/../../hooks/amp-hook.ts" sync --init` there. Its `chore(amp): sync …` commit of
   the agent files on the phase branch is intended: the run owns the branch. Then stop once for
   the Codex restart, as after the post-branch sync in 1–2.
<!-- /codex -->

## 1–2. Grill, then branch

Run `amp:grill`. After the user confirms: `git switch -c <type>/<NN>-<slug>` from the updated
default branch, then
`node "{{claude: ${CLAUDE_PLUGIN_ROOT}/hooks/amp-hook.ts}}{{codex: <skills>/../../hooks/amp-hook.ts}}" sync --init`:
it creates and commits the other tool's files on the phase branch (`chore(amp): sync …`); a
nonzero exit is a stop with its message. Then append `Branch: <branch>` and `Stage: design` to the
ledger. This is the start of autonomy.{{codex:  If the sync wrote any `.codex/agents/amp-*.toml` (its `wrote:` line lists them), stop once: append `Stage: stopped — restart Codex to load amp's agents (they were just installed), then say "continue"`, send that one short message, and resume from the ledger in the next session (stop 1, a user-only action).}}

When `Grill` is off, don't run amp:grill and ask nothing; for a bug or hotfix, still run the
amp:debug investigation first. Write `$WS/decisions.md` yourself from the request and the sources
amp:grill §0 names, settling each decision they leave open with a ruling, ledgered as usual
(`Ruling: <decision> — <why> — <cost if wrong>`), so amp:ship lists it in the PR. No
`Stage: gate` line is written; branch and append `Branch:` and `Stage: design` as above. The
project's `Grill | off` row is the approval: autonomy starts at intake, with the same
pre-authorized set and every stop. A request so vague that every reading is a guess is stop 4,
not a ruling. amp:grill run directly and amp:roadmap ignore this switch.

## The autonomy contract (after the grill confirmation, or from intake when `Grill` is off)

No check-ins, no "should I continue?", no progress questions. **Rulings, not stalls:** decide
conflicts, ambiguities and plan defects yourself, with the spec as the authority. Ledger each as
`Ruling: <decision> — <why> — <cost if wrong>`; the PR lists them all.

**Stop only for:**
1. **User-only input:** a visual or physical judgment you can't make from renders or output,
   authentication (`! gh auth login`, a CLI login, OAuth), credentials or secrets, a physical
   action, or a paid or external-account action.
2. A destructive or irreversible operation **outside** the pre-authorized set. Pre-authorized:
   create the phase branch, commit, push the phase branch, open the PR, re-run CI, merge after
   green (with `CI` off, after opening the PR), tag per project config, delete the merged phase
   branch, and rebase, remove and delete amp:build's own task worktrees (`$WS/wt-*`) and
   `amp-wt-*` branches.
3. A security-sensitive action, or a project-specific stop rule from the amp configuration.
4. A plan so broken that every path forward is a guess; when `Grill` is off, a request so vague
   that every reading is a guess; or a cap tripped in amp:ship (verify, CI, merge protection).

When stopping, first append `Stage: stopped — <what is needed>` to the ledger, then send one short
message saying exactly what is needed and why. {{claude: Send a PushNotification if that tool is available.}}{{codex: amp's `Stop` hook raises the alert.}}
Wait, then resume from the ledger and append the `Stage:` line of the stage it continues.

## Model routing

<!-- claude -->
Reviewer and implementer run at high effort, checker and scout at medium. The model of each task
type is the user's choice, set in the plugin's settings (`/amp-models`, or the amp rows under
`/config`).
<!-- /claude -->
<!-- codex -->
Reviewer and implementer run at high effort, checker and scout at medium (their
`.codex/agents/amp-<role>.toml`, written by the sync). The model of each role is the user's
choice, pinned in `.codex/amp.json` (`$amp:models` edits it; personal, never committed):
`models.<role>`, and `models.escalation` and `models.fallback`; `null` = the session model, and
so is a missing file or key.
<!-- /codex -->

| Role | Runs as |
|---|---|
| Orchestrator: grill, design, plan, rulings, ship | main session (`/model`) |
| Fact-finding: codebase, docs, versions, CI logs | `amp:scout` |
| Spec / plan / roadmap review, task review, final whole-branch review, and their re-reviews | `amp:reviewer` |
| Implementation, fix rounds 1–3, final and CI fixes | `amp:implementer` |
| Fix rounds 4–5, a BLOCKED retry (escalation) | `amp:implementer` + `model` |
| Scoped re-review fallback (reviewer not resumable) | `amp:checker` |
| Re-dispatch when a model is unavailable (fallback) | same agent + `model` |

<!-- claude -->
**Dispatch amp agents without a `model` parameter:** the plugin assigns each its configured model.
Pass `model` only for escalation and fallback, with the value the **amp model routing** section of
your system prompt names. Never set `CLAUDE_CODE_SUBAGENT_MODEL`: it outranks the settings.
<!-- /claude -->
<!-- codex -->
**Spawning.** Every dispatch is a `spawn_agent` call with `agent_type: "amp-<role>"` and the
filled dispatch template as `message`. Read `.codex/amp.json` and pass `model` when the role's pin
is not `null`: `models.<role>`, for escalation `models.escalation`, for fallback
`models.fallback`; with `null`, pass no `model`. Spawn independent agents (parallel scouts) before
waiting on any of them. Before the post-branch sync of a first Codex run,
`.codex/agents/amp-scout.toml` may not exist yet: then the grill's fact-finding runs in the main
session, ledgered once as
`Ruling: amp-scout agent not installed yet — fact-finding done in the main session — slower, same facts`.
If `agent_type` is unknown although its `.codex/agents/amp-<role>.toml` exists (written after this
session started), stop: tell the user to restart Codex and say "continue".

Codex has two multi-agent versions; follow the one whose tools you have:

- **v2** (`followup_task` exists): every spawn also passes `task_name: "<role>_<task id>"` and
  `fork_turns: "none"`. A name uses only lowercase letters, digits and `_` (task `3a` stays `3a`)
  and never repeats: add `_r<R>` in fix round R, `_retry<k>` for the k-th BLOCKED retry and
  `_redo` for a dropped task's redo. For example `implementer_3`, `reviewer_3`, `checker_3_r2`,
  `implementer_3_r4`, `scout_<short_slug>`, `reviewer_spec`, `reviewer_plan`, `reviewer_roadmap`,
  `reviewer_final`, `implementer_final`, `checker_final`, `implementer_ci_<k>` (the k-th CI fix).
  Without `fork_turns: "none"` the spawn forks your whole history into the agent, which breaks
  reviewer independence and multiplies context cost; the brief is the agent's only context.
  `wait_agent` only reports that a wait finished and each agent's status contract arrives as a
  message: call `wait_agent` again until every spawned agent's message has arrived.
- **v1** (no `followup_task`): `wait_agent` returns the agent's result.

A `wait_agent` timeout means wait again.

**Resuming.** A live implementer (fix rounds 1–3, after `NEEDS_CONTEXT`) and a live reviewer (its
re-reviews: fix rounds, the final fix wave, a document's confirmation) are resumed, never spawned
again: `followup_task` (v2) or `send_input` (v1), and `resume_agent` first when the agent was
closed. Only when that fails is a fresh agent spawned: `amp-checker` for a fix round, `amp-reviewer`
for a document.

**Closing.** Close with `close_agent` each checker and scout as soon as its result is read, each
reviewer when its task is complete or dropped or its document's confirmation ends (at once when
nothing loops), and each implementer when its task is complete or dropped, or before any fresh
implementer spawn for the same task (round 4, a BLOCKED retry).
<!-- /codex -->

**Fallback (automatic, no question):** when a dispatch fails because its model is unavailable
(usage/rate limit, 429, overloaded), re-dispatch the same prompt with the fallback model, ledger
`Fallback: <role> → <model> (<error class>)`{{codex:  (`session model` for `<model>` when `models.fallback` is `null`)}}, and keep that role on it for the rest of the run.
If the failed dispatch already ran on the fallback model, wait briefly and retry once, then stop
and tell the user. The main session can't switch its own model: if the **session** hits a limit,
tell the user to run `/model <another model>` and say "continue". The workspace and ledger make
the resume exact. Record every fallback in the PR's Rulings.

## Project amp configuration

Projects declare their specifics in {{claude: `CLAUDE.md`}}{{codex: `AGENTS.md` (equal to `CLAUDE.md` after a sync)}} under a heading `## amp configuration`: a table of
key → value. Every key is optional and has a default:

| Key | Default |
|---|---|
| Roadmap | `docs/roadmap/ROADMAP.md` |
| Phase prompts | `docs/roadmap/prompts/` |
| Specs / Plans | `docs/amp/specs/` · `docs/amp/plans/` |
| Dispatch skills | none. Project skills every implementer/reviewer/checker loads (may be conditional, e.g. "X when touching drivers") |
| Verify | the repo's documented test + lint + typecheck + build commands; `off` skips amp:ship's verify step |
| Grill | on. `off`: see Steps a project can turn off |
| Tests | on. `off`: see Steps a project can turn off |
| Document reviews | on. `off`: see Steps a project can turn off |
| Task reviews | on. `off`: see Steps a project can turn off |
| Final review | on. `off`: see Steps a project can turn off |
| CI | on. `off`: see Steps a project can turn off |
| Design process | none. Steps amp:design runs for UX-bearing work |
| Parallel tasks | 3. How many plan tasks amp:build runs at once; 1 runs them one at a time |
| Merge method | merge commit |
| Close-out | roadmap status row → Complete |
| Versioning / tags | none |
| Stop rules | none. Extra project-specific stop conditions |

## Steps a project can turn off

Every step is on unless the project's amp configuration sets its row to `off`. Spec, plan, PR,
merge, docs sweep and close-out always run. The user's {{claude: `/amp-steps` pane}}{{codex: `$amp:steps` skill}} edits these rows.

| Step | Off: what does not run | Owner |
|---|---|---|
| Grill | the interview and its gate; intake writes `decisions.md` and rules on what is open | amp:phase |
| Tests | new tests: plans carry no test steps and implementers write none | amp:plan, amp:build |
| Verify | the local verify run before the PR and every re-verify | amp:ship |
| Document reviews | the independent spec, plan and roadmap reviews; the self-reviews stay | amp:design, amp:plan, amp:roadmap |
| Task reviews | the per-task review and its fix loop: an implementer's `DONE` completes the task | amp:build |
| Final review | the whole-branch review; parked findings reach the PR untriaged | amp:build |
| CI | the CI watch: the PR merges without waiting for checks | amp:ship |

**Values.** Compare after trimming whitespace and backticks, ignoring letter case. A missing row
or `on` is on; `off` is off. Any other value of the six on/off rows is read as on and ledgered as
`Ruling: <Key> "<value>" read as on — only on and off are valid — the step runs`; a stage run
without a ledger states that ruling in its final report. `Verify` has no invalid value: anything
but `off` is the command.

**Where a stage reads them.** A step is off when the ledger's `Off:` line (intake step 5) names
it. When the ledger has no `Off:` line, or there is no ledger (a stage skill run on its own), the
step is off when the table sets it to `off`. An `Off:` line wins over the table, so a table edit
made during a run takes effect on the next run. When the ledger's `Off:` line leaves `Verify` on
but its row reads `off`, the verify command is the one in the
`<!-- amp Verify command: … -->` line under the table; with no such line, the repo's documented
commands.

**The `Tests: off` line.** With `Tests` off, the plan's Global Constraints and every implementer
dispatch that carries none end with this line, verbatim:

`Tests: off — write no new tests; fix an existing test the change breaks in the same commit; missing tests are not a finding.`

A step turned off overrides any sentence in an amp skill that describes it as always happening.

## Red flags

| Thought | Reality |
|---|---|
| "Small change, skip the grill" | Grill what is open, even if it's one round. The summary gate always happens. Only the project's `Grill` row at `off` skips it. |
| "I'll write this bit of code myself" | Product code comes from amp:implementer, reviewed. |
| "CI is slow, merge anyway" | Merge only after green, or stop at the cap. |
| "Better ask before merging" | The grill confirmation (or the `Grill` row at `off`) pre-authorized it. Merge on green. |
| "The model failed, I'll ask what to do" | Fall back to the fallback model automatically and ledger it. |
| "Dirty tree, I'll stash it" | Never touch the user's uncommitted work. Stop and ask. |
