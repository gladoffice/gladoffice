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
  // both of npm's shapes run node: `"%_prog%" "%dp0%\…\cli.js" %*` (cmd-shim 4+, where
  // _prog is node.exe or node) and `"%~dp0\node.exe" "%~dp0\…\cli.js" %*` (older ones)
  if (!/node(\.exe)?\b/i.test(text)) return null
  const prog = /SET\s+"_prog=([^"]*)"/gi
  for (const [, value] of text.matchAll(prog))
    if (!/^(%dp0%\\node\.exe|node)$/i.test(value!)) return null
  const scripts = [...text.matchAll(/"%~?dp0%?\\([^"%]+)"\s+%\*/g)].map((m) => m[1]!)
  if (!scripts.length || scripts.some((s) => s !== scripts[0])) return null
  const dir = p.dirname(wrapper)
  const script = p.resolve(dir, scripts[0]!)
  // the script stays inside the wrapper's folder
  if (!script.toLowerCase().startsWith(dir.toLowerCase() + '\\') || !fs.isFile(script)) return null
  const local = p.join(dir, 'node.exe')
  const node = fs.isFile(local) ? local : fs.node()
  if (!node) return null
  return { command: node, args: [script, ...args] }
}
