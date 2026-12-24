// SPDX-License-Identifier: Apache-2.0
// docs/testing/coverage.md, The guard.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkArea, extract, summaryTable, withSummary } from '../check-coverage-map.mjs'

const files = {
  'src/menu.ts': "items = [{ id: 'copy' }, { id: 'paste' }]",
  'tests/menu.test.ts': "test('copy puts the selection on the clipboard', () => {})",
}
const read = (_root, file) => files[file] ?? null
const source = { id: 'menu', files: ['src/menu.ts'], pattern: "id: '(\\w+)'", prefix: 'menu.' }
const entry = (id, more = {}) => ({
  id,
  tests: ['tests/menu.test.ts › copy puts the selection'],
  status: 'covered',
  ...more,
})
const run = (commands, opts = {}, area = {}) =>
  checkArea({ area: 'x', sources: [source], commands, ...area }, '/', { read, ...opts })

test('extract finds the ids a source names, with its prefix', () => {
  assert.deepEqual([...extract(source, '/', read).ids], ['menu.copy', 'menu.paste'])
})

test('a complete map passes and counts its statuses', () => {
  const r = run([entry('menu.copy'), entry('menu.paste', { status: 'missing', tests: [] })], {
    missingFails: false,
  })
  assert.deepEqual(r.problems, [])
  assert.deepEqual(r.counts, { covered: 1, partial: 0, missing: 1, exempt: 0 })
})

test('a command found in the code without an entry fails', () => {
  assert.match(run([entry('menu.copy')]).problems.join('\n'), /menu\.paste .* has no entry/)
})

test('an entry no source finds fails unless it is manual', () => {
  const extra = entry('toolbar.bold')
  assert.match(
    run([entry('menu.copy'), entry('menu.paste'), extra]).problems.join(),
    /toolbar\.bold is not found/,
  )
  assert.deepEqual(
    run([entry('menu.copy'), entry('menu.paste'), { ...extra, manual: true }]).problems,
    [],
  )
})

test('a test file or test name that does not exist fails', () => {
  const p = run([
    entry('menu.copy', { tests: ['tests/gone.test.ts'] }),
    entry('menu.paste', { tests: ['tests/menu.test.ts › no such test'] }),
  ]).problems.join('\n')
  assert.match(p, /test file tests\/gone\.test\.ts does not exist/)
  assert.match(p, /no test that runs is named "no such test"/)
})

test('a name counts only as the title of a test that runs', () => {
  const problems = (text) =>
    run([entry('menu.copy', { tests: ['t.ts › copies it'] }), entry('menu.paste')], {
      read: (root, file) => (file === 't.ts' ? text : read(root, file)),
    }).problems.length
  for (const text of [
    "test('copies it to the clipboard', () => {})",
    "  it.each([['a', f(1)]])(\n    'copies it: %s', () => {})",
    "it.each<Kind>(['a'])('copies it: %s', () => {})",
    "it.skipIf(!tool)('copies it', () => {})",
    "test.describe('copies it', () => {})",
    "for (const [id, title] of [\n  ['a', 'copies it'],\n])\n  test(title, () => {})",
    "it(name, () => {})\ntest('copies it', () => {})\nit.each(['a'])('pastes: %s', () => {})",
  ])
    assert.equal(problems(text), 0, text)
  for (const text of [
    "test.skip('copies it', () => {})",
    "test.fixme('copies it', () => {})",
    "it.todo('copies it')",
    "// copies it\ntest('pastes it', () => {})",
    "// test('copies it', () => {})",
    "test.skip('copies it', () => {})\nfor (const title of ['b'])\n  test(title, () => {})",
  ])
    assert.equal(problems(text), 1, text)
})

test('covered needs a test, partial and exempt need a note, statuses are known', () => {
  const p = run([
    entry('menu.copy', { tests: [] }),
    entry('menu.paste', { status: 'partial' }),
    entry('menu.cut', { status: 'done', manual: true }),
    entry('menu.redo', { status: 'exempt', tests: [], manual: true }),
  ]).problems.join('\n')
  assert.match(p, /menu\.copy is covered but lists no test/)
  assert.match(p, /menu\.paste is partial and needs a note/)
  assert.match(p, /status done is not one of/)
  assert.match(p, /menu\.redo is exempt and needs a note/)
})

test('missing fails in a strict area and once MISSING_FAILS is on', () => {
  const commands = [entry('menu.copy'), entry('menu.paste', { status: 'missing', tests: [] })]
  assert.match(run(commands, {}, { strict: true }).problems.join(), /menu\.paste has no test/)
  assert.match(run(commands, { missingFails: true }).problems.join(), /menu\.paste has no test/)
})

test('a source that finds nothing or names a missing file fails', () => {
  const r = checkArea(
    { area: 'x', sources: [{ id: 's', files: ['src/none.ts'], pattern: '(x)' }], commands: [] },
    '/',
    { read },
  )
  assert.match(r.problems.join('\n'), /no file src\/none\.ts/)
  assert.match(r.problems.join('\n'), /found 0 ids/)
})

test('a duplicate id fails', () => {
  assert.match(
    run([entry('menu.copy'), entry('menu.copy'), entry('menu.paste')]).problems.join(),
    /listed twice/,
  )
})

test('the summary table replaces the block between the markers', () => {
  const table = summaryTable([
    { area: 'x', counts: { covered: 2, partial: 1, missing: 3, exempt: 0 } },
  ])
  assert.match(table, /\| x \| 6 \| 2 \| 1 \| 3 \| 0 \|/)
  const md = withSummary(
    'a\n<!-- coverage-counts:begin -->\nold\n<!-- coverage-counts:end -->\nb',
    table,
  )
  assert.ok(md.includes(table) && !md.includes('old'))
})
