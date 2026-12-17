---
name: run
description: Shows the active amp run in this repository, its key, stage and one row per task, read from the run's ledger. Use when the user asks how an amp run is going, which stage or task it is at, or types $amp:run. The Codex counterpart of Claude Code's /amp-run pane. Read-only.
---

`<skills>` is the parent of this skill's directory (the directory that holds this `SKILL.md`).

# amp:run

Run `node "<skills>/../../hooks/amp-hook.ts" run` from the repository and show its output as it
is, in a code block. The first line is the status line (`amp <key> · <stage>…`), then one row per
task with its state. "No amp run in this repository." means there is no active run: say so. A
nonzero exit is a failure: report its message.

For more (fix rounds, parked items, rulings, the steps the run has off), read the ledger
`.amp/<key>/progress.md`. Change nothing: this skill only reports.
