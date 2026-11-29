// SPDX-License-Identifier: Apache-2.0
// A road theme's landscape (docs/spec/fly-through.md, 3.3, Landscapes).
import { describe, expect, it } from 'vitest'
import type { Ctx2D } from '../../lightfield/draw'
import { paintLandscape, type Landscape } from './landscape'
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

  it('a gantry holds no dark screen: only its posts are drawn, nothing over the board', () => {
    for (const theme of ['circuit', 'ice-night']) {
      const l = roadTheme(theme).landscape!
      const r = recorder()
      // a board far ahead, wholly above the ground: its posts and nothing where the board is
      paintLandscape(
        r.ctx,
        { ...l, props: [], finish: false, start: false },
        cam(1407),
        1920,
        1080,
        {
          ...opts,
          course,
          boards: [{ x: 0, y: 0, z: -6000 }],
          foreground: null,
        },
      )
      const quads = r.calls.filter((c) => c.name === 'fill' && c.fill === l.posts!.color).length
      // the dark screens the gantries once held (owner report, 2026-11-29: stray dark boxes)
      const other = r.calls.filter((c) => ['#23262c', '#202b40'].includes(String(c.fill)))
      expect(quads).toBe(2)
      expect(other).toEqual([])
    }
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

  it("the ice channel's walls follow the course and the outer wall rises in a bend", () => {
    const walls = { height: 160, color: '#6083a4', inner: '#b1d4ef', lip: '#f0f5ff' }
    const lip = (path: typeof optsWithPath, bank: number) => {
      const r = recorder()
      paintLandscape(
        r.ctx,
        { sky: [], ground: snow.ground, course: { half: 620, walls: { ...walls, bank } } },
        cam(1407),
        1920,
        1080,
        { ...opts, course: path },
      )
      return r.calls
        .filter((c) => c.fill === walls.lip && c.name === 'moveTo')
        .map((c) => c.args as number[])
    }
    const optsWithPath = (z: number) => ({ x: 0.12 * z, y: 0 })
    const straight = lip(optsWithPath, 0)
    expect(straight.length).toBeGreaterThan(4)
    // A constant heading, even a diagonal one, must not bank the track.
    expect(lip(optsWithPath, 0.6)).toEqual(straight)
    const rise = lip((z) => ({ x: 0.12 * z + 30, y: 20 }), 0)
    expect(rise[0]![0]).toBeGreaterThan(straight[0]![0]!)
    expect(rise[0]![1]).toBeLessThan(straight[0]![1]!)
    for (const turn of [-1, 1]) {
      // Signed curvature throughout; check points at roughly the first stop, on both lips.
      const bend = (z: number) => ({ x: turn * 400 * (Math.hypot(1, z / 700) - 1), y: 0 })
      const flat = lip(bend, 0)
      const banked = lip(bend, 0.6)
      const near = flat
        .map(([x, y], i) => ({ x: x!, y: y!, top: banked[i]![1]! }))
        .filter(({ y }) => y > 800 && y < 1050)
      const outer = near.filter(({ x }) => (x - 960) * turn < 0)
      const inner = near.filter(({ x }) => (x - 960) * turn > 0)
      expect(outer.some(({ y, top }) => top < y - 1)).toBe(true)
      expect(inner.length).toBeGreaterThan(0)
      expect(inner.every(({ y, top }) => Math.abs(top - y) < 0.001)).toBe(true)
    }
  })

  it('floodlights glow only in a night landscape', () => {
    const base: Landscape = {
      sky: [],
      ground: snow.ground,
      props: [{ kind: 'floodlight', spacing: 900, offset: 130, skip: 0 }],
    }
    const showsGlow = (l: Landscape) => {
      const r = recorder()
      paintLandscape(r.ctx, l, cam(1407), 1920, 1080, opts)
      return r.calls.some((c) => c.name === 'fill' && c.fill === '#fff2c8')
    }
    expect(showsGlow(base)).toBe(false)
    expect(showsGlow({ ...base, night: { glow: '#fff2c8' } })).toBe(true)
    expect(showsGlow({ ...base, props: [], night: { glow: '#fff2c8' } })).toBe(false)
  })

  it('stars stand still in reduced motion', () => {
    const stars = (seed: number, ms: number) => {
      const r = recorder()
      paintLandscape(
        r.ctx,
        { sky: [], ground: snow.ground, stars: { count: 24, alpha: 0.7 } },
        cam(1407),
        1920,
        1080,
        { ...opts, seed, ms },
      )
      return r.calls.filter((c) => c.name === 'arc').map((c) => c.args)
    }
    const first = stars(31, 0)
    expect(first).toHaveLength(24)
    expect(first.every(([, y]) => Number(y) < 540)).toBe(true)
    expect(stars(31, 5000)).toEqual(first)
    expect(stars(32, 0)).not.toEqual(first)
  })

  it('the ice oval draws lane lines and no walls', () => {
    const oval = roadTheme('ice-oval')
    expect(oval.id).toBe('ice-oval')
    const surface = oval.landscape!.course!
    expect(surface.walls).toBeUndefined()
    expect(surface.lanes!.count).toBe(2)
    const lanes = (count: number) => {
      const r = recorder()
      paintLandscape(
        r.ctx,
        {
          sky: [],
          ground: snow.ground,
          course: { ...surface, lanes: { color: '#ededed', count, markers: '#a73331' } },
        },
        cam(1407),
        1920,
        1080,
        opts,
      )
      return r.calls.filter((c) => c.name === 'fill')
    }
    const one = lanes(1)
    const two = lanes(2)
    const n = (list: typeof one, color: string) => list.filter((c) => c.fill === color).length
    expect(n(two, '#a73331')).toBeGreaterThan(3)
    expect(n(one, '#ededed')).toBeGreaterThan(0)
    expect(n(two, '#ededed')).toBe(2 * n(one, '#ededed'))
  })

  it('the light mode draws one row of props a side in the ice themes', () => {
    const used = new Set<PropKind>()
    for (const id of ['ice-forest', 'ice-alpine', 'ice-night', 'ice-oval']) {
      const th = roadTheme(id)
      expect(th.id).toBe(id)
      for (const row of th.landscape!.props!) {
        used.add(row.kind)
        const spots = (light: boolean) =>
          propSpots(
            { ...row, rows: 2, skip: 0 },
            { half: 620, course, stops: [{ z: 0 }, { z: -3000 }], seed: 7, camZ: 0, light },
          )
        const light = spots(true)
        expect(light.length).toBeGreaterThan(0)
        expect(light.length * 2).toBe(spots(false).length)
        if (row.stops === 'first') expect(light.map((p) => p.z)).toEqual([0])
        if (row.stops === 'all') expect([...new Set(light.map((p) => p.z))]).toEqual([0, -3000])
      }
    }
    for (const kind of ['floodlight', 'fence', 'flags', 'hut', 'rock'] as const) {
      expect(used.has(kind)).toBe(true)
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
