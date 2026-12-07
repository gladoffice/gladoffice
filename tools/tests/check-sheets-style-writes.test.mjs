// SPDX-License-Identifier: Apache-2.0
// Sheets style writes keep formulas (docs/spec/quality.md, Code).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { judge, styleOnlyWrites } from '../check-sheets-style-writes.mjs'

const script = fileURLToPath(new URL('../check-sheets-style-writes.mjs', import.meta.url))

test('refuses setValue and setValues cells that carry only a style', () => {
  const bad = [
    'range.setValue({ s: { ff: null } } as unknown as ICellData)',
    'range.setValue({ s })',
    "range.setValue(({ 's': { bl: 1 } }))",
    'range.setValue(formatsOnly ? { s: style } : { v: value, s: style })',
    'target.setValues(matrix.map((cells) => cells.map(() => ({ s: null }))))',
    'worksheet.getRange(0, 0, 1, 1).setValues([[{ s: style }]])',
    'range.setValues({ 0: { 1: { s: style } } })',
  ]
  for (const line of bad) assert.deepEqual(styleOnlyWrites(line, 'a.ts'), [1], line)
})

test('allows writes that carry a value or formula, and style setters', () => {
  const good = [
    'labelCell.setValue({ v: label, s: { bl: 1 } })',
    "range.setValue({ f: '=A1', s: style })",
    "range.setValues([[{ f: '=A1', s: { ul: { s: 1 } } }]])",
    'range.setValues([[{ v: 1 }, { f: null, s: null }]])',
    'range.setValues({ 0: { 1: { v: 1, s: style } } })',
    'range.setValue(cell)',
    "range.setFontWeight('bold')",
    'map.set(row, { s: null })',
  ]
  for (const line of good) assert.deepEqual(styleOnlyWrites(line, 'a.ts'), [], line)
})

test('reads the scripts and markup expressions of a Svelte file with its own line numbers', () => {
  const svelte =
    '<div>\n</div>\n<script lang="ts">\n  range.setValue({ s: null })\n</script>\n' +
    '<button onclick={() => range.setValue({ s: style })}>Apply</button>\n' +
    '{#if ok}<p>{range.setValue({ v: 1 })}</p>{/if}\n'
  assert.deepEqual(styleOnlyWrites(svelte, 'A.svelte'), [4, 6])
})

test('fails past an allowed count and below it, so the list only shrinks', () => {
  const allowed = [{ file: 'a.ts', count: 2, reason: 'r' }]
  assert.equal(judge(new Map([['a.ts', [1, 2, 3]]]), allowed).length, 1)
  assert.equal(
    judge(
      new Map([
        ['b.ts', [1]],
        ['a.ts', [1, 2]],
      ]),
      allowed,
    ).length,
    1,
  )
  assert.match(judge(new Map([['a.ts', [1]]]), allowed)[0], /lower or drop/)
  assert.deepEqual(judge(new Map([['a.ts', [1, 2]]]), allowed), [])
})

test('the tree passes', () => {
  const run = spawnSync(process.execPath, [script], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
})
