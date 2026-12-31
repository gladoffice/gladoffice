// SPDX-License-Identifier: Apache-2.0
// What each layer's picture covers and at what scale (docs/spec/editors.md, Video and
// animated GIF export, Capture extent and scale).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementAnimation, Page } from '../../types'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { sampleTimeline } from '../../animation/sample'
import { keyframesParam } from '../../animation/effects/keyframes'
import { pageFrames, planVideo, frameTime, videoAt } from './plan'
import { splitLayers, boxOf } from './split'
import { blurScene } from './blur'
import { IDENTITY, pageOps, translate, type DrawOp, type Mat, type PageMeta } from './scene'
import {
  LAYER_PIXELS,
  MAX_SIDE,
  OVERSCAN,
  PAGE_PIXELS,
  SHARP,
  extentOf as capturedOf,
  planCapture,
  stretch,
  strokeReach,
  type FrameOps,
  type Rect,
} from './capture'

const W = 1920
const H = 1080

/** a camera group with keyframes over `duration` ms carrying `children` */
function camera(children: CanvasElement[], kf: object[], duration = 1000): CanvasElement {
  const animation: ElementAnimation = {
    effect: 'keyframes',
    duration,
    delay: 0,
    trigger: 'auto',
    order: 0,
    params: { kf: keyframesParam(kf as never) },
  }
  return {
    id: 'cam',
    type: 'group',
    x: 0,
    y: 0,
    width: W,
    height: H,
    rotation: 0,
    opacity: 1,
    children,
    animation,
  } as never
}

const fade = {
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
} as ElementAnimation

/** the page's layers and its frames' draw ops as the export plans them, at 30 fps */
function exported(elements: CanvasElement[]) {
  const page: Page = { ...createPage(), elements }
  const doc: ArtboardDocument = {
    ...createDocument({ width: W, height: H }),
    kind: 'deck',
    pages: [page],
  }
  const plan = planVideo(doc, { pages: [0], perPage: 2000 })
  const p = plan.pages[0]!
  const { meta } = splitLayers(page, W, H, p.timeline, p.clicks)
  const frames: FrameOps[] = pageFrames(plan, 0, 30).map((local) => ({
    local,
    ops: pageOps(meta, sampleTimeline(p.timeline, local, { clicks: p.clicks }), new Map(), local),
  }))
  return { meta, frames, plan }
}

/** the box of a shape at rest, grown by the overscan (as layers.ts measures it) */
const extentOf = (el: CanvasElement, parent: Mat = IDENTITY): Rect => {
  const m = boxOf(el, parent)
  return {
    x: m[4] - OVERSCAN,
    y: m[5] - OVERSCAN,
    w: el.width + 2 * OVERSCAN,
    h: el.height + 2 * OVERSCAN,
  }
}

const covers = (outer: Rect, inner: Rect) =>
  outer.x <= inner.x + 1e-6 &&
  outer.y <= inner.y + 1e-6 &&
  outer.x + outer.w >= inner.x + inner.w - 1e-6 &&
  outer.y + outer.h >= inner.y + inner.h - 1e-6

/** a page meta of `n` moving layers (layer 0 the background) */
const metaOf = (n: number): PageMeta => ({
  width: W,
  height: H,
  targets: {},
  layers: [
    { chain: [], rect: { x: 0, y: 0, w: W, h: H } },
    ...Array.from({ length: n }, (_, i) => ({
      chain: [`t${i}`],
      rect: { x: 0, y: 0, w: W, h: H },
    })),
  ],
})
const op = (layer: number, matrix: Mat, extra: Partial<DrawOp> = {}): DrawOp => ({
  layer,
  alpha: 1,
  matrix,
  clips: [],
  ...extra,
})
const zoomAbout = (k: number, cx: number, cy: number): Mat => [k, 0, 0, k, cx - k * cx, cy - k * cy]

describe('planCapture', () => {
  it('a layer resting outside the page is captured in full', () => {
    // a panel at x = 2000, which the camera pans to
    const panel = createShape({ id: 'panel', x: 2000, y: 200, width: 600, height: 400 })
    const { meta, frames } = exported([
      camera(
        [panel],
        [
          { offset: 0, x: 0 },
          { offset: 1, x: -1600 },
        ],
      ),
    ])
    const layer = meta.layers.findIndex((l) => l.chain[0] === 'cam')
    expect(layer).toBeGreaterThan(0)
    const extents = meta.layers.map((_, i) => (i === layer ? extentOf(panel) : null))
    const plan = planCapture(meta, frames, extents, 1)
    const box = { x: 2000, y: 200, w: 600, h: 400 }
    expect(covers(plan.layers[layer]!.rect, box)).toBe(true)
    // the background keeps the page
    expect(plan.layers[0]!.rect).toEqual({ x: 0, y: 0, w: W, h: H })
    expect(plan.deep[layer]).toEqual([])
  })

  it('a text drawn from its glyphs is captured where its frames bring it in', () => {
    // a word resting at x = 1700-2300 (partly off the page) rises letter by letter while a
    // camera brings it in: its letters' pictures cover the off-page part too
    const meta = metaOf(1)
    const word: Rect = { x: 1700 - OVERSCAN, y: 400, w: 600 + 2 * OVERSCAN, h: 200 }
    const frames: FrameOps[] = [0, 33, 66].map((local, k) => ({
      local,
      ops: [op(1, translate(-200 * k, 0), { glyphs: local })],
    }))
    const plan = planCapture(meta, frames, [null, word], 1)
    expect(covers(plan.layers[1]!.rect, { x: 1700, y: 400, w: 600, h: 200 })).toBe(true)
    // its glyphs keep their own pictures: no deep zoom windows for them
    expect(plan.deep[1]).toEqual([])
  })

  it('a stroke that reaches past the overscan is captured whole', () => {
    const style = {
      stroke: 'rgb(8, 10, 34)',
      strokeWidth: '1700px',
      strokeLinejoin: 'round',
      strokeMiterlimit: '4',
      strokeLinecap: 'butt',
      vectorEffect: 'none',
    }
    expect(strokeReach(style)).toBe(850)
    expect(strokeReach({ ...style, stroke: 'none' })).toBe(0)
    expect(strokeReach({ ...style, strokeLinejoin: 'miter' })).toBe(3400)
    expect(strokeReach({ ...style, strokeLinecap: 'square' })).toBeCloseTo(850 * Math.SQRT2)
    // ShapeBody's strokes keep their width in a stretched viewBox
    expect(strokeReach(style, 24.8)).toBe(850 * 24.8)
    expect(strokeReach({ ...style, vectorEffect: 'non-scaling-stroke' }, 24.8)).toBe(850)
    // a ring round a dial: its box starts 90 px into the page, its stroke covers the edge
    const ring = { x: 90, y: -685, w: 2480, h: 2480 }
    const extent = capturedOf([{ ...ring, reach: strokeReach(style) }])!
    const frames: FrameOps[] = [{ local: 0, ops: [op(1, IDENTITY)] }]
    const rect = planCapture(metaOf(1), frames, [null, extent], 1).layers[1]!.rect
    expect(rect.x).toBeLessThanOrEqual(0)
    expect(rect.x + rect.w).toBeGreaterThanOrEqual(W)
    // a stroke inside the overscan leaves the picture where it is without it
    expect(capturedOf([{ ...ring, reach: 40 }])).toEqual(capturedOf([ring]))
  })

  it('a layer never brought onto the page keeps only the part on the page', () => {
    const meta = metaOf(1)
    const frames: FrameOps[] = [0, 33, 66].map((local) => ({ local, ops: [op(1, IDENTITY)] }))
    const plan = planCapture(meta, frames, [null, { x: 5000, y: 0, w: 100, h: 100 }], 1)
    // nothing of it is ever seen: no picture
    expect(plan.layers[1]!.rect.w).toBe(0)
    // half on the page, though no frame draws it: that half
    const half = planCapture(meta, [], [null, { x: W - 50, y: 0, w: 100, h: 100 }], 1)
    expect(half.layers[1]!.rect).toEqual({ x: W - 50, y: 0, w: 100, h: 100 })
  })

  it('layers waiting outside the page take no pixels from the ones on it', () => {
    // a family of forty parts beside the page, each moving on its own, and one card on it
    const meta = metaOf(41)
    const beside: Rect = { x: 2300, y: 1600, w: 200, h: 200 }
    const card: Rect = { x: 400, y: 300, w: 300, h: 200 }
    const frames: FrameOps[] = [0, 33, 66].map((local) => ({
      local,
      ops: Array.from({ length: 41 }, (_, i) => op(i + 1, translate(local / 100, 0))),
    }))
    const extents = [null, card, ...Array.from({ length: 40 }, () => beside)]
    const plan = planCapture(meta, frames, extents, 1)
    // the page cap holds without shrinking anything, so no frame needs a picture of its own
    expect(plan.layers.map((l) => l.scale)).toEqual(Array(42).fill(1))
    expect(plan.deep.flat()).toEqual([])
  })

  it('a layer without a picture is not drawn, its pieces are', () => {
    const { meta, plan } = exported([
      createShape({ id: 'gone', animation: fade }),
      createShape({ id: 'seen', animation: fade }),
    ])
    const layer = meta.layers.findIndex((l) => l.chain.at(-1) === 'gone')
    meta.layers[layer]!.blank = true
    const states = sampleTimeline(plan.pages[0]!.timeline, 400, { clicks: [] })
    const drawn = () =>
      pageOps(meta, states, new Map(), 400).map((o) => meta.layers[o.layer]!.chain.at(-1))
    expect(drawn()).toEqual([undefined, 'seen'])
    states.get('gone')!.pieces = [
      { look: 'dot', x: 0, y: 0, w: 4, h: 4, frame: { opacity: 1 } } as never,
    ]
    expect(drawn()).toEqual([undefined, 'gone', 'seen'])
  })

  it("a layer's capture scale is the largest scale its steps and its groups' steps reach, within the cap", () => {
    // a dot in a camera group that pushes in to 3× about the dot
    const dot = createShape({ id: 'dot', x: 900, y: 500, width: 120, height: 80 })
    const { meta, frames } = exported([
      camera(
        [dot],
        [
          { offset: 0, scale: 1 },
          { offset: 1, scale: 3 },
        ],
      ),
    ])
    const layer = meta.layers.findIndex((l) => l.chain[0] === 'cam')
    const extents = meta.layers.map((_, i) => (i === layer ? extentOf(dot) : null))
    const plan = planCapture(meta, frames, extents, 0.5)
    expect(plan.layers[layer]!.scale).toBeCloseTo(0.5 * 3, 2)
    expect(plan.deep[layer]).toEqual([])
    // a still layer is captured at the output scale
    expect(plan.layers[0]!.scale).toBe(0.5)
    // a layer shown smaller than at rest is never captured below the output scale
    const small = planCapture(
      metaOf(1),
      [{ local: 0, ops: [op(1, zoomAbout(0.5, 960, 540))] }],
      [null, { x: 900, y: 500, w: 100, h: 100 }],
      1,
    )
    expect(small.layers[1]!.scale).toBe(1)
  })

  it("a deep zoom captures the visible part at the frame's scale", () => {
    // a 40× dive into a dot: past the layer cap, so the deepest frames have pictures of their own
    const dot = createShape({ id: 'dot', x: 940, y: 520, width: 40, height: 40 })
    const big = createShape({ id: 'big', x: 0, y: 0, width: W, height: H })
    const {
      meta,
      frames,
      plan: video,
    } = exported([
      camera(
        [big, dot],
        [
          { offset: 0, scale: 1 },
          { offset: 1, scale: 40 },
        ],
      ),
    ])
    const layer = meta.layers.findIndex((l) => l.chain[0] === 'cam')
    const extents = meta.layers.map((_, i) => (i === layer ? extentOf(big) : null))
    const plan = planCapture(meta, frames, extents, 1)
    const k = plan.layers[layer]!.scale
    expect(k).toBeLessThan(40)
    const deep = plan.deep[layer]!
    expect(deep.length).toBeGreaterThan(0)
    // every frame drawn larger than SHARP × its picture's scale is in a window
    for (const f of frames) {
      const o = f.ops.find((x) => x.layer === layer)
      if (!o) continue
      const inside = deep.some((w) => f.local >= w.from && f.local < w.to)
      expect(inside).toBe(stretch(o.matrix) > k * SHARP)
    }
    // the deepest frame's picture: the part the page shows, at the frame's 40×
    const last = frames.at(-1)!
    const shot = deep.at(-1)!
    expect(shot.to).toBeGreaterThan(last.local)
    expect(shot.scale).toBeCloseTo(stretch(last.ops.find((x) => x.layer === layer)!.matrix), 6)
    expect(shot.rect.w).toBeCloseTo((W + 2 * OVERSCAN) / shot.scale, 6)
    // drawn where the sampler has the layer, never as the player shows it
    meta.layers[layer]!.deep = deep
    const st = sampleTimeline(video.pages[0]!.timeline, last.local, { clicks: [] })
    const drawn = pageOps(meta, st, new Map(), last.local).find((x) => x.layer === layer)!
    expect(drawn.deep).toBe(shot.from)
    expect(drawn.sample).toBeUndefined()
    expect(stretch(drawn.matrix)).toBeCloseTo(shot.scale, 6)
  })

  it('a deep zoom held still is captured once', () => {
    const meta = metaOf(1)
    const frames: FrameOps[] = []
    // a dive to 50× over 3 frames, then a hold at 50× over 5 frames
    const zs = [1, 10, 50, 50, 50, 50, 50, 50]
    zs.forEach((z, k) => frames.push({ local: k * 100, ops: [op(1, zoomAbout(z, 960, 540))] }))
    const plan = planCapture(meta, frames, [null, { x: 0, y: 0, w: W, h: H }], 1)
    expect(plan.deep[1]!.map(({ from, to }) => [from, to])).toEqual([
      [100, 200],
      [200, 800],
    ])
    // nor captured again while only its opacity, or a colour the compositor paints, changes
    frames.forEach((f, k) => Object.assign(f.ops[0]!, { alpha: k / 10, tint: `fc#0000${k}0ff` }))
    meta.layers[1]!.recolour = {} as never
    expect(planCapture(meta, frames, [null, { x: 0, y: 0, w: W, h: H }], 1).deep[1]).toEqual(
      plan.deep[1],
    )
  })

  it('over the page cap, a change that falls on a frame is drawn on that frame', () => {
    // a flip book: each full-page drawing comes in from beside the page for 150 ms, by steps of
    // 150 ms; its changes at 300 and 600 ms fall on frames, where the browser's clock is a step
    // behind (0.3 s / 6 s × 40 is just under 2), so the player had the drawing still outside
    const each = 150
    const drawings = Array.from({ length: 12 }, (_, i) => {
      const on = (t: number) => (t - 0.1) / 6000
      const kf = [
        { offset: 0, x: i ? 0 : -3000, ease: 'steps(1)' },
        ...(i ? [{ offset: on(i * each), x: -3000, ease: 'steps(1)' }] : []),
        { offset: on((i + 1) * each), x: 0, ease: 'steps(1)' },
        { offset: 1, x: 0 },
      ]
      return createShape({
        id: `d${i}`,
        x: 3000,
        y: 0,
        width: W,
        height: H,
        animation: {
          effect: 'keyframes',
          duration: 6000,
          delay: 0,
          trigger: 'auto',
          order: 0,
          at: 0,
          easing: 'steps(40)',
          params: { kf: keyframesParam(kf as never) },
        } as ElementAnimation,
      })
    })
    const { meta, frames, plan: video } = exported(drawings)
    const extents = meta.layers.map((l) => {
      const el = drawings.find((d) => d.id === l.chain[0])
      return el ? extentOf(el) : null
    })
    // 4K: twelve pictures of 8 million px and their overscan
    const plan = planCapture(meta, frames, extents, 2)
    meta.layers.forEach((l, i) => (l.deep = plan.deep[i]))
    for (const { local } of frames.filter((f) => f.local < 12 * each)) {
      const st = sampleTimeline(video.pages[0]!.timeline, local, { clicks: [] })
      const onPage = pageOps(meta, st, new Map(), local).filter(
        (o) => o.layer > 0 && Math.abs(o.matrix[4] + 3000) < 1,
      )
      expect(onPage, `${local}`).toHaveLength(1)
      const [o] = onPage
      expect(o!.sample).toBeUndefined()
      const shot = plan.deep[o!.layer]!.find((w) => w.from === o!.deep)!
      expect(covers(shot.rect, { x: 3000, y: 0, w: W, h: H })).toBe(true)
      expect(shot.scale).toBe(2)
    }
  })

  it('the frame beside a deep zoom is blurred along its own move', () => {
    // a wide hill, a camera pulling back along it: its first frames are too close for its picture
    const hill = createShape({ id: 'hill', x: 0, y: 0, width: 12000, height: 6000 })
    const {
      meta,
      frames,
      plan: video,
    } = exported([
      camera(
        [hill],
        [
          { offset: 0, x: -5000, scale: 1 },
          { offset: 1, x: -800, scale: 0.15 },
        ],
      ),
    ])
    const layer = meta.layers.findIndex((l) => l.chain[0] === 'cam')
    const plan = planCapture(
      meta,
      frames,
      meta.layers.map((_, i) => (i === layer ? extentOf(hill) : null)),
      1,
    )
    const deep = plan.deep[layer]!
    meta.layers[layer]!.deep = deep
    const first = frames.find((f) => f.local >= deep.at(-1)!.to)!.local
    const at = (t: number) => [
      {
        page: 0,
        ops: pageOps(
          meta,
          sampleTimeline(video.pages[0]!.timeline, t, { clicks: [] }),
          new Map(),
          t,
        ),
      },
    ]
    const scene = at(first)
    blurScene(scene, first, { open: 1000 / 60, samples: 8 }, at, {
      rect: () => ({ x: 0, y: 0, w: 12000, h: 6000 }),
      still: () => false,
      scale: () => 1,
      size: () => [W, H],
    })
    const o = scene[0]!.ops.find((x) => x.layer === layer)!
    expect(o.trail).toBeDefined()
    // its shutter opens inside the last deep frame: a few px off, not back at the hill's rest
    for (const m of o.trail!.moves) {
      expect(Math.abs(m[4])).toBeLessThan(100)
      expect(stretch(m)).toBeCloseTo(1, 1)
    }
  })

  it('the capture never exceeds the pixel cap', () => {
    // a hostile element 1,000,000 px wide, shown at 2×
    const meta = metaOf(1)
    const huge: Rect = { x: -500000, y: 0, w: 1000000, h: 1000000 }
    const frames: FrameOps[] = [
      { local: 0, ops: [op(1, zoomAbout(0.001, 0, 0))] },
      { local: 100, ops: [op(1, zoomAbout(2, 960, 540))] },
    ]
    const plan = planCapture(meta, frames, [null, huge], 2)
    const c = plan.layers[1]!
    const pw = c.rect.w * c.scale
    const ph = c.rect.h * c.scale
    expect(pw * ph).toBeLessThanOrEqual(LAYER_PIXELS * 1.0001)
    expect(Math.max(pw, ph)).toBeLessThanOrEqual(MAX_SIDE * 1.0001)
    // the frame it is too coarse for has a picture of its own
    expect(plan.deep[1]!.some((w) => w.from <= 100 && w.to > 100)).toBe(true)
    for (const w of plan.deep[1]!)
      expect(w.rect.w * w.rect.h * w.scale ** 2).toBeLessThanOrEqual(LAYER_PIXELS * 1.0001)
  })

  it("a page's pictures stay within the page cap, the largest zooms lowered first", () => {
    // ten full-page layers: three zoomed 3×, seven not
    const meta = metaOf(10)
    const ops = meta.layers
      .slice(1)
      .map((_, i) => op(i + 1, i < 3 ? zoomAbout(3, 960, 540) : translate(0, 0)))
    const extents = [null, ...ops.map(() => ({ x: 0, y: 0, w: W, h: H }))]
    // copies: the last layer is a count up with 4 numbers
    const copies = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 4]
    // each is seen whole at rest first
    const rest = ops.map((o) => ({ ...o, matrix: IDENTITY }))
    const frames = [
      { local: 0, ops: rest },
      { local: 100, ops },
    ]
    const plan = planCapture(meta, frames, extents, 1, copies)
    const px = plan.layers.reduce(
      (sum, l, i) => sum + l.rect.w * l.rect.h * l.scale * l.scale * (copies[i] ?? 1),
      0,
    )
    expect(px).toBeLessThanOrEqual(PAGE_PIXELS * 1.0001)
    // the unzoomed layers keep the output scale; the zoomed ones come down, not below it
    for (let i = 4; i <= 10; i++) expect(plan.layers[i]!.scale).toBe(1)
    for (let i = 1; i <= 3; i++) {
      expect(plan.layers[i]!.scale).toBeLessThan(2.8)
      expect(plan.layers[i]!.scale).toBeGreaterThan(1)
    }
  })

  it('a count up is drawn from its glyphs, never a picture per number', () => {
    // the repro: a count of 3.2 s inside a camera diving out from 2.4×
    const count = {
      ...createText({ id: 'km', text: '41 230 km', x: 560, y: 400, width: 800, height: 170 }),
      animation: {
        effect: 'count-up',
        duration: 1800,
        delay: 0,
        trigger: 'auto',
        order: 0,
      } as ElementAnimation,
    }
    const big = createShape({ id: 'big', x: 0, y: 0, width: W, height: H })
    const { meta, frames } = exported([
      camera(
        [big, count],
        [
          { offset: 0, scale: 2.4 },
          { offset: 1, scale: 1 },
        ],
        2000,
      ),
    ])
    const layer = meta.layers.findIndex((l) => l.chain.at(-1) === 'km')
    expect(layer).toBeGreaterThan(0)
    // drawn from its glyphs while it counts, never as the player shows it
    expect(meta.layers[layer]!.glyphs).toEqual([{ from: 0, to: 1800, step: expect.any(Number) }])
    expect(meta.layers[layer]!.sampled ?? []).toEqual([])
    const extents = meta.layers.map((_, i) => (i === layer ? extentOf(count) : null))
    const plan = planCapture(meta, frames, extents, 1)
    // nothing else on the page is pushed below the output scale
    for (const l of plan.layers) expect(l.scale).toBeGreaterThanOrEqual(1)
    // the frames that draw the count draw its glyphs
    const mid = frames.find((f) => f.local >= 900)!
    expect(mid.ops.find((o) => o.layer === layer)?.glyphs).toBe(mid.local)
  })

  it('a clip is not captured again', () => {
    const meta = metaOf(1)
    meta.layers[1]!.media = 'clip'
    const frames: FrameOps[] = [{ local: 0, ops: [op(1, zoomAbout(100, 960, 540))] }]
    const plan = planCapture(meta, frames, [null, { x: 0, y: 0, w: W, h: H }], 1)
    expect(plan.deep[1]).toEqual([])
  })
})

describe('pageFrames', () => {
  it('the frame times of a page are the ones the export draws', () => {
    const page = (transition?: Page['transition']): Page => ({
      ...createPage(),
      elements: [createShape()],
      ...(transition ? { transition } : {}),
    })
    const doc: ArtboardDocument = {
      ...createDocument({ width: W, height: H }),
      kind: 'deck',
      pages: [page(), page({ effect: 'fade', duration: 500 })],
    }
    const plan = planVideo(doc, { pages: [0, 1], perPage: 1000 })
    const fps = 30
    const want: number[][] = [[], []]
    const total = Math.round((plan.duration * fps) / 1000)
    for (let n = 0; n < total; n++) {
      const at = videoAt(plan, frameTime(n, fps), 1000 / fps)
      want[at.current]!.push(at.local)
      if (at.previous) want[at.previous.index]!.push(at.previous.local)
    }
    expect(pageFrames(plan, 0, fps)).toEqual(want[0]!.sort((a, b) => a - b))
    expect(pageFrames(plan, 1, fps)).toEqual(want[1])
    // the first page runs on under the second's transition
    expect(pageFrames(plan, 0, fps).at(-1)!).toBeGreaterThan(1000)
  })
})
