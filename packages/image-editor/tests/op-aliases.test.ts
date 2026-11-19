// SPDX-License-Identifier: Apache-2.0
// The picture editor's apply reads aliases as the CLI does (docs/spec/agent-editors.md, Op
// aliases and unknown fields): the in-app agent and live_tab_execute run through it.
import { expect, it } from 'vitest'
import { applyImageOps } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { solid } from './harness'

const picture = () => new PictureDoc(4, 4, solid(4, 4, [255, 255, 255, 255]))

it('the in-app image apply accepts the same aliases', async () => {
  const doc = picture()
  // the other casing, and hidden for visible (inverted)
  const r = await applyImageOps(doc, [{ op: 'set_layer', layer: 0, hidden: true }])
  expect('failure' in r).toBe(false)
  expect(doc.layers[0]!.visible).toBe(false)
  const bad = await applyImageOps(doc, [{ op: 'set_layer', layer: 0, opacty: 50 }])
  expect(bad).toMatchObject({
    failure: { op: 'setLayer', reason: 'unknown_field', field: 'opacty', did_you_mean: 'opacity' },
  })
})

it('image setLayer opacity below 1 warns opacity_scale', async () => {
  const doc = picture()
  const r = await applyImageOps(doc, [{ op: 'setLayer', layer: 0, opacity: 0.5 }])
  expect(r).toMatchObject({ warnings: [{ code: 'opacity_scale' }] })
  expect(doc.layers[0]!.opacity).toBeCloseTo(0.005)
  const whole = await applyImageOps(doc, [{ op: 'setLayer', layer: 0, opacity: 50 }])
  expect('warnings' in whole).toBe(false)
})
