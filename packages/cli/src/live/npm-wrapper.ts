// SPDX-License-Identifier: Apache-2.0
/**
 * npm's Windows wrappers (docs/spec/ai-acp.md, The program's PATH): npm installs a global
 * program as `<name>.cmd`, which Node will not start without a shell, and a shell would
 * expand the agent's arguments. Instead of `cmd /c`, the agent host reads the wrapper and
 * starts what it names: node with the script the wrapper passes `%*` to.
 */
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/** A wrapper larger than this is not one of npm's. */
const MAX_WRAPPER_BYTES = 64 * 1024

interface WrapperFiles {
  /** The wrapper's text, or null when it cannot be read. */
  read(file: string): string | null
  isFile(file: string): boolean
  /** `node` on the PATH, or null. */
  node(): string | null
}

const files: Omit<WrapperFiles, 'node'> = {
  read(file) {
    try {
      if (statSync(file).size > MAX_WRAPPER_BYTES) return null
      return readFileSync(file, 'utf8')
    } catch {
      return null
    }
  },
  isFile(file) {
    try {
      return statSync(file).isFile()
    } catch {
      return false
    }
  },
}

export const isWindowsBatch = (file: string) => /\.(cmd|bat)$/i.test(file)

/** Where the script's path goes in a wrapper form. */
const SCRIPT = '<script>'
/**
 * npm's two cmd-shim forms that run node, line by line (spacing and case as cmd reads
 * them): cmd-shim 4+ (npm 7 and later) and the older one. Nothing else is taken.
 */
const FORMS = [
  [
    '@ECHO off',
    'GOTO start',
    ':find_dp0',
    'SET dp0=%~dp0',
    'EXIT /b',
    ':start',
    'SETLOCAL',
    'CALL :find_dp0',
    'IF EXIST "%dp0%\\node.exe" (',
    'SET "_prog=%dp0%\\node.exe"',
    ') ELSE (',
    'SET "_prog=node"',
    'SET PATHEXT=%PATHEXT:;.JS;=;%',
    ')',
    `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%" "%dp0%\\${SCRIPT}" %*`,
  ],
  [
    '@IF EXIST "%~dp0\\node.exe" (',
    `"%~dp0\\node.exe" "%~dp0\\${SCRIPT}" %*`,
    ') ELSE (',
    '@SETLOCAL',
    '@SET PATHEXT=%PATHEXT:;.JS;=;%',
    `node "%~dp0\\${SCRIPT}" %*`,
    ')',
  ],
] as const

/** `line` as a form's `want` line (case aside): the script it names there, '' without one, or null. */
function matchLine(line: string, want: string): string | null {
  const [head, tail] = want.toLowerCase().split(SCRIPT)
  const lower = line.toLowerCase()
  if (tail === undefined) return lower === head ? '' : null
  if (lower.length <= head!.length + tail.length) return null
  if (!lower.startsWith(head!) || !lower.endsWith(tail)) return null
  const script = line.slice(head!.length, line.length - tail.length)
  return /["%]/.test(script) ? null : script
}

/** The script an npm wrapper runs with node, or null for any other batch file. */
function wrapperScript(text: string): string | null {
  // its lines without blank ones, each trimmed, runs of spaces as one
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/[ \t]+/g, ' '))
    .filter(Boolean)
  for (const form of FORMS) {
    if (lines.length !== form.length) continue
    const found = form.map((want, i) => matchLine(lines[i]!, want))
    if (found.some((script) => script === null)) continue
    const scripts = found.filter(Boolean)
    // the older form names its script twice: the same both times
    if (scripts.length && scripts.every((script) => script === scripts[0])) return scripts[0]!
  }
  return null
}

/**
 * What to start for an npm wrapper `wrapper` (absolute, Windows): `node.exe` beside it,
 * else `node` on the PATH, with the wrapper's script inside its folder and then `args`.
 * Null for a wrapper that is not npm's for node, whose script is missing, or without node.
 */
export function resolveNpmWrapper(
  wrapper: string,
  args: readonly string[],
  io: Pick<WrapperFiles, 'node'> & Partial<WrapperFiles>,
): { command: string; args: string[] } | null {
  const fs = { ...files, ...io }
  const p = path.win32
  const text = fs.read(wrapper)
  if (text === null) return null
  const found = wrapperScript(text)
  if (found === null) return null
  const dir = p.dirname(wrapper)
  const script = p.resolve(dir, found)
  // the script stays inside the wrapper's folder
  if (!script.toLowerCase().startsWith(dir.toLowerCase() + '\\') || !fs.isFile(script)) return null
  const local = p.join(dir, 'node.exe')
  const node = fs.isFile(local) ? local : fs.node()
  if (!node) return null
  return { command: node, args: [script, ...args] }
}
