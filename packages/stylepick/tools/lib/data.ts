// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** The package root, `packages/stylepick`. */
export const ROOT = join(import.meta.dirname, '../..')

export function readJson<T>(rel: string, root = ROOT): T {
  return JSON.parse(readFileSync(join(root, rel), 'utf8')) as T
}

/**
 * Serialise in the format the data files already use (Python `json.dumps(indent=1,
 * ensure_ascii=False)`, keeping or omitting the final newline as the file does). Refuses to write if that format would
 * not round-trip the current file byte for byte.
 */
export function writeJsonPreservingFormat(rel: string, value: unknown, root = ROOT): void {
  const path = join(root, rel)
  const raw = readFileSync(path, 'utf8')
  const eol = raw.endsWith('\n') ? '\n' : ''
  const format = (v: unknown) => JSON.stringify(v, null, 1) + eol
  if (format(JSON.parse(raw)) !== raw) {
    throw new Error(`${rel}: existing formatting does not round-trip; refusing to rewrite it`)
  }
  writeFileSync(path, format(value))
}
