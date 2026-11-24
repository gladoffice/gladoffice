// SPDX-License-Identifier: Apache-2.0
/**
 * A folder on disk as the package folder forms use it (the `.glad` folder: docs/spec/editors/
 * design.md, The folder form; docs/spec/ai.md, The folder form): list, read, write and remove
 * files by their `/` path inside it. Nothing here is particular to one format; the shared
 * container (`@gladoffice/platform/glad-container`) decides what is written, and fs.ts tells a
 * `.glad` folder from any other folder.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { GladFolder } from '@gladoffice/platform/glad-container'
import { writeOutput } from './fs'

/** The folder at `root` (made on the first write); each file is written whole or not at all. */
export function nodeFolder(root: string): GladFolder {
  const at = (path: string) => join(root, ...path.split('/'))
  return {
    async list(dir) {
      const abs = dir ? at(dir) : root
      if (!existsSync(abs)) return []
      return readdirSync(abs, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
    },
    async read(path) {
      const buf = readFileSync(at(path))
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    },
    async write(path, bytes) {
      const abs = at(path)
      mkdirSync(join(abs, '..'), { recursive: true })
      writeOutput(abs, bytes)
    },
    async remove(path) {
      rmSync(at(path), { force: true })
    },
  }
}
