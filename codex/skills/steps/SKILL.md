---
name: steps
description: Shows or switches the amp steps a project can turn off (Grill, Tests, Verify, Document reviews, Task reviews, Final review, CI) in the amp configuration table of CLAUDE.md and AGENTS.md, then commits the change. Use when the user wants to see, turn on or turn off an amp step, or types $amp:steps. The Codex counterpart of Claude Code's /amp-steps pane.
---

`<skills>` is the parent of this skill's directory (the directory that holds this `SKILL.md`).

# amp:steps

Run the commands below from the repository.

1. **Show.** `node "<skills>/../../hooks/amp-hook.ts" steps` prints one `<Step>: on|off` line per
   step. Show them with what does not run when each is off:

   | Step | Off: what does not run |
   |---|---|
   | Grill | no interview and no gate; open decisions become rulings in the PR |
   | Tests | no new tests are written; existing tests stay green |
   | Verify | the local verify run before the PR is skipped |
   | Document reviews | no independent review of spec, plan or roadmap |
   | Task reviews | no per-task review and no fix loop |
   | Final review | no whole-branch review |
   | CI | the PR merges without waiting for checks |

   Stop here unless the user named a step and `on` or `off`.
2. **Switch.** `node "<skills>/../../hooks/amp-hook.ts" steps <Step> on|off` for each switch
   asked (the step name is case-insensitive, as in `steps task reviews off`). It edits every
   existing one of CLAUDE.md and AGENTS.md and keeps the rest of each file byte for byte; `Verify`
   off keeps its command in an HTML comment under the table, and on restores it. Report the lines
   it prints. A nonzero exit is a failure: report its message, commit nothing, and stop. When it
   changed one file and not the other, name the file it changed and tell the user to edit the
   other by hand; both are committed on the next `$amp:steps` call.
3. **Commit.** amp:phase needs a clean working tree, and the sync keeps the two files the same, so
   commit both on the current branch (never push), `<files>` being those of CLAUDE.md and
   AGENTS.md that exist: `git add -- <files>`, then
   `git commit -m "chore(amp): update step switches" -- <files>`. When every step asked was
   already set and neither file differs from the last commit, there is nothing to commit.
4. **Say when it applies.** A run whose ledger (`.amp/<key>/progress.md`) has an `Off:` line keeps
   the steps it recorded, so the change applies from the next run.
