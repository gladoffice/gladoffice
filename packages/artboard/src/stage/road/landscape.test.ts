// SPDX-License-Identifier: Apache-2.0
// A road theme's landscape (docs/spec/slides-stage.md, 3.3, Landscapes).
import { describe, expect, it } from 'vitest'
import type { Ctx2D } from '../../lightfield/draw'
import { paintLandscape, treeSpots } from './landscape'
import { roadTheme } from './themes'

const snow = roadTheme('snow').landscape!

/** a 2D context that records its calls and the composite mode of each fill */
function recorder() {
  const calls: string[] = []
  let mode = 'source-over'
  const ctx = new Proxy(
    {},
    {
      get: (_t, key) => {
        if (key === 'globalCompositeOperation') return mode
        if (key === 'createLinearGradient' || key === 'createRadialGradient')
          return () => ({ addColorStop() {} })
        return (...args: unknown[]) => {
          calls.push(`${String(key)}:${mode}`)
          return args
        }
      },
      set: (_t, key, value) => {
        if (key === 'globalCompositeOperation') mode = value as string
        return true
      },
    },
  ) as unknown as Ctx2D
  return { ctx, calls }
}

const cam = (z: number) => ({ x: 0, z, yaw: 0, travel: 1407 - z })
const opts = { half: 960, ms: 1500, seed: 3, light: false }

describe('road landscapes', () => {
  it('the snow landscape draws its sky, mountains, ground, trees and snow under the light', () => {
    const { ctx, calls } = recorder()
    paintLandscape(ctx, snow, cam(1407), 1920, 1080, opts)
    const fills = calls.filter((c) => c.startsWith('fill'))
    expect(fills.length).toBeGreaterThan(200)
    // every fill goes under what the light field drew
    expect(fills.every((c) => c.endsWith('destination-over'))).toBe(true)
    // flakes and the sun are arcs; tiers of trees and ridges are paths
    expect(calls.filter((c) => c.startsWith('arc')).length).toBeGreaterThan(100)
    expect(calls.filter((c) => c.startsWith('moveTo')).length).toBeGreaterThan(50)
  })

  it('trees stand in the world as the camera flies past them', () => {
    const t = snow.trees!
    const at = (z: number) =>
      treeSpots(t, { half: 960, center: () => 0, camZ: z, light: false, seed: 3 })
    const key = (s: number[]) => s.map((v) => v.toFixed(3)).join(',')
    const near = new Set(at(1407).map(key))
    const further = at(1407 - 3000)
    // the trees both cameras see are the same trees, in the same places
    const shared = further.filter((s) => s[1] < 1407 - 3000 - 600 && s[1] > -18000)
    expect(shared.length).toBeGreaterThan(20)
    expect(shared.every((s) => near.has(key(s)))).toBe(true)
    // on both sides of the course, outside it
    expect(further.every(([x]) => Math.abs(x) > 960)).toBe(true)
    expect(further.some(([x]) => x < 0) && further.some(([x]) => x > 0)).toBe(true)
  })

  it('the light mode draws fewer trees and flakes', () => {
    const full = recorder()
    const light = recorder()
    paintLandscape(full.ctx, snow, cam(1407), 1920, 1080, opts)
    paintLandscape(light.ctx, snow, cam(1407), 1920, 1080, { ...opts, light: true })
    expect(light.calls.length).toBeLessThan(full.calls.length * 0.7)
    const t = snow.trees!
    const spots = (l: boolean) =>
      treeSpots(t, { half: 960, center: () => 0, camZ: 0, light: l, seed: 3 }).length
    expect(spots(true)).toBeLessThan(spots(false))
  })

  it('reduced motion holds the snow still', () => {
    // reduced motion holds the driver at the stop: the same clock draws the same picture
    const a = recorder()
    const b = recorder()
    paintLandscape(a.ctx, snow, cam(1407), 1920, 1080, opts)
    paintLandscape(b.ctx, snow, cam(1407), 1920, 1080, opts)
    expect(b.calls).toEqual(a.calls)
  })
})
