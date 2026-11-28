// SPDX-License-Identifier: Apache-2.0
// A road theme's landscape (docs/spec/slides-stage.md, 3.3, Landscapes).
import { describe, expect, it } from 'vitest'
import type { Ctx2D } from '../../lightfield/draw'
import { paintLandscape } from './landscape'
import { FOREGROUND_MARGIN, paintForeground } from './landscape-foreground'
import { propSpots, type PropKind } from './landscape-props'
import { roadTheme } from './themes'

const snow = roadTheme('snow').landscape!
const circuit = roadTheme('circuit').landscape!

/** a 2D context that records its calls: name, composite mode, fill style and arguments */
function recorder() {
  const calls: { name: string; mode: string; fill: unknown; args: unknown[] }[] = []
  let mode = 'source-over'
  let fill: unknown = '#000'
  const ctx = new Proxy(
    {},
    {
      get: (_t, key) => {
        if (key === 'globalCompositeOperation') return mode
        if (key === 'fillStyle') return fill
        if (key === 'createLinearGradient' || key === 'createRadialGradient')
          return () => ({ addColorStop() {} })
        return (...args: unknown[]) => {
          calls.push({ name: String(key), mode, fill, args })
        }
      },
      set: (_t, key, value) => {
        if (key === 'globalCompositeOperation') mode = value as string
        if (key === 'fillStyle') fill = value
        return true
      },
    },
  ) as unknown as Ctx2D
  return { ctx, calls, names: () => calls.map((c) => `${c.name}:${c.mode}`) }
}

const cam = (z: number, x = 0) => ({ x, y: 0, z, yaw: 0, travel: 1407 - z })
const opts = { half: 960, ms: 1500, seed: 3, light: false }
const course = () => ({ x: 0, y: 0 })

describe('road landscapes', () => {
  it('the snow landscape draws its sky, mountains, ground, trees and snow under the light', () => {
    const r = recorder()
    paintLandscape(r.ctx, snow, cam(1407), 1920, 1080, { ...opts, foreground: null })
    const fills = r.names().filter((c) => c.startsWith('fill'))
    expect(fills.length).toBeGreaterThan(200)
    // every fill goes under what the light field drew
    expect(fills.every((c) => c.endsWith('destination-over'))).toBe(true)
    // flakes and the sun are arcs; tiers of trees and ridges are paths
    expect(r.calls.filter((c) => c.name === 'arc').length).toBeGreaterThan(100)
    expect(r.calls.filter((c) => c.name === 'moveTo').length).toBeGreaterThan(50)
  })

  it('trees stand in the world as the camera flies past them', () => {
    const row = snow.props![0]!
    const at = (z: number) => propSpots(row, { half: 960, course, camZ: z, light: false, seed: 3 })
    const key = (s: { x: number; z: number; height: number }) =>
      [s.x, s.z, s.height].map((v) => v.toFixed(3)).join(',')
    const near = new Set(at(1407).map(key))
    const further = at(1407 - 3000)
    // the trees both cameras see are the same trees, in the same places
    const shared = further.filter((s) => s.z < 1407 - 3000 - 600 && s.z > -18000)
    expect(shared.length).toBeGreaterThan(20)
    expect(shared.every((s) => near.has(key(s)))).toBe(true)
    // on both sides of the course, outside it
    expect(further.every((s) => Math.abs(s.x) > 960)).toBe(true)
    expect(further.some((s) => s.x < 0) && further.some((s) => s.x > 0)).toBe(true)
  })

  it('the light mode draws fewer trees and flakes', () => {
    const full = recorder()
    const light = recorder()
    paintLandscape(full.ctx, snow, cam(1407), 1920, 1080, opts)
    paintLandscape(light.ctx, snow, cam(1407), 1920, 1080, { ...opts, light: true })
    expect(light.calls.length).toBeLessThan(full.calls.length * 0.7)
  })

  it('reduced motion holds the snow still', () => {
    // reduced motion holds the driver at the stop: the same clock draws the same picture
    const a = recorder()
    const b = recorder()
    paintLandscape(a.ctx, snow, cam(1407), 1920, 1080, opts)
    paintLandscape(b.ctx, snow, cam(1407), 1920, 1080, opts)
    expect(b.names()).toEqual(a.names())
  })

  it('the start lights are red at the first stop and green once the move starts', () => {
    const boards = [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: -4000 },
    ]
    const lights = (t: number) => {
      const r = recorder()
      paintLandscape(r.ctx, circuit, cam(1407 - t * 4000), 1920, 1080, {
        ...opts,
        t,
        course,
        boards,
        foreground: null,
      })
      return r.calls.filter((c) => c.name === 'arc').map((c) => c.fill)
    }
    expect(lights(0).filter((f) => f === '#ff2b2b')).toHaveLength(5)
    expect(lights(0)).not.toContain('#2bdc5a')
    expect(lights(0.3).filter((f) => f === '#2bdc5a')).toHaveLength(5)
    expect(lights(0.3)).not.toContain('#ff2b2b')
  })

  it('posts stand under every billboard and the finish crosses the course at the last one', () => {
    const boards = [
      { x: 0, y: 0, z: 0 },
      { x: 400, y: 200, z: -4000 },
      { x: -300, y: 0, z: -8000 },
    ]
    const count = (l: typeof circuit) => {
      const r = recorder()
      paintLandscape(r.ctx, l, cam(-2000), 1920, 1080, {
        ...opts,
        t: 0.9,
        course,
        boards,
        foreground: null,
      })
      return r.calls.filter((c) => c.name === 'fill').length
    }
    const bare = { ...circuit, posts: undefined, finish: false, start: false }
    const posts = count({ ...bare, posts: circuit.posts })
    const finish = count({ ...bare, finish: true })
    // two posts a billboard in view; a banner and a stripe of chequers at the last
    expect(posts - count(bare)).toBeGreaterThanOrEqual(4)
    expect(finish - count(bare)).toBeGreaterThanOrEqual(48)
  })

  it('each prop kind draws, and the light mode draws one row a side', () => {
    for (const kind of ['pine', 'tyres', 'armco', 'grandstand', 'cone'] as PropKind[]) {
      const l = { ...circuit, props: [{ kind, spacing: 800, offset: 200, rows: 2, skip: 0 }] }
      const r = recorder()
      paintLandscape(r.ctx, l, cam(1407), 1920, 1080, { ...opts, course, foreground: null })
      const bare = recorder()
      paintLandscape(bare.ctx, { ...l, props: [] }, cam(1407), 1920, 1080, {
        ...opts,
        course,
        foreground: null,
      })
      expect(r.calls.length, kind).toBeGreaterThan(bare.calls.length)
      const spots = (light: boolean) =>
        propSpots(l.props[0]!, { half: 720, course, camZ: 0, light, seed: 1 })
      expect(spots(true).length * 2).toBe(spots(false).length)
    }
  })

  it('the foreground stays in the bottom margin and sways only in flight', () => {
    for (const kind of ['skis', 'car'] as const) {
      const ys = (t: number, ms: number) => {
        const r = recorder()
        paintForeground(r.ctx, kind, 1920, 1080, t, ms)
        return r.calls
      }
      const rest = ys(1, 0)
      const points = rest
        .filter((c) =>
          ['moveTo', 'lineTo', 'quadraticCurveTo', 'fillRect', 'roundRect'].includes(c.name),
        )
        .flatMap((c) => (c.name === 'quadraticCurveTo' ? [c.args[1], c.args[3]] : [c.args[1]]))
      // the curl of a ski tip may reach a few px above the margin, never into the content
      expect(Math.min(...(points as number[]))).toBeGreaterThan(1080 * (1 - FOREGROUND_MARGIN) - 12)
      // still at rest whatever the clock; moving in flight
      expect(ys(1, 5000)).toEqual(rest)
      expect(ys(1.5, 0)).not.toEqual(ys(1.5, 700))
    }
  })
})
