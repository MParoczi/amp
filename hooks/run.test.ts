import { describe, expect, test } from 'claude-code/testing'

import { activeRun, latestRun, ownerOf, parseLedger, planFile, planTaskCount, resumeText, stageAlert, statusDetail, statusText } from './run.ts'

const LEDGER = '.amp/04-x/progress.md'

/** One ledger line of every form a mod reads, plus free text. */
const FIXTURE = [
  '# amp ledger — 04-x',
  'Stage: grill',
  'free text the parser ignores',
  'Stage: build — tasks',
  'Branch: feature/04-x',
  'Plan: docs/amp/plans/p.md',
  'Task 1: complete (commits a..b, review clean)',
  'Task 2: minor (deferred): x',
  'Task 2: complete (commits c..d, review clean | 2 parked)',
  '',
  'Task 3a: fix round 2/5 (1 addressed, 1 open — y; commits e..f)',
  'Ruling: r — w — c',
  'Fallback: reviewer → sonnet (429)',
  'Parallel: off — conflict',
  '',
].join('\r\n')

/** Four tasks in worktrees, their lines interleaved: fix rounds, a completion, a drop and a rebase. */
const PARALLEL = [
  'Stage: build',
  'Task 1: started (worktree .amp/k/wt-1, base a1)',
  'Task 2: started (worktree .amp/k/wt-2, base a1)',
  'Task 3: started (worktree .amp/k/wt-3, base a1)',
  'Task 4: started (worktree .amp/k/wt-4, base a1)',
  'Task 1: fix round 2/5 (…)',
  'Task 3: fix round 1/5 (…)',
  'Task 4: fix round 1/5 (…)',
  'Task 2: complete (commits a..b, review clean)',
  'Task 2: minor (deferred): x',
  'Task 3: dropped — conflict',
  'Task 4: rebased (base c3)',
].join('\n')

describe('amp ledger parser', () => {
  test('every line form is read, the last value winning', async () => {
    const run = parseLedger('04-x', LEDGER, FIXTURE)
    expect(run.key).toBe('04-x')
    expect(run.ledgerPath).toBe(LEDGER)
    expect(run.stage).toBe('build')
    expect(run.note).toBe('tasks')
    expect(run.branch).toBe('feature/04-x')
    expect(run.planPath).toBe('docs/amp/plans/p.md')
    expect(run.tasks.map(t => t.id)).toEqual(['1', '2', '3a'])
    expect(run.tasks.map(t => t.state)).toEqual(['complete', 'complete', 'fixing'])
    expect(run.tasks[2]?.text).toBe('fix round 2/5 (1 addressed, 1 open — y; commits e..f)')
    expect(run.tasks[2]?.round).toBe(2)
    expect(run.parked).toBe(3)
    expect(run.rulings).toBe(1)
    expect(run.fallbacks.length).toBe(1)
    expect(run.parallelOff).toBe('conflict')
    expect(run.tail.length).toBe(5)
    expect(run.tail[4]).toBe('Parallel: off — conflict')
  })

  test('parallel tasks keep their own state, fix round and worktree', async () => {
    const run = parseLedger('k', LEDGER, PARALLEL)
    expect(run.tasks.map(t => t.state)).toEqual(['fixing', 'complete', 'dropped', 'started'])
    expect(run.tasks[0]).toMatchObject({ round: 2, worktree: '.amp/k/wt-1' })
    expect(run.tasks[1]?.worktree).toBeUndefined()
    expect(run.tasks[2]?.round).toBeUndefined()
    expect(run.tasks[2]?.worktree).toBeUndefined()
    expect(run.tasks[3]?.round).toBeUndefined()
    expect(run.tasks[3]?.worktree).toBe('.amp/k/wt-4')
    expect(run.note).toBe('')
  })

  test('Off: lines give the steps off, none giving none and the last line winning', async () => {
    expect(parseLedger('k', 'p', 'Stage: build\nOff: Tests, CI\n').off).toEqual(['Tests', 'CI'])
    expect(parseLedger('k', 'p', 'Off: none\n').off).toEqual([])
    expect(parseLedger('k', 'p', 'Stage: build\n').off).toBeUndefined()
    expect(parseLedger('k', 'p', 'Off: Tests\nOff: none\n').off).toEqual([])
  })

  test('a line that sets no state starts a new row as started', async () => {
    expect(parseLedger('k', LEDGER, 'Task 5: minor (deferred): x').tasks.map(t => [t.id, t.state])).toEqual([['5', 'started']])
  })

  test('the old header gives plan and branch; a stage-less ledger is unknown', async () => {
    const run = parseLedger('k', LEDGER, '# amp ledger — plan: p.md — branch: b\n')
    expect(run.planPath).toBe('p.md')
    expect(run.branch).toBe('b')
    expect(run.stage).toBe('unknown')
    expect(run.tasks).toEqual([])
    expect(run.parked).toBe(0)
  })

  test('the status text names the active tasks with their fix rounds', async () => {
    const run = parseLedger('04-x', LEDGER, FIXTURE)
    expect(statusText(run, 7)).toBe('amp 04-x · build · task 3a · fix r2/5 · 2/7 done')
    expect(statusText(run)).toBe('amp 04-x · build · task 3a · fix r2/5')
    const one = ['Stage: build', 'Task 2: complete (…)', 'Task 3: complete (…)', 'Task 1: started (main tree, base a)'].join('\n')
    expect(statusText(parseLedger('k', LEDGER, one), 7)).toBe('amp k · build · task 1 · 2/7 done')
    expect(statusText(parseLedger('k', LEDGER, 'Stage: build\nTask 1: complete (…)'), 7)).toBe('amp k · build · task 2/7')
    expect(statusText(parseLedger('k', LEDGER, PARALLEL), 7)).toBe('amp k · build · tasks 1 r2, 4 · 1/7 done')
    expect(statusText(parseLedger('k', LEDGER, PARALLEL))).toBe('amp k · build · tasks 1 r2, 4')
    expect(statusText(parseLedger('04-x', LEDGER, 'Stage: gate'), 7)).toBe('amp 04-x · gate')
  })

  test('the detail is everything the status text prints after the stage', async () => {
    const one = ['Stage: build', 'Task 2: complete (…)', 'Task 3: complete (…)', 'Task 1: started (main tree, base a)'].join('\n')
    const cases = [
      [parseLedger('04-x', LEDGER, FIXTURE), 7], [parseLedger('04-x', LEDGER, FIXTURE), undefined],
      [parseLedger('k', LEDGER, one), 7], [parseLedger('k', LEDGER, 'Stage: build\nTask 1: complete (…)'), 7],
      [parseLedger('k', LEDGER, PARALLEL), 7], [parseLedger('k', LEDGER, PARALLEL), undefined],
      [parseLedger('04-x', LEDGER, 'Stage: gate'), 7],
    ] as const
    for (const [run, total] of cases) expect(statusDetail(run, total)).toBe(statusText(run, total).slice(`amp ${run.key} · ${run.stage}`.length))
    expect(statusDetail(parseLedger('04-x', LEDGER, FIXTURE), 7)).toBe(' · task 3a · fix r2/5 · 2/7 done')
    expect(statusDetail(parseLedger('04-x', LEDGER, 'Stage: gate'), 7)).toBe('')
  })

  test('plan tasks are counted by their headings', async () => {
    expect(planTaskCount('### Task 1: a\n### Task 2a: b')).toBe(2)
    expect(planTaskCount('# Plan\n### Tasks\n#### Task 1: no')).toBe(0)
  })

  test('planFile keeps an absolute path and joins a relative one under the root, once', async () => {
    expect(planFile('/r', '/abs/p.md')).toBe('/abs/p.md')
    expect(planFile('/r', 'C:\\abs\\p.md')).toBe('C:\\abs\\p.md')
    expect(planFile('C:\\r\\', 'docs/p.md')).toBe('C:\\r/docs/p.md')
    expect(planFile('/r/', '.git/info/exclude')).toBe('/r/.git/info/exclude')
  })

  test('the resume section names the run and how to continue it', async () => {
    const text = resumeText(parseLedger('04-x', LEDGER, FIXTURE))
    expect(text).toContain('# amp run in progress (04-x)')
    expect(text).toContain(LEDGER)
    expect(text).toContain('amp:phase 04-x')
    expect(text).toContain('build — tasks')
    expect(text).toContain('feature/04-x')
    expect(text).toContain('docs/amp/plans/p.md')
    expect(text).toContain('Task 3a: fix round 2/5')
  })

  test('Tool: lines give the tool that last worked on the run; other values are ignored', async () => {
    expect(parseLedger('k', LEDGER, 'Tool: codex\nStage: build\nTool: claude\n').tool).toBe('claude')
    expect(parseLedger('k', LEDGER, 'Tool: codex\nTool: vim\n').tool).toBe('codex')
    expect(parseLedger('k', LEDGER, 'Tool: vim\n').tool).toBeUndefined()
    expect(parseLedger('k', LEDGER, FIXTURE).tool).toBeUndefined()
  })

  test('latestRun is the newest of any stage; activeRun the newest not merged', async () => {
    const older = { run: parseLedger('old', LEDGER, 'Stage: build'), mtimeMs: 100 }
    const merged = { run: parseLedger('new', LEDGER, 'Stage: merged — https://x/pr/5'), mtimeMs: 200 }
    expect(latestRun([older, merged])?.key).toBe('new')
    expect(activeRun([older, merged])?.key).toBe('old')
    expect(activeRun([merged])).toBeUndefined()
    expect(latestRun([])).toBeUndefined()
    const twin = { run: parseLedger('twin', LEDGER, 'Stage: build'), mtimeMs: 100 }
    expect(latestRun([older, twin])?.key).toBe('old')
    expect(activeRun([older, twin])?.key).toBe('old')
  })

  test('ownerOf is the newest unmerged run on the branch, a run with no Branch owning the default branch', async () => {
    const at = (key: string, text: string, mtimeMs: number) => ({ run: parseLedger(key, LEDGER, text), mtimeMs })
    const runs = [at('x', 'Stage: build\nBranch: feature/x', 100), at('y', 'Stage: plan\nBranch: feature/y', 200), at('g', 'Stage: grill', 50)]
    expect(ownerOf(runs, 'feature/x', 'main')?.key).toBe('x')
    expect(ownerOf(runs, 'main', 'main')?.key).toBe('g')
    expect(ownerOf(runs, 'feature/z', 'main')).toBeUndefined()
    expect(ownerOf(runs, undefined, 'main')).toBeUndefined()
    expect(ownerOf([at('m', 'Stage: merged — u\nBranch: feature/x', 300)], 'feature/x', 'main')).toBeUndefined()
  })

  test('stageAlert gives the gate, stopped and merged toasts, nothing for other stages', async () => {
    expect(stageAlert(parseLedger('k', LEDGER, 'Stage: gate'))).toBe('amp: grill summary ready — confirm to start the run')
    expect(stageAlert(parseLedger('k', LEDGER, 'Stage: stopped — need gh auth login'))).toBe('amp stopped: need gh auth login')
    expect(stageAlert(parseLedger('k', LEDGER, 'Stage: stopped'))).toBe('amp stopped')
    expect(stageAlert(parseLedger('k', LEDGER, 'Stage: merged — https://x/pr/5'))).toBe('amp: merged — https://x/pr/5')
    for (const stage of ['grill', 'design', 'plan', 'build', 'ship']) expect(stageAlert(parseLedger('k', LEDGER, `Stage: ${stage}`))).toBeUndefined()
  })

  test('the resume section names the other tool when it worked on the run last', async () => {
    const handoff = "Last worked on in codex; agent sessions from there can't be resumed: use fresh agents and the checker fallback."
    const run = parseLedger('k', LEDGER, `${FIXTURE}\r\nTool: codex`)
    expect(resumeText(run, 'claude')).toContain(handoff)
    expect(resumeText(run, 'codex')).not.toContain('Last worked on')
    expect(resumeText(run)).not.toContain('Last worked on')
    expect(resumeText(parseLedger('k', LEDGER, `${FIXTURE}\r\nTool: claude`), 'claude')).not.toContain('Last worked on')
    expect(resumeText(parseLedger('k', LEDGER, FIXTURE), 'claude')).not.toContain('Last worked on')
  })
})
