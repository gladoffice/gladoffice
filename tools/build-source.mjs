// SPDX-License-Identifier: Apache-2.0
// The source of a deployed folder (docs/spec/architecture.md, Build and hosting): the app's
// build and the three section builds record it in their folder's gladoffice-build.json, and
// tools/check-deploy.mjs refuses a folder not built from HEAD on a clean tree, so a local
// deploy cannot upload folders of another commit under the release gate's approval of HEAD.
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readLock } from './packs/packs-lib.mjs'
import { SNAPSHOT_GROUPS, snapshotState } from './packs/snapshots.mjs'

/** git's output in `root`, or null when git fails (no git, no checkout) */
function git(root, args) {
  // --no-optional-locks: a build beside another git command in the same checkout must not
  // fail on the index lock
  const result = spawnSync('git', ['--no-optional-locks', '-C', root, ...args], {
    encoding: 'utf8',
  })
  return result.status === 0 ? result.stdout.trim() : null
}

/** The commit checked out in `root`, or null outside a git checkout. */
export const headCommit = (root) => git(root, ['rev-parse', 'HEAD'])

/**
 * `root`'s commit and whether its tree has no changed or untracked (not ignored) file, and the
 * template and music data packs.json pins.
 */
export function buildSource(root) {
  const commit = headCommit(root)
  // --untracked-files=normal: a user's status.showUntrackedFiles=no must not hide new files
  const status = git(root, ['status', '--porcelain', '--untracked-files=normal'])
  const lock = readLock(root)
  const pinned = SNAPSHOT_GROUPS.every((group) =>
    ['tracked', 'ok'].includes(snapshotState(root, lock, group)),
  )
  return { commit, clean: commit !== null && status === '' && pinned }
}

/** Writes a section's build record, `source` (taken before the build started), into `dir`. */
export function writeSourceRecord(dir, source) {
  writeFileSync(join(dir, 'gladoffice-build.json'), `${JSON.stringify(source, null, 2)}\n`)
}
