// SPDX-License-Identifier: Apache-2.0
// Motion blur in the video export (docs/spec/motion/film-post.md, 11.2).
import { describe, expect, it } from 'vitest'
import { blurScene, sampleCount, travel, type BlurLayers } from './blur'
import { drawFrame, type Ctx2D, type DrawnPage } from './draw'
import { splitLayers } from './split'
import { planVideo } from './plan'
import { createDocument, createPage, createShape } from '../../utils/factory'
import type { ArtboardDocument, Page } from '../../types'
import { IDENTITY, translate, type DrawOp, type PageDraw } from './scene'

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
})

// 30 fps, a 180-degree shutter: open for half of 33.3 ms
const opts = { open: 1000 / 30 / 2, samples: 8 }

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
    expect(sampleCount(500, 16)).toBe(16)
    expect(travel(IDENTITY, translate(3, 4), { x: 0, y: 0, w: 10, h: 10 }, 2)).toBeCloseTo(10)

    // 0.6 px a ms over 16.7 ms: 10 px, 6 samples; output at half the page's px: 5 px, 4
    const scene = sceneAt(0.6)(500)
    expect(blurScene(scene, 500, opts, sceneAt(0.6), layers())).toBe(1)
    const [still, moving] = scene[0]!.ops
    expect(still!.trail).toBeUndefined()
    expect(moving!.trail!.n).toBe(6)
    expect(moving!.trail!.ops).toHaveLength(6)
    expect(moving!.trail!.smear).toBeUndefined()
    const half = sceneAt(0.6)(500)
    blurScene(half, 500, opts, sceneAt(0.6), layers(new Set(), 0.5))
    expect(half[0]!.ops[1]!.trail!.n).toBe(4)

    // a whip: 8 samples, and a soft blur of half the gap between them
    const fast = sceneAt(12)(500)
    blurScene(fast, 500, opts, sceneAt(12), layers())
    expect(fast[0]!.ops[1]!.trail!.n).toBe(8)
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
    // nor a layer the player draws (its moves are in its picture)
    const sampled = sceneAt(5)(500)
    sampled[0]!.ops[1]!.sample = 500
    expect(blurScene(sampled, 500, opts, sceneAt(5), layers())).toBe(0)
  })

  it('the shutter is centred on the frame time', () => {
    const seen: number[] = []
    const scene = sceneAt(1)(1000)
    blurScene(scene, 1000, opts, sceneAt(1, seen), layers())
    const times = [...new Set(seen)].sort((a, b) => a - b)
    expect(times[0]).toBeCloseTo(1000 - opts.open / 2)
    expect(times.at(-1)).toBeCloseTo(1000 + opts.open / 2)
    const xs = scene[0]!.ops[1]!.trail!.ops.map((op) => op.matrix[4])
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length
    expect(mean).toBeCloseTo(1000)
    expect(xs[0]).toBeLessThan(1000)
    expect(xs.at(-1)).toBeGreaterThan(1000)
  })

  it('a sample where the layer is not drawn adds nothing; one across a cut keeps the frame', () => {
    // the layer appears at 1000: the samples before are left out, the count stays
    const appearing = (t: number): PageDraw[] => {
      const all = sceneAt(1)(t)
      if (t < 1000) all[0]!.ops.pop()
      return all
    }
    const scene = sceneAt(1)(1000)
    blurScene(scene, 1000, opts, appearing, layers())
    const trail = scene[0]!.ops[1]!.trail!
    expect(trail.ops.length).toBeLessThan(trail.n)
    // a page not on screen then: the frame's own op stands in
    const cut = sceneAt(1)(1000)
    blurScene(cut, 1000, opts, (t) => (t < 1000 ? [] : sceneAt(1)(t)), layers())
    expect(cut[0]!.ops[1]!.trail!.ops.length).toBe(cut[0]!.ops[1]!.trail!.n)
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

describe('drawing a motion-blurred layer', () => {
  it('a blurred layer is drawn as the average of its samples', () => {
    const log: string[] = []
    const frame = recorder('frame', log)
    const blur = recorder('blur', log)
    const blurCanvas = { name: 'blur-canvas' } as unknown as CanvasImageSource
    const page: DrawnPage = {
      meta: {
        width: 200,
        height: 100,
        targets: {},
        layers: [{ chain: [], rect: { x: 0, y: 0, w: 50, h: 50 } }],
      },
      layers: [
        {
          picture: {
            image: { name: 'picture' } as unknown as CanvasImageSource,
            rect: { x: 0, y: 0, w: 50, h: 50 },
          },
        },
      ],
      placement: { scale: 1, x: 0, y: 0 },
    }
    const sample = (x: number, alpha = 1): DrawOp => ({
      layer: 0,
      alpha,
      matrix: translate(x, 0),
      clips: [],
    })
    // four slices of the shutter; the layer was not drawn in the first
    const op: DrawOp = {
      ...sample(10),
      trail: { ops: [sample(5), sample(10), sample(15, 0.5)], n: 4, smear: 3 },
    }
    drawFrame(
      frame,
      [{ page: 0, ops: [op] }],
      () => page,
      () => ({ canvas: blurCanvas, ctx: blur }),
    )
    expect(log).toEqual([
      'blur picture lighter 0.25 none 0,0,50,50',
      'blur picture lighter 0.25 none 0,0,50,50',
      'blur picture lighter 0.125 none 0,0,50,50',
      // only the box the samples cover (x 5-65, y 0-50), with room for the smear
      'frame blur-canvas source-over 1 blur(3px) 0,0,76,61,0,0,76,61',
    ])
  })
})
