// SPDX-License-Identifier: Apache-2.0
// Batch 2 (docs/spec/motion.md, 9.10): charts, orders, particles and ambient, shape morph
// and the page transitions.
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createChart } from '../chart/data'
import { createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ChartType, ElementAnimation, Page } from '../types'
import { EFFECTS } from './effects/index'
import { TRANSITIONS } from './effects/transitions'
import { BATCH2_TRANSITIONS } from './effects/transitions-b2'
import { frameAt, withEnds } from './frame'
import { exportAnimationCss, transitionAnimation, transitionCss } from './keyframes'
import { gridRipple, chained } from './orders'
import { artboardPlayer } from './player'
import { reduceTimeline } from './reduce'
import { samplePage } from './sample'
import { buildTimeline, compileEffect, listedSteps, previewTimeline } from './timeline'

const SIZE = { width: 1920, height: 1080 }
const CTX = { ...SIZE, seed: 'b2' }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1200,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), elements })
const chart = (type: ChartType, a: Partial<ElementAnimation>) => ({
  ...createChart({ type }),
  id: 'c',
  animation: anim({ effect: 'chart-grow', ...a }),
})

describe('charts', () => {
  it("chart-grow raises each category's marks from the baseline, 60 ms apart", () => {
    const c = chart('column', {})
    const t = buildTimeline(page([c]), CTX)
    // the rest (index 4: lines, 3-D faces) and the four categories, in one group
    expect(t.auto.map((s) => [s.paragraph, s.delay])).toEqual([
      [4, 0],
      [0, 0],
      [1, 60],
      [2, 60],
      [3, 60],
    ])
    expect(t.auto[1]!.duration).toBe(1020)
    // listed once in the Animations pane
    expect(listedSteps(page([c])).length).toBe(1)
    const at = (ms: number) => samplePage(page([c]), ms, CTX)
    // before its start the second category waits clipped away; then it rises from the bottom
    expect(at(30).get('c#1')!.inset).toEqual([100, 0, 0, 0])
    expect(at(30).get('c#0')!.inset![0]).toBeGreaterThan(50)
    expect(at(560).get('c#0')!.inset![0]).toBeLessThan(at(560).get('c#1')!.inset![0])
    expect(at(1400).get('c#3')!.inset ?? [0, 0, 0, 0]).toEqual([0, 0, 0, 0])
    // the chart's frame, axes and labels are never hidden
    expect(at(0).get('c')).toBeUndefined()
    // horizontal bars grow from the left
    const b = buildTimeline(page([chart('bar', {})]), CTX)
    expect(b.auto[1]!.kf![0]!.inset).toEqual([0, 100, 0, 0])
  })

  it('chart-grow draws lines from the left and pops each point as the line passes', () => {
    const t = buildTimeline(page([chart('line', {})]), CTX)
    const [rest, ...points] = t.auto
    expect(rest!.kf![0]!.inset).toEqual([0, 100, 0, 0])
    // each point pops when the line, eased `reveal`, reaches it (a third of the way at 6 %
    // of the run, two thirds at 16 %, the end at 54 %), each a 300 ms pop
    expect(points.map((p) => p.delay)).toEqual([0, 73, 117, 461])
    expect(points[0]!.kf![0]).toMatchObject({ opacity: 0, scale: 0 })
    expect(points.every((p) => p.duration === 300)).toBe(true)
    // an area fills up
    const area = buildTimeline(page([chart('area', {})]), CTX)
    expect(area.auto[0]!.kf![0]!.inset).toEqual([100, 0, 0, 0])
  })

  it('chart-grow sweeps a pie clockwise', () => {
    const t = buildTimeline(page([chart('pie', {})]), CTX)
    expect(t.auto.length).toBe(1)
    expect(t.auto[0]!.paragraph).toBe(4)
    const half = samplePage(page([chart('pie', {})]), 600, CTX).get('c#4')!.polygon!
    // the centre, then points round from 12 o'clock
    expect(half.slice(0, 4)).toEqual([50, 50, 50, -25])
    const end = withEnds(t.auto[0]!.kf!).at(-1)!.polygon!
    // a full turn: the last point back at 12 o'clock
    expect(end.slice(-2).map(Math.round)).toEqual([50, -25])
  })

  it('progress-fill fills a bar along its length and a ring clockwise', () => {
    const fill = (w: number, h: number, params = {}) =>
      compileEffect(
        { effect: 'progress-fill', duration: 1200, params },
        // a square is a ring when it is round (review2.test.ts: a square rectangle is a bar)
        {
          ...createShape({ width: w, height: h }),
          id: 'p',
          ...(w === h ? { shapeId: 'circle' } : {}),
        },
        CTX,
      )
    expect(fill(600, 40).kf![0]!.inset).toEqual([0, 100, 0, 0])
    expect(fill(40, 600).kf![0]!.inset).toEqual([100, 0, 0, 0])
    expect(fill(300, 300).kf![0]!.polygon!.slice(0, 2)).toEqual([50, 50])
    expect(fill(300, 300, { shape: 'bar' }).kf![0]!.inset).toEqual([0, 100, 0, 0])
    expect(fill(300, 300).curve).toBeTruthy()
  })

  it('bar-race reorders the bars period by period and ends on the chart as drawn', () => {
    const c = {
      ...createChart({ type: 'bar' }),
      id: 'r',
      animation: anim({ effect: 'bar-race', params: { periods: '9,1,1,1;1,9,1,1', period: 1000 } }),
    }
    c.chart.series = [{ name: 'Now', values: [1, 2, 3, 4] }]
    const t = buildTimeline(page([c]), CTX)
    // the rest and four bars, all the race long (two earlier periods: 2 s)
    expect(t.auto.map((s) => s.duration)).toEqual([2000, 2000, 2000, 2000, 2000])
    const bar0 = t.auto.find((s) => s.paragraph === 0)!.kf!
    // period 1: category 0 leads (the top slot, 3 above its own), 9 × its final length
    expect(bar0[0]).toMatchObject({ o: 0, sx: 9, yp: -750 })
    // the end: as drawn
    expect(bar0.at(-1)).toMatchObject({ o: 1, sx: 1, yp: 0 })
  })
})

describe('orders', () => {
  const grid = Array.from({ length: 6 }, (_, i) => ({
    x: (i % 3) * 300,
    y: Math.floor(i / 3) * 300,
    width: 200,
    height: 200,
  }))

  it('grid-ripple delays items by their grid distance from the start', () => {
    expect(gridRipple(grid)).toEqual([0, 80, 160, 80, 160, 240])
    expect(gridRipple(grid, { rtl: true })).toEqual([160, 80, 0, 240, 160, 80])
    expect(gridRipple(grid, { from: 'end', step: 100 })).toEqual([300, 200, 100, 200, 100, 0])
    expect(gridRipple(grid, { from: 'centre' })).toEqual([80, 0, 80, 80, 0, 80])
    expect(chained([0, 80, 160, 80])).toEqual([
      { index: 0, delay: 0 },
      { index: 1, delay: 80 },
      { index: 3, delay: 0 },
      { index: 2, delay: 80 },
    ])
  })

  it('card-flip turns the element in from edge on', () => {
    const s = compileEffect(
      { effect: 'card-flip', duration: 700 },
      { ...createShape({ width: 300, height: 400 }), id: 'k' },
      CTX,
    )
    expect(s.kf![0]).toMatchObject({ ry: 90, pz: 1600, opacity: 0 })
    expect(withEnds(s.kf!).at(-1)).toMatchObject({ ry: 0 })
    const x = compileEffect(
      { effect: 'card-flip', duration: 700, params: { axis: 'x' } },
      { ...createShape(), id: 'k' },
      CTX,
    )
    expect(x.kf![0]!.rx).toBe(90)
    expect(EFFECTS['card-flip']!.pptx).toEqual({ effect: 'flipIn', lossy: true })
  })

  it("card-flip's depth sets its perspective as a multiple of the card's size", () => {
    for (const [width, height] of [
      [401, 50],
      [50, 401],
    ]) {
      const card = createShape({ width, height })
      const flip = compileEffect(
        { effect: 'card-flip', duration: 700, params: { depth: 2.5 } },
        card,
        CTX,
      )
      expect(flip.kf![0]!.pz).toBe(1003)
      expect(flip.kf!.at(-1)!.pz).toBe(1003)
    }
  })
})

describe('particles and ambient', () => {
  const box = { ...createShape({ x: 400, y: 200, width: 800, height: 500 }), id: 'z' }

  it('confetti bursts seeded pieces that are gone by 2.4 s', () => {
    const p = page([{ ...box, animation: anim({ effect: 'confetti', duration: 2400 }) }])
    const t = buildTimeline(p, CTX)
    const pieces = t.auto[0]!.pieces!
    expect(pieces.length).toBe(60)
    // thrown up from the centre, then falling
    const first = pieces[0]!
    const apex = Math.min(...first.kf.map((f) => f.y ?? 0))
    expect(apex).toBeLessThan(0)
    expect(first.kf.at(-1)).toMatchObject({ o: 1, opacity: 0 })
    expect(samplePage(p, 1000, CTX).get('z')!.pieces!.length).toBe(60)
    expect(samplePage(p, 2500, CTX).get('z')!.pieces).toBeUndefined()
    // the same seed, the same burst; another element, another
    expect(buildTimeline(p, CTX).auto[0]!.pieces).toEqual(pieces)
    const other = page([
      { ...box, id: 'y', animation: anim({ effect: 'confetti', duration: 2400 }) },
    ])
    expect(buildTimeline(other, CTX).auto[0]!.pieces).not.toEqual(pieces)
    // colours are hex only: anything else falls back to the defaults
    const bad = compileEffect(
      { effect: 'confetti', duration: 2400, params: { colors: 'red;background:url(x)' } },
      box,
      CTX,
    )
    expect(bad.pieces!.every((x) => /^#[0-9a-f]{6}$/i.test(x.color!))).toBe(true)
  })

  it('fall-loop sprites fall through the box and wrap around every period', () => {
    for (const kind of ['snow', 'petals', 'leaves', 'bubbles', 'confetti', 'stars']) {
      const s = compileEffect(
        { effect: 'fall-loop', duration: 8000, params: { kind }, trigger: 'loop' },
        box,
        CTX,
      )
      expect(s.pieces!.length, kind).toBe(40)
      for (const piece of s.pieces!) {
        const kf = piece.kf
        // seamless: the period ends where it starts
        const [a, b] = [frameAt(kf, 0), frameAt(kf, 1)]
        for (const k of Object.keys(a) as (keyof typeof a)[])
          expect(b[k] as number, kind).toBeCloseTo(a[k] as number, 6)
        for (const f of kf) {
          expect(f.y ?? 0).toBeGreaterThanOrEqual(-1)
          expect((f.y ?? 0) + piece.y + piece.h).toBeLessThanOrEqual(box.height + 1)
        }
      }
    }
    const rise = compileEffect(
      { effect: 'fall-loop', duration: 8000, params: { kind: 'bubbles' }, trigger: 'loop' },
      box,
      CTX,
    ).pieces![0]!
    expect(rise.look).toBe('bubble')
  })

  it('twinkle and breeze are periodic with a seeded phase', () => {
    for (const effect of ['twinkle', 'breeze']) {
      const a = compileEffect({ effect, duration: 2400, trigger: 'loop' }, box, CTX)
      const b = compileEffect({ effect, duration: 2400, trigger: 'loop' }, { ...box, id: 'w' }, CTX)
      expect(a.kind).toBe('loop')
      const [f0, f1] = [frameAt(a.kf!, 0), frameAt(a.kf!, 1)]
      for (const k of Object.keys(f0) as (keyof typeof f0)[])
        expect(f1[k] as number).toBeCloseTo(f0[k] as number, 6)
      // another element starts elsewhere in its period
      expect(a.kf![0]).not.toEqual(b.kf![0])
    }
    // breeze turns about the top edge: the centre swings the other way
    const kf = compileEffect(
      { effect: 'breeze', duration: 4000, params: { angle: 10 } },
      box,
      CTX,
    ).kf!
    for (const f of kf)
      if (Math.abs(f.rotate!) > 1) expect(Math.sign(f.x!)).toBe(-Math.sign(f.rotate!))
    expect(EFFECTS.breeze!.pptx).toEqual({ effect: 'teeter', lossy: true })
  })

  it('pieces, loops and morphs do not play under reduced motion', () => {
    const p = page([
      { ...box, animation: anim({ effect: 'confetti', duration: 2400 }) },
      { ...box, id: 'm', animation: anim({ effect: 'shape-morph', duration: 900 }) },
      { ...box, id: 'l', animation: anim({ effect: 'twinkle', trigger: 'loop' }) },
      { ...chart('column', {}), id: 'ch' },
    ])
    const reduced = reduceTimeline(buildTimeline(p, CTX), 'reduced')
    expect(reduced.loops).toBeUndefined()
    for (const s of reduced.auto) {
      expect(s.pieces).toBeUndefined()
      expect(s.parts).toBeUndefined()
    }
    // the chart's parts fade in
    expect(reduced.auto.find((s) => s.id === 'ch')!.kf).toEqual([
      { o: 0, opacity: 0 },
      { o: 1, opacity: 1 },
    ])
  })
})

describe('shape morph', () => {
  it('shape-morph moves the outline from its source to its own', () => {
    const el = { ...createShape({ shapeId: 'rect', width: 400, height: 400 }), id: 's' }
    const s = compileEffect(
      { effect: 'shape-morph', duration: 900, params: { from: 'circle' } },
      el,
      CTX,
      { route: 'M0 0L100 0L100 100L0 100Z' },
    )
    const outline = s.parts!.find((p) => p.part === 'outline')!
    const [from, to] = [outline.kf[0]!.pts!, outline.kf.at(-1)!.pts!]
    expect(from.length).toBe(192)
    expect(to.length).toBe(192)
    // the end is the square's own outline: every point on its edge
    for (let i = 0; i < to.length; i += 2)
      expect(Math.min(to[i]!, 100 - to[i]!, to[i + 1]!, 100 - to[i + 1]!)).toBeLessThan(0.01)
    // the start is the circle: every point 50 from the centre
    for (let i = 0; i < from.length; i += 2)
      expect(Math.hypot(from[i]! - 50, from[i + 1]! - 50)).toBeCloseTo(50, 0)
    // path data as `from` works too
    const p = compileEffect(
      { effect: 'shape-morph', duration: 900, params: { from: 'M50 0L100 100L0 100Z' } },
      el,
      CTX,
      { route: 'M0 0L100 0L100 100L0 100Z' },
    )
    expect(p.parts![0]!.kf[0]!.pts!.length).toBe(192)
  })

  it('the player sets the outline path from the morph', () => {
    const el = {
      ...createShape(),
      id: 's',
      animation: anim({ effect: 'shape-morph', duration: 900 }),
    }
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="s"><svg><path data-shape-d d="M0 0Z"/></svg></div>'
    const calls: Keyframe[][] = []
    const path = root.querySelector('path') as unknown as HTMLElement
    path.animate = ((k: Keyframe[]) => {
      calls.push(k)
      return { pause() {}, cancel() {} } as Animation
    }) as never
    ;(root.firstElementChild as HTMLElement).animate = (() =>
      ({ pause() {}, cancel() {} }) as Animation) as never
    const p = artboardPlayer(root, buildTimeline(page([el]), CTX))
    p.reset()
    void p.playAuto()
    expect(String(calls[0]![0]!.d)).toMatch(/^path\("M[\d.]+ [\d.]+L/)
  })
})

describe('page transitions', () => {
  const ids = Object.keys(BATCH2_TRANSITIONS)

  it('each new transition reveals the next page and ends at rest', () => {
    expect(ids.length).toBe(16)
    for (const id of ids) {
      const tr = TRANSITIONS[id]!
      const frames = withEnds(tr.keyframes!({} as never))
      const end = frames.at(-1)!
      // at rest: no move, full size, no clip left, no turn or blur
      expect(end.xp ?? 0, id).toBe(0)
      expect(end.scale ?? 1, id).toBe(1)
      expect(end.rx ?? 0, id).toBe(0)
      expect(end.ry ?? 0, id).toBe(0)
      expect(end.blur ?? 0, id).toBe(0)
      expect(end.opacity ?? 1, id).toBe(1)
      if (end.inset) expect(end.inset, id).toEqual([0, 0, 0, 0])
      if (end.circle) expect(end.circle[0], id).toBeGreaterThanOrEqual(71)
      if (end.polygon) {
        const xs = end.polygon.filter((_, i) => i % 2 === 0)
        const ys = end.polygon.filter((_, i) => i % 2 === 1)
        expect(Math.min(...xs), id).toBeLessThanOrEqual(0)
        expect(Math.max(...xs), id).toBeGreaterThanOrEqual(100)
        expect(Math.min(...ys), id).toBeLessThanOrEqual(0)
        expect(Math.max(...ys), id).toBeGreaterThanOrEqual(100)
      }
      // and the next page is not all there at the start
      const start = frames[0]!
      const hidden =
        (start.opacity ?? 1) < 1 ||
        (start.xp ?? 0) !== 0 ||
        (start.rx ?? 0) !== 0 ||
        (start.ry ?? 0) !== 0 ||
        (start.inset ?? [0, 0, 0, 0]).some((n) => n > 0) ||
        (start.circle ?? [75])[0]! < 71 ||
        !!start.polygon
      expect(hidden, id).toBe(true)
      expect(tr.reduced).toBe('fade')
      expect(transitionAnimation(id as never, 800, 'reduced')).toMatch(/^artboard-tr-fade 200ms/)
      expect(transitionAnimation(id as never, 800)).toMatch(new RegExp(`^artboard-tr-${id} 800ms`))
    }
  })

  it('3-D transitions turn in perspective about their edge; exports carry them when used', () => {
    const css = transitionCss(['cube', 'whip-pan', 'pixel-dissolve'])
    expect(css).toMatch(
      /@keyframes artboard-tr-cube\{0%\{[^}]*transform:perspective\(1600px\) rotateX\(0deg\) rotateY\(90deg\)[^}]*transform-origin:0% 50%/,
    )
    expect(css).toMatch(/artboard-tr-whip-pan\{0%\{[^}]*filter:blur\(24px\)/)
    // pixel dissolve: eight seeded steps of blocks
    expect(css.match(/artboard-tr-pixel-dissolve\{(.*?)\}\n?$/m)![1]!.match(/%\{/g)!.length).toBe(9)
    expect(exportAnimationCss()).not.toContain('artboard-tr-cube')
    expect(exportAnimationCss([transitionAnimation('cube', 1000)])).toContain('artboard-tr-cube')
  })

  it('a preview of chart grow plays on the chart parts', () => {
    const c = chart('column', {})
    const t = previewTimeline(page([c]), ['c'], { effect: 'chart-grow', duration: 1200 }, CTX)
    expect(t.auto.map((s) => s.paragraph)).toEqual([4, 0, 1, 2, 3])
  })
})

it('texts keep their own effects (a batch-2 id is not a text effect)', () => {
  const el = {
    ...createText({ text: 'Hi' }),
    id: 't',
    animation: anim({ effect: 'card-flip', duration: 700 }),
  }
  expect(buildTimeline(page([el]), CTX).auto[0]!.paragraph).toBeUndefined()
})
