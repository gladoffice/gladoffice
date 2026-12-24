// SPDX-License-Identifier: Apache-2.0
// Licence headers (AGENTS.md, Licenses): a GenOffice file that GladOffice changed keeps
// `SPDX-License-Identifier: Apache-2.0` and says `Modified by GladOffice.`; a new source
// file says `SPDX-License-Identifier: Apache-2.0`, except a template (packages/templates,
// MIT) and a file whose header names third-party code with its copyright (it keeps that
// code's licence). "GenOffice file" means a path that exists in the clone base
// (UPSTREAM.md), or for an engine package in its last vendor commit; "changed" means its
// text differs from the base once the GladOffice header lines are set aside, so a file that
// only gained the SPDX line is not changed. A GenOffice file rewritten so that no upstream code is left needs no `Modified by GladOffice.` line,
// and is listed in REWRITTEN with its reason.
//
//   node tools/check-licence-headers.mjs              check (exit 1 on a problem)
//   node tools/check-licence-headers.mjs --base REF   compare with another base commit
//
// Files come from `git ls-files` and are read from the worktree, so a local edit counts.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { ENGINES, folderOf, vendorCommit } from './upstream.mjs'

/** The GenOffice clone base (UPSTREAM.md): its commit in this repository's history, then the
 * upstream commit with the same tree, for a checkout that has the `upstream` remote. */
export const BASES = [
  'cd185020b5048ae5d53414bcb67033e231aea734',
  '2490e20db8a9e89feb95a6914211c9aad3b34a2b',
]

/** Source files that carry a licence header (data, Markdown prompts and fixtures do not). */
const SOURCE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs|svelte|astro|css|rs|py|sh)$/
/** Folders whose files are not GladOffice's to label: vendored third-party code keeps its
 * own licence, generated output and test fixtures are data. */
const SKIP_DIRS = new Set([
  'vendor',
  'generated',
  'fixtures',
  '__snapshots__',
  'snapshots',
  'node_modules',
])
/** GenOffice files rewritten so that no upstream code is left: they need no notice. */
export const REWRITTEN = {
  'packages/cli/src/commands/image.ts': 'rewritten in 20 lines; the 163 upstream lines are gone',
  'apps/pdf/vitest.config.ts': 'a trivial config file',
  'apps/sheets/src/renderer/i18n/strings.ts':
    'the lazy dictionary loader replaced the static per-language table',
  'apps/sheets/tests/save-as-toolbar.test.ts':
    'a new test of the File menu; only two node imports are left of the upstream one',
}

const HEADER_LINES = 6
const SPDX = /SPDX-License-Identifier:\s*([A-Za-z0-9.+-]+)/
const MODIFIED = 'Modified by GladOffice.'
/** The template library stays MIT (packages/templates/LICENSE). */
const TEMPLATES = 'packages/templates/'
/** The permissive licences a new file may keep for third-party code (quality.md, Licence
 * headers): copyleft and unknown licences never enter GladOffice's own source */
const THIRD_PARTY_LICENCES = new Set(['MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'Zlib', '0BSD'])
/** A header line that names third-party code by its copyright, e.g. `Portions Copyright (c)` */
const THIRD_PARTY = /Copyright \(c\)/i
/** A header line that GladOffice added: the SPDX line, or a line that is only the notice */
const ADDED_LINE =
  /SPDX-License-Identifier|^\s*(?:\/\/|\/\*|<!--|#|\*)\s*Modified by GladOffice\.\s*(?:\*\/|-->)?\s*$/

/** The first lines of a file, where its licence header lives */
const head = (text) => text.split('\n', HEADER_LINES).join('\n')

/** The licence a file's header names, or '' */
export function licenceOf(text) {
  return SPDX.exec(head(text))?.[1] ?? ''
}

/** The text without the header lines GladOffice added, to compare with the base */
export function withoutAddedHeader(text) {
  const lines = text.split('\n')
  const top = lines.slice(0, HEADER_LINES).filter((line) => !ADDED_LINE.test(line))
  return [...top, ...lines.slice(HEADER_LINES)].join('\n')
}

/** Whether a path is a source file this check covers */
export function isChecked(path) {
  if (!SOURCE.test(path)) return false
  return !path.split('/').some((part) => SKIP_DIRS.has(part))
}

/**
 * The problem with one file, or '' when it is fine.
 * @param {string} path
 * @param {string} text the file as it is now
 * @param {string | undefined} baseText the file at the clone base, undefined when it is new
 */
export function problemOf(path, text, baseText) {
  const licence = licenceOf(text)
  if (baseText === undefined) {
    if (!licence) return 'new file without an SPDX-License-Identifier line'
    if (licence === 'Apache-2.0') return ''
    if (!THIRD_PARTY_LICENCES.has(licence))
      return `new file that says ${licence}, a licence GladOffice does not accept`
    if ((licence === 'MIT' && path.startsWith(TEMPLATES)) || THIRD_PARTY.test(head(text))) return ''
    return `new file that says ${licence}, not Apache-2.0`
  }
  if (withoutAddedHeader(text) === baseText) return ''
  if (REWRITTEN[path]) return ''
  const missing = []
  if (licence !== 'Apache-2.0')
    missing.push(licence ? `Apache-2.0 (says ${licence})` : 'Apache-2.0')
  if (!head(text).includes(MODIFIED)) missing.push(`"${MODIFIED}"`)
  return missing.length ? `changed GenOffice file without ${missing.join(' and ')}` : ''
}

const SPAWN = { maxBuffer: 1024 * 1024 * 1024 }

/** A git command's exit status and output as text */
function git(args, cwd) {
  return spawnSync('git', args, { ...SPAWN, cwd, encoding: 'utf8' })
}

/** The first base that this checkout has, or '' */
function findBase(cwd, bases) {
  return (
    bases.find(
      (ref) => git(['rev-parse', '--verify', '-q', `${ref}^{commit}`], cwd).status === 0,
    ) ?? ''
  )
}

/** The base's blobs of the given paths, as text, read with one `git cat-file --batch` */
function readBase(cwd, base, paths) {
  const out = new Map()
  if (paths.length === 0) return out
  const input = paths.map((path) => `${base}:${path}`).join('\n') + '\n'
  const buffer = spawnSync('git', ['cat-file', '--batch'], { ...SPAWN, cwd, input }).stdout
  let offset = 0
  for (const path of paths) {
    const end = buffer.indexOf(10, offset)
    const header = buffer.toString('utf8', offset, end)
    offset = end + 1
    if (header.endsWith(' missing')) continue
    const size = Number(header.split(' ')[2])
    out.set(path, buffer.toString('utf8', offset, offset + size))
    offset += size + 1
  }
  return out
}

/** The problems in a repository, as `path: problem` lines */
export function check(cwd, bases = BASES) {
  const base = findBase(cwd, bases)
  if (!base) throw new Error(`None of the clone bases is in this checkout: ${bases.join(', ')}`)
  const inBase = new Set(
    git(['ls-tree', '-r', '-z', '--name-only', base], cwd).stdout.split('\0').filter(Boolean),
  )
  const files = git(['ls-files', '-z'], cwd)
    .stdout.split('\0')
    .filter((path) => path && isChecked(path) && existsSync(join(cwd, path)))
  const baseTexts = readBase(
    cwd,
    base,
    files.filter((path) => inBase.has(path)),
  )
  for (const engine of ENGINES) {
    const vendor = vendorCommit(cwd, engine)
    if (!vendor) continue
    const ours = files.filter((path) => path.startsWith(folderOf(engine)))
    for (const path of ours) baseTexts.delete(path)
    for (const [path, text] of readBase(cwd, vendor.commit, ours)) baseTexts.set(path, text)
  }
  const problems = []
  for (const path of files) {
    const problem = problemOf(path, readFileSync(join(cwd, path), 'utf8'), baseTexts.get(path))
    if (problem) problems.push(`${path}: ${problem}`)
  }
  return { base, files: files.length, problems }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  let bases = BASES
  if (args[0] === '--base') bases = [args[1]]
  else if (args.length > 0) {
    console.error(`Unexpected argument: ${args[0]}`)
    process.exit(2)
  }
  let result
  try {
    result = check(process.cwd(), bases)
  } catch (error) {
    // a shallow clone: CI checks out the whole history (fetch-depth: 0)
    console.error(`${error instanceof Error ? error.message : error}`)
    process.exit(2)
  }
  const { base, files, problems } = result
  if (problems.length) {
    console.error(problems.join('\n'))
    console.error(
      `\n${problems.length} licence header problem(s) in ${files} files, against the clone base ${base.slice(0, 10)}.` +
        '\nA changed GenOffice file starts with its SPDX line `Apache-2.0`, then `Modified by GladOffice.`;' +
        '\na new file starts with `SPDX-License-Identifier: Apache-2.0`, a template with MIT (AGENTS.md, Licenses).',
    )
    process.exit(1)
  }
  console.log(`Licence headers: ${files} source files are fine (clone base ${base.slice(0, 10)}).`)
}
