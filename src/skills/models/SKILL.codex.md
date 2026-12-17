---
name: models
description: Shows and sets the personal amp model pins in .codex/amp.json, one per role (reviewer, implementer, checker, scout, escalation, fallback), each a model name or null for the session model. Use when the user wants to see or change which model an amp role runs on, or types $amp:models. The Codex counterpart of Claude Code's /amp-models pane.
---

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

1. **No file?** No role is pinned: to show, list all six as "session model" and stop. To set,
   create it first, on any branch, as
   `{"models": {"reviewer": null, "implementer": null, "checker": null, "scout": null, "escalation": null, "fallback": null}}`
   (indented two spaces), and add the line `/.codex/amp.json` to the file
   `git rev-parse --git-path info/exclude` prints (relative to the repository root) unless a line
   there already reads `/.codex/amp.json` or `.codex/amp.json`. A file that is not valid JSON:
   report it and change nothing.
2. **Show** the six roles with their pin, or "session model".
3. **Set** only what the user asked: each role must be one of the six keys above (otherwise name
   them and change nothing), each value a non-empty model name or `null`. Edit only those keys of
   `models`, keep everything else, and leave valid JSON. Then show the six again.
4. **Say** that a change applies at the next spawn (agents already running keep their model), and
   that the file is personal: git's `info/exclude` lists it, so it is never committed.
   Commit nothing.
