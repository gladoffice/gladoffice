// SPDX-License-Identifier: Apache-2.0
// Replacement text in the file engines (docs/spec/quality.md, Code: Replacement text).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check, refused } from '../check-replacements.mjs'

test('a replacement that is a variable or a filled template is refused', () => {
  assert.deepEqual(refused('a.ts', 'x\n  .replace(/a/, text)'), [2])
  assert.deepEqual(refused('a.ts', "x.replaceAll('a', `<a>${text}</a>`)"), [1])
  assert.deepEqual(refused('a.ts', "x.replace('a', on ? text : '')"), [1])
})

test('a function, a plain literal or an allow comment with a reason is fine', () => {
  assert.deepEqual(refused('a.ts', "x.replace('a', () => text)"), [])
  assert.deepEqual(refused('a.ts', "x.replace(/(a)/g, '$1b').replace('c', on ? 'd' : `e`)"), [])
  assert.deepEqual(
    refused('a.ts', "// replacement-ok: a number\nx.replace('a', String(n))\nx.replace('b', t)"),
    [3],
  )
  assert.deepEqual(refused('a.ts', "x.replace('a', t) // replacement-ok:"), [1])
})

test('the counts of older uses may only fall', () => {
  assert.deepEqual(check({ 'a.ts': [3] }, { 'a.ts': 1 }), [])
  assert.match(check({ 'a.ts': [3, 9] }, { 'a.ts': 1 })[0], /^a\.ts: 2 .*lines 3, 9/)
  assert.match(check({}, { 'a.ts': 1 })[0], /lower a\.ts to 0/)
})
