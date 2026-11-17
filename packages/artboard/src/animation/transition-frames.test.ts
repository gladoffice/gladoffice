// SPDX-License-Identifier: Apache-2.0
// Each page transition's own motion (docs/spec/motion.md, 2.6, 9.10 and 9.17): what the
// incoming page looks like at the start, the middle and the end, for the transitions the
// shared sweeps (it moves, it ends at rest, PowerPoint round trip) checked only as a group.
// The motion paths of the Animate panel's gallery are here too.
import { describe, expect, it } from 'vitest'
import { createPage, createText } from '../utils/factory'
import type { ElementAnimation } from '../types'
import { motionPaths } from './effects'
import type { MotionFrame } from './frame'
import { stepFrame } from './sample'
import { buildTimeline } from './timeline'
import { transitionFrame, transitionOrigin } from './transition-frame'

/** the incoming page at 0, ¼, ½, ¾ and the end of a 1 s transition */
const run = (id: string) => [0, 0.25, 0.5, 0.75, 1].map((f) => transitionFrame(id, 1000, f * 1000))
const xs = (f: MotionFrame) => f.polygon!.filter((_, i) => i % 2 === 0)
const ys = (f: MotionFrame) => f.polygon!.filter((_, i) => i % 2 === 1)

describe('3-D and depth transitions', () => {
  it('cube turns the page in about its left edge from 90°', () => {
    const [a, , m, , z] = run('cube')
    expect(transitionOrigin('cube')).toBe('0% 50%')
    expect(a).toMatchObject({ xp: 100, ry: 90 })
    expect(m.ry).toBeCloseTo(45)
    // the cube's face recedes halfway through
    expect(m.scale!).toBeLessThan(1)
    expect(z).toMatchObject({ xp: 0, ry: 0, scale: 1 })
  })

  it('gallery slides a small page in turned, then grows it', () => {
    const [a, , m, q, z] = run('gallery')
    expect(a.xp!).toBeGreaterThan(100)
    expect(a.ry!).toBeLessThan(0)
    expect(a.scale!).toBeLessThan(1)
    // it arrives in place before it grows to full size
    expect(q).toMatchObject({ xp: 0, ry: 0 })
    expect(q.scale!).toBeLessThan(1)
    expect(m.xp!).toBeLessThan(a.xp!)
    expect(z).toMatchObject({ xp: 0, ry: 0, scale: 1 })
  })

  it('conveyor slides in tilted back on a belt, then stands up', () => {
    const [a, , m, , z] = run('conveyor')
    expect(a).toMatchObject({ xp: 100, rx: 25 })
    expect(m.rx).toBe(25)
    expect(m.xp!).toBeLessThan(a.xp!)
    expect(z).toMatchObject({ xp: 0, rx: 0, scale: 1 })
  })

  it('pop-up page stands up from its foot with an overshoot', () => {
    const frames = run('pop-up-page')
    expect(transitionOrigin('pop-up-page')).toBe('50% 100%')
    expect(frames[0]).toMatchObject({ opacity: 0, rx: 80 })
    // it swings past upright and back
    expect(Math.min(...frames.map((f) => f.rx!))).toBeLessThan(0)
    expect(frames[4]).toMatchObject({ opacity: 1, rx: 0 })
  })

  it('zoom through grows a circle from the centre while it zooms in', () => {
    const [a, , m, , z] = run('zoom-through')
    expect(a).toMatchObject({ opacity: 0, scale: 0.6, circle: [0, 50, 50] })
    expect(m.circle![0]).toBeGreaterThan(0)
    expect(m.scale!).toBeGreaterThan(0.6)
    expect(z).toMatchObject({ opacity: 1, scale: 1, circle: [75, 50, 50] })
  })

  it('newsflash spins in from a dot, two full turns', () => {
    const [a, , m, , z] = run('newsflash')
    expect(a).toMatchObject({ opacity: 0, scale: 0.02, rotate: -720 })
    expect(m.rotate!).toBeGreaterThan(-720)
    expect(m.rotate!).toBeLessThan(0)
    expect(z).toMatchObject({ opacity: 1, scale: 1, rotate: 0 })
  })

  it('whip pan arrives fast with a motion blur that clears', () => {
    const [a, , m, q, z] = run('whip-pan')
    expect(a).toMatchObject({ xp: 100, blur: 24 })
    expect(m.blur!).toBeLessThan(a.blur!)
    // a small overshoot past its place before it settles
    expect(q.xp!).toBeLessThan(0)
    expect(z).toMatchObject({ xp: 0, blur: 0 })
  })

  it('plate slide registers two colour plates while it settles', () => {
    const [a, , m, , z] = run('plate-slide')
    expect(a.opacity).toBe(0)
    expect(a.plates).toEqual([14, -8])
    expect(Math.abs(m.plates![0])).toBeLessThan(14)
    expect(z).toMatchObject({ opacity: 1, xp: 0, yp: 0, plates: [0, 0] })
  })

  it('press lands slightly large while a cover rolls up', () => {
    const [a, , m, , z] = run('press')
    expect(a).toMatchObject({ scale: 1.02, inset: [0, 0, 100, 0] })
    expect(m.inset![2]).toBeLessThan(100)
    expect(z).toMatchObject({ scale: 1, inset: [0, 0, 0, 0] })
  })
})

describe('clip and mask transitions', () => {
  it('page curl peels the old page back from the top-left corner', () => {
    const [a, q, m, , z] = run('page-curl')
    // nothing of the new page at the start: every point at the bottom-right corner
    expect(new Set(xs(a))).toEqual(new Set([100]))
    // the fold line moves up and left
    expect(q.polygon![0]!).toBeLessThan(100)
    expect(m.polygon![0]).toBe(0)
    expect(z.polygon).toEqual([0, 100, 100, 100, 100, 0, 0, 0, 0, 0])
  })

  it('curtains part from the middle to both sides', () => {
    const [a, , m, , z] = run('curtains')
    expect(new Set(xs(a))).toEqual(new Set([50]))
    const half = xs(m).length / 2
    // the left edge moves left and the right edge right; the hem leads at the bottom
    expect(Math.max(...xs(m).slice(0, half))).toBeLessThan(50)
    expect(Math.min(...xs(m).slice(half))).toBeGreaterThan(50)
    expect(xs(m)[half - 1]!).toBeLessThan(xs(m)[0]!)
    expect(Math.max(...xs(z).slice(0, half))).toBeLessThan(0)
    expect(Math.min(...xs(z).slice(half))).toBeGreaterThan(100)
  })

  it('ripple opens a centred circle while the page throbs', () => {
    const frames = run('ripple')
    expect(frames[0]).toMatchObject({ scale: 1, circle: [0, 50, 50] })
    expect(frames[1]!.scale!).toBeGreaterThan(1)
    expect(frames[2]!.scale!).toBeLessThan(1)
    expect(frames[4]).toMatchObject({ scale: 1, circle: [75, 50, 50] })
  })

  it('brush wipe drags a ragged edge from left to right', () => {
    const [a, , m, , z] = run('brush-wipe')
    // the edge is ragged: its points are not all at one x
    expect(new Set(xs(a).slice(1, -1)).size).toBeGreaterThan(3)
    expect(Math.max(...xs(a))).toBeLessThan(0)
    expect(Math.min(...xs(m).slice(1, -1))).toBeGreaterThan(Math.max(...xs(a)))
    expect(Math.min(...xs(z).slice(1, -1))).toBeGreaterThan(100)
  })

  it('ink wipe spreads a blot from a seeded point past the page', () => {
    const [a, q, , , z] = run('ink-wipe')
    // a point to start with
    expect(new Set(xs(a)).size).toBe(1)
    expect(new Set(ys(a)).size).toBe(1)
    expect(Math.min(...xs(q))).toBeLessThan(0)
    expect(Math.min(...xs(z))).toBeLessThan(0)
    expect(Math.max(...xs(z))).toBeGreaterThan(100)
    expect(Math.min(...ys(z))).toBeLessThan(0)
    expect(Math.max(...ys(z))).toBeGreaterThan(100)
  })

  it('torn paper tears across with a jagged edge', () => {
    const [a, , m, , z] = run('torn-paper')
    const edge = (f: MotionFrame) => xs(f).slice(1, -1)
    expect(Math.max(...edge(a))).toBeLessThan(0)
    expect(new Set(edge(a)).size).toBeGreaterThan(5)
    expect(Math.min(...edge(m))).toBeGreaterThan(0)
    expect(Math.min(...edge(m))).toBeLessThan(100)
    expect(Math.min(...edge(z))).toBeGreaterThan(100)
  })

  it('seam opens a hairline across the middle, then up and down', () => {
    const [a, q, m, , z] = run('seam')
    expect(a.inset).toEqual([49.5, 100, 49.5, 0])
    // first it draws across, then it opens
    expect(q.inset![0]).toBe(49.5)
    expect(q.inset![1]).toBeLessThan(100)
    expect(m.inset![1]).toBe(0)
    expect(z.inset).toEqual([0, 0, 0, 0])
  })

  it('shutter opens a turning hexagon from the centre', () => {
    const [a, q, , , z] = run('shutter')
    expect(a.polygon).toHaveLength(12)
    expect(new Set(a.polygon)).toEqual(new Set([50]))
    expect(new Set(xs(q)).size).toBeGreaterThan(1)
    // past every corner at the end
    expect(Math.min(...xs(z))).toBeLessThan(0)
    expect(Math.max(...xs(z))).toBeGreaterThan(100)
    expect(Math.min(...ys(z))).toBeLessThan(0)
    expect(Math.max(...ys(z))).toBeGreaterThan(100)
  })

  it('pixel dissolve fills a 16 × 9 grid of cells in steps', () => {
    const area = (f: MotionFrame) => {
      // each cell is a rectangle after a return to the origin: x, y pairs of 6 points
      let sum = 0
      const p = f.polygon!
      for (let i = 0; i + 11 < p.length; i += 12) {
        const w = p[i + 4]! - p[i + 2]!
        const h = p[i + 7]! - p[i + 5]!
        sum += Math.max(0, w) * Math.max(0, h)
      }
      return sum
    }
    const frames = run('pixel-dissolve')
    const areas = frames.map(area)
    expect(areas[0]).toBe(0)
    expect(areas[1]!).toBeGreaterThan(0)
    expect(areas[2]!).toBeGreaterThan(areas[1]!)
    expect(areas[4]!).toBeCloseTo(100 * 100, -1)
    // a cell is a sixteenth wide and a ninth high
    expect(frames[1]!.polygon!.slice(4, 6)).toEqual([6.25, 0])
    expect(frames[1]!.polygon![7]).toBe(11.11)
  })

  it('scroll roll unrolls the page from the top', () => {
    const [a, , m, , z] = run('scroll-roll')
    expect(a.inset).toEqual([100, 0, 0, 0])
    expect(m.inset![0]).toBeCloseTo(50)
    expect(z.inset).toEqual([0, 0, 0, 0])
  })

  it('blinds open six slats of the page together', () => {
    const [a, , m, , z] = run('blinds-tr')
    const heights = (f: MotionFrame) =>
      Array.from({ length: 6 }, (_, k) => f.polygon![k * 8 + 5]! - f.polygon![k * 8 + 1]!)
    for (const h of heights(a)) expect(h).toBeCloseTo(0)
    const mid = heights(m)
    for (const h of mid) {
      expect(h).toBeGreaterThan(0)
      expect(h).toBeCloseTo(mid[0]!, 2)
    }
    for (const h of heights(z)) expect(h).toBeCloseTo(16.667, 2)
  })
})

describe('motion paths from the gallery', () => {
  /** the element's move at a fraction of a 1 s run along a gallery path */
  const along = (id: string, f: number) => {
    const preset = motionPaths(1920).find((p) => p.id === id)!
    const a: ElementAnimation = {
      effect: 'path',
      path: preset.path,
      duration: 1000,
      delay: 0,
      trigger: 'auto',
      order: 0,
    }
    const [step] = buildTimeline({
      ...createPage(),
      elements: [{ ...createText(), animation: a }],
    }).auto
    const fr = stepFrame(step!, f * 1000)
    return { x: fr.x ?? 0, y: fr.y ?? 0 }
  }

  it('Line right moves a quarter of the page width to the right', () => {
    expect(along('right', 1)).toEqual({ x: 480, y: 0 })
    expect(along('right', 0.5).x).toBeCloseTo(240, 0)
    expect(along('right', 0.5).y).toBe(0)
  })

  it('Line down moves a quarter of the page width down', () => {
    expect(along('down', 1)).toEqual({ x: 0, y: 480 })
    expect(along('down', 0.5).x).toBe(0)
  })

  it('Circle goes round and ends where it started', () => {
    const end = along('circle', 1)
    expect(Math.abs(end.x)).toBeLessThan(1)
    expect(Math.abs(end.y)).toBeLessThan(1)
    // halfway: the bottom of the circle, a diameter (half the quarter width) below
    const mid = along('circle', 0.5)
    expect(Math.abs(mid.x)).toBeLessThan(5)
    expect(mid.y).toBeCloseTo(480, -1)
    // a quarter: off to the side
    expect(Math.abs(along('circle', 0.25).x)).toBeGreaterThan(100)
  })

  it('Zigzag goes right in teeth, up and down', () => {
    const end = along('zigzag', 1)
    expect(end).toEqual({ x: 480, y: 0 })
    const ys2 = [0.125, 0.25, 0.375, 0.5, 0.625, 0.75].map((f) => along('zigzag', f).y)
    expect(Math.max(...ys2)).toBeGreaterThan(50)
    // it comes back up between the teeth
    expect(Math.min(...ys2.slice(1))).toBeLessThan(Math.max(...ys2))
  })
})
