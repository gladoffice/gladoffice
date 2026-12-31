// SPDX-License-Identifier: Apache-2.0
// Motion blur in the video export (docs/spec/motion/film-post.md, 11.2 and 11.6).
import { describe, expect, it } from 'vitest'
import { blurScene, sampleCount, type BlurLayers } from './blur'
import { drawFrame, type Ctx2D, type DrawnPage } from './draw'
import { splitLayers } from './split'
import { planVideo } from './plan'
import { createDocument, createPage, createShape } from '../../utils/factory'
import type { ArtboardDocument, Page } from '../../types'
import { IDENTITY, mul, rotation, translate, type DrawOp, type Mat, type PageDraw } from './scene'

/** layer 0 stands still, layer 1 moves `speed` page px a ms to the right */
const sceneAt =
  (speed: number, seen: number[] = []) =>
  (t: number): PageDraw[] => {
    seen.push(t)
    const ops: DrawOp[] = [
      { layer: 0, alpha: 1, matrix: IDENTITY, clips: [] },
      { layer: 1, alpha: 1, matrix: translate(speed * t, 0), clips: [] },
    ]
    return [{ page: 0, ops }]
  }

const layers = (still = new Set<number>(), scale = 1): BlurLayers => ({
  rect: () => ({ x: 0, y: 0, w: 100, h: 50 }),
  still: (_page, layer) => still.has(layer),
  scale: () => scale,
  size: () => [1920, 1080],
})

// 30 fps, a 180-degree shutter: open for half of 33.3 ms
const opts = { open: 1000 / 30 / 2, samples: 8 }
const dx = (m: Mat) => m[4]

describe('motion blur', () => {
  it('a still layer gets no motion blur samples', () => {
    const scene = sceneAt(0)(500)
    expect(blurScene(scene, 500, opts, sceneAt(0), layers())).toBe(0)
    expect(scene[0]!.ops.every((op) => !op.trail)).toBe(true)
    // a layer travelling under 2 px in the shutter is drawn once
    const slow = sceneAt(0.1)(500)
    expect(blurScene(slow, 500, opts, sceneAt(0.1), layers())).toBe(0)
  })

  it('a layer moving 2 px or more gets samples in proportion to its travel, capped', () => {
    expect(sampleCount(1.9, 8)).toBe(0)
    expect(sampleCount(2, 8)).toBe(2)
    expect(sampleCount(9, 8)).toBe(6)
    expect(sampleCount(500, 8)).toBe(8)
    // 0.6 px a ms over 16.7 ms: 10 px, 6 samples; output at half the page's px: 5 px, 4
    const scene = sceneAt(0.6)(500)
    expect(blurScene(scene, 500, opts, sceneAt(0.6), layers())).toBe(1)
    const [still, moving] = scene[0]!.ops
    expect(still!.trail).toBeUndefined()
    expect(moving!.trail!.moves).toHaveLength(6)
    expect(moving!.trail!.count).toBe(1)
    expect(moving!.trail!.smear).toBeUndefined()
    const half = sceneAt(0.6)(500)
    blurScene(half, 500, opts, sceneAt(0.6), layers(new Set(), 0.5))
    expect(half[0]!.ops[1]!.trail!.moves).toHaveLength(4)
    // a whip: 8 samples, and a soft blur of half the gap between them
    const fast = sceneAt(12)(500)
    blurScene(fast, 500, opts, sceneAt(12), layers())
    expect(fast[0]!.ops[1]!.trail!.moves).toHaveLength(8)
    expect(fast[0]!.ops[1]!.trail!.smear).toBeCloseTo((12 * opts.open) / 8 / 2)
  })

  it('an opted-out element is never blurred', () => {
    // its own layer, marked still; a group's opt-out holds for its children
    const a = createShape({ x: 0, y: 0, width: 100, height: 100 })
    const b = createShape({ x: 200, y: 0, width: 100, height: 100, motionBlur: false })
    const c = createShape({ x: 400, y: 0, width: 100, height: 100 })
    const page: Page = { ...createPage(), elements: [a, b, c] }
    const doc: ArtboardDocument = {
      ...createDocument({ width: 960, height: 540 }),
      kind: 'video',
      pages: [page],
    }
    const p = planVideo(doc, { pages: [0], perPage: 2000 }).pages[0]!
    const { meta } = splitLayers(page, 960, 540, p.timeline, p.clicks)
    expect(meta.layers.map((l) => !!l.still)).toEqual([false, true, false])
    const scene = sceneAt(5)(500)
    expect(blurScene(scene, 500, opts, sceneAt(5), layers(new Set([1])))).toBe(0)
    // nor a layer the player draws (its moves are in its picture), nor a blended one
    const sampled = sceneAt(5)(500)
    sampled[0]!.ops[1]!.sample = 500
    expect(blurScene(sampled, 500, opts, sceneAt(5), layers())).toBe(0)
    const blended = sceneAt(5)(500)
    blended[0]!.ops[1]!.blend = 'screen'
    expect(blurScene(blended, 500, opts, sceneAt(5), layers())).toBe(0)
  })

  it("the frame beside a player's window is blurred along its own move", () => {
    // the player draws the layer until 500 ms, or from then on: its op there has no matrix
    const beside = (played: (t: number) => boolean) => (t: number) => {
      const scene = sceneAt(1)(t)
      if (played(t)) Object.assign(scene[0]!.ops[1]!, { sample: t, matrix: IDENTITY })
      return scene
    }
    const moves = (played: (t: number) => boolean) => {
      const at = beside(played)
      const scene = at(500)
      expect(blurScene(scene, 500, opts, at, layers())).toBe(1)
      return scene[0]!.ops[1]!.trail!.moves.map(dx)
    }
    const after = moves((t) => t < 500)
    expect(Math.min(...after)).toBeCloseTo(0)
    expect(Math.max(...after)).toBeLessThan(opts.open / 2)
    const before = moves((t) => t > 500)
    expect(Math.max(...before)).toBeCloseTo(0)
    expect(Math.min(...before)).toBeGreaterThan(-opts.open / 2)
  })

  it('the shutter is centred on the frame time', () => {
    const seen: number[] = []
    const scene = sceneAt(1)(1000)
    blurScene(scene, 1000, opts, sceneAt(1, seen), layers())
    // the timeline is sampled at the shutter's open and close only
    expect(seen).toHaveLength(2)
    expect(seen[0]).toBeCloseTo(1000 - opts.open / 2)
    expect(seen[1]).toBeCloseTo(1000 + opts.open / 2)
    const xs = scene[0]!.ops[1]!.trail!.moves.map(dx)
    expect(xs.reduce((a, b) => a + b, 0) / xs.length).toBeCloseTo(0)
    expect(xs[0]).toBeLessThan(0)
    expect(xs.at(-1)).toBeGreaterThan(0)
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(opts.open)
  })

  it('layers that move together are one run, drawn once', () => {
    // a camera: twelve layers all panning 3 px a ms, then one still layer, then one of its own
    const camera = (t: number): PageDraw[] => [
      {
        page: 0,
        ops: [
          ...Array.from({ length: 12 }, (_, i) => ({
            layer: i,
            alpha: 1,
            matrix: translate(3 * t, 0),
            clips: [],
          })),
          { layer: 12, alpha: 1, matrix: IDENTITY, clips: [] },
          { layer: 13, alpha: 1, matrix: translate(0, -2 * t), clips: [] },
        ],
      },
    ]
    const scene = camera(800)
    expect(blurScene(scene, 800, opts, camera, layers())).toBe(2)
    const ops = scene[0]!.ops
    expect(ops[0]!.trail!.count).toBe(12)
    expect(ops.slice(1, 13).every((op) => !op.trail)).toBe(true)
    expect(ops[13]!.trail!.count).toBe(1)
    // a layer moving another way inside the camera breaks the run
    const apart = (t: number): PageDraw[] => {
      const s = camera(t)
      s[0]!.ops[5]!.matrix = translate(3 * t, t)
      return s
    }
    const split = apart(800)
    blurScene(split, 800, opts, apart, layers())
    expect(split[0]!.ops.flatMap((op) => (op.trail ? [op.trail.count] : []))).toEqual([5, 1, 6, 1])
  })

  it('a turning or scaling run takes as many copies as fit the copy budget', () => {
    // a full-frame camera zooming in fast: 2 copies of 1080p, the smear covers the gap
    const zoom = (t: number): PageDraw[] => {
      const k = 1 + t / 200
      return [
        {
          page: 0,
          ops: [
            { layer: 0, alpha: 1, matrix: [k, 0, 0, k, -960 * (k - 1), -540 * (k - 1)], clips: [] },
          ],
        },
      ]
    }
    const full: BlurLayers = { ...layers(), rect: () => ({ x: 0, y: 0, w: 1920, h: 1080 }) }
    const scene = zoom(500)
    blurScene(scene, 500, opts, zoom, full)
    const trail = scene[0]!.ops[0]!.trail!
    expect(trail.moves).toHaveLength(2)
    expect(trail.smear).toBeGreaterThan(4)
    // a small zooming badge keeps every sample; so does a full-frame slide
    const badge = zoom(500)
    blurScene(badge, 500, opts, zoom, { ...full, rect: () => ({ x: 900, y: 500, w: 120, h: 80 }) })
    expect(badge[0]!.ops[0]!.trail!.moves.length).toBeGreaterThan(2)
    const pan = sceneAt(12)(500)
    blurScene(pan, 500, opts, sceneAt(12), full)
    expect(pan[0]!.ops[1]!.trail!.moves).toHaveLength(8)
  })

  it("the copies of a frame's separate movers fit one copy budget", () => {
    // `n` spinning layers, each its own way, the k-th `size(k)` px wide on a 1080p frame
    const spin =
      (n: number, speed = (k: number) => 1 + k / 10) =>
      (t: number): PageDraw[] => [
        {
          page: 0,
          ops: Array.from({ length: n }, (_, k) => {
            const m = rotation((k % 2 ? 1 : -1) * speed(k) * t)
            return { layer: k, alpha: 1, matrix: mul(translate(960, 540), m), clips: [] }
          }),
        },
      ]
    const sized = (side: (k: number) => number): BlurLayers => ({
      ...layers(),
      rect: (_page, k) => ({ x: -side(k) / 2, y: -side(k) / 2, w: side(k), h: side(k) }),
    })
    const cost = (scene: PageDraw[], side: (k: number) => number) =>
      scene[0]!.ops.reduce(
        (sum, op) => sum + (op.trail?.moves.length ?? 0) * side(op.layer) ** 2,
        0,
      )
    const budget = 2 * 1920 * 1080
    // forty of 150 px: fewer copies each, all still blurred, a wider smear over the gaps
    const many = spin(40)(500)
    expect(
      blurScene(
        many,
        500,
        opts,
        spin(40),
        sized(() => 150),
      ),
    ).toBe(40)
    expect(cost(many, () => 150)).toBeLessThanOrEqual(budget)
    // one alone keeps its samples
    const one = spin(1)(500)
    blurScene(
      one,
      500,
      opts,
      spin(1),
      sized(() => 150),
    )
    expect(one[0]!.ops[0]!.trail!.moves.length).toBeGreaterThan(
      many[0]!.ops[0]!.trail!.moves.length,
    )
    // a small one keeps its samples beside a big one, which pays
    const side = (k: number) => (k ? 150 : 1000)
    const pair = spin(2)(500)
    blurScene(pair, 500, opts, spin(2), sized(side))
    expect(pair[0]!.ops[1]!.trail!.moves.length).toBe(one[0]!.ops[0]!.trail!.moves.length)
    expect(pair[0]!.ops[0]!.trail!.moves.length).toBeLessThan(8)
    expect(cost(pair, side)).toBeLessThanOrEqual(budget)
    // where even two copies each do not fit, none is left sharp beside the blurred ones
    const big = spin(8)(500)
    expect(
      blurScene(
        big,
        500,
        opts,
        spin(8),
        sized(() => 900),
      ),
    ).toBe(8)
    expect(big[0]!.ops.map((op) => op.trail!.moves.length)).toEqual(Array(8).fill(2))
  })

  it('an op not drawn at an end of the shutter stays where the frame has it there', () => {
    // the layer appears at 1000: from the open to the frame it does not move
    const appearing = (t: number): PageDraw[] => {
      const all = sceneAt(1)(t)
      if (t < 1000) all[0]!.ops.pop()
      return all
    }
    const scene = sceneAt(1)(1000)
    blurScene(scene, 1000, opts, appearing, layers())
    const xs = scene[0]!.ops[1]!.trail!.moves.map(dx)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
    // a page not on screen then: the same
    const cut = sceneAt(1)(1000)
    blurScene(cut, 1000, opts, (t) => (t < 1000 ? [] : sceneAt(1)(t)), layers())
    expect(Math.min(...cut[0]!.ops[1]!.trail!.moves.map(dx))).toBeGreaterThanOrEqual(0)
  })
})

/** a 2D context that records its pictures with the opacity and composite they get */
function recorder(name: string, log: string[]) {
  const ctx = {
    canvas: { width: 200, height: 100 },
    filter: 'none',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    save() {},
    restore() {},
    setTransform() {},
    beginPath() {},
    rect() {},
    clip() {},
    clearRect() {},
    fillRect() {},
    drawImage(image: { name?: string }, ...at: number[]) {
      log.push(
        `${name} ${image.name} ${this.globalCompositeOperation} ${this.globalAlpha} ${this.filter} ${at.join(',')}`,
      )
    },
  }
  return ctx as unknown as Ctx2D
}

describe('drawing a motion-blurred run', () => {
  const page = (n: number): DrawnPage => ({
    meta: {
      width: 200,
      height: 100,
      targets: {},
      layers: Array.from({ length: n }, () => ({ chain: [], rect: { x: 0, y: 0, w: 50, h: 50 } })),
    },
    layers: Array.from({ length: n }, (_, i) => ({
      picture: {
        image: { name: `picture${i}` } as unknown as CanvasImageSource,
        rect: { x: 0, y: 0, w: 50, h: 50 },
      },
    })),
    placement: { scale: 1, x: 0, y: 0 },
  })
  const canvases = (log: string[]) => {
    const made = new Map<string, { canvas: CanvasImageSource; ctx: Ctx2D }>()
    return (name: string) => {
      if (!made.has(name))
        made.set(name, {
          canvas: { name: `${name}-canvas` } as unknown as CanvasImageSource,
          ctx: recorder(name, log),
        })
      return made.get(name)!
    }
  }

  it('a blurred layer is drawn as the average of its samples', () => {
    const log: string[] = []
    const frame = recorder('frame', log)
    const op: DrawOp = {
      layer: 0,
      alpha: 1,
      matrix: translate(10, 0),
      clips: [],
      trail: {
        count: 1,
        moves: [translate(-5, 0), IDENTITY, translate(5, 0), translate(8, 0)],
        smear: 3,
      },
    }
    drawFrame(frame, [{ page: 0, ops: [op] }], () => page(1), canvases(log))
    expect(log).toEqual([
      // the layer once, as the frame has it
      'run picture0 source-over 1 none 0,0,50,50',
      // four copies of its box (x 5-68 with room for the smear), each at a quarter
      ...Array.from({ length: 4 }, () => 'blur run-canvas lighter 0.25 none 0,0,79,61,0,0,79,61'),
      // their average on the frame, through the smear
      'frame blur-canvas source-over 1 blur(3px) 0,0,79,61,0,0,79,61',
    ])
  })

  it('a camera run of twelve layers draws each layer once and the run once per sample', () => {
    // the export's cost budget (11.6): counted, not timed
    const log: string[] = []
    const ops: DrawOp[] = Array.from({ length: 12 }, (_, i) => ({
      layer: i,
      alpha: 1,
      matrix: IDENTITY,
      clips: [],
    }))
    ops[0]!.trail = { count: 12, moves: Array.from({ length: 8 }, (_, k) => translate(k, 0)) }
    drawFrame(recorder('frame', log), [{ page: 0, ops }], () => page(12), canvases(log))
    const count = (prefix: string) => log.filter((l) => l.startsWith(prefix)).length
    expect(count('run picture')).toBe(12)
    expect(count('blur run-canvas')).toBe(8)
    expect(count('frame blur-canvas')).toBe(1)
    expect(log).toHaveLength(21)
  })

  it("a filtered layer's copies cover its box and the filter's reach, not the frame", () => {
    const boxOf = (filters: DrawOp['filters']) => {
      const log: string[] = []
      const op: DrawOp = {
        layer: 0,
        alpha: 1,
        matrix: translate(20, 20),
        clips: [],
        filters,
        trail: { count: 1, moves: [IDENTITY, IDENTITY] },
      }
      drawFrame(recorder('frame', log), [{ page: 0, ops: [op] }], () => page(1), canvases(log))
      return log.at(-1)!.split(' ').at(-1)!.split(',').slice(4).map(Number)
    }
    // the 50 px picture at 20, 2 px of room, and 3 x 4 px of blur or 5 + 3 x 3 of a shadow
    expect(boxOf([['saturate', 2]])).toEqual([18, 18, 54, 54])
    expect(boxOf([['blur', 4]])).toEqual([6, 6, 78, 78])
    expect(boxOf([['drop-shadow', 0, 5, 3, '#000']])).toEqual([4, 4, 82, 82])
  })

  it('a run drawn from its glyphs covers where they are, not where the text rests', () => {
    const log: string[] = []
    const p = page(1)
    const rest = p.layers[0]!.picture!
    p.samples = new Map([[0, { ...rest, rect: { x: 0, y: 0, w: 70, h: 50 } }]])
    const op: DrawOp = {
      layer: 0,
      alpha: 1,
      matrix: IDENTITY,
      clips: [],
      glyphs: 100,
      trail: { count: 1, moves: [IDENTITY, IDENTITY] },
    }
    drawFrame(recorder('frame', log), [{ page: 0, ops: [op] }], () => p, canvases(log))
    expect(log.at(-1)).toContain(' 0,0,72,52,0,0,72,52')
  })

  it('a small run is blurred on small canvases, its smear clipped to its box', () => {
    const log: string[] = []
    const frame = recorder('frame', log)
    Object.assign(frame.canvas, { width: 1920, height: 1080 })
    frame.rect = (...box: number[]) => void log.push(`frame clip ${box.join(',')}`)
    const spin = (px: number) => {
      log.length = 0
      const p = page(1)
      const rect = { x: 0, y: 0, w: px, h: px }
      Object.assign(p.meta, { width: 1920, height: 1080 })
      p.meta.layers[0]!.rect = rect
      p.layers[0]!.picture!.rect = rect
      const op: DrawOp = {
        layer: 0,
        alpha: 1,
        matrix: translate(900, 400),
        clips: [],
        trail: { count: 1, moves: [IDENTITY, IDENTITY], smear: 2 },
      }
      drawFrame(frame, [{ page: 0, ops: [op] }], () => p, canvases(log))
      return log
    }
    // 50 px, and 8 px of room for the smear on every side
    expect(spin(50)).toEqual([
      'frame clip 0,0,1920,1080',
      'run-small picture0 source-over 1 none 0,0,50,50',
      ...Array(2).fill('blur-small run-small-canvas lighter 0.5 none 0,0,66,66,0,0,66,66'),
      'frame clip 892,392,66,66',
      'frame blur-small-canvas source-over 1 blur(2px) 0,0,66,66,892,392,66,66',
    ])
    expect(spin(600)[1]).toBe('run picture0 source-over 1 none 0,0,600,600')
  })

  it('a slide is copied at whole pixels', () => {
    const at: number[][] = []
    const log: string[] = []
    const made = new Map<string, { canvas: CanvasImageSource; ctx: Ctx2D }>()
    const scratch = (name: string) => {
      if (!made.has(name)) {
        const ctx = recorder(name, log)
        if (name === 'blur') ctx.setTransform = ((...m: number[]) => void at.push(m)) as never
        made.set(name, { canvas: { name } as unknown as CanvasImageSource, ctx })
      }
      return made.get(name)!
    }
    const op: DrawOp = {
      layer: 0,
      alpha: 1,
      matrix: IDENTITY,
      clips: [],
      trail: {
        count: 1,
        moves: [translate(-2.4, 0.3), translate(2.6, 0), [1.01, 0, 0, 1.01, 0, 0]],
      },
    }
    drawFrame(recorder('frame', log), [{ page: 0, ops: [op] }], () => page(1), scratch)
    const copies = at.filter((m) => m[0] !== 1 || m[4] !== 0 || m[5] !== 0)
    expect(copies).toEqual([
      [1, 0, 0, 1, -2, 0],
      [1, 0, 0, 1, 3, 0],
      [1.01, 0, 0, 1.01, 0, 0],
    ])
  })
})
