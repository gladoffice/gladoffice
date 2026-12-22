// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { isOptional } from '../../../tools/packs/optional.mjs'
import { SNAPSHOT_GROUPS, snapshotState } from '../../../tools/packs/snapshots.mjs'

/** a sparse worktree leaves these out (docs/spec/architecture.md, Sparse worktrees) */
const TEMPLATE_PICTURES = 'packages/templates/assets/img/'

/**
 * A build in a sparse worktree, without the template pictures: `GLADOFFICE_SPARSE_BUILD=1`
 * (docs/spec/architecture.md, Sparse worktrees). It is marked in `gladoffice-build.json`
 * and never deployed.
 */
export function sparseBuild(env: Record<string, string | undefined>): boolean {
  return env.GLADOFFICE_SPARSE_BUILD === '1'
}

/**
 * The template pictures and hosted fonts live in release packs that packs.json pins
 * (docs/spec/architecture.md, Large files outside git). A build without them would
 * ship empty frames and fail on the font manifest; one with other bytes under a
 * pinned name ships old files. Names and sizes only: hashing 5 GB on every build
 * costs more than the rare same-size change it would catch. Files of a pack not
 * published yet (tools/packs/optional.mjs, the model library) may be missing: one line
 * warns and the build goes on without them.
 * A sparse build (`sparse`) skips the template pictures only.
 */
export function assertPackedFiles(repoRoot: string, { sparse = false } = {}): void {
  const path = resolve(repoRoot, 'packs.json')
  if (!existsSync(path)) return
  const lock = JSON.parse(readFileSync(path, 'utf8'))
  for (const group of SNAPSHOT_GROUPS) {
    const state = snapshotState(repoRoot, lock, group)
    if (state === 'stale')
      throw new Error(
        `The ${group} data is not the pack packs.json pins: run \`bun run assets:fetch\`.`,
      )
    if (state === 'edit')
      console.warn(`The ${group} data is being edited: this build is not of the pinned pack.`)
  }
  const pinned: Record<string, [string, number, string]> = lock.files ?? {}
  const stale: string[] = []
  let optional = 0
  for (const [rel, [, size]] of Object.entries(pinned)) {
    // a sparse build has no template pictures; the fonts are still checked
    if (sparse && rel.startsWith(TEMPLATE_PICTURES)) continue
    const path = resolve(repoRoot, rel)
    if (existsSync(path) && statSync(path).size === size) continue
    if (isOptional(rel)) optional++
    else stale.push(rel)
  }
  if (optional)
    console.warn(
      `${optional} packed file(s) of a pack not published yet (the model library) are missing; building without them.`,
    )
  if (stale.length)
    throw new Error(
      `${stale.length} packed file(s) are missing or differ from packs.json, e.g. ${stale[0]}: ` +
        'run `bun run assets:fetch` (with `--replace` after a pull that changed them), ' +
        'or `bun run assets:pack` for your own new files.',
    )
}

/** the template pictures and hosted fonts come from release packs: fail before bundling */
export function packedFiles(repoRoot: string, sparse: boolean): Plugin {
  return {
    name: 'gladoffice-packed-files',
    apply: 'build',
    buildStart: () => {
      assertPackedFiles(repoRoot, { sparse })
      if (sparse)
        console.warn(
          'GLADOFFICE_SPARSE_BUILD=1: a build without the template pictures, marked sparse in gladoffice-build.json; never deploy it.',
        )
    },
  }
}
