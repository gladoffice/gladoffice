// SPDX-License-Identifier: Apache-2.0
// One video frame as data (docs/spec/editors.md, Video and animated GIF export).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, ElementAnimation, Page } from '../../types'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { samplePage } from '../../animation/sample'
import { buildTimeline } from '../../animation/timeline'
import { documentSeed } from '../../animation/random'
import { frameTime, frameCount, pageTexts, planVideo } from './plan'
import { splitLayers } from './split'
import {
  IDENTITY,
  clipTime,
  frameScene,
  motionMatrix,
  mul,
  pageOps,
  rotation,
  translate,
  type Mat,
  type PageInput,
  type PageMeta,
  type TargetGeom,
} from './scene'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

/** a target at rest on the page: x, y, w, h and its own rotation */
function geom(x: number, y: number, w: number, h: number, rot = 0): TargetGeom {
  const box: Mat = mul(
    mul(translate(x + w / 2, y + h / 2), rotation(rot)),
    translate(-w / 2, -h / 2),
  )
  return { parent: IDENTITY, cx: x + w / 2, cy: y + h / 2, w, h, box }
}

const apply = (m: Mat, x: number, y: number) => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6))

describe('motionMatrix', () => {
  it('moves by px and % of the box, turns and scales about the centre', () => {
    const g = geom(100, 100, 200, 100)
    close(apply(motionMatrix({ x: 10, yp: 50 }, g), 0, 0), [10, 50])
    // a half turn about the centre (200, 150) maps a corner to the opposite one
    close(apply(motionMatrix({ rotate: 180 }, g), 100, 100), [300, 200])
    close(apply(motionMatrix({ scale: 2 }, g), 300, 200), [400, 250])
  })

  it('a target inside a turned parent moves along its parent', () => {
    // parent turned 90°: a move along its x goes down the page
    const parent = mul(translate(500, 500), rotation(90))
    const g: TargetGeom = { parent, cx: 0, cy: 0, w: 10, h: 10, box: parent }
    close(apply(motionMatrix({ x: 10 }, g), 500, 500), [500, 510])
  })
})

describe('pageOps', () => {
  const meta: PageMeta = {
    width: 1000,
    height: 500,
    targets: { a: geom(0, 0, 100, 100), b: geom(10, 10, 50, 50) },
    layers: [
      { chain: [], rect: { x: 0, y: 0, w: 1000, h: 500 } },
      { chain: ['a'], rect: { x: 0, y: 0, w: 100, h: 100 } },
      { chain: ['a', 'b'], rect: { x: 10, y: 10, w: 50, h: 50 } },
    ],
  }

  it('hides what has not entered, multiplies opacity and moves along the chain', () => {
    const states = new Map([
      ['a', { visible: true, base: 1, opacity: 0.5, x: 10 }],
      ['b', { visible: true, base: 1, opacity: 0.5, y: 20 }],
    ])
    const ops = pageOps(meta, states)
    expect(ops.map((o) => o.layer)).toEqual([0, 1, 2])
    expect(ops[1]!.alpha).toBe(0.5)
    expect(ops[2]!.alpha).toBe(0.25)
    close(apply(ops[2]!.matrix, 0, 0), [10, 20])
    states.get('a')!.visible = false
    expect(pageOps(meta, states).map((o) => o.layer)).toEqual([0])
  })

  it('clips in the target box: inset and circle', () => {
    const wipe = new Map([
      ['a', { visible: true, base: 1, inset: [0, 50, 0, 0] as [number, number, number, number] }],
    ])
    expect(pageOps(meta, wipe)[1]!.clips[0]!.shape).toEqual({ rect: [0, 0, 50, 100] })
    const circle = new Map([
      ['a', { visible: true, base: 1, circle: [50, 50, 50] as [number, number, number] }],
    ])
    const shape = pageOps(meta, circle)[1]!.clips[0]!.shape as { circle: number[] }
    close(shape.circle, [50, 50, 50])
  })
})

describe('clipTime', () => {
  it('plays from the Play command, holds at Pause, goes back to the poster at Stop', () => {
    const page: Page = {
      ...createPage(),
      elements: [
        {
          id: 'v',
          type: 'media',
          kind: 'video',
          src: 'data:video/webm;base64,',
          mimeType: 'video/webm',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          rotation: 0,
          animations: [
            fx({ effect: 'play', duration: 0, delay: 500 }),
            fx({ effect: 'pause', duration: 0, trigger: 'click', order: 1 }),
            fx({ effect: 'stop', duration: 0, trigger: 'click', order: 2 }),
          ],
        } as never,
      ],
    }
    const t = buildTimeline(page)
    const clicks = [2500, 4000]
    expect(clipTime(t, clicks, 'v', 100)).toBeNull()
    expect(clipTime(t, clicks, 'v', 1500)).toBe(1)
    expect(clipTime(t, clicks, 'v', 3000)).toBe(2)
    expect(clipTime(t, clicks, 'v', 4100)).toBeNull()
  })
})

describe('clips in a video', () => {
  it("the export draws the clip's frame for each time", () => {
    const page: Page = {
      ...createPage(),
      elements: [
        {
          id: 'v',
          type: 'media',
          kind: 'video',
          src: 'data:video/webm;base64,',
          mimeType: 'video/webm',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          rotation: 0,
          time: { start: 1000, end: 4000 },
          clip: { offset: 2000, rate: 0.5 },
        } as never,
      ],
    }
    const t = buildTimeline(page, { width: 1920, height: 1080, seed: '', video: true })
    expect(clipTime(t, [], 'v', 500)).toBeNull()
    expect(clipTime(t, [], 'v', 1000)).toBe(2)
    expect(clipTime(t, [], 'v', 3000)).toBe(3)
    // held at its end (the element is not drawn from then on)
    expect(clipTime(t, [], 'v', 5000)).toBe(3.5)
    expect(splitLayers(page, 1920, 1080, t, []).meta.layers.some((l) => l.media === 'v')).toBe(true)
  })
})

describe('frameScene', () => {
  const red = createShape({ id: 'red', x: 0, y: 0, width: 400, height: 400, animation: fx() })
  const fly = createShape({
    id: 'fly',
    x: 500,
    y: 0,
    width: 400,
    height: 400,
    animation: fx({ effect: 'fly-left', trigger: 'click', order: 1, duration: 800 }),
  })
  const count = createText({
    id: 'count',
    text: '1,250 users',
    animation: fx({ effect: 'count-up', duration: 1200, delay: 200 }),
  })
  const pages: Page[] = [
    { ...createPage(), elements: [red, fly] },
    {
      ...createPage('#000000'),
      elements: [count],
      transition: { effect: 'push', duration: 600 },
    },
  ]
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'deck',
    pages,
  }
  const plan = planVideo(doc, { pages: [0, 1], perPage: 3000 })
  const metaOf = (page: Page): PageMeta => {
    const targets: Record<string, TargetGeom> = {}
    const layers: PageMeta['layers'] = [{ chain: [], rect: { x: 0, y: 0, w: 1920, h: 1080 } }]
    for (const el of page.elements) {
      targets[el.id] = geom(el.x, el.y, el.width, el.height)
      layers.push({ chain: [el.id], rect: { x: el.x, y: el.y, w: el.width, h: el.height } })
    }
    return { width: 1920, height: 1080, targets, layers }
  }
  const inputs: PageInput[] = plan.pages.map((p) => ({
    meta: metaOf(doc.pages[p.index]!),
    texts: pageTexts(doc.pages[p.index]!),
  }))
  const input = (i: number) => inputs[i]!
  const fps = 30
  const times = Array.from({ length: frameCount(plan, fps) }, (_, n) => frameTime(n, fps))

  it('the same document gives the same frames twice and out of order', () => {
    const once = times.map((t) => frameScene(plan, t, input))
    const again = times.map((t) => frameScene(plan, t, input))
    expect(again).toEqual(once)
    const shuffled = [...times.keys()].sort((a, b) => ((a * 7919) % 101) - ((b * 7919) % 101))
    for (const n of shuffled) expect(frameScene(plan, times[n]!, input)).toEqual(once[n])
  })

  it("a frame composites the sampler's numbers", () => {
    const size = { width: 1920, height: 1080 }
    for (const t of [0, 250, 500, 999]) {
      const want = samplePage(pages[0]!, t, { ...size, seed: documentSeed(doc) })
      const red = frameScene(plan, t, input)[0]!.ops.find((o) => o.layer === 1)
      expect(red?.alpha ?? 0).toBeCloseTo(want.get('red')!.opacity ?? 1, 6)
    }
    // the click build flies in from the left at its planned time
    const click = plan.pages[0]!.clicks[0]!
    const mid = frameScene(plan, click + 400, input)[0]!.ops.find((o) => o.layer === 2)!
    const sampled = samplePage(pages[0]!, click + 400, {
      ...size,
      seed: documentSeed(doc),
      clicks: [click],
    }).get('fly')!
    close(apply(mid.matrix, 0, 0), [sampled.x ?? 0, sampled.y ?? 0])
    // before it, the element is not drawn
    expect(frameScene(plan, click - 10, input)[0]!.ops.some((o) => o.layer === 2)).toBe(false)
  })

  it('a transition draws the page before under the incoming page', () => {
    const start = plan.pages[1]!.start
    const scene = frameScene(plan, start + 300, input)
    expect(scene.map((p) => p.page)).toEqual([0, 1])
    expect(scene[1]!.transition!.xp).toBeGreaterThan(0)
    expect(scene[1]!.transition!.xp).toBeLessThan(100)
    expect(frameScene(plan, start + 700, input).map((p) => p.page)).toEqual([1])
  })

  it('a count up shows the number the sampler counts', () => {
    const start = plan.pages[1]!.start
    const op = frameScene(plan, start + 800, input)
      .at(-1)!
      .ops.find((o) => o.layer === 1)
    const want = samplePage(pages[1]!, 800, {
      width: 1920,
      height: 1080,
      seed: documentSeed(doc),
    }).get('count')!.text
    expect(want).toBeDefined()
    expect(want).not.toBe('1,250 users')
    // the layer has no text variants in this meta: the picture is the element's own
    expect(op?.text).toBeUndefined()
  })
})
