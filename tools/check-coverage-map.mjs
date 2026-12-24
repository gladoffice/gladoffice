// SPDX-License-Identifier: Apache-2.0
// The feature coverage map (docs/testing/coverage.md): every user-facing command has an
// entry in docs/testing/coverage/<area>.json naming the tests that check its result.
//
//   node tools/check-coverage-map.mjs            check (exit 1 on a problem)
//   node tools/check-coverage-map.mjs --summary  also rewrite the counts in coverage.md
//   node tools/check-coverage-map.mjs --list <area> [status]   print the area's commands
//
// Each area file names its `sources`: files and a regular expression whose first capture
// group (or group `id`) is a command id found in the code. The check fails when
//   - a source matches nothing (the code moved: fix the source),
//   - an id found in the code has no entry (a new command: add it),
//   - an entry is neither found by a source nor marked `manual` (a removed command),
//   - an id is listed twice, a status is unknown, or a status lacks what it needs,
//   - a listed test file does not exist, or no test of it that runs has that name,
//   - an entry is `missing` while MISSING_FAILS is on or its area is `strict`,
//   - the counts table in coverage.md is out of date.
import { globSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Every area is filled: a `missing` entry fails everywhere. */
export const MISSING_FAILS = true

export const STATUSES = ['covered', 'partial', 'missing', 'exempt']
const MAP_DIR = 'docs/testing/coverage'
const SUMMARY = 'docs/testing/coverage.md'
const BEGIN = '<!-- coverage-counts:begin -->'
const END = '<!-- coverage-counts:end -->'
/** a test reference is `path` or `path › test name` */
const SEP = ' › '

const defaultRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** Ids a source finds in the code. */
export function extract(source, root, read = readText) {
  const files = source.files.flatMap((pattern) =>
    pattern.includes('*') ? globSync(pattern, { cwd: root }).sort() : [pattern],
  )
  const re = new RegExp(source.pattern, (source.flags ?? '').replace('g', '') + 'g')
  const ids = new Set()
  const missingFiles = []
  for (const file of files) {
    const text = read(root, file)
    if (text === null) {
      missingFiles.push(file)
      continue
    }
    for (const m of text.matchAll(re)) {
      const raw = m.groups?.id ?? m[1]
      if (raw) ids.add((source.prefix ?? '') + raw)
    }
  }
  return { ids, files, missingFiles }
}

function readText(root, file) {
  const path = join(root, file)
  return existsSync(path) ? readFileSync(path, 'utf8') : null
}

const STRING = String.raw`('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|${'`'}(?:\\.|[^${'`'}\\])*${'`'})`
/** `test('…'`, `it.each([…])('…'`, `test.describe('…'`: the modifiers and the title */
const TITLE = new RegExp(
  String.raw`^[ \t]*(?:test|it|describe)\b((?:\s*\.\s*\w+)*)(?:<[^>(]*>)?\s*\((?!\s*[a-z]\w*,)(?:[\s\S]*?\)\s*\()??\s*` +
    STRING,
  'gm',
)
/** `test(title, …` in a loop over a table: its titles are strings of the table */
const TABLE_TEST = /^[ \t]*(?:test|it)\(\s*[a-z]\w*,/m
const TABLE_STRING = new RegExp(String.raw`(?<=[[,:]\s*)` + STRING, 'g')

/** The titles of the tests and groups of a test file that run, one a line. */
export function runningTitles(text) {
  const titles = [...text.matchAll(TITLE)]
    .filter((m) => !/\b(?:skip|fixme|todo)\b/.test(m[1]))
    .map((m) => m[2])
  if (TABLE_TEST.test(text)) titles.push(...[...text.matchAll(TABLE_STRING)].map((m) => m[1]))
  return titles.join('\n')
}

/** Problems in one area file, and its counts. */
export function checkArea(area, root, { missingFails = MISSING_FAILS, read = readText } = {}) {
  const problems = []
  const where = `${MAP_DIR}/${area.area}.json`
  const found = new Map()
  for (const source of area.sources ?? []) {
    const { ids, files, missingFiles } = extract(source, root, read)
    for (const f of missingFiles) problems.push(`${where}: source ${source.id}: no file ${f}`)
    if (files.length === 0) problems.push(`${where}: source ${source.id}: no files match`)
    if (ids.size < (source.min ?? 1))
      problems.push(
        `${where}: source ${source.id}: found ${ids.size} ids, expected >= ${source.min ?? 1}`,
      )
    for (const id of ids) if (!found.has(id)) found.set(id, source.id)
  }
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]))
  const seen = new Set()
  const testFiles = new Map()
  for (const c of area.commands ?? []) {
    if (!c.id) {
      problems.push(`${where}: an entry has no id`)
      continue
    }
    if (seen.has(c.id)) problems.push(`${where}: ${c.id} is listed twice`)
    seen.add(c.id)
    if (!STATUSES.includes(c.status)) {
      problems.push(`${where}: ${c.id}: status ${c.status} is not one of ${STATUSES.join(', ')}`)
      continue
    }
    counts[c.status]++
    if (!c.manual && !found.has(c.id))
      problems.push(`${where}: ${c.id} is not found by any source (removed? or mark it manual)`)
    const tests = c.tests ?? []
    if ((c.status === 'covered' || c.status === 'partial') && tests.length === 0)
      problems.push(`${where}: ${c.id} is ${c.status} but lists no test`)
    if ((c.status === 'partial' || c.status === 'exempt') && !c.note)
      problems.push(`${where}: ${c.id} is ${c.status} and needs a note saying why`)
    if (c.status === 'missing' && (missingFails || area.strict))
      problems.push(`${where}: ${c.id} has no test checking its result (missing)`)
    for (const ref of tests) {
      const [file, ...rest] = ref.split(SEP)
      const name = rest.join(SEP)
      if (!testFiles.has(file)) {
        const text = read(root, file)
        testFiles.set(file, text === null ? null : runningTitles(text))
      }
      const titles = testFiles.get(file)
      if (titles === null) problems.push(`${where}: ${c.id}: test file ${file} does not exist`)
      else if (name && !titles.includes(name))
        problems.push(`${where}: ${c.id}: no test that runs is named "${name}" in ${file}`)
    }
  }
  for (const [id, source] of found)
    if (!seen.has(id)) problems.push(`${where}: ${id} (from source ${source}) has no entry`)
  return { problems, counts }
}

export function loadAreas(root) {
  return globSync(`${MAP_DIR}/*.json`, { cwd: root })
    .sort()
    .map((file) => {
      const area = JSON.parse(readFileSync(join(root, file), 'utf8'))
      const name = file.slice(MAP_DIR.length + 1, -'.json'.length)
      if (area.area !== name) throw new Error(`${file}: "area" must be "${name}"`)
      return area
    })
}

export function summaryTable(rows) {
  const total = Object.fromEntries(STATUSES.map((s) => [s, 0]))
  const lines = [
    '| Area | Commands | Covered | Partial | Missing | Exempt |',
    '| ---- | -------: | ------: | ------: | ------: | -----: |',
  ]
  for (const { area, counts } of rows) {
    const n = STATUSES.reduce((a, s) => a + counts[s], 0)
    for (const s of STATUSES) total[s] += counts[s]
    lines.push(
      `| ${area} | ${n} | ${counts.covered} | ${counts.partial} | ${counts.missing} | ${counts.exempt} |`,
    )
  }
  const n = STATUSES.reduce((a, s) => a + total[s], 0)
  lines.push(
    `| **All** | **${n}** | **${total.covered}** | **${total.partial}** | **${total.missing}** | **${total.exempt}** |`,
  )
  return lines.join('\n')
}

export function withSummary(markdown, table) {
  const a = markdown.indexOf(BEGIN)
  const b = markdown.indexOf(END)
  if (a < 0 || b < a) throw new Error(`${SUMMARY} has no ${BEGIN} … ${END} block`)
  return `${markdown.slice(0, a + BEGIN.length)}\n\n${table}\n\n${markdown.slice(b)}`
}

/** prettier aligns the table's columns: compare without the padding */
const normal = (md) =>
  md
    .replace(/[ \t]+/g, ' ')
    .replace(/-+/g, '-')
    .replace(/\n+/g, '\n')

function main(argv, root = defaultRoot) {
  const areas = loadAreas(root)
  if (argv[0] === '--list') {
    const area = areas.find((a) => a.area === argv[1])
    if (!area) throw new Error(`no area ${argv[1]}`)
    for (const c of area.commands)
      if (!argv[2] || c.status === argv[2]) console.log(`${c.status.padEnd(8)} ${c.id}`)
    return 0
  }
  const rows = []
  const problems = []
  for (const area of areas) {
    const r = checkArea(area, root)
    rows.push({ area: area.area, counts: r.counts })
    problems.push(...r.problems)
  }
  const md = readFileSync(join(root, SUMMARY), 'utf8')
  const next = withSummary(md, summaryTable(rows))
  if (argv.includes('--summary')) writeFileSync(join(root, SUMMARY), next)
  else if (normal(next) !== normal(md))
    problems.push(
      `${SUMMARY}: the counts are out of date (node tools/check-coverage-map.mjs --summary)`,
    )
  for (const p of problems) console.error(p)
  console.log(summaryTable(rows))
  if (problems.length) {
    console.error(`\ncheck:coverage-map: ${problems.length} problem(s)`)
    return 1
  }
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exit(main(process.argv.slice(2)))
