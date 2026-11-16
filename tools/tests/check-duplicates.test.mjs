// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { failures, largestClones, LIMITS, shares } from '../check-duplicates.mjs'

const formats = {
  typescript: { total: { lines: 10_000, duplicatedLines: 15 } },
  markup: { total: { lines: 5_000, duplicatedLines: 0 } },
  tsx: { total: { lines: 5_000, duplicatedLines: 5 } },
  css: { total: { lines: 1_000, duplicatedLines: 18 } },
}

test("splits jscpd's figures into code and CSS", () => {
  assert.deepEqual(shares(formats), {
    code: { lines: 20_000, duplicated: 20, percent: 0.1 },
    css: { lines: 1_000, duplicated: 18, percent: 1.8 },
  })
  // a tree without stylesheets has no CSS share
  assert.equal(shares({ typescript: formats.typescript }).css.percent, 0)
})

test('fails only past a limit and names it', () => {
  const under = { ...formats, typescript: { total: { lines: 10_000, duplicatedLines: 5 } } }
  assert.deepEqual(failures(shares(under), LIMITS), [])
  const over = shares({ ...under, css: { total: { lines: 1_000, duplicatedLines: 21 } } })
  assert.deepEqual(failures(over, LIMITS), ['CSS duplication 2.10 % is over its limit of 1.83 %'])
  const code = shares({ ...formats, typescript: { total: { lines: 10_000, duplicatedLines: 60 } } })
  assert.match(failures(code, LIMITS)[0], /^code duplication 0\.33 % is over its limit of 0\.08 %$/)
})

test('lists the largest clones first', () => {
  const clone = (lines, name) => ({
    format: 'typescript',
    lines,
    firstFile: { name: `${name}.ts`, start: 1, end: lines },
    secondFile: { name: `${name}-copy.ts`, start: 3, end: lines + 2 },
  })
  assert.deepEqual(largestClones([clone(20, 'a'), clone(40, 'b'), clone(30, 'c')], 2), [
    '40 lines (typescript): b.ts:1-40 = b-copy.ts:3-42',
    '30 lines (typescript): c.ts:1-30 = c-copy.ts:3-32',
  ])
})
