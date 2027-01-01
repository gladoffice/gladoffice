// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { cleanLiving } from '../src/clean'
import { DEFAULT_LAYERS, type LivingPhoto, MASK_MAX_BYTES, PRESETS } from '../src/types'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

const valid: LivingPhoto = {
  v: 1,
  seed: 7,
  layers: [
    {
      kind: 'water',
      mode: 'ripples',
      amount: 0.4,
      speed: 2,
      scale: 1.5,
      angle: 30,
    },
    { kind: 'clouds', amount: 0.6, speed: 1, drift: 0.2 },
    { kind: 'grade', vignette: 0.3, grain: 0.15 },
  ],
  masks: PNG,
  horizon: 0.55,
  sun: [0.62, 0.52],
}

describe('cleanLiving', () => {
  it('cleanLiving keeps a valid photo', () => {
    expect(cleanLiving(structuredClone(valid))).toEqual(valid)
    expect(cleanLiving({ ...valid, sun: null })?.sun).toBeNull()
  })

  it('unknown layer kinds and duplicates are dropped', () => {
    const out = cleanLiving({
      v: 1,
      seed: 1,
      layers: [
        { kind: 'glow', amount: 0.2 },
        { kind: 'lava', amount: 1 },
        { kind: 'glow', amount: 0.9 },
        'rays',
        null,
        { kind: 'toString' },
      ],
    })
    expect(out?.layers).toEqual([{ kind: 'glow', amount: 0.2 }])
    // nothing left: the whole photo goes
    expect(cleanLiving({ v: 1, seed: 1, layers: [{ kind: 'lava' }] })).toBeUndefined()
    expect(cleanLiving({ v: 2, seed: 1, layers: [{ kind: 'glow', amount: 1 }] })).toBeUndefined()
    expect(cleanLiving('living')).toBeUndefined()
  })

  it('numbers are clamped to their ranges', () => {
    const out = cleanLiving({
      v: 1,
      seed: -3.5,
      layers: [
        {
          kind: 'water',
          mode: 'surf',
          amount: 3,
          speed: 0,
          scale: 9,
          angle: 1000,
        },
        { kind: 'sparkle', amount: -1, count: 99999.4 },
        { kind: 'clouds', amount: Number.NaN, speed: '2', drift: 5 },
      ],
      horizon: 1.4,
      sun: [-1, 2],
    })
    expect(out).toEqual({
      v: 1,
      seed: 0,
      layers: [
        {
          kind: 'water',
          mode: 'waves',
          amount: 1,
          speed: 0.25,
          scale: 2,
          angle: 360,
        },
        { kind: 'sparkle', amount: 0, count: 3000 },
        { ...DEFAULT_LAYERS.clouds, drift: 1 },
      ],
      horizon: 1,
      sun: [0, 1],
    })
  })

  it('depth is kept and clamped; no preset has it', () => {
    const layers = (...list: unknown[]) => cleanLiving({ v: 1, seed: 1, layers: list })?.layers
    expect(layers({ kind: 'depth', amount: 0.7 })).toEqual([{ kind: 'depth', amount: 0.7 }])
    expect(layers({ kind: 'depth', amount: 9 }, { kind: 'depth', amount: 0 })).toEqual([
      { kind: 'depth', amount: 1 },
    ])
    expect(Object.values(PRESETS).flat()).not.toContain('depth')
  })

  it('a mask that is not a PNG data URL or too large is dropped', () => {
    expect(cleanLiving({ ...valid, masks: 'data:image/jpeg;base64,AAAA' })?.masks).toBeUndefined()
    expect(cleanLiving({ ...valid, masks: 'https://example.com/m.png' })?.masks).toBeUndefined()
    const big = PNG + 'A'.repeat(MASK_MAX_BYTES)
    expect(cleanLiving({ ...valid, masks: big })?.masks).toBeUndefined()
    expect(cleanLiving({ ...valid, masks: 42 })?.masks).toBeUndefined()
  })
})
