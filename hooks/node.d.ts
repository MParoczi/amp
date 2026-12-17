/*
 * The Node API hooks/amp-hook.ts uses, typed just enough: `claude plugin validate` typechecks every
 * file in hooks/ without @types/node, and amp adds no dependency for one file. Only Node runs
 * amp-hook.ts; Claude Code's mods runtime never loads it.
 */

declare module 'node:child_process' {
  export function execFileSync(
    file: string,
    args: readonly string[],
    options: { cwd: string; encoding: 'utf8'; stdio: readonly string[]; windowsHide: boolean },
  ): string
}

declare module 'node:fs' {
  export type Dirent = { name: string; isDirectory(): boolean }
  export type Stats = { mtimeMs: number; size: number }
  export function mkdirSync(path: string, options: { recursive: true }): void
  export function readdirSync(path: string, options: { withFileTypes: true }): Dirent[]
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function statSync(path: string): Stats
  export function statSync(path: string, options: { throwIfNoEntry: false }): Stats | undefined
  export function writeFileSync(path: string, text: string): void
}

declare module 'node:path' {
  export function dirname(path: string): string
}

interface ImportMeta {
  dirname: string
}

declare const process: {
  argv: string[]
  exitCode: number | undefined
  cwd(): string
  stdin: AsyncIterable<string> & { setEncoding(encoding: 'utf8'): void }
  stdout: { write(text: string): boolean }
  stderr: { write(text: string): boolean }
}

declare const console: { log(text: string): void; error(text: string): void }
