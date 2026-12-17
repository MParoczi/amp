/*
 * amp's Node entry (spec §5.3): Codex runs it as its SessionStart, PreToolUse and Stop hooks
 * (codex/hooks/hooks.json), and the skills run its sync, run and steps commands. It adapts Node's fs
 * and child_process to the tool-neutral modules, the only file here that imports `node:*`.
 *
 * A hook reads one JSON object from stdin and writes at most one to stdout. Any failure goes to
 * stderr with exit 1, a non-blocking error to Codex: a broken hook never blocks work (never exit 2).
 *
 * Usage: node hooks/amp-hook.ts session-start | pre-tool-use | stop
 *        node hooks/amp-hook.ts sync [--init] [--commit|--write|--report] | run | steps [<Step> on|off]
 */

/// <reference path="./node.d.ts" />

import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { guardViolation, patchPaths, readOnlyViolation, roleOfType, type ReadOnlyRole } from './guard.ts'
import { activeRun, latestRun, parseLedger, planTaskCount, resumeText, stageAlert, statusText, type Run } from './run.ts'
import { STEPS, readSteps, setStep } from './steps.ts'
import { runSync, type SyncIo, type SyncOptions } from './sync.ts'

const COMMANDS = ['session-start', 'pre-tool-use', 'stop', 'sync', 'run', 'steps']
const USAGE = 'usage: amp-hook.ts session-start | pre-tool-use | stop | sync [--init] [--commit|--write|--report] | run | steps [<Step> on|off]'
const MAX_LEDGER = 4 * 1024 * 1024
const INSTRUCTIONS = ['CLAUDE.md', 'AGENTS.md']

type Payload = Record<string, unknown>
type Candidate = { run: Run; mtimeMs: number }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** A git command run in `cwd`; a failure to start git counts as a non-zero exit. */
function git(cwd: string, ...args: string[]): { code: number; out: string } {
  try {
    return { code: 0, out: execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }) }
  } catch (error) {
    const { status, stdout, stderr } = error as { status?: number | null; stdout?: string; stderr?: string }
    return { code: typeof status === 'number' ? status : 1, out: `${stdout ?? ''}${stderr ?? ''}` }
  }
}

/** A git command's trimmed stdout, or undefined when it fails or prints nothing. */
function gitText(cwd: string, ...args: string[]): string | undefined {
  const { code, out } = git(cwd, ...args)
  return code === 0 ? out.trim() || undefined : undefined
}

/** A file's text; undefined when there is no file. */
function read(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return undefined
    throw error
  }
}

/** The project root: the repository's top level, else the directory itself. */
const rootOf = (cwd: string) => gitText(cwd, 'rev-parse', '--show-toplevel') ?? cwd

/** The default branch: origin's HEAD, else `init.defaultBranch`, else `main` (as register.tsx finds it). */
function defaultBranchOf(root: string): string {
  return gitText(root, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD')?.replace(/^origin\//, '') ?? gitText(root, 'config', 'init.defaultBranch') ?? 'main'
}

/** Every readable ledger `<root>/.amp/<key>/progress.md`; an oversized or unreadable one is skipped (spec §6). */
function candidates(root: string): Candidate[] {
  let keys: string[]
  try {
    keys = readdirSync(`${root}/.amp`, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name)
  } catch {
    return []
  }
  const found: Candidate[] = []
  for (const key of keys) {
    const path = `${root}/.amp/${key}/progress.md`
    try {
      const { mtimeMs, size } = statSync(path)
      if (size <= MAX_LEDGER) found.push({ mtimeMs, run: parseLedger(key, `.amp/${key}/progress.md`, readFileSync(path, 'utf8')) })
    } catch {
      // unreadable: skipped, the other candidates still count
    }
  }
  return found
}

/** Node's file and git access for the sync (spec §5.2); the plugin root is this file's parent directory. */
function nodeIo(root: string): SyncIo {
  return {
    root,
    pluginRoot: dirname(import.meta.dirname),
    read: async path => read(path),
    write: async (path, text) => {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, text)
    },
    mtimeMs: async path => statSync(path, { throwIfNoEntry: false })?.mtimeMs,
    git: async (...args) => git(root, ...args),
  }
}

/** The hook's stdin, one JSON object. */
async function payload(): Promise<Payload> {
  let text = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) text += chunk
  const value: unknown = JSON.parse(text)
  if (!isObject(value)) throw new Error('the hook input is not a JSON object')
  return value
}

/** A read-only role's deny (R1): an apply_patch path is checked as an Edit, a shell command as itself. */
function readOnlyDeny(role: ReadOnlyRole, tool: string, command: string, cwd: string, root: string): string | undefined {
  if (tool !== 'apply_patch') return readOnlyViolation(role, { tool, command, cwd }, root)
  for (const path of patchPaths(command)) {
    const deny = readOnlyViolation(role, { tool: 'Edit', path, cwd }, root)
    if (deny) return deny
  }
  return undefined
}

/** The guardrails' deny for a shell command while a run is active. */
function guardDeny(command: string, cwd: string, root: string): string | undefined {
  const run = activeRun(candidates(root))
  if (run === undefined) return undefined
  const branch = command.includes('git') ? gitText(cwd, 'branch', '--show-current') : undefined
  const deny = guardViolation(command, { branch, defaultBranch: defaultBranchOf(root) })
  return deny && `${deny} (If the user says this run is abandoned, they can delete .amp/${run.key}/; never delete it yourself.)`
}

/** PreToolUse: the read-only role first, then the guardrails; any other tool or payload shape passes. */
function preToolUse(input: Payload): object | undefined {
  const tool = str(input.tool_name) ?? ''
  const command = str(isObject(input.tool_input) ? input.tool_input.command : undefined)
  if (command === undefined || !['Bash', 'apply_patch'].includes(tool)) return undefined
  const cwd = str(input.cwd) ?? process.cwd()
  const root = rootOf(cwd)
  const role = roleOfType(str(input.agent_type))
  const deny = (role && readOnlyDeny(role, tool, command, cwd, root)) || (tool === 'apply_patch' ? undefined : guardDeny(command, cwd, root))
  return deny ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: deny } } : undefined
}

/**
 * SessionStart: the sync, reporting only on the default branch, a detached HEAD or a branch an unmerged
 * run owns (R7), then the owning run's resume text.
 */
async function sessionStart(input: Payload): Promise<object | undefined> {
  const root = rootOf(str(input.cwd) ?? process.cwd())
  const branch = gitText(root, 'branch', '--show-current')
  const defaultBranch = defaultBranchOf(root)
  const owned = branch === undefined ? undefined : activeRun(candidates(root).filter(c => branch === (c.run.branch ?? defaultBranch)))
  const result = await runSync(nodeIo(root), { mode: branch === undefined || branch === defaultBranch || owned ? 'report' : 'commit' })
  const notes = [...result.notes]
  if (result.wrote.includes('AGENTS.md')) notes.push('restart to load the new instruction file')
  const output: Record<string, unknown> = {}
  if (owned) output.hookSpecificOutput = { hookEventName: 'SessionStart', additionalContext: resumeText(owned, 'codex') }
  if (notes.length > 0) output.systemMessage = `amp sync: ${notes.join('; ')}`
  return Object.keys(output).length > 0 ? output : undefined
}

/**
 * Stop: the newest ledger's stage is recorded in `.amp/<key>/.alerted`; a change to gate, stopped or
 * merged raises its alert, so a run that stops again after resuming alerts again.
 */
function stop(input: Payload): object | undefined {
  const root = rootOf(str(input.cwd) ?? process.cwd())
  const run = latestRun(candidates(root))
  if (!run) return undefined
  const stamp = `${root}/.amp/${run.key}/.alerted`
  if (read(stamp)?.trim() === run.stage) return undefined
  writeFileSync(stamp, `${run.stage}\n`)
  const text = stageAlert(run)
  return text ? { systemMessage: text } : undefined
}

/** `sync`: the sync pass in the current directory's project; exit 1 when the mirror stopped. */
async function sync(args: string[]): Promise<number> {
  const opts: SyncOptions = {}
  for (const arg of args) {
    if (arg === '--init') opts.init = true
    else if (['--commit', '--write', '--report'].includes(arg)) opts.mode = arg.slice(2) as SyncOptions['mode']
    else throw new Error(`unknown sync option ${arg}; ${USAGE}`)
  }
  const result = await runSync(nodeIo(rootOf(process.cwd())), opts)
  console.log([...result.notes, `wrote: ${result.wrote.join(', ') || 'nothing'}`].join('\n'))
  return result.stopped === undefined ? 0 : 1
}

/** `run`: the active run's status line and task rows (`$amp:run`). */
function run(): void {
  const root = rootOf(process.cwd())
  const active = activeRun(candidates(root))
  if (active === undefined) return void console.log('No amp run in this repository.')
  const plan = active.planPath && read(/^([a-zA-Z]:)?[\\/]/.test(active.planPath) ? active.planPath : `${root}/${active.planPath}`)
  const rows = active.tasks.map(t => `  Task ${t.id} · ${t.state}${t.round === undefined ? '' : ` r${t.round}`}${t.worktree ? ` · ${t.worktree.split(/[\\/]/).at(-1)}` : ''}`)
  console.log([statusText(active, (plan && planTaskCount(plan)) || undefined), ...rows].join('\n'))
}

/** `steps`: prints the step switches, or sets one in every existing instruction file (`$amp:steps`). */
function steps(args: string[]): number {
  const root = rootOf(process.cwd())
  const files = INSTRUCTIONS.map(name => ({ name, text: read(`${root}/${name}`) })).filter(file => file.text !== undefined)
  if (args.length === 0) {
    const values = readSteps((files.find(file => file.name === 'AGENTS.md') ?? files[0])?.text)
    console.log(STEPS.map(step => `${step}: ${values[step]}`).join('\n'))
    return 0
  }
  const value = args.at(-1)
  const step = STEPS.find(s => s.toLowerCase() === args.slice(0, -1).join(' ').toLowerCase())
  if (step === undefined || (value !== 'on' && value !== 'off')) throw new Error(`steps takes one of ${STEPS.join(', ')} and on or off; ${USAGE}`)
  if (files.length === 0) throw new Error(`no CLAUDE.md or AGENTS.md in ${root}`)
  let failed = 0
  for (const { name, text } of files) {
    if (readSteps(text)[step] === value) console.log(`${name}: ${step} is already ${value}`)
    else {
      const changed = setStep(text, step, value)
      if (changed === text) {
        console.error(`${name}: could not change ${step}; edit it by hand`)
        failed = 1
      } else {
        writeFileSync(`${root}/${name}`, changed)
        console.log(`${name}: ${step} ${value}`)
      }
    }
  }
  return failed
}

/** Runs the first known command word of the arguments; its flags follow it. */
async function main(): Promise<number> {
  const args = process.argv.slice(1)
  const at = args.findIndex(arg => COMMANDS.includes(arg))
  if (at < 0) throw new Error(USAGE)
  const rest = args.slice(at + 1)
  const emit = (output: object | undefined) => output && process.stdout.write(`${JSON.stringify(output)}\n`)
  switch (args[at]) {
    case 'session-start': emit(await sessionStart(await payload())); return 0
    case 'pre-tool-use': emit(preToolUse(await payload())); return 0
    case 'stop': emit(stop(await payload())); return 0
    case 'sync': return sync(rest)
    case 'run': run(); return 0
    default: return steps(rest)
  }
}

try {
  process.exitCode = await main()
} catch (error) {
  process.stderr.write(`amp hook: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
