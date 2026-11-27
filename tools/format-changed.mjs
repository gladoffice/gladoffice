// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2)
const mode = args.shift()

if (mode !== '--check' && mode !== '--write') {
  console.error('Usage: node tools/format-changed.mjs <--check|--write> [--base <git-ref>]')
  process.exit(2)
}

// The base the change is measured from: --base, FORMAT_BASE_REF (CI passes the pull request's),
// else the merge base with `next` (or `main`, where there is no `next`), so that a committed
// change is checked too, not only the working tree.
let baseRef = process.env.FORMAT_BASE_REF || ''
let baseFromArg = false
if (args[0] === '--base') {
  args.shift()
  baseRef = args.shift() || ''
  baseFromArg = true
}
const baseIsDefault = !baseRef
// The all-zero id means "no previous commit" (the first push of a branch or
// repo); there is nothing to diff against, so only working-tree changes are checked.
if (/^0+$/.test(baseRef)) baseRef = ''
if (args.length > 0) {
  console.error(`Unexpected argument: ${args[0]}`)
  process.exit(2)
}

function git(commandArgs, { allowFailure = false } = {}) {
  const result = spawnSync('git', commandArgs, {
    encoding: 'buffer',
    stdio: ['ignore', 'pipe', 'inherit'],
    // the repository's file lists outgrow spawnSync's 1 MiB default buffer
    maxBuffer: 256 * 1024 * 1024,
  })
  if (result.error) console.error(result.error.message)
  if (result.status !== 0 && !allowFailure) {
    process.exit(result.status ?? 1)
  }
  return result
}

const repoRoot = git(['rev-parse', '--show-toplevel']).stdout.toString().trim()
const files = new Set()

function addNullSeparated(output) {
  for (const file of output.toString().split('\0')) {
    if (file && existsSync(join(repoRoot, file))) files.add(file)
  }
}

const resolves = (ref) =>
  git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { allowFailure: true }).status === 0
if (baseIsDefault) baseRef = ['next', 'main'].find(resolves) ?? ''

if (baseRef) {
  if (!resolves(baseRef)) {
    // An explicit --base must resolve; a CI-provided ref may legitimately be
    // gone (force-pushed/rewritten history), where no diff base exists and
    // only working-tree changes can be checked.
    if (baseFromArg) {
      console.error(`Formatting base is not a commit available in this checkout: ${baseRef}`)
      process.exit(2)
    }
    console.warn(
      `Formatting base ${baseRef} is not available in this checkout (rewritten history?); ` +
        'checking working-tree changes only.',
    )
  } else {
    addNullSeparated(
      git(['diff', '--name-only', '--diff-filter=ACMRT', '-z', `${baseRef}...HEAD`]).stdout,
    )
  }
}

addNullSeparated(git(['diff', '--name-only', '--diff-filter=ACMRT', '-z']).stdout)
addNullSeparated(git(['diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z']).stdout)
addNullSeparated(git(['ls-files', '--others', '--exclude-standard', '-z']).stdout)

const changedFiles = [...files].sort()
if (changedFiles.length === 0) {
  console.log('No changed files to format.')
  process.exit(0)
}

const prettierEntry = join(repoRoot, 'node_modules', 'prettier', 'bin', 'prettier.cjs')
const prettierMode = mode === '--write' ? '--write' : '--check'
const result = spawnSync(
  process.execPath,
  [
    prettierEntry,
    prettierMode,
    '--cache',
    '--cache-strategy',
    'content',
    '--ignore-unknown',
    '--',
    ...changedFiles,
  ],
  {
    cwd: repoRoot,
    stdio: 'inherit',
  },
)

if (result.error) {
  console.error(`Unable to run Prettier: ${result.error.message}`)
  process.exit(1)
}
process.exit(result.status ?? 1)
