// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { EasingPresetName } from '../model/types'
import { EASING_PRESETS, evalEasing } from './easing'

const PRESETS: EasingPresetName[] = [
  'easeInQuad',
  'easeOutQuad',
  'easeInOutQuad',
  'easeInCubic',
  'easeOutCubic',
  'easeInOutCubic',
  'easeInBack',
  'easeOutBack',
  'easeInOutBack',
  'easeOutBounce',
  'easeOutElastic',
]

describe('evalEasing', () => {
  it('evaluates linear easing and clamps its input boundaries', () => {
    expect(evalEasing({ kind: 'linear' }, -1)).toBe(0)
    expect(evalEasing({ kind: 'linear' }, 0)).toBe(0)
    expect(evalEasing({ kind: 'linear' }, 0.25)).toBe(0.25)
    expect(evalEasing({ kind: 'linear' }, 1)).toBe(1)
    expect(evalEasing({ kind: 'linear' }, 2)).toBe(1)
  })

  it('holds the left value until the exact end boundary', () => {
    expect(evalEasing({ kind: 'hold' }, 0)).toBe(0)
    expect(evalEasing({ kind: 'hold' }, 0.999999)).toBe(0)
    expect(evalEasing({ kind: 'hold' }, 1)).toBe(1)
  })

  it('exposes control points and exact boundaries for every preset', () => {
    expect(Object.keys(EASING_PRESETS).sort()).toEqual([...PRESETS].sort())
    for (const name of PRESETS) {
      expect(EASING_PRESETS[name]).toEqual({
        p1: { x: expect.any(Number), y: expect.any(Number) },
        p2: { x: expect.any(Number), y: expect.any(Number) },
      })
      expect(evalEasing({ kind: 'preset', name }, 0)).toBe(0)
      expect(evalEasing({ kind: 'preset', name }, 1)).toBe(1)
    }
  })

  it('uses the closed-form bounce and elastic curves', () => {
    expect(evalEasing({ kind: 'preset', name: 'easeOutBounce' }, 0.5)).toBeCloseTo(0.765625)
    expect(evalEasing({ kind: 'preset', name: 'easeOutElastic' }, 0.15)).toBeGreaterThan(1)
  })

  it('solves cubic-bezier x to y, including a flat initial x derivative', () => {
    expect(
      evalEasing(
        {
          kind: 'bezier',
          p1: { x: 0.25, y: 0.1 },
          p2: { x: 0.25, y: 1 },
        },
        0.5,
      ),
    ).toBeCloseTo(0.8024, 3)
    expect(
      evalEasing(
        {
          kind: 'bezier',
          p1: { x: 0, y: 0.2 },
          p2: { x: 0, y: 0.8 },
        },
        0.5,
      ),
    ).toBeGreaterThan(0.5)
    expect(
      evalEasing(
        {
          kind: 'bezier',
          p1: { x: 0.42, y: 0 },
          p2: { x: 0.58, y: 1 },
        },
        0,
      ),
    ).toBe(0)
    expect(
      evalEasing(
        {
          kind: 'bezier',
          p1: { x: 0.42, y: 0 },
          p2: { x: 0.58, y: 1 },
        },
        1,
      ),
    ).toBe(1)
  })
})
