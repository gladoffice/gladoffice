// SPDX-License-Identifier: Apache-2.0
// Fixes from the second motion review pass (2026-10-22, the open items of the review in TODO.md):
// each test pins one bug that was found.
import { describe, expect, it } from 'vitest'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { buildTimeline, compileEffect } from './timeline'
import { easing, stepped } from './easing'
import { samplePage } from './sample'
import { frameAt } from './frame'
import { pathPoints } from './effects/path'
import {
  ANIMATION_CSS,
  arrivalCss,
  exportAnimationCss,
  transitionAnimation,
  transitionCss,
} from './keyframes'
import { transitionFrame } from './transition-frame'
import { EFFECTS } from './effects/index'
import { PRESETS } from './shader-presets'

const SIZE = { width: 1920, height: 1080, seed: 'review' }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 500,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[], over: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements,
  ...over,
})
const at = (p: Page, t: number, id: string) => samplePage(p, t, SIZE).get(id)
void anim
void createShape
void createText
void buildTimeline

describe('parallax-push', () => {
  it('zooms a far picture at most 1.2× and still lets it lag behind the page', () => {
    const ground = createImage({ x: 0, y: 0, width: 1920, height: 1080 })
    const half = { ...createImage({ x: 100, y: 100, width: 900, height: 700 }), depth: -0.5 }
    const p = page([ground, half], { transition: { effect: 'parallax-push', duration: 1000 } })
    for (const el of [ground, half]) {
      let most = 1
      for (let t = 0; t <= 1000; t += 50) most = Math.max(most, at(p, t, el.id)!.scale ?? 1)
      expect(most, el.id).toBeLessThanOrEqual(1.2 + 1e-9)
      // the depth: it starts behind the page, by up to a tenth of its width at depth −1
      const x = at(p, 0, el.id)!.x!
      expect(x).toBeLessThan(0)
      expect(x).toBeGreaterThanOrEqual(-0.1 * el.width - 1e-6)
    }
    // the far picture lags more than the nearer one, for its width
    expect(at(p, 0, ground.id)!.x! / ground.width).toBeCloseTo(-0.1, 6)
    expect(at(p, 0, half.id)!.x! / half.width).toBeCloseTo(-0.05, 6)
  })
})

describe('danmaku', () => {
  /** px/s of a comment's flight, measured on the page while it is shown */
  const flown = (speed: number, stop = 0) => {
    const el = createText({ text: 'lol\n666\nfirst!', x: 100, y: 120, width: 900, height: 300 })
    const p = page([
      {
        ...el,
        animation: anim({
          effect: 'danmaku',
          duration: 8000,
          trigger: 'loop',
          params: { speed, stop },
        }),
      },
    ])
    const loops = buildTimeline(p, SIZE).loops!
    const rates: number[] = []
    for (const s of loops)
      for (let o = 0; o < 0.98; o += 0.01) {
        const a = frameAt(s.kf!, o)
        const b = frameAt(s.kf!, o + 0.01)
        if (a.opacity === 1 && b.opacity === 1 && b.x! < a.x!)
          rates.push(((a.x! - b.x!) / (0.01 * s.duration)) * 1000)
      }
    return { loops, rates }
  }

  it('flies at its speed: the period is long enough for a whole crossing', () => {
    const slow = flown(150)
    const fast = flown(400)
    // seeded within ±40 px/s of the speed
    for (const r of slow.rates) expect(r).toBeGreaterThan(105)
    for (const r of slow.rates) expect(r).toBeLessThan(195)
    for (const r of fast.rates) expect(r).toBeGreaterThan(355)
    for (const r of fast.rates) expect(r).toBeLessThan(445)
    // every paragraph has the same period
    expect(new Set(slow.loops.map((s) => s.duration)).size).toBe(1)
  })

  it('a stop still ends the loop within it', () => {
    const { loops } = flown(150, 5000)
    for (const s of loops) expect(s.duration * (s.reps ?? Infinity)).toBeLessThanOrEqual(8000)
  })
})

describe('scroll parallax with an entrance', () => {
  it('adds to the entrance instead of being replaced by it (or replacing it)', () => {
    const pic = {
      ...createImage({ x: 0, y: 300, width: 1920, height: 700 }),
      depth: -1,
      animation: anim({ effect: 'rise', duration: 600 }),
      animations: [anim({ effect: 'scroll-parallax', trigger: 'scroll', duration: 1000 })],
    }
    const p = page([pic])
    const t = buildTimeline(p, SIZE)
    expect(t.scroll!.map((s) => s.add)).toEqual([true])
    const opts = { ...SIZE, scroll: () => 0 }
    // a far picture pans inside its frame (2.4, Inside the frame): the parallax moves the
    // picture part, the entrance the box, and neither replaces the other
    const pan = (o: typeof opts | typeof SIZE, ms: number) =>
      samplePage(p, ms, o).get(`${pic.id}@picture`)?.yp ?? 0
    expect(pan(opts, 5000)).not.toBeCloseTo(0, 3)
    expect(pan(opts, 200)).toBeCloseTo(pan(opts, 5000), 6)
    const rising = samplePage(p, 200, { ...SIZE }).get(pic.id)!.y!
    expect(rising).not.toBeCloseTo(0, 3)
    expect(samplePage(p, 200, opts).get(pic.id)!.y).toBeCloseTo(rising, 6)
  })
})

/** a CSS easing as a function: a cubic-bezier, `linear`, or `linear(...)` stops */
function cssCurve(e: string): (t: number) => number {
  if (e === 'linear') return (t) => t
  const m = /^linear\((.*)\)$/.exec(e)
  if (!m) {
    const b = /^cubic-bezier\((.*)\)$/.exec(e)!
    const [x1, y1, x2, y2] = b[1]!.split(',').map(Number)
    return easing(`cubic-bezier(${x1},${y1},${x2},${y2})`)
  }
  const stops: [number, number][] = []
  const parts = m[1]!.split(',').map((x) => x.trim().split(/\s+/))
  parts.forEach((p, i) => {
    const at =
      p[1] === undefined ? (i === 0 ? 0 : i === parts.length - 1 ? 1 : NaN) : parseFloat(p[1]) / 100
    stops.push([at, Number(p[0])])
  })
  // stops without a position are spread evenly between their neighbours
  for (let i = 1; i < stops.length; i++)
    if (Number.isNaN(stops[i]![0])) {
      let j = i
      while (Number.isNaN(stops[j]![0])) j++
      const a = stops[i - 1]![0]
      const b = stops[j]![0]
      for (let k = i; k < j; k++) stops[k]![0] = a + ((b - a) * (k - i + 1)) / (j - i + 1)
    }
  return (t) => {
    // the last stop at or before t, and the next
    let k = 0
    for (let i = 0; i < stops.length; i++) if (stops[i]![0] <= t) k = i
    const [a, va] = stops[k]!
    const next = stops[k + 1]
    if (!next) return va
    const [b, vb] = next
    return b > a ? va + ((vb - va) * (t - a)) / (b - a) : vb
  }
}

describe("an overlay's timing under on-twos or a spring", () => {
  const el = createShape({ x: 0, y: 0, width: 800, height: 400 })
  const text = createText({ text: 'Grand', x: 0, y: 0, width: 800, height: 120 })
  const near = (f: (t: number) => number, g: (t: number) => number) => {
    for (let t = 0.013; t < 1; t += 0.05) expect(f(t), String(t)).toBeCloseTo(g(t), 1)
  }

  it('the torn edge and colour-in overlays step on twos with the element', () => {
    for (const [effect, own, params] of [
      ['torn-reveal', 'reveal', {}],
      ['colour-in', 'settle', { flood: 'left' }],
    ] as const) {
      const out = compileEffect({ effect, duration: 1000, easing: 'on-twos', params }, el, SIZE)
      const e = String(out.ov![0]!.kf[0]!.easing)
      expect(e, effect).not.toBe('linear')
      near(cssCurve(e), (t) => easing(own)(stepped(t, 1000, 12)))
    }
  })

  it('track-in and glass-focus follow a spring', () => {
    for (const effect of ['track-in', 'glass-focus'] as const) {
      const out = compileEffect(
        { effect, duration: 1500, easing: 'spring-bouncy' },
        effect === 'track-in' ? text : el,
        SIZE,
      )
      const e = out.sty!.e!
      expect(e, effect).not.toBe('linear')
      near(cssCurve(e), easing('spring-bouncy'))
    }
  })

  it('a plain curve stays a cubic-bezier', () => {
    const out = compileEffect({ effect: 'track-in', duration: 900 }, text, SIZE)
    expect(out.sty!.e).toMatch(/^cubic-bezier/)
  })
})

describe('progress-fill', () => {
  const fill = (w: number, h: number, more: object = {}, params: object = {}) =>
    compileEffect(
      { effect: 'progress-fill', duration: 1200, params: params as never },
      { ...createShape({ width: w, height: h }), id: 'p', ...more },
      SIZE,
    ).kf![0]!
  it('a squarish bar fills as a bar, along its length; a round shape sweeps', () => {
    // about as wide as tall: a rectangle is a bar, never a ring
    expect(fill(64, 60).inset).toEqual([0, 100, 0, 0])
    expect(fill(60, 64).inset).toEqual([100, 0, 0, 0])
    expect(fill(300, 300, { shapeId: 'circle' }).polygon).toBeDefined()
    expect(fill(300, 300, { shapeId: 'ring' }).polygon).toBeDefined()
  })
  it('`from` names the side it fills from', () => {
    expect(fill(60, 64, {}, { from: 'left' }).inset).toEqual([0, 100, 0, 0])
    expect(fill(600, 40, {}, { from: 'right' }).inset).toEqual([0, 0, 0, 100])
    expect(fill(40, 600, {}, { from: 'top' }).inset).toEqual([0, 0, 100, 0])
    expect(fill(40, 600, {}, { from: 'bottom' }).inset).toEqual([100, 0, 0, 0])
  })
})

describe('a route of several pieces', () => {
  // two pieces in the 0–100 box of a 1000 px wide shape: 500 px, a 100 px jump, 400 px
  const route = () => ({
    ...createShape({ x: 0, y: 0, width: 1000, height: 100 }),
    id: 'r',
    stroke: '#000',
    strokeWidth: 4,
    path: 'M0 50L50 50M60 50L100 50',
  })
  const parts = (effect: 'draw-on' | 'route-draw') => {
    const el = { ...route(), animation: anim({ effect, duration: 1000, easing: 'linear' }) }
    return { p: page([el]), step: buildTimeline(page([el]), SIZE).auto[0]! }
  }

  it('draws the pieces one after another along their total length', () => {
    for (const effect of ['draw-on', 'route-draw'] as const) {
      const { p, step } = parts(effect)
      const names = step.parts!.map((x) => x.part)
      expect(names, effect).toContain('piece-0')
      expect(names, effect).toContain('piece-1')
      expect(step.parts!.find((x) => x.part === 'piece-1')!.len).toBe(400)
      // when the first piece is half drawn, the second has not started
      const end = effect === 'draw-on' ? 800 : 1000
      const t = (250 / 900) * end
      const f = samplePage(p, t, SIZE)
      expect(f.get('r@piece-0')!.draw, effect).toBeCloseTo(0.5, 1)
      expect(f.get('r@piece-1')!.draw, effect).toBe(0)
      const late = samplePage(p, (700 / 900) * end, SIZE)
      expect(late.get('r@piece-0')!.draw, effect).toBe(1)
      expect(late.get('r@piece-1')!.draw, effect).toBeCloseTo(0.5, 1)
    }
  })

  it('a path is measured without the jumps between its pieces', () => {
    const pts = pathPoints('M0 0L50 0M60 0L100 0', 9)
    // 90 units drawn: ten points 10 apart, the jump not counted
    expect(pts[5]!.x).toBeCloseTo(50, 6)
    expect(pts[6]!.x).toBeCloseTo(70, 6)
  })
})

describe("an export's transition CSS", () => {
  it('carries the transitions its pages play, and the fade reduced motion plays', () => {
    const none = exportAnimationCss([])
    expect(none).toContain('@keyframes artboard-tr-fade{')
    expect(none).not.toContain('@keyframes artboard-tr-push{')
    expect(none).not.toContain('@keyframes artboard-tr-split{')
    const pushed = exportAnimationCss(['artboard-tr-push 600ms ease both'])
    expect(pushed).toContain('@keyframes artboard-tr-push{')
    expect(pushed).not.toContain('@keyframes artboard-tr-wipe{')
  })

  it("an app screen's arrivals bring their own keyframes", () => {
    expect(arrivalCss(['push'])).toContain('@keyframes artboard-tr-push{')
  })
})

describe('line-boil', () => {
  it('switches frames at its fps: one period is its frames at that rate', () => {
    const line = createShape({ x: 0, y: 0, width: 400, height: 4 })
    const period = (params: object) =>
      compileEffect(
        { effect: 'line-boil', duration: 300, trigger: 'loop', params: params as never },
        line,
        SIZE,
      ).duration
    expect(period({ fps: 5, frames: 3 })).toBe(600)
    expect(period({ fps: 12, frames: 4 })).toBe(333)
    expect(period({})).toBe(300)
  })
})

describe('stuck-progress', () => {
  it('holds at 99 % for its hold, within a frame', () => {
    const bar = { ...createShape({ x: 0, y: 0, width: 600, height: 20 }), id: 'bar' }
    const p = page([{ ...bar, animation: anim({ effect: 'stuck-progress', duration: 3200 }) }])
    const level = (t: number) => 100 - at(p, t, 'bar')!.inset![1]!
    let at99 = -1
    let at100 = -1
    for (let t = 0; t <= 3200; t += 5) {
      if (at99 < 0 && level(t) >= 99) at99 = t
      if (at100 < 0 && level(t) >= 100) at100 = t
    }
    expect(Math.abs(at100 - at99 - 1600)).toBeLessThanOrEqual(125)
  })
})

describe('effect defaults', () => {
  it("every effect's own time fits a template's 0–20 s (the validator's range, 1.3)", () => {
    for (const e of Object.values(EFFECTS)) expect(e.duration, e.id).toBeLessThanOrEqual(20000)
  })
})

describe('before an entrance starts', () => {
  it('every entrance shows nothing while it waits, never a clipped or moved first frame', () => {
    const lead = { ...createText({ text: 'Lead', x: 0, y: 0, width: 300, height: 60 }), id: 'lead' }
    for (const e of Object.values(EFFECTS).filter((x) => x.kind === 'entrance')) {
      const el =
        e.id === 'count-up' || e.id.includes('text') || e.id === 'typewriter'
          ? createText({ text: 'Grand opening 2026', x: 100, y: 200, width: 1600, height: 120 })
          : createShape({ x: 100, y: 200, width: 1600, height: 300 })
      const p = page([
        { ...lead, animation: anim({ duration: 400 }) },
        { ...el, id: 'x', animation: anim({ effect: e.id as never, delay: 1000, order: 1 }) },
      ])
      const st = at(p, 500, 'x')
      expect(st?.visible === false || st?.opacity === 0, e.id).toBe(true)
    }
  })
})

describe('crash-zoom', () => {
  it('never shows anything beside its picture, wherever its focus', () => {
    const pic = { ...createImage({ x: 200, y: 100, width: 800, height: 500 }), id: 'pic' }
    for (const params of [
      { fx: 0.1, fy: 0.9 },
      { fx: 1, fy: 0 },
      { fx: -0.5, fy: 1.5 },
      { fx: 0.8, fy: 0.2, to: 0.6 },
      { fx: 0.3, fy: 0.3, to: 4 },
    ]) {
      const p = page([
        {
          ...pic,
          animation: anim({
            effect: 'crash-zoom',
            duration: 1600,
            params: params as Record<string, number>,
          }),
        },
      ])
      for (let t = 0; t <= 1600; t += 25) {
        const f = at(p, t, 'pic')!
        const s = f.scale ?? 1
        const [top, right, bottom, left] = (f.inset ?? [0, 0, 0, 0]).map((n) => n / 100)
        // the visible part of the box, scaled about its centre and moved, on the page
        const sx = (u: number) => 400 + s * (u * 800 - 400) + (f.x ?? 0)
        const sy = (v: number) => 250 + s * (v * 500 - 250) + (f.y ?? 0)
        const tag = JSON.stringify(params) + ' ' + t
        // the window is a part of the picture's own box
        for (const n of [top, right, bottom, left]) expect(n, tag).toBeGreaterThanOrEqual(0)
        expect(sx(left!), tag).toBeGreaterThanOrEqual(-0.5)
        expect(sx(1 - right!), tag).toBeLessThanOrEqual(800.5)
        expect(sy(top!), tag).toBeGreaterThanOrEqual(-0.5)
        expect(sy(1 - bottom!), tag).toBeLessThanOrEqual(500.5)
      }
    }
  })
})

describe('the caustics shader', () => {
  it('blends its light in, under half strength at the default intensity, never adds it', () => {
    const body = PRESETS.caustics.body
    expect(body).not.toMatch(/\+ uC1 \*/)
    const m = /mix\([^;]*uC1,\s*clamp\(k, 0\.0, 1\.0\) \* \(([\d.]+) \+ ([\d.]+) \* uInt\)\)/.exec(
      body,
    )
    expect(m).not.toBeNull()
    const at = (i: number) => Number(m![1]) + Number(m![2]) * i
    expect(at(0.6)).toBeLessThanOrEqual(0.5)
    expect(at(1)).toBeLessThanOrEqual(0.8)
  })
})

describe("a page transition's params", () => {
  it('a wipe, push, cover or uncover comes from its from side; a fade can go through black', () => {
    expect(transitionAnimation('wipe', 600, 'full', '', { from: 'top' })).toMatch(
      /^artboard-tr-wipe-from-top /,
    )
    expect(transitionAnimation('push', 600, 'full', '', { from: 'bottom' })).toMatch(
      /^artboard-tr-push-from-bottom /,
    )
    expect(transitionAnimation('fade', 600, 'full', '', { through: 'black' })).toMatch(
      /^artboard-tr-fade-black /,
    )
    // the defaults keep their own names
    expect(transitionAnimation('wipe', 600, 'full', '', { from: 'left' })).toMatch(
      /^artboard-tr-wipe /,
    )
    expect(transitionCss(['wipe-from-top'])).toContain('inset(0% 0% 100% 0%)')
    expect(transitionCss(['fade-black'])).toMatch(/50%\{opacity:0/)
    // the video export's frames read them too
    expect(transitionFrame('wipe', 600, 0, { from: 'top' }).inset).toEqual([0, 0, 100, 0])
    expect(transitionFrame('push', 600, 0, { from: 'left' }).xp).toBe(-100)
    expect(transitionFrame('fade', 600, 250, { through: 'black' }).opacity).toBe(0)
  })
})

describe("an entrance's hidden state", () => {
  it('the hidden state changes visibility, not opacity', () => {
    // an opacity of 0 → 1 makes Chromium lay the element out again as it stops being a
    // stacking context: one layout per entrance start (docs/spec/motion.md, 1.7)
    const rule = /\.artboard-anim-hidden\{([^}]*)\}/.exec(ANIMATION_CSS)![1]!
    expect(rule).toContain('visibility:hidden!important')
    expect(rule).not.toContain('opacity')
    expect(ANIMATION_CSS).toMatch(
      /@media print\{\.artboard-anim-hidden\{visibility:visible!important\}\}/,
    )
  })
})
