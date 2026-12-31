// SPDX-License-Identifier: Apache-2.0
// The drawn subjects (docs/spec/svg-asset-library.md, 10).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkAsset } from '../lib/rules.mjs'
import { subjects } from '../subjects/draw.mjs'

test('every drawn subject passes the checker', () => {
  const all = subjects()
  assert.equal(all.size, 30)
  for (const [id, text] of all) assert.deepEqual(checkAsset(text, `${id}.svg`).errors, [], id)
})
