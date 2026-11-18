// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { livingPlan, presetLayers } from '../src/plan'
import { DEFAULT_LAYERS, PRESETS, type PresetId } from '../src/types'

describe('livingPlan', () => {
  it('livingPlan resolves a preset', () => {
    // a living-photo step on a plain image plays the sea preset
    const plan = livingPlan(undefined, {
      src: 'a.png',
      period: 15000,
      seed: 42,
    })
    expect(Object.keys(plan.l)).toEqual([...PRESETS.sea])
    expect(plan.l.water).toEqual(DEFAULT_LAYERS.water)
    expect(plan).toMatchObject({
      src: 'a.png',
      cr: [0, 0, 1, 1],
      hz: 0.5,
      sun: null,
      d: 15000,
      st: 0,
      sd: 42,
    })
    expect(presetLayers('lake').find((l) => l.kind === 'water')).toMatchObject({
      mode: 'ripples',
    })
    expect(presetLayers('river').find((l) => l.kind === 'water')).toMatchObject({ mode: 'flow' })
    for (const id of Object.keys(PRESETS) as PresetId[])
      expect(presetLayers(id).map((l) => l.kind)).toEqual([...PRESETS[id]])
    // presets hand out copies
    const a = presetLayers('sea')
    ;(a[0] as { amount: number }).amount = 0
    expect(presetLayers('sea')[0]).toEqual(DEFAULT_LAYERS.water)
  })

  it('takes the photo seed, horizon, sun, masks, crop and clock', () => {
    const plan = livingPlan(
      {
        v: 1,
        seed: 9,
        layers: [{ kind: 'glow', amount: 0.3 }],
        horizon: 0.6,
        sun: [0.5, 0.4],
        masks: 'data:image/png;base64,AA',
      },
      {
        src: 's',
        crop: [0.1, 0.2, 0.5, 0.9],
        period: 100000,
        still: 70000,
        seed: 1,
        repeat: 2,
      },
    )
    expect(plan).toEqual({
      src: 's',
      m: 'data:image/png;base64,AA',
      cr: [0.1, 0.2, 0.5, 0.8],
      hz: 0.6,
      sun: [0.5, 0.4],
      d: 60000,
      st: 10000,
      sd: 9,
      r: 2,
      l: { glow: { kind: 'glow', amount: 0.3 } },
    })
  })
})
