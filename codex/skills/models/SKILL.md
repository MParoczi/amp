---
name: models
description: Shows and sets the personal amp model pins in .codex/amp.json, one per role (reviewer, implementer, checker, scout, escalation, fallback), each a model name or null for the session model. Use when the user wants to see or change which model an amp role runs on, or types $amp:models. The Codex counterpart of Claude Code's /amp-models pane.
---

`<skills>` is the parent of this skill's directory (the directory that holds this `SKILL.md`).

# amp:models

`.codex/amp.json` at the repository root is `{"models": {<role>: <model name or null>, …}}`. A
name is passed as `spawn_agent`'s `model`; `null`, like a missing key, means the session model.

| Role | Runs |
|---|---|
| `reviewer` | spec, plan and roadmap reviews, task and final reviews, their re-reviews |
| `implementer` | implementation, fix rounds 1–3, final and CI fixes |
| `checker` | the scoped re-review when the reviewer can't be resumed |
| `scout` | fact-finding |
| `escalation` | `amp-implementer` for fix rounds 4–5 and a BLOCKED retry |
| `fallback` | the re-dispatch when a model is unavailable |

1. **No file?** No role is pinned: to show, list all six as "session model" and stop. To set, on
   the default branch, a detached HEAD or a branch the `Branch:` line of an unmerged run's
   `.amp/<key>/progress.md` names, don't create it: say the file comes with the next amp:phase's branch sync (or a sync on
   a work branch no run owns), and stop. Otherwise tell the user that
   `node "<skills>/../../hooks/amp-hook.ts" sync --init` creates the file and commits the sync's
   other files on the current branch, then run it. A file that is not valid JSON: report it and
   change nothing.
2. **Show** the six roles with their pin, or "session model".
3. **Set** only what the user asked: each role must be one of the six keys above (otherwise name
   them and change nothing), each value a non-empty model name or `null`. Edit only those keys of
   `models`, keep everything else, and leave valid JSON. Then show the six again.
4. **Say** that a change applies at the next spawn (agents already running keep their model), and
   that the file is personal: the sync lists it in git's `info/exclude`, so it is never committed.
   Commit nothing.
