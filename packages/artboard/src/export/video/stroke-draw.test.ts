// SPDX-License-Identifier: Apache-2.0
// Strokes drawn on natively in the video export (docs/spec/editors/design-animation.md,
// Video and animated GIF export › Strokes drawn on natively): a plain shape's Draw on or
// Route draw is stroked by the compositor instead of captured as the player shows it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../../types'
import { createDocument, createLine, createPage, createShape } from '../../utils/factory'
import { sampleTimeline } from '../../animation/sample'
import { planVideo } from './plan'
import { sampleAt, type VectorShape } from './scene'
import { splitLayers } from './split'
import { paintVector } from './stroke-draw'
import type { Ctx2D } from './draw'

const fx = (effect: string, over: Partial<ElementAnimation> = {}): ElementAnimation =>
  ({ effect, duration: 1000, delay: 0, trigger: 'auto', order: 0, ...over }) as ElementAnimation

/** a wavy open line, a closed filled outline, and an outline of two pieces */
const WAVE = 'M0 50 Q12.5 0 25 50 Q37.5 100 50 50 Q62.5 0 75 50 Q87.5 100 100 50'
const stroke = (over: Partial<CanvasElement> = {}): CanvasElement =>
  createShape({
    fill: 'transparent',
    stroke: '#2d6cb0',
    strokeWidth: 4,
    strokeCap: 'round',
    strokeJoin: 'round',
    path: WAVE,
    width: 400,
    height: 40,
    animation: fx('draw-on'),
    ...over,
  } as never)

function planned(elements: CanvasElement[], strokes = true) {
  const page: Page = { ...createPage(), elements, advanceAfter: 3000 }
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'video',
    pages: [page],
  }
  const plan = planVideo(doc, { pages: [0], perPage: 3000 })
  const p = plan.pages[0]!
  const { meta } = splitLayers(page, 1920, 1080, p.timeline, p.clicks, true, true, strokes)
  const at = (local: number) => sampleAt(plan, 0, { meta }, local)
  const states = (local: number) => sampleTimeline(p.timeline, local, { clicks: p.clicks })
  const layerOf = (id: string) => meta.layers.findIndex((l) => l.chain.at(-1) === id)
  return { meta, at, states, layerOf, timeline: p.timeline }
}

describe('strokes drawn on natively', () => {
  it("a plain shape's drawing stroke is drawn by the compositor, not captured", () => {
    const shapes = [
      stroke({ id: 'wave' }),
      stroke({
        id: 'blob',
        path: 'M10 10 L90 10 L90 90 L10 90 Z',
        fill: '#f4c430',
        width: 200,
        height: 200,
        animation: fx('draw-on', { delay: 200 }),
      }),
      stroke({
        id: 'pair',
        path: 'M0 20 L100 20 M0 80 L100 80',
        width: 300,
        height: 100,
        flipH: true,
        rotation: 12,
      } as never),
      stroke({ id: 'route', animation: fx('route-draw') }),
    ]
    const { meta, layerOf } = planned(shapes)
    // counted: none of them is captured as the player shows it
    expect(meta.layers.filter((l) => l.sampled?.length)).toHaveLength(0)
    for (const id of ['wave', 'blob', 'pair', 'route']) {
      const v = meta.layers[layerOf(id)]!.vector!
      expect(v, id).toBeDefined()
      expect(v.id).toBe(id)
      expect(v.stroke).toBe('#2d6cb0')
      expect(v.width).toBe(4)
      expect([v.cap, v.join]).toEqual(['round', 'round'])
      for (const s of v.strokes) expect(s.len).toBeGreaterThan(0)
    }
    const wave = meta.layers[layerOf('wave')]!.vector!
    expect(wave.strokes.map((s) => s.part)).toEqual(['stroke'])
    expect(wave.fill).toBeUndefined()
    const blob = meta.layers[layerOf('blob')]!.vector!
    expect(blob.fill).toBe('#f4c430')
    // the outline's length in px: 4 sides of 160
    expect(blob.strokes[0]!.len).toBe(640)
    const pair = meta.layers[layerOf('pair')]!.vector!
    expect(pair.strokes.map((s) => [s.part, s.len])).toEqual([
      ['piece-0', 300],
      ['piece-1', 300],
    ])
    expect(pair.flipH).toBe(true)
    // the same page with the native path off: every one of them is captured, and the
    // route's follower while its step plays
    const off = planned(shapes, false)
    expect(off.meta.layers.filter((l) => l.sampled?.length)).toHaveLength(5)
    expect(off.meta.layers.some((l) => l.vector)).toBe(false)
  })

  it('a stroke the compositor cannot draw stays captured as the player shows it', () => {
    const cases: CanvasElement[] = [
      stroke({ id: 'bevel', fill: '#f4c430', bevel: { width: 4, height: 4, preset: 'circle' } }),
      stroke({ id: 'compound', strokeCompound: 'double' } as never),
      stroke({
        id: 'gradient',
        strokeGradient: { type: 'linear', angle: 0, stops: [] },
      } as never),
      stroke({ id: 'shadow', shadow: { x: 2, y: 2, blur: 4, color: '#000' } } as never),
      stroke({ id: 'soft', softEdge: 4 } as never),
      stroke({
        id: 'picture',
        fillImage: { src: 'data:image/png;base64,', mode: 'stretch' },
      } as never),
      stroke({
        id: 'shaded',
        fill: { type: 'linear', angle: 0, stops: [] },
      } as never),
      createLine({ id: 'arrow', endCap: 'arrow', animation: fx('draw-on') }),
      createLine({ id: 'dashed', strokeStyle: 'dashed', animation: fx('draw-on') }),
      createLine({ id: 'elbow', connector: { kind: 'elbow' }, animation: fx('draw-on') }),
    ]
    const { meta, layerOf } = planned(cases)
    for (const el of cases) {
      const layer = meta.layers[layerOf(el.id)]!
      expect(layer.vector, el.id).toBeUndefined()
      expect(layer.sampled?.length ?? 0, el.id).toBeGreaterThan(0)
    }
  })

  it("a drawing stroke's draw op carries each part's draw and the fill", () => {
    const { at, states, layerOf } = planned([
      stroke({ id: 'blob', path: 'M10 10 L90 10 L90 90 L10 90 Z', fill: '#f4c430' }),
      stroke({
        id: 'pair',
        path: 'M0 20 L100 20 M0 80 L100 80',
        width: 300,
        height: 100,
      }),
    ])
    const blob = layerOf('blob')
    const pair = layerOf('pair')
    for (const t of [100, 400, 700, 900]) {
      const st = states(t)
      const b = at(t).ops.find((o) => o.layer === blob)!
      expect(b.sample).toBeUndefined()
      expect(b.vector!.draw).toEqual([st.get('blob@stroke')!.draw])
      expect(b.vector!.fill).toBe(st.get('blob@fill')!.fill)
      const p = at(t).ops.find((o) => o.layer === pair)!
      expect(p.vector!.draw).toEqual([st.get('pair@piece-0')!.draw, st.get('pair@piece-1')!.draw])
    }
    // the first piece draws before the second
    const mid = at(300).ops.find((o) => o.layer === pair)!.vector!.draw
    expect(mid[0]).toBeGreaterThan(mid[1]!)
    // once the step is over, the captured picture
    expect(at(1500).ops.find((o) => o.layer === blob)!.vector).toBeUndefined()
  })
})

/** a canvas 2D context that records what it is asked to do, with the state at each call */
function recorder() {
  const calls: { name: string; args: unknown[]; state: Record<string, unknown> }[] = []
  const state: Record<string, unknown> = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineDashOffset: 0,
    canvas: { width: 300, height: 150 },
  }
  const stack: Record<string, unknown>[] = []
  let dash: number[] = []
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key as string]
      if (key === 'save') return () => stack.push({ ...state, dash })
      if (key === 'restore')
        return () => {
          const s = stack.pop()!
          dash = s.dash as number[]
          Object.assign(state, s)
        }
      if (key === 'setLineDash') return (d: number[]) => (dash = d)
      return (...args: unknown[]) =>
        calls.push({ name: String(key), args, state: { ...state, dash } })
    },
    set(target, key, v) {
      target[key as string] = v
      return true
    },
  }) as unknown as Ctx2D
  return { ctx, calls }
}

describe('painting a drawing stroke', () => {
  const real = globalThis.Path2D
  beforeEach(() => {
    globalThis.Path2D = class {
      constructor(readonly d?: string) {}
    } as unknown as typeof Path2D
  })
  afterEach(() => {
    globalThis.Path2D = real
  })

  const shape: VectorShape = {
    id: 'blob',
    w: 200,
    h: 100,
    d: 'M0 0L200 0L200 100Z',
    fill: '#f4c430',
    strokes: [{ part: 'stroke', d: 'M0 0L200 0L200 100Z', len: 524 }],
    stroke: '#2d6cb0',
    width: 4,
    cap: 'round',
    join: 'miter',
    alpha: 1,
  }

  it("a drawing stroke is painted with the player's dash at its length, its fill at the fill's opacity", () => {
    const { ctx, calls } = recorder()
    paintVector(ctx, shape, { draw: [0.25], fill: 0.5 })
    const fill = calls.find((c) => c.name === 'fill')!
    expect(fill.state.fillStyle).toBe('#f4c430')
    expect(fill.state.globalAlpha).toBe(0.5)
    expect((fill.args[0] as { d: string }).d).toBe(shape.d)
    const line = calls.find((c) => c.name === 'stroke')!
    expect(line.state.strokeStyle).toBe('#2d6cb0')
    expect(line.state.lineWidth).toBe(4)
    expect(line.state.lineCap).toBe('round')
    expect(line.state.lineJoin).toBe('miter')
    expect(line.state.miterLimit).toBe(4)
    expect(line.state.globalAlpha).toBe(1)
    // player.ts: dasharray `len 2len`, offset `1.01 len (1 − draw)`
    expect(line.state.dash).toEqual([524, 1048])
    expect(line.state.lineDashOffset).toBeCloseTo(524 * 1.01 * 0.75, 6)
    // the fill comes first, the stroke over it
    expect(calls.indexOf(fill)).toBeLessThan(calls.indexOf(line))
  })

  it('an undrawn stroke draws nothing, a part not playing draws in full', () => {
    const { ctx, calls } = recorder()
    paintVector(ctx, shape, { draw: [0], fill: 0 })
    expect(calls.filter((c) => c.name === 'stroke' || c.name === 'fill')).toHaveLength(0)
    const full = recorder()
    paintVector(full.ctx, shape, { draw: [null] })
    const line = full.calls.find((c) => c.name === 'stroke')!
    expect(line.state.dash).toEqual([])
    expect(full.calls.find((c) => c.name === 'fill')!.state.globalAlpha).toBe(1)
  })

  it("a flipped shape is mirrored in its box and the element's opacity covers the whole", () => {
    const { ctx, calls } = recorder()
    paintVector(ctx, { ...shape, flipH: true, alpha: 0.6 }, { draw: [1], fill: 1 })
    expect(calls.find((c) => c.name === 'transform')!.args).toEqual([-1, 0, 0, 1, 200, 0])
    // drawn whole, then the opacity over it as one (CSS opacity on the element)
    const last = calls.at(-1)!
    expect(last.name).toBe('fillRect')
    expect(last.state.globalCompositeOperation).toBe('destination-in')
    expect(last.state.fillStyle).toBe('rgba(0,0,0,0.6)')
  })
})

describe('lines, arcs, ranges and fades drawn natively (video gaps, 2026-11-18)', () => {
  it('a plain line, a straight connector and an arc are stroked by the compositor', () => {
    const { meta, layerOf } = planned([
      createLine({ id: 'rule', width: 300, height: 24, animation: fx('draw-on') }),
      createLine({
        id: 'ray',
        x: 100,
        y: 100,
        width: 400,
        height: 300,
        connector: { kind: 'straight', flipV: true },
        animation: fx('draw-on'),
      }),
      createShape({
        id: 'bow',
        shapeId: 'prst:arc',
        adjust: { adj1: 10800000, adj2: 0 },
        width: 400,
        height: 400,
        strokeWidth: 20,
        animation: fx('draw-on', { params: { from: 0.2, to: 0.8 } }),
      }),
    ])
    expect(meta.layers.filter((l) => l.sampled?.length)).toHaveLength(0)
    const rule = meta.layers[layerOf('rule')]!.vector!
    expect(rule.strokes).toEqual([{ part: 'stroke', d: 'M0 12L300 12', len: 300 }])
    expect([rule.cap, rule.fill]).toEqual(['butt', undefined])
    const ray = meta.layers[layerOf('ray')]!.vector!
    expect(ray.strokes[0]!.d).toBe('M0 300L400 0')
    expect(ray.strokes[0]!.len).toBeCloseTo(500, 3)
    // the arc's own line is stroked: half a circle of radius 200
    const bow = meta.layers[layerOf('bow')]!.vector!
    expect(bow.strokes[0]!.len).toBeCloseTo(Math.PI * 200, -1)
  })

  it('the compositor strokes a ranged draw as the player does', () => {
    const { at, states, layerOf } = planned([
      createLine({
        id: 'rule',
        width: 300,
        height: 24,
        animation: fx('draw-on', { params: { fill: 0, from: 0.2, to: 0.8 } }),
      }),
    ])
    const rule = layerOf('rule')
    const op = at(500).ops.find((o) => o.layer === rule)!
    const st = states(500).get('rule@stroke')!
    expect(op.vector!.from).toEqual([st.drawFrom])
    expect(op.vector!.draw).toEqual([st.draw])
    // it holds its stretch once drawn
    expect(at(2500).ops.find((o) => o.layer === rule)!.vector!.draw[0]).toBeCloseTo(0.8, 3)
  })
})

describe('painting a ranged and a fading stroke', () => {
  const real = globalThis.Path2D
  beforeEach(() => {
    globalThis.Path2D = class {
      constructor(readonly d?: string) {}
    } as unknown as typeof Path2D
  })
  afterEach(() => {
    globalThis.Path2D = real
  })
  const line: VectorShape = {
    id: 'l',
    w: 400,
    h: 20,
    d: 'M0 10L400 10',
    strokes: [{ part: 'stroke', d: 'M0 10L400 10', len: 400 }],
    stroke: '#000',
    width: 8,
    cap: 'round',
    join: 'round',
    alpha: 1,
  }

  it("a range is the player's dash: (draw − from)·len from from·len", () => {
    const { ctx, calls } = recorder()
    paintVector(ctx, line, { draw: [0.8], from: [0.2] })
    const s = calls.find((c) => c.name === 'stroke')!
    const [dash, gap] = s.state.dash as number[]
    expect(dash).toBeCloseTo(240, 6)
    expect(gap).toBeCloseTo(960, 6)
    expect(s.state.lineDashOffset).toBeCloseTo(-80, 6)
    // a range of no length draws nothing (no round cap's dot)
    const none = recorder()
    paintVector(none.ctx, line, { draw: [0.5], from: [0.5] })
    expect(none.calls.filter((c) => c.name === 'stroke')).toHaveLength(0)
  })

  it('the compositor fades a stroke as the canvas does', () => {
    const { ctx, calls } = recorder()
    const faded = { ...line, fill: '#f00', fade: { d: line.d, len: 400, share: 0.3 } }
    paintVector(ctx, faded, { draw: [null] })
    const strokes = calls.filter((c) => c.name === 'stroke')
    // the stroke, then 24 slices cut out of its last 120 px, the last one wholly
    expect(strokes).toHaveLength(25)
    const cuts = strokes.slice(1)
    expect(cuts.every((c) => c.state.globalCompositeOperation === 'destination-out')).toBe(true)
    expect(cuts[0]!.state.lineDashOffset).toBeCloseTo(-280, 6)
    expect(cuts[0]!.state.globalAlpha).toBeCloseTo(1 / 24, 2)
    expect(cuts.at(-1)!.state.globalAlpha).toBe(1)
    expect(cuts.at(-1)!.state.lineCap).toBe('round')
    expect(cuts[0]!.state.lineCap).toBe('butt')
    // the fill drawn under the stroke afterwards
    const fill = calls.find((c) => c.name === 'fill')!
    expect(calls.indexOf(fill)).toBeGreaterThan(calls.indexOf(strokes.at(-1)!))
    expect(fill.state.globalCompositeOperation).toBe('destination-over')
  })

  it("the compositor reveals a dashed stroke's pattern through its drawn pieces", () => {
    // planned from the model: a dashed route of two pieces carries its pattern and outline
    const { meta, layerOf } = planned([
      stroke({
        id: 'trip',
        path: 'M0 50L50 50M60 50L100 50',
        strokeStyle: 'dashed',
      }),
    ])
    const trip = meta.layers[layerOf('trip')]!.vector!
    expect(trip.strokes.map((s) => s.part)).toEqual(['piece-0', 'piece-1'])
    expect(trip.dash).toEqual({ d: 'M0 20L200 20M240 20L400 20', pattern: [8, 6] })
    const { ctx, calls } = recorder()
    paintVector(ctx, { ...trip, fill: '#f00' }, { draw: [1, 0.5] })
    const strokes = calls.filter((c) => c.name === 'stroke')
    // each piece's draw, solid and 2 px wider, then the dashed outline kept only where they are
    expect(strokes).toHaveLength(3)
    expect(strokes.slice(0, 2).map((s) => s.state.lineWidth)).toEqual([6, 6])
    // opaque, as the player's white mask: a see-through route is not faded twice
    expect(strokes.slice(0, 2).map((s) => s.state.strokeStyle)).toEqual(['#000', '#000'])
    expect(strokes[1]!.state.dash).toEqual([160, 320])
    const dashed = strokes[2]!
    expect(dashed.state.strokeStyle).toBe(trip.stroke)
    expect((dashed.args[0] as { d: string }).d).toBe(trip.dash!.d)
    expect(dashed.state.dash).toEqual([8, 6])
    expect(dashed.state.lineDashOffset).toBe(0)
    expect(dashed.state.lineWidth).toBe(4)
    expect(dashed.state.globalCompositeOperation).toBe('source-in')
    // the fill under it all
    const fill = calls.find((c) => c.name === 'fill')!
    expect(calls.indexOf(fill)).toBeGreaterThan(calls.indexOf(dashed))
    expect(fill.state.globalCompositeOperation).toBe('destination-over')
  })
})

describe("a native stroke's glow", () => {
  it("a glowing line is stroked natively, its glow drawn under it as ElementNode's two drop shadows", () => {
    const { meta, layerOf } = planned([
      createLine({
        id: 'ray',
        width: 400,
        height: 300,
        connector: { kind: 'straight' },
        glow: { color: '#ff3b3b', size: 12 },
        animation: fx('draw-on'),
      }),
    ])
    expect(meta.layers.filter((l) => l.sampled?.length)).toHaveLength(0)
    const v = meta.layers[layerOf('ray')]!.vector!
    expect(v.glow).toEqual({ color: '#ff3b3b', size: 12 })
    const real = globalThis.Path2D
    globalThis.Path2D = class {
      constructor(readonly d?: string) {}
    } as unknown as typeof Path2D
    try {
      const { ctx, calls } = recorder()
      Object.assign(ctx, { getTransform: () => ({ a: 2, b: 0 }) })
      paintVector(ctx, v, { draw: [1] })
      const shadows = calls.filter((c) => c.name === 'drawImage')
      expect(shadows).toHaveLength(2)
      for (const s of shadows) {
        expect(s.state.globalCompositeOperation).toBe('destination-over')
        expect(s.state.shadowColor).toBe('#ff3b3b')
        // CSS drop-shadow(0 0 6px): a 6 px blur at 2 canvas px per page px
        expect(s.state.shadowBlur).toBe(12)
      }
      expect(calls.indexOf(shadows[0]!)).toBeGreaterThan(
        calls.findIndex((c) => c.name === 'stroke'),
      )
    } finally {
      globalThis.Path2D = real
    }
  })
})
