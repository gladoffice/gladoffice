// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { livingPlan, presetLayers } from '../src/plan'
import {
  displacement,
  type Field,
  harmonic,
  LIVING_K,
  phase,
  sparklePoints,
  waterDisplacement,
} from '../src/reference'
import type { LivingLayer } from '../src/types'

const plan = (layers: LivingLayer[], period = 15000) =>
  livingPlan({ v: 1, seed: 3, layers, horizon: 0.55 }, { src: 'p', period, seed: 1 })
const sea = (period = 15000): Field => ({ plan: plan(presetLayers('sea'), period), asp: 16 / 9 })
const grid = (n: number) => Array.from({ length: n }, (_, i) => (i + 0.5) / n)

describe('the CPU reference', () => {
  it('the phase wraps at the period', () => {
    expect(phase(0, 0, 15000)).toBe(0)
    expect(phase(0, 15000, 15000)).toBe(0)
    expect(phase(2500, 15000, 10000)).toBe(phase(2500, 5000, 10000))
    expect(phase(0, 7500, 15000)).toBe(0.5)
    expect(phase(0, -2500, 10000)).toBe(0.75)
    for (const st of [0, 333, 4999]) expect(phase(st, 12000, 12000)).toBe(phase(st, 0, 12000))
  })

  it('frequencies are whole harmonics of the period', () => {
    for (const d of [4000, 8000, 10000, 15000, 60000])
      for (const speed of [0.25, 1, 2.5, 4])
        for (const w of [...LIVING_K.wave.w, ...LIVING_K.ripple.w, ...LIVING_K.cloud.w]) {
          const k = harmonic(w, speed, d)
          expect(Number.isInteger(k) && k >= 1).toBe(true)
        }
    // the prototype's 10 s loop: waves k = 2, 3, 4, 5
    expect(LIVING_K.wave.w.map((w) => harmonic(w, 1, 10000))).toEqual([2, 3, 4, 5])
    // so the field at t and t + period is the same, for every mode
    for (const mode of ['waves', 'ripples', 'flow'] as const) {
      const f: Field = {
        plan: plan(
          [
            { kind: 'water', mode, amount: 0.7, speed: 1.7, scale: 1.3, angle: 30 },
            { kind: 'clouds', amount: 0.6, speed: 2.2, drift: 0 },
          ],
          13000,
        ),
        asp: 1.5,
      }
      for (const x of grid(5))
        for (const y of grid(7)) {
          const a = displacement(f, x, y, phase(0, 1234, 13000))
          const b = displacement(f, x, y, phase(0, 1234 + 13000, 13000))
          expect(a).toEqual(b)
        }
    }
  })

  it('the displacement is zero in the freeze mask', () => {
    const f: Field = {
      ...sea(),
      // freeze the left half, water everywhere, sky nowhere
      mask: (x) => [1, 0, x < 0.5 ? 1 : 0],
      has: [true, false, true],
    }
    let moved = 0
    for (const x of grid(10))
      for (const y of grid(10))
        for (const ph of [0.1, 0.37, 0.8]) {
          const [dx, dy] = displacement(f, x, y, ph)
          if (x < 0.5) expect(Math.abs(dx) + Math.abs(dy)).toBe(0)
          else moved += Math.abs(dx) + Math.abs(dy)
        }
    expect(moved).toBeGreaterThan(0)
  })

  it('the displacement is zero above the horizon without masks', () => {
    const f: Field = { plan: plan([presetLayers('sea')[0]!]), asp: 16 / 9 }
    for (const x of grid(9))
      for (const y of grid(20).filter((y) => y < 0.55))
        for (const ph of [0, 0.25, 0.6]) {
          const [dx, dy] = displacement(f, x, y, ph)
          expect(Math.abs(dx) + Math.abs(dy)).toBe(0)
        }
    // and the water moves below it, more near the bottom
    const near = Math.abs(waterDisplacement(f, 0.5, 0.95, 0.3)[1])
    expect(near).toBeGreaterThan(0)
    expect(Math.abs(waterDisplacement(f, 0.5, 0.56, 0.3)[1])).toBeLessThan(near)
  })

  it('sparkle positions depend only on the seed', () => {
    const w = 64
    const h = 48
    const weight = new Float32Array(w * h).map(
      (_, i) => ((i % w) / w) ** 2 * (i > w * h * 0.6 ? 1 : 0),
    )
    const a = sparklePoints(weight, w, h, 500, 7)
    expect(sparklePoints(weight.slice(), w, h, 500, 7)).toEqual(a)
    expect(sparklePoints(weight, w, h, 500, 8)).not.toEqual(a)
    expect(a.length).toBe(2500)
    for (let i = 0; i < a.length; i += 5) {
      // only where the weight is
      expect(a[i + 1]!).toBeGreaterThanOrEqual(28 / 48)
      expect(a[i]!).toBeGreaterThan(0)
    }
    // no weight: no sparkles
    expect(sparklePoints(new Float32Array(w * h), w, h, 500, 7).length).toBe(0)
  })
})
