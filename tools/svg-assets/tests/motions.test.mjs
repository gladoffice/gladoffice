// SPDX-License-Identifier: Apache-2.0
// The ready motions of a `parts` asset (docs/spec/svg-asset-library.md, 10, Own motions).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkAsset } from '../lib/rules.mjs'

const TEAPOT = 'outline/objects-teapot-rounded-cartoon.svg'

test('a parts asset may carry ready motions, and a wrong one is named', () => {
  const text = readFileSync(new URL(`./fixtures/${TEAPOT}`, import.meta.url), 'utf8')
  const boil = () => ({
    duration: 800,
    loop: true,
    keys: [
      { time: 0, values: { 'lid.y': 0 } },
      { time: 400, values: { 'lid.y': -20, 'steam.opacity': 0.5 } },
    ],
  })
  const errors = (edit) => {
    const changed = text.replace(
      /(<gladoffice:asset[^>]*>)(.*?)(<\/gladoffice:asset>)/s,
      (_, a, json, b) => {
        const meta = JSON.parse(json)
        meta.motions = { boil: boil() }
        edit(meta)
        return a + JSON.stringify(meta) + b
      },
    )
    return checkAsset(changed, 'objects-teapot-rounded-cartoon.svg')
      .errors.filter((e) => e.rule === 'motions')
      .map((e) => e.message)
  }
  const wrong = (over) => (meta) => Object.assign(meta.motions.boil, over)
  assert.deepEqual(
    errors(() => {}),
    [],
  )
  assert.match(
    errors(wrong({ keys: [{ time: 0, values: { nose: 3 } }] }))[0],
    /boil: no bone for "nose"/,
  )
  assert.match(errors(wrong({ keys: [{ time: 0 }, { time: 800 }] }))[0], /key times/)
  assert.match(errors(wrong({ duration: 20 }))[0], /duration/)
  assert.match(errors(wrong({ spin: { lid: 0.5 } }))[0], /whole turns/)
  assert.match(errors((meta) => (meta.motions = {}))[0], /at least one/)
})
