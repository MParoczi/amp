/*
 * The amp ledger, `.amp/<key>/progress.md`, read the way the skills write it (spec §5.1): plain
 * lines, a few of known form, the last value of each winning. Pure: the hooks modules feed it text.
 */

export type Stage = 'grill' | 'gate' | 'design' | 'plan' | 'build' | 'ship' | 'merged' | 'stopped' | 'unknown'
export type Tool = 'claude' | 'codex'
export type TaskRow = { id: string; state: 'started' | 'fixing' | 'complete' | 'dropped'; text: string; round?: number; worktree?: string }
export type Run = {
  key: string; ledgerPath: string; stage: Stage; note: string; branch?: string; planPath?: string
  tasks: TaskRow[]; parked: number; rulings: number
  fallbacks: string[]; parallelOff?: string; off?: string[]; tail: string[]   // tail = last 5 non-blank lines
  tool?: Tool   // the tool that last started or resumed the run
}

/** The largest ledger the hooks read; a bigger one is skipped (spec §6). */
export const MAX_LEDGER = 4 * 1024 * 1024

const STAGES: readonly Stage[] = ['grill', 'gate', 'design', 'plan', 'build', 'ship', 'merged', 'stopped']
const TOOLS: readonly Tool[] = ['claude', 'codex']

/** Applies a task line to its row (spec §5.6): a line of known form sets the state, any other only the text. */
function applyTaskLine(row: TaskRow, text: string): void {
  row.text = text
  let m: RegExpMatchArray | null
  if ((m = text.match(/^started \((?:worktree (.+)|main tree), base /))) {
    row.state = 'started'
    delete row.round
    if (m[1]) row.worktree = m[1]
    else delete row.worktree
  } else if ((m = text.match(/^fix round (\d+)\//))) {
    row.state = 'fixing'
    row.round = Number(m[1])
  } else if (text.startsWith('rebased (base')) {
    row.state = 'started'
    delete row.round
  } else if (text.startsWith('complete') || text.startsWith('dropped')) {
    row.state = text.startsWith('complete') ? 'complete' : 'dropped'
    delete row.round
    delete row.worktree
  }
}

export function parseLedger(key: string, ledgerPath: string, text: string): Run {
  const run: Run = { key, ledgerPath, stage: 'unknown', note: '', tasks: [], parked: 0, rulings: 0, fallbacks: [], tail: [] }
  const lines = text.split(/\r?\n/).map(line => line.trimEnd()).filter(line => line !== '')
  const after = (line: string, prefix: string) => (line.startsWith(prefix) ? line.slice(prefix.length) : undefined)
  for (const line of lines) {
    let m: RegExpMatchArray | null
    let value: string | undefined
    if ((m = line.match(/^# amp ledger — plan: (.+?) — branch: (.+)$/))) [, run.planPath, run.branch] = m
    else if ((m = line.match(/^Stage: (\w+)(?: — (.*))?$/)) && STAGES.includes(m[1] as Stage)) {
      run.stage = m[1] as Stage
      run.note = m[2] ?? ''
    } else if ((value = after(line, 'Branch: '))) run.branch = value
    else if ((value = after(line, 'Plan: '))) run.planPath = value
    else if ((m = line.match(/^Task (\d+[a-z]?): (.*)$/))) {
      const [, id = '', rest = ''] = m
      let row = run.tasks.find(t => t.id === id)
      if (!row) run.tasks.push((row = { id, state: 'started', text: rest }))
      applyTaskLine(row, rest)
      if (rest.startsWith('minor (deferred)')) run.parked++
      const parked = rest.startsWith('complete') && rest.match(/\| (\d+) parked\)/)
      if (parked) run.parked += Number(parked[1])
    } else if (line.startsWith('Ruling: ')) run.rulings++
    else if ((value = after(line, 'Fallback: '))) run.fallbacks.push(value)
    else if ((value = after(line, 'Parallel: off — '))) run.parallelOff = value
    else if ((value = after(line, 'Off: '))) run.off = value === 'none' ? [] : value.split(', ')
    else if ((value = after(line, 'Tool: ')) && TOOLS.includes(value as Tool)) run.tool = value as Tool
  }
  run.tail = lines.slice(-5)
  return run
}

/** The number of `### Task N:` headings in a plan. */
export function planTaskCount(planText: string): number {
  return planText.match(/^### Task \d+[a-z]?:/gm)?.length ?? 0
}

/**
 * What the run row and `/amp-run` show after the stage: during build the active (started or fixing)
 * tasks in first-seen order (spec §5.7): none gives the next task, one its id and fix round, more
 * each id with its round. With active tasks and a known total, the done count follows. Otherwise ''.
 */
export function statusDetail(run: Run, total?: number): string {
  if (run.stage !== 'build') return ''
  const done = run.tasks.filter(t => t.state === 'complete').length
  const active = run.tasks.filter(t => t.state === 'started' || t.state === 'fixing')
  if (active.length === 0) return ` · task ${total === undefined ? done + 1 : `${Math.min(done + 1, total)}/${total}`}`
  const [one] = active
  const tasks = one && active.length === 1
    ? ` · task ${one.id}${one.state === 'fixing' ? ` · fix r${one.round}/5` : ''}`
    : ` · tasks ${active.map(t => (t.state === 'fixing' ? `${t.id} r${t.round}` : t.id)).join(', ')}`
  return `${tasks}${total === undefined ? '' : ` · ${done}/${total} done`}`
}

/** The run in one line, `amp <key> · <stage>` and its detail: `/amp-run`'s reply. */
export function statusText(run: Run, total?: number): string {
  return `amp ${run.key} · ${run.stage}${statusDetail(run, total)}`
}

type Candidate = { run: Run; mtimeMs: number }

/** The run of the newest ledger, any stage (the first of a tie). */
export function latestRun(candidates: Candidate[]): Run | undefined {
  let newest: Candidate | undefined
  for (const c of candidates) if (newest === undefined || c.mtimeMs > newest.mtimeMs) newest = c
  return newest?.run
}

/** The active run (spec §5.2): the newest ledger whose stage isn't merged. */
export function activeRun(candidates: Candidate[]): Run | undefined {
  return latestRun(candidates.filter(c => c.run.stage !== 'merged'))
}

/** The newest unmerged run that owns `branch` (spec R7): its Branch, or the default branch while it has none. */
export function ownerOf(candidates: Candidate[], branch: string | undefined, defaultBranch: string): Run | undefined {
  return branch === undefined ? undefined : activeRun(candidates.filter(c => branch === (c.run.branch ?? defaultBranch)))
}

/** A task's row in `/amp-run` and `$amp:run`: id, state, fix round and worktree directory. */
export function taskRow(t: TaskRow): string {
  return `  Task ${t.id} · ${t.state}${t.round === undefined ? '' : ` r${t.round}`}${t.worktree ? ` · ${t.worktree.split(/[\\/]/).at(-1)}` : ''}`
}

/** A path the ledger or git printed, made absolute: as written when absolute, else under the root. */
export function planFile(root: string, planPath: string): string {
  return /^([a-zA-Z]:)?[\\/]/.test(planPath) ? planPath : `${root.replace(/[\\/]+$/, '')}/${planPath}`
}

/** The alert a run's stage change to gate, stopped or merged raises. */
export function stageAlert(run: Run): string | undefined {
  if (run.stage === 'gate') return 'amp: grill summary ready — confirm to start the run'
  if (run.stage === 'stopped') return run.note ? `amp stopped: ${run.note}` : 'amp stopped'
  if (run.stage === 'merged') return `amp: merged — ${run.note}`
  return undefined
}

/**
 * The system-prompt section that tells a resumed session this branch has an unfinished run. When
 * another tool than `current` worked on it last, its agent sessions can't be resumed here.
 */
export function resumeText(run: Run, current?: Tool): string {
  const last = run.tasks.at(-1)
  return [
    `# amp run in progress (${run.key})`,
    `Stage: ${run.stage}${run.note ? ` — ${run.note}` : ''}`,
    `Ledger: ${run.ledgerPath}`,
    run.branch && `Branch: ${run.branch}`,
    run.planPath && `Plan: ${run.planPath}`,
    last && `Last task line: Task ${last.id}: ${last.text}`,
    current && run.tool && run.tool !== current && `Last worked on in ${run.tool}; agent sessions from there can't be resumed: use fresh agents and the checker fallback.`,
    `An unfinished amp run owns this branch. When the user asks to continue, resume it with amp:phase ${run.key}: the ledger and git log are the ground truth. Don't start unrelated work on this branch without saying so.`,
  ].filter(Boolean).join('\n')
}
