// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The template pictures and hosted fonts live in release packs that packs.json pins
 * (docs/spec/architecture.md, Large files outside git). A build without them would
 * ship empty frames and fail on the font manifest; one with other bytes under a
 * pinned name ships old files. Names and sizes only: hashing 5 GB on every build
 * costs more than the rare same-size change it would catch.
 */
export function assertPackedFiles(repoRoot: string): void {
  const lock = resolve(repoRoot, 'packs.json')
  if (!existsSync(lock)) return
  const pinned: Record<string, [string, number, string]> =
    JSON.parse(readFileSync(lock, 'utf8')).files ?? {}
  const stale: string[] = []
  for (const [rel, [, size]] of Object.entries(pinned)) {
    const path = resolve(repoRoot, rel)
    if (!existsSync(path) || statSync(path).size !== size) stale.push(rel)
  }
  if (stale.length)
    throw new Error(
      `${stale.length} packed file(s) are missing or differ from packs.json, e.g. ${stale[0]}: ` +
        'run `bun run assets:fetch` (with `--replace` after a pull that changed them), ' +
        'or `bun run assets:pack` for your own new files.',
    )
}
