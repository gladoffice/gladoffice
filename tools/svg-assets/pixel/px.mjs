// SPDX-License-Identifier: Apache-2.0
// The Node side of the `.px` format: palette files and folders of `.px` files. The format
// itself (parse, check, build) is px-core.mjs, which this module re-exports.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export * from './px-core.mjs'

const PALETTE_DIR = fileURLToPath(new URL('./palettes/', import.meta.url))

/** Every palette of a folder (default: ./palettes), by id. */
export function loadPalettes(dir = PALETTE_DIR) {
  const out = {}
  for (const name of readdirSync(dir).sort())
    if (name.endsWith('.json')) {
      const p = JSON.parse(readFileSync(join(dir, name), 'utf8'))
      out[p.id] = p
    }
  return out
}

/** Every `.px` file under the given paths (files or folders, recursively), sorted. */
export function collectPx(paths) {
  const files = []
  const walk = (path) => {
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort()) walk(join(path, name))
    } else if (path.endsWith('.px')) files.push(path)
  }
  for (const path of paths) walk(path)
  return files
}
