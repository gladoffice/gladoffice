// SPDX-License-Identifier: Apache-2.0
// Element masks and blends in the MP4/WebM compositor (docs/spec/motion/masks-blend.md,
// 10.5): a group's own clip stays while its children move under it, a keyframes clip
// replaces the static one, a blended element is a layer of its own drawn with its blend.
import { describe, expect, it } from 'vitest'
import {
  NEUTRAL_FILTERS,
  type ArtboardDocument,
  type CanvasElement,
  type ElementAnimation,
  type Page,
} from '../../types'
import { createDocument, createImage, createPage, createShape } from '../../utils/factory'
import { keyframesParam, type Keyframe } from '../../animation/effects/keyframes'
import { drawFrame, type Ctx2D, type DrawnPage } from './draw'
import { planVideo } from './plan'
import { clipOf, type DrawOp, type Mat, type PageMeta } from './scene'
import { NATIVE_FIELDS, splitLayers } from './split'
import { sampleAt } from './scene'

const kf = (list: Keyframe[], over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'keyframes',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  params: { kf: keyframesParam(list) },
  ...over,
})

function planned(elements: CanvasElement[]) {
  const page: Page = { ...createPage(), elements, advanceAfter: 2000 }
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1000, height: 500 }),
    kind: 'video',
    pages: [page],
  }
  const plan = planVideo(doc, { pages: [0], perPage: 2000 })
  const p = plan.pages[0]!
  const { meta, units } = splitLayers(page, 1000, 500, p.timeline, p.clicks, true)
  const at = (local: number) => sampleAt(plan, 0, { meta }, local)
  return { meta, units, at }
}

const group = (children: CanvasElement[], extra: Partial<CanvasElement> = {}): CanvasElement =>
  ({
    id: 'g',
    type: 'group',
    x: 100,
    y: 50,
    width: 400,
    height: 200,
    rotation: 0,
    opacity: 1,
    children,
    ...extra,
  }) as CanvasElement

/** a canvas 2D context that records what it is asked to do */
function recorder() {
  const calls: string[] = []
  const state = { globalCompositeOperation: 'source-over', globalAlpha: 1, filter: 'none' }
  const stack: (typeof state)[] = []
  const canvas = { width: 1000, height: 500 }
  const ctx = new Proxy(state as Record<string, unknown>, {
    get(target, key) {
      if (key === 'canvas') return canvas
      if (key in target) return target[key as string]
      if (key === 'save') return () => stack.push({ ...state })
      if (key === 'restore') return () => Object.assign(state, stack.pop())
      if (key === 'drawImage')
        return () => calls.push(`drawImage:${state.globalCompositeOperation}`)
      return (...args: unknown[]) =>
        calls.push(
          `${String(key)}(${args.map((a) => (typeof a === 'number' ? Math.round(a) : '…')).join(',')})`,
        )
    },
    set(target, key, v) {
      target[key as string] = v
      return true
    },
  }) as unknown as Ctx2D
  return { ctx, calls }
}

const picture = { image: {} as CanvasImageSource, rect: { x: 0, y: 0, w: 1000, h: 500 } }

interface PixelRect {
  x: number
  y: number
  w: number
  h: number
  label: string
}

/**
 * The frame's pixels as labels (10 px cells, centres sampled): `drawFrame` on a context that
 * keeps the transform and the rectangle clips, and fills a picture's covered rect (page px of
 * the layer's capture, from `covers`) where the clips let it through. Enough for clips and
 * moves without a real canvas.
 */
function rasterise(meta: PageMeta, ops: DrawOp[], covers: (chain: string[]) => PixelRect | null) {
  const W = 1000
  const H = 500
  const cell = 10
  const cells: (string | null)[] = new Array((W / cell) * (H / cell)).fill(null)
  type Box = [number, number, number, number]
  let m: number[] = [1, 0, 0, 1, 0, 0]
  let clips: Box[] = []
  let path: Box | null = null
  const stack: { m: number[]; clips: Box[] }[] = []
  const map = (x: number, y: number) => [
    m[0]! * x + m[2]! * y + m[4]!,
    m[1]! * x + m[3]! * y + m[5]!,
  ]
  const box = (x: number, y: number, w: number, h: number): Box => {
    const [ax, ay] = map(x, y)
    const [bx, by] = map(x + w, y + h)
    return [Math.min(ax!, bx!), Math.min(ay!, by!), Math.max(ax!, bx!), Math.max(ay!, by!)]
  }
  const inside = (b: Box, x: number, y: number) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3]
  const target: Record<string, unknown> = {
    canvas: { width: W, height: H },
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    fillStyle: '#000',
    save: () => stack.push({ m: [...m], clips: [...clips] }),
    restore: () => ({ m, clips } = stack.pop()!),
    setTransform: (...a: number[]) => (m = a),
    beginPath: () => (path = null),
    rect: (x: number, y: number, w: number, h: number) => (path = box(x, y, w, h)),
    roundRect: (x: number, y: number, w: number, h: number) => (path = box(x, y, w, h)),
    clip: () => path && clips.push(path),
    fillRect: () => {},
    drawImage: (image: { cover?: PixelRect }) => {
      const c = image.cover
      if (!c) return
      const b = box(c.x, c.y, c.w, c.h)
      for (let j = 0; j < H / cell; j++)
        for (let i = 0; i < W / cell; i++) {
          const x = i * cell + cell / 2
          const y = j * cell + cell / 2
          if (inside(b, x, y) && clips.every((k) => inside(k, x, y)))
            cells[j * (W / cell) + i] = c.label
        }
    },
  }
  const ctx = new Proxy(target, {
    get: (t, key) => (key in t ? t[key as string] : () => {}),
    set: (t, key, v) => ((t[key as string] = v), true),
  }) as unknown as Ctx2D
  const page: DrawnPage = {
    meta,
    layers: meta.layers.map((l) => ({
      picture: { image: { cover: covers(l.chain) } as never, rect: { x: 0, y: 0, w: W, h: H } },
    })),
    placement: { scale: 1, x: 0, y: 0 },
  }
  drawFrame(
    ctx,
    [{ page: 0, ops }],
    () => page,
    () => ({ canvas: {} as never, ctx }),
  )
  return {
    label: (x: number, y: number) =>
      cells[Math.floor(y / cell) * (W / cell) + Math.floor(x / cell)] ?? null,
    bounds(label: string) {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity
      cells.forEach((c, k) => {
        if (c !== label) return
        const x = (k % (W / cell)) * cell
        const y = Math.floor(k / (W / cell)) * cell
        x0 = Math.min(x0, x)
        y0 = Math.min(y0, y)
        x1 = Math.max(x1, x + cell)
        y1 = Math.max(y1, y + cell)
      })
      return { x0, x1, y0, y1 }
    },
  }
}

describe('masks and blends in the video export (masks-blend.md 10.5)', () => {
  it("a group's clipShape clips its moving children in place", () => {
    const child = createShape({
      id: 'c',
      x: 0,
      y: 0,
      width: 400,
      height: 200,
      animation: kf([
        { offset: 0, x: 0 },
        { offset: 1, x: 300 },
      ]),
    })
    const { meta, at } = planned([group([child], { clipShape: { circle: [50, 50, 50] } })])
    const layer = meta.layers.findIndex((l) => l.chain.includes('c'))
    expect(meta.layers[layer]!.chain).toEqual(['g', 'c'])
    expect(meta.targets.g!.clip).toEqual(clipOf({ circle: [50, 50, 50] }, 400, 200))
    for (const t of [0, 500, 1000]) {
      const op = at(t).ops.find((o) => o.layer === layer)!
      // the window: the group's own box, where it rests, whatever the child does
      expect(op.clips).toHaveLength(1)
      expect(op.clips[0]!.matrix).toEqual([1, 0, 0, 1, 100, 50])
      expect(op.clips[0]!.shape).toEqual(meta.targets.g!.clip)
    }
    expect(at(500).ops.find((o) => o.layer === layer)!.matrix[4]).toBeCloseTo(150, 0)
  })

  it('a keyframes clip replaces the static clip', () => {
    const el = createShape({
      id: 'w',
      x: 0,
      y: 0,
      width: 400,
      height: 200,
      clipShape: { inset: [0, 0, 0, 50], round: 10 },
      animation: kf([
        { offset: 0, ellipse: [0, 0, 50, 50] },
        { offset: 1, ellipse: [50, 50, 50, 50] },
      ]),
    })
    const { meta, at } = planned([el])
    const op = at(500).ops.find((o) => meta.layers[o.layer]!.chain.includes('w'))!
    expect(op.clips).toEqual([
      { matrix: [1, 0, 0, 1, 0, 0], shape: { ellipse: [200, 100, 100, 50] } },
    ])
    // a still element with a clipShape is a target with its clip
    const still = planned([
      createShape({
        id: 's',
        width: 400,
        height: 200,
        clipShape: { inset: [0, 0, 0, 50], round: 10 },
      }),
    ])
    const sop = still.at(0).ops.find((o) => still.meta.layers[o.layer]!.chain.includes('s'))!
    expect(sop.clips.map((c) => c.shape)).toEqual([{ rect: [200, 0, 200, 200], r: 10 }])
  })

  it('a blended element is its own layer and draws with its blend', () => {
    const { meta, at } = planned([
      createShape({ id: 'a' }),
      createShape({ id: 'leak', blend: 'screen' }),
      createShape({ id: 'b' }),
    ])
    expect(meta.layers.map((l) => l.chain)).toEqual([[], ['leak'], []])
    expect(meta.targets.leak!.blend).toBe('screen')
    const ops = at(0).ops
    expect(ops.map((o) => o.blend)).toEqual([undefined, 'screen', undefined])
    const { ctx, calls } = recorder()
    const page: DrawnPage = {
      meta,
      layers: meta.layers.map(() => ({ picture })),
      placement: { scale: 1, x: 0, y: 0 },
    }
    drawFrame(
      ctx,
      [{ page: 0, ops }],
      () => page,
      () => ({ canvas: {} as never, ctx }),
    )
    expect(calls.filter((c) => c.startsWith('drawImage'))).toEqual([
      'drawImage:source-over',
      'drawImage:screen',
      'drawImage:source-over',
    ])
  })

  it('the compositor draws ellipse and rounded rect clips', () => {
    expect(NATIVE_FIELDS.has('ellipse')).toBe(true)
    expect(NATIVE_FIELDS.has('round')).toBe(true)
    expect(clipOf({ ellipse: [50, 25, 50, 50] }, 400, 200)).toEqual({
      ellipse: [200, 100, 200, 50],
    })
    expect(clipOf({ inset: [0, 0, 0, 0], round: 20 }, 400, 200)).toEqual({
      rect: [0, 0, 400, 200],
      r: 20,
    })
    const { meta, at } = planned([
      createShape({ id: 'e', width: 400, height: 200, clipShape: { ellipse: [50, 25, 50, 50] } }),
      createShape({
        id: 'r',
        width: 400,
        height: 200,
        clipShape: { inset: [0, 0, 0, 0], round: 20 },
      }),
    ])
    const { ctx, calls } = recorder()
    const page: DrawnPage = {
      meta,
      layers: meta.layers.map(() => ({ picture })),
      placement: { scale: 1, x: 0, y: 0 },
    }
    drawFrame(
      ctx,
      [{ page: 0, ops: at(0).ops }],
      () => page,
      () => ({ canvas: {} as never, ctx }),
    )
    expect(calls).toContain('ellipse(200,100,200,50,0,0,6)')
    expect(calls).toContain('roundRect(0,0,400,200,20)')
  })

  it('an all-zero inset clips to the box as CSS inset(0) does', () => {
    expect(clipOf({ inset: [0, 0, 0, 0] }, 400, 200)).toEqual({ rect: [0, 0, 400, 200] })
    const { meta, at } = planned([
      createShape({ id: 's', width: 400, height: 200, clipShape: { inset: [0, 0, 0, 0] } }),
    ])
    expect(meta.targets.s!.clip).toEqual({ rect: [0, 0, 400, 200] })
    const op = at(0).ops.find((o) => meta.layers[o.layer]!.chain.includes('s'))!
    expect(op.clips.map((c) => c.shape)).toEqual([{ rect: [0, 0, 400, 200] }])
    // an animated inset that ends at 0 0 0 0 still clips there, as the player's inset(0%) does
    const wipe = planned([
      createShape({
        id: 'w',
        width: 400,
        height: 200,
        animation: kf([
          { offset: 0, inset: [0, 100, 0, 0] },
          { offset: 1, inset: [0, 0, 0, 0] },
        ]),
      }),
    ])
    const end = wipe.at(1000).ops.find((o) => wipe.meta.layers[o.layer]!.chain.includes('w'))!
    expect(end.clips.map((c) => c.shape)).toEqual([{ rect: [0, 0, 400, 200] }])
  })

  it("a window group's inset(0) keeps its moving photo and its still scrim inside the window", () => {
    // the window: g at (100, 50), 400 x 200; inside, a camera group panning its photo 100 px
    // left and a still rgba gradient scrim over the top half (video-v3, 2026-11-16)
    const camera = group(
      [createShape({ id: 'photo', x: 0, y: 0, width: 400, height: 200, fill: '#c08040' })],
      {
        id: 'cam',
        x: 0,
        y: 0,
        animation: kf([
          { offset: 0, x: 0 },
          { offset: 1, x: -100 },
        ]),
      },
    )
    const scrim = createShape({
      id: 'scrim',
      x: 0,
      y: 0,
      width: 400,
      height: 100,
      fill: {
        type: 'linear',
        angle: 180,
        stops: [
          { color: 'rgba(18,26,33,0.62)', offset: 0 },
          { color: 'rgba(18,26,33,0)', offset: 1 },
        ],
      },
    })
    const { meta, at } = planned([group([camera, scrim], { clipShape: { inset: [0, 0, 0, 0] } })])
    // each layer's picture: what it covers on the page at rest (the capture, page px)
    const covers = (chain: string[]): PixelRect | null =>
      chain.includes('cam')
        ? { x: 100, y: 50, w: 400, h: 200, label: 'photo' }
        : chain.includes('g')
          ? { x: 100, y: 50, w: 400, h: 100, label: 'scrim' }
          : null
    const grid = rasterise(meta, at(1000).ops, covers)
    // the photo has moved 100 px left, but nothing of it shows left of the window's edge
    expect(grid.label(60, 150)).toBe(null)
    expect(grid.label(150, 150)).toBe('photo')
    // the scrim lies over the photo inside the window, its edges the window's
    expect(grid.label(150, 70)).toBe('scrim')
    expect(grid.label(60, 70)).toBe(null)
    // the window's right part has no photo left (it moved), as in the editor
    expect(grid.label(450, 150)).toBe(null)
    // (the scrim covers the photo's top half, so the photo's own cells start under it)
    expect(grid.bounds('photo')).toEqual({ x0: 100, x1: 400, y0: 150, y1: 250 })
    expect(grid.bounds('scrim')).toEqual({ x0: 100, x1: 500, y0: 50, y1: 150 })
  })

  // docs/spec/video.md, 11, Slots: a filled slot's clip covers its box
  it('a cover clip fills its box in the video export', () => {
    const filtersSet: string[] = []
    const video = (id: string, fit?: 'cover') =>
      ({
        id,
        type: 'media',
        kind: 'video',
        src: 'data:video/mp4;base64,AAAA',
        mimeType: 'video/mp4',
        x: 0,
        y: 0,
        width: 400,
        height: 200,
        rotation: 0,
        opacity: 1,
        ...(fit ? { fit } : {}),
      }) as CanvasElement
    const draws = (el: CanvasElement) => {
      const { meta, at } = planned([el])
      expect(meta.layers.find((l) => l.media === el.id)).toBeDefined()
      const calls: string[] = []
      const ctx = new Proxy({ canvas: { width: 1000, height: 500 } } as Record<string, unknown>, {
        get: (t, key) =>
          key in t
            ? t[key as string]
            : (...args: unknown[]) =>
                calls.push(
                  `${String(key)}(${args.filter((a) => typeof a === 'number').join(',')})`,
                ),
        set: (t, key, v) => {
          if (key === 'filter') filtersSet.push(String(v))
          t[key as string] = v
          return true
        },
      }) as unknown as Ctx2D
      const page: DrawnPage = {
        meta,
        layers: meta.layers.map(() => ({ picture })),
        placement: { scale: 1, x: 0, y: 0 },
        clips: new Map([[el.id, { width: 100, height: 100 } as never]]),
      }
      drawFrame(
        ctx,
        [{ page: 0, ops: at(500).ops }],
        () => page,
        () => ({ canvas: {} as never, ctx }),
      )
      return calls
    }
    // contained: 200 x 200 in the middle; covered: 400 x 400, cut to the box
    expect(draws(video('c'))).toContain('drawImage(100,0,200,200)')
    const cover = draws(video('v', 'cover'))
    expect(cover).toContain('drawImage(0,-100,400,400)')
    expect(cover).toContain('rect(0,0,400,200)')
    // the export draws a clip's crop and blur: zoomed 1.5 at its top, blurred as CSS blurs it
    const framed = {
      ...video('f', 'cover'),
      cropScale: 1.5,
      cropY: 0,
      filters: { ...NEUTRAL_FILTERS, blur: 10 },
    } as CanvasElement
    const calls = draws(framed)
    expect(calls).toContain('drawImage(-100,0,600,600)')
    expect(calls).toContain('rect(0,0,400,200)')
    expect(filtersSet).toContain('blur(10px)')
    // contained and blurred, it is cut at its frame too (MediaBody clips every framed clip)
    const soft = { ...video('s'), filters: { ...NEUTRAL_FILTERS, blur: 10 } } as CanvasElement
    expect(draws(soft)).toContain('rect(0,0,400,200)')
    const g = group([soft], { animation: kf([{ offset: 0, blur: 4 } as Keyframe]) })
    const { at } = planned([g])
    expect(at(500).ops.find((o) => o.clipBox)!.groups).toMatchObject([{ key: 'g' }])
  })

  it('a clip on an element with an outset covers its stroke and glow at inset 0', () => {
    // a 400 x 20 beam with a 12 px glow (outset 12): inset 0 is the box grown by 12 px
    expect(clipOf({ inset: [0, 0, 0, 0] }, 400, 20, 12)).toEqual({ rect: [-12, -12, 424, 44] })
    expect(clipOf({ inset: [0, 50, 0, 0] }, 400, 20, 12)).toEqual({ rect: [-12, -12, 212, 44] })
    expect(clipOf({ circle: [50, 50, 50] }, 400, 20, 0)).toEqual(
      clipOf({ circle: [50, 50, 50] }, 400, 20),
    )
    const beam = (id: string, over: Partial<CanvasElement> = {}) =>
      createShape({
        id,
        x: 100,
        y: 100,
        width: 400,
        height: 20,
        glow: { color: '#ff3b3b', size: 12 },
        ...over,
      } as never)
    const wipe = planned([
      beam('w', {
        animation: kf([
          { offset: 0, inset: [0, 100, 0, 0] },
          { offset: 1, inset: [0, 0, 0, 0] },
        ]),
      }),
      beam('s', { y: 300, clipShape: { inset: [0, 0, 0, 0] } }),
    ])
    expect(wipe.meta.targets.w!.outset).toBe(12)
    const shapeOf = (id: string, t: number) =>
      wipe
        .at(t)
        .ops.find((o) => wipe.meta.layers[o.layer]!.chain.includes(id))!
        .clips.map((c) => c.shape)
    expect(shapeOf('w', 1000)).toEqual([{ rect: [-12, -12, 424, 44] }])
    expect(shapeOf('s', 0)).toEqual([{ rect: [-12, -12, 424, 44] }])
    // a group's outset is 0: a window still clips to its box
    const win = planned([group([createShape({ id: 'p' })], { clipShape: { inset: [0, 0, 0, 0] } })])
    expect(win.meta.targets.g!.clip).toEqual({ rect: [0, 0, 400, 200] })
  })

  it('a plus-lighter element draws with canvas lighter', () => {
    const { meta, at } = planned([
      createShape({ id: 'red', fill: '#ff0000', blend: 'plus-lighter' }),
      createShape({
        id: 'green',
        x: 200,
        fill: '#00ff00',
        blend: 'plus-lighter',
        animation: kf([
          { offset: 0, x: 0 },
          { offset: 1, x: 50 },
        ]),
      }),
    ])
    expect(meta.targets.red!.blend).toBe('plus-lighter')
    const { ctx, calls } = recorder()
    const page: DrawnPage = {
      meta,
      layers: meta.layers.map(() => ({ picture })),
      placement: { scale: 1, x: 0, y: 0 },
    }
    drawFrame(
      ctx,
      [{ page: 0, ops: at(500).ops }],
      () => page,
      () => ({ canvas: {} as never, ctx }),
    )
    // the page's own layer, then each beam added to it
    expect(calls.filter((c) => c.startsWith('drawImage'))).toEqual([
      'drawImage:source-over',
      'drawImage:lighter',
      'drawImage:lighter',
    ])
  })
})

describe('pixel-art pictures in the video export', () => {
  it('a pixelated picture is a layer of its own, drawn without smoothing', () => {
    const sprite = createImage({ id: 'sprite', src: 'data:image/png;base64,AA==', pixelated: true })
    const { meta, at } = planned([
      createShape({ id: 'a' }),
      sprite,
      createImage({ id: 'photo', src: 'data:image/png;base64,AA==' }),
    ])
    expect(meta.layers.map((l) => !!l.pixelated)).toEqual([false, true, false])
    const { drawn, state } = smoothing(meta, at(0).ops)
    expect(drawn).toEqual([true, false, true])
    // the context's smoothing is back for whatever draws next
    expect(state.imageSmoothingEnabled).toBe(true)
  })

  it("a pixelated picture's trail copies are drawn without smoothing too", () => {
    const sprite = createImage({ id: 'sprite', src: 'data:image/png;base64,AA==', pixelated: true })
    const { meta, at } = planned([createShape({ id: 'a' }), sprite])
    const ops = at(0).ops
    const own = ops.findIndex((o) => meta.layers[o.layer]!.pixelated)
    const shape = ops.findIndex((o) => !meta.layers[o.layer]!.pixelated)
    // a trail copy (Window Drag) of each layer, drawn beside it
    const ghost = (layer: number) => ({
      look: 'dot' as const,
      matrix: [1, 0, 0, 1, 0.5, 0] as Mat,
      w: 10,
      h: 10,
      alpha: 0.5,
      color: '#000',
      ghost: { layer, matrix: [1, 0, 0, 1, 0.5, 0] as Mat },
    })
    ops[own] = { ...ops[own]!, pieces: [ghost(ops[own]!.layer)] }
    ops[shape] = { ...ops[shape]!, pieces: [ghost(ops[shape]!.layer)] }
    expect(smoothing(meta, ops).drawn).toEqual([true, true, false, false])
  })

  it('a pixelated picture in a group that fades stays in its group, which fades as one', () => {
    // red behind a blue sprite in a 50 % group: split apart, each would carry the group's
    // opacity and the red would show through the blue
    const { meta } = planned([
      group(
        [
          createShape({ id: 'red', fill: '#ff0000' }),
          createImage({ id: 'blue', src: 'data:image/png;base64,AA==', pixelated: true }),
        ],
        { opacity: 0.5 },
      ),
    ])
    expect(meta.layers).toHaveLength(1)
    expect(meta.layers[0]!.pixelated).toBeUndefined()
    // an opaque group keeps the split
    const open = planned([
      group([
        createShape({ id: 'red', fill: '#ff0000' }),
        createImage({ id: 'blue', src: 'data:image/png;base64,AA==', pixelated: true }),
      ]),
    ])
    expect(open.meta.layers.map((l) => !!l.pixelated)).toEqual([false, true])
  })
})

/** drawFrame on a context that records its image smoothing at each drawImage */
function smoothing(meta: PageMeta, ops: DrawOp[]) {
  const drawn: (boolean | undefined)[] = []
  const state: Record<string, unknown> = { imageSmoothingEnabled: true }
  const stack: Record<string, unknown>[] = []
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key === 'canvas') return { width: 1000, height: 500 }
      if (key === 'save') return () => stack.push({ ...state })
      if (key === 'restore') return () => Object.assign(state, stack.pop())
      if (key === 'drawImage')
        return () => drawn.push(state.imageSmoothingEnabled as boolean | undefined)
      if (key in target) return target[key as string]
      return () => {}
    },
    set(target, key, v) {
      target[key as string] = v
      return true
    },
  }) as unknown as Ctx2D
  const page: DrawnPage = {
    meta,
    layers: meta.layers.map(() => ({ picture })),
    placement: { scale: 1.37, x: 0, y: 0 },
  }
  drawFrame(
    ctx,
    [{ page: 0, ops }],
    () => page,
    () => ({ canvas: {} as never, ctx }),
  )
  return { drawn, state }
}
