// SPDX-License-Identifier: Apache-2.0
// The parts of .github/workflows/e2e-throttle.yml that are not Playwright's
// (docs/testing/e2e.md, Slow CPU):
//   inputs <rate> <repeats> <shards> fails unless each is a number that slows, repeats and splits
//   select <tests> <out> <browser>   one entry a line, `<file>.spec.ts` or `<file>.spec.ts <title
//                                    regexp>` (a tab or spaces between), to Playwright's --test-list
//   speed                            this machine's speed: the best time of a fixed loop, in ms
//   summary <report.json> <list> <n> how many of n runs of each test passed; fails under n
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const SEPARATOR = ' › '

/** every test of a Playwright JSON report: its name as --test-list writes it, and its results */
export function testsOf(report) {
  const found = []
  const walk = (suite, path) => {
    for (const child of suite.suites ?? []) walk(child, [...path, child.title])
    for (const spec of suite.specs ?? [])
      found.push({
        name: [...path, spec.title].join(SEPARATOR),
        results: spec.tests.flatMap((run) => run.results),
      })
  }
  for (const file of report.suites) walk(file, [file.title])
  return found
}

/** the entries of a list, one a line: a spec file and a regular expression of the title ('' for all) */
export function parseEntries(text) {
  const entries = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const file = line.split(/\s/, 1)[0]
      const title = line.slice(file.length).trim()
      if (!file.endsWith('.spec.ts')) throw new Error(`Not a spec file: ${line}`)
      return { file, title }
    })
  if (!entries.length) throw new Error('No tests given')
  return entries
}

/** the names the entries ask for; an entry that finds nothing is an error, not a silent gap */
export function selectTests(entries, names) {
  const chosen = new Set()
  for (const { file, title } of entries) {
    const pattern = new RegExp(title)
    const matches = names.filter((name) => {
      const [spec, ...titles] = name.split(SEPARATOR)
      // as Playwright's own -g sees a title, or as its lists print it
      return (
        spec === file && (pattern.test(titles.join(' ')) || pattern.test(titles.join(SEPARATOR)))
      )
    })
    if (!matches.length) throw new Error(`No test matches: ${file} ${title}`)
    for (const name of matches) chosen.add(name)
  }
  return [...chosen]
}

/** Playwright passes over a --test-list line it does not find, such as a test in a group without a title */
export function checkFound(chosen, found) {
  const lost = chosen.filter((name) => !found.includes(name))
  if (lost.length) throw new Error(`--test-list does not find: ${lost.join('; ')}`)
}

/**
 * The workflow's numbers, checked before any run: an empty rate would slow nothing, and an
 * empty count of repeats would ask for no pass at all
 */
export function checkInputs({ rate, repeats, shards }) {
  if (!(Number(rate) >= 1)) throw new Error(`rate must be a number ≥ 1, not "${rate}"`)
  for (const [name, value] of Object.entries({ repeats, shards }))
    if (!/^[1-9]\d*$/.test(value ?? ''))
      throw new Error(`${name} must be a whole number ≥ 1, not "${value}"`)
}

/** a row a test: passes, and what the others were */
export function summarise(report, names, repeats) {
  const results = new Map(names.map((name) => [name, []]))
  for (const test of testsOf(report)) results.get(test.name)?.push(...test.results)
  return [...results].map(([name, runs]) => {
    const of = (status) => runs.filter((run) => run.status === status).length
    const first = runs.find((run) => !['passed', 'skipped'].includes(run.status))
    return {
      name,
      passed: of('passed'),
      timedOut: of('timedOut'),
      skipped: of('skipped'),
      failed: runs.length - of('passed') - of('timedOut') - of('skipped'),
      missing: Math.max(0, repeats - runs.length),
      error: first?.error?.message?.split('\n')[0] ?? '',
      ok: of('passed') >= repeats,
    }
  })
}

/** a test's name in a --test-list line, `[<browser>] › <name>` */
export const nameInList = (line) => line.slice(line.indexOf(SEPARATOR) + SEPARATOR.length)

export function markdown(rows, repeats) {
  const plain = (text) =>
    // eslint-disable-next-line no-control-regex -- Playwright colours its messages
    text.replace(/\u001b\[[0-9;]*m/g, '').replaceAll('|', '\\|')
  return [
    `| Test | Passed of ${repeats} | Timed out | Failed | Skipped | Not run | First error |`,
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${row.ok ? '' : '**NOT OK** '}${plain(row.name)} | ${row.passed} | ${row.timedOut} | ${row.failed} | ${row.skipped} | ${row.missing} | ${plain(row.error)} |`,
    ),
  ].join('\n')
}

/** the best of 20 runs, as a busy machine only ever adds time */
export function loopMs() {
  let best = Infinity
  for (let run = 0; run < 20; run++) {
    const start = performance.now()
    let x = 0
    for (let i = 0; i < 10_000_000; i++) x = (x + i * 7) % 1_000_003
    if (x >= 0) best = Math.min(best, performance.now() - start)
  }
  return best
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, first, second, third] = process.argv.slice(2)
  if (command === 'inputs') checkInputs({ rate: first, repeats: second, shards: third })
  else if (command === 'select') {
    const entries = parseEntries(readFileSync(first, 'utf8'))
    // only the files asked for: compiling every spec takes minutes
    const files = new Set(entries.map(({ file }) => `/${file.replaceAll('.', '\\.')}`))
    const list = (...more) => {
      const listing = execFileSync(
        process.execPath,
        [
          'node_modules/@playwright/test/cli.js',
          'test',
          ...files,
          ...['-c', 'e2e/web/playwright.config.ts', `--project=${third}`, '--list'],
          ...['--reporter=json', '--pass-with-no-tests', ...more],
        ],
        { encoding: 'utf8', maxBuffer: 2 ** 28 },
      )
      return testsOf(JSON.parse(listing)).map((test) => test.name)
    }
    const chosen = selectTests(entries, list())
    writeFileSync(second, chosen.map((name) => `[${third}]${SEPARATOR}${name}\n`).join(''))
    console.log(`${chosen.length} test(s)\n${chosen.join('\n')}`)
    checkFound(chosen, list('--test-list', second))
  } else if (command === 'speed') console.log(loopMs().toFixed(0))
  else if (command === 'summary') {
    const names = readFileSync(second, 'utf8').split('\n').filter(Boolean).map(nameInList)
    const rows = summarise(JSON.parse(readFileSync(first, 'utf8')), names, Number(third))
    console.log(markdown(rows, Number(third)))
    if (rows.some((row) => !row.ok)) process.exitCode = 1
  } else throw new Error(`Unknown command ${command}`)
}
