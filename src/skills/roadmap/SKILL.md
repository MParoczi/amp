---
name: roadmap
description: Use when starting a NEW project in a blank or nearly blank folder (after the user's opening prompt), when the user asks for a project roadmap or phase plan, or when an existing amp roadmap needs revising (add, split, reorder or re-scope phases). It grills the whole project, researches the stack with scouts, and writes an A-to-Z roadmap of numbered, shippable phases. Each phase gets a self-contained prompt that `/amp:phase NN` executes in a fresh session. It also writes CLAUDE.md and AGENTS.md with the project's amp configuration, the current tool's model settings and, through amp's sync, the other tool's files, reviews everything independently, and makes the initial commit (and GitHub repo if chosen).
argument-hint: "[revise: <what changes>]"
effort: high
---

# amp:roadmap

The roadmap describes the whole project from A to Z, as phases that each run through amp:phase as
one branch and one merged PR. The phase prompts are the contract a future session executes with no
memory of this one, so they must stand on their own.
<!-- codex -->

Every dispatch below is a `spawn_agent` call with `agent_type: "amp-<role>"`; spawning, resuming
and closing follow amp:phase, Model routing. In a new project `.codex/agents/amp-<role>.toml`
doesn't exist until the sync in §4 (Commit and publish). Until then, and in any project while that
file doesn't exist, the grill's fact-finding runs in the main session, recorded once as
`Ruling: amp-scout agent not installed yet — fact-finding done in the main session — slower, same facts`,
and the review spawns the built-in `default` agent with the `developer_instructions` of
`<skills>/../agents/amp-reviewer.toml` ahead of the filled template, recorded as
`Ruling: amp-reviewer agent not installed yet — the review ran as a default agent with the reviewer's instructions — same instructions, session effort`.
<!-- /codex -->

## Mode

- **New:** the folder has no roadmap and little or no code. Proceed below.
- **Revise** (a roadmap exists, or the argument starts with `revise`): grill only the change, then
  edit ROADMAP.md and the affected prompts (renumbering is allowed only for phases not started).
  Ship it as a `framework/<NN>-roadmap-<slug>` branch through amp:ship. `<NN>` is the next pending
  phase's id.

## 1. Discuss and grill the project (`amp:grill`, project scope)

Let the user's opening prompt and first answers shape it. The tree to cover:

- vision, users, the problem, what "done" means for v1, explicit non-goals
- platform(s), distribution, offline or online, data and integrations, privacy and secrets
- stack: the user's preference, or 2–3 researched options with a recommendation (dispatch
  `amp:scout`s for current versions and trade-offs; verify library facts via Context7/web, never
  from memory)
- quality bar: test doctrine (TDD? coverage floors? e2e?), lint/format, accessibility, i18n,
  performance budgets
- design ambition for UI projects (design system? a design process to run per surface?)
- repo and delivery: GitHub (name, private/public, `gh repo create`), CI on GitHub Actions (which
  gates), versioning (default: SemVer, patch per phase, minor per milestone with an annotated tag,
  1.0.0 at release), merge method (default: merge commit)
- project-specific safety or stop rules (e.g. "never touch production hardware before phase X")
<!-- claude -->
- models: the session model for the orchestrator, and the amp plugin's model per task type
  (reviewer, implementer, checker, scout, escalation, fallback; `/amp-models`), reviewer and
  implementer at high effort, checker and scout at medium. Keep the user's current settings
  unless they want otherwise
<!-- /claude -->
<!-- codex -->
- models: the session model for the orchestrator, and the model each amp role runs on
  (reviewer, implementer, checker, scout, escalation, fallback; pinned in the personal
  `.codex/amp.json`, otherwise the session model), reviewer and implementer at high effort,
  checker and scout at medium. Keep the user's current settings unless they want otherwise
<!-- /codex -->

**Last grill round: the phase outline.** Propose the phase table (id, type, title, one-line
deliverable, depends-on, milestone) and ask whether the granularity, order and cut lines are right.
Iterate until confirmed. The confirmed summary is the gate: after it, write everything without
asking.

### Phase design rules

- **Phase 00 is `framework`:** repo, toolchain, a skeleton that builds and runs, CI with the core
  gates, conventions, and the project's own convention/testing skills if the project warrants them
  (listed later as Dispatch skills).
- Every phase is a **vertical, demoable, shippable increment** that ends green and is sized for one
  session and one PR (roughly 3–12 plan tasks). Split anything larger.
- Order: foundation → walking skeleton → **riskiest unknowns early** (spikes as their own phases)
  → features by value → hardening → release. Dependencies are explicit and only point backwards.
- Types: `framework` (tooling, infra, process, scaffolding), `feature`, and `bugfix`/`hotfix` only
  when a roadmap phase is a planned fix.
- Group phases into milestones. A milestone-completing phase bumps minor and tags.
- Leave cross-cutting quality work (audit, security review, performance, docs, release) as explicit
  late phases, and don't pretend earlier phases make it unnecessary.

## 2. Write the files

From `${CLAUDE_SKILL_DIR}/templates/`:

1. `docs/roadmap/ROADMAP.md` from `ROADMAP.md`, with the status table listing every phase as
   Pending.
2. `docs/roadmap/prompts/<NN>-<slug>.md`, one per phase, from `phase-prompt.md`. Each prompt
   carries its own context, links to research, decisions already made (so the phase grill doesn't
   re-ask them) and the **open decisions** its grill must settle.
3. `CLAUDE.md` and `AGENTS.md` from `PROJECT.md`, the two byte for byte equal: project summary,
   binding rules, stack, and the `## amp configuration` table. Only put in it what a session can't
   derive from the code. Keep it well under Codex's 32 KiB cap for instruction files
   (`project_doc_max_bytes`).
4. {{claude: `.claude/settings.json` from `settings.json`: the session model, high effort.}}{{codex: `.codex/config.toml` from `config.toml`: `model` is the session model, `model_reasoning_effort = "high"`.}} Merge
   into an existing file rather than replacing it. The other tool's files come from the sync in
   §4 (Commit and publish).
5. Research notes the scouts produced go to `docs/research/` (cited by the prompts).
6. `.gitignore` with the stack's ignores. `.amp/` ignores itself.

## 3. Review

Dispatch `amp:reviewer` with `${CLAUDE_PLUGIN_ROOT}/skills/build/prompts/document-review.md` (mode: roadmap), passing
ROADMAP.md, the prompts directory, {{claude: CLAUDE.md}}{{codex: AGENTS.md}} and the grill decisions. Fix Critical/Important
issues and run one confirmation re-review: resume the same reviewer {{claude: via SendMessage}}{{codex: (amp:phase, Model routing: Resuming)}}
with "Confirmation re-review: the document changed; verify each Critical/Important issue you raised
is resolved and flag only new Critical/Important problems in the changes." If the resume fails,
dispatch a fresh reviewer with the document-review template.
Record residual rulings in the final report.

When `Document reviews` is off (amp:phase, Steps a project can turn off; only a revision in a
project whose table sets it), skip this review; the final report says the documents were not
reviewed.

## 4. Commit and publish

- `git init -b main` if needed. Then `node --version`: when `node` is missing or older than 22.18,
  {{claude: skip the sync and say in the report that the Codex files come with amp:phase's sync once Node ≥ 22.18 is installed.}}{{codex: **stop**: amp's Codex hooks and sync need it.}} Otherwise run
  `node "{{claude: ${CLAUDE_PLUGIN_ROOT}/hooks/amp-hook.ts}}{{codex: <skills>/../../hooks/amp-hook.ts}}" sync --init`: with no commit yet it only writes,
  enabling amp in both tools' settings files, adding the other tool's settings file and amp's
  Codex agents (`.codex/agents/amp-*.toml`), so the first commit holds both tools' files. A
  nonzero exit is a **stop** with its message.{{codex:  Then write the role pins the grill chose into `.codex/amp.json` (`models.<role>`).}}
- The roadmap commit is the **one exception** to branch-first: there is no default branch to
  branch from yet. Commit everything to `main` (`.codex/amp.json` stays out: it is personal, and
  the sync listed it in git's exclude file):
  `docs(roadmap): project roadmap, phase prompts and amp configuration`.
- If the grill chose GitHub: `gh repo create <name> --<private|public> --source . --push`. This was
  confirmed in the grill, so it is pre-authorized. `gh` not authenticated → stop and ask for
  `! gh auth login`.
- Report: the phase table, where the files are, residual rulings, and the next step: "open a
  fresh session here and run `/amp:phase 00`".{{codex:  If the sync wrote any `.codex/agents/amp-*.toml` (its `wrote:` line lists them), say the fresh session is needed once: it loads amp's agents, which were just installed.}}
