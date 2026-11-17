// SPDX-License-Identifier: Apache-2.0
// Each element effect's own motion (docs/spec/motion.md, 2 and 9.9): the frames its step
// plays at the start, the middle and the end, for the effects the shared sweeps (ends at
// rest, reduced fade) checked only as a group.
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createImage, createPage, createText } from '../utils/factory'
import type { AnimationEffect, CanvasElement } from '../types'
import { EFFECTS } from './effects/index'
import type { MotionFrame } from './frame'
import { segmentFrames, stepFrame } from './sample'
import { buildTimeline, type Step } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'frames' }

/** the one step an effect on a picture (or a text) compiles to */
function stepOf(effect: string, text = false): Step {
  const el: CanvasElement = text
    ? createText({ text: 'Grand opening 2026', x: 100, y: 100, width: 800, height: 200 })
    : createImage({ x: 200, y: 150, width: 800, height: 500 })
  el.animation = {
    effect: effect as AnimationEffect,
    duration: EFFECTS[effect]!.duration ?? 800,
    delay: 0,
    trigger: 'auto',
    order: 0,
  }
  const timeline = buildTimeline({ ...createPage(), elements: [el] }, CTX)
  const steps = [...timeline.auto, ...(timeline.loops ?? [])]
  expect(steps, effect).toHaveLength(1)
  return steps[0]!
}

/** the step's frame at a fraction of its run */
const at = (s: Step, f: number): MotionFrame => stepFrame(s, f * s.duration)
/** the frames at 0, ½ and the end */
const run = (effect: string) => {
  const s = stepOf(effect)
  return { s, a: at(s, 0), m: at(s, 0.5), z: at(s, 1) }
}

describe('mask and clip reveals', () => {
  it('iris opens a centred circle from nothing to past the corners', () => {
    const { a, m, z } = run('iris')
    expect(a.circle).toEqual([0, 50, 50])
    expect(m.circle![0]).toBeGreaterThan(0)
    expect(m.circle![0]).toBeLessThan(z.circle![0])
    // a radius of 50·√2 % reaches the corners of the box
    expect(z.circle![0]).toBeGreaterThanOrEqual(70.7)
    expect(z.circle!.slice(1)).toEqual([50, 50])
  })

  it('diagonal wipe moves a slanted edge across the box', () => {
    const { a, m, z } = run('diagonal-wipe')
    const right = (f: MotionFrame) => [f.polygon![2]!, f.polygon![4]!]
    // top-right and bottom-right corners: the edge leans, and it moves right
    const [ta, ba] = right(a)
    const [tm, bm] = right(m)
    const [tz, bz] = right(z)
    expect(ta).toBeLessThanOrEqual(0)
    expect(tm).toBeGreaterThan(ta)
    expect(tz).toBeGreaterThan(tm)
    expect(tz).not.toBe(bz)
    expect(tm - bm).toBeCloseTo(tz - bz, 0)
    // once done the whole box is inside the polygon
    expect(Math.min(tz, bz)).toBeGreaterThanOrEqual(100)
    expect(ba).toBeLessThan(0)
  })

  it('blinds open eight horizontal slats, each from its top', () => {
    const { a, m, z } = run('blinds')
    const slats = (f: MotionFrame) =>
      Array.from({ length: 8 }, (_, k) => {
        const p = f.polygon!.slice(k * 8, k * 8 + 8)
        return { top: p[1]!, bottom: p[5]! }
      })
    for (const [k, s] of slats(a).entries()) {
      expect(s.top).toBeCloseTo(k * 12.5)
      expect(s.bottom - s.top).toBeCloseTo(0)
    }
    for (const s of slats(m)) {
      expect(s.bottom - s.top).toBeGreaterThan(0)
      expect(s.bottom - s.top).toBeLessThanOrEqual(12.5)
    }
    for (const s of slats(z)) expect(s.bottom - s.top).toBeCloseTo(12.5)
  })

  it('fan reveal sweeps a fan from the bottom centre', () => {
    const { a, m, z } = run('fan-reveal')
    // every point but the pivot starts on one ray: the fan is shut
    expect(a.polygon!.slice(0, 2)).toEqual([50, 100])
    const xs = (f: MotionFrame) => f.polygon!.filter((_, i) => i % 2 === 0).slice(1)
    expect(new Set(xs(a)).size).toBe(1)
    // opening: the outermost ray swings out to the left and the right of the box
    expect(Math.min(...xs(m))).toBeLessThan(0)
    expect(Math.max(...xs(m))).toBeGreaterThan(100)
    expect(z.polygon!.slice(0, 2)).toEqual([50, 100])
    expect(z.polygon![3]!).toBeGreaterThan(100)
  })

  it('callout draw uncovers the box from its left edge', () => {
    const { a, m, z } = run('callout-draw')
    expect(a.inset).toEqual([0, 100, 0, 0])
    expect(m.inset![1]).toBeCloseTo(50)
    expect(z.inset).toEqual([0, 0, 0, 0])
  })

  it.each(['brush-reveal', 'hatch-in', 'scribble-in', 'spray-in'])(
    '%s plays its own generated mask from empty to full',
    (id) => {
      const { s, a, m, z } = run(id)
      expect(s.mask?.p).toBe(id)
      expect(s.mask!.n).toBeGreaterThan(2)
      // the mask's frames are eased from 0 to 1, in order
      expect(s.mask!.ps[0]).toBe(0)
      expect(s.mask!.ps.at(-1)).toBe(1)
      for (let i = 1; i < s.mask!.ps.length; i++)
        expect(s.mask!.ps[i]!).toBeGreaterThanOrEqual(s.mask!.ps[i - 1]!)
      expect(a.mk).toBe(0)
      expect(m.mk!).toBeGreaterThan(0.3)
      expect(m.mk!).toBeLessThan(0.7)
      expect(z.mk).toBe(1)
    },
  )
})

describe('filters, lifts and folds', () => {
  it('focus in sharpens from a bright blur', () => {
    const { a, m, z } = run('focus-in')
    expect(a.blur!).toBeGreaterThan(10)
    expect(a.bright!).toBeGreaterThan(1)
    expect(m.blur!).toBeLessThan(a.blur!)
    expect(z).toMatchObject({ opacity: 1, blur: 0, bright: 1 })
  })

  it('polaroid develops: warm and faded colour settles while it drops in', () => {
    const { a, m, z } = run('polaroid')
    expect(a.y!).toBeLessThan(0)
    expect(a.rotate).not.toBe(0)
    expect(a.saturate!).toBeLessThan(1)
    expect(a.sepia!).toBeGreaterThan(0)
    expect(a.hue!).toBeGreaterThan(0)
    // the drop lands early; the colour still develops
    expect(m.y).toBe(0)
    expect(m.sepia!).toBeGreaterThan(0)
    expect(m.sepia!).toBeLessThan(a.sepia!)
    expect(z).toMatchObject({ saturate: 1, contrast: 1, hue: 0, bright: 1, sepia: 0 })
  })

  it('light sweep settles from over-exposed and slides a light band across', () => {
    const { s, a, m, z } = run('light-sweep')
    expect(a.bright).toBe(1.6)
    expect(m.bright!).toBeLessThan(a.bright!)
    expect(z.bright).toBe(1)
    expect(s.ov).toHaveLength(1)
    expect(s.ov![0]!.st).toContain('linear-gradient')
    expect(s.ov![0]!.kf.map((k) => k.backgroundPosition)).toEqual(['0% 0', '100% 0'])
  })

  it('cutout drop falls in with a shadow that shrinks as it lands', () => {
    const { a, m, z } = run('cutout-drop')
    expect(a.y!).toBeLessThan(0)
    expect(a.lift!).toBeGreaterThan(0)
    // the shadow follows the height: half of it
    for (const f of [a, m]) expect(f.lift!).toBeCloseTo(-f.y! / 2, 1)
    expect(z).toMatchObject({ y: 0, lift: 0, opacity: 1 })
  })

  it('layer stack lowers a lifted, larger layer onto its place', () => {
    const { a, m, z } = run('layer-stack')
    expect(a.y!).toBeLessThan(0)
    expect(a.scale!).toBeGreaterThan(1)
    expect(a.lift!).toBeGreaterThan(0)
    expect(m.lift!).toBeLessThan(a.lift!)
    expect(z).toMatchObject({ y: 0, scale: 1, lift: 0 })
  })

  it('fold up stands the element up from its foot, lit as it rises', () => {
    const { s, a, m, z } = run('fold-up')
    expect(s.origin).toBeDefined()
    expect(a.sy!).toBeLessThan(0.5)
    expect(a.bright!).toBeLessThan(1)
    expect(m.sy!).toBeGreaterThan(a.sy!)
    expect(z).toMatchObject({ sy: 1, bright: 1 })
  })

  it('blueprint build draws a grid and four construction lines, then fills', () => {
    const { s, a, m, z } = run('blueprint-build')
    expect(a.opacity).toBe(0)
    expect(m.opacity).toBe(0)
    // the fill takes the last 400 ms
    expect(stepFrame(s, s.duration - 400).opacity).toBe(0)
    expect(stepFrame(s, s.duration - 200).opacity!).toBeGreaterThan(0)
    expect(z.opacity).toBe(1)
    expect(s.ov).toHaveLength(5)
    expect(s.ov![0]!.st).toContain('background-size:24px 24px')
    const scales = s.ov!.slice(1).map((o) => String(o.kf[0]!.transform))
    expect(scales).toEqual(['scaleX(0)', 'scaleX(0)', 'scaleY(0)', 'scaleY(0)'])
  })

  it('text blur clears word by word, each from a blur', () => {
    const s = stepOf('text-blur', true)
    expect(s.seg?.by).toBe('word')
    expect(s.seg?.n).toBe(3)
    const early = segmentFrames(s, s.duration * 0.25)
    expect(early).toHaveLength(3)
    // staggered: a later word is blurrier than an earlier one
    expect(early[0]!.blur!).toBeLessThan(early[2]!.blur!)
    expect(early[0]!.opacity!).toBeGreaterThan(early[2]!.opacity!)
    const end = segmentFrames(s, s.duration)
    for (const f of end) expect(f).toMatchObject({ opacity: 1, blur: 0 })
  })
})

describe('loops', () => {
  it('float bobs up and down by its height in one period', () => {
    const s = stepOf('float')
    expect(s.kind).toBe('loop')
    expect(at(s, 0).y).toBe(0)
    // a quarter period one way, three quarters the same distance the other way
    expect(Math.abs(at(s, 0.25).y!)).toBeGreaterThan(3)
    expect(at(s, 0.25).y!).toBeCloseTo(-at(s, 0.75).y!)
    expect(at(s, 1).y).toBe(0)
  })

  it('Ken Burns pushes the picture in its frame and back, the frame still', () => {
    const s = stepOf('ken-burns')
    // the element's own box does not move: only its picture part does
    expect(s.kf).toBeUndefined()
    const part = s.parts?.find((p) => p.part === 'picture')
    expect(part).toBeDefined()
    const [start, mid, end] = part!.kf
    expect(start).toMatchObject({ o: 0, scale: 1, xp: 0, yp: 0 })
    expect(mid!.o).toBe(0.5)
    expect(mid!.scale).toBe(1.08)
    // a pan towards the focus, never past what the scale keeps covered
    expect(Math.hypot(mid!.xp!, mid!.yp!)).toBeCloseTo(3, 1)
    expect(end).toMatchObject({ o: 1, scale: 1, xp: 0, yp: 0 })
  })
})
