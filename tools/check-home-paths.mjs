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
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

/**
 * Account names that are clearly made up, allowed in tests of path handling only: elsewhere a
 * contributor whose account is one of them would pass.
 */
export const PLACEHOLDERS = new Set([
  'a',
  'ab',
  'ada',
  'jane',
  'me',
  'sam',
  'someone',
  'tom',
  'u',
  'user',
  'x',
])

/** Example accounts in third-party texts quoted unchanged, each allowed in its own file. */
const QUOTED = new Map([
  // a source path in the PDMX dataset's own metadata, kept as the import record
  ['packages/music-library/reports/classical-bulk.md', new Set(['sam'])],
  // Emscripten's made-up home of every program it builds
  ['packages/translate/src/vendor/bergamot/bergamot-translator.js', new Set(['web_user'])],
])

const TEST_FILE = /(^|\/)(tests?|fixtures?)\/|(^|[./_-])tests?\.[a-z]+$/
const NONE = new Set()

const HOME = /\/(?:home|Users)\/([A-Za-z0-9_.-]+)/g

/** The home-folder paths in one line whose account name is not one of `allowed`. */
export function homePathsIn(line, allowed = PLACEHOLDERS) {
  return [...line.matchAll(HOME)].filter((m) => !allowed.has(m[1])).map((m) => m[0])
}

/** The line from which a Rust source holds its test module (`#[cfg(test)]` on a `mod`), else none. */
function rustTestsFrom(root, file) {
  const lines = readFileSync(join(root, file), 'utf8').split('\n')
  const at = lines.findIndex(
    (line, i) => /^\s*#\[cfg\(test\)\]/.test(line) && /^\s*(pub\s+)?mod\s/.test(lines[i + 1] ?? ''),
  )
  return at < 0 ? Infinity : at + 1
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
  const rustTests = new Map()
  for (const hit of grep.stdout.split('\n')) {
    const at = /^([^:]+):(\d+):(.*)$/.exec(hit)
    if (!at) continue
    const [, file, line] = at
    if (file.endsWith('.rs') && !rustTests.has(file)) rustTests.set(file, rustTestsFrom(root, file))
    const inTest = TEST_FILE.test(file) || Number(line) > (rustTests.get(file) ?? Infinity)
    const allowed = inTest ? PLACEHOLDERS : (QUOTED.get(file) ?? NONE)
    for (const path of homePathsIn(at[3], allowed)) problems.push(`${file}:${line}: ${path}`)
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
