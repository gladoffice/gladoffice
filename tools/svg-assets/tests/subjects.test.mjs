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

test('a parts asset may carry ready motions, and a wrong one is named', () => {
  const [id, text] = [...subjects()].find(([key]) => key.startsWith('objects-scissors'))
  const errors = (edit) => {
    const changed = text.replace(
      /(<gladoffice:asset[^>]*>)(.*?)(<\/gladoffice:asset>)/s,
      (_, a, json, b) => {
        const meta = JSON.parse(json)
        edit(meta)
        return a + JSON.stringify(meta) + b
      },
    )
    return checkAsset(changed, `${id}.svg`)
      .errors.filter((e) => e.rule === 'motions')
      .map((e) => e.message)
  }
  const snip = (over) => (meta) => Object.assign(meta.motions.snip, over)
  assert.deepEqual(
    errors(() => {}),
    [],
  )
  assert.match(
    errors(snip({ keys: [{ time: 0, values: { nose: 3 } }] }))[0],
    /snip: no bone for "nose"/,
  )
  assert.match(errors(snip({ keys: [{ time: 0 }, { time: 700 }] }))[0], /key times/)
  assert.match(errors(snip({ duration: 20 }))[0], /duration/)
  assert.match(errors(snip({ spin: { 'blade-l': 0.5 } }))[0], /whole turns/)
  assert.match(errors((meta) => (meta.motions = {}))[0], /at least one/)
})
