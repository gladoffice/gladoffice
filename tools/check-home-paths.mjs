// SPDX-License-Identifier: Apache-2.0
// No home-folder paths in tracked files (docs/spec/quality.md, Code: Home-folder paths): a path
// such as `/home/<name>/...` or `/Users/<name>/...` names a contributor's machine and account,
// and every version of it would be published with the history. Paths to work files outside
// the checkout are written relative to it (`../tmp/<job>/`). Tests that need an absolute home
// path use one of the PLACEHOLDERS.
//
//   node tools/check-home-paths.mjs    check (exit 1 on a problem)
//
// Tracked files are searched in the worktree (`git grep`), so a local edit counts.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** Account names that are clearly made up: tests of path handling, examples in third-party texts. */
export const PLACEHOLDERS = new Set([
  'a',
  'ab',
  'ada',
  'jane',
  'me',
  // the Spanish spelling dictionary's README (THIRD-PARTY-NOTICES.txt): another program's example
  'OOo10x',
  'sam',
  'someone',
  'tom',
  'u',
  'user',
  'x',
])

const HOME = /\/(?:home|Users)\/([A-Za-z0-9_.-]+)/g

/** The home-folder paths in one line whose account name is not a placeholder. */
export function homePathsIn(line) {
  return [...line.matchAll(HOME)].filter((m) => !PLACEHOLDERS.has(m[1])).map((m) => m[0])
}

export function check(root = repoRoot) {
  // -I skips binary files; the pattern only narrows the lines read here
  const grep = spawnSync('git', ['grep', '-I', '-n', '-E', '/(home|Users)/[A-Za-z0-9_.-]'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 30,
  })
  if (grep.status !== 0 && grep.status !== 1) throw new Error(grep.stderr)
  const problems = []
  for (const hit of grep.stdout.split('\n')) {
    const at = /^([^:]+):(\d+):(.*)$/.exec(hit)
    if (!at) continue
    for (const path of homePathsIn(at[3])) problems.push(`${at[1]}:${at[2]}: ${path}`)
  }
  return problems
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = check()
  if (problems.length) {
    console.error(
      `${problems.length} home-folder path(s) in tracked files; write them relative to the checkout (../tmp/...):`,
    )
    for (const p of problems.slice(0, 200)) console.error(`  ${p}`)
    process.exit(1)
  }
  console.log('No home-folder paths in tracked files.')
}
