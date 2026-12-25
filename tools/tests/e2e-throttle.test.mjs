// SPDX-License-Identifier: Apache-2.0
// The slow-CPU runs on GitHub (tools/ci/e2e-throttle.mjs, .github/workflows/e2e-throttle.yml;
// docs/testing/e2e.md, Slow CPU).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  checkFound,
  checkInputs,
  grepOf,
  markdown,
  nameInList,
  parseEntries,
  selectTests,
  summarise,
  testsOf,
} from '../ci/e2e-throttle.mjs'

const spec = (title, ...statuses) => ({
  title,
  tests: statuses.map((status) => ({
    results: [{ status, error: status === 'passed' ? undefined : { message: `${status}!\nmore` } }],
  })),
})
const report = {
  suites: [
    {
      title: 'a.spec.ts',
      specs: [spec('opens | closes', 'passed', 'passed'), spec('opens', 'passed', 'timedOut')],
      suites: [{ title: 'phone', specs: [spec('opens', 'passed'), spec('opens', 'failed')] }],
    },
  ],
}

test('an entry picks its file and the titles that match, and one that finds nothing is an error', () => {
  const names = testsOf(report).map((found) => found.name)
  const pick = (text) => selectTests(parseEntries(text), names)
  assert.deepEqual(pick('a.spec.ts phone'), ['a.spec.ts › phone › opens'])
  // the describe titles joined as for Playwright's -g, or as its lists print them
  assert.deepEqual(pick('a.spec.ts phone opens'), ['a.spec.ts › phone › opens'])
  assert.deepEqual(pick('a.spec.ts phone › opens'), ['a.spec.ts › phone › opens'])
  assert.deepEqual(pick('\n a.spec.ts\t^opens$ \n'), ['a.spec.ts › opens'])
  assert.equal(pick('a.spec.ts').length, 3)
  assert.throws(() => pick('a.spec.ts\na.spec.ts nothing'), /No test matches: a\.spec\.ts nothing/)
  assert.throws(() => pick('b.spec.ts'), /No test matches: b\.spec\.ts/)
  assert.throws(() => pick('opens'), /Not a spec file/)
  assert.throws(() => pick(' \n'), /No tests given/)
})

test('the grep finds a title with › in it, a group without a title and tags, and no longer title', () => {
  const grep = grepOf(['a.spec.ts › File › Print (all)', 'a.spec.ts ›  › closes'])
  const pattern = new RegExp(grep.slice(1, -1))
  // project, file, titles and tags, joined by spaces, as Playwright's --grep sees them
  for (const seen of [
    'chromium a.spec.ts File › Print (all)',
    'chromium a.spec.ts File Print (all)',
    'chromium a.spec.ts closes @slow',
  ])
    assert.match(seen, pattern)
  for (const seen of [
    'chromium a.spec.ts File › Print (all) twice',
    'chromium a.spec.ts phone closes',
    'chromium aa.spec.ts closes',
  ])
    assert.doesNotMatch(seen, pattern)
})

test('a test that Playwright does not find fails before any run', () => {
  const names = ['a.spec.ts › opens', 'a.spec.ts ›  › closes']
  checkFound(names, names)
  assert.throws(() => checkFound(names, [names[0]]), /does not find: a\.spec\.ts › {2}› closes$/)
})

test('a test that was skipped is not a pass', () => {
  const skipped = { suites: [{ title: 'a.spec.ts', specs: [spec('opens', 'passed', 'skipped')] }] }
  const [row] = summarise(skipped, ['a.spec.ts › opens'], 2)
  assert.deepEqual([row.passed, row.skipped, row.ok], [1, 1, false])
})

test('a listed test keeps its name whatever browser it runs in', () => {
  for (const browser of ['chromium', 'webkit'])
    assert.equal(
      nameInList(`[${browser}] › a.spec.ts › phone › opens`),
      'a.spec.ts › phone › opens',
    )
})

test('the summary counts the passes of each test, and a run that never happened is not a pass', () => {
  const names = ['a.spec.ts › opens | closes', 'a.spec.ts › opens', 'a.spec.ts › phone › opens']
  const rows = summarise(report, [...names, 'a.spec.ts › lost'], 2)
  assert.deepEqual(
    rows.map((row) => [row.passed, row.timedOut, row.failed, row.missing, row.ok]),
    [
      [2, 0, 0, 0, true],
      [1, 1, 0, 0, false],
      [1, 0, 1, 0, false],
      [0, 0, 0, 2, false],
    ],
  )
  const table = markdown(rows, 2)
  assert.match(table, /^\| a\.spec\.ts › opens \\\| closes \| 2 \|/m)
  assert.match(
    table,
    /^\| \*\*NOT OK\*\* a\.spec\.ts › opens \| 1 \| 1 \| 0 \| 0 \| 0 \| timedOut! \|$/m,
  )
})

test('an empty or invalid rate, count of repeats or of shards fails before any run', () => {
  const good = { rate: '4', repeats: '20', shards: '15' }
  checkInputs(good)
  checkInputs({ ...good, rate: '2.5' })
  for (const rate of ['', '0', 'x', undefined])
    assert.throws(() => checkInputs({ ...good, rate }), /^Error: rate must be/)
  for (const name of ['repeats', 'shards'])
    for (const value of ['', '0', '-1', '2.5', 'x', undefined])
      assert.throws(() => checkInputs({ ...good, [name]: value }), new RegExp(`${name} must be`))
  const text = readFileSync(
    new URL('../../.github/workflows/e2e-throttle.yml', import.meta.url),
    'utf8',
  )
  assert.match(text, /e2e-throttle\.mjs inputs "\$RATE" "\$REPEATS" "\$SHARDS"\n[^]*mjs select/)
})

test('the workflow runs by hand only, without a retry, and in no shared concurrency group', () => {
  const text = readFileSync(
    new URL('../../.github/workflows/e2e-throttle.yml', import.meta.url),
    'utf8',
  )
  assert.match(text, /^on:\n {2}workflow_dispatch:\n/m)
  assert.doesNotMatch(text, /^concurrency:|^ {2}(push|schedule|pull_request):/m)
  assert.match(text, /--retries=0/)
  // an input is text from outside: it reaches the shell through the environment only
  for (const script of text.split(/^ +run: /m).slice(1))
    assert.doesNotMatch(script.split(/^ {6}- /m)[0], /\$\{\{ inputs\./)
})
